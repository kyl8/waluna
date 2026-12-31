import type {
	AppearancePreferences,
	WalunaSettings,
	WalunaSettingsPatch,
} from "@/lib/settings";
import { createServerFn } from "./client-fn";
import { rustFetch as fetch, getApiUrl } from "./utils";

export interface ProviderCircuitSnapshot {
	provider: string;
	state: "ok" | "degraded" | "open";
	retryInSec: number;
	consecutiveFailures: number;
	totalFailures: number;
	totalSuccesses: number;
	lastError: string | null;
}

export interface CacheBucketInfo {
	metadataCount: number;
	metadataBytes: number;
	imageCount: number;
	imageBytes: number;
	otherBytes?: number;
	totalBytes: number;
}

export interface CacheWarmupStatus {
	running: boolean;
	pausedByCircuitBreaker: boolean;
	total: number;
	completed: number;
	failed: number;
	currentTitle: string | null;
	lastFinishedAt: number | null;
}

export interface CacheInfo {
	baseDir: string;
	dataDir: string;
	totalSizeBytes: number;
	maxImageCacheMb?: number;
	pinned?: CacheBucketInfo;
	temporary?: CacheBucketInfo;
	providers?: Record<string, ProviderCircuitSnapshot>;
	warmup?: CacheWarmupStatus;
}

export const getWalunaSettingsFn = createServerFn({ method: "GET" }).handler(
	async (): Promise<{ ok: boolean; data: WalunaSettings }> => {
		const res = await fetch(`${getApiUrl()}/app/settings`);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		return await res.json();
	},
);

export const updateWalunaSettingsFn = createServerFn({ method: "POST" })
	.inputValidator((settings: WalunaSettingsPatch) => settings)
	.handler(async ({ data }): Promise<{ ok: boolean; data: WalunaSettings }> => {
		const res = await fetch(`${getApiUrl()}/app/settings`, {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ settings: data }),
		});
		const payload = await res.json();
		if (!res.ok || payload?.ok === false) {
			throw new Error(payload?.error || `HTTP ${res.status}`);
		}
		return payload;
	});

export const getAppearancePreferencesFn = createServerFn({
	method: "GET",
}).handler(
	async (): Promise<{ ok: boolean; data: AppearancePreferences | null }> => {
		const res = await fetch(`${getApiUrl()}/app/settings/appearance`);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		return await res.json();
	},
);

export const saveAppearancePreferencesFn = createServerFn({ method: "POST" })
	.inputValidator((appearance: AppearancePreferences) => appearance)
	.handler(
		async ({
			data,
		}): Promise<{ ok: boolean; data: AppearancePreferences }> => {
			const res = await fetch(`${getApiUrl()}/app/settings/appearance`, {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ appearance: data }),
			});
			const payload = await res.json();
			if (!res.ok || payload?.ok === false) {
				throw new Error(payload?.error || `HTTP ${res.status}`);
			}
			return payload;
		},
	);

export const resetWalunaSettingsFn = createServerFn({ method: "POST" }).handler(
	async (): Promise<{ ok: boolean; data: WalunaSettings }> => {
		const res = await fetch(`${getApiUrl()}/app/settings/reset`, {
			method: "POST",
		});
		const payload = await res.json();
		if (!res.ok || payload?.ok === false) {
			throw new Error(payload?.error || `HTTP ${res.status}`);
		}
		return payload;
	},
);

export const getCacheInfoFn = createServerFn({ method: "GET" }).handler(
	async (): Promise<{ ok: boolean; data: CacheInfo }> => {
		const res = await fetch(`${getApiUrl()}/app/cache/info`);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		return await res.json();
	},
);

export const clearCacheFn = createServerFn({ method: "POST" }).handler(
	async () => {
		const res = await fetch(`${getApiUrl()}/app/cache/clear`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ kind: "temporary" }),
		});
		const payload = await res.json();
		if (!res.ok || payload?.ok === false) {
			throw new Error(payload?.error || `HTTP ${res.status}`);
		}
		return payload;
	},
);

export const warmLibraryCacheFn = createServerFn({ method: "POST" }).handler(
	async (): Promise<{ ok: boolean; data: CacheWarmupStatus }> => {
		const res = await fetch(`${getApiUrl()}/app/cache/warm`, {
			method: "POST",
		});
		const payload = await res.json();
		if (!res.ok || payload?.ok === false) {
			throw new Error(payload?.error || `HTTP ${res.status}`);
		}
		return payload;
	},
);

export const openStoragePathFn = createServerFn({ method: "POST" })
	.inputValidator((params: { kind: "cache" | "data" | "logs" }) => params)
	.handler(async ({ data }) => {
		const res = await fetch(`${getApiUrl()}/app/storage/open`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(data),
		});
		const payload = await res.json();
		if (!res.ok || payload?.ok === false) {
			throw new Error(payload?.error || `HTTP ${res.status}`);
		}
		return payload;
	});

export const clearLocalDataFn = createServerFn({ method: "POST" })
	.inputValidator(
		(params: { kind: "history" | "favorites" | "library" }) => params,
	)
	.handler(async ({ data }) => {
		const res = await fetch(`${getApiUrl()}/app/maintenance/local-data`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(data),
		});
		const payload = await res.json();
		if (!res.ok || payload?.ok === false) {
			throw new Error(payload?.error || `HTTP ${res.status}`);
		}
		return payload;
	});
