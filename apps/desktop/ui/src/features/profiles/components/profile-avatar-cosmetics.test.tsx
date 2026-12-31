import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	normalizeSettings,
	updateAppearancePreferences,
} from "@/lib/settings";
import { ProfileAvatarView } from "./profile-avatar-view";
import { ProfileEffectOverlay } from "./profile-effect-overlay";
import { ProfileNameplate } from "./profile-nameplate";
import { StyledUsername } from "./styled-username";
import { ThemedProfileCard } from "./themed-profile-card";
import { computeProfileThemeTokens } from "../utils/profile-theme";
import { generateSurpriseNameStyle } from "../utils/name-style";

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

	it("renders ProfileEffectOverlay static fallback in hover-only idle mode and unmounts completely when master kill-switch is OFF", () => {
		const effect = {
			id: "sakura-petals-9a21f4",
			name: "Sakura Petals",
			packId: "waluna-cosmetics",
			staticUrl: "/api/v1/cosmetics/assets/static123",
			reducedMotionUrl: "/api/v1/cosmetics/assets/reduced123",
			layers: [
				{
					url: "/api/v1/cosmetics/assets/layer0",
					zOrder: 1,
					startMs: 0,
					durationMs: 2800,
					loop: false,
					loopDelayMs: 0,
					position: "intro",
				},
			],
			animated: true,
			isCustom: false,
		};

		const { container, rerender } = render(
			<ProfileEffectOverlay effect={effect} animateOnHoverOnly hovered={false} />,
		);
		const imgIdle = container.querySelector("img");
		expect(imgIdle).not.toBeNull();
		expect(imgIdle?.getAttribute("src")).toContain("static123");

		// Master kill-switch OFF: complete unmount, zero DOM nodes / image requests
		updateAppearancePreferences({ profileCustomizations: false });
		rerender(
			<ProfileEffectOverlay effect={effect} animateOnHoverOnly hovered={false} />,
		);
		expect(container.querySelectorAll("img").length).toBe(0);
		expect(container.querySelector("[data-profile-effect-id]")).toBeNull();

		// Master kill-switch ON: immediately restored
		updateAppearancePreferences({ profileCustomizations: true });
		rerender(
			<ProfileEffectOverlay effect={effect} animateOnHoverOnly hovered={false} />,
		);
		expect(container.querySelectorAll("img").length).toBe(1);
	});

	it("computes WCAG readability scrim boost for bright/pastel Profile Themes and obeys master kill-switch", () => {
		const darkTheme = {
			enabled: true,
			primaryColor: "#7f1d1d",
			accentColor: "#1e3a8a",
			intensity: 0.85,
			presetId: "crimson-web",
		};
		const pastelTheme = {
			enabled: true,
			primaryColor: "#fef08a",
			accentColor: "#f9a8d4",
			intensity: 0.85,
		};

		const darkTokens = computeProfileThemeTokens(darkTheme, true);
		const pastelTokens = computeProfileThemeTokens(pastelTheme, true);
		const disabledTokens = computeProfileThemeTokens(darkTheme, false);

		expect(darkTokens.isThemed).toBe(true);
		expect(pastelTokens.isThemed).toBe(true);
		expect(disabledTokens.isThemed).toBe(false);
		// Bright pastel colors must automatically receive a stronger dark scrim to preserve contrast
		expect(pastelTokens.scrimAlpha).toBeGreaterThan(darkTokens.scrimAlpha);
		expect((darkTokens.cssVars as Record<string, string>)["--profile-primary"]).toBe("#7f1d1d");
		expect((darkTokens.cssVars as Record<string, string>)["--profile-accent"]).toBe("#1e3a8a");

		const { container, rerender } = render(
			<ThemedProfileCard theme={darkTheme}>
				<span>Kyl</span>
			</ThemedProfileCard>,
		);
		const rootOn = container.querySelector("[data-profile-themed]");
		expect(rootOn?.getAttribute("data-profile-themed")).toBe("true");
		expect(container.textContent).toContain("Kyl");

		// Flip master kill-switch OFF: reverts immediately to clean Waluna dark surface
		updateAppearancePreferences({ profileCustomizations: false });
		rerender(
			<ThemedProfileCard theme={darkTheme}>
				<span>Kyl</span>
			</ThemedProfileCard>,
		);
		const rootOff = container.querySelector("[data-profile-themed]");
		expect(rootOff?.getAttribute("data-profile-themed")).toBe("false");

		// Re-enable: restores themed gradient surface immediately without losing saved colors
		updateAppearancePreferences({ profileCustomizations: true });
		rerender(
			<ThemedProfileCard theme={darkTheme}>
				<span>Kyl</span>
			</ThemedProfileCard>,
		);
		expect(
			container.querySelector("[data-profile-themed]")?.getAttribute("data-profile-themed"),
		).toBe("true");
	});

	it("renders Discord 1:1 StyledUsername effects (gummy per-letter, toon dual-layer outline, rainbow) and reverts when kill-switch is OFF", () => {
		const candyGothic = {
			effect: "gummy" as const,
			colors: ["#ff6b6b", "#facc15", "#4ade80", "#60a5fa"],
			font: "unifraktur-maguntia",
			glowIntensity: 1.0,
			speed: 1.0,
			presetId: "candy-gothic",
		};
		const { container, rerender } = render(
			<StyledUsername name="Kyl" style={candyGothic} />,
		);
		expect(container.querySelector("[data-name-style='gummy']")).not.toBeNull();
		expect(container.querySelectorAll(".waluna-ns-gummy-letter").length).toBe(3);

		const sakuraToon = {
			effect: "toon" as const,
			colors: ["#ec4899"],
			font: "cherry-bomb-one",
			speed: 1.0,
		};
		rerender(<StyledUsername name="Kyl" style={sakuraToon} />);
		expect(container.querySelector(".waluna-ns-toon-back")).not.toBeNull();
		expect(container.querySelector(".waluna-ns-toon")).not.toBeNull();

		// Kill-switch OFF immediately strips style and reverts to plain monochromatic text
		updateAppearancePreferences({ profileCustomizations: false });
		rerender(<StyledUsername name="Kyl" style={sakuraToon} />);
		expect(container.querySelector("[data-name-style='none']")).not.toBeNull();
		expect(container.querySelector(".waluna-ns-toon-back")).toBeNull();
		expect(container.textContent).toBe("Kyl");

		// Surprise Me generates a valid style
		const surprise = generateSurpriseNameStyle();
		expect(surprise.effect).not.toBe("none");
		expect(surprise.colors.length).toBeGreaterThanOrEqual(1);
	});
});
