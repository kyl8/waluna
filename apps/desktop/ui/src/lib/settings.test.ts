import { beforeEach, describe, expect, it, vi } from "vitest";

const backend = vi.hoisted(() => ({
	get: vi.fn(),
	update: vi.fn(),
}));

vi.mock("@/server/settings", () => ({
	getWalunaSettingsFn: backend.get,
	updateWalunaSettingsFn: backend.update,
}));

import {
	applyAppearancePreferencesToDocument,
	getAppearancePreferences,
	getSettings,
	loadSettings,
	normalizeSettings,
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
		document.documentElement.removeAttribute("data-waluna-scrollbars");
		document.documentElement.style.removeProperty("--waluna-font-scale");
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
			},
		});
	});

	it("keeps visual preferences local and applies them to the document", () => {
		const next = updateAppearancePreferences({
			theme: "dark",
			animations: false,
			fontScale: 1.1,
			showScrollbars: true,
		});

		expect(getAppearancePreferences()).toEqual(next);
		expect(document.documentElement.dataset.walunaAnimations).toBe("off");
		expect(document.documentElement.dataset.walunaScrollbars).toBe("on");
		expect(
			document.documentElement.style.getPropertyValue("--waluna-font-scale"),
		).toBe("1.1");
		expect(
			JSON.parse(localStorage.getItem(UI_PREFERENCES_STORAGE_KEY) || "{}"),
		).toEqual({ appearance: next });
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
	});

	it("enables window scrollbars by default so long episode lists stay scrollable", () => {
		expect(getAppearancePreferences().showScrollbars).toBe(true);
	});

	it("persists and merges customizable topBar positions and toggles", () => {
		const initial = getAppearancePreferences();
		expect(initial.topBar).toEqual({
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
		});

		const updated = updateAppearancePreferences({
			topBar: {
				serverEnabled: false,
				serverPosition: "right",
				serverIp: "192.168.1.7",
				clockPosition: "left",
				metricsPosition: "center",
				showDate: false,
				showCpuGhz: false,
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
			metricsEnabled: true,
			metricsPosition: "center",
			showRam: true,
			showCpu: true,
			showCpuGhz: false,
			showTemperature: true,
		});
		expect(getAppearancePreferences().topBar).toEqual(updated.topBar);
	});
});
