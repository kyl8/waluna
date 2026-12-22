import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { clearAllNotifications, useNotifications } from "@/lib/notifications";
import {
	APP_UPDATE_NOTIFICATION_DEDUPE_KEY,
	dismissUpdatePrompt,
	formatReleaseNotesSummary,
	isMandatoryReleaseNotes,
	isNewerVersion,
	openPreviewUpdatePrompt,
	openUpdatePrompt,
	resetAppUpdaterForTests,
	setHideStartupUpdatePrompt,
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
});
