import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { NormalizedAnimeCardData } from "../types/anime-card.types";
import { PreviewBody } from "./PreviewBody";

afterEach(cleanup);

const normalized: NormalizedAnimeCardData = {
	id: "123",
	title: "Chainsmoker Cat",
	cover: "",
	banner: "",
	yearLabel: "2026",
	formatLabel: "Série",
	episodesLabel: "12 episódios",
	seasonYearLabel: "Verão 2026",
	scoreLabel: "67%",
	description: "A synopsis that should stay hidden in hover preview",
	genres: ["Animação", "Comédia", "Slice of Life"],
};

describe("PreviewBody", () => {
	it("shows the anime title, numeric meta, and genre icons without text labels or synopsis", () => {
		render(
			<PreviewBody
				anime={{ id: normalized.id, title: normalized.title }}
				normalized={normalized}
				canUseLibrary={false}
				isFavorite={false}
				isPlanned={false}
				libraryPending={false}
				onWatch={vi.fn()}
				onToggleLiked={vi.fn()}
				onToggleSaved={vi.fn()}
			/>,
		);

		expect(
			screen.getByRole("heading", { name: "Chainsmoker Cat" }),
		).toBeTruthy();
		expect(screen.getByTitle("Nota 67%")).toBeTruthy();
		expect(screen.getByText("2026")).toBeTruthy();
		expect(screen.queryByText("12 eps")).toBeNull();
		expect(screen.getByRole("img", { name: "Comédia" })).toBeTruthy();
		expect(screen.getByRole("img", { name: "Cotidiano" })).toBeTruthy();
		expect(screen.queryByText("Comédia")).toBeNull();
		expect(screen.queryByText("Cotidiano")).toBeNull();
		expect(
			screen.getByRole("button", { name: "Assistir Chainsmoker Cat agora" }),
		).toBeTruthy();
		expect(screen.queryByText(normalized.description)).toBeNull();
		expect(screen.queryByText("Série")).toBeNull();
		expect(screen.queryByText("Verão 2026")).toBeNull();
		expect(screen.queryByRole("img", { name: /Animação/ })).toBeNull();
	});

	it("ignores animation and limits the preview to three genre icons", () => {
		render(
			<PreviewBody
				anime={{ id: normalized.id, title: normalized.title }}
				normalized={{
					...normalized,
					genres: [
						"Animation",
						"Sci-Fi & Fantasy",
						"Action & Adventure",
						"Drama",
						"Music",
					],
				}}
				canUseLibrary={false}
				isFavorite={false}
				isPlanned={false}
				libraryPending={false}
				onWatch={vi.fn()}
				onToggleLiked={vi.fn()}
				onToggleSaved={vi.fn()}
			/>,
		);

		expect(screen.getByRole("img", { name: "Ficção Científica" })).toBeTruthy();
		expect(screen.getByRole("img", { name: "Fantasia" })).toBeTruthy();
		expect(screen.getByRole("img", { name: "Ação" })).toBeTruthy();
		expect(screen.queryByText("Ficção Científica")).toBeNull();
		expect(screen.queryByText("Ação")).toBeNull();
		expect(screen.queryByRole("img", { name: /Animation/ })).toBeNull();
		expect(screen.getAllByRole("img")).toHaveLength(3);
		expect(screen.queryByRole("img", { name: "Música" })).toBeNull();
	});
});
