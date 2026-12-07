import { describe, expect, it } from "vitest";
import type { UnifiedAnime, UnifiedAnimeItem } from "@/server/anime-adapter";
import { mergeHeroEnrichment, resolveHeroContent } from "./carousel";

const summary = {
	id: 123,
	title: "Summary title",
	image: "summary-poster",
	banner: "summary-banner",
	description: "Summary description",
	score: 7,
	type: "TV",
	genres: ["Comedy"],
	year: 2026,
	rank: 1,
	sourceType: "anilist",
	artwork: {
		poster: "summary-poster",
		banner: "summary-banner",
	},
} as UnifiedAnimeItem;

const detail = {
	id: 123,
	title: "Localized title",
	description: "Enriched description",
	synopsis: "Sinopse brasileira",
	coverImage: "enriched-poster",
	bannerImage: "enriched-banner",
	fanartLogoless: "enriched-fanart",
	logo: "enriched-logo",
	artwork: {
		poster: "enriched-poster",
		fanartNoLogo: "enriched-fanart",
		logo: "enriched-logo",
	},
	score: 8.5,
	status: "RELEASING",
	format: "TV",
	year: 2026,
	season: "SUMMER",
	genres: ["Romance", "Slice of Life"],
	formatLabel: "Série",
	seasonLabel: "Verão",
	sourceType: "anilist",
} as UnifiedAnime;

describe("mergeHeroEnrichment", () => {
	it("restores enriched hero artwork without replacing the catalog row", () => {
		const result = mergeHeroEnrichment(summary, detail);

		expect(result).not.toBe(summary);
		expect(result.title).toBe("Localized title");
		expect(result.image).toBe("enriched-poster");
		expect(result.banner).toBe("enriched-fanart");
		expect(result.logo).toBe("enriched-logo");
		expect(result.artwork?.logo).toBe("enriched-logo");
		expect(result.description).toBe("Sinopse brasileira");
		expect(result.synopsis).toBe("Sinopse brasileira");
		expect(result.genres).toEqual(["Romance", "Slice of Life"]);
		expect(result.formatLabel).toBe("Série");
		expect(result.seasonLabel).toBe("Verão");
	});

	it("ignores a stale detail response for another slide", () => {
		const result = mergeHeroEnrichment(summary, { ...detail, id: 456 });

		expect(result).toBe(summary);
	});

	it("does not expose catalog content before the enriched detail is ready", () => {
		expect(resolveHeroContent(summary, null)).toBeNull();
		expect(resolveHeroContent(summary, { ...detail, id: 456 })).toBeNull();
		expect(resolveHeroContent(summary, detail)?.banner).toBe("enriched-fanart");
	});
});
