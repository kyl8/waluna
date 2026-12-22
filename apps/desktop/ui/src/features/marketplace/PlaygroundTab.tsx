import {
	Check,
	Copy,
	FolderOpen,
	Globe,
	Loader2,
	Play,
	Plus,
	Puzzle,
	Save,
	Terminal,
	Trash2,
	X,
} from "lucide-react";
import {
	type ChangeEvent,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { JsonValue } from "@/server/json";
import {
	fetchPlaygroundPresets,
	type PlaygroundRunResult,
	runPlaygroundPlugin,
	runPlaygroundSource,
} from "@/server/marketplace";
import { MonokaiJson } from "@/components/ui/monokai-json";
import { CodeEditor, type EditorLang } from "./CodeEditor";

const STORAGE_KEY = "waluna:playground:tabs:v3";

type PlaygroundMode = "source" | "plugin";

interface PlaygroundCodeTab {
	id: string;
	name: string;
	mode: PlaygroundMode;
	code: string;
	target: string;
	jsonInput: string;
}

interface PersistedPlaygroundState {
	tabs: PlaygroundCodeTab[];
	activeMode: PlaygroundMode;
	activeByMode: Record<PlaygroundMode, string>;
}

interface FilePickerHandle {
	createWritable: () => Promise<{
		write: (content: string) => Promise<void>;
		close: () => Promise<void>;
	}>;
}

type WindowWithFilePicker = Window & {
	showSaveFilePicker?: (opts: {
		suggestedName: string;
	}) => Promise<FilePickerHandle>;
};

function makeId() {
	return `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function compactJsonInput(raw: string): string {
	const trimmed = raw.trim();
	if (!trimmed) return "";
	try {
		return JSON.stringify(JSON.parse(trimmed));
	} catch {
		return trimmed.replace(/\s+/g, " ");
	}
}

function readSavedState(): PersistedPlaygroundState | null {
	if (typeof window === "undefined") return null;
	try {
		const raw =
			window.localStorage.getItem(STORAGE_KEY) ||
			window.localStorage.getItem("waluna:playground:tabs:v2");
		if (!raw) return null;
		const parsed = JSON.parse(raw) as Record<string, unknown>;
		if (!Array.isArray(parsed.tabs) || parsed.tabs.length === 0) return null;

		const validTabs: PlaygroundCodeTab[] = [];
		for (const item of parsed.tabs) {
			if (!item || typeof item !== "object") continue;
			const rec = item as Record<string, unknown>;
			const mode: PlaygroundMode | null =
				rec.mode === "source" || rec.mode === "plugin"
					? rec.mode
					: rec.lang === "js"
						? "source"
						: rec.lang === "lua"
							? "plugin"
							: null;
			if (
				!mode ||
				typeof rec.id !== "string" ||
				typeof rec.name !== "string" ||
				typeof rec.code !== "string"
			) {
				continue;
			}
			validTabs.push({
				id: rec.id,
				name: rec.name,
				mode,
				code: rec.code,
				target: typeof rec.target === "string" ? rec.target : "",
				jsonInput:
					typeof rec.jsonInput === "string"
						? compactJsonInput(rec.jsonInput)
						: "{}",
			});
		}
		if (validTabs.length === 0) return null;

		const activeMode: PlaygroundMode =
			parsed.activeMode === "plugin" ? "plugin" : "source";
		const savedMap = (parsed.activeByMode ?? {}) as Record<string, unknown>;
		const pickFor = (m: PlaygroundMode) => {
			const candidate = savedMap[m];
			if (
				typeof candidate === "string" &&
				validTabs.some((t) => t.id === candidate && t.mode === m)
			) {
				return candidate;
			}
			return validTabs.find((t) => t.mode === m)?.id ?? "";
		};
		return {
			tabs: validTabs,
			activeMode,
			activeByMode: {
				source: pickFor("source"),
				plugin: pickFor("plugin"),
			},
		};
	} catch {
		return null;
	}
}

function LangIcon({ lang }: { lang: EditorLang }) {
	if (lang === "js") {
		return (
			<svg
				viewBox="0 0 24 24"
				className="block size-3.5 shrink-0"
				aria-hidden="true"
			>
				<rect width="24" height="24" rx="3.5" fill="#F7DF1E" />
				<path
					d="M6.4 18.2l1.65-1c.32.56.61 1.04 1.31 1.04.67 0 1.09-.26 1.09-1.27V10.1h2.04v6.9c0 2.09-1.23 3.04-3.02 3.04-1.62 0-2.55-.84-3.07-1.84zm7.4-.22l1.65-.96c.43.71 1 1.24 2.01 1.24.84 0 1.38-.42 1.38-1.01 0-.7-.56-.95-1.49-1.36l-.51-.22c-1.48-.63-2.46-1.42-2.46-3.09 0-1.54 1.17-2.71 3-2.71 1.3 0 2.24.45 2.91 1.64l-1.59 1.02c-.35-.63-.73-.88-1.32-.88-.6 0-.98.38-.98.88 0 .61.38.86 1.25 1.24l.51.22c1.75.75 2.74 1.51 2.74 3.23 0 1.85-1.45 2.86-3.4 2.86-1.91 0-3.14-.91-3.74-2.1z"
					fill="#1A1A1A"
				/>
			</svg>
		);
	}
	return (
		<svg
			viewBox="0 0 24 24"
			className="block size-3.5 shrink-0"
			aria-hidden="true"
		>
			<circle
				cx="11.5"
				cy="12.5"
				r="10.2"
				fill="none"
				stroke="#8992B5"
				strokeWidth="1.2"
				strokeDasharray="2.2 2"
				opacity="0.6"
			/>
			<circle cx="11.5" cy="12.5" r="7.8" fill="#2C43A8" />
			<circle cx="14.4" cy="9.6" r="2.2" fill="#F8F8F2" />
			<circle cx="19.6" cy="4.4" r="2.3" fill="#4B6BFF" />
		</svg>
	);
}

export function PlaygroundTab() {
	const initial = useMemo(() => readSavedState(), []);
	const [tabs, setTabs] = useState<PlaygroundCodeTab[]>(
		() => initial?.tabs ?? [],
	);
	const [activeMode, setActiveMode] = useState<PlaygroundMode>(
		() => initial?.activeMode ?? "source",
	);
	const [activeByMode, setActiveByMode] = useState<
		Record<PlaygroundMode, string>
	>(() => initial?.activeByMode ?? { source: "", plugin: "" });
	const [renamingId, setRenamingId] = useState<string | null>(null);
	const [renameDraft, setRenameDraft] = useState("");
	const [savedAt, setSavedAt] = useState<"Salvo" | "Salvando..." | "Sem espaço">(
		"Salvo",
	);
	const [running, setRunning] = useState(false);
	const [copied, setCopied] = useState(false);
	const [resultByMode, setResultByMode] = useState<
		Record<PlaygroundMode, PlaygroundRunResult | null>
	>({ source: null, plugin: null });
	const [resultView, setResultView] = useState<"output" | "logs">("output");
	const fileInputRef = useRef<HTMLInputElement | null>(null);

	useEffect(() => {
		const hasSource = tabs.some((t) => t.mode === "source");
		const hasPlugin = tabs.some((t) => t.mode === "plugin");
		if (hasSource && hasPlugin) return;
		let cancelled = false;
		void fetchPlaygroundPresets()
			.then((res) => {
				if (cancelled || !res.ok || !res.data) return;
				const toAdd: PlaygroundCodeTab[] = [];
				if (!hasSource) {
					toAdd.push({
						id: "default-source",
						name: "source.js",
						mode: "source",
						code: res.data.source.code,
						target: res.data.source.method || "search",
						jsonInput: JSON.stringify(res.data.source.args),
					});
				}
				if (!hasPlugin) {
					toAdd.push({
						id: "default-plugin",
						name: "plugin.lua",
						mode: "plugin",
						code: res.data.plugin.code,
						target: res.data.plugin.hook || "on_playground_test",
						jsonInput: JSON.stringify(res.data.plugin.payload),
					});
				}
				if (toAdd.length === 0) return;
				setTabs((prev) => [...prev, ...toAdd]);
				setActiveByMode((prev) => ({
					source:
						prev.source || toAdd.find((t) => t.mode === "source")?.id || "",
					plugin:
						prev.plugin || toAdd.find((t) => t.mode === "plugin")?.id || "",
				}));
			})
			.catch((err) => toast.error(`Falha ao carregar preset: ${String(err)}`));
		return () => {
			cancelled = true;
		};
	}, [tabs]);

	useEffect(() => {
		if (tabs.length === 0) return;
		setSavedAt("Salvando...");
		const timer = window.setTimeout(() => {
			try {
				const payload: PersistedPlaygroundState = {
					tabs,
					activeMode,
					activeByMode,
				};
				window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
				setSavedAt("Salvo");
			} catch {
				setSavedAt("Sem espaço");
			}
		}, 200);
		return () => window.clearTimeout(timer);
	}, [activeByMode, activeMode, tabs]);

	const modeTabs = useMemo(
		() => tabs.filter((t) => t.mode === activeMode),
		[activeMode, tabs],
	);

	const activeTab = useMemo(
		() =>
			modeTabs.find((t) => t.id === activeByMode[activeMode]) ??
			modeTabs[0] ??
			null,
		[activeByMode, activeMode, modeTabs],
	);

	const result = resultByMode[activeMode];
	const lang: EditorLang = activeMode === "source" ? "js" : "lua";
	const lineCount = useMemo(
		() => (activeTab ? activeTab.code.split("\n").length : 0),
		[activeTab],
	);

	const updateActive = useCallback(
		(patch: Partial<PlaygroundCodeTab>) => {
			if (!activeTab) return;
			setTabs((prev) =>
				prev.map((tab) =>
					tab.id === activeTab.id ? { ...tab, ...patch } : tab,
				),
			);
		},
		[activeTab],
	);

	const addTab = () => {
		const index = modeTabs.length + 1;
		const next: PlaygroundCodeTab =
			activeMode === "source"
				? {
						id: makeId(),
						name: `source-${index}.js`,
						mode: "source",
						code: `globalThis.source = {\n  id: "custom-${index}",\n  search(query) {\n    console.log("buscando", query);\n    return [{ id: "1", title: String(query || "") }];\n  },\n};\n`,
						target: "search",
						jsonInput: '["Lain"]',
					}
				: {
						id: makeId(),
						name: `plugin-${index}.lua`,
						mode: "plugin",
						code: `function on_playground_test(ctx, payload)\n  waluna.log.info("Executando " .. waluna.plugin.id)\n  return { ok = true, payload = payload }\nend\n`,
						target: "on_playground_test",
						jsonInput: '{"ok": true}',
					};
		setTabs((prev) => [...prev, next]);
		setActiveByMode((prev) => ({ ...prev, [activeMode]: next.id }));
	};

	const closeTab = (id: string) => {
		if (modeTabs.length <= 1) return;
		const remaining = tabs.filter((t) => t.id !== id);
		const remainingInMode = remaining.filter((t) => t.mode === activeMode);
		setTabs(remaining);
		if (activeByMode[activeMode] === id && remainingInMode[0]) {
			setActiveByMode((prev) => ({
				...prev,
				[activeMode]: remainingInMode[0].id,
			}));
		}
	};

	const commitRename = (id: string) => {
		const clean = renameDraft.trim();
		if (clean) {
			setTabs((prev) =>
				prev.map((t) => (t.id === id ? { ...t, name: clean } : t)),
			);
		}
		setRenamingId(null);
	};

	const handleRun = useCallback(async () => {
		if (!activeTab || running) return;
		let parsed: JsonValue;
		try {
			parsed = JSON.parse(
				activeTab.jsonInput || (activeMode === "source" ? "[]" : "{}"),
			) as JsonValue;
		} catch (err) {
			toast.error(`JSON inválido: ${String(err)}`);
			return;
		}
		setRunning(true);
		try {
			const res =
				activeMode === "source"
					? await runPlaygroundSource({
							sourceId: activeTab.name.replace(/\.[^.]+$/, ""),
							code: activeTab.code,
							method: activeTab.target.trim() || "search",
							args: Array.isArray(parsed) ? parsed : [parsed],
						})
					: await runPlaygroundPlugin({
							pluginId: activeTab.name.replace(/\.[^.]+$/, ""),
							code: activeTab.code,
							hook: activeTab.target.trim() || "on_playground_test",
							payload: parsed,
						});
			setResultByMode((prev) => ({ ...prev, [activeMode]: res }));
			setResultView(
				!res.ok && res.logs && res.logs.length > 0 ? "logs" : "output",
			);
		} catch (err) {
			toast.error(`Erro: ${String(err)}`);
		} finally {
			setRunning(false);
		}
	}, [activeMode, activeTab, running]);

	const handleSaveFile = useCallback(async () => {
		if (!activeTab) return;
		const picker = (window as WindowWithFilePicker).showSaveFilePicker;
		if (picker) {
			try {
				const handle = await picker({ suggestedName: activeTab.name });
				const writable = await handle.createWritable();
				await writable.write(activeTab.code);
				await writable.close();
				toast.success(`Salvo: ${activeTab.name}`);
				return;
			} catch (err) {
				if (err instanceof DOMException && err.name === "AbortError") return;
			}
		}
		const blob = new Blob([activeTab.code], {
			type: "text/plain;charset=utf-8",
		});
		const url = URL.createObjectURL(blob);
		const a = document.createElement("a");
		a.href = url;
		a.download = activeTab.name;
		a.click();
		URL.revokeObjectURL(url);
		toast.success(`Baixado: ${activeTab.name}`);
	}, [activeTab]);

	const handleOpenFile = async (event: ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (!file) return;
		const content = await file.text();
		const targetMode: PlaygroundMode = file.name.toLowerCase().endsWith(".lua")
			? "plugin"
			: "source";
		const next: PlaygroundCodeTab = {
			id: makeId(),
			name: file.name,
			mode: targetMode,
			code: content,
			target: targetMode === "source" ? "search" : "on_playground_test",
			jsonInput: targetMode === "source" ? '["Frieren"]' : "{}",
		};
		setTabs((prev) => [...prev, next]);
		setActiveMode(targetMode);
		setActiveByMode((prev) => ({ ...prev, [targetMode]: next.id }));
	};

	const handleCopyOutput = async () => {
		if (!result) return;
		const text =
			resultView === "output"
				? result.ok
					? JSON.stringify(result.output ?? null, null, 2)
					: (result.error ?? "")
				: JSON.stringify(result.logs ?? [], null, 2);
		try {
			await navigator.clipboard.writeText(text);
			setCopied(true);
			window.setTimeout(() => setCopied(false), 1500);
		} catch {
			toast.error("Não foi possível copiar");
		}
	};

	if (!activeTab) {
		return (
			<div className="flex h-full items-center gap-2 text-xs text-zinc-500">
				<Loader2 className="size-3.5 animate-spin" />
				Carregando editor...
			</div>
		);
	}

	const logCount = result?.logs?.length ?? 0;

	return (
		<div className="flex h-full min-h-0 flex-col gap-3 lg:overflow-hidden">
			{/* Compact top bar: mode switcher + file/run actions */}
			<div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
				<div className="flex items-center gap-3">
					<div className="inline-flex items-center gap-0.5 rounded-lg bg-zinc-900/80 p-0.5">
						<button
							type="button"
							onClick={() => setActiveMode("source")}
							aria-pressed={activeMode === "source"}
							className={cn(
								"inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition",
								activeMode === "source"
									? "bg-zinc-800 text-zinc-100"
									: "text-zinc-500 hover:text-zinc-200",
							)}
						>
							<Globe className="size-3.5" />
							Sources
						</button>
						<button
							type="button"
							onClick={() => setActiveMode("plugin")}
							aria-pressed={activeMode === "plugin"}
							className={cn(
								"inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition",
								activeMode === "plugin"
									? "bg-zinc-800 text-zinc-100"
									: "text-zinc-500 hover:text-zinc-200",
							)}
						>
							<Puzzle className="size-3.5" />
							Plugins
						</button>
					</div>

					<span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500">
						<span
							className={cn(
								"size-1.5 rounded-full",
								savedAt === "Salvo"
									? "bg-emerald-400/80"
									: savedAt === "Salvando..."
										? "bg-amber-400"
										: "bg-red-400",
							)}
						/>
						{savedAt}
					</span>
				</div>

				<div className="flex items-center gap-1.5">
					<button
						type="button"
						onClick={() => fileInputRef.current?.click()}
						className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-900/70 px-2.5 text-xs font-medium text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
					>
						<FolderOpen className="size-3.5" />
						Abrir
					</button>
					<button
						type="button"
						onClick={() => void handleSaveFile()}
						className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-900/70 px-2.5 text-xs font-medium text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
					>
						<Save className="size-3.5" />
						Salvar
					</button>
					<button
						type="button"
						disabled={running || !activeTab.code.trim()}
						onClick={() => void handleRun()}
						className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-300 px-3.5 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-50"
					>
						{running ? (
							<Loader2 className="size-3.5 animate-spin" />
						) : (
							<Play className="size-3.5 fill-current" />
						)}
						Executar
					</button>
					<input
						ref={fileInputRef}
						type="file"
						accept=".js,.mjs,.lua,.txt"
						onChange={(e) => void handleOpenFile(e)}
						className="hidden"
					/>
				</div>
			</div>

			{/* Unified 2-pane IDE workbench (Waluna black chrome, Monokai syntax only) */}
			<div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(0,1fr)_390px] lg:overflow-hidden">
				{/* Left pane: Editor frame */}
				<section className="flex min-h-[420px] min-w-0 flex-col overflow-hidden rounded-xl bg-white/[0.025] lg:min-h-0">
					{/* Tab strip */}
					<div className="flex h-10 shrink-0 items-center gap-1 bg-white/[0.02] px-2">
						<div className="player-settings-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
							{modeTabs.map((tab) => {
								const active = tab.id === activeTab.id;
								return (
									<div
										key={tab.id}
										className={cn(
											"inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium leading-none transition-colors",
											active
												? "bg-zinc-950 text-zinc-100"
												: "text-zinc-500 hover:bg-zinc-900/70 hover:text-zinc-200",
										)}
									>
										{renamingId === tab.id ? (
											<input
												type="text"
												value={renameDraft}
												autoFocus
												onChange={(e) => setRenameDraft(e.target.value)}
												onBlur={() => commitRename(tab.id)}
												onKeyDown={(e) => {
													if (e.key === "Enter") commitRename(tab.id);
													if (e.key === "Escape") setRenamingId(null);
												}}
												className="w-28 bg-transparent font-mono text-xs leading-none text-zinc-100 outline-none"
											/>
										) : (
											<button
												type="button"
												onClick={() =>
													setActiveByMode((prev) => ({
														...prev,
														[activeMode]: tab.id,
													}))
												}
												onDoubleClick={() => {
													setRenamingId(tab.id);
													setRenameDraft(tab.name);
												}}
												className="inline-flex h-full items-center gap-1.5 leading-none"
											>
												<LangIcon lang={lang} />
												<span className="leading-none">{tab.name}</span>
											</button>
										)}
										{modeTabs.length > 1 && (
											<button
												type="button"
												onClick={() => closeTab(tab.id)}
												aria-label={`Fechar ${tab.name}`}
												className="inline-flex size-4 items-center justify-center rounded text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-100"
											>
												<X className="size-3" />
											</button>
										)}
									</div>
								);
							})}
						</div>
						<button
							type="button"
							onClick={addTab}
							aria-label="Nova aba"
							className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-zinc-500 transition hover:bg-zinc-900 hover:text-zinc-100"
						>
							<Plus className="size-3.5" />
						</button>
					</div>

					{/* Invocation bar: labeled Método/Hook + Args/Payload */}
					<div className="grid shrink-0 gap-2 bg-white/[0.015] px-2.5 py-2 sm:grid-cols-[210px_1fr]">
						<label className="flex h-8 items-center gap-2 rounded-lg bg-zinc-950 px-2.5 focus-within:bg-zinc-900">
							<span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
								{activeMode === "source" ? "Método" : "Hook"}
							</span>
							<input
								type="text"
								value={activeTab.target}
								onChange={(e) => updateActive({ target: e.target.value })}
								placeholder={
									activeMode === "source" ? "search" : "on_playground_test"
								}
								className="min-w-0 flex-1 bg-transparent font-mono text-xs text-zinc-100 placeholder:text-zinc-600 outline-none"
							/>
						</label>
						<label className="flex h-8 items-center gap-2 rounded-lg bg-zinc-950 px-2.5 focus-within:bg-zinc-900">
							<span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
								{activeMode === "source" ? "Args" : "Payload"}
							</span>
							<input
								type="text"
								value={activeTab.jsonInput}
								onChange={(e) => updateActive({ jsonInput: e.target.value })}
								placeholder={
									activeMode === "source" ? '["Frieren"]' : '{"query":"Frieren"}'
								}
								className="min-w-0 flex-1 bg-transparent font-mono text-xs text-zinc-200 placeholder:text-zinc-600 outline-none"
							/>
						</label>
					</div>

					{/* CodeMirror 6 (Waluna black canvas + Monokai syntax) */}
					<CodeEditor
						key={activeTab.id}
						value={activeTab.code}
						lang={lang}
						onChange={(code) => updateActive({ code })}
						onRun={() => void handleRun()}
						onSave={() => void handleSaveFile()}
						className="min-h-0 flex-1 rounded-none"
					/>

					{/* Subtle statusbar */}
					<div className="flex h-7 shrink-0 items-center justify-between gap-2 bg-white/[0.02] px-3 font-mono text-[10.5px] text-zinc-500">
						<div className="flex items-center gap-3">
							<span>{activeMode === "source" ? "QuickJS" : "Lua 5.4"}</span>
							<span className="tabular-nums">{lineCount} linhas</span>
						</div>
						<span className="hidden truncate sm:inline">
							Ctrl+Enter executar · Ctrl+S salvar · Ctrl+F buscar
						</span>
					</div>
				</section>

				{/* Right pane: Saída / Logs */}
				<aside className="flex min-h-[260px] flex-col overflow-hidden rounded-xl bg-white/[0.025] lg:min-h-0">
					<div className="flex h-10 shrink-0 items-center justify-between gap-2 bg-white/[0.02] px-2.5">
						<div className="flex items-center gap-1">
							<button
								type="button"
								onClick={() => setResultView("output")}
								className={cn(
									"h-7 rounded-md px-2.5 text-xs font-semibold transition",
									resultView === "output"
										? "bg-zinc-950 text-zinc-100"
										: "text-zinc-500 hover:text-zinc-200",
								)}
							>
								Saída
							</button>
							<button
								type="button"
								onClick={() => setResultView("logs")}
								className={cn(
									"inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition",
									resultView === "logs"
										? "bg-zinc-950 text-zinc-100"
										: "text-zinc-500 hover:text-zinc-200",
								)}
							>
								Logs
								<span className="rounded-full bg-zinc-900 px-1.5 text-[10px] tabular-nums text-zinc-300">
									{logCount}
								</span>
							</button>
						</div>

						<div className="flex items-center gap-1.5">
							{result && (
								<span className="inline-flex items-center gap-1.5 pr-1 font-mono text-[11px] tabular-nums">
									<span
										className={cn(
											"size-1.5 rounded-full",
											result.ok ? "bg-emerald-400" : "bg-red-400",
										)}
									/>
									<span
										className={result.ok ? "text-emerald-300" : "text-red-400"}
									>
										{result.ok ? "OK" : "Erro"}
									</span>
									{typeof result.elapsedMs === "number" && (
										<span className="text-zinc-500">{result.elapsedMs}ms</span>
									)}
								</span>
							)}
							{result && (
								<>
									<button
										type="button"
										onClick={() => void handleCopyOutput()}
										aria-label="Copiar saída"
										className="inline-flex size-7 items-center justify-center rounded-md text-zinc-500 transition hover:bg-zinc-900 hover:text-zinc-100"
									>
										{copied ? (
											<Check className="size-3.5 text-emerald-400" />
										) : (
											<Copy className="size-3.5" />
										)}
									</button>
									<button
										type="button"
										onClick={() =>
											setResultByMode((prev) => ({
												...prev,
												[activeMode]: null,
											}))
										}
										aria-label="Limpar saída"
										className="inline-flex size-7 items-center justify-center rounded-md text-zinc-500 transition hover:bg-zinc-900 hover:text-red-400"
									>
										<Trash2 className="size-3.5" />
									</button>
								</>
							)}
						</div>
					</div>

					<div className="player-settings-scrollbar min-h-0 flex-1 overflow-auto bg-zinc-950 p-3.5">
						{!result ? (
							<div className="flex h-full flex-col items-center justify-center gap-2 text-center text-zinc-600">
								<Terminal className="size-5 opacity-60" />
								<p className="text-xs">Execute para ver saída e logs</p>
							</div>
						) : (
							<pre className="whitespace-pre-wrap break-words font-mono text-[12px] leading-relaxed text-[#f8f8f2]">
								{resultView === "output" ? (
									result.ok ? (
										<MonokaiJson
											value={JSON.stringify(result.output ?? null, null, 2)}
										/>
									) : (
										<span className="text-[#f92672]">
											{result.error ?? "Erro desconhecido"}
										</span>
									)
								) : logCount > 0 ? (
									<MonokaiJson value={JSON.stringify(result.logs, null, 2)} />
								) : (
									<span className="italic text-zinc-600">Sem logs.</span>
								)}
							</pre>
						)}
					</div>
				</aside>
			</div>
		</div>
	);
}
