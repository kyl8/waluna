import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
	stopAppPerformanceLifecycle,
	useAppPerformanceLifecycle,
} from "./app-performance-lifecycle";

afterEach(() => {
	cleanup();
	stopAppPerformanceLifecycle();
	delete document.documentElement.dataset.walunaWindowHidden;
});

describe("app performance lifecycle", () => {
	it("treats a Tauri-hidden window as inactive even when visibility stays visible", () => {
		const { result } = renderHook(() => useAppPerformanceLifecycle());

		act(() => {
			window.dispatchEvent(new CustomEvent("waluna:desktop-hidden"));
		});

		expect(result.current.desktopHidden).toBe(true);
		expect(result.current.uiActive).toBe(false);
		expect(document.documentElement.dataset.walunaWindowHidden).toBe("true");

		act(() => {
			window.dispatchEvent(new CustomEvent("waluna:desktop-shown"));
		});

		expect(result.current.desktopHidden).toBe(false);
		expect(result.current.uiActive).toBe(true);
	});

	it("keeps the singleton active when a secondary consumer unmounts", () => {
		const root = renderHook(() => useAppPerformanceLifecycle());
		const child = renderHook(() => useAppPerformanceLifecycle());
		child.unmount();

		act(() => {
			window.dispatchEvent(new CustomEvent("waluna:desktop-hidden"));
		});

		expect(root.result.current.desktopHidden).toBe(true);
	});

	it("restores a minimized desktop lifecycle on focus", () => {
		const { result } = renderHook(() => useAppPerformanceLifecycle());
		act(() => {
			window.dispatchEvent(new CustomEvent("waluna:desktop-hidden"));
		});
		expect(result.current.uiActive).toBe(false);

		act(() => window.dispatchEvent(new FocusEvent("focus")));
		expect(result.current.desktopHidden).toBe(false);
		expect(result.current.uiActive).toBe(true);
	});
});
