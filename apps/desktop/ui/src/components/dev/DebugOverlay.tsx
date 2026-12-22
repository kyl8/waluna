import { useRouterState } from "@tanstack/react-router";
import {
	Activity,
	Bug,
	Check,
	Copy,
	Download,
	FolderOpen,
	RefreshCw,
	Trash2,
	Wrench,
	X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import {
	PROFILE_SELECTION_PERSIST_KEY,
	PROFILE_SELECTION_SESSION_KEY,
} from "@/features/profiles/constants/profile-session";
import {
	clearFrontendDebugLogs,
	type DebugLogEntry,
	installFrontendErrorCapture,
	setDebugDrawerOpen,
	setDebugHudVisible,
	toggleDebugDrawer,
	toggleDebugMode,
	useDebugModeState,
} from "@/lib/debug-mode";
import { openPreviewUpdatePrompt } from "@/lib/updater";
import { cn } from "@/lib/utils";
import { walunaSocket } from "@/lib/waluna-socket";
import {
	clearDebugCaches,
	clearDebugLogs,
	type DebugMetrics,
	type DebugProfilerEntry,
	fetchDebugLogs,
	fetchDebugMetrics,
	fetchDebugProfiler,
	fetchDebugReport,
	reloadPluginsDebug,
	reloadSourcesDebug,
	triggerAnilistSyncDebug,
} from "@/server/debug";
import { openStoragePathFn } from "@/server/settings";
import { openSetupWizard } from "@/server/setup";
import { getApiUrl, rustFetch } from "@/server/utils";

type DrawerTab = "logs" | "profiler" | "system" | "actions";

const MAX_BACKEND_LOGS = 300;
const MODULE_FILTERS = [
	"all",
	"sources",
	"plugins",
	"torrents",
	"player",
	"http",
	"anilist-sync",
	"frontend",
] as const;

const LEVEL_FILTERS = ["all", "error", "warn", "info", "debug"] as const;

interface PerformanceWithMemory extends Performance {
	memory?: {
		usedJSHeapSize: number;
		totalJSHeapSize: number;
	};
}

function getActiveProfileIdSafe(): string {
	if (typeof window === "undefined") return "default";
	return (
		window.sessionStorage.getItem(PROFILE_SELECTION_SESSION_KEY) ||
		window.localStorage.getItem(PROFILE_SELECTION_PERSIST_KEY) ||
		"default"
	);
}

function formatBytes(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
	const units = ["B", "KB", "MB", "GB"];
	let value = bytes;
	let i = 0;
	while (value >= 1024 && i < units.length - 1) {
		value /= 1024;
		i += 1;
	}
	return `${value.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function formatDuration(sec: number): string {
	if (!Number.isFinite(sec) || sec < 0) return "0s";
	if (sec < 60) return `${Math.floor(sec)}s`;
	if (sec < 3600) return `${Math.floor(sec / 60)}m ${Math.floor(sec % 60)}s`;
	return `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m`;
}

function formatSpeed(bps: number): string {
	if (!Number.isFinite(bps) || bps <= 0) return "0 B/s";
	return `${formatBytes(bps)}/s`;
}

function formatTime(iso: string): string {
	try {
		return new Date(iso).toLocaleTimeString("pt-BR", {
			hour12: false,
			hour: "2-digit",
			minute: "2-digit",
			second: "2-digit",
		});
	} catch {
		return iso.slice(11, 19);
	}
}

export default function DebugOverlay() {
	if (!import.meta.env.DEV) return null;
	return <DebugOverlayInner />;
}

function DebugOverlayInner() {
	const debug = useDebugModeState();
	const pathname = useRouterState({ select: (s) => s.location.pathname });
	const [tab, setTab] = useState<DrawerTab>("logs");
	const [fps, setFps] = useState(0);
	const [jsHeapMb, setJsHeapMb] = useState<number | null>(null);
	const [wsPingMs, setWsPingMs] = useState<number | null>(null);
	const [wsStatus, setWsStatus] = useState(() => walunaSocket.getStatus());

	const [backendLogs, setBackendLogs] = useState<DebugLogEntry[]>([]);
	const [profiler, setProfiler] = useState<DebugProfilerEntry[]>([]);
	const [metrics, setMetrics] = useState<DebugMetrics | null>(null);
	const [levelFilter, setLevelFilter] =
		useState<(typeof LEVEL_FILTERS)[number]>("all");
	const [moduleFilter, setModuleFilter] =
		useState<(typeof MODULE_FILTERS)[number]>("all");
	const [search, setSearch] = useState("");
	const [copied, setCopied] = useState(false);
	const [busyAction, setBusyAction] = useState<string | null>(null);

	const cheatBufferRef = useRef("");
	const cheatResetTimerRef = useRef<number | null>(null);
	const pingSentRef = useRef<Map<string, number>>(new Map());

	// Capture runtime frontend errors while in DEV.
	useEffect(() => {
		installFrontendErrorCapture();
	}, []);

	// GTA-style secret cheat code "mariana momozi" to toggle Debug Mode,
	// Ctrl+Shift+D to toggle Drawer when enabled.
	useEffect(() => {
		const SECRET_CODE = "mariana momozi";
		const clearCheatBuffer = () => {
			cheatBufferRef.current = "";
			if (cheatResetTimerRef.current !== null) {
				window.clearTimeout(cheatResetTimerRef.current);
				cheatResetTimerRef.current = null;
			}
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (
				event.ctrlKey &&
				event.shiftKey &&
				!event.altKey &&
				event.key.toLowerCase() === "d"
			) {
				if (debug.enabled) {
					event.preventDefault();
					toggleDebugDrawer();
				}
				return;
			}
			if (event.ctrlKey || event.metaKey || event.altKey) return;
			const target = event.target as HTMLElement | null;
			if (
				target &&
				(target.tagName === "INPUT" ||
					target.tagName === "TEXTAREA" ||
					target.isContentEditable)
			) {
				return;
			}
			if (event.key.length !== 1) return;
			const nextChar = event.key.toLowerCase();
			let buf = cheatBufferRef.current + nextChar;
			// Keep the longest suffix matching the start of SECRET_CODE so stray
			// keys before the code don't block triggering it.
			while (buf.length > 0 && !SECRET_CODE.startsWith(buf)) {
				buf = buf.slice(1);
			}
			cheatBufferRef.current = buf;
			if (cheatResetTimerRef.current !== null) {
				window.clearTimeout(cheatResetTimerRef.current);
			}
			if (buf === SECRET_CODE) {
				clearCheatBuffer();
				const next = toggleDebugMode();
				toast.message(next ? "Debug Mode ativado" : "Debug Mode desativado");
				return;
			}
			cheatResetTimerRef.current = window.setTimeout(() => {
				cheatBufferRef.current = "";
				cheatResetTimerRef.current = null;
			}, 3000);
		};
		const onBlur = () => {
			clearCheatBuffer();
		};
		window.addEventListener("keydown", onKeyDown);
		window.addEventListener("blur", onBlur);
		return () => {
			clearCheatBuffer();
			window.removeEventListener("keydown", onKeyDown);
			window.removeEventListener("blur", onBlur);
		};
	}, [debug.enabled]);

	// Track WS status and subscribe to live debug topic only when enabled.
	useEffect(() => {
		if (!debug.enabled) return;
		const unsubStatus = walunaSocket.onStatus(setWsStatus);
		walunaSocket.subscribe(["debug"]);

		const unsubLog = walunaSocket.onType("debug.log", (msg) => {
			const entry = msg.payload as DebugLogEntry | null;
			if (!entry || typeof entry.message !== "string") return;
			setBackendLogs((prev) => {
				const next = [...prev, entry];
				if (next.length > MAX_BACKEND_LOGS) {
					next.splice(0, next.length - MAX_BACKEND_LOGS);
				}
				return next;
			});
		});

		const unsubPong = walunaSocket.onType("debug.pong", (msg) => {
			const id = msg.correlation_id;
			if (!id) return;
			const sentAt = pingSentRef.current.get(id);
			if (sentAt != null) {
				pingSentRef.current.delete(id);
				setWsPingMs(Math.max(0, Math.round(performance.now() - sentAt)));
			}
		});

		const sendPing = () => {
			const id = `dbg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
			pingSentRef.current.set(id, performance.now());
			if (pingSentRef.current.size > 12) {
				const first = pingSentRef.current.keys().next().value;
				if (first) pingSentRef.current.delete(first);
			}
			walunaSocket.send("debug.ping", {}, id);
		};

		sendPing();
		const pingTimer = window.setInterval(sendPing, 5000);

		void fetchDebugLogs()
			.then(setBackendLogs)
			.catch(() => undefined);

		return () => {
			window.clearInterval(pingTimer);
			unsubStatus();
			unsubLog();
			unsubPong();
			walunaSocket.unsubscribe(["debug"]);
		};
	}, [debug.enabled]);

	// Lightweight FPS + JS Heap sampler (only active when HUD or Drawer is visible).
	useEffect(() => {
		if (!debug.enabled || (!debug.showHud && !debug.drawerOpen)) return;
		let raf = 0;
		let frames = 0;
		let last = performance.now();
		const tick = (now: number) => {
			frames += 1;
			const elapsed = now - last;
			if (elapsed >= 500) {
				setFps(Math.round((frames * 1000) / elapsed));
				const mem = (performance as PerformanceWithMemory).memory;
				if (mem && Number.isFinite(mem.usedJSHeapSize)) {
					setJsHeapMb(Math.round(mem.usedJSHeapSize / (1024 * 1024)));
				}
				frames = 0;
				last = now;
			}
			raf = window.requestAnimationFrame(tick);
		};
		raf = window.requestAnimationFrame(tick);
		return () => window.cancelAnimationFrame(raf);
	}, [debug.enabled, debug.showHud, debug.drawerOpen]);

	const refreshMetrics = useCallback(async () => {
		try {
			setMetrics(await fetchDebugMetrics());
		} catch {
			// ignore transient error
		}
	}, []);

	const refreshProfiler = useCallback(async () => {
		try {
			setProfiler(await fetchDebugProfiler());
		} catch {
			// ignore transient error
		}
	}, []);

	// Poll metrics lightly when HUD or System tab is open.
	useEffect(() => {
		if (!debug.enabled) return;
		if (!debug.showHud && !(debug.drawerOpen && tab === "system")) return;
		void refreshMetrics();
		const timer = window.setInterval(() => {
			void refreshMetrics();
		}, 4000);
		return () => window.clearInterval(timer);
	}, [debug.enabled, debug.showHud, debug.drawerOpen, tab, refreshMetrics]);

	useEffect(() => {
		if (!debug.enabled || !debug.drawerOpen) return;
		if (tab === "profiler") {
			void refreshProfiler();
			const timer = window.setInterval(() => {
				void refreshProfiler();
			}, 3000);
			return () => window.clearInterval(timer);
		}
	}, [debug.enabled, debug.drawerOpen, tab, refreshProfiler]);

	const mergedLogs = useMemo(() => {
		const combined = [...backendLogs, ...debug.frontendLogs];
		combined.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
		const q = search.trim().toLowerCase();
		return combined.filter((entry) => {
			if (levelFilter !== "all" && entry.level.toLowerCase() !== levelFilter) {
				return false;
			}
			if (
				moduleFilter !== "all" &&
				entry.module.toLowerCase() !== moduleFilter
			) {
				return false;
			}
			if (q) {
				return (
					entry.message.toLowerCase().includes(q) ||
					entry.target.toLowerCase().includes(q) ||
					entry.module.toLowerCase().includes(q)
				);
			}
			return true;
		});
	}, [backendLogs, debug.frontendLogs, levelFilter, moduleFilter, search]);

	const runAction = async (key: string, fn: () => Promise<void>, ok: string) => {
		setBusyAction(key);
		try {
			await fn();
			toast.success(ok);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : String(error));
		} finally {
			setBusyAction(null);
		}
	};

	const handleCopyReport = async () => {
		setBusyAction("copy-report");
		try {
			const report = await fetchDebugReport();
			await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
			setCopied(true);
			toast.success("Diagnóstico sanitizado copiado");
			window.setTimeout(() => setCopied(false), 1800);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : String(error));
		} finally {
			setBusyAction(null);
		}
	};

	const handleExportReport = async () => {
		setBusyAction("export-report");
		try {
			const report = await fetchDebugReport();
			const blob = new Blob([JSON.stringify(report, null, 2)], {
				type: "application/json",
			});
			const url = URL.createObjectURL(blob);
			const link = document.createElement("a");
			link.href = url;
			link.download = `waluna-diagnostico-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`;
			document.body.appendChild(link);
			link.click();
			link.remove();
			URL.revokeObjectURL(url);
			toast.success("Diagnóstico exportado");
		} catch (error) {
			toast.error(error instanceof Error ? error.message : String(error));
		} finally {
			setBusyAction(null);
		}
	};

	const handleClearLogs = async () => {
		clearFrontendDebugLogs();
		setBackendLogs([]);
		try {
			await clearDebugLogs();
		} catch {
			// keep UI cleared even if backend call fails
		}
	};

	const handleOpenDir = async (kind: "data" | "logs") => {
		await openStoragePathFn({ data: { kind } });
	};

	if (!debug.enabled) return null;

	const rustRamMb =
		metrics && metrics.memoryBytes > 0
			? Math.round(metrics.memoryBytes / (1024 * 1024))
			: null;

	return (
		<>
			{debug.showHud && (
				<div
					className="fixed bottom-4 left-4 z-[9990] flex items-center gap-2.5 rounded-full bg-zinc-950/90 px-3 py-1.5 font-mono text-[11px] text-zinc-300 shadow-lg ring-1 ring-white/[0.08]"
					style={{ transform: "translate3d(0,0,0)" }}
				>
					<span
						className={cn(
							"size-1.5 shrink-0 rounded-full",
							wsStatus === "connected" ? "bg-emerald-400" : "bg-amber-400",
						)}
						title={`WebSocket: ${wsStatus}`}
					/>
					<span className="tabular-nums text-zinc-100">{fps} FPS</span>
					{jsHeapMb != null && (
						<span className="tabular-nums text-zinc-400">JS {jsHeapMb}M</span>
					)}
					{rustRamMb != null && (
						<span className="tabular-nums text-zinc-400">RS {rustRamMb}M</span>
					)}
					{wsPingMs != null && (
						<span className="tabular-nums text-zinc-400">{wsPingMs}ms</span>
					)}
					<span className="max-w-[120px] truncate text-zinc-500">
						{pathname}
					</span>
					<button
						type="button"
						onClick={() => setDebugDrawerOpen(!debug.drawerOpen)}
						className="inline-flex h-5 items-center gap-1 rounded-full bg-white/[0.08] px-2 text-[10px] font-sans font-medium text-zinc-100 transition-colors hover:bg-white/[0.14]"
						title="Abrir Drawer de Debug (Ctrl+Shift+D)"
					>
						<Bug className="size-3" />
						<span>Debug</span>
					</button>
				</div>
			)}

			<div
				aria-hidden={!debug.drawerOpen}
				className={cn(
					"fixed inset-y-0 right-0 z-[9995] flex w-full max-w-[540px] flex-col bg-[#0c0c0f]/95 text-zinc-100 shadow-2xl ring-1 ring-white/[0.07] transition-transform duration-200 ease-out",
					debug.drawerOpen
						? "pointer-events-auto translate-x-0"
						: "pointer-events-none translate-x-full",
				)}
				style={{ willChange: "transform" }}
			>
				<div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-3">
					<div className="flex min-w-0 items-center gap-2">
						<Bug className="size-4 shrink-0 text-zinc-300" />
						<h2 className="truncate text-sm font-semibold text-zinc-100">
							Debug
						</h2>
						<span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
							DEV
						</span>
					</div>
					<div className="flex shrink-0 items-center gap-1.5">
						<button
							type="button"
							disabled={busyAction !== null}
							onClick={() => void handleCopyReport()}
							className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-zinc-300 px-2.5 text-[11px] font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-50"
						>
							{copied ? (
								<Check className="size-3.5" />
							) : (
								<Copy className="size-3.5" />
							)}
							<span>{copied ? "Copiado" : "Copiar Diagnóstico"}</span>
						</button>
						<button
							type="button"
							disabled={busyAction !== null}
							onClick={() => void handleExportReport()}
							title="Exportar JSON sanitizado"
							className="inline-flex size-7 items-center justify-center rounded-lg bg-white/[0.06] text-zinc-300 transition-colors hover:bg-white/[0.12] hover:text-white disabled:opacity-50"
						>
							<Download className="size-3.5" />
						</button>
						<button
							type="button"
							onClick={() => setDebugDrawerOpen(false)}
							title="Fechar (Ctrl+Shift+D)"
							className="inline-flex size-7 items-center justify-center rounded-lg bg-white/[0.06] text-zinc-400 transition-colors hover:bg-white/[0.12] hover:text-white"
						>
							<X className="size-3.5" />
						</button>
					</div>
				</div>

				<div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-2">
					<div className="flex items-center gap-1">
						{(
							[
								["logs", "Logs", Bug],
								["profiler", "Profiler", Activity],
								["system", "Sistema & Cache", RefreshCw],
								["actions", "Ações", Wrench],
							] as const
						).map(([id, label, Icon]) => {
							const active = tab === id;
							return (
								<button
									key={id}
									type="button"
									onClick={() => setTab(id)}
									className={cn(
										"inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors",
										active
											? "bg-white/[0.12] text-zinc-100"
											: "text-zinc-500 hover:bg-white/[0.05] hover:text-zinc-200",
									)}
								>
									<Icon className="size-3" />
									<span>{label}</span>
								</button>
							);
						})}
					</div>
					<label className="flex items-center gap-1.5 text-[11px] text-zinc-400">
						<span>HUD</span>
						<Switch
							aria-label="Mostrar HUD de FPS e sistema"
							checked={debug.showHud}
							onCheckedChange={setDebugHudVisible}
						/>
					</label>
				</div>

				<div className="min-h-0 flex-1 overflow-y-auto p-4">
					{tab === "logs" && (
						<div className="flex h-full flex-col gap-3">
							<div className="flex flex-wrap items-center gap-2">
								<select
									value={levelFilter}
									onChange={(e) =>
										setLevelFilter(
											e.target.value as (typeof LEVEL_FILTERS)[number],
										)
									}
									className="h-7 rounded-lg bg-zinc-900 px-2 text-xs text-zinc-200 outline-none"
								>
									{LEVEL_FILTERS.map((lvl) => (
										<option key={lvl} value={lvl}>
											{lvl === "all" ? "Todos níveis" : lvl.toUpperCase()}
										</option>
									))}
								</select>
								<select
									value={moduleFilter}
									onChange={(e) =>
										setModuleFilter(
											e.target.value as (typeof MODULE_FILTERS)[number],
										)
									}
									className="h-7 rounded-lg bg-zinc-900 px-2 text-xs text-zinc-200 outline-none"
								>
									{MODULE_FILTERS.map((mod) => (
										<option key={mod} value={mod}>
											{mod === "all" ? "Todos módulos" : mod}
										</option>
									))}
								</select>
								<input
									value={search}
									onChange={(e) => setSearch(e.target.value)}
									placeholder="Buscar…"
									className="h-7 min-w-[120px] flex-1 rounded-lg bg-zinc-900 px-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none"
								/>
								<button
									type="button"
									onClick={() => void handleClearLogs()}
									className="inline-flex h-7 items-center gap-1 rounded-lg bg-white/[0.06] px-2 text-xs text-zinc-300 hover:bg-white/[0.12]"
								>
									<Trash2 className="size-3" />
									<span>Limpar</span>
								</button>
							</div>

							<div className="min-h-0 flex-1 space-y-1 overflow-y-auto rounded-xl bg-black/50 p-2 font-mono text-[11px]">
								{mergedLogs.length === 0 ? (
									<p className="py-8 text-center font-sans text-xs text-zinc-500">
										Sem logs para os filtros atuais.
									</p>
								) : (
									mergedLogs.map((entry, idx) => {
										const lvl = entry.level.toLowerCase();
										return (
											<div
												key={`${entry.timestamp}-${idx}`}
												className="rounded-md px-2 py-1 hover:bg-white/[0.04]"
											>
												<div className="flex items-center gap-2 text-[10px]">
													<span className="shrink-0 tabular-nums text-zinc-600">
														{formatTime(entry.timestamp)}
													</span>
													<span
														className={cn(
															"shrink-0 uppercase",
															lvl === "error"
																? "text-red-400"
																: lvl === "warn"
																	? "text-amber-300"
																	: lvl === "debug"
																		? "text-zinc-500"
																		: "text-zinc-300",
														)}
													>
														{lvl}
													</span>
													<span className="shrink-0 rounded bg-white/[0.05] px-1 text-zinc-400">
														{entry.module}
													</span>
													<span className="truncate text-zinc-600">
														{entry.target}
													</span>
												</div>
												<p className="mt-0.5 break-words text-zinc-200">
													{entry.message}
												</p>
											</div>
										);
									})
								)}
							</div>
						</div>
					)}

					{tab === "profiler" && (
						<div className="space-y-3">
							<div className="flex items-center justify-between">
								<span className="text-xs text-zinc-400">
									Últimas {profiler.length} chamadas JS / Lua
								</span>
								<button
									type="button"
									onClick={() => void refreshProfiler()}
									className="inline-flex h-7 items-center gap-1 rounded-lg bg-white/[0.06] px-2.5 text-xs text-zinc-300 hover:bg-white/[0.12]"
								>
									<RefreshCw className="size-3" />
									<span>Atualizar</span>
								</button>
							</div>
							<div className="overflow-hidden rounded-xl bg-black/40">
								{profiler.length === 0 ? (
									<p className="py-8 text-center text-xs text-zinc-500">
										Nenhuma execução registrada ainda.
									</p>
								) : (
									<table className="w-full text-left font-mono text-[11px]">
										<thead className="border-b border-white/[0.06] text-[10px] text-zinc-500">
											<tr>
												<th className="px-2.5 py-2 font-medium">Extensão</th>
												<th className="px-2 py-2 font-medium">Operação</th>
												<th className="px-2 py-2 text-right font-medium">ms</th>
												<th className="px-2.5 py-2 text-right font-medium">
													Status
												</th>
											</tr>
										</thead>
										<tbody className="divide-y divide-white/[0.04]">
											{[...profiler].reverse().map((row, idx) => {
												const slow = row.durationMs > 500;
												const bad =
													row.status === "error" || row.status === "timeout";
												return (
													<tr
														key={`${row.timestamp}-${idx}`}
														className={cn(
															bad && "bg-red-500/[0.06]",
															!bad && slow && "bg-amber-500/[0.06]",
														)}
														title={row.error ?? undefined}
													>
														<td className="max-w-[140px] truncate px-2.5 py-1.5 text-zinc-200">
															<span className="mr-1.5 text-[9px] uppercase text-zinc-500">
																{row.kind === "source" ? "js" : "lua"}
															</span>
															{row.extensionId}
														</td>
														<td className="max-w-[150px] truncate px-2 py-1.5 text-zinc-400">
															{row.operation}
														</td>
														<td
															className={cn(
																"px-2 py-1.5 text-right tabular-nums",
																bad
																	? "text-red-300"
																	: slow
																		? "text-amber-300"
																		: "text-zinc-200",
															)}
														>
															{Math.round(row.durationMs)}
														</td>
														<td
															className={cn(
																"px-2.5 py-1.5 text-right",
																bad ? "text-red-400" : "text-zinc-400",
															)}
														>
															{row.status}
														</td>
													</tr>
												);
											})}
										</tbody>
									</table>
								)}
							</div>
						</div>
					)}

					{tab === "system" && (
						<div className="space-y-3">
							<div className="flex items-center justify-between">
								<span className="text-xs text-zinc-400">
									{metrics
										? `v${metrics.version} · ${metrics.os}/${metrics.arch} · uptime ${formatDuration(metrics.uptimeSec)}`
										: "Carregando métricas…"}
								</span>
								<button
									type="button"
									onClick={() => void refreshMetrics()}
									className="inline-flex h-7 items-center gap-1 rounded-lg bg-white/[0.06] px-2.5 text-xs text-zinc-300 hover:bg-white/[0.12]"
								>
									<RefreshCw className="size-3" />
									<span>Atualizar</span>
								</button>
							</div>

							{metrics && (
								<>
									<div className="grid grid-cols-2 gap-2.5">
										<MetricCard
											label="RAM Rust"
											value={formatBytes(metrics.memoryBytes)}
										/>
										<MetricCard
											label="CPU Rust"
											value={`${metrics.cpuPercent.toFixed(1)}%`}
										/>
										<MetricCard
											label="SQLite"
											value={formatBytes(metrics.sqliteBytes)}
										/>
										<MetricCard
											label="Cache disco"
											value={formatBytes(metrics.cacheBytes)}
										/>
										<MetricCard
											label="cf_clearance"
											value={`${metrics.cfClearanceDomains} domínios`}
										/>
										<MetricCard
											label="waluna.browser"
											value={`${metrics.browser.backend} · ${metrics.browser.available ? "ok" : "off"}`}
										/>
									</div>

									<div className="rounded-xl bg-white/[0.03] p-3.5">
										<div className="flex items-center justify-between text-xs">
											<span className="font-medium text-zinc-200">
												Torrents (librqbit)
											</span>
											<span className="tabular-nums text-zinc-400">
												{metrics.torrents.active} ativos ·{" "}
												{metrics.torrents.peers} peers
											</span>
										</div>
										<div className="mt-2 flex items-center gap-4 font-mono text-[11px] text-zinc-400">
											<span>DL {formatSpeed(metrics.torrents.downloadBps)}</span>
											<span>UL {formatSpeed(metrics.torrents.uploadBps)}</span>
										</div>
									</div>

									<div className="flex items-center justify-between rounded-xl bg-white/[0.03] p-3.5">
										<div>
											<p className="text-xs font-medium text-zinc-200">
												Limpar cache temporário
											</p>
											<p className="mt-0.5 text-[11px] text-zinc-500">
												Remove imagens e arquivos temp sem tocar no banco.
											</p>
										</div>
										<button
											type="button"
											disabled={busyAction !== null}
											onClick={() =>
												void runAction(
													"clear-cache",
													async () => {
														const res = await clearDebugCaches();
														await refreshMetrics();
														toast.message(
															`Liberado ${formatBytes(res.freedBytes)}`,
														);
													},
													"Cache limpo",
												)
											}
											className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-zinc-300 px-3 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-50"
										>
											<Trash2 className="size-3.5" />
											<span>Limpar cache</span>
										</button>
									</div>
								</>
							)}
						</div>
					)}

					{tab === "actions" && (
						<div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
							<ActionTile
								icon={RefreshCw}
								label="Recarregar Sources"
								busy={busyAction === "reload-sources"}
								onClick={() =>
									void runAction(
										"reload-sources",
										reloadSourcesDebug,
										"Sources recarregadas",
									)
								}
							/>
							<ActionTile
								icon={RefreshCw}
								label="Recarregar Plugins"
								busy={busyAction === "reload-plugins"}
								onClick={() =>
									void runAction(
										"reload-plugins",
										reloadPluginsDebug,
										"Plugins recarregados",
									)
								}
							/>
							<ActionTile
								icon={FolderOpen}
								label="Abrir pasta de dados"
								busy={busyAction === "open-data"}
								onClick={() =>
									void runAction(
										"open-data",
										() => handleOpenDir("data"),
										"Pasta aberta",
									)
								}
							/>
							<ActionTile
								icon={FolderOpen}
								label="Abrir pasta de logs"
								busy={busyAction === "open-logs"}
								onClick={() =>
									void runAction(
										"open-logs",
										() => handleOpenDir("logs"),
										"Pasta de logs aberta",
									)
								}
							/>
							<ActionTile
								icon={Wrench}
								label="Reabrir Setup Wizard"
								busy={false}
								onClick={() => {
									openSetupWizard();
									setDebugDrawerOpen(false);
								}}
							/>
							<ActionTile
								icon={Activity}
								label="Preview Tela de Update"
								busy={false}
								onClick={() => {
									openPreviewUpdatePrompt();
									setDebugDrawerOpen(false);
								}}
							/>
							<ActionTile
								icon={RefreshCw}
								label="Disparar Sync AniList"
								busy={busyAction === "sync-anilist"}
								onClick={() =>
									void runAction(
										"sync-anilist",
										() => triggerAnilistSyncDebug(getActiveProfileIdSafe()),
										"Sync AniList disparado",
									)
								}
							/>
							<ActionTile
								icon={Bug}
								label="Testar waluna.browser"
								busy={busyAction === "test-browser"}
								onClick={() =>
									void runAction(
										"test-browser",
										async () => {
											const res = await rustFetch(`${getApiUrl()}/debug/metrics`);
											if (!res.ok) throw new Error(`HTTP ${res.status}`);
											const json = (await res.json()) as {
												data?: DebugMetrics;
											};
											const browser = json.data?.browser;
											toast.message(
												`Browser: ${browser?.backend ?? "none"} (${browser?.available ? "disponível" : "indisponível"})`,
											);
										},
										"Status do browser verificado",
									)
								}
							/>
						</div>
					)}
				</div>
			</div>
		</>
	);
}

function MetricCard({ label, value }: { label: string; value: string }) {
	return (
		<div className="rounded-xl bg-white/[0.03] px-3.5 py-2.5">
			<p className="text-[10px] uppercase tracking-wider text-zinc-500">
				{label}
			</p>
			<p className="mt-1 truncate font-mono text-xs font-medium text-zinc-100 tabular-nums">
				{value}
			</p>
		</div>
	);
}

function ActionTile({
	icon: Icon,
	label,
	busy,
	onClick,
}: {
	icon: typeof Bug;
	label: string;
	busy: boolean;
	onClick: () => void;
}) {
	return (
		<button
			type="button"
			disabled={busy}
			onClick={onClick}
			className="flex items-center gap-2.5 rounded-xl bg-white/[0.04] px-3.5 py-3 text-left text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.08] hover:text-white disabled:opacity-50"
		>
			<Icon className={cn("size-4 shrink-0 text-zinc-400", busy && "animate-spin")} />
			<span className="truncate">{label}</span>
		</button>
	);
}
