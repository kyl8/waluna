import { useSyncExternalStore } from "react";

export type DebugLogLevel = "error" | "warn" | "info" | "debug";

export interface DebugLogEntry {
	timestamp: string;
	level: DebugLogLevel | string;
	target: string;
	module: string;
	message: string;
}

export interface DebugModeState {
	enabled: boolean;
	showHud: boolean;
	drawerOpen: boolean;
	frontendLogs: DebugLogEntry[];
}

const STORAGE_KEY = "waluna:debug-mode";
const MAX_FRONTEND_LOGS = 100;

const IS_DEV = Boolean(import.meta.env.DEV);

function readPersisted(): { enabled: boolean; showHud: boolean } {
	if (!IS_DEV || typeof window === "undefined") {
		return { enabled: false, showHud: false };
	}
	try {
		const raw = window.localStorage.getItem(STORAGE_KEY);
		if (!raw) return { enabled: false, showHud: true };
		const parsed = JSON.parse(raw) as { enabled?: unknown; showHud?: unknown };
		return {
			enabled: parsed.enabled === true,
			showHud: parsed.showHud !== false,
		};
	} catch {
		return { enabled: false, showHud: true };
	}
}

function writePersisted(enabled: boolean, showHud: boolean) {
	if (!IS_DEV || typeof window === "undefined") return;
	try {
		window.localStorage.setItem(
			STORAGE_KEY,
			JSON.stringify({ enabled, showHud }),
		);
	} catch {
		// ignore storage errors
	}
}

let state: DebugModeState = {
	...readPersisted(),
	drawerOpen: false,
	frontendLogs: [],
};

const listeners = new Set<() => void>();
let errorHooksInstalled = false;

function emit() {
	for (const listener of listeners) listener();
}

function pushFrontendLog(entry: DebugLogEntry) {
	if (!IS_DEV) return;
	const next = [...state.frontendLogs, entry];
	if (next.length > MAX_FRONTEND_LOGS) {
		next.splice(0, next.length - MAX_FRONTEND_LOGS);
	}
	state = { ...state, frontendLogs: next };
	emit();
}

export function installFrontendErrorCapture() {
	if (!IS_DEV || typeof window === "undefined" || errorHooksInstalled) return;
	errorHooksInstalled = true;

	window.addEventListener("error", (event) => {
		const location = event.filename
			? `${event.filename.split("/").pop() ?? event.filename}:${event.lineno}:${event.colno}`
			: "window.error";
		pushFrontendLog({
			timestamp: new Date().toISOString(),
			level: "error",
			target: location,
			module: "frontend",
			message: event.message || "Unhandled runtime error",
		});
	});

	window.addEventListener("unhandledrejection", (event) => {
		const reason =
			event.reason instanceof Error
				? event.reason.message
				: String(event.reason ?? "Unhandled promise rejection");
		pushFrontendLog({
			timestamp: new Date().toISOString(),
			level: "error",
			target: "unhandledrejection",
			module: "frontend",
			message: reason,
		});
	});
}

export function setDebugModeEnabled(enabled: boolean) {
	if (!IS_DEV) return;
	const nextEnabled = Boolean(enabled);
	writePersisted(nextEnabled, state.showHud);
	state = {
		...state,
		enabled: nextEnabled,
		drawerOpen: nextEnabled ? state.drawerOpen : false,
	};
	emit();
}

export function toggleDebugMode(): boolean {
	if (!IS_DEV) return false;
	const next = !state.enabled;
	setDebugModeEnabled(next);
	return next;
}

export function setDebugHudVisible(showHud: boolean) {
	if (!IS_DEV) return;
	writePersisted(state.enabled, showHud);
	state = { ...state, showHud };
	emit();
}

export function setDebugDrawerOpen(drawerOpen: boolean) {
	if (!IS_DEV || !state.enabled) return;
	state = { ...state, drawerOpen };
	emit();
}

export function toggleDebugDrawer() {
	if (!IS_DEV || !state.enabled) return;
	state = { ...state, drawerOpen: !state.drawerOpen };
	emit();
}

export function clearFrontendDebugLogs() {
	if (!IS_DEV) return;
	state = { ...state, frontendLogs: [] };
	emit();
}

export function getDebugModeState(): DebugModeState {
	return state;
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

export function useDebugModeState(): DebugModeState {
	return useSyncExternalStore(subscribe, getDebugModeState, getDebugModeState);
}
