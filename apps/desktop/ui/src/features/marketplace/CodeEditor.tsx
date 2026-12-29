import {
	autocompletion,
	closeBrackets,
	closeBracketsKeymap,
	type Completion,
	type CompletionContext,
	completionKeymap,
} from "@codemirror/autocomplete";
import {
	defaultKeymap,
	history,
	historyKeymap,
	indentWithTab,
	toggleComment,
} from "@codemirror/commands";
import { javascript } from "@codemirror/lang-javascript";
import {
	bracketMatching,
	foldGutter,
	foldKeymap,
	HighlightStyle,
	indentOnInput,
	StreamLanguage,
	syntaxHighlighting,
} from "@codemirror/language";
import { lua } from "@codemirror/legacy-modes/mode/lua";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState } from "@codemirror/state";
import {
	crosshairCursor,
	drawSelection,
	dropCursor,
	EditorView,
	highlightActiveLine,
	highlightActiveLineGutter,
	keymap,
	lineNumbers,
	rectangularSelection,
} from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { useEffect, useMemo, useRef } from "react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type EditorLang = "js" | "lua" | "json" | "text";

// Waluna black surface chrome; only syntax tokens use the Monokai palette.
const walunaEditorTheme = EditorView.theme(
	{
		"&": {
			color: "#f8f8f2",
			backgroundColor: "#09090b",
			height: "100%",
			fontSize: "12.5px",
			fontFamily:
				'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
		},
		".cm-content": {
			caretColor: "#f8f8f2",
			padding: "10px 0",
		},
		".cm-cursor, .cm-dropCursor": {
			borderLeftColor: "#f8f8f2",
			borderLeftWidth: "1.5px",
		},
		"&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
			{
				backgroundColor: "rgba(255, 255, 255, 0.14)",
			},
		".cm-panels": {
			backgroundColor: "#0c0c0e",
			color: "#f4f4f5",
			borderBottom: "1px solid rgba(255,255,255,0.05)",
		},
		".cm-textfield": {
			backgroundColor: "#18181b",
			color: "#f4f4f5",
			border: "none",
			borderRadius: "6px",
			padding: "3px 8px",
			outline: "none",
		},
		".cm-button": {
			backgroundImage: "none",
			backgroundColor: "#27272a",
			color: "#f4f4f5",
			border: "none",
			borderRadius: "6px",
			padding: "3px 8px",
			cursor: "pointer",
		},
		".cm-activeLine": {
			backgroundColor: "rgba(255, 255, 255, 0.03)",
		},
		".cm-gutters": {
			backgroundColor: "#09090b",
			color: "#52525b",
			border: "none",
			paddingLeft: "6px",
			paddingRight: "4px",
		},
		".cm-activeLineGutter": {
			backgroundColor: "rgba(255, 255, 255, 0.03)",
			color: "#d4d4d8",
		},
		".cm-foldGutter .cm-gutterElement": {
			padding: "0 4px",
			color: "#3f3f46",
		},
		".cm-foldGutter .cm-gutterElement:hover": {
			color: "#e4e4e7",
		},
		".cm-matchingBracket": {
			backgroundColor: "rgba(255, 255, 255, 0.09)",
			outline: "1px solid rgba(255, 255, 255, 0.22)",
		},
		".cm-selectionMatch": {
			backgroundColor: "rgba(255, 255, 255, 0.08)",
		},
		".cm-tooltip": {
			backgroundColor: "#111113",
			color: "#f4f4f5",
			border: "none",
			borderRadius: "8px",
			boxShadow: "0 12px 32px rgba(0, 0, 0, 0.65)",
			overflow: "hidden",
		},
		".cm-tooltip-autocomplete > ul > li": {
			padding: "4px 10px",
		},
		".cm-tooltip-autocomplete > ul > li[aria-selected]": {
			backgroundColor: "#27272a",
			color: "#fafafa",
		},
		".cm-scroller": {
			overflow: "auto",
			lineHeight: "1.6",
			scrollbarWidth: "thin",
			scrollbarColor: "oklch(0.22 0.012 270 / 0.94) transparent",
		},
		".cm-scroller::-webkit-scrollbar": {
			width: "8px",
			height: "8px",
		},
		".cm-scroller::-webkit-scrollbar-track": {
			background: "transparent",
		},
		".cm-scroller::-webkit-scrollbar-thumb": {
			background: "oklch(0.22 0.012 270 / 0.94)",
			backgroundClip: "padding-box",
			border: "2px solid transparent",
			borderRadius: "999px",
		},
		".cm-scroller::-webkit-scrollbar-thumb:hover": {
			background: "oklch(0.32 0.012 270 / 0.98)",
			backgroundClip: "padding-box",
		},
	},
	{ dark: true },
);

const monokaiHighlight = HighlightStyle.define([
	{ tag: t.keyword, color: "#f92672" },
	{
		tag: [t.name, t.deleted, t.character, t.macroName],
		color: "#f8f8f2",
	},
	{ tag: [t.function(t.variableName), t.labelName], color: "#a6e22e" },
	{ tag: [t.propertyName], color: "#a6e22e" },
	{ tag: [t.color, t.constant(t.name), t.standard(t.name)], color: "#ae81ff" },
	{ tag: [t.definition(t.name), t.separator], color: "#f8f8f2" },
	{
		tag: [
			t.typeName,
			t.className,
			t.changed,
			t.annotation,
			t.modifier,
			t.self,
			t.namespace,
		],
		color: "#66d9ef",
		fontStyle: "italic",
	},
	{
		tag: [t.number, t.bool, t.null, t.atom],
		color: "#ae81ff",
	},
	{
		tag: [t.operator, t.operatorKeyword, t.url, t.escape, t.regexp, t.link],
		color: "#f92672",
	},
	{ tag: [t.meta, t.comment], color: "#75715e", fontStyle: "italic" },
	{ tag: t.string, color: "#e6db74" },
	{ tag: t.strong, fontWeight: "bold" },
	{ tag: t.emphasis, fontStyle: "italic" },
	{ tag: t.invalid, color: "#f92672", textDecoration: "underline" },
]);

const JS_COMPLETIONS: Completion[] = [
	{ label: "waluna.html.parse", type: "function", detail: "(rawHtml)" },
	{ label: "waluna.crypto.md5", type: "function", detail: "(input)" },
	{ label: "waluna.crypto.sha256", type: "function", detail: "(input)" },
	{ label: "waluna.crypto.hmacSha256", type: "function", detail: "(key, data)" },
	{
		label: "waluna.crypto.aesEncrypt",
		type: "function",
		detail: "(data, key, iv)",
	},
	{
		label: "waluna.crypto.aesDecrypt",
		type: "function",
		detail: "(data, key, iv)",
	},
	{ label: "waluna.bytes.fromBase64", type: "function", detail: "(str)" },
	{ label: "waluna.bytes.toBase64", type: "function", detail: "(bytes)" },
	{ label: "waluna.bytes.fromHex", type: "function", detail: "(hex)" },
	{ label: "waluna.bytes.toHex", type: "function", detail: "(bytes)" },
	{ label: "waluna.text.unpack", type: "function", detail: "(packedJs)" },
	{ label: "waluna.media.parseTitle", type: "function", detail: "(filename)" },
	{ label: "waluna.ids.resolve", type: "function", detail: "(query)" },
	{ label: "waluna.feed.parse", type: "function", detail: "(xml)" },
	{ label: "waluna.torrent.toMagnet", type: "function", detail: "(input)" },
	{ label: "waluna.browser.available", type: "function", detail: "()" },
	{ label: "waluna.browser.fetch", type: "function", detail: "(url, opts?)" },
	{ label: "waluna.config.get", type: "function", detail: "(key)" },
	{ label: "waluna.config.all", type: "function", detail: "()" },
	{ label: "waluna.store.get", type: "function", detail: "(key)" },
	{ label: "waluna.store.set", type: "function", detail: "(key, value)" },
	{ label: "waluna.store.del", type: "function", detail: "(key)" },
	{ label: "globalThis.source", type: "variable" },
	{ label: "console.log", type: "function" },
];

const LUA_COMPLETIONS: Completion[] = [
	{ label: "waluna.log.info", type: "function", detail: "(data)" },
	{ label: "waluna.log.warn", type: "function", detail: "(data)" },
	{ label: "waluna.log.error", type: "function", detail: "(data)" },
	{ label: "waluna.storage.get", type: "function", detail: "(key)" },
	{ label: "waluna.storage.set", type: "function", detail: "(key, value)" },
	{ label: "waluna.http.request", type: "function", detail: "(opts)" },
	{ label: "waluna.skip.set_segments", type: "function", detail: "(segments)" },
	{ label: "waluna.skip.clear", type: "function", detail: "()" },
	{ label: "waluna.db.query", type: "function", detail: "(sql, params?)" },
	{ label: "waluna.db.exec", type: "function", detail: "(sql, params?)" },
	{ label: "waluna.fs.read_text", type: "function", detail: "(path)" },
	{ label: "waluna.fs.write_text", type: "function", detail: "(path, text)" },
	{ label: "waluna.ids.resolve", type: "function", detail: "(query)" },
	{ label: "waluna.schedule.every", type: "function", detail: "(opts)" },
	{ label: "waluna.schedule.cron", type: "function", detail: "(opts)" },
	{ label: "waluna.ui.toast", type: "function", detail: "(opts)" },
	{ label: "waluna.ui.notify", type: "function", detail: "(opts)" },
	{ label: "waluna.ui.navigate", type: "function", detail: "(route)" },
	{ label: "waluna.ui.clear_notifications", type: "function", detail: "()" },
	{ label: "waluna.ui.add_button", type: "function", detail: "(opts)" },
	{ label: "waluna.ui.add_command", type: "function", detail: "(opts)" },
	{ label: "waluna.ui.update_slot", type: "function", detail: "(id, patch)" },
	{ label: "waluna.ui.set_state", type: "function", detail: "(key, value)" },
	{ label: "waluna.ui.open_modal", type: "function", detail: "(opts)" },
	{ label: "filter_metadata", type: "keyword", detail: "(ctx, payload)" },
	{ label: "filter_episodes", type: "keyword", detail: "(ctx, payload)" },
	{ label: "filter_streams", type: "keyword", detail: "(ctx, payload)" },
	{ label: "filter_playback", type: "keyword", detail: "(ctx, payload)" },
	{ label: "filter_presence", type: "keyword", detail: "(ctx, payload)" },
];

function walunaCompletions(lang: EditorLang) {
	if (lang === "json" || lang === "text") {
		return () => null;
	}
	const options = lang === "js" ? JS_COMPLETIONS : LUA_COMPLETIONS;
	return (context: CompletionContext) => {
		const word = context.matchBefore(/[\w.]+/);
		if (!word || (word.from === word.to && !context.explicit)) return null;
		return { from: word.from, options };
	};
}

export { MonokaiJson } from "@/components/ui/monokai-json";

interface CodeEditorProps {
	value: string;
	lang: EditorLang;
	onChange: (value: string) => void;
	onRun: () => void;
	onSave: () => void;
	className?: string;
}

export function CodeEditor({
	value,
	lang,
	onChange,
	onRun,
	onSave,
	className,
}: CodeEditorProps) {
	const { t: tr } = useI18n();
	const hostRef = useRef<HTMLDivElement | null>(null);
	const viewRef = useRef<EditorView | null>(null);
	const langCompartment = useMemo(() => new Compartment(), []);
	const phrasesCompartment = useMemo(() => new Compartment(), []);
	const onChangeRef = useRef(onChange);
	const onRunRef = useRef(onRun);
	const onSaveRef = useRef(onSave);

	onChangeRef.current = onChange;
	onRunRef.current = onRun;
	onSaveRef.current = onSave;

	const editorPhrases = useMemo(
		() => ({
			Find: tr("playground.editor.find"),
			Replace: tr("playground.editor.replace"),
			next: tr("playground.editor.next"),
			previous: tr("playground.editor.previous"),
			all: tr("playground.editor.all"),
			"match case": tr("playground.editor.matchCase"),
			regexp: tr("playground.editor.regexp"),
			"by word": tr("playground.editor.byWord"),
			replace: tr("playground.editor.replaceOne"),
			"replace all": tr("playground.editor.replaceAll"),
			close: tr("playground.editor.close"),
			"Go to line": tr("playground.editor.goToLine"),
			go: tr("playground.editor.go"),
			"current match": tr("playground.editor.currentMatch"),
			"on line": tr("playground.editor.onLine"),
			"replaced $ matches": tr("playground.editor.replacedMatches"),
			"replaced match on line $": tr("playground.editor.replacedMatchOnLine"),
		}),
		[tr],
	);
	const editorPhrasesRef = useRef(editorPhrases);
	editorPhrasesRef.current = editorPhrases;

	useEffect(() => {
		const host = hostRef.current;
		if (!host) return;
		const languageExt =
			lang === "lua"
				? StreamLanguage.define(lua)
				: lang === "text"
					? []
					: javascript();

		const state = EditorState.create({
			doc: value,
			extensions: [
				lineNumbers(),
				highlightActiveLineGutter(),
				highlightActiveLine(),
				foldGutter(),
				history(),
				drawSelection(),
				dropCursor(),
				EditorState.allowMultipleSelections.of(true),
				EditorState.tabSize.of(2),
				indentOnInput(),
				bracketMatching(),
				closeBrackets(),
				rectangularSelection(),
				crosshairCursor(),
				highlightSelectionMatches(),
				autocompletion({ override: [walunaCompletions(lang)] }),
				langCompartment.of(languageExt),
				phrasesCompartment.of(EditorState.phrases.of(editorPhrasesRef.current)),
				walunaEditorTheme,
				syntaxHighlighting(monokaiHighlight),
				keymap.of([
					{
						key: "Mod-Enter",
						run: () => {
							onRunRef.current();
							return true;
						},
					},
					{
						key: "Mod-s",
						run: () => {
							onSaveRef.current();
							return true;
						},
					},
					{ key: "Mod-/", run: toggleComment },
					indentWithTab,
					...closeBracketsKeymap,
					...defaultKeymap,
					...searchKeymap,
					...historyKeymap,
					...foldKeymap,
					...completionKeymap,
				]),
				EditorView.updateListener.of((update) => {
					if (update.docChanged) {
						onChangeRef.current(update.state.doc.toString());
					}
				}),
			],
		});

		const view = new EditorView({ state, parent: host });
		viewRef.current = view;
		return () => {
			view.destroy();
			viewRef.current = null;
		};
		// Recreate only when lang or tab key changes; incremental doc sync lives below.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [lang, langCompartment, phrasesCompartment]);

	useEffect(() => {
		const view = viewRef.current;
		if (!view) return;
		view.dispatch({
			effects: phrasesCompartment.reconfigure(
				EditorState.phrases.of(editorPhrases),
			),
		});
	}, [editorPhrases, phrasesCompartment]);

	useEffect(() => {
		const view = viewRef.current;
		if (!view) return;
		const current = view.state.doc.toString();
		if (value !== current) {
			view.dispatch({
				changes: { from: 0, to: current.length, insert: value },
			});
		}
	}, [value]);

	return (
		<div
			ref={hostRef}
			className={cn(
				"min-h-[320px] flex-1 overflow-hidden rounded-xl bg-zinc-950 lg:min-h-0",
				className,
			)}
		/>
	);
}
