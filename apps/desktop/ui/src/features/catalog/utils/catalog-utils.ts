import { normalizeAnimeList } from "@/server/anime-adapter";
import { fallbackGenres } from "../constants/catalog.constants";

export function extractSortedGenres(genresData: unknown) {
	const rawList = readGenreList(genresData);
	if (rawList.length === 0) return fallbackGenres;

	return Array.from(
		new Set(
			rawList
				.map((genre) => {
					if (typeof genre === "string") return genre;
					if (
						genre &&
						typeof genre === "object" &&
						"name" in genre &&
						typeof genre.name === "string"
					) {
						return genre.name;
					}
					return null;
				})
				.filter(
					(genre): genre is string =>
						typeof genre === "string" && genre.length > 0,
				),
		),
	).sort((a, b) => a.localeCompare(b));
}

export interface CatalogTag {
	name: string;
	category: string;
	description?: string;
}

/** Read non-adult MediaTagCollection entries from the genres payload, sorted. */
export function extractTags(genresData: unknown): CatalogTag[] {
	const raw = readTagList(genresData);
	const tags: CatalogTag[] = [];
	for (const entry of raw) {
		if (!entry || typeof entry !== "object") continue;
		const obj = entry as Record<string, unknown>;
		if (obj.isAdult === true) continue;
		const name = typeof obj.name === "string" ? obj.name : "";
		if (!name) continue;
		const category = typeof obj.category === "string" ? obj.category : "Outros";
		const description =
			typeof obj.description === "string" && obj.description.trim()
				? obj.description.trim()
				: undefined;
		tags.push({ name, category, description });
	}
	return tags.sort((a, b) => a.name.localeCompare(b.name));
}

export function normalizeUniqueAnime(rawAnimes: unknown[]) {
	if (!rawAnimes.length) return [];
	const normalized = normalizeAnimeList({ data: rawAnimes } as never);
	const unique: typeof normalized = [];
	const seenIds = new Set<string | number>();

	for (const item of normalized) {
		if (seenIds.has(item.id)) continue;
		seenIds.add(item.id);
		unique.push(item);
	}

	return unique;
}

export function buildKnownPages(
	current: number,
	hasMore: boolean,
): (number | "...")[] {
	const first = Math.max(1, current - 2);
	const last = current + (hasMore ? 1 : 0);
	const pages: (number | "...")[] = [];
	if (first > 1) {
		pages.push(1);
		if (first > 2) pages.push("...");
	}
	for (let page = first; page <= last; page += 1) pages.push(page);
	return pages;
}

function readGenreList(genresData: unknown): unknown[] {
	if (!genresData || typeof genresData !== "object") return [];
	if ("data" in genresData) {
		const data = genresData.data;
		if (
			data &&
			typeof data === "object" &&
			"genres" in data &&
			Array.isArray(data.genres)
		)
			return data.genres;
		if (Array.isArray(data)) return data;
	}
	if ("genres" in genresData && Array.isArray(genresData.genres))
		return genresData.genres;
	return [];
}

function readTagList(genresData: unknown): unknown[] {
	if (!genresData || typeof genresData !== "object") return [];
	if ("data" in genresData) {
		const data = (genresData as { data?: unknown }).data;
		if (
			data &&
			typeof data === "object" &&
			"tags" in data &&
			Array.isArray((data as { tags?: unknown }).tags)
		) {
			return (data as { tags: unknown[] }).tags;
		}
	}
	if (
		"tags" in genresData &&
		Array.isArray((genresData as { tags?: unknown }).tags)
	) {
		return (genresData as { tags: unknown[] }).tags;
	}
	return [];
}
