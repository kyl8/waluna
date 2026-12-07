import { describe, expect, it } from "vitest";
import type { UnifiedAnimeItem } from "@/server/anime-adapter";
import { isReleasedForHome, selectHomeCarouselAnimes } from "./useHomePage";

function makeAnime(
	overrides: Partial<UnifiedAnimeItem> & {
		id: number;
		title: string;
		countryOfOrigin?: string;
	},
): UnifiedAnimeItem {
	const poster = `https://img.example/poster-${overrides.id}.jpg`;
	const banner = `https://img.example/backdrop-${overrides.id}.jpg`;
	return {
		image: poster,
		coverImage: poster,
		bannerImage: banner,
		banner,
		artwork: {
			coverLarge: poster,
			poster,
			banner,
		},
		description: "Sinopse",
		score: 8.5,
		type: "TV",
		format: "TV",
		genres: ["Action"],
		status: "RELEASING",
		year: 2026,
		rank: 1,
		sourceType: "anilist",
		...overrides,
	};
}

describe("useHomePage hero curation", () => {
	const now = new Date(2026, 4, 15); // 2026-05-15 (Spring 2026)

	it("rejects future-dated titles even if backend stamped RELEASING", () => {
		const futureDonghua = makeAnime({
			id: 1001,
			title: "Unreleased Donghua",
			status: "RELEASING",
			startDate: { year: 2026, month: 8, day: 1 },
			year: 2026,
		});
		const released = makeAnime({
			id: 1002,
			title: "Released Seasonal Anime",
			status: "RELEASING",
			startDate: { year: 2026, month: 4, day: 5 },
			year: 2026,
		});

		expect(isReleasedForHome(futureDonghua, now)).toBe(false);
		expect(isReleasedForHome(released, now)).toBe(true);
	});

	it("prioritizes released seasonal Japanese landscape anime, avoids 1990 movies and Chinese donghua, and never repeats franchises", () => {
		const oldMovie = makeAnime({
			id: 1,
			title: "Chibi Maruko-chan",
			format: "MOVIE",
			type: "MOVIE",
			year: 1990,
			startDate: { year: 1990, month: 12, day: 15 },
			score: 9.5,
			logo: "https://img.example/logo-old.png",
		});
		const chineseUpcoming = makeAnime({
			id: 2,
			title: "Chinese Unreleased Show",
			countryOfOrigin: "CN",
			startDate: { year: 2026, month: 7, day: 1 },
			year: 2026,
		});
		const chineseReleased = makeAnime({
			id: 3,
			title: "Chinese Released Show",
			countryOfOrigin: "CN",
			startDate: { year: 2026, month: 4, day: 2 },
			year: 2026,
		});
		const posterOnly = makeAnime({
			id: 4,
			title: "Poster Only Show",
			banner: "https://img.example/poster-4.jpg",
			bannerImage: "https://img.example/poster-4.jpg",
			artwork: {
				poster: "https://img.example/poster-4.jpg",
				banner: "https://img.example/poster-4.jpg",
			},
			startDate: { year: 2026, month: 4, day: 3 },
		});

		const seasonal = [
			makeAnime({
				id: 10,
				title: "Frieren: Beyond Journey's End",
				logo: "https://img.example/frieren-logo.png",
				startDate: { year: 2026, month: 4, day: 1 },
				score: 9.2,
			}),
			// Same franchise (Season 2) should not occupy a second carousel slot
			makeAnime({
				id: 11,
				title: "Frieren: Beyond Journey's End Season 2",
				startDate: { year: 2026, month: 4, day: 2 },
				score: 9.1,
			}),
			makeAnime({
				id: 12,
				title: "Witch Hat Atelier",
				startDate: { year: 2026, month: 4, day: 4 },
				score: 8.9,
			}),
			makeAnime({
				id: 13,
				title: "Sakamoto Days",
				startDate: { year: 2026, month: 4, day: 6 },
				score: 8.6,
			}),
			makeAnime({
				id: 14,
				title: "Dandadan",
				startDate: { year: 2026, month: 4, day: 7 },
				score: 8.8,
			}),
			makeAnime({
				id: 15,
				title: "Blue Box",
				startDate: { year: 2026, month: 4, day: 8 },
				score: 8.4,
			}),
			makeAnime({
				id: 16,
				title: "Medalist",
				startDate: { year: 2026, month: 4, day: 9 },
				score: 8.5,
			}),
			chineseUpcoming,
			chineseReleased,
			posterOnly,
		];

		const trending = [oldMovie, ...seasonal.slice(0, 2)];

		const picked = selectHomeCarouselAnimes(trending, seasonal, 42, now);
		const ids = picked.map((item) => item.id);

		// Fills all 6 slots even though only 1 seasonal anime has a logo
		expect(picked).toHaveLength(6);
		// #1 top seasonal highlight is pinned first
		expect(picked[0]?.id).toBe(10);
		// No 1990 movie, no Chinese shows, no poster-only, no franchise duplicate (11)
		expect(ids).not.toContain(1);
		expect(ids).not.toContain(2);
		expect(ids).not.toContain(3);
		expect(ids).not.toContain(4);
		expect(ids).not.toContain(11);
		expect(new Set(ids).size).toBe(6);
	});
});
