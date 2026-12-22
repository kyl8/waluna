import type { WalunaSettings, WalunaSettingsPatch } from "@/lib/settings";
import { createServerFn } from "./client-fn";
import { rustFetch as fetch, getApiUrl } from "./utils";

export interface CacheInfo {
	baseDir: string;
	dataDir: string;
	totalSizeBytes: number;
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
