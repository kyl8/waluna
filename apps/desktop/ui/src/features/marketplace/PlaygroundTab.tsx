import {
	AlertTriangle,
	ArrowRight,
	Check,
	Copy,
	FolderOpen,
	Globe,
	Loader2,
	PanelLeft,
	PanelRight,
	Play,
	Plus,
	Puzzle,
	RotateCcw,
	Save,
	Terminal,
	Trash2,
	X,
} from "lucide-react";
import {
	type CSSProperties,
	type ChangeEvent,
	type PointerEvent as ReactPointerEvent,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { toast } from "sonner";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { JsonValue } from "@/server/json";
import {
	fetchPlaygroundPresets,
	type PlaygroundRunResult,
	runPlaygroundPlugin,
	runPlaygroundSource,
} from "@/server/marketplace";
import {
	applyPluginCodeFn,
	discardPluginCodeDraftFn,
	type ExtensionFileEntry,
	getPluginCodeFn,
	type PluginInfo,
	savePluginCodeDraftFn,
} from "@/server/plugins";
import {
	applySourceCodeFn,
	discardSourceCodeDraftFn,
	getSourceCodeFn,
	type SourceInfo,
	saveSourceCodeDraftFn,
} from "@/server/sources";
import { MonokaiJson } from "@/components/ui/monokai-json";
import { CodeEditor, type EditorLang } from "./CodeEditor";
import {
	detectLangFromFileName,
	FileTypeIcon,
	PlaygroundFileTree,
} from "./PlaygroundFileTree";

const STORAGE_KEY = "waluna:playground:tabs:v3";
const LAYOUT_STORAGE_KEY = "waluna:playground:layout:v1";

const DEFAULT_EXPLORER_WIDTH = 192;
const MIN_EXPLORER_WIDTH = 136;
const MAX_EXPLORER_WIDTH = 360;

const DEFAULT_OUTPUT_WIDTH = 380;
const MIN_OUTPUT_WIDTH = 220;
const MIN_EDITOR_WIDTH = 320;

const MIN_WORKBENCH_HEIGHT = 320;
const MAX_WORKBENCH_HEIGHT = 1400;

interface PlaygroundLayoutState {
	explorerWidth: number;
	outputWidth: number;
	outputOpen: boolean;
	workbenchHeight: number | null;
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

function readSavedLayout(): PlaygroundLayoutState {
	const fallback: PlaygroundLayoutState = {
		explorerWidth: DEFAULT_EXPLORER_WIDTH,
		outputWidth: DEFAULT_OUTPUT_WIDTH,
		outputOpen: true,
		workbenchHeight: null,
	};
	try {
		const raw = window.localStorage.getItem(LAYOUT_STORAGE_KEY);
		if (!raw) return fallback;
		const parsed = JSON.parse(raw) as Partial<PlaygroundLayoutState>;
		return {
			explorerWidth:
				typeof parsed.explorerWidth === "number" &&
				Number.isFinite(parsed.explorerWidth)
					? clamp(
							parsed.explorerWidth,
							MIN_EXPLORER_WIDTH,
							MAX_EXPLORER_WIDTH,
						)
					: fallback.explorerWidth,
			outputWidth:
				typeof parsed.outputWidth === "number" &&
				Number.isFinite(parsed.outputWidth)
					? clamp(parsed.outputWidth, MIN_OUTPUT_WIDTH, 960)
					: fallback.outputWidth,
			outputOpen:
				typeof parsed.outputOpen === "boolean"
					? parsed.outputOpen
					: fallback.outputOpen,
			workbenchHeight:
				typeof parsed.workbenchHeight === "number" &&
				Number.isFinite(parsed.workbenchHeight)
					? clamp(
							parsed.workbenchHeight,
							MIN_WORKBENCH_HEIGHT,
							MAX_WORKBENCH_HEIGHT,
						)
					: null,
		};
	} catch {
		return fallback;
	}
}

type PlaygroundMode = "source" | "plugin";

export type OpenExtensionDraftRequest =
	| { kind: "plugin"; plugin: PluginInfo; nonce: number }
	| { kind: "source"; source: SourceInfo; nonce: number };

interface InstalledExtensionDraftMeta {
	kind: PlaygroundMode;
	id: string;
	name: string;
	version: string;
	entry: string;
	file: string;
	draftFileName: string;
	installedCode: string;
}

interface PlaygroundCodeTab {
	id: string;
	name: string;
	mode: PlaygroundMode;
	code: string;
	target: string;
	jsonInput: string;
	installedExtension?: InstalledExtensionDraftMeta;
}

interface PlaygroundTabProps {
	openExtensionRequest?: OpenExtensionDraftRequest | null;
	onInstalledExtensionApplied?: (kind: PlaygroundMode, id: string) => void;
	onCustomHeightChange?: (hasCustomHeight: boolean) => void;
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
			let installedExtension: InstalledExtensionDraftMeta | undefined;
			const rawMeta = rec.installedExtension ?? rec.installedPlugin;
			if (rawMeta && typeof rawMeta === "object") {
				const meta = rawMeta as Record<string, unknown>;
				if (
					typeof meta.id === "string" &&
					typeof meta.name === "string" &&
					typeof meta.entry === "string" &&
					typeof meta.installedCode === "string"
				) {
					const extKind: PlaygroundMode =
						meta.kind === "source" || mode === "source" ? "source" : "plugin";
					const fileRel =
						typeof meta.file === "string" && meta.file.trim()
							? meta.file.trim()
							: meta.entry.replace(/^\.\//, "");
					const baseFile = fileRel.split("/").pop() || fileRel;
					installedExtension = {
						kind: extKind,
						id: meta.id,
						name: meta.name,
						version: typeof meta.version === "string" ? meta.version : "",
						entry: meta.entry,
						file: fileRel,
						draftFileName:
							typeof meta.draftFileName === "string"
								? meta.draftFileName
								: `${baseFile}.tmp`,
						installedCode: meta.installedCode,
					};
				}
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
				installedExtension,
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

function summarizeLineDelta(before: string, after: string) {
	const beforeLines = before.split("\n");
	const afterLines = after.split("\n");
	const maxLen = Math.max(beforeLines.length, afterLines.length);
	let changed = 0;
	for (let i = 0; i < maxLen; i += 1) {
		if (beforeLines[i] !== afterLines[i]) changed += 1;
	}
	return {
		delta: afterLines.length - beforeLines.length,
		changed,
		beforeCount: beforeLines.length,
		afterCount: afterLines.length,
	};
}

export function PlaygroundTab({
	openExtensionRequest,
	onInstalledExtensionApplied,
	onCustomHeightChange,
}: PlaygroundTabProps = {}) {
	const { t } = useI18n();
	const initial = useMemo(() => readSavedState(), []);
	const initialLayout = useMemo(() => readSavedLayout(), []);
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
	const [savedAt, setSavedAt] = useState<"saved" | "saving" | "no_space">(
		"saved",
	);
	const [draftSyncState, setDraftSyncState] = useState<
		"synced" | "saving" | "error"
	>("synced");
	const [loadingExtId, setLoadingExtId] = useState<string | null>(null);
	const [loadingFilePath, setLoadingFilePath] = useState<string | null>(null);
	const [filesByExt, setFilesByExt] = useState<
		Record<string, ExtensionFileEntry[]>
	>({});
	const [explorerOpen, setExplorerOpen] = useState(true);
	const [explorerWidth, setExplorerWidth] = useState(
		() => initialLayout.explorerWidth,
	);
	const [outputWidth, setOutputWidth] = useState(
		() => initialLayout.outputWidth,
	);
	const [outputOpen, setOutputOpen] = useState(() => initialLayout.outputOpen);
	const [workbenchHeight, setWorkbenchHeight] = useState<number | null>(
		() => initialLayout.workbenchHeight,
	);
	const [activeDrag, setActiveDrag] = useState<
		"explorer" | "output" | "height" | null
	>(null);
	const workbenchRef = useRef<HTMLDivElement | null>(null);
	const editorBodyRef = useRef<HTMLDivElement | null>(null);
	const [confirmApplyTabId, setConfirmApplyTabId] = useState<string | null>(
		null,
	);
	const [applyingInstalled, setApplyingInstalled] = useState(false);
	const [running, setRunning] = useState(false);
	const [copied, setCopied] = useState(false);
	const [resultByMode, setResultByMode] = useState<
		Record<PlaygroundMode, PlaygroundRunResult | null>
	>({ source: null, plugin: null });
	const [resultView, setResultView] = useState<"output" | "logs">("output");
	const fileInputRef = useRef<HTMLInputElement | null>(null);

	useEffect(() => {
		onCustomHeightChange?.(workbenchHeight !== null);
	}, [onCustomHeightChange, workbenchHeight]);

	useEffect(() => {
		const timer = window.setTimeout(() => {
			try {
				const payload: PlaygroundLayoutState = {
					explorerWidth,
					outputWidth,
					outputOpen,
					workbenchHeight,
				};
				window.localStorage.setItem(
					LAYOUT_STORAGE_KEY,
					JSON.stringify(payload),
				);
			} catch {
				// ignore quota errors
			}
		}, 150);
		return () => window.clearTimeout(timer);
	}, [explorerWidth, outputOpen, outputWidth, workbenchHeight]);

	const startResize = useCallback(
		(
			kind: "explorer" | "output" | "height",
			event: ReactPointerEvent<HTMLDivElement>,
		) => {
			if (event.button !== 0) return;
			event.preventDefault();
			const startX = event.clientX;
			const startY = event.clientY;
			const startExplorerWidth = explorerWidth;
			const startOutputWidth = outputWidth;
			const startHeight =
				workbenchHeight ??
				Math.round(
					workbenchRef.current?.getBoundingClientRect().height ?? 560,
				);
			const prevCursor = document.body.style.cursor;
			const prevSelect = document.body.style.userSelect;
			document.body.style.cursor =
				kind === "height" ? "row-resize" : "col-resize";
			document.body.style.userSelect = "none";
			setActiveDrag(kind);

			const handleMove = (moveEvent: PointerEvent) => {
				if (kind === "explorer") {
					const containerWidth =
						editorBodyRef.current?.getBoundingClientRect().width ?? 800;
					const maxW = Math.min(
						MAX_EXPLORER_WIDTH,
						Math.max(MIN_EXPLORER_WIDTH, containerWidth - 220),
					);
					const next = clamp(
						Math.round(startExplorerWidth + (moveEvent.clientX - startX)),
						MIN_EXPLORER_WIDTH,
						maxW,
					);
					setExplorerWidth(next);
				} else if (kind === "output") {
					const containerWidth =
						workbenchRef.current?.getBoundingClientRect().width ?? 1200;
					const maxW = Math.max(
						MIN_OUTPUT_WIDTH,
						Math.round(containerWidth - MIN_EDITOR_WIDTH),
					);
					const next = clamp(
						Math.round(startOutputWidth - (moveEvent.clientX - startX)),
						MIN_OUTPUT_WIDTH,
						maxW,
					);
					setOutputWidth(next);
				} else {
					const next = clamp(
						Math.round(startHeight + (moveEvent.clientY - startY)),
						MIN_WORKBENCH_HEIGHT,
						MAX_WORKBENCH_HEIGHT,
					);
					setWorkbenchHeight(next);
				}
			};

			const handleUp = () => {
				document.body.style.cursor = prevCursor;
				document.body.style.userSelect = prevSelect;
				setActiveDrag(null);
				window.removeEventListener("pointermove", handleMove);
				window.removeEventListener("pointerup", handleUp);
				window.removeEventListener("pointercancel", handleUp);
			};

			window.addEventListener("pointermove", handleMove);
			window.addEventListener("pointerup", handleUp);
			window.addEventListener("pointercancel", handleUp);
		},
		[explorerWidth, outputWidth, workbenchHeight],
	);

	const openInstalledFile = useCallback(
		async (
			kind: PlaygroundMode,
			id: string,
			fallbackName: string,
			fallbackVersion: string,
			fallbackEntry: string,
			fallbackHooks: string[] | undefined,
			file?: string,
			isCancelled?: () => boolean,
		) => {
			if (kind === "plugin") {
				const res = await getPluginCodeFn({ data: { id, file } });
				if (isCancelled?.()) return;
				if (!res.ok) {
					throw new Error(
						res.error || t("playground.toast.openPluginCodeError"),
					);
				}
				const fileRel =
					res.file || file || res.entry?.replace(/^\.\//, "") || "plugin.lua";
				const draftFileName =
					res.draftFileName || `${fileRel.split("/").pop() || fileRel}.tmp`;
				const workingCode = res.hasDraft
					? (res.draftCode ?? res.installedCode)
					: res.installedCode;
				if (!res.hasDraft) {
					await savePluginCodeDraftFn({
						data: { id: res.pluginId, code: workingCode, file: fileRel },
					}).catch(() => {});
				}
				if (isCancelled?.()) return;

				const extKey = `plugin:${res.pluginId}`;
				if (Array.isArray(res.files)) {
					setFilesByExt((prev) => ({ ...prev, [extKey]: res.files }));
				}
				const tabId = `installed-plugin:${res.pluginId}:${fileRel}`;
				const meta: InstalledExtensionDraftMeta = {
					kind: "plugin",
					id: res.pluginId,
					name: res.pluginName || fallbackName,
					version: res.version || fallbackVersion,
					entry: res.entry || fallbackEntry || "plugin.lua",
					file: fileRel,
					draftFileName,
					installedCode: res.installedCode,
				};
				const defaultHook =
					res.hooks?.[0] || fallbackHooks?.[0] || "on_playground_test";

				setTabs((prev) => {
					const existing = prev.find(
						(t) =>
							t.id === tabId ||
							(t.installedExtension?.kind === "plugin" &&
								t.installedExtension?.id === res.pluginId &&
								t.installedExtension?.file === fileRel),
					);
					if (existing) {
						return prev.map((t) =>
							t.id === existing.id
								? {
										...t,
										name: draftFileName,
										code: workingCode,
										installedExtension: meta,
									}
								: t,
						);
					}
					return [
						...prev,
						{
							id: tabId,
							name: draftFileName,
							mode: "plugin",
							code: workingCode,
							target: defaultHook,
							jsonInput: "{}",
							installedExtension: meta,
						},
					];
				});
				setActiveMode("plugin");
				setActiveByMode((prev) => ({ ...prev, plugin: tabId }));
				setDraftSyncState("synced");
				return;
			}

			const res = await getSourceCodeFn({ data: { id, file } });
			if (isCancelled?.()) return;
			if (!res.ok) {
				throw new Error(res.error || t("playground.toast.openSourceCodeError"));
			}
			const fileRel =
				res.file || file || res.entry?.replace(/^\.\//, "") || `${id}.js`;
			const draftFileName =
				res.draftFileName || `${fileRel.split("/").pop() || fileRel}.tmp`;
			const workingCode = res.hasDraft
				? (res.draftCode ?? res.installedCode)
				: res.installedCode;
			if (!res.hasDraft) {
				await saveSourceCodeDraftFn({
					data: { id: res.sourceId, code: workingCode, file: fileRel },
				}).catch(() => {});
			}
			if (isCancelled?.()) return;

			const extKey = `source:${res.sourceId}`;
			if (Array.isArray(res.files)) {
				setFilesByExt((prev) => ({ ...prev, [extKey]: res.files }));
			}
			const tabId = `installed-source:${res.sourceId}:${fileRel}`;
			const meta: InstalledExtensionDraftMeta = {
				kind: "source",
				id: res.sourceId,
				name: res.sourceName || fallbackName,
				version: res.version || fallbackVersion,
				entry: res.entry || fallbackEntry || `${res.sourceId}.js`,
				file: fileRel,
				draftFileName,
				installedCode: res.installedCode,
			};

			setTabs((prev) => {
				const existing = prev.find(
					(t) =>
						t.id === tabId ||
						(t.installedExtension?.kind === "source" &&
							t.installedExtension?.id === res.sourceId &&
							t.installedExtension?.file === fileRel),
				);
				if (existing) {
					return prev.map((t) =>
						t.id === existing.id
							? {
									...t,
									name: draftFileName,
									code: workingCode,
									installedExtension: meta,
								}
							: t,
					);
				}
				return [
					...prev,
					{
						id: tabId,
						name: draftFileName,
						mode: "source",
						code: workingCode,
						target: "search",
						jsonInput: '["Frieren"]',
						installedExtension: meta,
					},
				];
			});
			setActiveMode("source");
			setActiveByMode((prev) => ({ ...prev, source: tabId }));
			setDraftSyncState("synced");
		},
		[t],
	);

	// Open an installed plugin or source inside Playground (StrictMode-safe!)
	useEffect(() => {
		if (!openExtensionRequest) return;
		let cancelled = false;
		const req = openExtensionRequest;
		const extId = req.kind === "plugin" ? req.plugin.id : req.source.id;
		setActiveMode(req.kind);
		setLoadingExtId(extId);

		const run =
			req.kind === "plugin"
				? openInstalledFile(
						"plugin",
						req.plugin.id,
						req.plugin.name,
						req.plugin.version,
						req.plugin.entry,
						req.plugin.hooks,
						undefined,
						() => cancelled,
					)
				: openInstalledFile(
						"source",
						req.source.id,
						req.source.name,
						req.source.version || "1.0.0",
						req.source.file || `${req.source.id}.js`,
						undefined,
						undefined,
						() => cancelled,
					);

		void run
			.catch((err) => {
				if (!cancelled) {
					toast.error(
						t("playground.toast.openCodeError", { error: String(err) }),
					);
				}
			})
			.finally(() => {
				setLoadingExtId((prev) => (prev === extId ? null : prev));
			});

		return () => {
			cancelled = true;
			setLoadingExtId((prev) => (prev === extId ? null : prev));
		};
	}, [openExtensionRequest, openInstalledFile, t]);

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
			.catch((err) =>
				toast.error(t("playground.toast.presetError", { error: String(err) })),
			);
		return () => {
			cancelled = true;
		};
	}, [t, tabs]);

	useEffect(() => {
		if (tabs.length === 0) return;
		setSavedAt("saving");
		const timer = window.setTimeout(() => {
			try {
				const payload: PersistedPlaygroundState = {
					tabs,
					activeMode,
					activeByMode,
				};
				window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
				setSavedAt("saved");
			} catch {
				setSavedAt("no_space");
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

	// Persist installed-extension edits strictly to <file>.tmp (never touching live file)
	const activeInstalledKind = activeTab?.installedExtension?.kind ?? null;
	const activeInstalledId = activeTab?.installedExtension?.id ?? null;
	const activeInstalledFile = activeTab?.installedExtension?.file ?? null;
	const activeInstalledCode = activeTab?.installedExtension?.installedCode ?? null;
	const activeCode = activeTab?.code ?? "";

	// Ensure file tree is populated when switching to a persisted installed tab
	const activeExtKey =
		activeInstalledKind && activeInstalledId
			? `${activeInstalledKind}:${activeInstalledId}`
			: null;
	const hasCachedFiles = activeExtKey ? Boolean(filesByExt[activeExtKey]) : false;
	useEffect(() => {
		if (!activeExtKey || !activeInstalledKind || !activeInstalledId || hasCachedFiles)
			return;
		let cancelled = false;
		const req =
			activeInstalledKind === "plugin"
				? getPluginCodeFn({
						data: {
							id: activeInstalledId,
							file: activeInstalledFile ?? undefined,
						},
					})
				: getSourceCodeFn({
						data: {
							id: activeInstalledId,
							file: activeInstalledFile ?? undefined,
						},
					});
		void req
			.then((res) => {
				if (!cancelled && res.ok && Array.isArray(res.files)) {
					setFilesByExt((prev) => ({ ...prev, [activeExtKey]: res.files }));
				}
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	}, [activeExtKey, activeInstalledKind, activeInstalledId, activeInstalledFile, hasCachedFiles]);

	useEffect(() => {
		if (
			!activeInstalledKind ||
			!activeInstalledId ||
			!activeInstalledFile ||
			activeInstalledCode === null
		) {
			return;
		}
		if (activeCode === activeInstalledCode) {
			setDraftSyncState("synced");
			return;
		}
		setDraftSyncState("saving");
		const timer = window.setTimeout(() => {
			const saveReq =
				activeInstalledKind === "plugin"
					? savePluginCodeDraftFn({
							data: {
								id: activeInstalledId,
								code: activeCode,
								file: activeInstalledFile,
							},
						})
					: saveSourceCodeDraftFn({
							data: {
								id: activeInstalledId,
								code: activeCode,
								file: activeInstalledFile,
							},
						});
			void saveReq
				.then((res) => {
					setDraftSyncState(res.ok ? "synced" : "error");
					if (res.ok && activeExtKey) {
						setFilesByExt((prev) => {
							const list = prev[activeExtKey];
							if (!list) return prev;
							return {
								...prev,
								[activeExtKey]: list.map((f) =>
									f.path === activeInstalledFile ? { ...f, hasDraft: true } : f,
								),
							};
						});
					}
				})
				.catch(() => {
					setDraftSyncState("error");
				});
		}, 400);
		return () => window.clearTimeout(timer);
	}, [
		activeExtKey,
		activeInstalledKind,
		activeInstalledId,
		activeInstalledFile,
		activeInstalledCode,
		activeCode,
	]);

	const activeIsInstalledDirty = Boolean(
		activeTab?.installedExtension &&
			activeTab.code !== activeTab.installedExtension.installedCode,
	);

	const activeExtFiles = activeExtKey ? (filesByExt[activeExtKey] ?? []) : [];
	const dirtyPathsForActiveExt = useMemo(() => {
		const set = new Set<string>();
		if (!activeInstalledKind || !activeInstalledId) return set;
		for (const tab of tabs) {
			const m = tab.installedExtension;
			if (
				m &&
				m.kind === activeInstalledKind &&
				m.id === activeInstalledId &&
				tab.code !== m.installedCode
			) {
				set.add(m.file);
			}
		}
		return set;
	}, [activeInstalledId, activeInstalledKind, tabs]);

	const handleSelectExplorerFile = useCallback(
		(filePath: string) => {
			const meta = activeTab?.installedExtension;
			if (!meta) return;
			const existing = tabs.find(
				(t) =>
					t.installedExtension?.kind === meta.kind &&
					t.installedExtension?.id === meta.id &&
					t.installedExtension?.file === filePath,
			);
			if (existing) {
				setActiveByMode((prev) => ({ ...prev, [meta.kind]: existing.id }));
				return;
			}
			setLoadingFilePath(filePath);
			void openInstalledFile(
				meta.kind,
				meta.id,
				meta.name,
				meta.version,
				meta.entry,
				undefined,
				filePath,
			)
				.catch((err) =>
					toast.error(
						t("playground.toast.openFileError", { error: String(err) }),
					),
				)
				.finally(() =>
					setLoadingFilePath((prev) => (prev === filePath ? null : prev)),
				);
		},
		[activeTab?.installedExtension, openInstalledFile, t, tabs],
	);

	const result = resultByMode[activeMode];
	const lang: EditorLang = activeTab
		? activeTab.installedExtension
			? detectLangFromFileName(activeTab.installedExtension.file)
			: activeMode === "source"
				? "js"
				: "lua"
		: activeMode === "source"
			? "js"
			: "lua";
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
		const sourceLog = JSON.stringify(t("playground.template.sourceLog"));
		const pluginLog = JSON.stringify(t("playground.template.pluginLog"));
		const next: PlaygroundCodeTab =
			activeMode === "source"
				? {
						id: makeId(),
						name: `source-${index}.js`,
						mode: "source",
						code: `globalThis.source = {\n  id: "custom-${index}",\n  search(query) {\n    console.log(${sourceLog}, query);\n    return [{ id: "1", title: String(query || "") }];\n  },\n};\n`,
						target: "search",
						jsonInput: '["Lain"]',
					}
				: {
						id: makeId(),
						name: `plugin-${index}.lua`,
						mode: "plugin",
						code: `function on_playground_test(ctx, payload)\n  waluna.log.info(${pluginLog} .. waluna.plugin.id)\n  return { ok = true, payload = payload }\nend\n`,
						target: "on_playground_test",
						jsonInput: '{"ok": true}',
					};
		setTabs((prev) => [...prev, next]);
		setActiveByMode((prev) => ({ ...prev, [activeMode]: next.id }));
	};

	const closeTab = (id: string) => {
		if (modeTabs.length <= 1) return;
		const closing = tabs.find((t) => t.id === id);
		if (
			closing?.installedExtension &&
			closing.code === closing.installedExtension.installedCode
		) {
			const meta = closing.installedExtension;
			const discardReq =
				meta.kind === "plugin"
					? discardPluginCodeDraftFn({ data: { id: meta.id, file: meta.file } })
					: discardSourceCodeDraftFn({ data: { id: meta.id, file: meta.file } });
			void discardReq.catch(() => {});
		}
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
			toast.error(t("playground.toast.invalidJson", { error: String(err) }));
			return;
		}
		setRunning(true);
		try {
			const res =
				activeMode === "source"
					? await runPlaygroundSource({
							sourceId:
								activeTab.installedExtension?.id ||
								activeTab.name.replace(/\.[^.]+$/, ""),
							code: activeTab.code,
							method: activeTab.target.trim() || "search",
							args: Array.isArray(parsed) ? parsed : [parsed],
						})
					: await runPlaygroundPlugin({
							pluginId:
								activeTab.installedExtension?.id ||
								activeTab.name.replace(/\.[^.]+$/, ""),
							code: activeTab.code,
							hook: activeTab.target.trim() || "on_playground_test",
							payload: parsed,
						});
			setResultByMode((prev) => ({ ...prev, [activeMode]: res }));
			setResultView(
				!res.ok && res.logs && res.logs.length > 0 ? "logs" : "output",
			);
		} catch (err) {
			toast.error(t("marketplace.errorPrefix", { error: String(err) }));
		} finally {
			setRunning(false);
		}
	}, [activeMode, activeTab, running, t]);

	const handleDiscardDraft = useCallback(async () => {
		if (!activeTab?.installedExtension) return;
		const meta = activeTab.installedExtension;
		try {
			if (meta.kind === "plugin") {
				await discardPluginCodeDraftFn({
					data: { id: meta.id, file: meta.file },
				});
			} else {
				await discardSourceCodeDraftFn({
					data: { id: meta.id, file: meta.file },
				});
			}
			setTabs((prev) =>
				prev.map((tab) =>
					tab.id === activeTab.id
						? { ...tab, code: meta.installedCode }
						: tab,
				),
			);
			const extKey = `${meta.kind}:${meta.id}`;
			setFilesByExt((prev) => {
				const list = prev[extKey];
				if (!list) return prev;
				return {
					...prev,
					[extKey]: list.map((f) =>
						f.path === meta.file ? { ...f, hasDraft: false } : f,
					),
				};
			});
			setDraftSyncState("synced");
			toast.success(t("playground.toast.draftDiscarded"));
		} catch (err) {
			toast.error(
				t("playground.toast.draftDiscardError", { error: String(err) }),
			);
		}
	}, [activeTab, t]);

	const handleConfirmApplyInstalled = useCallback(async () => {
		const target = tabs.find((t) => t.id === confirmApplyTabId);
		if (!target?.installedExtension || applyingInstalled) return;
		const meta = target.installedExtension;
		setApplyingInstalled(true);
		try {
			if (meta.kind === "plugin") {
				const res = await applyPluginCodeFn({
					data: {
						id: meta.id,
						code: target.code,
						file: meta.file,
						confirm: true,
					},
				});
				if (!res.ok) {
					toast.error(res.error || t("playground.toast.applyPluginError"));
					return;
				}
				if (res.reloadErrors && res.reloadErrors.length > 0) {
					toast.warning(
						t("playground.toast.applyPluginWarn", { name: meta.name }),
					);
				} else {
					toast.success(
						t("playground.toast.applyPluginSuccess", { file: meta.file }),
					);
				}
			} else {
				const res = await applySourceCodeFn({
					data: {
						id: meta.id,
						code: target.code,
						file: meta.file,
						confirm: true,
					},
				});
				if (!res.ok) {
					toast.error(res.error || t("playground.toast.applySourceError"));
					return;
				}
				if (res.reloadError) {
					toast.warning(
						t("playground.toast.applySourceWarn", { name: meta.name }),
					);
				} else {
					toast.success(
						t("playground.toast.applySourceSuccess", { file: meta.file }),
					);
				}
			}

			setTabs((prev) =>
				prev.map((t) =>
					t.id === target.id && t.installedExtension
						? {
								...t,
								installedExtension: {
									...t.installedExtension,
									installedCode: target.code,
								},
							}
						: t,
				),
			);
			const extKey = `${meta.kind}:${meta.id}`;
			setFilesByExt((prev) => {
				const list = prev[extKey];
				if (!list) return prev;
				return {
					...prev,
					[extKey]: list.map((f) =>
						f.path === meta.file ? { ...f, hasDraft: false } : f,
					),
				};
			});
			setDraftSyncState("synced");
			setConfirmApplyTabId(null);
			onInstalledExtensionApplied?.(meta.kind, meta.id);
		} catch (err) {
			toast.error(t("playground.toast.applyError", { error: String(err) }));
		} finally {
			setApplyingInstalled(false);
		}
	}, [
		applyingInstalled,
		confirmApplyTabId,
		onInstalledExtensionApplied,
		t,
		tabs,
	]);

	const handleSaveFile = useCallback(async () => {
		if (!activeTab) return;
		if (activeTab.installedExtension) {
			setConfirmApplyTabId(activeTab.id);
			return;
		}
		const picker = (window as WindowWithFilePicker).showSaveFilePicker;
		if (picker) {
			try {
				const handle = await picker({ suggestedName: activeTab.name });
				const writable = await handle.createWritable();
				await writable.write(activeTab.code);
				await writable.close();
				toast.success(
					t("playground.toast.savedFile", { name: activeTab.name }),
				);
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
		toast.success(
			t("playground.toast.downloadedFile", { name: activeTab.name }),
		);
	}, [activeTab, t]);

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
			toast.error(t("playground.toast.copyError"));
		}
	};

	if (!activeTab) {
		return (
			<div className="flex h-full items-center gap-2 text-xs text-zinc-500">
				<Loader2 className="size-3.5 animate-spin" />
				{t("playground.loadingEditor")}
			</div>
		);
	}

	const logCount = result?.logs?.length ?? 0;
	const savedStatusLabel =
		savedAt === "saved"
			? t("playground.status.saved")
			: savedAt === "saving"
				? t("playground.status.saving")
				: t("playground.status.noSpace");

	return (
		<div
			className={cn(
				"flex flex-col gap-3",
				workbenchHeight === null && "h-full min-h-0 lg:overflow-hidden",
			)}
		>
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
							{t("playground.mode.sources")}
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
							{t("playground.mode.plugins")}
						</button>
					</div>

					{loadingExtId ? (
						<span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400">
							<Loader2 className="size-3 animate-spin" />
							{t("playground.draft.opening")}
						</span>
					) : activeTab.installedExtension ? (
						<span className="inline-flex items-center gap-2 text-[11px] text-zinc-400">
							<span
								className={cn(
									"size-1.5 rounded-full",
									draftSyncState === "error"
										? "bg-red-400"
										: draftSyncState === "saving"
											? "bg-amber-400"
											: activeIsInstalledDirty
												? "bg-amber-300"
												: "bg-emerald-400/80",
								)}
							/>
							<span>
								{draftSyncState === "saving"
									? t("playground.draft.saving")
									: activeIsInstalledDirty
										? t("playground.draft.dirty")
										: t("playground.draft.synced")}
							</span>
						</span>
					) : (
						<span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500">
							<span
								className={cn(
									"size-1.5 rounded-full",
									savedAt === "saved"
										? "bg-emerald-400/80"
										: savedAt === "saving"
											? "bg-amber-400"
											: "bg-red-400",
								)}
							/>
							{savedStatusLabel}
						</span>
					)}
				</div>

				<div className="flex items-center gap-1.5">
					{activeTab.installedExtension && activeIsInstalledDirty && (
						<button
							type="button"
							onClick={() => void handleDiscardDraft()}
							className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-900/70 px-2.5 text-xs font-medium text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
						>
							<RotateCcw className="size-3.5" />
							{t("playground.actions.discard")}
						</button>
					)}
					<button
						type="button"
						onClick={() => setOutputOpen((v) => !v)}
						title={
							outputOpen
								? t("playground.actions.hideOutput")
								: t("playground.actions.showOutput")
						}
						aria-label={
							outputOpen
								? t("playground.actions.hideOutput")
								: t("playground.actions.showOutput")
						}
						aria-pressed={outputOpen}
						className={cn(
							"inline-flex size-8 items-center justify-center rounded-lg transition",
							outputOpen
								? "bg-white/[0.08] text-zinc-100 hover:bg-white/[0.12]"
								: "bg-zinc-900/70 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-100",
						)}
					>
						<PanelRight className="size-3.5" />
					</button>
					<button
						type="button"
						onClick={() => fileInputRef.current?.click()}
						className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-900/70 px-2.5 text-xs font-medium text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
					>
						<FolderOpen className="size-3.5" />
						{t("common.open")}
					</button>
					<button
						type="button"
						onClick={() => void handleSaveFile()}
						className={cn(
							"inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition",
							activeTab.installedExtension && activeIsInstalledDirty
								? "bg-white/[0.12] text-zinc-100 hover:bg-white/[0.18]"
								: "bg-zinc-900/70 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100",
						)}
					>
						<Save className="size-3.5" />
						{t("common.save")}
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
						{t("playground.actions.run")}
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

			{/* Unified resizable 2-pane IDE workbench (Waluna black chrome, Monokai syntax only) */}
			<div className="flex min-h-0 flex-1 flex-col">
				<div
					ref={workbenchRef}
					style={
						{
							"--pg-output-w": `${outputWidth}px`,
							...(workbenchHeight !== null
								? { height: `${workbenchHeight}px` }
								: {}),
						} as CSSProperties
					}
					className={cn(
						"flex flex-col gap-3 lg:flex-row lg:gap-0 lg:overflow-hidden",
						workbenchHeight !== null ? "shrink-0" : "min-h-0 flex-1",
					)}
				>
					{/* Left pane: Editor frame */}
					<section className="flex min-h-[380px] min-w-0 flex-1 flex-col overflow-hidden rounded-xl bg-white/[0.025] lg:min-h-0">
					{/* Tab strip */}
					<div className="flex h-10 shrink-0 items-center gap-1 bg-white/[0.02] px-2">
						{activeTab.installedExtension && activeExtFiles.length > 0 && (
							<button
								type="button"
								onClick={() => setExplorerOpen((v) => !v)}
								title={
									explorerOpen
										? t("playground.actions.hideFiles")
										: t("playground.actions.showFiles")
								}
								aria-label={
									explorerOpen
										? t("playground.actions.hideFiles")
										: t("playground.actions.showFiles")
								}
								className={cn(
									"inline-flex size-7 shrink-0 items-center justify-center rounded-md transition-colors",
									explorerOpen
										? "bg-white/[0.08] text-zinc-100"
										: "text-zinc-500 hover:bg-zinc-900 hover:text-zinc-200",
								)}
							>
								<PanelLeft className="size-3.5" />
							</button>
						)}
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
													if (tab.installedExtension) return;
													setRenamingId(tab.id);
													setRenameDraft(tab.name);
												}}
												className="inline-flex h-full items-center gap-1.5 leading-none"
											>
												<FileTypeIcon
													fileName={tab.installedExtension?.file ?? tab.name}
													fallbackLang={tab.mode === "source" ? "js" : "lua"}
												/>
												<span className="leading-none">{tab.name}</span>
												{tab.installedExtension &&
													tab.code !== tab.installedExtension.installedCode && (
														<span
															aria-label={t(
																"playground.draft.unappliedChangesAria",
															)}
															className="size-1.5 rounded-full bg-amber-300"
														/>
													)}
											</button>
										)}
										{modeTabs.length > 1 && (
											<button
												type="button"
												onClick={() => closeTab(tab.id)}
												aria-label={t("playground.tabs.closeAria", {
													name: tab.name,
												})}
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
							aria-label={t("playground.tabs.newAria")}
							className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-zinc-500 transition hover:bg-zinc-900 hover:text-zinc-100"
						>
							<Plus className="size-3.5" />
						</button>
					</div>

					{/* Invocation bar: labeled Método/Hook + Args/Payload */}
					<div className="grid shrink-0 gap-2 bg-white/[0.015] px-2.5 py-2 sm:grid-cols-[210px_1fr]">
						<label className="flex h-8 items-center gap-2 rounded-lg bg-zinc-950 px-2.5 focus-within:bg-zinc-900">
							<span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
								{activeMode === "source"
									? t("playground.invocation.method")
									: t("playground.invocation.hook")}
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
								{activeMode === "source"
									? t("playground.invocation.args")
									: t("playground.invocation.payload")}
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

					{/* Editor body with optional resizable Mini File Explorer for installed plugins/sources */}
					<div
						ref={editorBodyRef}
						className="flex min-h-0 flex-1 overflow-hidden"
					>
						{activeTab.installedExtension &&
							explorerOpen &&
							activeExtFiles.length > 0 && (
								<>
									<PlaygroundFileTree
										extensionName={activeTab.installedExtension.name}
										files={activeExtFiles}
										activeFilePath={activeTab.installedExtension.file}
										dirtyPaths={dirtyPathsForActiveExt}
										loadingFilePath={loadingFilePath}
										width={explorerWidth}
										onSelectFile={handleSelectExplorerFile}
									/>
									<div
										role="separator"
										aria-orientation="vertical"
										aria-label={t("playground.resize.explorerAria")}
										title={t("playground.resize.explorerTitle")}
										onPointerDown={(e) => startResize("explorer", e)}
										onDoubleClick={() =>
											setExplorerWidth(DEFAULT_EXPLORER_WIDTH)
										}
										className="group relative flex w-2 shrink-0 cursor-col-resize touch-none items-center justify-center bg-zinc-950/70"
									>
										<span
											className={cn(
												"h-full w-px transition-all duration-150",
												activeDrag === "explorer"
													? "w-[2px] bg-white/45"
													: "bg-white/[0.05] group-hover:w-[2px] group-hover:bg-white/25",
											)}
										/>
									</div>
								</>
							)}
						<CodeEditor
							key={activeTab.id}
							value={activeTab.code}
							lang={lang}
							onChange={(code) => updateActive({ code })}
							onRun={() => void handleRun()}
							onSave={() => void handleSaveFile()}
							className="min-h-0 min-w-0 flex-1 rounded-none"
						/>
					</div>

					{/* Subtle statusbar */}
					<div className="flex h-7 shrink-0 items-center justify-between gap-2 bg-white/[0.02] px-3 font-mono text-[10.5px] text-zinc-500">
						<div className="flex items-center gap-3 truncate">
							<span>
								{lang === "json"
									? "JSON"
									: lang === "text"
										? t("playground.lang.text")
										: activeMode === "source"
											? "QuickJS"
											: "Lua 5.4"}
							</span>
							<span className="tabular-nums">
								{lineCount === 1
									? t("playground.status.lineSingular", { count: lineCount })
									: t("playground.status.linePlural", { count: lineCount })}
							</span>
							{activeTab.installedExtension && (
								<span className="truncate text-zinc-400">
									{activeTab.installedExtension.kind === "source"
										? t("playground.kind.source")
										: t("playground.kind.plugin")}{" "}
									· {activeTab.installedExtension.name}/
									{activeTab.installedExtension.file}
								</span>
							)}
						</div>
						<span className="hidden truncate sm:inline">
							{t("playground.shortcutsHint")}
						</span>
					</div>
				</section>

				{/* Resizable divider between Editor and Output/Logs */}
				{outputOpen && (
					<div
						role="separator"
						aria-orientation="vertical"
						aria-label={t("playground.resize.outputAria")}
						title={t("playground.resize.outputTitle")}
						onPointerDown={(e) => startResize("output", e)}
						onDoubleClick={() => setOutputWidth(DEFAULT_OUTPUT_WIDTH)}
						className="group hidden w-3 shrink-0 cursor-col-resize touch-none items-center justify-center lg:flex"
					>
						<span
							className={cn(
								"rounded-full transition-all duration-150",
								activeDrag === "output"
									? "h-20 w-[3px] bg-white/45"
									: "h-10 w-[2px] bg-white/[0.08] group-hover:h-16 group-hover:w-[3px] group-hover:bg-white/28",
							)}
						/>
					</div>
				)}

				{/* Right pane: Saída / Logs */}
				{outputOpen && (
					<aside className="flex min-h-[260px] flex-col overflow-hidden rounded-xl bg-white/[0.025] lg:min-h-0 lg:w-[var(--pg-output-w)] lg:max-w-[calc(100%-320px)] lg:shrink-0">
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
								{t("playground.output.tabOutput")}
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
								{t("playground.output.tabLogs")}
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
										{result.ok
											? t("playground.output.ok")
											: t("playground.output.error")}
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
										aria-label={t("playground.output.copyAria")}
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
										aria-label={t("playground.output.clearAria")}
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
								<p className="text-xs">{t("playground.output.empty")}</p>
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
											{result.error ?? t("playground.output.unknownError")}
										</span>
									)
								) : logCount > 0 ? (
									<MonokaiJson value={JSON.stringify(result.logs, null, 2)} />
								) : (
									<span className="italic text-zinc-600">
										{t("marketplace.logs.empty")}
									</span>
								)}
							</pre>
						)}
					</div>
				</aside>
				)}
				</div>

				{/* Bottom vertical drag handle to expand/shrink workbench height */}
				<div
					role="separator"
					aria-orientation="horizontal"
					aria-label={t("playground.resize.heightAria")}
					title={
						workbenchHeight !== null
							? t("playground.resize.heightResetTitle")
							: t("playground.resize.heightTitle")
					}
					onPointerDown={(e) => startResize("height", e)}
					onDoubleClick={() => setWorkbenchHeight(null)}
					className="group flex h-3.5 shrink-0 cursor-row-resize touch-none items-center justify-center"
				>
					<span
						className={cn(
							"rounded-full transition-all duration-150",
							activeDrag === "height"
								? "h-[3px] w-24 bg-white/45"
								: "h-[2px] w-12 bg-white/[0.08] group-hover:h-[3px] group-hover:w-20 group-hover:bg-white/28",
						)}
					/>
				</div>
			</div>

			{(() => {
				const confirmTab = confirmApplyTabId
					? tabs.find((t) => t.id === confirmApplyTabId)
					: null;
				const meta = confirmTab?.installedExtension;
				const summary =
					confirmTab && meta
						? summarizeLineDelta(meta.installedCode, confirmTab.code)
						: null;
				const isSource = meta?.kind === "source";
				const descParts = meta
					? t(
							isSource
								? "playground.applyModal.sourceDesc"
								: "playground.applyModal.pluginDesc",
							{ name: "\0" },
						).split("\0")
					: [];
				return (
					<Dialog
						open={Boolean(confirmTab && meta)}
						onOpenChange={(nextOpen) => {
							if (!nextOpen && !applyingInstalled) {
								setConfirmApplyTabId(null);
							}
						}}
					>
						<DialogContent
							aria-describedby={undefined}
							onOpenAutoFocus={(event) => event.preventDefault()}
							className="max-w-md overflow-hidden rounded-2xl border-0 bg-[#0b0b0d] p-0 text-zinc-100 shadow-[0_28px_80px_rgba(0,0,0,0.88)]"
						>
							<DialogHeader className="sr-only">
								<DialogTitle>
									{isSource
										? t("playground.applyModal.sourceSrTitle")
										: t("playground.applyModal.pluginSrTitle")}
								</DialogTitle>
							</DialogHeader>

							{confirmTab && meta && summary && (
								<div className="space-y-5 p-6">
									<div className="flex items-start gap-3.5 pr-6">
										<div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-400/10 text-amber-300">
											<AlertTriangle className="size-4.5" />
										</div>
										<div className="min-w-0">
											<h2 className="text-[15px] font-semibold tracking-tight text-white">
												{isSource
													? t("playground.applyModal.sourceTitle")
													: t("playground.applyModal.pluginTitle")}
											</h2>
											<p className="mt-1 text-xs leading-relaxed text-zinc-400">
												{descParts[0]}
												<span className="font-medium text-zinc-200">
													{meta.name}
												</span>
												{descParts[1]}
											</p>
										</div>
									</div>

									<div className="space-y-2 rounded-xl bg-white/[0.03] px-3.5 py-3 text-xs">
										<div className="flex items-center justify-between gap-2 font-mono text-[11.5px]">
											<span className="truncate text-zinc-400">
												{meta.draftFileName}
											</span>
											<ArrowRight className="size-3 shrink-0 text-zinc-600" />
											<span className="truncate text-zinc-200">
												{meta.file}
											</span>
										</div>
										<div className="flex items-center justify-between text-[11px] text-zinc-500">
											<span>
												{summary.changed === 0
													? t("playground.applyModal.noChanges")
													: summary.changed === 1
														? t("playground.applyModal.changedOne", {
																count: summary.changed,
															})
														: t("playground.applyModal.changedMany", {
																count: summary.changed,
															})}
											</span>
											<span className="font-mono tabular-nums">
												{t("playground.applyModal.linesDelta", {
													delta:
														summary.delta > 0
															? `+${summary.delta}`
															: String(summary.delta),
													total: summary.afterCount,
												})}
											</span>
										</div>
									</div>

									<div className="flex items-center justify-end gap-2">
										<button
											type="button"
											disabled={applyingInstalled}
											onClick={() => setConfirmApplyTabId(null)}
											className="h-8.5 rounded-lg bg-white/[0.05] px-3.5 text-xs font-medium text-zinc-300 transition hover:bg-white/[0.1] hover:text-white disabled:opacity-50"
										>
											{t("common.cancel")}
										</button>
										<button
											type="button"
											disabled={applyingInstalled}
											onClick={() => void handleConfirmApplyInstalled()}
											className="inline-flex h-8.5 items-center gap-1.5 rounded-lg bg-zinc-200 px-4 text-xs font-semibold text-zinc-950 transition hover:bg-white disabled:opacity-50"
										>
											{applyingInstalled && (
												<Loader2 className="size-3.5 animate-spin" />
											)}
											{t("playground.applyModal.confirm")}
										</button>
									</div>
								</div>
							)}
						</DialogContent>
					</Dialog>
				);
			})()}
		</div>
	);
}
