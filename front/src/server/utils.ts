import { recordNativeIpcExchange } from "@/lib/runtime-performance-counters";

const DEFAULT_API_PORT = "8080";
const DEFAULT_API_URL = `http://127.0.0.1:${DEFAULT_API_PORT}`;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);
// Candidate ports the backend may fall back to (mirrors network.rs 8080..=8090).
const DEV_CANDIDATE_PORTS = Array.from({ length: 11 }, (_, i) => 8080 + i);
const DEV_API_PORT_STORAGE_KEY = "waluna:dev-api-port";

interface WalunaBackendCandidate {
	host?: string;
	url?: string;
}

interface WalunaBackendInfo {
	apiUrl?: string;
	api_url?: string;
	portReport?: {
		candidates?: WalunaBackendCandidate[];
	};
}

interface NativeApiResponse {
	status: number;
	headers: Record<string, string>;
	body: string;
}

declare global {
	interface Window {
		__TAURI__?: unknown;
		__TAURI_INTERNALS__?: unknown;
		__WALUNA_DESKTOP?: boolean;
		__WALUNA_DESKTOP_API_URL__?: string;
		__WALUNA_BACKEND_INFO__?: WalunaBackendInfo;
	}
}

function isLoopbackHost(hostname: string): boolean {
	return LOOPBACK_HOSTS.has(hostname);
}

function isRemoteBrowserHost(): boolean {
	if (typeof window === "undefined" || isDesktopRuntime()) return false;
	const hostname = window.location.hostname || "";
	return Boolean(hostname) && !isLoopbackHost(hostname);
}

function getInjectedBackendInfo() {
	if (typeof window === "undefined") return undefined;
	return window.__WALUNA_BACKEND_INFO__;
}

function getSameOriginApiUrl(): string | null {
	if (typeof window === "undefined") return null;
	return `${window.location.origin}/api`;
}

export function isDesktopRuntime(): boolean {
	if (typeof window === "undefined") return false;
	return Boolean(
		window.__WALUNA_DESKTOP || window.__TAURI__ || window.__TAURI_INTERNALS__,
	);
}

function getDesktopApiUrl(): string {
	const desktopApiUrl =
		typeof window !== "undefined" ? window.__WALUNA_DESKTOP_API_URL__ : null;
	if (!desktopApiUrl) return DEFAULT_API_URL;

	// Aggressive override: if backend injected explicit api_url, prefer it
	// when it doesn't resolve to loopback. This fixes cases where backend
	// exposes LAN IP (192.168.x.x) but client still used 127.0.0.1.
	try {
		const info = getInjectedBackendInfo();
		if (info) {
			const injectedApi = info?.apiUrl || info?.api_url || null;
			if (injectedApi && typeof injectedApi === "string") {
				try {
					const parsed = new URL(injectedApi);
					if (!isLoopbackHost(parsed.hostname)) {
						return injectedApi.replace(/\/$/, "");
					}
				} catch {}
			}

			// Fallback: prefer first non-loopback candidate from portReport
			const candidates = info?.portReport?.candidates;
			if (Array.isArray(candidates)) {
				for (const c of candidates) {
					if (
						c &&
						typeof c.host === "string" &&
						!isLoopbackHost(c.host) &&
						c.url &&
						typeof c.url === "string"
					) {
						return c.url.replace(/\/$/, "");
					}
				}
			}
		}
	} catch {}

	// Last resort: use desktop-injected value even if loopback
	return desktopApiUrl.replace(/\/$/, "");
}

function getCachedDevApiPort(): string {
	if (typeof window === "undefined") return DEFAULT_API_PORT;
	try {
		const cached = window.localStorage.getItem(DEV_API_PORT_STORAGE_KEY);
		if (cached && /^\d+$/.test(cached)) return cached;
	} catch {
		// localStorage may be unavailable; fall back to default.
	}
	return DEFAULT_API_PORT;
}

function getBrowserApiUrl(): string | null {
	if (typeof window === "undefined") return null;
	if (isDesktopRuntime()) return getDesktopApiUrl();
	if (isRemoteBrowserHost()) return getSameOriginApiUrl();
	const protocol = window.location.protocol || "http:";
	if (protocol !== "http:" && protocol !== "https:") return DEFAULT_API_URL;
	const hostname = window.location.hostname || "127.0.0.1";
	return `${protocol}//${hostname}:${getCachedDevApiPort()}`;
}

/**
 * In browser dev mode the backend may have fallen back to a non-default port
 * (e.g. 8081) if 8080 was taken. The desktop build injects the real URL, but the
 * dev browser can't know it, so we probe the candidate ports for Waluna's
 * /health endpoint and cache the working port. Safe to call repeatedly; it's a
 * no-op on desktop or once a port is cached.
 */
export async function ensureDevApiPort(): Promise<void> {
	if (typeof window === "undefined" || isDesktopRuntime()) return;
	if (isRemoteBrowserHost()) return;

	const protocol = window.location.protocol === "https:" ? "https:" : "http:";
	const hostname = window.location.hostname || "127.0.0.1";

	// If the cached port still answers, keep it.
	const cached = getCachedDevApiPort();
	const orderedPorts = [
		Number(cached),
		...DEV_CANDIDATE_PORTS.filter((p) => p !== Number(cached)),
	];

	for (const port of orderedPorts) {
		try {
			const res = await fetch(`${protocol}//${hostname}:${port}/health`, {
				signal: AbortSignal.timeout(1500),
			});
			if (!res.ok) continue;
			const data = await res.json().catch(() => null);
			// Confirm it's actually Waluna, then trust the port it reports.
			if (
				data?.ok &&
				typeof data?.message === "string" &&
				data.message.includes("Waluna")
			) {
				const realPort = String(data?.server?.port ?? port);
				try {
					window.localStorage.setItem(DEV_API_PORT_STORAGE_KEY, realPort);
				} catch {
					// ignore storage failures
				}
				return;
			}
		} catch {
			// Port not responding / timed out; try the next candidate.
		}
	}
}

function normalizeBrowserClientApiUrl(raw: string | undefined): string | null {
	if (typeof window === "undefined") return raw || null;
	if (isDesktopRuntime()) return getDesktopApiUrl();
	if (isRemoteBrowserHost()) return getSameOriginApiUrl();

	const browserUrl = getBrowserApiUrl();
	if (!raw) return browserUrl;

	try {
		const parsed = new URL(raw);
		const browserHost = window.location.hostname || "127.0.0.1";
		const parsedIsLoopback = isLoopbackHost(parsed.hostname);
		const browserIsLoopback = isLoopbackHost(browserHost);

		if (parsedIsLoopback && browserIsLoopback) {
			// Keep API port, but always align hostname/protocol with the current page
			// so HLS/media requests are same-origin (localhost vs 127.0.0.1 mismatch).
			parsed.hostname = browserHost;
			parsed.protocol = window.location.protocol || parsed.protocol;
			if (!parsed.port) parsed.port = getCachedDevApiPort();
		}

		return parsed.toString().replace(/\/$/, "");
	} catch {
		return browserUrl;
	}
}

export const getApiUrl = () => {
	if (typeof window !== "undefined") {
		return (
			normalizeBrowserClientApiUrl(import.meta.env.VITE_API_URL) ||
			getDesktopApiUrl()
		);
	}
	return process.env.WALUNA_API_URL || DEFAULT_API_URL;
};
export const getClientApiUrl = () =>
	normalizeBrowserClientApiUrl(import.meta.env.VITE_API_URL) || getApiUrl();

/**
 * Uses Tauri IPC for JSON/control traffic in the desktop build. Binary media,
 * HLS segments, images and WebSocket traffic intentionally stay on the local
 * HTTP transport so large buffers never cross the JSON IPC boundary.
 */
export async function rustFetch(
	input: string | URL,
	init: RequestInit = {},
): Promise<Response> {
	const requestHeaders = new Headers(init.headers);
	if (!requestHeaders.has("x-waluna-operation-id")) {
		requestHeaders.set("x-waluna-operation-id", createOperationId());
	}
	const observedInit = { ...init, headers: requestHeaders };
	if (!isDesktopRuntime()) return fetch(input, observedInit);

	const raw = input instanceof URL ? input.toString() : input;
	const apiUrl = getApiUrl();
	let url: URL;
	let backend: URL;
	try {
		url = new URL(raw, apiUrl);
		backend = new URL(apiUrl);
	} catch {
		return fetch(input, observedInit);
	}

	const method = (init.method || "GET").toUpperCase();
	if (
		url.origin !== backend.origin ||
		!isNativeControlRequest(url.pathname, method) ||
		(observedInit.body != null && typeof observedInit.body !== "string")
	) {
		return fetch(input, observedInit);
	}

	if (observedInit.signal?.aborted) throw createAbortError();

	const headers = Object.fromEntries(requestHeaders.entries());
	const { invoke } = await import("@tauri-apps/api/core");
	const response = await invoke<NativeApiResponse>("waluna_native_api", {
		request: {
			method,
			path: `${url.pathname}${url.search}`,
			headers,
			body: typeof observedInit.body === "string" ? observedInit.body : null,
		},
	});
	recordNativeIpcExchange(
		typeof observedInit.body === "string" ? observedInit.body.length * 2 : 0,
		response.body.length * 2,
	);

	if (observedInit.signal?.aborted) throw createAbortError();
	return new Response(response.body, {
		status: response.status,
		headers: response.headers,
	});
}

function createOperationId() {
	if (
		typeof crypto !== "undefined" &&
		typeof crypto.randomUUID === "function"
	) {
		return crypto.randomUUID();
	}
	return `op_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function isNativeControlRequest(path: string, _method = "GET") {
	if (
		path === "/ws" ||
		path === "/stream" ||
		path.startsWith("/pair") ||
		path.startsWith("/images/") ||
		path.startsWith("/api/images/") ||
		path.includes("/stream/") ||
		path.includes("/proxy/") ||
		path.includes("/assets/") ||
		path.includes("/avatars/")
	) {
		return false;
	}

	if (path.startsWith("/cache/")) {
		return path === "/cache/clear" || path === "/cache/stats";
	}

	return [
		"/health",
		"/anime",
		"/torrent/",
		"/torrents",
		"/sources",
		"/profiles",
		"/library",
		"/plugins",
		"/app/",
		"/config",
		"/debug/",
		"/system/",
		"/desktop/",
		"/stats",
		"/dht/",
		"/rust_log",
		"/nyaa",
	].some((prefix) =>
		prefix.endsWith("/")
			? path.startsWith(prefix)
			: path === prefix || path.startsWith(`${prefix}/`),
	);
}

function createAbortError() {
	return new DOMException("The operation was aborted", "AbortError");
}

export function resolveClientApiUrl(pathOrUrl: string): string {
	if (!pathOrUrl) return pathOrUrl;

	const base = getClientApiUrl();

	try {
		const baseUrl = new URL(base);
		const parsed = new URL(pathOrUrl, baseUrl);

		// Desktop runtime: map loopback addresses to backend-injected host when
		// backend exposes a non-loopback candidate (e.g. LAN IP via proxy).
		if (
			typeof window !== "undefined" &&
			isDesktopRuntime() &&
			isLoopbackHost(parsed.hostname)
		) {
			try {
				const desktopApi = getDesktopApiUrl();
				const injected = desktopApi ? new URL(desktopApi) : null;
				// If injected API not loopback, rewrite parsed host/port/protocol.
				if (injected && !isLoopbackHost(injected.hostname)) {
					parsed.protocol = injected.protocol;
					parsed.hostname = injected.hostname;
					parsed.port = injected.port;
				} else if (getInjectedBackendInfo()) {
					const info = getInjectedBackendInfo();
					const candidates = info?.portReport?.candidates;
					if (Array.isArray(candidates)) {
						for (const c of candidates) {
							if (
								c &&
								typeof c.host === "string" &&
								!isLoopbackHost(c.host) &&
								c.url
							) {
								const cand = new URL(c.url);
								parsed.protocol = cand.protocol;
								parsed.hostname = cand.hostname;
								parsed.port = cand.port;
								break;
							}
						}
					}
				}
			} catch {}
		}

		if (
			typeof window !== "undefined" &&
			isRemoteBrowserHost() &&
			isWalunaBackendRoute(parsed.pathname)
		) {
			parsed.protocol = window.location.protocol;
			parsed.host = window.location.host;
			if (parsed.pathname !== "/api" && !parsed.pathname.startsWith("/api/")) {
				parsed.pathname = `/api${parsed.pathname.startsWith("/") ? parsed.pathname : `/${parsed.pathname}`}`;
			}
		}

		return parsed.toString();
	} catch {
		return pathOrUrl;
	}
}

function isWalunaBackendRoute(pathname: string) {
	const path = pathname.startsWith("/api/") ? pathname.slice(4) : pathname;
	return ["/stream", "/sources/", "/torrents/", "/cache/"].some(
		(prefix) => path === prefix.replace(/\/$/, "") || path.startsWith(prefix),
	);
}
