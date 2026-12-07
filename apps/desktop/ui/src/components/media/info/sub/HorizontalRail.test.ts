import { describe, expect, it } from "vitest";
import {
	calculateHorizontalRailViewportWidth,
	getHorizontalRailScrollTarget,
} from "./HorizontalRail";

describe("info horizontal rail paging", () => {
	it("moves by complete cards and aligns the final page", () => {
		const { viewport, content } = createRail(0);

		expect(getHorizontalRailScrollTarget(viewport, content, 1)).toBe(360);

		viewport.scrollLeft = 360;
		expect(getHorizontalRailScrollTarget(viewport, content, 1)).toBe(600);
		expect(getHorizontalRailScrollTarget(viewport, content, -1)).toBe(0);
	});

	it("snaps the viewport width to whole cards capped at maxVisibleItems without clipping", () => {
		expect(
			calculateHorizontalRailViewportWidth({
				availableWidth: 928,
				itemCount: 8,
				itemWidth: 112,
				gap: 32,
				maxVisibleItems: 5,
			}),
		).toBe(688);

		expect(
			calculateHorizontalRailViewportWidth({
				availableWidth: 864,
				itemCount: 12,
				itemWidth: 160,
				gap: 24,
				maxVisibleItems: 5,
			}),
		).toBe(712);
	});
});

function createRail(scrollLeft: number) {
	const viewport = document.createElement("div");
	const content = document.createElement("div");
	viewport.style.paddingLeft = "4px";
	viewport.style.paddingRight = "4px";
	Object.defineProperties(viewport, {
		clientWidth: { configurable: true, value: 400 },
		scrollLeft: { configurable: true, value: scrollLeft, writable: true },
	});
	viewport.getBoundingClientRect = () => domRect(100, 400);

	for (let index = 0; index < 8; index += 1) {
		const item = document.createElement("div");
		item.getBoundingClientRect = () =>
			domRect(104 + index * 120 - viewport.scrollLeft, 100);
		content.append(item);
	}

	return { viewport, content };
}

function domRect(left: number, width: number): DOMRect {
	return {
		x: left,
		y: 0,
		left,
		right: left + width,
		top: 0,
		bottom: 160,
		width,
		height: 160,
		toJSON: () => ({}),
	};
}
