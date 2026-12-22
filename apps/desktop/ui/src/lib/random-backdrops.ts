import {
	type Anime,
	getAllTimePopularAnimeFn,
	getAnimeDetailsFn,
	getPopularThisSeasonFn,
	getTrendingNowFn,
} from "@/server/anime";
import {
	normalizeAnimeList,
	type UnifiedAnimeItem,
} from "@/server/anime-adapter";

let cachedPool: string[] | null = null;
let inflightPool: Promise<string[]> | null = null;

/** Returns the already-fetched shuffled backdrop pool synchronously (empty if not warmed yet). */
export function getCachedAnimeBackdrops(): string[] {
	return cachedPool && cachedPool.length > 0 ? cachedPool : [];
}

/**
 * Rejects ultra-wide AniList banner strips (1900x400, 4.75:1) and portrait covers,
 * keeping only true widescreen 16:9 HD fanart/backdrops that fit full-viewport cleanly.
 */
export function isHdBackdropUrl(url: string | null | undefined): url is string {
	if (!url || typeof url !== "string") return false;
	const lower = url.toLowerCase();
	if (!lower.startsWith("http")) return false;
	if (lower.includes("/media/anime/banner/")) return false;
	if (lower.includes("/media/anime/cover/")) return false;
	return (
		lower.includes("image.tmdb.org") ||
		lower.includes("thetvdb.com") ||
		lower.includes("fanart.tv") ||
		lower.includes("backdrop") ||
		lower.includes("fanart")
	);
}

/** Pick a true 16:9 HD fanart URL from a normalized anime list item, if present. */
export function pickHdBackdrop(anime: UnifiedAnimeItem): string | null {
	const candidates = [
		anime.fanartLogoless,
		anime.artwork?.fanartNoLogo2,
		anime.artwork?.fanartNoLogo,
		anime.artwork?.fanart,
		anime.artwork?.banner,
		anime.bannerImage,
		anime.banner,
	];
	for (const url of candidates) {
		if (isHdBackdropUrl(url)) return url;
	}
	return null;
}

/** Pick a true 16:9 HD fanart URL from a full enriched Anime detail response. */
export function pickHdBackdropFromDetails(
	anime: Anime | undefined,
): string | null {
	if (!anime) return null;
	const candidates = [
		anime.artwork?.fanartNoLogo2,
		anime.artwork?.fanartNoLogo,
		anime.artwork?.fanart,
		anime.artwork?.banner,
		anime.bannerImage,
	];
	for (const url of candidates) {
		if (isHdBackdropUrl(url)) return url;
	}
	return null;
}

export function shuffleArray<T>(input: readonly T[]): T[] {
	const arr = [...input];
	for (let i = arr.length - 1; i > 0; i -= 1) {
		const j = Math.floor(Math.random() * (i + 1));
		[arr[i], arr[j]] = [arr[j], arr[i]];
	}
	return arr;
}

export function extractHdBackdrops(
	items: readonly UnifiedAnimeItem[],
): string[] {
	const set = new Set<string>();
	for (const item of items) {
		const url = pickHdBackdrop(item);
		if (url) set.add(url);
	}
	return shuffleArray([...set]);
}

/**
 * Fetches a diverse pool of true 16:9 HD anime fanart backdrops (same crisp artwork
 * used by LibraryHero), enriching a random batch of popular/trending animes if the
 * list summaries only have narrow AniList banner strips.
 */
export async function getRandomAnimeBackdrops(): Promise<string[]> {
	if (cachedPool && cachedPool.length > 0) {
		return shuffleArray(cachedPool);
	}

	if (!inflightPool) {
		inflightPool = Promise.allSettled([
			getTrendingNowFn(),
			getPopularThisSeasonFn(),
			getAllTimePopularAnimeFn(),
		])
			.then(async (results) => {
				const mergedById = new Map<string, UnifiedAnimeItem>();
				for (const res of results) {
					if (res.status !== "fulfilled" || !res.value?.data) continue;
					const list = normalizeAnimeList({
						data: res.value.data,
						ok: true,
						source: res.value.source,
					});
					for (const item of list) {
						const key = String(item.id);
						if (!mergedById.has(key)) mergedById.set(key, item);
					}
				}

				const allItems = [...mergedById.values()];
				const hdUrls = new Set<string>(extractHdBackdrops(allItems));

				// Enrich a random sample to guarantee rich 16:9 1080p fanart (never narrow banner strips)
				if (hdUrls.size < 10 && allItems.length > 0) {
					const sample = shuffleArray(allItems).slice(0, 12);
					const enriched = await Promise.allSettled(
						sample.map((item) =>
							getAnimeDetailsFn({
								data: {
									id: String(item.id),
									source: item.sourceType || "anilist",
								},
							}),
						),
					);
					for (const res of enriched) {
						if (res.status !== "fulfilled") continue;
						const url = pickHdBackdropFromDetails(res.value?.data);
						if (url) hdUrls.add(url);
					}
				}

				const pool = shuffleArray([...hdUrls]);
				if (pool.length > 0) cachedPool = pool;
				return pool;
			})
			.catch(() => [])
			.finally(() => {
				inflightPool = null;
			});
	}

	const pool = await inflightPool;
	return shuffleArray(pool);
}
