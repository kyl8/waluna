import { describe, expect, it } from "vitest";
import { getFittedPosterWidth, getPosterSlots, getRowScrollTarget } from "./media-row";

describe("home media row paging", () => {
	it("moves between complete card-aligned pages", () => {
		const rail = createRail(0);

		expect(getRowScrollTarget(rail, 1)).toBe(360);

		rail.scrollLeft = 360;
		expect(getRowScrollTarget(rail, -1)).toBe(0);
	});

	it("aligns the final full page instead of cutting its first card", () => {
		const rail = createRail(360);

		expect(getRowScrollTarget(rail, 1)).toBe(600);
	});
});

describe("home media row spacing", () => {
	it("uses the same complete poster slots for skeletons and loaded rows", () => {
		for (const [viewport, target, expected] of [[304, 132, 2], [1150, 152, 7], [1696, 160, 10]]) {
			const slots = getPosterSlots(viewport, target, 16);
			expect(slots).toBe(expected);
			expect(getFittedPosterWidth(viewport, target, slots, 16)).toBe(
				getFittedPosterWidth(viewport, target, 18, 16),
			);
		}
	});

	it("fits ten full posters at desktop width with compact gaps", () => {
		const width = getFittedPosterWidth(1696, 160, 18, 16);
		expect(10 * width + 9 * 16).toBeCloseTo(1696);
	});

	it("keeps the normal poster size when there are too few cards to fill the rail", () => {
		expect(getFittedPosterWidth(1136, 152, 4, 16)).toBe(152);
	});
});

function createRail(scrollLeft: number) {
	const rail = document.createElement("div");
	rail.style.paddingLeft = "12px";
	rail.style.paddingRight = "12px";
	Object.defineProperties(rail, {
		clientWidth: { configurable: true, value: 400 },
		scrollLeft: { configurable: true, value: scrollLeft, writable: true },
	});

	for (let index = 0; index < 8; index += 1) {
		const item = document.createElement("div");
		item.dataset.mediaRowItem = "";
		Object.defineProperties(item, {
			offsetLeft: { configurable: true, value: 12 + index * 120 },
			offsetWidth: { configurable: true, value: 100 },
		});
		rail.append(item);
	}

	return rail;
}
