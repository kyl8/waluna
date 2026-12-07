import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { InfoAnime } from "../types/info.types";
import { InfoHero } from "./InfoHero";

afterEach(cleanup);

describe("InfoHero metadata", () => {
	it("presents score and episode count as compact icon-led metrics", () => {
		const anime = {
			title: "Anime de teste",
			titles: { display: "Anime de teste" },
			artwork: {},
			score: 87,
			episodes: 24,
			season: "FALL",
			seasonLabel: "Outono",
			year: 2020,
		} as InfoAnime;

		render(
			<InfoHero
				anime={anime}
				canPlay={false}
				episodeCount={0}
				heroBackgroundImage=""
				trailerPreviewsEnabled={false}
				isFavorite={false}
				isPlanned={false}
				libraryPending={false}
				onAddToPlanned={vi.fn()}
				onOpenSynopsis={vi.fn()}
				onPlay={vi.fn()}
				onToggleFavorite={vi.fn()}
			/>,
		);

		expect(screen.getByText("Nota 87%.")).toBeTruthy();
		expect(screen.getByText("24 episódios.")).toBeTruthy();
		expect(screen.getByText("Outono, 2020")).toBeTruthy();
	});
});
