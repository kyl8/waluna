import { createServerFn } from "./client-fn";
import type { JsonObject, JsonValue } from "./json";
import { rustFetch as fetch, getApiUrl } from "./utils";

export type PluginRuntimeStatus =
	| "manifest_loaded"
	| "loaded"
	| "disabled"
	| "pending_approval"
	| "error";

export interface PluginAllowConfig {
	domains: string[];
	readPaths: string[];
	writePaths: string[];
}

export interface PluginInfo {
	id: string;
	name: string;
	version: string;
	description?: string | null;
	author?: string | null;
	enabled: boolean;
	runtimeStatus: PluginRuntimeStatus;
	lastError?: string | null;
	hasLogs?: boolean;
	permissions: string[];
	permissionsHash?: string;
	platforms?: string[];
	priority?: number;
	allow?: PluginAllowConfig;
	unsafeFlags?: string[];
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

export interface PluginUiSlot {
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
	shortcut?: string | null;
	tooltip?: string | null;
	loading?: boolean;
	disabled?: boolean;
	visible?: boolean;
	variant?: string | null;
	onRun?: string | null;
	payload?: JsonValue;
}

export interface PluginUiView {
	id: string;
	pluginId: string;
	title: string;
	entryUrl: string;
	placement?: string | null;
	width?: number | null;
	height?: number | null;
	payload?: JsonValue;
}

export interface PluginUiStyle {
	id: string;
	pluginId: string;
	css: string;
}

export interface PluginSettingsPreviewImage {
	src: string;
	label?: string | null;
	cursor?: string | null;
}

export interface PluginSettingsOptionPreview {
	images?: PluginSettingsPreviewImage[];
	badgeText?: string | null;
}

export interface PluginSettingsOption {
	value: string;
	label: string;
	description?: string | null;
	badge?: string | null;
	preview?: PluginSettingsOptionPreview | null;
}

export interface PluginSettingsField {
	id: string;
	type: string;
	label: string;
	description?: string | null;
	default?: JsonValue;
	layout?: string | null;
	options?: PluginSettingsOption[];
	placeholder?: string | null;
	min?: number | null;
	max?: number | null;
	step?: number | null;
}

export interface PluginSettingsSchema {
	pluginId: string;
	title: string;
	description?: string | null;
	livePreview?: boolean;
	fields: PluginSettingsField[];
}

export interface PluginSettingsResponse {
	ok: boolean;
	error?: string;
	pluginId?: string;
	schema?: PluginSettingsSchema | null;
	values?: Record<string, JsonValue>;
}

export interface PluginSaveSettingsResponse {
	ok: boolean;
	error?: string;
	values?: Record<string, JsonValue>;
}

export interface PluginUiSlotsResponse {
	ok: boolean;
	count: number;
	data: PluginUiSlot[];
	settings?: PluginSettingsSchema[];
	styles?: PluginUiStyle[];
	views?: PluginUiView[];
	state?: Record<string, Record<string, JsonValue>>;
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

export const approvePluginFn = createServerFn({ method: "POST" })
	.inputValidator((id: string) => id)
	.handler(async ({ data: id }): Promise<PluginGetResponse> => {
		return jsonPost<PluginGetResponse>(
			`/plugins/${encodeURIComponent(id)}/approve`,
		);
	});

export interface TriggerPluginInput {
	id: string;
	hook?: string;
	event?: string;
	payload?: JsonValue;
	anime?: JsonValue;
	episode?: JsonValue;
}

export interface TriggerPluginResponse {
	ok: boolean;
	pluginId: string;
	hook: string;
	result?: JsonValue;
	error?: string;
}

export const triggerPluginFn = createServerFn({ method: "POST" })
	.inputValidator((params: TriggerPluginInput) => params)
	.handler(async ({ data }): Promise<TriggerPluginResponse> => {
		const body: JsonObject = {};
		if (data.hook) body.hook = data.hook;
		if (data.event) body.event = data.event;
		if (data.payload !== undefined) body.payload = data.payload;
		if (data.anime !== undefined) body.anime = data.anime;
		if (data.episode !== undefined) body.episode = data.episode;
		return jsonPost<TriggerPluginResponse>(
			`/plugins/${encodeURIComponent(data.id)}/trigger`,
			body,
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

export const getPluginSettingsFn = createServerFn({ method: "GET" })
	.inputValidator((id: string) => id)
	.handler(async ({ data: id }): Promise<PluginSettingsResponse> => {
		return jsonGet<PluginSettingsResponse>(
			`/plugins/${encodeURIComponent(id)}/settings`,
		);
	});

export const savePluginSettingsFn = createServerFn({ method: "POST" })
	.inputValidator(
		(params: { id: string; values: Record<string, JsonValue> }) => params,
	)
	.handler(async ({ data }): Promise<PluginSaveSettingsResponse> => {
		const res = await fetch(
			`${getApiUrl()}/plugins/${encodeURIComponent(data.id)}/settings`,
			{
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ values: data.values }),
			},
		);
		if (!res.ok && res.status !== 400) {
			res.body?.cancel();
			throw new Error(`HTTP ${res.status} saving plugin settings`);
		}
		return (await res.json()) as PluginSaveSettingsResponse;
	});

export interface ExtensionFileEntry {
	path: string;
	size: number;
	hasDraft: boolean;
	isEntry: boolean;
}

export interface PluginCodeResponse {
	ok: boolean;
	error?: string;
	pluginId: string;
	pluginName: string;
	version: string;
	entry: string;
	file: string;
	draftFileName: string;
	installedCode: string;
	draftCode?: string | null;
	hasDraft: boolean;
	hooks: string[];
	files: ExtensionFileEntry[];
}

export interface PluginDraftSaveResponse {
	ok: boolean;
	error?: string;
	pluginId?: string;
	file?: string;
	draftFileName?: string;
}

export interface PluginCodeApplyResponse {
	ok: boolean;
	error?: string;
	pluginId?: string;
	file?: string;
	reloaded?: boolean;
	plugin?: PluginInfo | null;
	reloadErrors?: string[];
}

export const getPluginCodeFn = createServerFn({ method: "GET" })
	.inputValidator((params: string | { id: string; file?: string }) => params)
	.handler(async ({ data }): Promise<PluginCodeResponse> => {
		const id = typeof data === "string" ? data : data.id;
		const file = typeof data === "string" ? undefined : data.file;
		const query = file ? `?file=${encodeURIComponent(file)}` : "";
		return jsonGet<PluginCodeResponse>(
			`/plugins/${encodeURIComponent(id)}/code${query}`,
		);
	});

export const savePluginCodeDraftFn = createServerFn({ method: "POST" })
	.inputValidator(
		(params: { id: string; code: string; file?: string }) => params,
	)
	.handler(async ({ data }): Promise<PluginDraftSaveResponse> => {
		const res = await fetch(
			`${getApiUrl()}/plugins/${encodeURIComponent(data.id)}/code/draft`,
			{
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					code: data.code,
					...(data.file ? { file: data.file } : {}),
				}),
			},
		);
		if (!res.ok && res.status !== 400) {
			res.body?.cancel();
			throw new Error(`HTTP ${res.status} saving plugin draft`);
		}
		return (await res.json()) as PluginDraftSaveResponse;
	});

export const discardPluginCodeDraftFn = createServerFn({ method: "POST" })
	.inputValidator((params: string | { id: string; file?: string }) => params)
	.handler(async ({ data }): Promise<{ ok: boolean; removed?: boolean }> => {
		const id = typeof data === "string" ? data : data.id;
		const file = typeof data === "string" ? undefined : data.file;
		const query = file ? `?file=${encodeURIComponent(file)}` : "";
		const res = await fetch(
			`${getApiUrl()}/plugins/${encodeURIComponent(id)}/code/draft${query}`,
			{ method: "DELETE" },
		);
		if (!res.ok) {
			res.body?.cancel();
			throw new Error(`HTTP ${res.status} discarding plugin draft`);
		}
		return (await res.json()) as { ok: boolean; removed?: boolean };
	});

export const applyPluginCodeFn = createServerFn({ method: "POST" })
	.inputValidator(
		(params: { id: string; code: string; file?: string; confirm: boolean }) =>
			params,
	)
	.handler(async ({ data }): Promise<PluginCodeApplyResponse> => {
		return jsonPost<PluginCodeApplyResponse>(
			`/plugins/${encodeURIComponent(data.id)}/code/apply`,
			{
				code: data.code,
				confirm: data.confirm,
				...(data.file ? { file: data.file } : {}),
			},
		);
	});
