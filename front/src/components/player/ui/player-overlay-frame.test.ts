import { describe, expect, it } from "vitest";
import {
	clampPlayerOverlayFrame,
	getPlayerStatsLayout,
	resizePlayerOverlayFrame,
} from "./player-overlays";

describe("Video Stats floating frame", () => {
	it("keeps a moved frame completely inside the player", () => {
		expect(
			clampPlayerOverlayFrame(
				{ x: 900, y: -20, width: 400, height: 180 },
				{ width: 1000, height: 560 },
			),
		).toEqual({ x: 600, y: 0, width: 400, height: 180 });
	});

	it("limits resize to the available player area and minimum size", () => {
		expect(
			resizePlayerOverlayFrame(
				{ x: 100, y: 80, width: 400, height: 180 },
				800,
				800,
				{ width: 900, height: 500 },
			),
		).toEqual({ x: 100, y: 80, width: 800, height: 420 });

		expect(
			resizePlayerOverlayFrame(
				{ x: 100, y: 80, width: 400, height: 180 },
				-800,
				-800,
				{ width: 900, height: 500 },
			),
		).toEqual({ x: 100, y: 80, width: 280, height: 132 });
	});

	it("scales content with the frame and adds columns only when useful", () => {
		expect(getPlayerStatsLayout({ width: 280, height: 132 })).toEqual({
			scale: 0.72,
			columns: 1,
		});
		expect(getPlayerStatsLayout({ width: 432, height: 188 })).toEqual({
			scale: 1,
			columns: 1,
		});
		expect(getPlayerStatsLayout({ width: 864, height: 376 })).toEqual({
			scale: 1.8,
			columns: 2,
		});
	});
});
