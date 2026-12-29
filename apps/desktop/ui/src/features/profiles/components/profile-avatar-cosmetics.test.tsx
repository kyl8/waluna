import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	normalizeSettings,
	updateAppearancePreferences,
} from "@/lib/settings";
import { ProfileAvatarView } from "./profile-avatar-view";
import { ProfileNameplate } from "./profile-nameplate";

describe("profile cosmetics settings & ProfileAvatarView kill-switch", () => {
	beforeEach(() => {
		window.localStorage.clear();
		updateAppearancePreferences({ profileCustomizations: true });
	});

	afterEach(() => {
		cleanup();
	});

	it("defaults enableProfileCosmetics to true and animateCosmeticsOnHoverOnly to false", () => {
		const defaults = normalizeSettings({});
		expect(defaults.cosmetics.enableProfileCosmetics).toBe(true);
		expect(defaults.cosmetics.animateCosmeticsOnHoverOnly).toBe(false);
	});

	it("accepts both camelCase and snake_case cosmetics keys", () => {
		const snake = normalizeSettings({
			cosmetics: {
				enable_profile_cosmetics: false,
				animate_cosmetics_on_hover_only: true,
			},
		});
		expect(snake.cosmetics.enableProfileCosmetics).toBe(false);
		expect(snake.cosmetics.animateCosmeticsOnHoverOnly).toBe(true);

		const topSnake = normalizeSettings({
			enable_profile_cosmetics: false,
			animate_cosmetics_on_hover_only: true,
		});
		expect(topSnake.cosmetics.enableProfileCosmetics).toBe(false);
		expect(topSnake.cosmetics.animateCosmeticsOnHoverOnly).toBe(true);
	});

	it("renders 1.2x centered decoration overlay when enabled and completely unmounts it when disabled", () => {
		const decoration = {
			id: "star-halo-8f2a9c",
			name: "Star Halo",
			packId: "waluna-cosmetics",
			url: "/api/v1/cosmetics/assets/abc.webp",
			staticUrl: "/api/v1/cosmetics/assets/abc-static.png",
			scale: 1.2,
			animated: true,
			isCustom: false,
		};

		const { container, rerender } = render(
			<ProfileAvatarView
				name="Kyl"
				decoration={decoration}
				size="lg"
			/>,
		);

		const imgsEnabled = container.querySelectorAll("img");
		expect(imgsEnabled.length).toBe(1);
		expect(imgsEnabled[0].getAttribute("src")).toContain(
			"/api/v1/cosmetics/assets/abc.webp",
		);
		expect(imgsEnabled[0].style.width).toBe("120%");
		expect(imgsEnabled[0].style.height).toBe("120%");

		// Flip master kill-switch OFF: decoration <img> MUST be completely unmounted (0 imgs).
		updateAppearancePreferences({ profileCustomizations: false });
		rerender(
			<ProfileAvatarView
				name="Kyl"
				decoration={decoration}
				size="lg"
			/>,
		);
		expect(container.querySelectorAll("img").length).toBe(0);

		// Flip master kill-switch back ON: decoration immediately restores!
		updateAppearancePreferences({ profileCustomizations: true });
		rerender(
			<ProfileAvatarView
				name="Kyl"
				decoration={decoration}
				size="lg"
			/>,
		);
		expect(container.querySelectorAll("img").length).toBe(1);
	});

	it("supports mouse hover interaction without throwing", () => {
		const decoration = {
			id: "halo",
			name: "Halo",
			url: "/api/v1/cosmetics/assets/halo.webp",
			staticUrl: "/api/v1/cosmetics/assets/halo-static.png",
			scale: 1.2,
			animated: true,
			isCustom: false,
		};
		const { container } = render(
			<ProfileAvatarView name="Kyl" decoration={decoration} size="md" />,
		);
		const surface = container.querySelector(".profile-avatar-surface");
		expect(surface).not.toBeNull();
		if (surface) {
			fireEvent.mouseEnter(surface);
			fireEvent.mouseLeave(surface);
		}
		expect(container.querySelectorAll("img").length).toBe(1);
	});

	it("renders ProfileNameplate strip when enabled and completely unmounts media when kill-switch is OFF", () => {
		const nameplate = {
			id: "aurora-123456",
			name: "Aurora",
			packId: "plugin-avatar_decorations",
			url: "/api/v1/cosmetics/assets/aurora.png",
			staticUrl: "/api/v1/cosmetics/assets/aurora-static.png",
			paletteColor: "#38bdf8",
			animated: true,
			isCustom: false,
			isVideo: false,
		};

		const { container, rerender } = render(
			<ProfileNameplate nameplate={nameplate}>
				<span>Kyl</span>
			</ProfileNameplate>,
		);

		expect(container.querySelectorAll("img").length).toBe(1);

		updateAppearancePreferences({ profileCustomizations: false });
		rerender(
			<ProfileNameplate nameplate={nameplate}>
				<span>Kyl</span>
			</ProfileNameplate>,
		);
		expect(container.querySelectorAll("img").length).toBe(0);
		expect(container.textContent).toContain("Kyl");

		updateAppearancePreferences({ profileCustomizations: true });
		rerender(
			<ProfileNameplate nameplate={nameplate}>
				<span>Kyl</span>
			</ProfileNameplate>,
		);
		expect(container.querySelectorAll("img").length).toBe(1);
	});

	it("auto-promotes extensionless video/webm nameplate URLs to <video> on img error and supports hover-only static mode", () => {
		const nameplate = {
			id: "autumn-foliage-deff93",
			name: "Autumn Foliage",
			packId: "plugin-avatar_decorations",
			url: "/api/v1/cosmetics/assets/deff93bf",
			staticUrl: "/api/v1/cosmetics/assets/6acbf05b",
			paletteColor: "#71717a",
			animated: true,
			isCustom: false,
			isVideo: false,
		};

		// Idle hover-only mode renders lightweight static PNG
		const { container } = render(
			<ProfileNameplate nameplate={nameplate} animateOnHoverOnly>
				<span>Kyl</span>
			</ProfileNameplate>,
		);
		const idleImg = container.querySelector("img");
		expect(idleImg).not.toBeNull();
		expect(idleImg?.getAttribute("src")).toContain("6acbf05b");

		// Hover switches to animated URL; if <img> fails (video/webm), promotes to <video>
		const root = container.querySelector(".waluna-nameplate");
		expect(root).not.toBeNull();
		if (root) fireEvent.mouseEnter(root);
		const animImg = container.querySelector("img");
		expect(animImg?.getAttribute("src")).toContain("deff93bf");
		if (animImg) fireEvent.error(animImg);
		const video = container.querySelector("video");
		expect(video).not.toBeNull();
		expect(video?.getAttribute("src")).toContain("deff93bf");
	});
});
