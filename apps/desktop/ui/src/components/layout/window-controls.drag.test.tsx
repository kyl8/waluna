import { fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const tauriWindow = vi.hoisted(() => ({
	isMaximized: vi.fn(async () => false),
	onResized: vi.fn(async () => () => {}),
	minimize: vi.fn(async () => {}),
	maximize: vi.fn(async () => {}),
	unmaximize: vi.fn(async () => {}),
	close: vi.fn(async () => {}),
	startDragging: vi.fn(async () => {}),
}));

vi.mock("@tauri-apps/api/window", () => ({
	getCurrentWindow: () => tauriWindow,
}));

vi.mock("@tauri-apps/api/core", () => ({
	invoke: vi.fn(async (command: string) => {
		if (command === "waluna_network_addresses") {
			return [{ ip: "172.26.192.1", name: "Ethernet" }];
		}
		if (command === "waluna_system_metrics") {
			return {
				ramPercent: 60,
				cpuPercent: 9,
				cpuGhz: 3.4,
				temperatureC: 50,
			};
		}
		return null;
	}),
}));

vi.mock("@/hooks/useNetworkAddresses", async (importOriginal) => {
	const actual =
		await importOriginal<typeof import("@/hooks/useNetworkAddresses")>();
	return {
		...actual,
		useNetworkAddresses: () => ({
			data: [{ ip: "172.26.192.1", name: "Ethernet" }],
		}),
	};
});

vi.mock("@tanstack/react-router", () => ({
	useRouterState: ({
		select,
	}: {
		select: (state: { location: { pathname: string } }) => string;
	}) => select({ location: { pathname: "/" } }),
}));

vi.mock("./TopBarNotifications", () => ({
	TopBarNotifications: () => <button type="button">Sino</button>,
}));

import {
	getAppearancePreferences,
	UI_PREFERENCES_STORAGE_KEY,
} from "@/lib/settings";
import { WindowControls } from "./window-controls";

const ITEM_RECTS: Record<string, [number, number, number, number]> = {
	server: [12, 4, 90, 28],
	notifications: [114, 4, 26, 28],
	clock: [575, 4, 130, 28],
	ram: [1044, 4, 42, 28],
	cpu: [1098, 4, 42, 28],
};

function makeRect(
	left: number,
	top: number,
	width: number,
	height: number,
): DOMRect {
	return {
		left,
		top,
		right: left + width,
		bottom: top + height,
		width,
		height,
		x: left,
		y: top,
		toJSON: () => ({}),
	} as DOMRect;
}

const originalGetBoundingClientRect =
	HTMLElement.prototype.getBoundingClientRect;
const originalPointerCapture = {
	setPointerCapture: HTMLElement.prototype.setPointerCapture,
	hasPointerCapture: HTMLElement.prototype.hasPointerCapture,
	releasePointerCapture: HTMLElement.prototype.releasePointerCapture,
};

describe("WindowControls top bar drag", () => {
	beforeEach(() => {
		localStorage.clear();
		window.__WALUNA_DESKTOP = true;
		localStorage.setItem(
			UI_PREFERENCES_STORAGE_KEY,
			JSON.stringify({
				appearance: {
					topBar: {
						serverEnabled: true,
						serverPosition: "left",
						serverIp: "172.26.192.1",
						clockEnabled: true,
						clockPosition: "center",
						showDate: true,
						showTime: true,
						notificationsEnabled: true,
						notificationsPosition: "left",
						metricsEnabled: true,
						metricsPosition: "right",
						showRam: true,
						showCpu: true,
						showCpuGhz: false,
						showTemperature: false,
						itemOrder: [
							"server",
							"notifications",
							"clock",
							"ram",
							"cpu",
							"cpuGhz",
							"temperature",
						],
						itemPositions: {},
					},
				},
			}),
		);
		HTMLElement.prototype.getBoundingClientRect = function getRect() {
			if (this.hasAttribute("data-waluna-window-drag-bar")) {
				return makeRect(0, 0, 1280, 36);
			}
			const itemId = this.getAttribute("data-topbar-item");
			if (itemId && ITEM_RECTS[itemId]) {
				const [left, top, width, height] = ITEM_RECTS[itemId];
				return makeRect(left, top, width, height);
			}
			if (
				this.classList.contains("gap-1") &&
				this.getAttribute("data-waluna-no-window-drag") === "true"
			) {
				return makeRect(1150, 0, 120, 36);
			}
			return makeRect(0, 0, 0, 0);
		};
		HTMLElement.prototype.setPointerCapture = vi.fn();
		HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
		HTMLElement.prototype.releasePointerCapture = vi.fn();
	});

	afterEach(() => {
		HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
		HTMLElement.prototype.setPointerCapture =
			originalPointerCapture.setPointerCapture;
		HTMLElement.prototype.hasPointerCapture =
			originalPointerCapture.hasPointerCapture;
		HTMLElement.prototype.releasePointerCapture =
			originalPointerCapture.releasePointerCapture;
		delete window.__WALUNA_DESKTOP;
	});

	it("floats the dragged widget with the pointer and drops it freely into the right zone", async () => {
		const view = render(<WindowControls />);
		await waitFor(() => {
			expect(
				view.container.querySelector('[data-topbar-item="clock"]'),
			).toBeTruthy();
			expect(
				view.container.querySelector('[data-topbar-item="ram"]'),
			).toBeTruthy();
			expect(
				view.container.querySelector('[data-topbar-item="cpu"]'),
			).toBeTruthy();
		});
		const clock = view.container.querySelector<HTMLElement>(
			'[data-topbar-item="clock"]',
		);
		if (!clock) throw new Error("clock item missing");
		await waitFor(() => {
			expect(clock.style.visibility).toBe("visible");
		});
		expect(
			view.container.querySelector("[data-topbar-center-marker]"),
		).toBeNull();

		fireEvent.pointerDown(clock, {
			button: 0,
			buttons: 1,
			pointerId: 1,
			pointerType: "mouse",
			clientX: 600,
			clientY: 18,
		});
		fireEvent.pointerMove(window, {
			buttons: 1,
			pointerId: 1,
			pointerType: "mouse",
			clientX: 900,
			clientY: 18,
			cancelable: true,
		});

		const ghost = view.container.querySelector<HTMLElement>(
			"[data-topbar-drag-ghost]",
		);
		expect(ghost).toBeTruthy();
		expect(ghost?.childElementCount).toBeGreaterThan(0);
		expect(ghost?.textContent?.trim().length).toBeGreaterThan(0);
		expect(ghost?.style.transform).toBe("translate3d(875px, 4px, 0)");
		expect(
			view.container.querySelector("[data-topbar-center-marker]"),
		).toBeTruthy();
		expect(
			view.container.querySelector("[data-topbar-center-guide]"),
		).toBeTruthy();
		expect(
			view.container.querySelector<HTMLElement>('[data-topbar-zone="right"]')
				?.dataset.active,
		).toBe("true");
		const placeholder = view.container.querySelector<HTMLElement>(
			"[data-topbar-drop-placeholder]",
		);
		expect(placeholder?.dataset.slot).toBe("right");
		expect(placeholder?.style.transform).toBe("translate3d(875px, 4px, 0)");

		// Moving further right keeps the ghost under the pointer while the
		// placeholder stops at the nearest gap that fits before ram.
		fireEvent.pointerMove(window, {
			buttons: 1,
			pointerId: 1,
			pointerType: "mouse",
			clientX: 1100,
			clientY: 18,
			cancelable: true,
		});
		expect(
			view.container.querySelector<HTMLElement>("[data-topbar-drag-ghost]")
				?.style.transform,
		).toBe("translate3d(1075px, 4px, 0)");
		expect(
			view.container.querySelector<HTMLElement>(
				"[data-topbar-drop-placeholder]",
			)?.style.transform,
		).toBe("translate3d(902px, 4px, 0)");
		expect(
			view.container.querySelector<HTMLElement>('[data-topbar-zone="right"]')
				?.dataset.active,
		).toBe("true");

		fireEvent.pointerMove(window, {
			buttons: 1,
			pointerId: 1,
			pointerType: "mouse",
			clientX: 900,
			clientY: 18,
			cancelable: true,
		});
		expect(
			view.container.querySelector<HTMLElement>(
				"[data-topbar-drop-placeholder]",
			)?.style.transform,
		).toBe("translate3d(875px, 4px, 0)");

		fireEvent.pointerUp(window, {
			button: 0,
			buttons: 0,
			pointerId: 1,
			pointerType: "mouse",
			clientX: 900,
			clientY: 18,
		});

		expect(view.container.querySelector("[data-topbar-drag-ghost]")).toBeNull();
		expect(
			view.container.querySelector("[data-topbar-drop-placeholder]"),
		).toBeNull();
		expect(
			view.container.querySelector("[data-topbar-center-marker]"),
		).toBeNull();
		const topBar = getAppearancePreferences().topBar;
		expect(topBar.clockPosition).toBe("right");
		expect(topBar.itemOrder).toEqual([
			"server",
			"notifications",
			"clock",
			"ram",
			"cpu",
			"cpuGhz",
			"temperature",
			"watchTogether",
		]);
		expect(topBar.itemPositions.clock).toBeCloseTo(928 / 1128, 5);
		expect(topBar.itemPositions.server).toBeCloseTo(45 / 1128, 5);
		expect(topBar.itemPositions.notifications).toBeCloseTo(115 / 1128, 5);
		expect(topBar.itemPositions.ram).toBeCloseTo(1053 / 1128, 5);
		expect(topBar.itemPositions.cpu).toBeCloseTo(1107 / 1128, 5);
		await waitFor(() => {
			expect(Number.parseFloat(clock.style.left)).toBeCloseTo(875, 2);
		});
	});

	it("drags the left bell into the right zone before ram", async () => {
		const view = render(<WindowControls />);
		await waitFor(() => {
			expect(
				view.container.querySelector('[data-topbar-item="notifications"]'),
			).toBeTruthy();
			expect(
				view.container.querySelector('[data-topbar-item="ram"]'),
			).toBeTruthy();
		});
		const bell = view.container.querySelector<HTMLElement>(
			'[data-topbar-item="notifications"]',
		);
		if (!bell) throw new Error("notifications item missing");
		await waitFor(() => {
			expect(bell.style.visibility).toBe("visible");
		});

		fireEvent.pointerDown(bell, {
			button: 0,
			buttons: 1,
			pointerId: 2,
			pointerType: "mouse",
			clientX: 127,
			clientY: 18,
		});
		fireEvent.pointerMove(window, {
			buttons: 1,
			pointerId: 2,
			pointerType: "mouse",
			clientX: 1110,
			clientY: 18,
			cancelable: true,
		});

		const placeholder = view.container.querySelector<HTMLElement>(
			"[data-topbar-drop-placeholder]",
		);
		expect(placeholder?.dataset.slot).toBe("right");
		expect(placeholder?.style.transform).toBe("translate3d(1006px, 4px, 0)");
		expect(
			view.container.querySelector<HTMLElement>("[data-topbar-drag-ghost]")
				?.style.transform,
		).toBe("translate3d(1097px, 4px, 0)");

		fireEvent.pointerUp(window, {
			button: 0,
			buttons: 0,
			pointerId: 2,
			pointerType: "mouse",
			clientX: 1110,
			clientY: 18,
		});

		const topBar = getAppearancePreferences().topBar;
		expect(topBar.notificationsPosition).toBe("right");
		expect(topBar.itemOrder).toEqual([
			"server",
			"notifications",
			"clock",
			"ram",
			"cpu",
			"cpuGhz",
			"temperature",
			"watchTogether",
		]);
		expect(topBar.itemPositions.notifications).toBeCloseTo(1007 / 1128, 5);
		expect(topBar.itemPositions.clock).toBeCloseTo(628 / 1128, 5);
		expect(topBar.itemPositions.ram).toBeCloseTo(1053 / 1128, 5);
		expect(topBar.itemPositions.cpu).toBeCloseTo(1107 / 1128, 5);
		await waitFor(() => {
			expect(Number.parseFloat(bell.style.left)).toBeCloseTo(1006, 2);
			expect(Number.parseFloat(bell.style.top)).toBeCloseTo(4, 2);
		});
	});

	it("nudging an anchored widget keeps every other widget pinned in place", async () => {
		const view = render(<WindowControls />);
		await waitFor(() => {
			expect(
				view.container.querySelector('[data-topbar-item="server"]'),
			).toBeTruthy();
		});
		const server = view.container.querySelector<HTMLElement>(
			'[data-topbar-item="server"]',
		);
		const notifications = view.container.querySelector<HTMLElement>(
			'[data-topbar-item="notifications"]',
		);
		if (!server || !notifications) throw new Error("items missing");
		await waitFor(() => {
			expect(server.style.visibility).toBe("visible");
		});

		fireEvent.pointerDown(server, {
			button: 0,
			buttons: 1,
			pointerId: 3,
			pointerType: "mouse",
			clientX: 30,
			clientY: 18,
		});
		fireEvent.pointerMove(window, {
			buttons: 1,
			pointerId: 3,
			pointerType: "mouse",
			clientX: 34,
			clientY: 18,
			cancelable: true,
		});
		expect(
			view.container.querySelector<HTMLElement>("[data-topbar-drag-ghost]")
				?.style.transform,
		).toBe("translate3d(16px, 4px, 0)");
		expect(
			view.container.querySelector<HTMLElement>(
				"[data-topbar-drop-placeholder]",
			)?.style.transform,
		).toBe("translate3d(12px, 4px, 0)");

		fireEvent.pointerUp(window, {
			button: 0,
			buttons: 0,
			pointerId: 3,
			pointerType: "mouse",
			clientX: 34,
			clientY: 18,
		});

		const topBar = getAppearancePreferences().topBar;
		expect(topBar.itemPositions.server).toBeCloseTo(45 / 1128, 5);
		expect(topBar.itemPositions.notifications).toBeCloseTo(115 / 1128, 5);
		expect(topBar.itemPositions.clock).toBeCloseTo(628 / 1128, 5);
		expect(topBar.itemPositions.ram).toBeCloseTo(1053 / 1128, 5);
		expect(topBar.itemPositions.cpu).toBeCloseTo(1107 / 1128, 5);
		await waitFor(() => {
			expect(Number.parseFloat(server.style.left)).toBeCloseTo(12, 2);
			expect(Number.parseFloat(notifications.style.left)).toBeCloseTo(114, 2);
		});
	});
});
