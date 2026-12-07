import { createServerFn } from "./client-fn";
import type { JsonObject, JsonValue } from "./json";
import { rustFetch as fetch, getApiUrl } from "./utils";

export type PluginRuntimeStatus =
	| "manifest_loaded"
	| "loaded"
	| "disabled"
	| "error";

export interface PluginInfo {
	id: string;
	name: string;
	version: string;
	description?: string | null;
	author?: string | null;
	enabled: boolean;
	runtimeStatus: PluginRuntimeStatus;
	lastError?: string | null;
	permissions: string[];
	hooks: string[];
	entry: string;
	pluginDir: string;
	entryPath: string;
	storagePath: string;
	logPath: string;
	schedules?: PluginScheduleStatus[];
}

export interface PluginScheduleStatus {
	id: string;
	hook: string;
	intervalSeconds: number;
	runOnRegister?: boolean;
	registeredAt: number;
	updatedAt: number;
	nextRunAt?: number | null;
	lastRunAt?: number | null;
	lastSuccessAt?: number | null;
	lastErrorAt?: number | null;
	lastError?: string | null;
	runCount: number;
	successCount: number;
	failureCount: number;
	running: boolean;
}

export interface PluginListResponse {
	ok: boolean;
	data: PluginInfo[];
}

export interface PluginGetResponse {
	ok: boolean;
	data: PluginInfo;
}

export interface PluginReloadResponse {
	ok: boolean;
	loaded: number;
	disabled: number;
	failed: number;
	errors: string[];
}

interface PluginLogEntry {
	ts?: string;
	level?: string;
	payload?: JsonValue;
	raw?: string;
}

export interface PluginLogsResponse {
	ok: boolean;
	pluginId: string;
	count: number;
	data: PluginLogEntry[];
}

interface PluginStorageEntry {
	key: string;
	value: JsonValue;
}

export interface PluginStorageResponse {
	ok: boolean;
	pluginId: string;
	count: number;
	data: PluginStorageEntry[];
}

export interface PluginTestHookResponse {
	ok: boolean;
	pluginId: string;
	hook: string;
	result?: JsonValue;
	error?: string;
}

export interface PluginRunScheduleResponse {
	ok: boolean;
	pluginId: string;
	scheduleId: string;
	result?: JsonValue;
	error?: string;
}

export interface PluginEventEntry {
	id: number;
	createdAt: number;
	type: string;
	pluginId: string;
	event?: string | null;
	payload: JsonValue;
}

export interface PluginCommandEntry {
	id: number;
	pluginId: string;
	command: string;
	payload: JsonValue;
}

interface PluginUiSlot {
	id: string;
	pluginId: string;
	kind: string;
	label: string;
	title?: string | null;
	icon?: string | null;
	route?: string | null;
	command?: string | null;
	event?: string | null;
	placement?: string | null;
	badge?: string | null;
	payload?: JsonValue;
}

export interface PluginUiSlotsResponse {
	ok: boolean;
	count: number;
	data: PluginUiSlot[];
}

async function jsonGet<T>(path: string): Promise<T> {
	const res = await fetch(`${getApiUrl()}${path}`);
	if (!res.ok) throw new Error(`HTTP ${res.status} on ${path}`);
	return (await res.json()) as T;
}

async function jsonPost<T>(path: string, body?: JsonValue): Promise<T> {
	const init: RequestInit = { method: "POST" };
	if (body !== undefined) {
		init.headers = { "Content-Type": "application/json" };
		init.body = JSON.stringify(body);
	}
	const res = await fetch(`${getApiUrl()}${path}`, init);
	if (!res.ok && res.status !== 400) {
		// 400 vira no body com ok=false; deixar handler decidir.
		throw new Error(`HTTP ${res.status} on ${path}`);
	}
	return (await res.json()) as T;
}

export const listPluginsFn = createServerFn({ method: "GET" }).handler(
	async (): Promise<PluginListResponse> => {
		try {
			return await jsonGet<PluginListResponse>("/plugins");
		} catch (err) {
			console.error("listPluginsFn error:", err);
			return { ok: false, data: [] };
		}
	},
);

export const reloadPluginsFn = createServerFn({ method: "POST" }).handler(
	async (): Promise<PluginReloadResponse> => {
		return jsonPost<PluginReloadResponse>("/plugins/reload");
	},
);

export const enablePluginFn = createServerFn({ method: "POST" })
	.inputValidator((id: string) => id)
	.handler(async ({ data: id }): Promise<PluginGetResponse> => {
		return jsonPost<PluginGetResponse>(
			`/plugins/${encodeURIComponent(id)}/enable`,
		);
	});

export const disablePluginFn = createServerFn({ method: "POST" })
	.inputValidator((id: string) => id)
	.handler(async ({ data: id }): Promise<PluginGetResponse> => {
		return jsonPost<PluginGetResponse>(
			`/plugins/${encodeURIComponent(id)}/disable`,
		);
	});

export const getPluginLogsFn = createServerFn({ method: "GET" })
	.inputValidator((params: { id: string; lines?: number }) => params)
	.handler(async ({ data }): Promise<PluginLogsResponse> => {
		const lines = data.lines ?? 200;
		return jsonGet<PluginLogsResponse>(
			`/plugins/${encodeURIComponent(data.id)}/logs?lines=${lines}`,
		);
	});

export const getPluginStorageFn = createServerFn({ method: "GET" })
	.inputValidator((id: string) => id)
	.handler(async ({ data: id }): Promise<PluginStorageResponse> => {
		return jsonGet<PluginStorageResponse>(
			`/plugins/${encodeURIComponent(id)}/storage`,
		);
	});

export interface TestHookInput {
	id: string;
	hook: string;
	ctx?: JsonObject;
	payload?: JsonObject;
}

export interface RunScheduleInput {
	id: string;
	scheduleId: string;
}

export const testPluginHookFn = createServerFn({ method: "POST" })
	.inputValidator((params: TestHookInput) => params)
	.handler(async ({ data }): Promise<PluginTestHookResponse> => {
		const body: JsonObject = { hook: data.hook };
		if (data.ctx) body.ctx = data.ctx;
		if (data.payload) body.payload = data.payload;
		return jsonPost<PluginTestHookResponse>(
			`/plugins/${encodeURIComponent(data.id)}/test-hook`,
			body,
		);
	});

export const runPluginScheduleFn = createServerFn({ method: "POST" })
	.inputValidator((params: RunScheduleInput) => params)
	.handler(async ({ data }): Promise<PluginRunScheduleResponse> => {
		return jsonPost<PluginRunScheduleResponse>(
			`/plugins/${encodeURIComponent(data.id)}/schedules/${encodeURIComponent(data.scheduleId)}/run`,
		);
	});

export const clearPluginLogsFn = createServerFn({ method: "POST" })
	.inputValidator((id: string) => id)
	.handler(async ({ data: id }): Promise<{ ok: boolean }> => {
		const res = await fetch(
			`${getApiUrl()}/plugins/${encodeURIComponent(id)}/logs`,
			{ method: "DELETE" },
		);
		if (!res.ok) {
			res.body?.cancel();
			throw new Error(`HTTP ${res.status} clearing logs`);
		}
		return (await res.json()) as { ok: boolean };
	});

export const deletePluginStorageFn = createServerFn({ method: "POST" })
	.inputValidator((params: { id: string; key?: string }) => params)
	.handler(async ({ data }): Promise<{ ok: boolean; removed?: number }> => {
		const base = `${getApiUrl()}/plugins/${encodeURIComponent(data.id)}/storage`;
		const url = data.key ? `${base}/${encodeURIComponent(data.key)}` : base;
		const res = await fetch(url, { method: "DELETE" });
		if (!res.ok) {
			res.body?.cancel();
			throw new Error(`HTTP ${res.status} deleting storage`);
		}
		return (await res.json()) as { ok: boolean; removed?: number };
	});

export async function fetchPluginUiSlots(
	signal?: AbortSignal,
): Promise<PluginUiSlotsResponse> {
	const res = await fetch(`${getApiUrl()}/plugins/ui`, { signal });
	if (!res.ok) {
		res.body?.cancel();
		throw new Error(`HTTP ${res.status} on /plugins/ui`);
	}
	return (await res.json()) as PluginUiSlotsResponse;
}
