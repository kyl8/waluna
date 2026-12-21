import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAllNotifications, pushNotification } from "@/lib/notifications";
import {
	resetBellHomeRingState,
	TopBarNotifications,
} from "./TopBarNotifications";

const routerState = vi.hoisted(() => ({ pathname: "/" }));

vi.mock("@tanstack/react-router", () => ({
	useRouterState: ({
		select,
	}: {
		select: (state: { location: { pathname: string } }) => string;
	}) => select({ location: { pathname: routerState.pathname } }),
}));

vi.mock("sonner", () => ({
	toast: {
		custom: vi.fn(),
		dismiss: vi.fn(),
	},
}));

function seedNotification() {
	pushNotification({
		title: "Disponível",
		message: "Novo episódio",
		kind: "info",
		priority: "normal",
		persist: true,
	});
}

describe("TopBarNotifications bell", () => {
	beforeEach(() => {
		localStorage.clear();
		clearAllNotifications();
		resetBellHomeRingState();
		routerState.pathname = "/";
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
		clearAllNotifications();
		resetBellHomeRingState();
	});

	it("rings once after the home screen loads when notifications exist", () => {
		seedNotification();
		const { container, unmount } = render(<TopBarNotifications slot="right" />);
		const bell = container.querySelector("button svg");
		expect(bell).not.toBeNull();
		expect(bell?.classList.contains("waluna-bell-ring")).toBe(false);

		act(() => {
			vi.advanceTimersByTime(420);
		});
		const ringingBell = container.querySelector("button svg");
		expect(ringingBell?.classList.contains("waluna-bell-ring")).toBe(true);
		expect(container.querySelector(".waluna-unread-dot")).not.toBeNull();

		// No periodic re-trigger while staying on home (same keyed element).
		act(() => {
			vi.advanceTimersByTime(30_000);
		});
		expect(container.querySelector("button svg")).toBe(ringingBell);
		unmount();
	});

	it("does not ring when there are no notifications", () => {
		const { container, unmount } = render(<TopBarNotifications slot="right" />);

		act(() => {
			vi.advanceTimersByTime(30_000);
		});
		expect(
			container
				.querySelector("button svg")
				?.classList.contains("waluna-bell-ring"),
		).toBe(false);
		expect(container.querySelector(".waluna-unread-dot")).toBeNull();
		unmount();
	});

	it("rings again when returning to home on a later visit", () => {
		seedNotification();
		const { container, rerender, unmount } = render(
			<TopBarNotifications slot="right" />,
		);

		act(() => {
			vi.advanceTimersByTime(420);
		});
		const firstBell = container.querySelector("button svg");

		routerState.pathname = "/library";
		rerender(<TopBarNotifications slot="right" />);

		routerState.pathname = "/";
		rerender(<TopBarNotifications slot="right" />);
		act(() => {
			vi.advanceTimersByTime(420);
		});

		const secondBell = container.querySelector("button svg");
		expect(secondBell).not.toBe(firstBell);
		expect(secondBell?.classList.contains("waluna-bell-ring")).toBe(true);
		unmount();
	});

	it("does not ring again when the bell remounts during the same home visit", () => {
		seedNotification();
		const first = render(<TopBarNotifications slot="left" />);
		act(() => {
			vi.advanceTimersByTime(420);
		});
		expect(
			first.container
				.querySelector("button svg")
				?.classList.contains("waluna-bell-ring"),
		).toBe(true);
		first.unmount();

		// Dragging the bell into another slot remounts it in place.
		const second = render(<TopBarNotifications slot="center" />);
		act(() => {
			vi.advanceTimersByTime(420);
		});
		expect(
			second.container
				.querySelector("button svg")
				?.classList.contains("waluna-bell-ring"),
		).toBe(false);
		second.unmount();
	});
});
