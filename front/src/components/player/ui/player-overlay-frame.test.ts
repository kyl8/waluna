import { describe, expect, it } from "vitest";
import {
	clampPlayerOverlayFrame,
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
});
