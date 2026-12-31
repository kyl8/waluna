import {
	applyLocaleToDocument,
	DEFAULT_UI_LOCALE,
	normalizeUiLocale,
} from "@/lib/i18n";
import {
	DEFAULT_UI_FONT_ID,
	hydrateCustomFonts,
	isCustomUiFontId,
	normalizeUiFontId,
	resolveUiFontStack,
} from "@/lib/ui-fonts";
import {
	getAppearancePreferencesFn,
	getWalunaSettingsFn,
	saveAppearancePreferencesFn,
	updateWalunaSettingsFn,
} from "@/server/settings";

const LEGACY_SETTINGS_STORAGE_KEY = "waluna-settings";
const LEGACY_THEME_STORAGE_KEY = "waluna-theme";
export const UI_PREFERENCES_STORAGE_KEY = "waluna-ui-preferences-v1";
const BACKDROP_EFFECTS_STORAGE_KEY = "waluna-backdrop-effects";

export type ThemePreference = "system" | "light" | "dark";
export type OstPlayerStyle = "thin" | "compact" | "card" | "bar";
export type TopBarSlot = "left" | "center" | "right";
export const TOP_BAR_METRIC_ITEM_IDS = [
	"ram",
	"cpu",
	"cpuGhz",
	"temperature",
] as const;
export type TopBarMetricItemId = (typeof TOP_BAR_METRIC_ITEM_IDS)[number];
export type TopBarItemId =
	| "server"
	| "clock"
	| "notifications"
	| "watchTogether"
	| TopBarMetricItemId;
type PreferredAudio = "sub" | "dub" | "auto";

export function isTopBarMetricItemId(
	id: TopBarItemId,
): id is TopBarMetricItemId {
	return (TOP_BAR_METRIC_ITEM_IDS as readonly TopBarItemId[]).includes(id);
}

export const DEFAULT_TOP_BAR_ORDER: TopBarItemId[] = [
	"server",
	"clock",
	"notifications",
	"watchTogether",
	...TOP_BAR_METRIC_ITEM_IDS,
];

export interface TopBarPreferences {
	serverEnabled: boolean;
	serverPosition: TopBarSlot;
	serverIp: string | null;
	clockEnabled: boolean;
	clockPosition: TopBarSlot;
	showDate: boolean;
	showTime: boolean;
	notificationsEnabled: boolean;
	notificationsPosition: TopBarSlot;
	watchTogetherEnabled: boolean;
	watchTogetherPosition: TopBarSlot;
	metricsEnabled: boolean;
	metricsPosition: TopBarSlot;
	showRam: boolean;
	showCpu: boolean;
	showCpuGhz: boolean;
	showTemperature: boolean;
	itemOrder: TopBarItemId[];
	/**
	 * Free horizontal placement per item: normalized center (0..1) across the
	 * usable top-bar width. Missing items stay anchored to their slot.
	 */
	itemPositions: Partial<Record<TopBarItemId, number>>;
}

/** Pure presentation preferences. These intentionally stay in the WebView. */
export interface AppearancePreferences {
	theme: ThemePreference;
	language: string;
	animations: boolean;
	profileCustomizations: boolean;
	fontFamily: string;
	fontScale: number;
	showScrollbars: boolean;
	ostPlayerStyle: OstPlayerStyle;
	topBar: TopBarPreferences;
}

export type AppearancePreferencesPatch = Omit<
	Partial<AppearancePreferences>,
	"topBar"
> & {
	topBar?: Partial<TopBarPreferences>;
};

export type WindowBlurAction = "none" | "pause" | "pip";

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
		exponentialVolume: boolean;
		autoplayNext: boolean;
		autoplayCountdownSec: number;
		skipFillers: boolean;
		onWindowBlurAction: WindowBlurAction;
		autoResumeOnFocus: boolean;
		miniplayerEnabled: boolean;
		backToMiniplayer: boolean;
		quickSkip85sEnabled: boolean;
		wheelVolumeEnabled: boolean;
		doubleClickFullscreenEnabled: boolean;
		rememberTrackLanguages: boolean;
		preferredAudioLang: string;
		preferredSubtitleLang: string;
		subtitleDelayEnabled: boolean;
		screenShareMode: boolean;
	};
	cosmetics: {
		enableProfileCosmetics: boolean;
		animateCosmeticsOnHoverOnly: boolean;
	};
	ost: {
		enableOstPlayer: boolean;
		ostCacheMaxMb: number;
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
		exponentialVolume: false,
		autoplayNext: true,
		autoplayCountdownSec: 5,
		skipFillers: false,
		onWindowBlurAction: "pip",
		autoResumeOnFocus: false,
		miniplayerEnabled: true,
		backToMiniplayer: true,
		quickSkip85sEnabled: true,
		wheelVolumeEnabled: true,
		doubleClickFullscreenEnabled: true,
		rememberTrackLanguages: true,
		preferredAudioLang: "",
		preferredSubtitleLang: "",
		subtitleDelayEnabled: true,
		screenShareMode: false,
	},
	cosmetics: {
		enableProfileCosmetics: true,
		animateCosmeticsOnHoverOnly: false,
	},
	ost: {
		enableOstPlayer: true,
		ostCacheMaxMb: 500,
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
	notificationsEnabled: true,
	notificationsPosition: "right",
	watchTogetherEnabled: true,
	watchTogetherPosition: "right",
	metricsEnabled: true,
	metricsPosition: "right",
	showRam: true,
	showCpu: true,
	showCpuGhz: true,
	showTemperature: true,
	itemOrder: [...DEFAULT_TOP_BAR_ORDER],
	itemPositions: {},
};

const APPEARANCE_DEFAULTS: AppearancePreferences = {
	theme: "system",
	language: DEFAULT_UI_LOCALE,
	animations: true,
	profileCustomizations: true,
	fontFamily: DEFAULT_UI_FONT_ID,
	fontScale: 1,
	showScrollbars: true,
	ostPlayerStyle: "compact",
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
	const partialTopBar = partial.topBar ?? {};
	const nextTopBar: TopBarPreferences = {
		...current.topBar,
		...partialTopBar,
		itemPositions: {
			...(partialTopBar.itemPositions ?? current.topBar.itemPositions),
		},
	};
	// Manual slot pickers re-anchor the widget unless the same patch supplies
	// an explicit free position for it.
	const explicitPositions = partialTopBar.itemPositions ?? {};
	if (
		partialTopBar.serverPosition !== undefined &&
		!("server" in explicitPositions)
	) {
		delete nextTopBar.itemPositions.server;
	}
	if (
		partialTopBar.clockPosition !== undefined &&
		!("clock" in explicitPositions)
	) {
		delete nextTopBar.itemPositions.clock;
	}
	if (
		partialTopBar.notificationsPosition !== undefined &&
		!("notifications" in explicitPositions)
	) {
		delete nextTopBar.itemPositions.notifications;
	}
	if (
		partialTopBar.watchTogetherPosition !== undefined &&
		!("watchTogether" in explicitPositions)
	) {
		delete nextTopBar.itemPositions.watchTogether;
	}
	if (partialTopBar.metricsPosition !== undefined) {
		for (const metricId of TOP_BAR_METRIC_ITEM_IDS) {
			if (!(metricId in explicitPositions)) {
				delete nextTopBar.itemPositions[metricId];
			}
		}
	}
	const next = normalizeAppearancePreferences({
		...current,
		...partial,
		topBar: nextTopBar,
	});
	writeAppearancePreferences(next);
	applyAppearancePreferencesToDocument(next);
	window.dispatchEvent(
		new CustomEvent("waluna-appearance-changed", { detail: next }),
	);
	if (typeof saveAppearancePreferencesFn === "function") {
		void Promise.resolve(saveAppearancePreferencesFn({ data: next })).catch(
			() => undefined,
		);
	}
	return next;
}

/**
 * Syncs UI appearance preferences (theme, language, font, topBar, ostPlayerStyle)
 * with the Rust backend so Desktop and Browser (`localhost:3000`) always match.
 */
export async function syncAppearancePreferences(): Promise<AppearancePreferences> {
	const local = getAppearancePreferences();
	if (
		typeof window === "undefined" ||
		typeof getAppearancePreferencesFn !== "function"
	) {
		return local;
	}
	try {
		const payload = await getAppearancePreferencesFn();
		if (payload?.ok && payload.data && typeof payload.data === "object") {
			const remote = normalizeAppearancePreferences(payload.data);
			writeAppearancePreferences(remote);
			applyAppearancePreferencesToDocument(remote);
			window.dispatchEvent(
				new CustomEvent("waluna-appearance-changed", { detail: remote }),
			);
			return remote;
		}
		if (
			typeof saveAppearancePreferencesFn === "function" &&
			window.localStorage.getItem(UI_PREFERENCES_STORAGE_KEY)
		) {
			void Promise.resolve(saveAppearancePreferencesFn({ data: local })).catch(
				() => undefined,
			);
		}
	} catch {
		// Backend unavailable or older server; keep local preferences.
	}
	return local;
}

export function resetAppearancePreferences(): AppearancePreferences {
	return updateAppearancePreferences(getDefaultAppearancePreferences());
}

export function resetTopBarPreferences(): TopBarPreferences {
	return structuredCloneSafe(TOP_BAR_DEFAULTS);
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
	const cosmetics = objectRecord(source.cosmetics);
	const ost = objectRecord(source.ost);
	const rawOstMaxMb = numberValue(
		ost.ostCacheMaxMb ?? ost.ost_cache_max_mb ?? source.ost_cache_max_mb,
		500,
	);
	const ostCacheMaxMb = [0, 250, 500, 1024, 2048].includes(rawOstMaxMb)
		? rawOstMaxMb
		: 500;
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
			exponentialVolume: booleanValue(playback.exponentialVolume, false),
			autoplayNext: booleanValue(playback.autoplayNext, true),
			autoplayCountdownSec: Math.round(
				clamp(numberValue(playback.autoplayCountdownSec, 5), 0, 30),
			),
			skipFillers: booleanValue(playback.skipFillers, false),
			onWindowBlurAction: windowBlurActionValue(playback.onWindowBlurAction),
			autoResumeOnFocus: booleanValue(playback.autoResumeOnFocus, false),
			miniplayerEnabled: booleanValue(playback.miniplayerEnabled, true),
			backToMiniplayer: booleanValue(playback.backToMiniplayer, true),
			quickSkip85sEnabled: booleanValue(playback.quickSkip85sEnabled, true),
			wheelVolumeEnabled: booleanValue(playback.wheelVolumeEnabled, true),
			doubleClickFullscreenEnabled: booleanValue(
				playback.doubleClickFullscreenEnabled,
				true,
			),
			rememberTrackLanguages: booleanValue(
				playback.rememberTrackLanguages,
				true,
			),
			preferredAudioLang: stringValue(playback.preferredAudioLang, 32),
			preferredSubtitleLang: stringValue(playback.preferredSubtitleLang, 32),
			subtitleDelayEnabled: booleanValue(playback.subtitleDelayEnabled, true),
			screenShareMode: booleanValue(playback.screenShareMode, false),
		},
		cosmetics: {
			enableProfileCosmetics: booleanValue(
				cosmetics.enableProfileCosmetics ??
					cosmetics.enable_profile_cosmetics ??
					source.enable_profile_cosmetics,
				true,
			),
			animateCosmeticsOnHoverOnly: booleanValue(
				cosmetics.animateCosmeticsOnHoverOnly ??
					cosmetics.animate_cosmetics_on_hover_only ??
					source.animate_cosmetics_on_hover_only,
				false,
			),
		},
		ost: {
			enableOstPlayer: booleanValue(
				ost.enableOstPlayer ??
					ost.enable_ost_player ??
					source.enable_ost_player,
				true,
			),
			ostCacheMaxMb,
		},
	};
}

function normalizeAppearancePreferences(input: unknown): AppearancePreferences {
	const source = objectRecord(input);
	return {
		theme: themeValue(source.theme),
		language: normalizeUiLocale(
			typeof source.language === "string" ? source.language : DEFAULT_UI_LOCALE,
		),
		animations: booleanValue(source.animations, true),
		profileCustomizations: booleanValue(source.profileCustomizations, true),
		fontFamily: normalizeUiFontId(source.fontFamily),
		fontScale: clamp(numberValue(source.fontScale, 1), 0.95, 1.1),
		showScrollbars: booleanValue(source.showScrollbars, true),
		ostPlayerStyle: ostPlayerStyleValue(source.ostPlayerStyle),
		topBar: normalizeTopBarPreferences(source.topBar),
	};
}

function normalizeTopBarPreferences(input: unknown): TopBarPreferences {
	const source = objectRecord(input);
	return {
		serverEnabled: booleanValue(
			source.serverEnabled,
			TOP_BAR_DEFAULTS.serverEnabled,
		),
		serverPosition: topBarSlotValue(
			source.serverPosition,
			TOP_BAR_DEFAULTS.serverPosition,
		),
		serverIp:
			typeof source.serverIp === "string" && source.serverIp
				? source.serverIp
				: null,
		clockEnabled: booleanValue(
			source.clockEnabled,
			TOP_BAR_DEFAULTS.clockEnabled,
		),
		clockPosition: topBarSlotValue(
			source.clockPosition,
			TOP_BAR_DEFAULTS.clockPosition,
		),
		showDate: booleanValue(source.showDate, TOP_BAR_DEFAULTS.showDate),
		showTime: booleanValue(source.showTime, TOP_BAR_DEFAULTS.showTime),
		notificationsEnabled: booleanValue(
			source.notificationsEnabled,
			TOP_BAR_DEFAULTS.notificationsEnabled,
		),
		notificationsPosition: topBarSlotValue(
			source.notificationsPosition,
			TOP_BAR_DEFAULTS.notificationsPosition,
		),
		watchTogetherEnabled: booleanValue(
			source.watchTogetherEnabled,
			TOP_BAR_DEFAULTS.watchTogetherEnabled,
		),
		watchTogetherPosition: topBarSlotValue(
			source.watchTogetherPosition,
			TOP_BAR_DEFAULTS.watchTogetherPosition,
		),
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
		itemOrder: normalizeTopBarOrder(source.itemOrder),
		itemPositions: normalizeTopBarItemPositions(source.itemPositions),
	};
}

function normalizeTopBarItemPositions(
	input: unknown,
): Partial<Record<TopBarItemId, number>> {
	const source = objectRecord(input);
	const legacyMetrics =
		typeof source.metrics === "number" && Number.isFinite(source.metrics)
			? Math.min(1, Math.max(0, source.metrics))
			: undefined;
	const positions: Partial<Record<TopBarItemId, number>> = {};
	for (const id of DEFAULT_TOP_BAR_ORDER) {
		const raw =
			typeof source[id] === "number" && Number.isFinite(source[id])
				? source[id]
				: isTopBarMetricItemId(id)
					? legacyMetrics
					: undefined;
		if (typeof raw === "number" && Number.isFinite(raw)) {
			positions[id] = Math.min(1, Math.max(0, raw));
		}
	}
	return positions;
}

export function getTopBarItemPosition(
	topBar: TopBarPreferences,
	id: TopBarItemId,
): TopBarSlot {
	switch (id) {
		case "server":
			return topBar.serverPosition;
		case "clock":
			return topBar.clockPosition;
		case "notifications":
			return topBar.notificationsPosition;
		case "watchTogether":
			return topBar.watchTogetherPosition;
		default:
			return topBar.metricsPosition;
	}
}

function topBarPositionPatch(
	itemId: TopBarItemId,
	targetSlot: TopBarSlot,
): Partial<TopBarPreferences> {
	switch (itemId) {
		case "server":
			return { serverPosition: targetSlot };
		case "clock":
			return { clockPosition: targetSlot };
		case "notifications":
			return { notificationsPosition: targetSlot };
		case "watchTogether":
			return { watchTogetherPosition: targetSlot };
		default:
			// Individual metrics move freely via `itemPositions`; changing one
			// metric must not re-anchor the other monitoring widgets.
			return {};
	}
}

export function moveTopBarItem(
	topBar: TopBarPreferences,
	itemId: TopBarItemId,
	targetSlot: TopBarSlot,
	targetItemId?: TopBarItemId | null,
	placeAfter = false,
): TopBarPreferences {
	const nextOrder = normalizeTopBarOrder(topBar.itemOrder).filter(
		(id) => id !== itemId,
	);
	if (targetItemId && targetItemId !== itemId) {
		const idx = nextOrder.indexOf(targetItemId);
		if (idx >= 0) {
			nextOrder.splice(placeAfter ? idx + 1 : idx, 0, itemId);
		} else {
			nextOrder.push(itemId);
		}
	} else {
		nextOrder.push(itemId);
	}

	const nextItemPositions = { ...topBar.itemPositions };
	delete nextItemPositions[itemId];
	return {
		...topBar,
		...topBarPositionPatch(itemId, targetSlot),
		itemOrder: nextOrder,
		itemPositions: nextItemPositions,
	};
}

/**
 * Places a top-bar item at an exact visual index inside the target slot.
 * Used by drag-and-drop so the item lands where the pointer was released,
 * including dropping before the first item or into an empty slot.
 */
export function placeTopBarItemAt(
	topBar: TopBarPreferences,
	itemId: TopBarItemId,
	targetSlot: TopBarSlot,
	targetIndex: number,
): TopBarPreferences {
	const bySlot: Record<TopBarSlot, TopBarItemId[]> = {
		left: [],
		center: [],
		right: [],
	};
	for (const id of normalizeTopBarOrder(topBar.itemOrder)) {
		if (id === itemId) continue;
		bySlot[getTopBarItemPosition(topBar, id)].push(id);
	}
	const slotItems = bySlot[targetSlot];
	const safeIndex = Number.isFinite(targetIndex)
		? Math.trunc(targetIndex)
		: slotItems.length;
	slotItems.splice(
		Math.max(0, Math.min(safeIndex, slotItems.length)),
		0,
		itemId,
	);

	const nextItemPositions = { ...topBar.itemPositions };
	delete nextItemPositions[itemId];
	return {
		...topBar,
		...topBarPositionPatch(itemId, targetSlot),
		itemOrder: [...bySlot.left, ...bySlot.center, ...bySlot.right],
		itemPositions: nextItemPositions,
	};
}

/**
 * Places an item freely at a normalized horizontal center (0..1).
 * `pinnedPositions` lets the drag commit pin every other visible widget where
 * it already sits, so they never jump into the dropped item's placeholder.
 */
export function placeTopBarItemAtCenter(
	topBar: TopBarPreferences,
	itemId: TopBarItemId,
	center: number,
	targetSlot: TopBarSlot = getTopBarItemPosition(topBar, itemId),
	pinnedPositions: Partial<Record<TopBarItemId, number>> = {},
): TopBarPreferences {
	const clamped = Number.isFinite(center)
		? Math.min(1, Math.max(0, center))
		: 0.5;
	return {
		...topBar,
		...topBarPositionPatch(itemId, targetSlot),
		itemPositions: {
			...topBar.itemPositions,
			...normalizeTopBarItemPositions(pinnedPositions),
			[itemId]: clamped,
		},
	};
}

function normalizeTopBarOrder(input: unknown): TopBarItemId[] {
	const valid = new Set<TopBarItemId>(DEFAULT_TOP_BAR_ORDER);
	const out: TopBarItemId[] = [];
	const pushUnique = (id: TopBarItemId) => {
		if (!out.includes(id)) out.push(id);
	};
	if (Array.isArray(input)) {
		for (const raw of input) {
			if (raw === "metrics") {
				for (const metricId of TOP_BAR_METRIC_ITEM_IDS) pushUnique(metricId);
				continue;
			}
			if (typeof raw === "string" && valid.has(raw as TopBarItemId)) {
				pushUnique(raw as TopBarItemId);
			}
		}
	}
	for (const id of DEFAULT_TOP_BAR_ORDER) {
		pushUnique(id);
	}
	return out;
}

export function applyAppearancePreferencesToDocument(
	appearance: Pick<
		AppearancePreferences,
		"animations" | "fontScale" | "showScrollbars"
	> & { profileCustomizations?: boolean; fontFamily?: string; language?: string },
) {
	if (typeof document === "undefined") return;
	const root = document.documentElement;
	if (appearance.language) {
		applyLocaleToDocument(appearance.language);
	}
	const fontId = normalizeUiFontId(appearance.fontFamily);
	root.dataset.walunaAnimations = appearance.animations ? "on" : "off";
	root.dataset.walunaProfileCustomizations =
		(appearance.profileCustomizations ?? true) ? "on" : "off";
	root.dataset.walunaScrollbars = appearance.showScrollbars ? "on" : "off";
	root.dataset.walunaFont = fontId;
	// Backdrop sampling is opt-in. Keep the aesthetic mode available without
	// making it the default compositor path on every machine.
	root.dataset.walunaBackdrop =
		window.localStorage.getItem(BACKDROP_EFFECTS_STORAGE_KEY) === "on"
			? "on"
			: "off";
	root.style.setProperty("--waluna-font-scale", String(appearance.fontScale));
	root.style.setProperty("--waluna-font-sans", resolveUiFontStack(fontId));
	if (isCustomUiFontId(fontId)) {
		void hydrateCustomFonts();
	}
}

function setSettingsSnapshot(settings: WalunaSettings) {
	settingsSnapshot = normalizeSettings(settings);
	if (typeof window === "undefined") return;
	// Keep local appearance mirror aligned with backend master kill-switch so
	// initial paint never flashes disabled decorations.
	const currentAppearance = getAppearancePreferences();
	if (
		currentAppearance.profileCustomizations !==
		settingsSnapshot.cosmetics.enableProfileCosmetics
	) {
		updateAppearancePreferences({
			profileCustomizations: settingsSnapshot.cosmetics.enableProfileCosmetics,
		});
	}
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

function ostPlayerStyleValue(value: unknown): OstPlayerStyle {
	return value === "thin" ||
		value === "compact" ||
		value === "card" ||
		value === "bar"
		? value
		: "compact";
}

function topBarSlotValue(value: unknown, fallback: TopBarSlot): TopBarSlot {
	return value === "left" || value === "center" || value === "right"
		? value
		: fallback;
}

function preferredAudioValue(value: unknown): PreferredAudio {
	return value === "dub" || value === "auto" ? value : "sub";
}

function windowBlurActionValue(value: unknown): WindowBlurAction {
	return value === "none" || value === "pause" || value === "pip"
		? value
		: "pip";
}

function stringValue(value: unknown, maxLen: number): string {
	return typeof value === "string" ? value.trim().slice(0, maxLen) : "";
}
