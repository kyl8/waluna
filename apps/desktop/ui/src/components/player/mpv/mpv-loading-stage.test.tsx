import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MpvLoadingIndicator, MpvLoadingStage } from "./mpv-loading-stage";

afterEach(cleanup);

it("shows the static mascot until custom artwork is available", () => {
	const { container, rerender } = render(<MpvLoadingIndicator />);
	const image = container.querySelector("img");
	expect(image?.getAttribute("src")).toBe("/brand/loading.webp");

	rerender(<MpvLoadingIndicator imageSrc="/loading/my-art.gif" />);
	expect(image?.getAttribute("src")).toBe("/loading/my-art.gif");
	expect(
		container
			.querySelector('source[media="(prefers-reduced-motion: reduce)"]')
			?.getAttribute("srcset"),
	).toBe("/brand/loading.webp");
});

it("falls back to the mascot and then to a spinner after image errors", () => {
	const { container } = render(
		<MpvLoadingIndicator imageSrc="/loading/missing.gif" />,
	);
	const image = container.querySelector("img");
	if (!image) throw new Error("Expected selected loading artwork");
	fireEvent.error(image);
	expect(image.getAttribute("src")).toBe("/brand/loading.webp");
	fireEvent.error(image);
	expect(container.querySelector("img")).toBeNull();
	expect(container.querySelector("svg")).toBeTruthy();
});

it("shows the anime clear logo while the player is starting", () => {
	render(
		<MpvLoadingStage
			title="Mushishi"
			logo="https://assets.fanart.tv/fanart/tv/1/clearlogo/mushishi.png"
			episodeTitle="Episódio 1 • O Assento Verde"
		/>,
	);

	const overlay = document.querySelector(".waluna-paused-title");
	expect(overlay?.getAttribute("data-visible")).toBe("true");
	expect(screen.getByRole("img", { name: "Mushishi" })).toBeTruthy();
	expect(screen.getByText("Episódio 1 • O Assento Verde")).toBeTruthy();
	expect(screen.getByText("Carregando vídeo…")).toBeTruthy();
});

it("renders the branded continue-watching screen with the resume actions", () => {
	const onResume = vi.fn();
	const onStartOver = vi.fn();
	render(
		<MpvLoadingStage
			title="Mushishi"
			logo="https://assets.fanart.tv/fanart/tv/1/clearlogo/mushishi.png"
			episodeTitle="Episódio 1 • O Assento Verde"
			poster="https://images.example/mushishi-ep1.jpg"
			backdrop="https://images.example/mushishi-banner.jpg"
			resumePrompt={{ timeLabel: "2:16", onResume, onStartOver }}
		/>,
	);

	expect(screen.getByRole("img", { name: "Waluna" })).toBeTruthy();
	expect(screen.getByRole("heading", { name: "Mushishi" })).toBeTruthy();
	expect(screen.getByText("Episódio 1 • O Assento Verde")).toBeTruthy();
	expect(screen.getByText("2:16")).toBeTruthy();
	expect(document.activeElement).toBe(
		screen.getByRole("button", { name: "Continuar de onde parei" }),
	);

	fireEvent.click(
		screen.getByRole("button", { name: "Continuar de onde parei" }),
	);
	expect(onResume).toHaveBeenCalledTimes(1);

	fireEvent.click(screen.getByRole("button", { name: "Do começo" }));
	expect(onStartOver).toHaveBeenCalledTimes(1);
});
