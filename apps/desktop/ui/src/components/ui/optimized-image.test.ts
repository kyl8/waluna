import { afterEach, describe, expect, it, vi } from "vitest";
import {
	getOptimizedImagePreloadUrl,
	preloadOptimizedImage,
	toWalunaImageUrl,
} from "./optimized-image";

class NeverSettlingImage {
	decoding = "";
	onload: (() => void) | null = null;
	onerror: (() => void) | null = null;
	src = "";
	removeAttribute = vi.fn();
}

describe("preloadOptimizedImage", () => {
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
		delete window.__WALUNA_DESKTOP;
		delete window.__WALUNA_DESKTOP_API_URL__;
	});

	it("releases a preload that never emits load or error", async () => {
		vi.useFakeTimers();
		vi.stubGlobal("Image", NeverSettlingImage);

		const preload = preloadOptimizedImage(
			`https://example.invalid/poster-${Date.now()}.jpg`,
			"poster",
		);
		await vi.advanceTimersByTimeAsync(30_000);

		await expect(preload).resolves.toBe(false);
	});

	it("routes image bytes through the injected desktop backend", () => {
		window.__WALUNA_DESKTOP = true;
		window.__WALUNA_DESKTOP_API_URL__ = "http://127.0.0.1:49845";

		expect(toWalunaImageUrl("https://example.com/poster.jpg")).toBe(
			"http://127.0.0.1:49845/images/proxy?url=https%3A%2F%2Fexample.com%2Fposter.jpg",
		);
	});

	it("prefetches the nearest useful TMDB size instead of the largest asset", () => {
		window.__WALUNA_DESKTOP = true;
		window.__WALUNA_DESKTOP_API_URL__ = "http://127.0.0.1:49845";
		Object.defineProperty(window, "innerWidth", {
			value: 1280,
			configurable: true,
		});
		Object.defineProperty(window, "devicePixelRatio", {
			value: 1,
			configurable: true,
		});

		expect(
			getOptimizedImagePreloadUrl(
				"https://image.tmdb.org/t/p/original/backdrop.jpg",
				"backdrop",
			),
		).toContain(encodeURIComponent("/t/p/w1280/backdrop.jpg"));
	});
});
