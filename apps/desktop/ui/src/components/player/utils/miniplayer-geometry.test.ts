import { describe, expect, it } from "vitest";
import {
	clampMiniplayerPosition,
	miniplayerSizeForWidth,
} from "./miniplayer-geometry";

describe("miniplayer-geometry", () => {
	it("allows free placement anywhere inside the visible viewport", () => {
		const size = miniplayerSizeForWidth(340, { width: 1440, height: 900 });
		const pos = clampMiniplayerPosition(
			{ x: 420, y: 260 },
			size,
			{ width: 1440, height: 900, topInset: 36, margin: 12 },
		);
		expect(pos).toEqual({ x: 420, y: 260 });
	});

	it("clamps coordinates that exceed viewport edges or titlebar safe area", () => {
		const size = { width: 340, height: 231 };
		const topLeft = clampMiniplayerPosition(
			{ x: -120, y: -40 },
			size,
			{ width: 1280, height: 720, topInset: 36, margin: 12 },
		);
		expect(topLeft).toEqual({ x: 12, y: 48 });

		const bottomRight = clampMiniplayerPosition(
			{ x: 2000, y: 1200 },
			size,
			{ width: 1280, height: 720, topInset: 36, margin: 12 },
		);
		expect(bottomRight).toEqual({ x: 928, y: 477 });
	});

	it("re-clamps cleanly when the window shrinks to compact viewports", () => {
		const viewport = { width: 640, height: 480, topInset: 36, margin: 12 };
		const size = miniplayerSizeForWidth(340, viewport);
		const pos = clampMiniplayerPosition({ x: 900, y: 700 }, size, viewport);
		expect(pos.x + size.width).toBeLessThanOrEqual(viewport.width);
		expect(pos.y + size.height).toBeLessThanOrEqual(viewport.height);
		expect(pos.x).toBeGreaterThanOrEqual(0);
		expect(pos.y).toBeGreaterThanOrEqual(36);
	});
});
