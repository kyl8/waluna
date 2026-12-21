import type { JsonValue } from "./json";
import type { PluginAllowConfig } from "./plugins";
import { rustFetch as fetch, getApiUrl } from "./utils";

export interface MarketplaceRepoRecord {
	id: string;
	name: string;
	url: string;
	enabled: boolean;
	autoUpdate?: boolean;
	lastFetchedAt?: number | null;
	lastError?: string | null;
	addedAt: number;
}

export type MarketplaceItemStatus =
	| "not_installed"
	| "installed"
	| "update_available"
	| "incompatible";

export interface CatalogItemView {
	id: string;
	kind: "source" | "plugin" | string;
	name: string;
	version: string;
	minWalunaVersion?: string | null;
	platforms: string[];
	media?: "sub" | "dub" | "both" | string | null;
	languages: string[];
	nsfw: boolean;
	description?: string | null;
	author?: string | null;
	iconUrl?: string | null;
	manifestUrl: string;
	payloadUrl: string;
	sha256?: string | null;
	permissions: string[];
	allow: PluginAllowConfig;
	unsafeFlags: string[];
	sourceType?: string | null;
	repoId: string;
	repoName: string;
	status: MarketplaceItemStatus;
	installedVersion?: string | null;
	updateVersion?: string | null;
	autoUpdate: boolean;
}

export interface UpdatePreviewResult {
	kind: string;
	id: string;
	currentVersion: string;
	nextVersion: string;
	permissionsChanged: boolean;
	allowChanged: boolean;
	unsafeFlagsChanged: boolean;
	oldPermissions: string[];
	newPermissions: string[];
	oldAllow: PluginAllowConfig;
	newAllow: PluginAllowConfig;
	oldUnsafeFlags: string[];
	newUnsafeFlags: string[];
	diff: string;
}

export interface PendingUpdateSummary {
	kind: string;
	id: string;
	currentVersion: string;
	nextVersion: string;
	securityChanged: boolean;
}

export interface MarketplaceSettings {
	autoUpdate: boolean;
}

export interface BackupRepoEntry {
	name: string;
	url: string;
	enabled: boolean;
}

export interface BackupInstalledEntry {
	kind: string;
	id: string;
	repoUrl?: string | null;
	version: string;
	manifestUrl?: string | null;
	payloadUrl?: string | null;
	sha256?: string | null;
	autoUpdate: boolean;
}

export interface BackupBundle {
	schemaVersion: number;
	exportedAt: string;
	walunaVersion: string;
	repos: BackupRepoEntry[];
	installed: BackupInstalledEntry[];
	sourceSettings: Record<string, Record<string, JsonValue>>;
}

export interface BackupRestoreResult {
	ok: boolean;
	error?: string;
	preview?: boolean;
	reposCount?: number;
	installedCount?: number;
	settingsSourcesCount?: number;
	addedRepos?: number;
	installed?: number | BackupInstalledEntry[];
	appliedSettingsSources?: number;
	failed?: string[];
	repos?: BackupRepoEntry[];
}

export interface ExtensionLogEntry {
	ts: string;
	level: string;
	message: string;
	stack?: string | null;
}

export interface SourceSettingOption {
	value: string;
	label: string;
}

export interface SourceSettingSchema {
	key: string;
	label: string;
	type: "text" | "password" | "boolean" | "select" | string;
	default?: JsonValue;
	options?: SourceSettingOption[];
	secret?: boolean;
	description?: string | null;
}

export interface SourceSettingValueEntry {
	value: JsonValue;
	hasValue: boolean;
	secret: boolean;
}

export interface SourceSettingsData {
	sourceId: string;
	schema: SourceSettingSchema[];
	values: Record<string, SourceSettingValueEntry>;
}

export interface SourceHealthcheckData {
	ok: boolean;
	sourceId: string;
	url?: string | null;
	status?: number | null;
	latencyMs: number;
	cloudflareDetected?: boolean;
	suggestion?: string | null;
	error?: string | null;
	cooldownUntilMs?: number | null;
}

export interface PlaygroundPresets {
	source: {
		id: string;
		manifest: JsonValue;
		code: string;
		method: string;
		args: JsonValue[];
	};
	plugin: {
		id: string;
		code: string;
		hook: string;
		payload: JsonValue;
	};
}

export interface PlaygroundRunResult {
	ok: boolean;
	output?: JsonValue;
	logs?: Array<JsonValue>;
	elapsedMs?: number;
	error?: string;
	code?: string;
}

async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
	const res = await fetch(`${getApiUrl()}${path}`, init);
	if (!res.ok && res.status !== 400) {
		res.body?.cancel();
		throw new Error(`HTTP ${res.status} on ${path}`);
	}
	return (await res.json()) as T;
}

function postJson<T>(path: string, body?: unknown): Promise<T> {
	return apiJson<T>(path, {
		method: "POST",
		headers:
			body === undefined ? undefined : { "Content-Type": "application/json" },
		body: body === undefined ? undefined : JSON.stringify(body),
	});
}

export function listMarketplaceRepos() {
	return apiJson<{
		ok: boolean;
		data?: MarketplaceRepoRecord[];
		error?: string;
	}>("/marketplace/repos");
}

export function addMarketplaceRepo(url: string, name?: string) {
	return postJson<{
		ok: boolean;
		data?: MarketplaceRepoRecord;
		error?: string;
	}>("/marketplace/repos", { url, name: name?.trim() || undefined });
}

export function removeMarketplaceRepo(id: string) {
	return apiJson<{ ok: boolean; deleted?: boolean; error?: string }>(
		`/marketplace/repos/${encodeURIComponent(id)}`,
		{ method: "DELETE" },
	);
}

export function setMarketplaceRepoAutoUpdate(id: string, autoUpdate: boolean) {
	return apiJson<{
		ok: boolean;
		updated?: boolean;
		autoUpdate?: boolean;
		error?: string;
	}>(`/marketplace/repos/${encodeURIComponent(id)}/auto-update`, {
		method: "PUT",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ autoUpdate }),
	});
}

export function fetchMarketplaceCatalog(params: {
	nsfw?: boolean;
	kind?: string;
	language?: string;
	media?: string;
}) {
	const query = new URLSearchParams();
	if (params.nsfw) query.set("nsfw", "true");
	if (params.kind && params.kind !== "all") query.set("kind", params.kind);
	if (params.language && params.language !== "all") {
		query.set("language", params.language);
	}
	if (params.media && params.media !== "all") query.set("media", params.media);
	const suffix = query.toString() ? `?${query.toString()}` : "";
	return apiJson<{
		ok: boolean;
		count?: number;
		data?: CatalogItemView[];
		error?: string;
	}>(`/marketplace/catalog${suffix}`);
}

export function installMarketplaceItem(input: {
	repoId: string;
	kind: string;
	id: string;
	autoUpdate: boolean;
	manifestUrl?: string;
	payloadUrl?: string;
	sha256?: string | null;
}) {
	return postJson<{
		ok: boolean;
		kind?: string;
		id?: string;
		version?: string;
		error?: string;
	}>("/marketplace/install", input);
}

export function previewMarketplaceUpdate(kind: string, id: string) {
	return postJson<{ ok: boolean; data?: UpdatePreviewResult; error?: string }>(
		"/marketplace/update/preview",
		{ kind, id },
	);
}

export function applyMarketplaceUpdate(
	kind: string,
	id: string,
	acceptPermissions: boolean,
) {
	return postJson<{ ok: boolean; error?: string }>("/marketplace/update", {
		kind,
		id,
		acceptPermissions,
	});
}

export function checkMarketplaceUpdates() {
	return postJson<{
		ok: boolean;
		updatesFound?: number;
		autoUpdated?: number;
		pending?: PendingUpdateSummary[];
		error?: string;
	}>("/marketplace/check-updates");
}

export function listMarketplaceUpdates() {
	return apiJson<{
		ok: boolean;
		data?: PendingUpdateSummary[];
		error?: string;
	}>("/marketplace/updates");
}

export function getMarketplaceSettings() {
	return apiJson<{
		ok: boolean;
		data?: MarketplaceSettings;
		error?: string;
	}>("/marketplace/settings");
}

export function saveMarketplaceSettings(autoUpdate: boolean) {
	return apiJson<{
		ok: boolean;
		data?: MarketplaceSettings;
		error?: string;
	}>("/marketplace/settings", {
		method: "PUT",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ autoUpdate }),
	});
}

export function uninstallMarketplaceItem(kind: string, id: string) {
	return apiJson<{ ok: boolean; removed?: boolean; error?: string }>(
		`/marketplace/installed/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`,
		{ method: "DELETE" },
	);
}

export function getExtensionLogs(kind: "source" | "plugin", id: string) {
	return apiJson<{
		ok: boolean;
		count?: number;
		data?: ExtensionLogEntry[];
		error?: string;
	}>(`/extensions/${encodeURIComponent(kind)}/${encodeURIComponent(id)}/logs`);
}

export function clearExtensionLogs(kind: "source" | "plugin", id: string) {
	return apiJson<{ ok: boolean; error?: string }>(
		`/extensions/${encodeURIComponent(kind)}/${encodeURIComponent(id)}/logs`,
		{ method: "DELETE" },
	);
}

export function exportExtensionsBackup() {
	return apiJson<{ ok: boolean; data?: BackupBundle; error?: string }>(
		"/extensions/backup/export",
	);
}

export function restoreExtensionsBackup(
	backup: BackupBundle,
	preview: boolean,
) {
	return postJson<BackupRestoreResult>("/extensions/backup/restore", {
		backup,
		preview,
	});
}

export function runSourceHealthcheck(sourceId: string) {
	return postJson<{
		ok: boolean;
		data?: SourceHealthcheckData;
		error?: string;
	}>(`/sources/${encodeURIComponent(sourceId)}/healthcheck`);
}

export function getSourceSettings(sourceId: string) {
	return apiJson<{ ok: boolean; data?: SourceSettingsData; error?: string }>(
		`/sources/${encodeURIComponent(sourceId)}/settings`,
	);
}

export function saveSourceSettings(
	sourceId: string,
	values: Record<string, JsonValue>,
) {
	return apiJson<{ ok: boolean; data?: SourceSettingsData; error?: string }>(
		`/sources/${encodeURIComponent(sourceId)}/settings`,
		{
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ values }),
		},
	);
}

export function fetchPlaygroundPresets() {
	return apiJson<{ ok: boolean; data?: PlaygroundPresets; error?: string }>(
		"/playground/presets",
	);
}

export function runPlaygroundSource(input: {
	sourceId?: string;
	code: string;
	method: string;
	args: JsonValue[];
}) {
	return postJson<PlaygroundRunResult>("/playground/source/run", input);
}

export function runPlaygroundPlugin(input: {
	pluginId?: string;
	code: string;
	hook: string;
	payload: JsonValue;
}) {
	return postJson<PlaygroundRunResult>("/playground/plugin/run", input);
}
