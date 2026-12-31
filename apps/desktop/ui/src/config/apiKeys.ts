import { getClientApiUrl, rustFetch } from "@/server/utils";

export type ApiKeyName = "fanartTv" | "tmdb";
export type ApiKeys = Partial<Record<ApiKeyName, string>>;
export type ApiKeyStatus = Partial<Record<ApiKeyName, boolean>>;

export const API_KEY_DEFINITIONS: Array<{
	name: ApiKeyName;
	label: string;
	description: string;
}> = [
	{
		name: "fanartTv",
		label: "Fanart.tv",
		description: "Logos, artes limpas e fundos extras para capas e hero.",
	},
	{
		name: "tmdb",
		label: "TMDB",
		description:
			"Títulos e sinopses em PT-BR. Sem esta chave, o texto usa o fallback do AniList.",
	},
];

const LEGACY_STORAGE_KEY = "waluna_api_keys_v1";
const SETUP_COMPLETED_KEY = "waluna_setup_completed";

interface ApiKeyChange {
	name: ApiKeyName;
	value: string | null;
}

export async function setApiKeys(keys: ApiKeys): Promise<ApiKeyStatus> {
	const changes = Object.entries(normalizeApiKeys(keys)).map(
		([name, value]) => ({ name: name as ApiKeyName, value }),
	);
	return updateNativeApiKeys(changes);
}

export async function removeApiKey(name: ApiKeyName): Promise<ApiKeyStatus> {
	return updateNativeApiKeys([{ name, value: null }]);
}

export async function getPersistedApiKeyStatus(): Promise<ApiKeyStatus> {
	if (typeof window === "undefined") return {};
	if (isDesktopRuntime()) {
		const { invoke } = await import("@tauri-apps/api/core");
		return invoke<ApiKeyStatus>("waluna_api_keys_status");
	}

	const response = await rustFetch(
		`${getClientApiUrl().replace(/\/$/, "")}/config/api-keys/status`,
		{ cache: "no-store" },
	);
	if (!response.ok) {
		throw new Error(
			`Falha ao consultar API keys persistidas (HTTP ${response.status})`,
		);
	}
	const payload = (await response.json()) as {
		ok?: boolean;
		data?: ApiKeyStatus;
	};
	if (!payload.ok || !payload.data) {
		throw new Error("O backend não confirmou as API keys persistidas");
	}
	return payload.data;
}

/** Erases secrets left by older builds; native storage is the source of truth. */
export function deleteLegacyApiKeyStorage(): void {
	if (typeof window === "undefined") return;
	window.localStorage.removeItem(LEGACY_STORAGE_KEY);
}

export function hasCompletedApiSetup(): boolean {
	if (typeof window === "undefined") return true;
	// Browser mode (e.g. http://localhost:3000) shares the already-configured
	// Waluna Rust backend and cannot save native desktop API keys.
	if (!isDesktopRuntime()) return true;
	if (
		(window as Window & { __WALUNA_DESKTOP_SETUP_DONE__?: boolean })
			.__WALUNA_DESKTOP_SETUP_DONE__ === true
	) {
		return true;
	}
	return localStorage.getItem(SETUP_COMPLETED_KEY) === "true";
}

export function setApiSetupCompleted(value = true) {
	if (typeof window === "undefined") return;
	localStorage.setItem(SETUP_COMPLETED_KEY, value ? "true" : "false");
}

async function updateNativeApiKeys(
	changes: ApiKeyChange[],
): Promise<ApiKeyStatus> {
	if (changes.length === 0) return getPersistedApiKeyStatus();
	if (!isDesktopRuntime()) {
		throw new Error("API keys só podem ser alteradas pelo aplicativo desktop");
	}
	const { invoke } = await import("@tauri-apps/api/core");
	return invoke<ApiKeyStatus>("waluna_update_api_keys", { changes });
}

function normalizeApiKeys(input: unknown): ApiKeys {
	const source = isRecord(input) ? input : {};
	const next: ApiKeys = {};
	for (const definition of API_KEY_DEFINITIONS) {
		const value = source[definition.name];
		if (typeof value === "string" && value.trim()) {
			next[definition.name] = value.trim();
		}
	}
	return next;
}

function isDesktopRuntime() {
	if (typeof window === "undefined") return false;
	return Boolean(
		window.__WALUNA_DESKTOP || window.__TAURI__ || window.__TAURI_INTERNALS__,
	);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
