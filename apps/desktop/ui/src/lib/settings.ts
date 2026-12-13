import { getWalunaSettingsFn, updateWalunaSettingsFn } from "@/server/settings";

const LEGACY_SETTINGS_STORAGE_KEY = "waluna-settings";
const LEGACY_THEME_STORAGE_KEY = "waluna-theme";
export const UI_PREFERENCES_STORAGE_KEY = "waluna-ui-preferences-v1";
const BACKDROP_EFFECTS_STORAGE_KEY = "waluna-backdrop-effects";

export type ThemePreference = "system" | "light" | "dark";
export type TopBarSlot = "left" | "center" | "right";
type PreferredAudio = "sub" | "dub" | "auto";

export interface TopBarPreferences {
	serverEnabled: boolean;
	serverPosition: TopBarSlot;
	serverIp: string | null;
	clockEnabled: boolean;
	clockPosition: TopBarSlot;
	showDate: boolean;
	showTime: boolean;
	metricsEnabled: boolean;
	metricsPosition: TopBarSlot;
	showRam: boolean;
	showCpu: boolean;
	showCpuGhz: boolean;
	showTemperature: boolean;
}

/** Pure presentation preferences. These intentionally stay in the WebView. */
export interface AppearancePreferences {
	theme: ThemePreference;
	animations: boolean;
	fontScale: number;
	showScrollbars: boolean;
	topBar: TopBarPreferences;
}

export type AppearancePreferencesPatch = Omit<
	Partial<AppearancePreferences>,
	"topBar"
> & {
	topBar?: Partial<TopBarPreferences>;
};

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
	},
};

const TOP_BAR_DEFAULTS: TopBarPreferences = {
	serverEnabled: true,
	serverPosition: "left",
	serverIp: null,
	clockEnabled: true,
	clockPosition: "center",
	showDate: true,
	showTime: true,
	metricsEnabled: true,
	metricsPosition: "right",
	showRam: true,
	showCpu: true,
	showCpuGhz: true,
	showTemperature: true,
};

const APPEARANCE_DEFAULTS: AppearancePreferences = {
	theme: "system",
	animations: true,
	fontScale: 1,
	showScrollbars: false,
	topBar: TOP_BAR_DEFAULTS,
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
	partial: AppearancePreferencesPatch,
): AppearancePreferences {
	const current = getAppearancePreferences();
	const next = normalizeAppearancePreferences({
		...current,
		...partial,
		topBar: {
			...current.topBar,
			...(partial.topBar ?? {}),
		},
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
		topBar: normalizeTopBarPreferences(source.topBar),
	};
}

function normalizeTopBarPreferences(input: unknown): TopBarPreferences {
	const source = objectRecord(input);
	return {
		serverEnabled: booleanValue(source.serverEnabled, TOP_BAR_DEFAULTS.serverEnabled),
		serverPosition: topBarSlotValue(source.serverPosition, TOP_BAR_DEFAULTS.serverPosition),
		serverIp: typeof source.serverIp === "string" && source.serverIp ? source.serverIp : null,
		clockEnabled: booleanValue(source.clockEnabled, TOP_BAR_DEFAULTS.clockEnabled),
		clockPosition: topBarSlotValue(
			source.clockPosition,
			TOP_BAR_DEFAULTS.clockPosition,
		),
		showDate: booleanValue(source.showDate, TOP_BAR_DEFAULTS.showDate),
		showTime: booleanValue(source.showTime, TOP_BAR_DEFAULTS.showTime),
		metricsEnabled: booleanValue(
			source.metricsEnabled,
			TOP_BAR_DEFAULTS.metricsEnabled,
		),
		metricsPosition: topBarSlotValue(
			source.metricsPosition,
			TOP_BAR_DEFAULTS.metricsPosition,
		),
		showRam: booleanValue(source.showRam, TOP_BAR_DEFAULTS.showRam),
		showCpu: booleanValue(source.showCpu, TOP_BAR_DEFAULTS.showCpu),
		showCpuGhz: booleanValue(source.showCpuGhz, TOP_BAR_DEFAULTS.showCpuGhz),
		showTemperature: booleanValue(
			source.showTemperature,
			TOP_BAR_DEFAULTS.showTemperature,
		),
	};
}

export function applyAppearancePreferencesToDocument(
	appearance: Pick<
		AppearancePreferences,
		"animations" | "fontScale" | "showScrollbars"
	>,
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

function topBarSlotValue(value: unknown, fallback: TopBarSlot): TopBarSlot {
	return value === "left" || value === "center" || value === "right"
		? value
		: fallback;
}

function preferredAudioValue(value: unknown): PreferredAudio {
	return value === "dub" || value === "auto" ? value : "sub";
}
