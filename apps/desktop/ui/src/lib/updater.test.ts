import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clearAllNotifications, useNotifications } from "@/lib/notifications";
import {
	APP_UPDATE_NOTIFICATION_DEDUPE_KEY,
	checkForAppUpdate,
	dismissUpdatePrompt,
	formatReleaseNotesSummary,
	installAvailableUpdate,
	isMandatoryReleaseNotes,
	isNewerVersion,
	openPreviewUpdatePrompt,
	openUpdatePrompt,
	resetAppUpdaterForTests,
	setHideStartupUpdatePrompt,
	setPortableRuntimeForTests,
	useAppUpdater,
} from "./updater";

afterEach(() => {
	resetAppUpdaterForTests();
	clearAllNotifications();
});

describe("app updater store", () => {
	it("detects [mandatory] marker and strips it from display notes", () => {
		expect(isMandatoryReleaseNotes("Normal notes")).toBe(false);
		expect(isMandatoryReleaseNotes("[mandatory]\nSecurity fix")).toBe(true);
		expect(isMandatoryReleaseNotes("Critical [MANDATORY] release")).toBe(true);
		expect(formatReleaseNotesSummary("[mandatory]\nFix crash")).toBe(
			"Fix crash",
		);
		expect(isNewerVersion("v0.1.12-beta", "0.1.11")).toBe(true);
		expect(isNewerVersion("v0.1.11-beta", "0.1.11")).toBe(false);
		expect(isNewerVersion("v0.1.10-beta", "0.1.11")).toBe(false);
	});

	it("keeps bell notification even after dismissing or hiding startup prompt", () => {
		const { result: updater } = renderHook(() => useAppUpdater());
		const { result: notifications } = renderHook(() => useNotifications());

		act(() => {
			openPreviewUpdatePrompt();
		});
		expect(updater.current.promptOpen).toBe(true);
		expect(
			notifications.current.items.some(
				(item) => item.dedupeKey === APP_UPDATE_NOTIFICATION_DEDUPE_KEY,
			),
		).toBe(true);

		act(() => {
			setHideStartupUpdatePrompt(true);
			dismissUpdatePrompt();
		});
		expect(updater.current.promptOpen).toBe(false);
		expect(updater.current.hideStartupUpdatePrompt).toBe(true);
		expect(
			notifications.current.items.some(
				(item) => item.dedupeKey === APP_UPDATE_NOTIFICATION_DEDUPE_KEY,
			),
		).toBe(true);

		act(() => {
			openUpdatePrompt();
		});
		expect(updater.current.promptOpen).toBe(true);
	});

	it("prevents dismissing a mandatory update prompt", () => {
		const { result: updater } = renderHook(() => useAppUpdater());
		act(() => {
			openPreviewUpdatePrompt({ mandatory: true });
		});
		expect(updater.current.availableUpdate?.mandatory).toBe(true);
		act(() => {
			dismissUpdatePrompt();
		});
		expect(updater.current.promptOpen).toBe(true);
	});

	it("checks GitHub releases in Portable mode and opens the portable zip manually", async () => {
		setPortableRuntimeForTests(true);
		const portableZip =
			"https://github.com/kyl8/waluna/releases/download/v0.1.99/Waluna-0.1.99-Windows-x64-Portable.zip";
		const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
			ok: true,
			json: async () => [
				{
					tag_name: "v0.1.99",
					html_url: "https://github.com/kyl8/waluna/releases/tag/v0.1.99",
					body: "Nova versão portable",
					published_at: "2026-12-26T00:00:00Z",
					draft: false,
					assets: [
						{
							name: "Waluna-0.1.99-Windows-x64-Portable.zip",
							browser_download_url: portableZip,
						},
					],
				},
			],
		} as Response);
		const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);

		try {
			const { result: updater } = renderHook(() => useAppUpdater());
			await act(async () => {
				await checkForAppUpdate({ manual: false });
			});

			expect(updater.current.isPortable).toBe(true);
			expect(updater.current.promptOpen).toBe(true);
			expect(updater.current.availableUpdate?.isPortable).toBe(true);
			expect(updater.current.availableUpdate?.portableUrl).toBe(portableZip);

			await act(async () => {
				await installAvailableUpdate();
			});
			expect(openSpy).toHaveBeenCalledWith(
				portableZip,
				"_blank",
				"noopener,noreferrer",
			);
			expect(updater.current.promptOpen).toBe(false);
		} finally {
			fetchSpy.mockRestore();
			openSpy.mockRestore();
		}
	});
});
