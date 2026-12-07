import { useMemo } from "react";
import { useContinueWatching } from "@/hooks/useLibrary";
import { usePopularSeason, useTrending } from "@/hooks/useTrending";
import { resolveClearLogo } from "@/lib/artwork";
import type { UnifiedAnimeItem } from "@/server/anime-adapter";
import {
	createExclusionSets,
	filterUniqueHomeItems,
	getHomeTitleKey,
} from "../utils/home-dedup";

const HOME_ROW_LIMIT = 18;
const HOME_CAROUSEL_LIMIT = 6;
const HOME_CAROUSEL_POOL_LIMIT = 30;
const HOME_CAROUSEL_QUALITY_POOL = HOME_CAROUSEL_LIMIT * 2;
const HOME_CAROUSEL_ROTATION_MS = 1000 * 60 * 60 * 6;
const HERO_RECENCY_YEARS = 2;
const FRANCHISE_SUFFIX_PATTERN =
	/\b(?:season|temporada|part|parte|cour|s)\s*\d+\b|\b\d+(?:st|nd|rd|th)\s+season\b|\b(?:ii|iii|iv|v)\b$/gi;

export function useHomePage() {
	const trending = useTrending();
	const season = usePopularSeason();
	const { data: continueWatching = [] } = useContinueWatching();

	const seasonPool = useMemo(
		() => getReleasedHomePool(Array.isArray(season.data) ? season.data : []),
		[season.data],
	);

	const trendingPool = useMemo(
		() =>
			getReleasedHomePool(Array.isArray(trending.data) ? trending.data : []),
		[trending.data],
	);

	const seasonAnimes = useMemo(
		() =>
			filterUniqueHomeItems(seasonPool, new Set(), new Set(), HOME_ROW_LIMIT),
		[seasonPool],
	);

	const trendingAnimes = useMemo(() => {
		const seasonExclusions = createExclusionSets(seasonAnimes);
		const deduped = filterUniqueHomeItems(
			trendingPool,
			seasonExclusions.ids,
			seasonExclusions.titles,
			HOME_ROW_LIMIT,
		);
		return deduped.length >= 6
			? deduped
			: filterUniqueHomeItems(
					trendingPool,
					new Set(),
					new Set(),
					HOME_ROW_LIMIT,
				);
	}, [seasonAnimes, trendingPool]);

	const carouselSeed = getHomeCarouselSeed();
	const carouselAnimes = useMemo(() => {
		if (trending.isLoading || season.isLoading) return [];
		return selectHomeCarouselAnimes(trendingPool, seasonPool, carouselSeed);
	}, [
		carouselSeed,
		season.isLoading,
		seasonPool,
		trending.isLoading,
		trendingPool,
	]);

	return {
		carouselAnimes,
		continueWatching,
		seasonAnimes,
		seasonIsError: season.isError,
		seasonIsLoading: season.isLoading,
		trendingAnimes,
		trendingIsError: trending.isError,
		trendingIsLoading: trending.isLoading,
	};
}

export function selectHomeCarouselAnimes(
	trending: UnifiedAnimeItem[],
	season: UnifiedAnimeItem[],
	seed: number,
	now: Date = new Date(),
) {
	const seasonRanks = new Map<string, number>();
	season.forEach((item, index) => {
		const id = String(item.id);
		if (!seasonRanks.has(id)) seasonRanks.set(id, index);
	});
	const trendingRanks = new Map<string, number>();
	trending.forEach((item, index) => {
		const id = String(item.id);
		if (!trendingRanks.has(id)) trendingRanks.set(id, index);
	});
	const currentYear = now.getFullYear();

	// Prioritize current-season highlights first, then trending; dedupe by ID,
	// normalized title, and franchise base so the carousel never repeats shows.
	const combined = dedupeCarouselCandidates(
		[...season, ...trending].filter((anime) => isReleasedForHome(anime, now)),
	);

	const japanesePool = combined.filter(isJapaneseOrUnknownOrigin);
	const curatedPool = japanesePool.length > 0 ? japanesePool : combined;

	const scoreCandidate = (anime: UnifiedAnimeItem) => {
		const id = String(anime.id);
		return heroVisualScore(
			anime,
			seasonRanks.get(id),
			trendingRanks.get(id),
			currentYear,
		);
	};

	const tiers: UnifiedAnimeItem[][] = [
		// Tier 1: Seasonal / current-year Japanese anime with real landscape art
		curatedPool.filter(
			(anime) =>
				hasLandscapeHeroVisual(anime) &&
				isRecentHeroRelease(anime, currentYear) &&
				(seasonRanks.has(String(anime.id)) ||
					getAnimeYear(anime) === currentYear),
		),
		// Tier 2: Recent Japanese anime (last ~2 years) with real landscape art
		curatedPool.filter(
			(anime) =>
				hasLandscapeHeroVisual(anime) &&
				isRecentHeroRelease(anime, currentYear),
		),
		// Tier 3: Any Japanese anime with real landscape art
		curatedPool.filter(hasLandscapeHeroVisual),
		// Tier 4: Fallback to any released candidate
		curatedPool,
	];

	const ranked: UnifiedAnimeItem[] = [];
	const pickedIds = new Set<string>();
	const pickedTitles = new Set<string>();

	for (const tier of tiers) {
		const sorted = [...tier].sort(
			(a, b) => scoreCandidate(b) - scoreCandidate(a),
		);
		for (const item of sorted) {
			const idKey = String(item.id);
			const franchiseKey = getFranchiseTitleKey(item);
			if (pickedIds.has(idKey)) continue;
			if (franchiseKey && pickedTitles.has(franchiseKey)) continue;
			pickedIds.add(idKey);
			if (franchiseKey) pickedTitles.add(franchiseKey);
			ranked.push(item);
			if (ranked.length >= HOME_CAROUSEL_QUALITY_POOL) break;
		}
		// Never dilute higher-quality tiers (e.g. current-season landscape hits)
		// with older/fallback tiers once we already have enough slides for the carousel.
		if (ranked.length >= HOME_CAROUSEL_LIMIT) break;
	}

	if (ranked.length <= HOME_CAROUSEL_LIMIT) {
		return ranked;
	}

	// Pin the #1 seasonal highlight first, then rotate remaining top candidates
	// every 6h so the carousel stays fresh without repeating titles.
	const [topHighlight, ...others] = ranked;
	return [topHighlight, ...seededOrder(others, seed)].slice(
		0,
		HOME_CAROUSEL_LIMIT,
	);
}

function getReleasedHomePool(items: UnifiedAnimeItem[], now: Date = new Date()) {
	return items
		.filter((anime) => isReleasedForHome(anime, now))
		.slice(0, HOME_CAROUSEL_POOL_LIMIT);
}

export function isReleasedForHome(
	anime: UnifiedAnimeItem,
	now: Date = new Date(),
) {
	const statusText = normalizeToken(
		[anime.status, anime.statusLabel].filter(Boolean).join(" "),
	);
	if (isUpcomingStatus(statusText)) return false;

	// Check concrete release dates BEFORE trusting status labels (some listing
	// endpoints tag upcoming seasonal titles as RELEASING).
	const startTime = getStartDateTime(anime.startDate);
	if (startTime !== null && startTime >= startOfTomorrow(now).getTime()) {
		return false;
	}

	const year = getAnimeYear(anime);
	if (year !== null) {
		const currentYear = now.getFullYear();
		if (year > currentYear) return false;
		if (year < currentYear) return true;
	}

	const seasonStartMonth = getSeasonStartMonth(anime.season);
	if (
		seasonStartMonth !== null &&
		year === now.getFullYear() &&
		now.getMonth() + 1 < seasonStartMonth
	) {
		return false;
	}

	if (isReleasedStatus(statusText)) return true;

	return true;
}

function isUpcomingStatus(statusText: string) {
	return (
		statusText.includes("NOT_YET_RELEASED") ||
		statusText.includes("NOT YET RELEASED") ||
		statusText.includes("UPCOMING") ||
		statusText.includes("EM BREVE")
	);
}

function isReleasedStatus(statusText: string) {
	return (
		statusText.includes("RELEASING") ||
		statusText.includes("FINISHED") ||
		statusText.includes("COMPLETE") ||
		statusText.includes("COMPLETED") ||
		statusText.includes("AIRING") ||
		statusText.includes("EM LANCAMENTO") ||
		statusText.includes("COMPLETO")
	);
}

function isJapaneseOrUnknownOrigin(anime: UnifiedAnimeItem) {
	const country = (
		anime as UnifiedAnimeItem & { countryOfOrigin?: string }
	).countryOfOrigin
		?.trim()
		.toUpperCase();
	return !country || country === "JP";
}

function isRecentHeroRelease(anime: UnifiedAnimeItem, currentYear: number) {
	const year = getAnimeYear(anime);
	return year === null || year >= currentYear - HERO_RECENCY_YEARS;
}

function normalizeToken(value: string) {
	return value
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toUpperCase();
}

function getStartDateTime(startDate: UnifiedAnimeItem["startDate"]) {
	if (!startDate || typeof startDate !== "object") return null;

	const year = Number(startDate.year);
	if (!Number.isFinite(year) || year <= 0) return null;

	const month = Number(startDate.month);
	const day = Number(startDate.day);
	const normalizedMonth =
		Number.isFinite(month) && month >= 1 && month <= 12 ? month : 1;
	const normalizedDay = Number.isFinite(day) && day >= 1 && day <= 31 ? day : 1;

	return new Date(year, normalizedMonth - 1, normalizedDay).getTime();
}

function startOfTomorrow(date: Date) {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
}

function getAnimeYear(anime: UnifiedAnimeItem) {
	const year = Number(String(anime.year).match(/\d{4}/)?.[0]);
	if (Number.isFinite(year)) return year;

	if (anime.startDate && typeof anime.startDate === "object") {
		const startYear = Number(anime.startDate.year);
		if (Number.isFinite(startYear)) return startYear;
	}

	return null;
}

function getSeasonStartMonth(season?: string) {
	switch (season?.toUpperCase()) {
		case "WINTER":
			return 1;
		case "SPRING":
			return 4;
		case "SUMMER":
			return 7;
		case "FALL":
		case "AUTUMN":
			return 10;
		default:
			return null;
	}
}

function getPosterCandidates(anime: UnifiedAnimeItem) {
	return new Set(
		[
			anime.artwork?.poster,
			anime.artwork?.coverLarge,
			anime.artwork?.coverMedium,
			anime.artwork?.cover,
			anime.coverImage,
			anime.image,
		].filter((url): url is string => Boolean(url && url.trim())),
	);
}

function hasLandscapeHeroVisual(anime: UnifiedAnimeItem) {
	const posters = getPosterCandidates(anime);
	const landscapeCandidates = [
		anime.fanartLogoless,
		anime.artwork?.fanartNoLogo,
		anime.artwork?.fanartNoLogo2,
		anime.artwork?.fanart,
		anime.artwork?.banner,
		anime.bannerImage,
		anime.banner,
	];
	return landscapeCandidates.some(
		(url) => Boolean(url && url.trim()) && !posters.has(url as string),
	);
}

function heroVisualScore(
	anime: UnifiedAnimeItem,
	seasonRank: number | undefined,
	trendingRank: number | undefined,
	currentYear: number,
) {
	let score = 0;
	if (seasonRank !== undefined) {
		score += 48 + Math.max(0, 20 - seasonRank) * 2.2;
	} else if (trendingRank !== undefined) {
		score += 20 + Math.max(0, 20 - trendingRank) * 1.6;
	}
	const year = getAnimeYear(anime);
	if (year === currentYear) score += 16;
	else if (year !== null && year >= currentYear - 1) score += 10;
	if (normalizeToken(anime.format ?? anime.type ?? "") === "TV") score += 8;
	if (resolveClearLogo(anime.logo, anime.artwork?.logo)) score += 14;
	if (anime.fanartLogoless || anime.artwork?.fanartNoLogo) score += 28;
	else if (anime.artwork?.fanartNoLogo2) score += 24;
	else if (anime.artwork?.fanart) score += 20;
	else if (hasLandscapeHeroVisual(anime)) score += 14;
	if (typeof anime.score === "number" && anime.score > 0) {
		const normalized = anime.score > 10 ? anime.score / 10 : anime.score;
		score += Math.min(normalized * 1.8, 18);
	}
	return score;
}

function getFranchiseTitleKey(anime: UnifiedAnimeItem) {
	const base = getHomeTitleKey(anime)
		.replace(FRANCHISE_SUFFIX_PATTERN, " ")
		.replace(/\s+/g, " ")
		.trim();
	return base || getHomeTitleKey(anime);
}

function dedupeCarouselCandidates(items: UnifiedAnimeItem[]) {
	const uniqueByIdAndTitle = filterUniqueHomeItems(
		items,
		new Set(),
		new Set(),
		HOME_CAROUSEL_POOL_LIMIT * 2,
	);
	const seenFranchises = new Set<string>();
	const result: UnifiedAnimeItem[] = [];
	for (const item of uniqueByIdAndTitle) {
		const franchiseKey = getFranchiseTitleKey(item);
		if (franchiseKey && seenFranchises.has(franchiseKey)) continue;
		if (franchiseKey) seenFranchises.add(franchiseKey);
		result.push(item);
	}
	return result;
}

function seededOrder(items: UnifiedAnimeItem[], seed: number) {
	return [...items].sort((a, b) => {
		const aRank = stableHash(`${seed}:${a.id}:${a.title}`);
		const bRank = stableHash(`${seed}:${b.id}:${b.title}`);
		return aRank - bRank;
	});
}

function stableHash(value: string) {
	let hash = 2166136261;
	for (let index = 0; index < value.length; index += 1) {
		hash ^= value.charCodeAt(index);
		hash = Math.imul(hash, 16777619);
	}
	return hash >>> 0;
}

function getHomeCarouselSeed() {
	return Math.floor(Date.now() / HOME_CAROUSEL_ROTATION_MS);
}
