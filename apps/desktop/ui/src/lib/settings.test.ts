import { beforeEach, describe, expect, it, vi } from "vitest";

const backend = vi.hoisted(() => ({
	get: vi.fn(),
	update: vi.fn(),
	getAppearance: vi.fn(),
	saveAppearance: vi.fn(),
}));

vi.mock("@/server/settings", () => ({
	getWalunaSettingsFn: backend.get,
	updateWalunaSettingsFn: backend.update,
	getAppearancePreferencesFn: backend.getAppearance,
	saveAppearancePreferencesFn: backend.saveAppearance,
}));

import {
	applyAppearancePreferencesToDocument,
	DEFAULT_TOP_BAR_ORDER,
	getAppearancePreferences,
	getSettings,
	getTopBarItemPosition,
	loadSettings,
	moveTopBarItem,
	normalizeSettings,
	placeTopBarItemAt,
	placeTopBarItemAtCenter,
	resetTopBarPreferences,
	UI_PREFERENCES_STORAGE_KEY,
	updateAppearancePreferences,
	updateSettings,
} from "./settings";

describe("settings audit contracts", () => {
	beforeEach(() => {
		backend.get.mockReset();
		backend.update.mockReset();
		localStorage.clear();
		document.documentElement.removeAttribute("data-waluna-animations");
		document.documentElement.removeAttribute(
			"data-waluna-profile-customizations",
		);
		document.documentElement.removeAttribute("data-waluna-scrollbars");
		document.documentElement.removeAttribute("data-waluna-font");
		document.documentElement.style.removeProperty("--waluna-font-scale");
		document.documentElement.style.removeProperty("--waluna-font-sans");
	});

	it("migrates legacy aliases but drops settings without real consumers", () => {
		const normalized = normalizeSettings({
			hideNsfw: false,
			enableStreaming: true,
			preferredAudio: "dub",
			enableDirectStream: true,
			playback: {
				autoplay: false,
				trailerPreviews: false,
				defaultQuality: "2160",
				hlsBufferSize: 96,
				resumeFromLastPosition: true,
				torrentDirectStream: true,
			},
			pluginContext: { exposeSettingsToPlugins: true },
		});

		expect(normalized).toEqual({
			content: {
				hideAdultContent: false,
				preferredAudio: "dub",
				enableStreaming: true,
			},
			playback: {
				autoplay: false,
				trailerPreviews: false,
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
		});
	});

	it("keeps visual preferences local and applies them to the document", () => {
		const next = updateAppearancePreferences({
			theme: "dark",
			animations: false,
			profileCustomizations: false,
			fontFamily: "nunito",
			fontScale: 1.1,
			showScrollbars: true,
		});

		expect(getAppearancePreferences()).toEqual(next);
		expect(document.documentElement.dataset.walunaAnimations).toBe("off");
		expect(document.documentElement.dataset.walunaProfileCustomizations).toBe(
			"off",
		);
		expect(document.documentElement.dataset.walunaScrollbars).toBe("on");
		expect(document.documentElement.dataset.walunaFont).toBe("nunito");
		expect(
			document.documentElement.style.getPropertyValue("--waluna-font-scale"),
		).toBe("1.1");
		expect(
			document.documentElement.style.getPropertyValue("--waluna-font-sans"),
		).toContain('"Nunito"');
		expect(
			JSON.parse(localStorage.getItem(UI_PREFERENCES_STORAGE_KEY) || "{}"),
		).toEqual({ appearance: next });
	});

	it("defaults global typography to Poppins", () => {
		const prefs = getAppearancePreferences();
		expect(prefs.fontFamily).toBe("poppins");
		applyAppearancePreferencesToDocument(prefs);
		expect(document.documentElement.dataset.walunaFont).toBe("poppins");
		expect(
			document.documentElement.style.getPropertyValue("--waluna-font-sans"),
		).toContain('"Poppins"');
	});

	it("resets the top bar layout to the default arrangement", () => {
		const defaults = resetTopBarPreferences();
		updateAppearancePreferences({
			topBar: {
				serverPosition: "right",
				clockPosition: "left",
				notificationsPosition: "center",
				metricsPosition: "left",
				itemOrder: [
					"ram",
					"cpu",
					"cpuGhz",
					"temperature",
					"clock",
					"server",
					"notifications",
				],
			},
		});

		const reset = updateAppearancePreferences({
			topBar: resetTopBarPreferences(),
		});

		expect(reset.topBar).toEqual(defaults);
		expect(reset.topBar.itemOrder).toEqual([...DEFAULT_TOP_BAR_ORDER]);
		expect(reset.topBar.notificationsPosition).toBe("right");
		expect(reset.topBar.clockPosition).toBe("center");
		expect(getAppearancePreferences().topBar).toEqual(defaults);
		// Reset returns a fresh copy; mutating it cannot corrupt future defaults.
		reset.topBar.itemOrder.push("clock");
		expect(resetTopBarPreferences().itemOrder).toEqual([
			...DEFAULT_TOP_BAR_ORDER,
		]);
	});

	it("migrates the old theme key into the single UI preference record", () => {
		localStorage.setItem("waluna-theme", "light");

		expect(getAppearancePreferences().theme).toBe("light");
		expect(localStorage.getItem("waluna-theme")).toBeNull();
	});

	it("uses Rust as source of truth and never persists backend data in WebView storage", async () => {
		backend.get.mockResolvedValue({
			ok: true,
			data: {
				content: {
					hideAdultContent: false,
					preferredAudio: "auto",
					enableStreaming: true,
				},
				playback: {
					autoplay: false,
					trailerPreviews: true,
					torrentDirectStream: true,
				},
			},
		});

		await loadSettings();

		expect(getSettings().content.preferredAudio).toBe("auto");
		expect(localStorage.getItem("waluna-settings")).toBeNull();
		expect(localStorage.getItem(UI_PREFERENCES_STORAGE_KEY)).toBeNull();
	});

	it("does not pretend an update succeeded when Rust rejects it", async () => {
		const before = getSettings();
		backend.update.mockRejectedValue(new Error("SQLite indisponível"));

		await expect(
			updateSettings({ playback: { autoplay: !before.playback.autoplay } }),
		).rejects.toThrow("SQLite indisponível");
		expect(getSettings()).toEqual(before);
	});

	it("normalizes appearance before applying unsafe persisted values", () => {
		applyAppearancePreferencesToDocument({
			animations: true,
			fontScale: 1,
			showScrollbars: false,
		});
		expect(document.documentElement.dataset.walunaAnimations).toBe("on");
		expect(document.documentElement.dataset.walunaProfileCustomizations).toBe(
			"on",
		);
	});

	it("enables window scrollbars by default so long episode lists stay scrollable", () => {
		expect(getAppearancePreferences().showScrollbars).toBe(true);
	});

	it("persists and merges customizable topBar positions, notifications, and drag order", () => {
		const initial = getAppearancePreferences();
		expect(initial.topBar).toEqual({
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
		});

		const reordered = moveTopBarItem(
			initial.topBar,
			"notifications",
			"left",
			"server",
			false,
		);
		expect(reordered.notificationsPosition).toBe("left");
		expect(reordered.itemOrder[0]).toBe("notifications");

		const updated = updateAppearancePreferences({
			topBar: {
				serverEnabled: false,
				serverPosition: "right",
				serverIp: "192.168.1.7",
				clockPosition: "left",
				notificationsEnabled: false,
				notificationsPosition: "center",
				metricsPosition: "center",
				showDate: false,
				showCpuGhz: false,
				itemOrder: [
					"notifications",
					"clock",
					"ram",
					"cpu",
					"cpuGhz",
					"temperature",
					"server",
				],
			},
		});

		expect(updated.topBar).toEqual({
			serverEnabled: false,
			serverPosition: "right",
			serverIp: "192.168.1.7",
			clockEnabled: true,
			clockPosition: "left",
			showDate: false,
			showTime: true,
			notificationsEnabled: false,
			notificationsPosition: "center",
			watchTogetherEnabled: true,
			watchTogetherPosition: "right",
			metricsEnabled: true,
			metricsPosition: "center",
			showRam: true,
			showCpu: true,
			showCpuGhz: false,
			showTemperature: true,
			itemOrder: [
				"notifications",
				"clock",
				"ram",
				"cpu",
				"cpuGhz",
				"temperature",
				"server",
				"watchTogether",
			],
			itemPositions: {},
		});
		expect(getAppearancePreferences().topBar).toEqual(updated.topBar);
	});

	it("places top-bar items at the exact index inside a slot", () => {
		const initial = getAppearancePreferences().topBar;
		const inSlot = (
			topBar: typeof initial,
			slot: "left" | "center" | "right",
		) =>
			topBar.itemOrder.filter(
				(id) => getTopBarItemPosition(topBar, id) === slot,
			);

		// Drop above the first item in a populated slot.
		const beforeFirst = placeTopBarItemAt(initial, "ram", "right", 0);
		expect(inSlot(beforeFirst, "right")).toEqual([
			"ram",
			"notifications",
			"watchTogether",
			"cpu",
			"cpuGhz",
			"temperature",
		]);

		// Drop between/after existing items.
		const between = placeTopBarItemAt(initial, "ram", "right", 1);
		expect(inSlot(between, "right")).toEqual([
			"notifications",
			"ram",
			"watchTogether",
			"cpu",
			"cpuGhz",
			"temperature",
		]);

		// Move from center into left before the first item.
		const intoLeft = placeTopBarItemAt(initial, "clock", "left", 0);
		expect(inSlot(intoLeft, "left")).toEqual(["clock", "server"]);
		expect(inSlot(intoLeft, "center")).toEqual([]);

		// Drop into an empty slot.
		const intoEmptyCenter = placeTopBarItemAt(
			intoLeft,
			"notifications",
			"center",
			0,
		);
		expect(inSlot(intoEmptyCenter, "center")).toEqual(["notifications"]);
		expect(inSlot(intoEmptyCenter, "right")).toEqual([
			"watchTogether",
			"ram",
			"cpu",
			"cpuGhz",
			"temperature",
		]);

		// Out-of-range indices clamp instead of throwing.
		const clamped = placeTopBarItemAt(initial, "ram", "right", 999);
		expect(inSlot(clamped, "right")).toEqual([
			"notifications",
			"watchTogether",
			"cpu",
			"cpuGhz",
			"temperature",
			"ram",
		]);
	});

	it("persists free positions and re-anchors when a slot is chosen manually", () => {
		const initial = getAppearancePreferences().topBar;
		const placed = placeTopBarItemAtCenter(initial, "clock", 0.82, "right", {
			ram: 0.95,
			notifications: 0.5,
		});
		expect(placed.clockPosition).toBe("right");
		expect(placed.itemPositions).toEqual({
			clock: 0.82,
			ram: 0.95,
			notifications: 0.5,
		});

		const persisted = updateAppearancePreferences({ topBar: placed });
		expect(persisted.topBar.itemPositions).toEqual(placed.itemPositions);
		expect(persisted.topBar.clockPosition).toBe("right");

		// Choosing a slot in Settings anchors that widget again while keeping
		// the free placement of untouched widgets.
		const reanchored = updateAppearancePreferences({
			topBar: { clockPosition: "left" },
		});
		expect(reanchored.topBar.clockPosition).toBe("left");
		expect(reanchored.topBar.itemPositions).toEqual({
			ram: 0.95,
			notifications: 0.5,
		});
	});

	it("re-anchors all metric widgets when the legacy metrics slot changes", () => {
		updateAppearancePreferences({
			topBar: {
				itemPositions: {
					ram: 0.1,
					cpu: 0.2,
					cpuGhz: 0.3,
					temperature: 0.4,
					notifications: 0.5,
				},
			},
		});

		const reanchored = updateAppearancePreferences({
			topBar: { metricsPosition: "left" },
		});

		expect(reanchored.topBar.metricsPosition).toBe("left");
		expect(reanchored.topBar.itemPositions).toEqual({ notifications: 0.5 });
	});

	it("migrates the legacy grouped metrics widget into independent items", () => {
		localStorage.setItem(
			UI_PREFERENCES_STORAGE_KEY,
			JSON.stringify({
				appearance: {
					topBar: {
						itemOrder: ["server", "notifications", "clock", "metrics"],
						itemPositions: { metrics: 0.4 },
					},
				},
			}),
		);

		const migrated = getAppearancePreferences().topBar;
		expect(migrated.itemOrder).toEqual([
			"server",
			"notifications",
			"clock",
			"ram",
			"cpu",
			"cpuGhz",
			"temperature",
			"watchTogether",
		]);
		expect(migrated.itemPositions).toEqual({
			ram: 0.4,
			cpu: 0.4,
			cpuGhz: 0.4,
			temperature: 0.4,
		});
	});
});
