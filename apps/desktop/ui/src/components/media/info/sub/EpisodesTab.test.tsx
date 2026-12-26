import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { InfoEpisode } from "../types/info.types";
import { formatEpisodeAirDate, formatEpisodeDuration } from "./EpisodeCard";
import { EpisodesTab } from "./EpisodesTab";

describe("EpisodesTab", () => {
	it("renders range jump selector and jumps straight to episode 300", () => {
		const episodes: InfoEpisode[] = Array.from({ length: 320 }, (_, idx) => ({
			id: `ep-${idx + 1}`,
			number: idx + 1,
			numberDisplay: String(idx + 1),
			title: `Episódio ${idx + 1}`,
			image: "",
			description: "",
			summary: "",
			airDate: "",
			duration: "",
			isSpecial: false,
			seasonNumber: 1,
		}));
		const setCurrentPage = vi.fn();

		const { rerender } = render(<EpisodesTab loading />);

		rerender(
			<EpisodesTab
				loading={false}
				episodes={episodes}
				selectedSeason={1}
				getThumbnail={async () => null}
				onPlay={() => {}}
				sortOrder="oldest"
				itemsPerPage="24"
				currentPage={1}
				setCurrentPage={setCurrentPage}
			/>,
		);

		const input = screen.getByLabelText("Ir para o episódio número");
		fireEvent.change(input, { target: { value: "300" } });
		fireEvent.submit(input.closest("form")!);

		// 0-indexed ep 300 is index 299 -> Math.floor(299 / 24) + 1 = 13
		expect(setCurrentPage).toHaveBeenCalledWith(13);
	});

	it("marks episodes 1..3 as watched when currentEpisode is 4", () => {
		const episodes: InfoEpisode[] = Array.from({ length: 6 }, (_, idx) => ({
			id: `ep-${idx + 1}`,
			number: idx + 1,
			numberDisplay: String(idx + 1),
			title: `Episódio ${idx + 1}`,
			image: "",
			description: "",
			summary: "",
			airDate: "",
			duration: "",
			isSpecial: false,
			seasonNumber: 1,
		}));

		const { container } = render(
			<EpisodesTab
				loading={false}
				episodes={episodes}
				libraryEntry={{
					anilistId: 100,
					title: "Teste",
					poster: "",
					progress: {
						watchedEpisodes: [],
						currentEpisode: 4,
						completed: false,
						started: true,
					},
					episodesWatched: 0,
					currentEpisode: 4,
					lastPositionMs: 360_000,
					durationMs: 1_440_000,
					status: "watching",
					favorite: false,
					updatedAt: Date.now(),
					createdAt: Date.now(),
				}}
				selectedSeason={1}
				getThumbnail={async () => null}
				onPlay={() => {}}
				sortOrder="oldest"
				itemsPerPage="24"
				currentPage={1}
				setCurrentPage={() => {}}
			/>,
		);

		for (const epNum of [1, 2, 3]) {
			const el = container.querySelector(`[data-episode-number="${epNum}"]`);
			expect(el?.getAttribute("data-watched")).toBe("true");
		}
		const ep4 = container.querySelector('[data-episode-number="4"]');
		expect(ep4?.getAttribute("data-watched")).toBeNull();
	});

	it("formats episode air date and duration cleanly for Waluna cards", () => {
		expect(formatEpisodeAirDate("2026-10-05", "pt-BR")).toBe("05 out 2026");
		expect(formatEpisodeAirDate("2026-10-05", "en-US")).toBe("Oct 05, 2026");
		expect(formatEpisodeDuration("12M")).toBe("12 min");
		expect(formatEpisodeDuration("24m")).toBe("24 min");
		expect(formatEpisodeDuration("1h 05m")).toBe("1h 05m");
	});
});
