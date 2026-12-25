import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeAnimeData } from "@/server/anime-adapter";
import { AboutAnime } from "./AboutAnime";

const mockGetStudioDetails = vi.fn();

vi.mock("@/server/anime", async () => {
	const actual =
		await vi.importActual<typeof import("@/server/anime")>("@/server/anime");
	return {
		...actual,
		getStudioDetailsFn: (...args: unknown[]) => mockGetStudioDetails(...args),
	};
});

afterEach(() => {
	cleanup();
	mockGetStudioDetails.mockReset();
});

describe("AboutAnime", () => {
	it("shows Japanese, Romaji and English title variants", () => {
		const anime = normalizeAnimeData({
			ok: true,
			source: { primary: "anilist", strategy: "detail" },
			data: {
				id: 5114,
				title: "Fullmetal Alchemist: Brotherhood",
				titles: {
					display: "Fullmetal Alchemist: Brotherhood",
					native: "鋼の錬金術師 FULLMETAL ALCHEMIST",
					romaji: "Hagane no Renkinjutsushi: Fullmetal Alchemist",
					english: "Fullmetal Alchemist: Brotherhood",
				},
				format: "TV",
			},
		});

		render(<AboutAnime anime={anime} />);

		expect(screen.getByText("Japonês")).toBeTruthy();
		expect(screen.getByText("鋼の錬金術師 FULLMETAL ALCHEMIST")).toBeTruthy();
		expect(screen.getByText("Romaji")).toBeTruthy();
		expect(
			screen.getByText("Hagane no Renkinjutsushi: Fullmetal Alchemist"),
		).toBeTruthy();
		expect(screen.getByText("Inglês")).toBeTruthy();
		expect(screen.getByText("Fullmetal Alchemist: Brotherhood")).toBeTruthy();
	});

	it("translates source material with AniList link and filters/translates genres", () => {
		const anime = normalizeAnimeData({
			ok: true,
			source: { primary: "anilist", strategy: "detail" },
			data: {
				id: 154587,
				title: "Frieren",
				format: "TV",
				sourceMaterial: "MANGA",
				sourceUrl: "https://anilist.co/manga/118586",
				sourceTitle: "Sousou no Frieren",
				genres: ["Animação", "Action & Adventure", "Drama", "Sci-Fi & Fantasy"],
			} as never,
		});

		render(<AboutAnime anime={anime} />);

		const sourceLink = screen.getByRole("link", { name: "Mangá" });
		expect(sourceLink.getAttribute("href")).toBe(
			"https://anilist.co/manga/118586",
		);
		expect(
			screen.getByText("Ação · Aventura · Drama · Ficção Científica · Fantasia"),
		).toBeTruthy();
		expect(screen.queryByText(/Animação/i)).toBeNull();
	});

	it("shows studio hover preview and opens studio modal on click", async () => {
		mockGetStudioDetails.mockResolvedValue({
			id: 7,
			name: "J.C.STAFF",
			isAnimationStudio: true,
			works: [
				{ id: 1, title: "Toradora!", cover: "https://cdn.example.com/t.jpg" },
			],
		});
		const onSelectStudio = vi.fn();
		const anime = normalizeAnimeData({
			ok: true,
			source: { primary: "anilist", strategy: "detail" },
			data: {
				id: 100,
				title: "Sample",
				format: "TV",
				studios: [{ id: 7, name: "J.C.STAFF", isMain: true }],
			},
		});
		const client = new QueryClient({
			defaultOptions: { queries: { retry: false } },
		});

		render(
			<QueryClientProvider client={client}>
				<AboutAnime anime={anime} onSelectStudio={onSelectStudio} />
			</QueryClientProvider>,
		);

		const studioBtn = screen.getByRole("button", { name: "J.C.STAFF" });
		fireEvent.mouseEnter(studioBtn);

		await waitFor(() => {
			const preview = document.querySelector('[data-entity-preview="studio"]');
			expect(preview?.textContent).toContain("J.C.STAFF");
		});

		fireEvent.click(studioBtn);
		expect(onSelectStudio).toHaveBeenCalledWith({
			id: 7,
			name: "J.C.STAFF",
			logo: undefined,
		});
	});
});
