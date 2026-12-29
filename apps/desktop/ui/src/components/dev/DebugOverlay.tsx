import { useQueryClient } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import {
	Activity,
	Bug,
	Check,
	Copy,
	Crown,
	Download,
	FolderOpen,
	Gauge,
	Maximize2,
	Minimize2,
	RefreshCw,
	Trash2,
	Wrench,
	X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { DebugProfileOwnerPanel } from "./DebugProfileOwnerPanel";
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
import { type UiLocale, useI18n } from "@/lib/i18n";
import {
	getAppearancePreferences,
	updateAppearancePreferences,
} from "@/lib/settings";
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
	resetCircuitBreakersDebug,
	triggerAnilistSyncDebug,
} from "@/server/debug";
import { openStoragePathFn } from "@/server/settings";
import { openSetupWizard } from "@/server/setup";
import { getApiUrl, rustFetch } from "@/server/utils";

type DrawerTab = "perf" | "logs" | "profiler" | "system" | "actions" | "profile";

const MAX_BACKEND_LOGS = 300;
const MAX_SPARK_SAMPLES = 60;
const MAX_DROP_EVENTS = 50;
const MAX_ROUTE_TIMINGS = 20;
const MAX_LONG_TASKS = 30;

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

interface FpsDropEvent {
	id: number;
	timestamp: string;
	route: string;
	fromFps: number;
	toFps: number;
	worstFrameMs: number;
	cause: "route" | "longtask" | "frame";
}

interface RouteTiming {
	id: number;
	timestamp: string;
	from: string;
	to: string;
	durationMs: number;
	minFps: number;
}

interface LongTaskEntry {
	id: number;
	timestamp: string;
	durationMs: number;
	route: string;
	name: string;
}

interface PerfSnapshot {
	fps: number;
	avgFps: number;
	minFps: number;
	baselineFps: number;
	worstFrameMs: number;
	droppedFrames: number;
	jsHeapMb: number | null;
	samples: number[];
	drops: FpsDropEvent[];
	routeTimings: RouteTiming[];
	longTasks: LongTaskEntry[];
}

const INITIAL_PERF: PerfSnapshot = {
	fps: 0,
	avgFps: 0,
	minFps: 0,
	baselineFps: 60,
	worstFrameMs: 0,
	droppedFrames: 0,
	jsHeapMb: null,
	samples: [],
	drops: [],
	routeTimings: [],
	longTasks: [],
};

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

function formatTime(iso: string, locale: UiLocale): string {
	try {
		return new Date(iso).toLocaleTimeString(locale, {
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

/**
 * Lightweight FPS + drop detector kept outside the drawer table trees so
 * ticking FPS never causes expensive re-renders.
 */
function usePerfTelemetry(enabled: boolean, pathname: string) {
	const [perf, setPerf] = useState<PerfSnapshot>(INITIAL_PERF);
	const routeRef = useRef(pathname);
	const lastRouteChangeAtRef = useRef(0);
	const lastLongTaskAtRef = useRef(0);
	const seqRef = useRef(1);
	const pendingRouteRef = useRef<{
		from: string;
		to: string;
		startedAt: number;
		minFps: number;
	} | null>(null);
	const statsRef = useRef({
		samples: [] as number[],
		drops: [] as FpsDropEvent[],
		routeTimings: [] as RouteTiming[],
		longTasks: [] as LongTaskEntry[],
		droppedFrames: 0,
		minFps: Infinity,
		baselineFps: 60,
		worstFrameMs: 0,
		lastFps: 0,
	});

	const resetPerf = useCallback(() => {
		statsRef.current = {
			samples: [],
			drops: [],
			routeTimings: [],
			longTasks: [],
			droppedFrames: 0,
			minFps: Infinity,
			baselineFps: statsRef.current.baselineFps,
			worstFrameMs: 0,
			lastFps: 0,
		};
		setPerf({ ...INITIAL_PERF, baselineFps: statsRef.current.baselineFps });
	}, []);

	// Track route transitions (start -> double rAF painted frame).
	useEffect(() => {
		if (!enabled) {
			routeRef.current = pathname;
			return;
		}
		if (routeRef.current === pathname) return;
		const from = routeRef.current;
		routeRef.current = pathname;
		const now = performance.now();
		lastRouteChangeAtRef.current = now;
		pendingRouteRef.current = {
			from,
			to: pathname,
			startedAt: now,
			minFps: statsRef.current.lastFps || 0,
		};

		let cancelled = false;
		let raf2 = 0;
		const raf1 = window.requestAnimationFrame(() => {
			raf2 = window.requestAnimationFrame(() => {
				if (cancelled || !pendingRouteRef.current) return;
				const pending = pendingRouteRef.current;
				pendingRouteRef.current = null;
				const entry: RouteTiming = {
					id: seqRef.current++,
					timestamp: new Date().toISOString(),
					from: pending.from,
					to: pending.to,
					durationMs: Math.round(performance.now() - pending.startedAt),
					minFps: pending.minFps,
				};
				statsRef.current.routeTimings = [
					entry,
					...statsRef.current.routeTimings,
				].slice(0, MAX_ROUTE_TIMINGS);
			});
		});
		return () => {
			cancelled = true;
			window.cancelAnimationFrame(raf1);
			if (raf2) window.cancelAnimationFrame(raf2);
		};
	}, [enabled, pathname]);

	// Observe JS main-thread long tasks (> 50ms).
	useEffect(() => {
		if (!enabled || typeof PerformanceObserver === "undefined") return;
		let observer: PerformanceObserver | null = null;
		try {
			observer = new PerformanceObserver((list) => {
				for (const entry of list.getEntries()) {
					lastLongTaskAtRef.current = performance.now();
					const item: LongTaskEntry = {
						id: seqRef.current++,
						timestamp: new Date().toISOString(),
						durationMs: Math.round(entry.duration),
						route: routeRef.current,
						name: entry.name || "self",
					};
					statsRef.current.longTasks = [
						item,
						...statsRef.current.longTasks,
					].slice(0, MAX_LONG_TASKS);
				}
			});
			observer.observe({ entryTypes: ["longtask"] });
		} catch {
			return;
		}
		return () => observer?.disconnect();
	}, [enabled]);

	// Sample frames and detect drops relative to the detected monitor refresh rate.
	useEffect(() => {
		if (!enabled) return;
		let raf = 0;
		let frames = 0;
		let windowStart = performance.now();
		let prevFrame = windowStart;
		let windowWorstMs = 0;
		const frameDeltas: number[] = [];

		const tick = (now: number) => {
			const delta = now - prevFrame;
			prevFrame = now;
			frames += 1;
			if (delta > windowWorstMs && delta < 5000) windowWorstMs = delta;
			if (delta > 0 && delta < 200) frameDeltas.push(delta);

			const st = statsRef.current;
			const targetBudgetMs = 1000 / Math.max(60, st.baselineFps);
			if (delta > targetBudgetMs * 1.9 && delta < 5000) {
				st.droppedFrames += 1;
			}
			if (delta > st.worstFrameMs && delta < 5000) {
				st.worstFrameMs = delta;
			}

			const elapsed = now - windowStart;
			if (elapsed >= 350) {
				const fps = Math.round((frames * 1000) / elapsed);
				const prevFps = st.lastFps || fps;
				st.lastFps = fps;

				// Estimate monitor baseline from recent fast frames (handles 60/120/144/180Hz).
				if (frameDeltas.length >= 12) {
					const sorted = [...frameDeltas].sort((a, b) => a - b);
					const p25 = sorted[Math.floor(sorted.length * 0.25)];
					if (p25 > 0) {
						const est = Math.round(1000 / p25);
						const snapped =
							est >= 165 ? 180 : est >= 135 ? 144 : est >= 105 ? 120 : 60;
						if (snapped > st.baselineFps) st.baselineFps = snapped;
					}
					frameDeltas.length = 0;
				}

				st.samples = [...st.samples, fps].slice(-MAX_SPARK_SAMPLES);
				if (fps > 0 && fps < st.minFps) st.minFps = fps;
				if (
					pendingRouteRef.current &&
					fps > 0 &&
					(pendingRouteRef.current.minFps === 0 ||
						fps < pendingRouteRef.current.minFps)
				) {
					pendingRouteRef.current.minFps = fps;
				}

				const dropThreshold = Math.round(st.baselineFps * 0.82);
				const bigDrop =
					st.samples.length > 3 &&
					fps > 0 &&
					fps < dropThreshold &&
					prevFps - fps >= Math.max(12, Math.round(st.baselineFps * 0.12));

				if (bigDrop) {
					const cause: FpsDropEvent["cause"] =
						now - lastRouteChangeAtRef.current < 850
							? "route"
							: now - lastLongTaskAtRef.current < 700
								? "longtask"
								: "frame";
					const evt: FpsDropEvent = {
						id: seqRef.current++,
						timestamp: new Date().toISOString(),
						route: routeRef.current,
						fromFps: prevFps,
						toFps: fps,
						worstFrameMs: Math.round(windowWorstMs * 10) / 10,
						cause,
					};
					st.drops = [evt, ...st.drops].slice(0, MAX_DROP_EVENTS);
				}

				const sum = st.samples.reduce((acc, v) => acc + v, 0);
				const avgFps =
					st.samples.length > 0 ? Math.round(sum / st.samples.length) : fps;
				const mem = (performance as PerformanceWithMemory).memory;
				const jsHeapMb =
					mem && Number.isFinite(mem.usedJSHeapSize)
						? Math.round(mem.usedJSHeapSize / (1024 * 1024))
						: null;

				setPerf({
					fps,
					avgFps,
					minFps: Number.isFinite(st.minFps) ? st.minFps : fps,
					baselineFps: st.baselineFps,
					worstFrameMs: Math.round(st.worstFrameMs * 10) / 10,
					droppedFrames: st.droppedFrames,
					jsHeapMb,
					samples: st.samples,
					drops: st.drops,
					routeTimings: st.routeTimings,
					longTasks: st.longTasks,
				});

				frames = 0;
				windowWorstMs = 0;
				windowStart = now;
			}

			raf = window.requestAnimationFrame(tick);
		};
		raf = window.requestAnimationFrame(tick);
		return () => window.cancelAnimationFrame(raf);
	}, [enabled]);

	return { perf, resetPerf };
}

function FpsSparkline({
	samples,
	baseline,
	width = 76,
	height = 20,
}: {
	samples: number[];
	baseline: number;
	width?: number;
	height?: number;
}) {
	if (samples.length < 2) {
		return (
			<svg width={width} height={height} className="opacity-30" aria-hidden="true">
				<line
					x1={0}
					y1={height / 2}
					x2={width}
					y2={height / 2}
					stroke="currentColor"
					strokeWidth={1}
				/>
			</svg>
		);
	}
	const max = Math.max(baseline, ...samples, 60);
	const points = samples
		.map((val, i) => {
			const x = (i / (MAX_SPARK_SAMPLES - 1)) * width;
			const y = height - Math.min(1, Math.max(0, val / max)) * (height - 2) - 1;
			return `${x.toFixed(1)},${y.toFixed(1)}`;
		})
		.join(" ");
	const latest = samples[samples.length - 1] ?? 0;
	const stroke =
		latest < baseline * 0.65
			? "#f87171"
			: latest < baseline * 0.85
				? "#fbbf24"
				: "#a1a1aa";

	return (
		<svg
			width={width}
			height={height}
			viewBox={`0 0 ${width} ${height}`}
			className="overflow-visible"
			aria-hidden="true"
		>
			<polyline
				points={points}
				fill="none"
				stroke={stroke}
				strokeWidth={1.35}
				strokeLinejoin="round"
				strokeLinecap="round"
			/>
		</svg>
	);
}

function DebugHud({
	perf,
	metrics,
	wsStatus,
	wsPingMs,
	pathname,
	drawerOpen,
	onToggleDrawer,
}: {
	perf: PerfSnapshot;
	metrics: DebugMetrics | null;
	wsStatus: string;
	wsPingMs: number | null;
	pathname: string;
	drawerOpen: boolean;
	onToggleDrawer: () => void;
}) {
	const { t } = useI18n();
	const [expanded, setExpanded] = useState(false);
	const rustRamMb =
		metrics && metrics.memoryBytes > 0
			? Math.round(metrics.memoryBytes / (1024 * 1024))
			: null;
	const fpsTone =
		perf.fps > 0 && perf.fps < perf.baselineFps * 0.65
			? "text-red-400"
			: perf.fps > 0 && perf.fps < perf.baselineFps * 0.85
				? "text-amber-300"
				: "text-zinc-100";
	const lastRoute = perf.routeTimings[0];

	return (
		<div
			className="fixed bottom-4 left-4 z-[9990] flex flex-col gap-1.5 rounded-2xl bg-[#0b0b0e]/92 px-3 py-1.5 font-mono text-[11px] text-zinc-300 shadow-xl ring-1 ring-white/[0.08]"
			style={{ transform: "translate3d(0,0,0)" }}
		>
			<div className="flex items-center gap-2.5">
				<span
					className={cn(
						"size-1.5 shrink-0 rounded-full",
						wsStatus === "connected" ? "bg-emerald-400" : "bg-amber-400",
					)}
					title={`WebSocket: ${wsStatus}`}
				/>
				<span className={cn("tabular-nums font-medium", fpsTone)}>
					{perf.fps} FPS
				</span>
				{expanded && (
					<FpsSparkline
						samples={perf.samples}
						baseline={perf.baselineFps}
						width={64}
						height={16}
					/>
				)}
				{perf.drops.length > 0 && (
					<span
						className="tabular-nums text-amber-300/90"
						title={t("dev.hud.dropsTitle")}
					>
						{perf.drops.length}↓
					</span>
				)}
				{perf.jsHeapMb != null && (
					<span className="tabular-nums text-zinc-400">
						JS {perf.jsHeapMb}M
					</span>
				)}
				{rustRamMb != null && (
					<span className="tabular-nums text-zinc-400">RS {rustRamMb}M</span>
				)}
				{wsPingMs != null && (
					<span className="tabular-nums text-zinc-400">{wsPingMs}ms</span>
				)}
				<span className="max-w-[110px] truncate text-zinc-500">
					{pathname}
				</span>
				<button
					type="button"
					onClick={() => setExpanded((v) => !v)}
					className="inline-flex size-5 items-center justify-center rounded-full bg-white/[0.06] text-zinc-400 transition-colors hover:bg-white/[0.12] hover:text-zinc-100"
					title={expanded ? t("dev.hud.collapse") : t("dev.hud.expand")}
				>
					{expanded ? (
						<Minimize2 className="size-2.5" />
					) : (
						<Maximize2 className="size-2.5" />
					)}
				</button>
				<button
					type="button"
					onClick={onToggleDrawer}
					className="inline-flex h-5 items-center gap-1 rounded-full bg-white/[0.08] px-2 font-sans text-[10px] font-medium text-zinc-100 transition-colors hover:bg-white/[0.14]"
					title={t("dev.hud.openDrawerTitle")}
				>
					<Bug className="size-3" />
					<span>{drawerOpen ? t("common.close") : t("dev.title")}</span>
				</button>
			</div>

			{expanded && (
				<div className="flex items-center gap-3 border-t border-white/[0.06] pt-1 text-[10px] text-zinc-400 tabular-nums">
					<span>{t("dev.hud.avg", { value: perf.avgFps })}</span>
					<span>{t("dev.hud.min", { value: perf.minFps })}</span>
					<span>{t("dev.hud.base", { value: perf.baselineFps })}</span>
					<span>{t("dev.hud.worst", { value: perf.worstFrameMs })}</span>
					<span>{t("dev.hud.drop", { value: perf.droppedFrames })}</span>
					{lastRoute && (
						<span className="truncate text-zinc-300">
							{lastRoute.to} {lastRoute.durationMs}ms
						</span>
					)}
				</div>
			)}
		</div>
	);
}

function DebugOverlayInner() {
	const { t, locale } = useI18n();
	const debug = useDebugModeState();
	const queryClient = useQueryClient();
	const pathname = useRouterState({ select: (s) => s.location.pathname });
	const [tab, setTab] = useState<DrawerTab>("perf");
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
	const [animationsEnabled, setAnimationsEnabled] = useState(
		() => getAppearancePreferences().animations,
	);
	const [backdropOff, setBackdropOff] = useState(() => {
		if (typeof document === "undefined") return false;
		return document.documentElement.dataset.walunaBackdrop === "off";
	});

	const { perf, resetPerf } = usePerfTelemetry(
		debug.enabled && (debug.showHud || debug.drawerOpen),
		pathname,
	);

	const cheatBufferRef = useRef("");
	const cheatResetTimerRef = useRef<number | null>(null);
	const pingSentRef = useRef<Map<string, number>>(new Map());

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
				toast.message(
					next ? t("dev.toastEnabled") : t("dev.toastDisabled"),
				);
				return;
			}
			cheatResetTimerRef.current = window.setTimeout(() => {
				cheatBufferRef.current = "";
				cheatResetTimerRef.current = null;
			}, 3000);
		};
		const onBlur = () => clearCheatBuffer();
		window.addEventListener("keydown", onKeyDown);
		window.addEventListener("blur", onBlur);
		return () => {
			clearCheatBuffer();
			window.removeEventListener("keydown", onKeyDown);
			window.removeEventListener("blur", onBlur);
		};
	}, [debug.enabled, t]);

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

	const buildFullReport = async () => {
		const backend = await fetchDebugReport();
		return {
			...backend,
			frontendPerf: {
				fps: perf.fps,
				avgFps: perf.avgFps,
				minFps: perf.minFps,
				baselineFps: perf.baselineFps,
				worstFrameMs: perf.worstFrameMs,
				droppedFrames: perf.droppedFrames,
				jsHeapMb: perf.jsHeapMb,
				drops: perf.drops,
				routeTimings: perf.routeTimings,
				longTasks: perf.longTasks,
			},
		};
	};

	const handleCopyReport = async () => {
		setBusyAction("copy-report");
		try {
			const report = await buildFullReport();
			await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
			setCopied(true);
			toast.success(t("dev.toastReportCopied"));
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
			const report = await buildFullReport();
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
			toast.success(t("dev.toastReportExported"));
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
			// keep UI cleared
		}
	};

	const handleOpenDir = async (kind: "data" | "logs") => {
		await openStoragePathFn({ data: { kind } });
	};

	const queryCacheStats = useMemo(() => {
		if (!debug.drawerOpen || tab !== "system") return null;
		const all = queryClient.getQueryCache().getAll();
		return {
			total: all.length,
			fetching: all.filter((q) => q.state.fetchStatus === "fetching").length,
			stale: all.filter((q) => q.isStale()).length,
		};
	}, [debug.drawerOpen, tab, queryClient]);

	if (!debug.enabled) return null;

	return (
		<>
			{debug.showHud && (
				<DebugHud
					perf={perf}
					metrics={metrics}
					wsStatus={wsStatus}
					wsPingMs={wsPingMs}
					pathname={pathname}
					drawerOpen={debug.drawerOpen}
					onToggleDrawer={() => setDebugDrawerOpen(!debug.drawerOpen)}
				/>
			)}

			<div
				aria-hidden={!debug.drawerOpen}
				className={cn(
					"fixed inset-y-0 right-0 z-[9995] flex w-full max-w-[560px] flex-col bg-[#0c0c0f]/96 text-zinc-100 shadow-2xl ring-1 ring-white/[0.07] transition-transform duration-200 ease-out",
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
							{t("dev.title")}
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
							<span>{copied ? t("common.copied") : t("dev.copyReport")}</span>
						</button>
						<button
							type="button"
							disabled={busyAction !== null}
							onClick={() => void handleExportReport()}
							title={t("dev.exportReportTitle")}
							className="inline-flex size-7 items-center justify-center rounded-lg bg-white/[0.06] text-zinc-300 transition-colors hover:bg-white/[0.12] hover:text-white disabled:opacity-50"
						>
							<Download className="size-3.5" />
						</button>
						<button
							type="button"
							onClick={() => setDebugDrawerOpen(false)}
							title={t("dev.closeDrawerTitle")}
							className="inline-flex size-7 items-center justify-center rounded-lg bg-white/[0.06] text-zinc-400 transition-colors hover:bg-white/[0.12] hover:text-white"
						>
							<X className="size-3.5" />
						</button>
					</div>
				</div>

				<div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-2">
					<div className="flex items-center gap-1 overflow-x-auto">
						{(
							[
								["perf", t("dev.tabs.perf"), Gauge],
								["logs", t("dev.tabs.logs"), Bug],
								["profiler", t("dev.tabs.profiler"), Activity],
								["system", t("dev.tabs.system"), RefreshCw],
								["profile", t("dev.tabs.profile"), Crown],
								["actions", t("dev.tabs.actions"), Wrench],
							] as const
						).map(([id, label, Icon]) => {
							const active = tab === id;
							return (
								<button
									key={id}
									type="button"
									onClick={() => setTab(id)}
									className={cn(
										"inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors",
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
					<label className="flex shrink-0 items-center gap-1.5 text-[11px] text-zinc-400">
						<span>{t("dev.hud.label")}</span>
						<Switch
							aria-label={t("dev.hud.aria")}
							checked={debug.showHud}
							onCheckedChange={setDebugHudVisible}
						/>
					</label>
				</div>

				<div className="min-h-0 flex-1 overflow-y-auto p-4">
					{tab === "perf" && (
						<div className="space-y-4">
							<div className="flex items-center justify-between">
								<span className="text-xs text-zinc-400">
									{t("dev.perf.realtime", { hz: perf.baselineFps })}
								</span>
								<button
									type="button"
									onClick={resetPerf}
									className="inline-flex h-7 items-center gap-1 rounded-lg bg-white/[0.06] px-2.5 text-xs text-zinc-300 hover:bg-white/[0.12]"
								>
									<Trash2 className="size-3" />
									<span>{t("dev.perf.reset")}</span>
								</button>
							</div>

							<div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
								<MetricCard label={t("dev.perf.fps")} value={`${perf.fps}`} />
								<MetricCard
									label={t("dev.perf.avg")}
									value={`${perf.avgFps}`}
								/>
								<MetricCard
									label={t("dev.perf.min")}
									value={`${perf.minFps}`}
								/>
								<MetricCard
									label={t("dev.perf.worst")}
									value={`${perf.worstFrameMs}ms`}
								/>
								<MetricCard
									label={t("dev.perf.drops")}
									value={`${perf.droppedFrames}f`}
								/>
							</div>

							<div className="rounded-xl bg-black/45 p-3">
								<FpsSparkline
									samples={perf.samples}
									baseline={perf.baselineFps}
									width={490}
									height={56}
								/>
							</div>

							<div className="space-y-2">
								<p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
									{t("dev.perf.fpsDropsTitle", { count: perf.drops.length })}
								</p>
								<div className="max-h-44 space-y-1 overflow-y-auto rounded-xl bg-black/40 p-2 font-mono text-[11px]">
									{perf.drops.length === 0 ? (
										<p className="py-5 text-center font-sans text-xs text-zinc-500">
											{t("dev.perf.noDrops")}
										</p>
									) : (
										perf.drops.map((d) => (
											<div
												key={d.id}
												className="flex items-center justify-between gap-2 rounded-md px-2 py-1 hover:bg-white/[0.04]"
											>
												<div className="flex min-w-0 items-center gap-2">
													<span className="shrink-0 text-zinc-600 tabular-nums">
														{formatTime(d.timestamp, locale)}
													</span>
													<span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] uppercase text-amber-300">
														{d.cause}
													</span>
													<span className="truncate text-zinc-400">
														{d.route}
													</span>
												</div>
												<div className="shrink-0 tabular-nums">
													<span className="text-zinc-500">{d.fromFps}</span>
													<span className="mx-1 text-zinc-600">→</span>
													<span className="text-red-400">{d.toFps}</span>
													<span className="ml-2 text-zinc-500">
														{d.worstFrameMs}ms
													</span>
												</div>
											</div>
										))
									)}
								</div>
							</div>

							<div className="space-y-2">
								<p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
									{t("dev.perf.routeChangesTitle", {
										count: perf.routeTimings.length,
									})}
								</p>
								<div className="max-h-40 space-y-1 overflow-y-auto rounded-xl bg-black/40 p-2 font-mono text-[11px]">
									{perf.routeTimings.length === 0 ? (
										<p className="py-4 text-center font-sans text-xs text-zinc-500">
											{t("dev.perf.noRouteTimings")}
										</p>
									) : (
										perf.routeTimings.map((rt) => (
											<div
												key={rt.id}
												className="flex items-center justify-between gap-2 rounded-md px-2 py-1 hover:bg-white/[0.04]"
											>
												<span className="truncate text-zinc-300">
													{rt.from} → {rt.to}
												</span>
												<span className="shrink-0 tabular-nums text-zinc-400">
													<span
														className={
															rt.durationMs > 250
																? "text-amber-300"
																: "text-zinc-200"
														}
													>
														{rt.durationMs}ms
													</span>
													{rt.minFps > 0 && (
														<span className="ml-2 text-zinc-500">
															{t("dev.hud.min", { value: rt.minFps })}
														</span>
													)}
												</span>
											</div>
										))
									)}
								</div>
							</div>

							{perf.longTasks.length > 0 && (
								<div className="space-y-2">
									<p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
										{t("dev.perf.longTasksTitle", {
											count: perf.longTasks.length,
										})}
									</p>
									<div className="max-h-32 space-y-1 overflow-y-auto rounded-xl bg-black/40 p-2 font-mono text-[11px]">
										{perf.longTasks.map((lt) => (
											<div
												key={lt.id}
												className="flex items-center justify-between gap-2 rounded-md px-2 py-1"
											>
												<span className="truncate text-zinc-400">
													{lt.route} ({lt.name})
												</span>
												<span className="shrink-0 tabular-nums text-red-400">
													{lt.durationMs}ms
												</span>
											</div>
										))}
									</div>
								</div>
							)}
						</div>
					)}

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
											{lvl === "all"
												? t("dev.logs.allLevels")
												: lvl.toUpperCase()}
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
											{mod === "all" ? t("dev.logs.allModules") : mod}
										</option>
									))}
								</select>
								<input
									value={search}
									onChange={(e) => setSearch(e.target.value)}
									placeholder={t("dev.logs.searchPlaceholder")}
									className="h-7 min-w-[120px] flex-1 rounded-lg bg-zinc-900 px-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none"
								/>
								<button
									type="button"
									onClick={() => void handleClearLogs()}
									className="inline-flex h-7 items-center gap-1 rounded-lg bg-white/[0.06] px-2 text-xs text-zinc-300 hover:bg-white/[0.12]"
								>
									<Trash2 className="size-3" />
									<span>{t("common.clear")}</span>
								</button>
							</div>

							<div className="min-h-0 flex-1 space-y-1 overflow-y-auto rounded-xl bg-black/50 p-2 font-mono text-[11px]">
								{mergedLogs.length === 0 ? (
									<p className="py-8 text-center font-sans text-xs text-zinc-500">
										{t("dev.logs.empty")}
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
														{formatTime(entry.timestamp, locale)}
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
									{t("dev.profiler.summary", { count: profiler.length })}
								</span>
								<button
									type="button"
									onClick={() => void refreshProfiler()}
									className="inline-flex h-7 items-center gap-1 rounded-lg bg-white/[0.06] px-2.5 text-xs text-zinc-300 hover:bg-white/[0.12]"
								>
									<RefreshCw className="size-3" />
									<span>{t("dev.refresh")}</span>
								</button>
							</div>
							<div className="overflow-hidden rounded-xl bg-black/40">
								{profiler.length === 0 ? (
									<p className="py-8 text-center text-xs text-zinc-500">
										{t("dev.profiler.empty")}
									</p>
								) : (
									<table className="w-full text-left font-mono text-[11px]">
										<thead className="border-b border-white/[0.06] text-[10px] text-zinc-500">
											<tr>
												<th className="px-2.5 py-2 font-medium">
													{t("dev.profiler.colExtension")}
												</th>
												<th className="px-2 py-2 font-medium">
													{t("dev.profiler.colOperation")}
												</th>
												<th className="px-2 py-2 text-right font-medium">
													{t("dev.profiler.colMs")}
												</th>
												<th className="px-2.5 py-2 text-right font-medium">
													{t("dev.profiler.colStatus")}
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
										? t("dev.system.summary", {
												version: metrics.version,
												os: metrics.os,
												arch: metrics.arch,
												uptime: formatDuration(metrics.uptimeSec),
											})
										: t("dev.system.loadingMetrics")}
								</span>
								<button
									type="button"
									onClick={() => void refreshMetrics()}
									className="inline-flex h-7 items-center gap-1 rounded-lg bg-white/[0.06] px-2.5 text-xs text-zinc-300 hover:bg-white/[0.12]"
								>
									<RefreshCw className="size-3" />
									<span>{t("dev.refresh")}</span>
								</button>
							</div>

							{metrics && (
								<>
									<div className="grid grid-cols-2 gap-2.5">
										<MetricCard
											label={t("dev.system.ramRust")}
											value={formatBytes(metrics.memoryBytes)}
										/>
										<MetricCard
											label={t("dev.system.cpuRust")}
											value={`${metrics.cpuPercent.toFixed(1)}%`}
										/>
										<MetricCard
											label={t("dev.system.sqlite")}
											value={formatBytes(metrics.sqliteBytes)}
										/>
										<MetricCard
											label={t("dev.system.diskCache")}
											value={formatBytes(metrics.cacheBytes)}
										/>
										<MetricCard
											label="cf_clearance"
											value={t("dev.system.domainsCount", {
												count: metrics.cfClearanceDomains,
											})}
										/>
										<MetricCard
											label="waluna.browser"
											value={`${metrics.browser.backend} · ${metrics.browser.available ? t("dev.system.statusOk") : t("dev.system.statusOff")}`}
										/>
									</div>

									{queryCacheStats && (
										<div className="flex items-center justify-between rounded-xl bg-white/[0.03] p-3.5 text-xs">
											<div>
												<p className="font-medium text-zinc-200">
													{t("dev.system.rqCache")}
												</p>
												<p className="mt-0.5 text-[11px] tabular-nums text-zinc-500">
													{t("dev.system.rqStats", {
														total: queryCacheStats.total,
														fetching: queryCacheStats.fetching,
														stale: queryCacheStats.stale,
													})}
												</p>
											</div>
											<button
												type="button"
												onClick={() => {
													void queryClient.invalidateQueries();
													toast.success(t("dev.toastQueriesInvalidated"));
												}}
												className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-white/[0.07] px-3 text-xs font-medium text-zinc-200 hover:bg-white/[0.13]"
											>
												<RefreshCw className="size-3" />
												<span>{t("dev.system.invalidate")}</span>
											</button>
										</div>
									)}

									<div className="rounded-xl bg-white/[0.03] p-3.5">
										<div className="flex items-center justify-between text-xs">
											<span className="font-medium text-zinc-200">
												{t("dev.system.torrents")}
											</span>
											<span className="tabular-nums text-zinc-400">
												{t("dev.system.torrentsStats", {
													active: metrics.torrents.active,
													peers: metrics.torrents.peers,
												})}
											</span>
										</div>
										<div className="mt-2 flex items-center gap-4 font-mono text-[11px] text-zinc-400">
											<span>DL {formatSpeed(metrics.torrents.downloadBps)}</span>
											<span>UL {formatSpeed(metrics.torrents.uploadBps)}</span>
										</div>
									</div>

									{metrics.providers && (
										<div className="rounded-xl bg-white/[0.03] p-3.5 space-y-2.5">
											<div className="flex items-center justify-between text-xs">
												<span className="font-medium text-zinc-200">
													{t("dev.system.providersTitle")}
												</span>
												<button
													type="button"
													disabled={busyAction !== null}
													onClick={() =>
														void runAction(
															"reset-breakers",
															async () => {
																await resetCircuitBreakersDebug();
																await refreshMetrics();
															},
															t("dev.toastBreakersReset"),
														)
													}
													className="inline-flex h-7 items-center gap-1 rounded-lg bg-white/[0.07] px-2.5 text-[11px] font-medium text-zinc-200 hover:bg-white/[0.13] disabled:opacity-50"
												>
													<RefreshCw className="size-3" />
													<span>{t("dev.reset")}</span>
												</button>
											</div>
											<div className="grid grid-cols-2 gap-2">
												{(
													[
														["anilist", "AniList"],
														["tmdb", "TMDB"],
														["fanart", "Fanart.tv"],
														["id_mapping", "ID Mapping"],
													] as const
												).map(([key, label]) => {
													const snap = metrics.providers?.[key];
													const state = snap?.state ?? "ok";
													const dotClass =
														state === "open"
															? "bg-red-400"
															: state === "degraded"
																? "bg-amber-400"
																: "bg-emerald-400";
													const statusText =
														state === "open"
															? t("dev.system.breakerOpen", {
																	sec: snap?.retryInSec ?? 0,
																})
															: state === "degraded"
																? t("dev.system.breakerDegraded", {
																		count: snap?.consecutiveFailures ?? 0,
																	})
																: t("common.online");
													return (
														<div
															key={key}
															className="flex items-center justify-between rounded-lg bg-black/30 px-2.5 py-2 text-[11px]"
														>
															<span className="flex items-center gap-1.5 font-medium text-zinc-200">
																<span
																	className={cn(
																		"size-1.5 rounded-full",
																		dotClass,
																	)}
																/>
																{label}
															</span>
															<span className="tabular-nums text-zinc-400">
																{statusText}
															</span>
														</div>
													);
												})}
											</div>
										</div>
									)}

									{metrics.cacheStats && (
										<div className="rounded-xl bg-white/[0.03] p-3.5 text-xs space-y-1.5">
											<div className="flex items-center justify-between">
												<span className="font-medium text-zinc-200">
													{t("dev.system.offlineCacheTitle")}
												</span>
												<span className="tabular-nums text-[11px] text-zinc-500">
													{t("dev.system.l1Items", {
														count: metrics.cacheStats.metadataCache.l1Entries,
													})}
												</span>
											</div>
											<div className="grid grid-cols-2 gap-2 pt-1 text-[11px] tabular-nums text-zinc-400">
												<div>
													{t("dev.system.pinned")}{" "}
													<span className="text-zinc-200">
														{formatBytes(metrics.cacheStats.pinnedBytes)}
													</span>
												</div>
												<div>
													{t("dev.system.temporary")}{" "}
													<span className="text-zinc-200">
														{formatBytes(metrics.cacheStats.temporaryBytes)}
													</span>
												</div>
											</div>
										</div>
									)}

									<div className="flex items-center justify-between rounded-xl bg-white/[0.03] p-3.5">
										<div>
											<p className="text-xs font-medium text-zinc-200">
												{t("settings.storage.clearTempLabel")}
											</p>
											<p className="mt-0.5 text-[11px] text-zinc-500">
												{t("dev.system.clearTempDesc")}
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
															t("dev.toastFreed", {
																size: formatBytes(res.freedBytes),
															}),
														);
													},
													t("dev.toastCacheCleared"),
												)
											}
											className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-zinc-300 px-3 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-50"
										>
											<Trash2 className="size-3.5" />
											<span>{t("dev.system.clearCache")}</span>
										</button>
									</div>
								</>
							)}
						</div>
					)}

					{tab === "profile" && <DebugProfileOwnerPanel />}

					{tab === "actions" && (
						<div className="space-y-4">
							<div className="space-y-2 rounded-xl bg-white/[0.03] p-3.5">
								<p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
									{t("dev.actions.gpuAbTest")}
								</p>
								<div className="flex items-center justify-between text-xs">
									<span className="text-zinc-200">
										{t("dev.actions.uiAnimations")}
									</span>
									<Switch
										aria-label={t("dev.actions.toggleAnimationsAria")}
										checked={animationsEnabled}
										onCheckedChange={(checked) => {
											setAnimationsEnabled(checked);
											updateAppearancePreferences({ animations: checked });
										}}
									/>
								</div>
								<div className="flex items-center justify-between text-xs">
									<span className="text-zinc-200">
										{t("dev.actions.disableBackdropBlur")}
									</span>
									<Switch
										aria-label={t("dev.actions.disableBackdropBlur")}
										checked={backdropOff}
										onCheckedChange={(checked) => {
											setBackdropOff(checked);
											document.documentElement.dataset.walunaBackdrop = checked
												? "off"
												: "on";
										}}
									/>
								</div>
							</div>

							<div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
								<ActionTile
									icon={RefreshCw}
									label={t("dev.actions.reloadSources")}
									busy={busyAction === "reload-sources"}
									onClick={() =>
										void runAction(
											"reload-sources",
											reloadSourcesDebug,
											t("dev.actions.reloadSourcesDone"),
										)
									}
								/>
								<ActionTile
									icon={RefreshCw}
									label={t("dev.actions.reloadPlugins")}
									busy={busyAction === "reload-plugins"}
									onClick={() =>
										void runAction(
											"reload-plugins",
											reloadPluginsDebug,
											t("dev.actions.reloadPluginsDone"),
										)
									}
								/>
								<ActionTile
									icon={FolderOpen}
									label={t("dev.actions.openData")}
									busy={busyAction === "open-data"}
									onClick={() =>
										void runAction(
											"open-data",
											() => handleOpenDir("data"),
											t("dev.actions.openDataDone"),
										)
									}
								/>
								<ActionTile
									icon={FolderOpen}
									label={t("dev.actions.openLogs")}
									busy={busyAction === "open-logs"}
									onClick={() =>
										void runAction(
											"open-logs",
											() => handleOpenDir("logs"),
											t("dev.actions.openLogsDone"),
										)
									}
								/>
								<ActionTile
									icon={Wrench}
									label={t("dev.actions.reopenSetup")}
									busy={false}
									onClick={() => {
										openSetupWizard();
										setDebugDrawerOpen(false);
									}}
								/>
								<ActionTile
									icon={Activity}
									label={t("dev.actions.previewUpdate")}
									busy={false}
									onClick={() => {
										openPreviewUpdatePrompt();
										setDebugDrawerOpen(false);
									}}
								/>
								<ActionTile
									icon={RefreshCw}
									label={t("dev.actions.syncAnilist")}
									busy={busyAction === "sync-anilist"}
									onClick={() =>
										void runAction(
											"sync-anilist",
											() => triggerAnilistSyncDebug(getActiveProfileIdSafe()),
											t("dev.actions.syncAnilistDone"),
										)
									}
								/>
								<ActionTile
									icon={Bug}
									label={t("dev.actions.testBrowser")}
									busy={busyAction === "test-browser"}
									onClick={() =>
										void runAction(
											"test-browser",
											async () => {
												const res = await rustFetch(
													`${getApiUrl()}/debug/metrics`,
												);
												if (!res.ok) throw new Error(`HTTP ${res.status}`);
												const json = (await res.json()) as {
													data?: DebugMetrics;
												};
												const browser = json.data?.browser;
												toast.message(
													t("dev.actions.browserStatus", {
														backend: browser?.backend ?? "none",
														status: browser?.available
															? t("dev.actions.available")
															: t("dev.actions.unavailable"),
													}),
												);
											},
											t("dev.actions.testBrowserDone"),
										)
									}
								/>
								<ActionTile
									icon={RefreshCw}
									label={t("dev.actions.invalidateQuery")}
									busy={false}
									onClick={() => {
										void queryClient.invalidateQueries();
										toast.success(t("dev.toastQueriesInvalidated"));
									}}
								/>
								<ActionTile
									icon={Trash2}
									label={t("dev.actions.resetMiniplayer")}
									busy={false}
									onClick={() => {
										window.localStorage.removeItem(
											"waluna:miniplayer-position",
										);
										toast.success(t("dev.actions.resetMiniplayerDone"));
									}}
								/>
							</div>
						</div>
					)}
				</div>
			</div>
		</>
	);
}

function MetricCard({ label, value }: { label: string; value: string }) {
	return (
		<div className="rounded-xl bg-white/[0.03] px-3 py-2.5">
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
			<Icon
				className={cn("size-4 shrink-0 text-zinc-400", busy && "animate-spin")}
			/>
			<span className="truncate">{label}</span>
		</button>
	);
}
