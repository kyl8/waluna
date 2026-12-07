import { describe, expect, it } from "vitest";
import {
	hasLocalizedAnimeField,
	normalizeAnimeData,
	type UnifiedAnime,
} from "@/server/anime-adapter";
import type { AnimeCardData } from "../types/anime-card.types";
import { mergeAnimeCardEnrichment, normalizeAnime } from "./anime-card-utils";

const summary: AnimeCardData = {
	id: 123,
	title: "Catalog title",
	description: "English catalog synopsis",
	genres: ["Action", "Adventure"],
	format: "TV",
	season: "SUMMER",
	episodes: 12,
	image: "catalog-poster",
	banner: "catalog-banner",
	sourceType: "anilist",
};

const localizedDetail = {
	...normalizeAnimeData({
		ok: true,
		data: { id: 123, title: "Título localizado" },
		source: { primary: "anilist", strategy: "detail" },
	}),
	id: 123,
	title: "Título localizado",
	titles: {
		display: "Título localizado",
		portuguese: "Título localizado",
	},
	description: "Sinopse em português.",
	synopsis: "Sinopse em português.",
	coverImage: "localized-poster",
	bannerImage: "localized-banner",
	artwork: {
		poster: "localized-poster",
		fanartNoLogo: "localized-fanart",
		logo: "https://image.tmdb.org/t/p/original/localized-logo.png",
	},
	genres: ["Ação", "Aventura"],
	format: "TV",
	formatLabel: "Série",
	season: "SUMMER",
	seasonLabel: "Verão",
	episodes: 12,
	score: 8.5,
	year: 2026,
	sourceType: "anilist",
	meta: {
		source: "anilist",
		enrichedFrom: ["tmdb"],
		language: "pt-BR",
		translationValidated: true,
		localizedFields: ["title", "synopsis", "genres"],
	},
} satisfies UnifiedAnime;

describe("anime card enrichment", () => {
	it("uses localized detail metadata in the hover preview", () => {
		const enriched = mergeAnimeCardEnrichment(summary, localizedDetail);
		const normalized = normalizeAnime(enriched);

		expect(normalized.title).toBe("Título localizado");
		expect(normalized.description).toBe("Sinopse em português.");
		expect(normalized.genres).toEqual(["Ação", "Aventura"]);
		expect(normalized.formatLabel).toBe("Série");
		expect(normalized.seasonYearLabel).toBe("Verão 2026");
		expect(normalized.episodesLabel).toBe("12 episódios");
		expect(normalized.logo).toBe(
			"https://image.tmdb.org/t/p/original/localized-logo.png",
		);
	});

	it("falls back to English detail text for a missing localized field", () => {
		const detailWithoutLocalizedSynopsis = {
			...localizedDetail,
			description: "English detail synopsis.",
			synopsis: "English detail synopsis.",
			meta: {
				...localizedDetail.meta,
				localizedFields: ["title", "genres"],
			},
		};
		const normalized = normalizeAnime(
			mergeAnimeCardEnrichment(summary, detailWithoutLocalizedSynopsis),
		);

		expect(normalized.title).toBe("Título localizado");
		expect(normalized.description).toBe("English detail synopsis.");
		expect(normalized.genres).toEqual(["Ação", "Aventura"]);
	});

	it("uses English provider metadata when the preferred translation is absent", () => {
		const englishFallback: UnifiedAnime = {
			...localizedDetail,
			title: "English title",
			titles: { display: "English title", english: "English title" },
			description: "English synopsis.",
			synopsis: "English synopsis.",
			genres: ["Action"],
			meta: {
				...localizedDetail.meta,
				enrichedFrom: ["anizip"],
				language: "en",
				translationValidated: false,
				localizedFields: [],
			},
		};
		const normalized = normalizeAnime(
			mergeAnimeCardEnrichment(summary, englishFallback),
		);

		expect(normalized.title).toBe("English title");
		expect(normalized.description).toBe("English synopsis.");
		expect(normalized.genres).toEqual(["Action"]);
	});

	it("only accepts genres explicitly localized by TMDB for the active locale", () => {
		expect(hasLocalizedAnimeField(localizedDetail, "pt-BR", "genres")).toBe(
			true,
		);
		expect(hasLocalizedAnimeField(localizedDetail, "en-US", "genres")).toBe(
			false,
		);
		expect(
			hasLocalizedAnimeField(
				{
					...localizedDetail,
					meta: {
						...localizedDetail.meta,
						localizedFields: ["title", "synopsis"],
					},
				},
				"pt-BR",
				"genres",
			),
		).toBe(false);
	});

	it("ignores detail data belonging to another card", () => {
		expect(
			mergeAnimeCardEnrichment(summary, { ...localizedDetail, id: 456 }),
		).toBe(summary);
	});
});
