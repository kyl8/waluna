import type { DebugLogEntry } from "@/lib/debug-mode";
import { getApiUrl, rustFetch } from "@/server/utils";

export interface DebugProfilerEntry {
	timestamp: string;
	kind: "source" | "plugin" | string;
	extensionId: string;
	operation: string;
	durationMs: number;
	status: "ok" | "timeout" | "error" | string;
	error?: string | null;
}

export interface DebugMetrics {
	version: string;
	os: string;
	arch: string;
	uptimeSec: number;
	memoryBytes: number;
	cpuPercent: number;
	sqliteBytes: number;
	cacheBytes: number;
	cfClearanceDomains: number;
	browser: {
		enabled: boolean;
		available: boolean;
		backend: "none" | "cdp" | "flaresolverr" | string;
	};
	torrents: {
		active: number;
		peers: number;
		downloadBps: number;
		uploadBps: number;
	};
	dataDir: string;
	logDir: string;
}

interface DebugListResponse<T> {
	ok: boolean;
	count: number;
	data: T[];
}

export async function fetchDebugLogs(): Promise<DebugLogEntry[]> {
	const res = await rustFetch(`${getApiUrl()}/debug/logs`);
	if (!res.ok) throw new Error(`Falha ao ler logs (${res.status})`);
	const json = (await res.json()) as DebugListResponse<DebugLogEntry>;
	return Array.isArray(json.data) ? json.data : [];
}

export async function clearDebugLogs(): Promise<void> {
	const res = await rustFetch(`${getApiUrl()}/debug/logs`, {
		method: "DELETE",
	});
	if (!res.ok) throw new Error(`Falha ao limpar logs (${res.status})`);
}

export async function fetchDebugProfiler(): Promise<DebugProfilerEntry[]> {
	const res = await rustFetch(`${getApiUrl()}/debug/profiler`);
	if (!res.ok) throw new Error(`Falha ao ler profiler (${res.status})`);
	const json = (await res.json()) as DebugListResponse<DebugProfilerEntry>;
	return Array.isArray(json.data) ? json.data : [];
}

export async function fetchDebugMetrics(): Promise<DebugMetrics> {
	const res = await rustFetch(`${getApiUrl()}/debug/metrics`);
	if (!res.ok) throw new Error(`Falha ao ler métricas (${res.status})`);
	const json = (await res.json()) as { ok: boolean; data: DebugMetrics };
	return json.data;
}

export async function clearDebugCaches(): Promise<{
	ok: boolean;
	clearedEntries: number;
	freedBytes: number;
}> {
	const res = await rustFetch(`${getApiUrl()}/debug/cache/clear`, {
		method: "POST",
	});
	if (!res.ok) throw new Error(`Falha ao limpar cache (${res.status})`);
	return (await res.json()) as {
		ok: boolean;
		clearedEntries: number;
		freedBytes: number;
	};
}

export async function fetchDebugReport(): Promise<Record<string, unknown>> {
	const res = await rustFetch(`${getApiUrl()}/debug/report`);
	if (!res.ok) throw new Error(`Falha ao gerar diagnóstico (${res.status})`);
	return (await res.json()) as Record<string, unknown>;
}

export async function reloadSourcesDebug(): Promise<void> {
	const res = await rustFetch(`${getApiUrl()}/sources/reload`, {
		method: "POST",
	});
	if (!res.ok) throw new Error(`Falha ao recarregar sources (${res.status})`);
}

export async function reloadPluginsDebug(): Promise<void> {
	const res = await rustFetch(`${getApiUrl()}/plugins/reload`, {
		method: "POST",
	});
	if (!res.ok) throw new Error(`Falha ao recarregar plugins (${res.status})`);
}

export async function triggerAnilistSyncDebug(profileId: string): Promise<void> {
	const res = await rustFetch(
		`${getApiUrl()}/profiles/${encodeURIComponent(profileId)}/anilist-sync/run`,
		{ method: "POST" },
	);
	if (!res.ok) {
		const text = await res.text().catch(() => "");
		throw new Error(text || `Falha ao sincronizar AniList (${res.status})`);
	}
}
