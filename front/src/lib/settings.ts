import { getWalunaSettingsFn, updateWalunaSettingsFn } from "@/server/settings";

const LEGACY_SETTINGS_STORAGE_KEY = "waluna-settings";
const LEGACY_THEME_STORAGE_KEY = "waluna-theme";
export const UI_PREFERENCES_STORAGE_KEY = "waluna-ui-preferences-v1";
const BACKDROP_EFFECTS_STORAGE_KEY = "waluna-backdrop-effects";

export type ThemePreference = "system" | "light" | "dark";
type PreferredAudio = "sub" | "dub" | "auto";

/** Pure presentation preferences. These intentionally stay in the WebView. */
export interface AppearancePreferences {
	theme: ThemePreference;
	animations: boolean;
	fontScale: number;
	showScrollbars: boolean;
}

/** Behaviour settings persisted by the Rust backend in SQLite. */
export interface WalunaSettings {
	content: {
		hideAdultContent: boolean;
		preferredAudio: PreferredAudio;
		enableStreaming: boolean;
	};
	playback: {
		autoplay: boolean;
		trailerPreviews: boolean;
		torrentDirectStream: boolean;
	};
}

export type WalunaSettingsPatch = DeepPartial<WalunaSettings>;

type DeepPartial<T> = {
	[K in keyof T]?: T[K] extends Record<string, unknown>
		? DeepPartial<T[K]>
		: T[K];
};

const SETTINGS_DEFAULTS: WalunaSettings = {
	content: {
		hideAdultContent: true,
		preferredAudio: "sub",
		enableStreaming: false,
	},
	playback: {
		autoplay: true,
		trailerPreviews: true,
		torrentDirectStream: false,
	},
};

const APPEARANCE_DEFAULTS: AppearancePreferences = {
	theme: "system",
	animations: true,
	fontScale: 1,
	showScrollbars: false,
};

let settingsSnapshot = structuredCloneSafe(SETTINGS_DEFAULTS);

function getDefaultSettings(): WalunaSettings {
	return structuredCloneSafe(SETTINGS_DEFAULTS);
}

function getDefaultAppearancePreferences(): AppearancePreferences {
	return structuredCloneSafe(APPEARANCE_DEFAULTS);
}

export function getSettings(): WalunaSettings {
	return structuredCloneSafe(settingsSnapshot);
}

export function getAppearancePreferences(): AppearancePreferences {
	if (typeof window === "undefined") return getDefaultAppearancePreferences();
	try {
		window.localStorage.removeItem(LEGACY_SETTINGS_STORAGE_KEY);
		const raw = window.localStorage.getItem(UI_PREFERENCES_STORAGE_KEY);
		const parsed = raw ? JSON.parse(raw) : {};
		const source = objectRecord(objectRecord(parsed).appearance ?? parsed);
		const legacyTheme = window.localStorage.getItem(LEGACY_THEME_STORAGE_KEY);
		const appearance = normalizeAppearancePreferences({
			...source,
			theme: source.theme ?? legacyTheme,
		});
		if (legacyTheme) {
			window.localStorage.removeItem(LEGACY_THEME_STORAGE_KEY);
			writeAppearancePreferences(appearance);
		}
		return appearance;
	} catch {
		return getDefaultAppearancePreferences();
	}
}

export function updateAppearancePreferences(
	partial: Partial<AppearancePreferences>,
): AppearancePreferences {
	const next = normalizeAppearancePreferences({
		...getAppearancePreferences(),
		...partial,
	});
	writeAppearancePreferences(next);
	applyAppearancePreferencesToDocument(next);
	window.dispatchEvent(
		new CustomEvent("waluna-appearance-changed", { detail: next }),
	);
	return next;
}

export function resetAppearancePreferences(): AppearancePreferences {
	return updateAppearancePreferences(getDefaultAppearancePreferences());
}

export async function loadSettings(): Promise<WalunaSettings> {
	if (typeof window === "undefined") return getDefaultSettings();
	const payload = await getWalunaSettingsFn();
	if (!payload?.ok || !payload.data) {
		throw new Error("O backend não retornou as configurações");
	}
	const settings = normalizeSettings(payload.data);
	setSettingsSnapshot(settings);
	return settings;
}

export async function updateSettings(
	partial: WalunaSettingsPatch,
): Promise<WalunaSettings> {
	if (typeof window === "undefined") return getDefaultSettings();
	const payload = await updateWalunaSettingsFn({
		data: partial as Partial<WalunaSettings>,
	});
	if (!payload?.ok || !payload.data) {
		throw new Error("O backend não confirmou a alteração");
	}
	const settings = normalizeSettings(payload.data);
	setSettingsSnapshot(settings);
	return settings;
}

/** Migrates older aliases while returning only settings with real consumers. */
export function normalizeSettings(input: unknown): WalunaSettings {
	const source = objectRecord(input);
	const content = objectRecord(source.content);
	const playback = objectRecord(source.playback);
	return {
		content: {
			hideAdultContent: booleanValue(
				content.hideAdultContent ?? source.hideNsfw,
				true,
			),
			preferredAudio: preferredAudioValue(
				content.preferredAudio ?? source.preferredAudio,
			),
			enableStreaming: booleanValue(
				content.enableStreaming ?? source.enableStreaming,
				false,
			),
		},
		playback: {
			autoplay: booleanValue(playback.autoplay ?? source.autoplay, true),
			trailerPreviews: booleanValue(playback.trailerPreviews, true),
			torrentDirectStream: booleanValue(
				playback.torrentDirectStream ?? source.enableDirectStream,
				false,
			),
		},
	};
}

function normalizeAppearancePreferences(input: unknown): AppearancePreferences {
	const source = objectRecord(input);
	return {
		theme: themeValue(source.theme),
		animations: booleanValue(source.animations, true),
		fontScale: clamp(numberValue(source.fontScale, 1), 0.95, 1.1),
		showScrollbars: booleanValue(source.showScrollbars, false),
	};
}

export function applyAppearancePreferencesToDocument(
	appearance: AppearancePreferences,
) {
	if (typeof document === "undefined") return;
	const root = document.documentElement;
	root.dataset.walunaAnimations = appearance.animations ? "on" : "off";
	root.dataset.walunaScrollbars = appearance.showScrollbars ? "on" : "off";
	// Backdrop sampling is opt-in. Keep the aesthetic mode available without
	// making it the default compositor path on every machine.
	root.dataset.walunaBackdrop =
		window.localStorage.getItem(BACKDROP_EFFECTS_STORAGE_KEY) === "on"
			? "on"
			: "off";
	root.style.setProperty("--waluna-font-scale", String(appearance.fontScale));
}

function setSettingsSnapshot(settings: WalunaSettings) {
	settingsSnapshot = normalizeSettings(settings);
	if (typeof window === "undefined") return;
	window.dispatchEvent(
		new CustomEvent("waluna-settings-changed", { detail: settingsSnapshot }),
	);
}

function writeAppearancePreferences(appearance: AppearancePreferences) {
	if (typeof window === "undefined") return;
	window.localStorage.setItem(
		UI_PREFERENCES_STORAGE_KEY,
		JSON.stringify({ appearance }),
	);
}

function objectRecord(value: unknown): Record<string, unknown> {
	return isPlainRecord(value) ? value : {};
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
	return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function structuredCloneSafe<T>(value: T): T {
	if (typeof structuredClone === "function") return structuredClone(value);
	return JSON.parse(JSON.stringify(value));
}

function booleanValue(value: unknown, fallback: boolean) {
	return typeof value === "boolean" ? value : fallback;
}

function numberValue(value: unknown, fallback: number) {
	const parsed = Number(value);
	return Number.isFinite(parsed) ? parsed : fallback;
}

function clamp(value: number, min: number, max: number) {
	return Math.min(max, Math.max(min, value));
}

function themeValue(value: unknown): ThemePreference {
	return value === "light" || value === "dark" ? value : "system";
}

function preferredAudioValue(value: unknown): PreferredAudio {
	return value === "dub" || value === "auto" ? value : "sub";
}
