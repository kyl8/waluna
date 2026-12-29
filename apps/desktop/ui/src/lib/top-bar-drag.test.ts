import { describe, expect, it } from "vitest";
import {
	DEFAULT_TOP_BAR_ORDER,
	placeTopBarItemAtCenter,
	type TopBarPreferences,
} from "./settings";
import {
	getTopBarDropGeometry,
	getTopBarDropPinnedPositions,
	getTopBarSlotForX,
	layoutTopBarItems,
	resolveTopBarDropPlacement,
	type TopBarDragRect,
	type TopBarLayoutItem,
} from "./top-bar-drag";

function rect(
	left: number,
	top: number,
	width: number,
	height = 36,
): TopBarDragRect {
	return {
		left,
		top,
		right: left + width,
		bottom: top + height,
		width,
		height,
	};
}

const geometry = getTopBarDropGeometry(
	rect(0, 0, 1280, 36),
	rect(1150, 0, 120, 36),
);

const items: TopBarLayoutItem[] = [
	{ id: "server", width: 90, height: 28 },
	{ id: "notifications", width: 26, height: 28 },
	{ id: "clock", width: 130, height: 28 },
	{ id: "ram", width: 42, height: 28 },
	{ id: "cpu", width: 42, height: 28 },
	{ id: "cpuGhz", width: 68, height: 28 },
	{ id: "temperature", width: 44, height: 28 },
];

function makeTopBar(
	overrides: Partial<TopBarPreferences> = {},
): TopBarPreferences {
	return {
		serverEnabled: true,
		serverPosition: "left",
		serverIp: null,
		clockEnabled: true,
		clockPosition: "center",
		showDate: true,
		showTime: true,
		notificationsEnabled: true,
		notificationsPosition: "left",
		watchTogetherEnabled: true,
		watchTogetherPosition: "right",
		metricsEnabled: true,
		metricsPosition: "right",
		showRam: true,
		showCpu: true,
		showCpuGhz: true,
		showTemperature: true,
		itemOrder: [...DEFAULT_TOP_BAR_ORDER],
		itemPositions: {},
		...overrides,
	};
}

describe("top bar free placement", () => {
	it("uses the visible left padding, controls boundary, and bar center", () => {
		expect(geometry.leftStart).toBe(12);
		expect(geometry.rightEnd).toBe(1140);
		expect(geometry.center).toBe(640);
		expect(geometry.usableLeft).toBe(8);
		expect(geometry.usableRight).toBe(1144);
		expect(geometry.dividerLeft).toBeCloseTo(8 + 1136 / 3);
		expect(geometry.dividerRight).toBeCloseTo(8 + (1136 * 2) / 3);
	});

	it("keeps anchored defaults aligned to left, center, and right slots", () => {
		const boxes = layoutTopBarItems(makeTopBar(), items, geometry);
		const byId = Object.fromEntries(boxes.map((box) => [box.id, box]));
		expect(byId.server).toMatchObject({ left: 12, top: 4, width: 90 });
		expect(byId.notifications).toMatchObject({
			left: 114,
			top: 4,
			width: 26,
		});
		expect(byId.clock).toMatchObject({ left: 575, top: 4, width: 130 });
		expect(byId.ram).toMatchObject({ left: 908, top: 4, width: 42 });
		expect(byId.cpu).toMatchObject({ left: 962, top: 4, width: 42 });
		expect(byId.cpuGhz).toMatchObject({ left: 1016, top: 4, width: 68 });
		expect(byId.temperature).toMatchObject({
			left: 1096,
			top: 4,
			width: 44,
		});
	});

	it("maps horizontal centers into the left, center, and right zones", () => {
		expect(getTopBarSlotForX(300, geometry)).toBe("left");
		expect(getTopBarSlotForX(600, geometry)).toBe("center");
		expect(getTopBarSlotForX(900, geometry)).toBe("right");
	});

	it("places a free item anywhere it fits, not only at slot columns", () => {
		const fractionForCenter = (centerX: number) =>
			(centerX - geometry.leftStart) / (geometry.rightEnd - geometry.leftStart);
		const topBar = makeTopBar({
			itemPositions: {
				clock: fractionForCenter(200 + 65),
			},
		});
		const clock = layoutTopBarItems(topBar, items, geometry).find(
			(box) => box.id === "clock",
		);
		expect(clock).toMatchObject({ left: 200, top: 4, width: 130 });
	});

	it("finds the nearest free gap before/after existing widgets", () => {
		const topBar = makeTopBar();
		const clockToLeft = resolveTopBarDropPlacement(
			topBar,
			"clock",
			items,
			geometry,
			200,
		);
		expect(clockToLeft.left).toBeCloseTo(200);
		expect(
			getTopBarSlotForX(clockToLeft.left + clockToLeft.width / 2, geometry),
		).toBe("left");

		const ramToCenter = resolveTopBarDropPlacement(
			topBar,
			"ram",
			items,
			geometry,
			500,
		);
		expect(ramToCenter.left).toBeCloseTo(500);
		expect(
			getTopBarSlotForX(ramToCenter.left + ramToCenter.width / 2, geometry),
		).toBe("center");

		const clockToRight = resolveTopBarDropPlacement(
			topBar,
			"clock",
			items,
			geometry,
			740,
		);
		expect(clockToRight.left).toBeCloseTo(740);
		expect(
			getTopBarSlotForX(clockToRight.left + clockToRight.width / 2, geometry),
		).toBe("right");

		const clockTooFarRight = resolveTopBarDropPlacement(
			topBar,
			"clock",
			items,
			geometry,
			1075,
		);
		expect(clockTooFarRight.left).toBeCloseTo(766);
		expect(
			getTopBarSlotForX(
				clockTooFarRight.left + clockTooFarRight.width / 2,
				geometry,
			),
		).toBe("right");
	});

	it("keeps the old position when nudging an anchored widget slightly", () => {
		const placement = resolveTopBarDropPlacement(
			makeTopBar(),
			"server",
			items,
			geometry,
			14,
		);
		expect(placement.left).toBeCloseTo(12);
		expect(
			getTopBarSlotForX(placement.left + placement.width / 2, geometry),
		).toBe("left");
	});

	it("commits the exact placeholder and pins other widgets in place", () => {
		const topBar = makeTopBar();
		const baseBoxes = layoutTopBarItems(topBar, items, geometry);
		const cases: Array<{
			itemId: TopBarLayoutItem["id"];
			desiredLeft: number;
			expectedLeft: number;
			expectedSlot: "left" | "center" | "right";
		}> = [
			{
				itemId: "clock",
				desiredLeft: 200,
				expectedLeft: 200,
				expectedSlot: "left",
			},
			{
				itemId: "clock",
				desiredLeft: 740,
				expectedLeft: 740,
				expectedSlot: "right",
			},
			{
				itemId: "ram",
				desiredLeft: 570,
				expectedLeft: 521,
				expectedSlot: "center",
			},
			{
				itemId: "notifications",
				desiredLeft: 1097,
				expectedLeft: 870,
				expectedSlot: "right",
			},
		];

		for (const testCase of cases) {
			const placement = resolveTopBarDropPlacement(
				topBar,
				testCase.itemId,
				items,
				geometry,
				testCase.desiredLeft,
			);
			expect(placement.left).toBeCloseTo(testCase.expectedLeft, 5);
			const slot = getTopBarSlotForX(
				placement.left + placement.width / 2,
				geometry,
			);
			expect(slot).toBe(testCase.expectedSlot);

			const pinned = getTopBarDropPinnedPositions(
				topBar,
				testCase.itemId,
				items,
				geometry,
			);
			const committed = placeTopBarItemAtCenter(
				topBar,
				testCase.itemId,
				placement.center,
				slot,
				pinned,
			);
			const finalBoxes = layoutTopBarItems(committed, items, geometry);
			const finalDragged = finalBoxes.find((box) => box.id === testCase.itemId);
			expect(finalDragged?.left).toBeCloseTo(placement.left, 3);
			expect(finalDragged?.top).toBeCloseTo(placement.top, 3);
			expect(finalDragged?.width).toBeCloseTo(placement.width, 3);
			expect(finalDragged?.height).toBeCloseTo(placement.height, 3);
			for (const original of baseBoxes) {
				if (original.id === testCase.itemId) continue;
				const finalOther = finalBoxes.find((box) => box.id === original.id);
				expect(finalOther?.left).toBeCloseTo(original.left, 3);
				expect(finalOther?.top).toBeCloseTo(original.top, 3);
				expect(finalOther?.width).toBeCloseTo(original.width, 3);
			}
		}
	});

	it("never overlaps other widgets when multiple free items exist", () => {
		let topBar = makeTopBar();
		const clock = resolveTopBarDropPlacement(
			topBar,
			"clock",
			items,
			geometry,
			300,
		);
		topBar = placeTopBarItemAtCenter(
			topBar,
			"clock",
			clock.center,
			getTopBarSlotForX(clock.left + clock.width / 2, geometry),
			getTopBarDropPinnedPositions(topBar, "clock", items, geometry),
		);
		const ram = resolveTopBarDropPlacement(topBar, "ram", items, geometry, 200);
		topBar = placeTopBarItemAtCenter(
			topBar,
			"ram",
			ram.center,
			getTopBarSlotForX(ram.left + ram.width / 2, geometry),
			getTopBarDropPinnedPositions(topBar, "ram", items, geometry),
		);
		const boxes = layoutTopBarItems(topBar, items, geometry).sort(
			(a, b) => a.left - b.left,
		);
		for (let index = 1; index < boxes.length; index += 1) {
			const previous = boxes[index - 1];
			const current = boxes[index];
			expect(
				previous && current && current.left - previous.right,
			).toBeGreaterThanOrEqual(11.9);
		}
	});
});
