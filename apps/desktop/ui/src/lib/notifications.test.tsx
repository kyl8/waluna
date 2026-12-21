import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	clearAllNotifications,
	clearMarketplacePendingNotifications,
	markAllNotificationsRead,
	normalizeInternalRoute,
	pushNotification,
	RichNotificationText,
	useNotifications,
} from "./notifications";

vi.mock("sonner", () => ({
	toast: {
		custom: vi.fn(),
		dismiss: vi.fn(),
	},
}));

function NotificationProbe() {
	const { items, unreadCount } = useNotifications();
	return (
		<div>
			<span data-testid="count">{items.length}</span>
			<span data-testid="unread">{unreadCount}</span>
			{items[0] && (
				<span data-testid="first-route">{items[0].route ?? ""}</span>
			)}
		</div>
	);
}

describe("Waluna notifications store & rich formatting", () => {
	afterEach(() => {
		cleanup();
	});

	beforeEach(() => {
		localStorage.clear();
		clearAllNotifications();
	});

	it("allows safe internal routes and blocks external or unsafe schemes", () => {
		expect(normalizeInternalRoute("/marketplace?tab=catalog")).toBe(
			"/marketplace?tab=catalog",
		);
		expect(normalizeInternalRoute("/info/5114")).toBe("/info/5114");
		expect(normalizeInternalRoute("https://evil.example.com")).toBeNull();
		expect(normalizeInternalRoute("//evil.example.com")).toBeNull();
		expect(normalizeInternalRoute("javascript:alert(1)")).toBeNull();
		expect(normalizeInternalRoute("/settings/../secret")).toBeNull();
	});

	it("persists notifications, tracks unread count, deduplicates, and clears", () => {
		render(<NotificationProbe />);
		expect(screen.getByTestId("count").textContent).toBe("0");

		act(() => {
			pushNotification({
				title: "Update",
				message: "**AnimeFire** {emerald:v2.0.1}",
				kind: "update",
				priority: "high",
				route: "/marketplace",
				dedupeKey: "upd:animefire",
				persist: true,
			});
			pushNotification({
				title: "Update",
				message: "**AnimeFire** {emerald:v2.0.1}",
				kind: "update",
				priority: "high",
				route: "/marketplace",
				dedupeKey: "upd:animefire",
				persist: true,
			});
		});

		expect(screen.getByTestId("count").textContent).toBe("1");
		expect(screen.getByTestId("unread").textContent).toBe("1");
		expect(screen.getByTestId("first-route").textContent).toBe("/marketplace");

		act(() => {
			markAllNotificationsRead();
		});
		expect(screen.getByTestId("unread").textContent).toBe("0");

		act(() => {
			clearAllNotifications();
		});
		expect(screen.getByTestId("count").textContent).toBe("0");
	});

	it("renders bold, italic, code, and color tokens safely without raw HTML", () => {
		const { container } = render(
			<p>
				<RichNotificationText text="Novo **episódio** *disponível* em `1080p` {emerald:ao vivo} <script>x</script>" />
			</p>,
		);
		expect(container.querySelector("strong")?.textContent).toBe("episódio");
		expect(container.querySelector("em")?.textContent).toBe("disponível");
		expect(container.querySelector("code")?.textContent).toBe("1080p");
		expect(container.querySelector(".text-emerald-300")?.textContent).toBe(
			"ao vivo",
		);
		expect(container.querySelector("script")).toBeNull();
	});

	it("clears stale marketplace update notifications without touching unrelated items", () => {
		render(<NotificationProbe />);
		act(() => {
			pushNotification({
				title: "Atualização disponível",
				message: "**animefire** v2.0.1",
				kind: "update",
				priority: "high",
				route: "/marketplace",
				dedupeKey: "marketplace-pending:0:source:animefire@2.0.1",
				persist: true,
			});
			pushNotification({
				title: "Aviso",
				message: "Outro item",
				kind: "info",
				priority: "high",
				route: "/settings",
				dedupeKey: "other-item",
				persist: true,
			});
		});
		expect(screen.getByTestId("count").textContent).toBe("2");

		act(() => {
			clearMarketplacePendingNotifications();
		});
		expect(screen.getByTestId("count").textContent).toBe("1");
		expect(screen.getByTestId("first-route").textContent).toBe("/settings");
	});
});
