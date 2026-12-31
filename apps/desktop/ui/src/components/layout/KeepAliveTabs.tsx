import { Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import {
	type CSSProperties,
	createContext,
	lazy,
	memo,
	Suspense,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { RouteLoadingFallback } from "@/components/layout/RouteLoadingFallback";
import { useCatalogNavigation } from "@/features/catalog/hooks/useCatalogNavigation";
import { useCatalogPage } from "@/features/catalog/hooks/useCatalogPage";
import {
	CatalogPending,
	toCatalogFilters,
	validateCatalogSearch,
} from "@/features/catalog/route/catalog-route";
import { useLibraryPage } from "@/features/library/hooks/useLibraryPage";
import {
	type LibraryTab,
	libraryTabValues,
	libraryViewModeValues,
	type ViewMode,
} from "@/features/library/types/library.types";
import { parseEnumWithFallback } from "@/lib/search-params";
import type { ProfilePageTab } from "@/routes/profiles";

const DesktopHomeScreen = lazy(() =>
	import("@/features/home/components/DesktopHomeScreen").then((m) => ({
		default: m.DesktopHomeScreen,
	})),
);
const DesktopCatalogScreen = lazy(() =>
	import("@/features/catalog/components/DesktopCatalogScreen").then((m) => ({
		default: m.DesktopCatalogScreen,
	})),
);
const DesktopLibraryScreen = lazy(() =>
	import("@/features/library/components/DesktopLibraryScreen").then((m) => ({
		default: m.DesktopLibraryScreen,
	})),
);
const ProfileExperience = lazy(() =>
	import("@/features/profiles/components/profile-experience").then((m) => ({
		default: m.ProfileExperience,
	})),
);

export type KeepAliveKey = "/" | "/catalog" | "/library" | "/profiles";

const KEEP_ALIVE_KEYS: readonly KeepAliveKey[] = [
	"/",
	"/catalog",
	"/library",
	"/profiles",
];

// Keep at most 2 recently visited tabs mounted so hidden tabs don't hoard
// hundreds of MB of GPU textures / WebView2 commit across all 4 heavy views.
const MAX_KEEP_ALIVE_TABS = 2;

// content-visibility: hidden skips painting/hit-testing while letting Blink
// retain cached layout/style state (unlike display: none, which destroys the
// entire LayoutObject tree and causes an 80–100ms relayout stall on return).
const HIDDEN_TAB_STYLE: CSSProperties = {
	contentVisibility: "hidden",
	contain: "layout style paint",
	height: 0,
	minHeight: 0,
	overflow: "hidden",
	pointerEvents: "none",
	visibility: "hidden",
};

export function isKeepAliveRoute(pathname: string): pathname is KeepAliveKey {
	return (KEEP_ALIVE_KEYS as readonly string[]).includes(pathname);
}

type GlobalWithRouteActive = typeof globalThis & {
	__WALUNA_ROUTE_ACTIVE_CTX__?: React.Context<boolean>;
};

const globalRouteActiveStore = globalThis as GlobalWithRouteActive;

const RouteActiveContext =
	globalRouteActiveStore.__WALUNA_ROUTE_ACTIVE_CTX__ ??
	createContext<boolean>(true);

if (import.meta.env.DEV) {
	globalRouteActiveStore.__WALUNA_ROUTE_ACTIVE_CTX__ = RouteActiveContext;
}

export function useIsRouteActive(): boolean {
	return useContext(RouteActiveContext);
}

const VALID_PROFILE_TABS: readonly ProfilePageTab[] = [
	"overview",
	"badges",
	"compare",
];

function normalizeSearchRecord(raw: unknown): Record<string, unknown> {
	if (raw && typeof raw === "object") {
		return raw as Record<string, unknown>;
	}
	return {};
}

function shallowEqualRecord(
	a: Record<string, unknown>,
	b: Record<string, unknown>,
): boolean {
	if (a === b) return true;
	const keysA = Object.keys(a);
	const keysB = Object.keys(b);
	if (keysA.length !== keysB.length) return false;
	for (const k of keysA) {
		if (a[k] !== b[k]) return false;
	}
	return true;
}

const HomeTabPanel = memo(function HomeTabPanel() {
	return (
		<Suspense fallback={<RouteLoadingFallback />}>
			<DesktopHomeScreen />
		</Suspense>
	);
});

const CatalogTabPanel = memo(function CatalogTabPanel({
	rawSearch,
}: {
	rawSearch: Record<string, unknown>;
}) {
	const search = useMemo(() => validateCatalogSearch(rawSearch), [rawSearch]);
	const filters = useMemo(() => toCatalogFilters(search), [search]);
	const currentPage = search.page || 1;
	const catalog = useCatalogPage({ filters, currentPage });
	const { patchFilters, toggleGenre, toggleTag, clearAll, handlePageChange } =
		useCatalogNavigation({ from: "/catalog" });

	return (
		<Suspense fallback={<CatalogPending />}>
			<DesktopCatalogScreen
				filters={filters}
				currentPage={currentPage}
				catalog={catalog}
				onPatch={patchFilters}
				onToggleGenre={(genre) => toggleGenre(genre, filters.genres)}
				onToggleTag={(tag) => toggleTag(tag, filters.tags)}
				onClear={clearAll}
				onPageChange={handlePageChange}
			/>
		</Suspense>
	);
});

const LibraryTabPanel = memo(function LibraryTabPanel({
	rawSearch,
}: {
	rawSearch: Record<string, unknown>;
}) {
	const navigate = useNavigate({ from: "/library" });
	const activeTab: LibraryTab = parseEnumWithFallback(
		rawSearch.tab,
		libraryTabValues,
		"continue",
	);
	const viewMode: ViewMode = parseEnumWithFallback(
		rawSearch.view,
		libraryViewModeValues,
		"grid",
	);
	const transfer =
		rawSearch.transfer === true ||
		rawSearch.transfer === "1" ||
		rawSearch.transfer === 1;
	const library = useLibraryPage(activeTab);

	const handleTabChange = (tab: LibraryTab) => {
		void navigate({
			search: (prev) => ({ ...prev, tab }),
			replace: true,
		});
	};

	const handleViewModeChange = (view: ViewMode) => {
		void navigate({
			search: (prev) => ({ ...prev, view }),
			replace: true,
		});
	};

	const handleClearTransferParam = () => {
		if (!transfer) return;
		void navigate({
			search: (prev) => ({ tab: prev.tab, view: prev.view }),
			replace: true,
		});
	};

	return (
		<Suspense fallback={<div className="min-h-dvh bg-zinc-950" />}>
			<DesktopLibraryScreen
				activeTab={activeTab}
				viewMode={viewMode}
				library={library}
				initialTransferOpen={transfer}
				onTransferClose={handleClearTransferParam}
				onTabChange={handleTabChange}
				onViewModeChange={handleViewModeChange}
			/>
		</Suspense>
	);
});

const ProfilesTabPanel = memo(function ProfilesTabPanel({
	rawSearch,
}: {
	rawSearch: Record<string, unknown>;
}) {
	const tab =
		typeof rawSearch.tab === "string" &&
		(VALID_PROFILE_TABS as readonly string[]).includes(rawSearch.tab)
			? (rawSearch.tab as ProfilePageTab)
			: undefined;
	const view =
		rawSearch.view === "switch" || rawSearch.view === "profile"
			? rawSearch.view
			: "profile";

	return (
		<Suspense fallback={<div className="min-h-dvh bg-background" />}>
			<ProfileExperience mode="manage" initialTab={tab} initialView={view} />
		</Suspense>
	);
});

/**
 * Keeps the 4 primary desktop tabs mounted in memory after first visit so
 * switching between Home, Explorar, Biblioteca and Meu Perfil flips visibility
 * in ~1–3ms instead of tearing down and re-mounting hundreds of DOM nodes.
 */
export function KeepAliveTabs() {
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});
	const search = useRouterState({
		select: (state) => state.location.search,
	});

	const activeKey: KeepAliveKey | null = isKeepAliveRoute(pathname)
		? pathname
		: null;

	const [visited, setVisited] = useState<KeepAliveKey[]>(() =>
		activeKey ? [activeKey] : [],
	);
	const recentOrderRef = useRef<KeepAliveKey[]>(activeKey ? [activeKey] : []);

	// Freeze each tab's last-seen search object while it's hidden so inactive
	// memoized panels never re-render when navigating elsewhere.
	const [tabSearch, setTabSearch] = useState<
		Record<KeepAliveKey, Record<string, unknown>>
	>(() => ({
		"/": {},
		"/catalog": activeKey === "/catalog" ? normalizeSearchRecord(search) : {},
		"/library": activeKey === "/library" ? normalizeSearchRecord(search) : {},
		"/profiles": activeKey === "/profiles" ? normalizeSearchRecord(search) : {},
	}));

	const scrollMapRef = useRef<Partial<Record<KeepAliveKey, number>>>({});
	const prevPathRef = useRef<string>(pathname);

	const isWatchRoute = pathname.startsWith("/watch/");

	useEffect(() => {
		// During active video playback (/watch/*), release hidden keep-alive tabs
		// so WebView2 + libmpv don't compete for GPU memory / Windows commit.
		if (isWatchRoute) {
			recentOrderRef.current = [];
			setVisited((prev) => (prev.length === 0 ? prev : []));
			return;
		}
		if (!activeKey) return;
		recentOrderRef.current = [
			...recentOrderRef.current.filter((k) => k !== activeKey),
			activeKey,
		];
		setVisited((prev) => {
			// Preserve existing DOM order when the tab is already mounted so Blink
			// never relocates the subtree (which resets CSS animations & <video>).
			if (prev.includes(activeKey)) return prev;
			const next = [...prev, activeKey];
			if (next.length <= MAX_KEEP_ALIVE_TABS) return next;
			const keepSet = new Set(recentOrderRef.current.slice(-MAX_KEEP_ALIVE_TABS));
			return next.filter((k) => keepSet.has(k));
		});
		const normalized = normalizeSearchRecord(search);
		setTabSearch((prev) =>
			shallowEqualRecord(prev[activeKey], normalized)
				? prev
				: { ...prev, [activeKey]: normalized },
		);
	}, [activeKey, isWatchRoute, search]);

	// Track live scroll per active tab passively and restore on switch without
	// forcing a synchronous reflow inside useLayoutEffect.
	useEffect(() => {
		if (!activeKey || typeof window === "undefined") return;
		const onScroll = () => {
			scrollMapRef.current[activeKey] = window.scrollY;
		};
		window.addEventListener("scroll", onScroll, { passive: true });
		return () => window.removeEventListener("scroll", onScroll);
	}, [activeKey]);

	useEffect(() => {
		if (typeof window === "undefined") return;
		const prevPath = prevPathRef.current;
		if (prevPath === pathname) return;
		prevPathRef.current = pathname;
		if (activeKey) {
			const saved = scrollMapRef.current[activeKey] ?? 0;
			const raf = window.requestAnimationFrame(() => {
				window.scrollTo({ top: saved, left: 0, behavior: "instant" });
			});
			return () => window.cancelAnimationFrame(raf);
		}
	}, [pathname, activeKey]);

	if (visited.length === 0) return null;

	return (
		<>
			{visited.map((key) => {
				const isActive = activeKey === key;
				return (
					<RouteActiveContext.Provider key={key} value={isActive}>
						<div
							data-keep-alive-route={key}
							aria-hidden={!isActive}
							style={isActive ? undefined : HIDDEN_TAB_STYLE}
							className={
								isActive
									? "waluna-tab-reveal flex min-h-0 min-w-0 flex-1 flex-col"
									: undefined
							}
						>
							{key === "/" && <HomeTabPanel />}
							{key === "/catalog" && (
								<CatalogTabPanel rawSearch={tabSearch["/catalog"]} />
							)}
							{key === "/library" && (
								<LibraryTabPanel rawSearch={tabSearch["/library"]} />
							)}
							{key === "/profiles" && (
								<ProfilesTabPanel rawSearch={tabSearch["/profiles"]} />
							)}
						</div>
					</RouteActiveContext.Provider>
				);
			})}
		</>
	);
}

/**
 * Isolated animated host for non-keep-alive routes (/info/*, /settings,
 * /calendar, /torrents, /marketplace) so every page switch gets the same
 * clean GPU fade-slide without re-rendering RootComponent.
 */
export function AnimatedOutlet() {
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});
	if (isKeepAliveRoute(pathname)) {
		return <Outlet />;
	}
	return (
		<div
			key={pathname}
			className="waluna-tab-reveal flex min-h-0 min-w-0 flex-1 flex-col"
		>
			<Outlet />
		</div>
	);
}
