import { useEffect, useSyncExternalStore } from "react";

interface AppPerformanceLifecycleSnapshot {
	visibility: DocumentVisibilityState;
	focused: boolean;
	fullscreen: boolean;
	desktopHidden: boolean;
	uiActive: boolean;
	visualActive: boolean;
}

const SERVER_SNAPSHOT: AppPerformanceLifecycleSnapshot = Object.freeze({
	visibility: "visible",
	focused: true,
	fullscreen: false,
	desktopHidden: false,
	uiActive: true,
	visualActive: true,
});

const listeners = new Set<() => void>();
let snapshot = SERVER_SNAPSHOT;
let started = false;
let stopListeners: (() => void) | null = null;

function readSnapshot(): AppPerformanceLifecycleSnapshot {
	if (typeof document === "undefined" || typeof window === "undefined") {
		return SERVER_SNAPSHOT;
	}

	const visibility = document.visibilityState;
	const desktopHidden =
		document.documentElement.dataset.walunaWindowHidden === "true";
	const focused = document.hasFocus();
	const fullscreen =
		document.fullscreenElement !== null ||
		document.documentElement.dataset.walunaNativeFullscreen === "true";
	const uiActive = visibility === "visible" && !desktopHidden;

	return {
		visibility,
		focused,
		fullscreen,
		desktopHidden,
		uiActive,
		visualActive: uiActive && focused,
	};
}

function snapshotsMatch(
	left: AppPerformanceLifecycleSnapshot,
	right: AppPerformanceLifecycleSnapshot,
) {
	return (
		left.visibility === right.visibility &&
		left.focused === right.focused &&
		left.fullscreen === right.fullscreen &&
		left.desktopHidden === right.desktopHidden &&
		left.uiActive === right.uiActive &&
		left.visualActive === right.visualActive
	);
}

function publishSnapshot() {
	const next = readSnapshot();
	const root = document.documentElement;
	root.dataset.walunaVisibility = next.visibility;
	root.dataset.walunaFocus = next.focused ? "on" : "off";
	root.dataset.walunaFullscreen = next.fullscreen ? "on" : "off";

	if (snapshotsMatch(snapshot, next)) return;
	snapshot = next;
	for (const listener of listeners) listener();
}

function startAppPerformanceLifecycle() {
	if (
		started ||
		typeof document === "undefined" ||
		typeof window === "undefined"
	) {
		return stopListeners ?? (() => undefined);
	}
	started = true;

	const onDesktopHidden = () => {
		document.documentElement.dataset.walunaWindowHidden = "true";
		publishSnapshot();
	};
	const onDesktopShown = () => {
		delete document.documentElement.dataset.walunaWindowHidden;
		publishSnapshot();
	};
	const update = () => publishSnapshot();
	const onFocus = () => {
		delete document.documentElement.dataset.walunaWindowHidden;
		publishSnapshot();
	};

	document.addEventListener("visibilitychange", update);
	document.addEventListener("fullscreenchange", update);
	window.addEventListener("waluna:fullscreen-change", update);
	window.addEventListener("focus", onFocus);
	window.addEventListener("blur", update);
	window.addEventListener("waluna:desktop-hidden", onDesktopHidden);
	window.addEventListener("waluna:desktop-shown", onDesktopShown);
	publishSnapshot();

	stopListeners = () => {
		document.removeEventListener("visibilitychange", update);
		document.removeEventListener("fullscreenchange", update);
		window.removeEventListener("waluna:fullscreen-change", update);
		window.removeEventListener("focus", onFocus);
		window.removeEventListener("blur", update);
		window.removeEventListener("waluna:desktop-hidden", onDesktopHidden);
		window.removeEventListener("waluna:desktop-shown", onDesktopShown);
		started = false;
		stopListeners = null;
	};
	return stopListeners;
}

export function stopAppPerformanceLifecycle() {
	stopListeners?.();
}

export function getAppPerformanceLifecycleSnapshot() {
	return snapshot;
}

export function subscribeAppPerformanceLifecycle(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

export function useAppPerformanceLifecycle() {
	useEffect(() => {
		startAppPerformanceLifecycle();
	}, []);
	return useSyncExternalStore(
		subscribeAppPerformanceLifecycle,
		getAppPerformanceLifecycleSnapshot,
		() => SERVER_SNAPSHOT,
	);
}

/**
 * Granular subscriptions so shell components like RootComponent only re-render
 * when visibility or fullscreen actually changes — never on Alt+Tab blur/focus.
 */
export function useAppUiActive(): boolean {
	useEffect(() => {
		startAppPerformanceLifecycle();
	}, []);
	return useSyncExternalStore(
		subscribeAppPerformanceLifecycle,
		() => snapshot.uiActive,
		() => SERVER_SNAPSHOT.uiActive,
	);
}

export function useAppFullscreen(): boolean {
	useEffect(() => {
		startAppPerformanceLifecycle();
	}, []);
	return useSyncExternalStore(
		subscribeAppPerformanceLifecycle,
		() => snapshot.fullscreen,
		() => SERVER_SNAPSHOT.fullscreen,
	);
}
