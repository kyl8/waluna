import { useRouterState } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { t } from "@/lib/i18n";
import { rustFetch as fetch, getApiUrl } from "@/server/utils";

const PAGE_IDLE_TIMEOUT_MS = 5 * 60 * 1000;
const ACTIVITY_THROTTLE_MS = 1000;

const ACTIVITY_EVENTS = [
	"pointerdown",
	"mousemove",
	"keydown",
	"wheel",
	"touchstart",
] as const;

interface PluginPageContext {
	route: string;
	search?: string;
	title: string;
	idle: boolean;
	watching: boolean;
	changedAt: number;
	idleSince?: number;
}

export function usePluginPageBridge(options: { enabled?: boolean } = {}) {
	const enabled = options.enabled ?? true;
	const location = useRouterState({ select: (state) => state.location });
	const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const latestPageRef = useRef<PluginPageContext | null>(null);
	const idleRef = useRef(false);
	const lastSentKeyRef = useRef("");
	const lastRouteRef = useRef("");
	const lastActivityAtRef = useRef(0);

	const page = useMemo(
		() => buildPageContext(location.pathname, location.searchStr || ""),
		[location.pathname, location.searchStr],
	);

	const sendPage = useCallback(
		(nextPage: PluginPageContext, routeChanged: boolean) => {
			const body: Record<string, unknown> = {
				type: "page:changed",
				page: nextPage,
			};

			if (!nextPage.watching) {
				body.playback = null;
				body.episode = null;
				body.stream = null;
				if (!nextPage.route.startsWith("/info/") || routeChanged) {
					body.anime = null;
				}
			} else if (routeChanged) {
				body.playback = null;
				body.anime = null;
				body.episode = null;
				body.stream = null;
			}

			fetch(`${getApiUrl()}/plugins/context/update`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(body),
				keepalive: true,
			})
				.then((response) => response.body?.cancel())
				.catch(() => {});
		},
		[],
	);

	const sendOnce = useCallback(
		(nextPage: PluginPageContext) => {
			const key = [
				nextPage.route,
				nextPage.search || "",
				nextPage.idle ? "idle" : "active",
			].join("|");
			if (lastSentKeyRef.current === key) return;
			const routeChanged = lastRouteRef.current !== nextPage.route;
			lastSentKeyRef.current = key;
			lastRouteRef.current = nextPage.route;
			sendPage(nextPage, routeChanged);
		},
		[sendPage],
	);

	const scheduleIdle = useCallback(() => {
		if (idleTimerRef.current) {
			clearTimeout(idleTimerRef.current);
			idleTimerRef.current = null;
		}
		if (!enabled || latestPageRef.current?.watching) return;

		idleTimerRef.current = setTimeout(() => {
			const current = latestPageRef.current;
			if (!current || current.watching || idleRef.current) return;
			const idlePage = {
				...current,
				title: "Ocioso",
				idle: true,
				changedAt: Date.now(),
				idleSince: Date.now(),
			};
			idleRef.current = true;
			latestPageRef.current = idlePage;
			sendOnce(idlePage);
		}, PAGE_IDLE_TIMEOUT_MS);
	}, [enabled, sendOnce]);

	useEffect(() => {
		if (!enabled) return;

		idleRef.current = false;
		latestPageRef.current = page;
		// Defer the background plugin/Discord-RPC page ping slightly so it never
		// competes with the route transition paint frame.
		const timer = window.setTimeout(() => {
			sendOnce(page);
		}, 120);
		scheduleIdle();

		return () => {
			window.clearTimeout(timer);
			if (idleTimerRef.current) {
				clearTimeout(idleTimerRef.current);
				idleTimerRef.current = null;
			}
		};
	}, [enabled, page, scheduleIdle, sendOnce]);

	useEffect(() => {
		if (!enabled) return;

		const markActive = () => {
			const now = Date.now();
			if (
				!idleRef.current &&
				now - lastActivityAtRef.current < ACTIVITY_THROTTLE_MS
			) {
				return;
			}
			lastActivityAtRef.current = now;

			if (idleRef.current) {
				const activePage = {
					...buildPageContext(location.pathname, location.searchStr || ""),
					changedAt: now,
				};
				idleRef.current = false;
				latestPageRef.current = activePage;
				sendOnce(activePage);
			}

			scheduleIdle();
		};

		for (const event of ACTIVITY_EVENTS) {
			window.addEventListener(event, markActive, { passive: true });
		}

		return () => {
			for (const event of ACTIVITY_EVENTS) {
				window.removeEventListener(event, markActive);
			}
		};
	}, [enabled, location.pathname, location.searchStr, scheduleIdle, sendOnce]);
}

function buildPageContext(pathname: string, search: string): PluginPageContext {
	const route = normalizeRoute(pathname);
	return {
		route,
		search: search || undefined,
		title: getPageTitle(route),
		idle: false,
		watching: route.startsWith("/watch/"),
		changedAt: Date.now(),
	};
}

function normalizeRoute(pathname: string) {
	if (!pathname || pathname === "/") return "/";
	return pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
}

function getPageTitle(route: string) {
	if (route === "/") return t("runtime.page.home");
	if (route === "/library") return t("runtime.page.library");
	if (route === "/calendar") return t("runtime.page.calendar");
	if (route === "/plugins") return t("runtime.page.plugins");
	if (route === "/catalog") return t("runtime.page.catalog");
	if (route === "/settings") return t("runtime.page.settings");
	if (route === "/sources") return t("runtime.page.sources");
	if (route === "/torrents") return t("runtime.page.torrents");
	if (route === "/profiles") return t("runtime.page.profiles");
	if (route.startsWith("/info/")) return t("runtime.page.info");
	if (route.startsWith("/watch/")) return t("runtime.page.watch");
	return t("runtime.page.default");
}
