import type { QueryClient } from "@tanstack/react-query";
import { focusManager, QueryClientProvider } from "@tanstack/react-query";
import {
	createRootRouteWithContext,
	HeadContent,
	Scripts,
	useRouterState,
} from "@tanstack/react-router";
import React, { Suspense, useEffect, useRef, useState } from "react";
import { SkeletonTheme } from "react-loading-skeleton";
import { AnilistOutageBanner } from "@/components/layout/AnilistOutageBanner";
import { ErrorView } from "@/components/layout/error";
import { AnimatedOutlet, KeepAliveTabs } from "@/components/layout/KeepAliveTabs";
import { NotFound } from "@/components/layout/notfound";
import { PageBackButton } from "@/components/layout/PageBackButton";
import { RouteLoadingFallback } from "@/components/layout/RouteLoadingFallback";
import { WalunaBootSplash } from "@/components/layout/WalunaBootSplash";
import { WindowControls } from "@/components/layout/window-controls";
import { Toaster } from "@/components/ui/sonner";
import { UpdatePromptOverlay } from "@/components/updater/UpdatePromptOverlay";
import {
	deleteLegacyApiKeyStorage,
	hasCompletedApiSetup,
	setApiSetupCompleted,
} from "@/config/apiKeys";
import {
	getAskProfileOnStart,
	PROFILE_SELECTION_PERSIST_KEY,
	PROFILE_SELECTION_SESSION_KEY,
} from "@/features/profiles/constants/profile-session";
import {
	PersistentWatchHost,
	PlayerSessionProvider,
	usePlayerSession,
} from "@/features/watch/context/player-session-context";
import { WatchTogetherModal } from "@/features/rooms/components/WatchTogetherModal";
import { WatchTogetherSidePanel } from "@/features/rooms/components/WatchTogetherSidePanel";
import { WatchTogetherProvider } from "@/features/rooms/context/watch-together-context";
import { OstMiniPlayer } from "@/features/ost/components/OstMiniPlayer";
import { OstPlayerProvider } from "@/features/ost/context/ost-player-context";
import { useIdleReady } from "@/hooks/useIdleReady";
import {
	useAppFullscreen,
	useAppUiActive,
} from "@/lib/app-performance-lifecycle";
import { loadSettings, syncAppearancePreferences } from "@/lib/settings";
import {
	closeSetupWizard,
	getSetupStatus,
	useManualSetupWizardOpen,
} from "@/server/setup";
import { ensureDevApiPort, isDesktopRuntime } from "@/server/utils";
import { ThemeProvider } from "../components/theme-provider";

import "react-loading-skeleton/dist/skeleton.css";
import "../styles.css";

// Keep diagnostic panels entirely outside production chunks. Vite replaces
// import.meta.env.DEV at build time and tree-shakes this import in release.
const WalunaDevtools = import.meta.env.DEV
	? React.lazy(() => import("@/components/dev/waluna-devtools"))
	: null;
const DebugOverlay = import.meta.env.DEV
	? React.lazy(() => import("@/components/dev/DebugOverlay"))
	: null;
const ProfileExperience = React.lazy(() =>
	import("@/features/profiles/components/profile-experience").then((res) => ({
		default: res.ProfileExperience,
	})),
);
const SetupWizard = React.lazy(() =>
	import("@/components/startup/SetupWizard").then((module) => ({
		default: module.SetupWizard,
	})),
);
const StartupSetup = React.lazy(() =>
	import("@/components/startup/StartupSetup").then((module) => ({
		default: module.StartupSetup,
	})),
);
const BottomBar = React.lazy(() =>
	import("@/components/layout/sidebar").then((module) => ({
		default: module.BottomBar,
	})),
);
const AppRuntimeBridges = React.lazy(() =>
	import("@/components/runtime/AppRuntimeBridges").then((module) => ({
		default: module.AppRuntimeBridges,
	})),
);
interface MyRouterContext {
	queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<MyRouterContext>()({
	// Discover the backend API port before any route loader fetches data. In dev
	// the backend may fall back from 8080 to another port; this probes /health
	// and caches the working port. No-op on desktop (Tauri injects the URL).
	beforeLoad: async () => {
		if (typeof window !== "undefined") {
			await ensureDevApiPort();
		}
	},
	component: RootComponent,
	notFoundComponent: NotFound,
	errorComponent: ({ error, reset }) => (
		<ErrorView error={error} reset={reset} />
	),
});

function RootComponent() {
	const { queryClient } = Route.useRouteContext();
	const uiActive = useAppUiActive();
	const appFullscreen = useAppFullscreen();
	useEffect(() => {
		focusManager.setFocused(uiActive);
		return () => focusManager.setFocused(undefined);
	}, [uiActive]);
	const [mounted, setMounted] = useState(false);
	const [profileGateChecked, setProfileGateChecked] = useState(
		() => typeof window !== "undefined",
	);
	const [profileReady, setProfileReady] = useState(() =>
		getInitialProfileReady(),
	);
	const [apiSetupComplete, setApiSetupComplete] = useState(() =>
		hasCompletedApiSetup(),
	);
	const [firstRunSetupComplete, setFirstRunSetupComplete] = useState<
		boolean | null
	>(null);
	const [settingsReady, setSettingsReady] = useState(false);
	const [startupForceReady, setStartupForceReady] = useState(false);
	const [startupRevealed, setStartupRevealed] = useState(false);
	const [startupExiting, setStartupExiting] = useState(false);
	const [startupUiChunks, setStartupUiChunks] = useState({
		setup: false,
		profile: false,
		shell: false,
	});
	const [, setStartupQueryTick] = useState(0);
	const enteringProfileRef = useRef(false);

	// Only subscribe to route changes at the root while startup splash is still
	// active or when entering/leaving /watch/* fullscreen mode. Otherwise the
	// entire root tree would re-render twice (pending + idle) on every tab switch.
	const startupNeedsRouter = !startupRevealed && !startupForceReady;
	const startupRouteKey = useRouterState({
		select: (state) => (startupNeedsRouter ? state.location.pathname : ""),
	});
	const startupRouterPending = useRouterState({
		select: (state) =>
			startupNeedsRouter ? state.status === "pending" : false,
	});
	const isWatchRoute = useRouterState({
		select: (state) => state.location.pathname.startsWith("/watch/"),
	});

	const runtimeReady = useIdleReady(profileReady);

	useEffect(() => {
		let active = true;
		setMounted(true);
		deleteLegacyApiKeyStorage();
		void Promise.allSettled([
			loadSettings(),
			syncAppearancePreferences(),
			getSetupStatus()
				.then((res) => {
					if (!active) return;
					if (res.ok && res.data) {
						const done = Boolean(res.data.setupCompleted);
						setFirstRunSetupComplete(done);
						if (done) {
							setApiSetupCompleted(true);
							setApiSetupComplete(true);
						}
					} else {
						setFirstRunSetupComplete(true);
					}
				})
				.catch(() => {
					if (active) setFirstRunSetupComplete(true);
				}),
		]).finally(() => {
			if (active) setSettingsReady(true);
		});
		const selectedProfile = getInitialProfileId();
		setProfileReady(Boolean(selectedProfile));
		const nextSetupComplete = hasCompletedApiSetup();
		setApiSetupComplete(nextSetupComplete);
		setProfileGateChecked(true);

		if (!nextSetupComplete) {
			void import("@/components/startup/StartupSetup").finally(() => {
				if (active) setStartupUiChunks((prev) => ({ ...prev, setup: true }));
			});
		} else {
			setStartupUiChunks((prev) => ({ ...prev, setup: true }));
		}

		void Promise.all([
			import("@/components/layout/sidebar"),
			import("@/features/home/components/DesktopHomeScreen"),
		]).finally(() => {
			if (active) setStartupUiChunks((prev) => ({ ...prev, shell: true }));
		});
		if (!selectedProfile) {
			void import("@/features/profiles/components/profile-experience").finally(
				() => {
					if (active)
						setStartupUiChunks((prev) => ({ ...prev, profile: true }));
				},
			);
			void Promise.all([
				import("@/hooks/useProfiles"),
				import("@/features/profiles/hooks/usePreloadProfile"),
			]).then(([{ profileKeys, profilesQueryOptions }, { preloadProfilePrimaryMedia }]) =>
				queryClient
					.ensureQueryData(profilesQueryOptions())
					.then((res) => {
						if (!active) return;
						const list = res?.data ?? [];
						const current =
							list.find((p) => p.id === res?.activeProfileId) ?? list[0];
						if (!current) return;
						void preloadProfilePrimaryMedia(current);
						// In browser mode (e.g. localhost:3000), sync directly into the
						// backend's active profile when it has no PIN lock so the user
						// doesn't have to reconfigure or re-select everything.
						if (!isDesktopRuntime() && !getAskProfileOnStart() && !current.hasPin) {
							try {
								window.sessionStorage.setItem(
									PROFILE_SELECTION_SESSION_KEY,
									current.id,
								);
								window.localStorage.setItem(
									PROFILE_SELECTION_PERSIST_KEY,
									current.id,
								);
							} catch {
								// ignore storage failures
							}
							queryClient.setQueryData(profileKeys.active, current);
							setProfileReady(true);
						}
					})
					.catch(() => undefined),
			);
		} else {
			setStartupUiChunks((prev) => ({ ...prev, profile: true }));
			void import("@/hooks/useLibrary").then(
				({ continueWatchingQueryOptions }) =>
					queryClient.prefetchQuery(continueWatchingQueryOptions()),
			);
			// Warm active profile banner + avatar immediately at boot (don't wait for idle)
			void Promise.all([
				import("@/hooks/useProfiles"),
				import("@/features/profiles/hooks/usePreloadProfile"),
			]).then(
				([{ profileKeys, profilesQueryOptions }, { preloadProfilePrimaryMedia }]) =>
					queryClient
						.ensureQueryData(profilesQueryOptions())
						.then((res) => {
							const list = res?.data ?? [];
							const current =
								list.find((p) => p.id === res?.activeProfileId) ?? list[0];
							if (!current) return;
							queryClient.setQueryData(profileKeys.active, current);
							void preloadProfilePrimaryMedia(current);
						})
						.catch(() => undefined),
			);
		}
		void import("@/hooks/useTrending").then(({ prefetchHomeFeeds }) =>
			prefetchHomeFeeds(queryClient),
		);

		return () => {
			active = false;
		};
	}, [queryClient]);

	useEffect(() => {
		if (typeof window === "undefined") return;
		let active = true;
		const maxTimer = window.setTimeout(() => {
			if (active) setStartupForceReady(true);
		}, 2800);

		return () => {
			active = false;
			window.clearTimeout(maxTimer);
		};
	}, []);

	useEffect(() => {
		if (startupRevealed) return;
		return queryClient.getQueryCache().subscribe(() => {
			setStartupQueryTick((tick) => tick + 1);
		});
	}, [queryClient, startupRevealed]);

	function handleProfileEnter() {
		if (enteringProfileRef.current) return;
		enteringProfileRef.current = true;
		const continueWatchingWarm = import("@/hooks/useLibrary").then(
			({ continueWatchingQueryOptions }) =>
				queryClient.prefetchQuery(continueWatchingQueryOptions()),
		);
		const homeWarm = import("@/hooks/useTrending").then(
			({ prefetchHomeFeeds }) => prefetchHomeFeeds(queryClient),
		);
		const profileMediaWarm = Promise.all([
			import("@/hooks/useProfiles"),
			import("@/features/profiles/hooks/usePreloadProfile"),
		]).then(
			([{ profileKeys, profilesQueryOptions }, { preloadProfilePrimaryMedia }]) =>
				queryClient
					.ensureQueryData(profilesQueryOptions())
					.then((res) => {
						const list = res?.data ?? [];
						const current =
							list.find((p) => p.id === res?.activeProfileId) ?? list[0];
						if (!current) return;
						queryClient.setQueryData(profileKeys.active, current);
						return preloadProfilePrimaryMedia(current);
					})
					.catch(() => undefined),
		);
		const shellWarm = Promise.all([
			import("@/components/layout/sidebar"),
			import("@/features/home/components/DesktopHomeScreen"),
		]);
		const readinessGate = Promise.allSettled([
			homeWarm,
			continueWatchingWarm,
			profileMediaWarm,
			shellWarm,
		]);
		void Promise.race([
			readinessGate,
			new Promise<void>((resolve) => {
				window.setTimeout(resolve, 650);
			}),
		]).finally(() => {
			enteringProfileRef.current = false;
			setProfileReady(true);
		});
	}

	const showProfileGate = !profileGateChecked || !profileReady;
	const isCriticalStartupReady = (() => {
		if (startupRevealed || startupForceReady) return true;
		if (!mounted || !profileGateChecked || !settingsReady) {
			return false;
		}
		if (!apiSetupComplete) {
			return startupUiChunks.setup;
		}
		if (showProfileGate) {
			const profilesState = queryClient.getQueryState(["profiles"]);
			return Boolean(
				startupUiChunks.profile &&
					profilesState &&
					profilesState.status !== "pending",
			);
		}
		if (!startupUiChunks.shell || startupRouterPending) return false;
		if (startupRouteKey === "/") {
			const trendingState = queryClient.getQueryState([
				"anime",
				"home",
				"trending",
			]);
			const seasonState = queryClient.getQueryState([
				"anime",
				"home",
				"season",
			]);
			return Boolean(
				trendingState &&
					trendingState.status !== "pending" &&
					seasonState &&
					seasonState.status !== "pending",
			);
		}
		return true;
	})();

	useEffect(() => {
		if (startupRevealed || startupExiting || !isCriticalStartupReady) return;
		const desktopWindow = window as Window & {
			__WALUNA_DESKTOP?: boolean;
			__TAURI_INTERNALS__?: unknown;
		};
		if (desktopWindow.__WALUNA_DESKTOP || desktopWindow.__TAURI_INTERNALS__) {
			let cancelled = false;
			let raf2 = 0;
			const raf1 = window.requestAnimationFrame(() => {
				raf2 = window.requestAnimationFrame(() => {
					if (cancelled) return;
					void import("@tauri-apps/api/core")
						.then(({ invoke }) => invoke("waluna_reveal_main_window"))
						.catch(() => undefined)
						.finally(() => {
							if (!cancelled) setStartupRevealed(true);
						});
				});
			});
			return () => {
				cancelled = true;
				window.cancelAnimationFrame(raf1);
				if (raf2) window.cancelAnimationFrame(raf2);
			};
		}

		setStartupExiting(true);
	}, [isCriticalStartupReady, startupExiting, startupRevealed]);

	useEffect(() => {
		if (!startupExiting || startupRevealed) return;
		const timer = window.setTimeout(() => {
			setStartupRevealed(true);
		}, 200);
		return () => window.clearTimeout(timer);
	}, [startupExiting, startupRevealed]);
	const isDesktopTauri =
		mounted &&
		Boolean(
			(
				window as Window & {
					__WALUNA_DESKTOP?: boolean;
					__TAURI_INTERNALS__?: unknown;
				}
			).__WALUNA_DESKTOP ||
				(
					window as Window & {
						__WALUNA_DESKTOP?: boolean;
						__TAURI_INTERNALS__?: unknown;
					}
				).__TAURI_INTERNALS__,
		);
	const devtoolsEnabled =
		mounted &&
		import.meta.env.DEV &&
		import.meta.env.VITE_WALUNA_DEVTOOLS === "1";
	const immersivePlayer = isWatchRoute && appFullscreen;

	return (
		<html lang="pt-BR" suppressHydrationWarning>
			<head>
				{/* Aplica a classe de tema antes do React carregar para evitar flash visual */}
				<script
					// biome-ignore lint/security/noDangerouslySetInnerHtml: script local de tema precisa rodar antes da hidratacao
					dangerouslySetInnerHTML={{
						__html: `
              (function() {
                try {
                  const settings = JSON.parse(localStorage.getItem('waluna-ui-preferences-v1') || '{}');
                  const appearance = settings?.appearance || {};
                  if (typeof appearance.language === 'string' && appearance.language.trim()) {
                    window.document.documentElement.lang = appearance.language.trim();
                  }
                  const theme = appearance.theme || localStorage.getItem('waluna-theme') || 'system';
                  const root = window.document.documentElement;
                  root.classList.remove('light', 'dark');
                  if (theme === 'system') {
                    const systemTheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
                    root.classList.add(systemTheme);
                  } else {
                    root.classList.add(theme);
                  }
                  root.dataset.walunaScrollbars = appearance.showScrollbars === false ? 'off' : 'on';
                  root.dataset.walunaAnimations = appearance.animations === false ? 'off' : 'on';
                  root.dataset.walunaBackdrop = localStorage.getItem('waluna-backdrop-effects') === 'on' ? 'on' : 'off';
                  root.style.setProperty('--waluna-font-scale', String(appearance.fontScale || 1));
                  const fontStacks = {
                    poppins: '"Poppins", "Segoe UI", system-ui, -apple-system, sans-serif',
                    inter: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
                    jakarta: '"Plus Jakarta Sans", "Segoe UI", system-ui, -apple-system, sans-serif',
                    nunito: '"Nunito", "Segoe UI", system-ui, -apple-system, sans-serif',
                    outfit: '"Outfit", "Segoe UI", system-ui, -apple-system, sans-serif',
                    system: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
                  };
                  const fontId = typeof appearance.fontFamily === 'string' ? appearance.fontFamily : 'poppins';
                  let fontStack = fontStacks[fontId] || fontStacks.poppins;
                  if (fontId.indexOf('custom:') === 0) {
                    const customId = fontId.slice(7);
                    const customList = JSON.parse(localStorage.getItem('waluna-custom-fonts-meta-v1') || '[]');
                    const found = Array.isArray(customList) ? customList.find(function(f){ return f && f.id === customId; }) : null;
                    if (found && found.familyName) {
                      fontStack = '"' + String(found.familyName).replace(/["\\\\]/g, '') + '", ' + fontStacks.poppins;
                    }
                  }
                  root.dataset.walunaFont = fontId;
                  root.style.setProperty('--waluna-font-sans', fontStack);
                } catch (e) {}
              })();
            `,
					}}
				/>
				<HeadContent />
				<link rel="icon" type="image/svg+xml" href="/brand/icon.svg" />
				<link rel="stylesheet" href="/ui-fonts/ui-fonts.css" />
				<link rel="stylesheet" href="/startup.css" />
				<meta
					name="viewport"
					content="width=device-width, initial-scale=1, viewport-fit=cover"
				/>
			</head>
			<body>
				<QueryClientProvider client={queryClient}>
					<ThemeProvider defaultTheme="system">
						<SkeletonTheme
							baseColor="#101012"
							highlightColor="#18181b"
							duration={1.4}
						>
							<PlayerSessionProvider>
								<WatchTogetherProvider>
									<OstPlayerProvider>
										<RootShellChrome
											immersivePlayer={immersivePlayer}
											isWatchRoute={isWatchRoute}
											mounted={mounted}
											startupRevealed={startupRevealed}
											isDesktopTauri={isDesktopTauri}
											startupExiting={startupExiting}
											firstRunSetupComplete={firstRunSetupComplete}
											onFirstRunSetupComplete={() => {
												setFirstRunSetupComplete(true);
												setApiSetupCompleted(true);
												setApiSetupComplete(true);
											}}
											apiSetupComplete={apiSetupComplete}
											setApiSetupComplete={setApiSetupComplete}
											profileGateChecked={profileGateChecked}
											showProfileGate={showProfileGate}
											handleProfileEnter={handleProfileEnter}
											devtoolsEnabled={devtoolsEnabled}
											runtimeReady={runtimeReady}
										/>
									</OstPlayerProvider>
								</WatchTogetherProvider>
							</PlayerSessionProvider>
						</SkeletonTheme>
					</ThemeProvider>
				</QueryClientProvider>

				<Scripts />
			</body>
		</html>
	);
}

function RootShellChrome({
	immersivePlayer,
	isWatchRoute,
	mounted,
	startupRevealed,
	isDesktopTauri,
	startupExiting,
	firstRunSetupComplete,
	onFirstRunSetupComplete,
	apiSetupComplete,
	setApiSetupComplete,
	profileGateChecked,
	showProfileGate,
	handleProfileEnter,
	devtoolsEnabled,
	runtimeReady,
}: {
	immersivePlayer: boolean;
	isWatchRoute: boolean;
	mounted: boolean;
	startupRevealed: boolean;
	isDesktopTauri: boolean;
	startupExiting: boolean;
	firstRunSetupComplete: boolean | null;
	onFirstRunSetupComplete: () => void;
	apiSetupComplete: boolean;
	setApiSetupComplete: (value: boolean) => void;
	profileGateChecked: boolean;
	showProfileGate: boolean;
	handleProfileEnter: () => void;
	devtoolsEnabled: boolean;
	runtimeReady: boolean;
}) {
	const playerSession = usePlayerSession();
	const manualSetupWizardOpen = useManualSetupWizardOpen();
	const hideChrome = immersivePlayer || playerSession?.mode === "pip";
	const inFullPlayer = isWatchRoute && playerSession?.mode !== "mini";

	return (
		<>
			{!hideChrome && <WindowControls inFullPlayer={inFullPlayer} />}
			{mounted && !startupRevealed && !isDesktopTauri && (
				<WalunaBootSplash overlay exiting={startupExiting} />
			)}

			{!mounted ? (
				<ProfileHydrationScreen />
			) : firstRunSetupComplete === false ? (
				<Suspense fallback={<ProfileHydrationScreen />}>
					<SetupWizard
						mode="first-run"
						onComplete={onFirstRunSetupComplete}
					/>
				</Suspense>
			) : !apiSetupComplete ? (
				<Suspense fallback={<ProfileHydrationScreen />}>
					<StartupSetup onComplete={() => setApiSetupComplete(true)} />
				</Suspense>
			) : !profileGateChecked ? (
				<ProfileHydrationScreen />
			) : showProfileGate ? (
				<Suspense fallback={<ProfileHydrationScreen />}>
					<ProfileExperience mode="startup" onEnter={handleProfileEnter} />
				</Suspense>
			) : (
				<div
					className={`waluna-desktop-shell bg-background text-foreground font-sans antialiased ${hideChrome ? "" : "waluna-desktop-shell-with-nav"}`}
				>
					{!hideChrome && (
						<Suspense fallback={null}>
							<BottomBar />
						</Suspense>
					)}
					<div className="relative flex min-w-0 flex-col">
						{!hideChrome && <PageBackButton />}
						<main className="flex h-full min-w-0 flex-1 flex-col">
							<div className="desktop-route-enter flex min-h-0 min-w-0 flex-1 flex-col">
								<KeepAliveTabs />
								<AnimatedOutlet />
							</div>
						</main>
					</div>
					<PersistentWatchHost />
				</div>
			)}

			{devtoolsEnabled && WalunaDevtools && (
				<Suspense fallback={null}>
					<WalunaDevtools />
				</Suspense>
			)}

			{import.meta.env.DEV && mounted && DebugOverlay && (
				<Suspense fallback={null}>
					<DebugOverlay />
				</Suspense>
			)}

			{manualSetupWizardOpen && (
				<Suspense fallback={null}>
					<SetupWizard
						mode="reopen"
						onComplete={() => closeSetupWizard()}
						onClose={() => closeSetupWizard()}
					/>
				</Suspense>
			)}

			<UpdatePromptOverlay />
			<AnilistOutageBanner />
			<OstMiniPlayer />
			<WatchTogetherModal />
			<WatchTogetherSidePanel />

			<Toaster
				position="top-right"
				offset={{
					top: hideChrome ? "1rem" : "2.75rem",
					right: "1rem",
				}}
			/>
			{runtimeReady && (
				<Suspense fallback={null}>
					<AppRuntimeBridges />
				</Suspense>
			)}
		</>
	);
}

function getInitialProfileId() {
	if (typeof window === "undefined") return null;
	const sessionProfile = window.sessionStorage.getItem(
		PROFILE_SELECTION_SESSION_KEY,
	);
	if (sessionProfile) return sessionProfile;
	if (!getAskProfileOnStart()) {
		const persisted = window.localStorage.getItem(
			PROFILE_SELECTION_PERSIST_KEY,
		);
		if (persisted) return persisted;
	}
	return null;
}

function getInitialProfileReady() {
	return Boolean(getInitialProfileId());
}

function ProfileHydrationScreen() {
	return <RouteLoadingFallback />;
}
