import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PreviewMedia } from "./PreviewMedia";

afterEach(cleanup);

describe("PreviewMedia localized loading", () => {
	it("does not expose AniList media before localized metadata is ready", () => {
		const onClose = vi.fn();
		const { container } = render(
			<PreviewMedia
				title="metadados localizados"
				image="anilist-image"
				trailerId="anilist-trailer"
				loading
				onClose={onClose}
			/>,
		);

		expect(screen.getByLabelText("Carregando mídia localizada")).toBeTruthy();
		expect(container.querySelector("img")).toBeNull();
		expect(container.querySelector("iframe")).toBeNull();
		fireEvent.click(
			screen.getByRole("button", {
				name: "Fechar prévia de metadados localizados",
			}),
		);
		expect(onClose).toHaveBeenCalledOnce();
	});

	it("renders clean unobstructed media without overlaying logos on top", () => {
		const { container } = render(
			<PreviewMedia
				title="Anime limpo"
				image="https://image.tmdb.org/t/p/original/anime-backdrop.jpg"
				onClose={vi.fn()}
			/>,
		);

		expect(screen.queryByRole("heading")).toBeNull();
		const images = container.querySelectorAll("img");
		expect(images).toHaveLength(1);
		expect(decodeURIComponent(images[0]?.getAttribute("src") ?? "")).toContain(
			"anime-backdrop.jpg",
		);
	});
});
