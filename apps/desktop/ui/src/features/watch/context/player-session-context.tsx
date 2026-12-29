import { useNavigate, useRouterState } from "@tanstack/react-router";
import { ChevronLeft, Loader2 } from "lucide-react";
import {
	Component,
	type ErrorInfo,
	lazy,
	type ReactNode,
	Suspense,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { useI18n } from "@/lib/i18n";
import { isDesktopRuntime } from "@/server/utils";
import type { WatchSearch } from "../types/watch-types";
import {
	type ActiveWatchSession,
	type PlayerDisplayMode,
	PlayerSessionContext,
	type PlayerSessionContextValue,
	usePlayerSession,
} from "./player-session-store";

export type { ActiveWatchSession, PlayerDisplayMode };
export { usePlayerSession };

const LazyWatchScreen = lazy(() =>
	import("../components/watch-screen").then((module) => ({
		default: module.WatchScreen,
	})),
);

function isTauriDesktop() {
	return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function setNativeWindowPip(enabled: boolean, noActivate = false) {
	if (typeof document !== "undefined") {
		if (enabled) {
			document.documentElement.dataset.walunaPip = "on";
		} else {
			delete document.documentElement.dataset.walunaPip;
		}
	}
	if (!isTauriDesktop()) return;
	void import("@tauri-apps/api/core")
		.then(({ invoke }) =>
			invoke("waluna_window_set_pip", {
				enabled,
				noActivate,
			}),
		)
		.catch(() => {});
}

function resetNativeMpvViewport() {
	if (!isTauriDesktop()) return;
	void import("@tauri-apps/api/core")
		.then(({ invoke }) => invoke("waluna_mpv_set_viewport", { rect: null }))
		.catch(() => {});
}

function exitNativeFullscreenIfActive() {
	if (typeof document === "undefined") return;
	const wasFullscreen =
		document.documentElement.dataset.walunaNativeFullscreen === "true";
	if (wasFullscreen) {
		delete document.documentElement.dataset.walunaNativeFullscreen;
		window.dispatchEvent(new Event("waluna:fullscreen-change"));
	}
	if (!isTauriDesktop()) return;
	if (!wasFullscreen) {
		void import("@tauri-apps/api/window")
			.then(async ({ getCurrentWindow }) => {
				if (await getCurrentWindow().isFullscreen()) {
					const { invoke } = await import("@tauri-apps/api/core");
					await invoke("waluna_window_set_fullscreen", { enabled: false });
				}
			})
			.catch(() => {});
		return;
	}
	void import("@tauri-apps/api/core")
		.then(({ invoke }) =>
			invoke("waluna_window_set_fullscreen", { enabled: false }),
		)
		.catch(async () => {
			const { getCurrentWindow } = await import("@tauri-apps/api/window");
			await getCurrentWindow().setFullscreen(false);
		});
}

function setMiniModeAttr(enabled: boolean) {
	if (typeof document === "undefined") return;
	if (enabled) {
		document.documentElement.setAttribute("data-waluna-mpv-mini", "true");
	} else {
		document.documentElement.removeAttribute("data-waluna-mpv-mini");
	}
}

export function PlayerSessionProvider({ children }: { children: ReactNode }) {
	const navigate = useNavigate();
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});
	const [session, setSession] = useState<ActiveWatchSession | null>(null);
	const [mode, setMode] = useState<PlayerDisplayMode>("full");
	const [isClosing, setIsClosing] = useState(false);
	const modeRef = useRef<PlayerDisplayMode>(mode);
	modeRef.current = mode;
	const sessionRef = useRef<ActiveWatchSession | null>(session);
	sessionRef.current = session;
	const modeBeforePipRef = useRef<"full" | "mini">("full");
	const exitingToMiniRef = useRef(false);
	const lastNonWatchPathRef = useRef<string>("/");
	const prevPathnameRef = useRef<string>(pathname);

	useEffect(() => {
		if (!pathname.startsWith("/watch/")) {
			lastNonWatchPathRef.current = pathname || "/";
			exitingToMiniRef.current = false;
			setIsClosing(false);
		}
	}, [pathname]);

	// Only close the session when transitioning *away* from /watch/ while in full mode
	// (e.g. browser back). Never close when expanding from miniplayer before navigation settles.
	useEffect(() => {
		const prevPath = prevPathnameRef.current;
		prevPathnameRef.current = pathname;
		if (
			sessionRef.current &&
			modeRef.current === "full" &&
			prevPath.startsWith("/watch/") &&
			!pathname.startsWith("/watch/")
		) {
			setNativeWindowPip(false);
			resetNativeMpvViewport();
			setSession(null);
		}
	}, [pathname]);

	const activateWatchRoute = useCallback(
		(routeId: string, search: WatchSearch) => {
			if (exitingToMiniRef.current) {
				return;
			}
			setIsClosing(false);
			if (modeRef.current === "pip") {
				setNativeWindowPip(false);
			}
			setMiniModeAttr(false);
			resetNativeMpvViewport();
			modeRef.current = "full";
			setMode("full");
			setSession((prev) => {
				if (
					prev &&
					prev.routeId === routeId &&
					JSON.stringify(prev.search) === JSON.stringify(search)
				) {
					return prev;
				}
				return { routeId, search };
			});
		},
		[],
	);

	const updateSessionSearch = useCallback((search: WatchSearch) => {
		setSession((prev) => (prev ? { ...prev, search } : prev));
	}, []);

	const enterMiniplayer = useCallback(() => {
		const active = sessionRef.current;
		if (!active) return;
		if (modeRef.current === "pip") {
			setNativeWindowPip(false);
		}
		exitNativeFullscreenIfActive();
		exitingToMiniRef.current = true;
		setMiniModeAttr(true);
		modeRef.current = "mini";
		setMode("mini");
		const currentPath =
			typeof window !== "undefined" ? window.location.pathname : pathname;
		if (currentPath.startsWith("/watch/") || pathname.startsWith("/watch/")) {
			const infoId =
				active.search.animeId ||
				(active.search.type !== "torrent" ? active.routeId : "");
			if (infoId) {
				void navigate({
					to: "/info/$id",
					params: { id: String(infoId) },
					search: { source: active.search.infoSource || "anilist" } as never,
					replace: true,
				});
			} else {
				void navigate({
					to: (lastNonWatchPathRef.current || "/") as never,
					replace: true,
				});
			}
		}
	}, [navigate, pathname]);

	const expandToFull = useCallback(() => {
		const active = sessionRef.current;
		if (!active) return;
		exitingToMiniRef.current = false;
		if (modeRef.current === "pip") {
			setNativeWindowPip(false);
		}
		setMiniModeAttr(false);
		resetNativeMpvViewport();
		modeRef.current = "full";
		setMode("full");
		if (!pathname.startsWith("/watch/")) {
			void navigate({
				to: "/watch/$id",
				params: { id: active.routeId },
				search: active.search as never,
			});
		}
	}, [navigate, pathname]);

	const enterPip = useCallback((options?: { noActivate?: boolean }) => {
		if (!sessionRef.current) return;
		if (modeRef.current !== "pip") {
			modeBeforePipRef.current =
				modeRef.current === "mini" ? "mini" : "full";
		}
		resetNativeMpvViewport();
		modeRef.current = "pip";
		setMode("pip");
		setNativeWindowPip(true, Boolean(options?.noActivate));
	}, []);

	const exitPip = useCallback(() => {
		if (modeRef.current !== "pip") return;
		setNativeWindowPip(false);
		const restoreMode = modeBeforePipRef.current;
		modeRef.current = restoreMode;
		setMode(restoreMode);
		if (restoreMode === "full") {
			resetNativeMpvViewport();
		}
	}, []);

	const togglePip = useCallback(() => {
		if (modeRef.current === "pip") {
			exitPip();
		} else {
			enterPip();
		}
	}, [enterPip, exitPip]);

	const closeSession = useCallback(
		(options?: { navigateAway?: boolean }) => {
			const active = sessionRef.current;
			exitingToMiniRef.current = false;
			const currentPath =
				typeof window !== "undefined" ? window.location.pathname : pathname;
			const onWatch =
				currentPath.startsWith("/watch/") || pathname.startsWith("/watch/");
			const shouldNavigateAway = options?.navigateAway !== false && onWatch;
			if (onWatch) {
				setIsClosing(true);
			}
			exitNativeFullscreenIfActive();
			setNativeWindowPip(false);
			setMiniModeAttr(false);
			resetNativeMpvViewport();
			modeRef.current = "full";
			setMode("full");
			setSession(null);
			if (shouldNavigateAway) {
				const infoId =
					active?.search.animeId ||
					(active && active.search.type !== "torrent" ? active.routeId : "");
				if (infoId) {
					void navigate({
						to: "/info/$id",
						params: { id: String(infoId) },
						search: { source: active?.search.infoSource || "anilist" } as never,
						replace: true,
					});
				} else {
					void navigate({
						to: (lastNonWatchPathRef.current || "/") as never,
						replace: true,
					});
				}
			}
		},
		[navigate, pathname],
	);

	useEffect(() => {
		return () => {
			if (modeRef.current === "pip") {
				setNativeWindowPip(false);
			}
			resetNativeMpvViewport();
		};
	}, []);

	const value = useMemo<PlayerSessionContextValue>(
		() => ({
			session,
			mode,
			isClosing,
			activateWatchRoute,
			updateSessionSearch,
			enterMiniplayer,
			expandToFull,
			enterPip,
			exitPip,
			togglePip,
			closeSession,
		}),
		[
			activateWatchRoute,
			closeSession,
			enterMiniplayer,
			enterPip,
			exitPip,
			expandToFull,
			isClosing,
			mode,
			session,
			togglePip,
			updateSessionSearch,
		],
	);

	return (
		<PlayerSessionContext.Provider value={value}>
			{children}
		</PlayerSessionContext.Provider>
	);
}

function WatchHostErrorFallback({
	onRetry,
	onClose,
}: {
	onRetry: () => void;
	onClose: () => void;
}) {
	const { t } = useI18n();
	return (
		<div className="fixed inset-0 z-[205] flex flex-col items-center justify-center gap-4 bg-zinc-950 px-6 text-center text-zinc-100">
			<p className="text-sm font-medium text-zinc-300">
				{t("watch.host.startError")}
			</p>
			<div className="flex items-center gap-2.5">
				<button
					type="button"
					onClick={onRetry}
					className="rounded-lg bg-zinc-300 px-4 py-2 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200"
				>
					{t("watch.error.retry")}
				</button>
				<button
					type="button"
					onClick={onClose}
					className="rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
				>
					{t("player.controls.back")}
				</button>
			</div>
		</div>
	);
}

class WatchHostErrorBoundary extends Component<
	{
		resetKey: string;
		onReset: () => void;
		onClose: () => void;
		children: ReactNode;
	},
	{ hasError: boolean }
> {
	state = { hasError: false };

	static getDerivedStateFromError() {
		return { hasError: true };
	}

	componentDidCatch(error: Error, info: ErrorInfo) {
		console.error("WatchHost error:", error, info);
		if (typeof document !== "undefined") {
			document.documentElement.removeAttribute("data-waluna-mpv-wid");
			document.documentElement.removeAttribute("data-waluna-mpv-mini");
			delete document.documentElement.dataset.walunaPip;
		}
	}

	componentDidUpdate(prevProps: { resetKey: string }) {
		if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
			this.setState({ hasError: false });
		}
	}

	render() {
		if (this.state.hasError) {
			return (
				<WatchHostErrorFallback
					onRetry={() => {
						this.setState({ hasError: false });
						this.props.onReset();
					}}
					onClose={this.props.onClose}
				/>
			);
		}
		return this.props.children;
	}
}

function WatchHostChunkFallback({ onBack }: { onBack: () => void }) {
	const { t } = useI18n();
	return (
		<div className="fixed inset-0 z-[200] flex flex-col items-center justify-center gap-3 bg-zinc-950 text-zinc-100">
			<button
				type="button"
				aria-label={t("player.controls.back")}
				onClick={onBack}
				className="fixed left-5 top-[calc(var(--waluna-titlebar-height,0px)+1rem)] inline-flex size-9 items-center justify-center rounded-full text-white/70 transition-colors hover:bg-white/10 hover:text-white"
			>
				<ChevronLeft size={22} />
			</button>
			<Loader2 className="size-7 animate-spin text-zinc-400" />
			<span className="text-sm font-medium text-zinc-200">
				{t("player.loading.video")}
			</span>
		</div>
	);
}

export function PersistentWatchHost() {
	const ctx = usePlayerSession();
	const [retryTick, setRetryTick] = useState(0);
	if (!ctx?.session) return null;
	const resetKey = `${ctx.session.routeId}:${ctx.session.search.ep ?? ""}:${retryTick}`;
	const fallback =
		ctx.mode === "full" && isDesktopRuntime() ? (
			<WatchHostChunkFallback onBack={() => ctx.closeSession()} />
		) : null;

	return (
		<WatchHostErrorBoundary
			resetKey={resetKey}
			onReset={() => setRetryTick((tick) => tick + 1)}
			onClose={() => ctx.closeSession()}
		>
			<Suspense fallback={fallback}>
				<LazyWatchScreen
					routeId={ctx.session.routeId}
					search={ctx.session.search}
				/>
			</Suspense>
		</WatchHostErrorBoundary>
	);
}
