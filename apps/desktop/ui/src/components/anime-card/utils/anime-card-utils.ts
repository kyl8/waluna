import { formatAnimeSeason } from "@/lib/anime-season";
import { resolveClearLogo } from "@/lib/artwork";
import type { UnifiedAnime } from "@/server/anime-adapter";
import type {
	AnimeCardData,
	NormalizedAnimeCardData,
} from "../types/anime-card.types";

export function mergeAnimeCardEnrichment(
	summary: AnimeCardData,
	detail: UnifiedAnime,
): AnimeCardData {
	if (String(detail.id) !== String(summary.id)) return summary;

	const artwork = {
		...summary.artwork,
		...detail.artwork,
	};
	const cover =
		detail.coverImage ||
		artwork.coverLarge ||
		artwork.cover ||
		artwork.poster ||
		summary.coverImage ||
		summary.image;
	const banner =
		detail.fanartLogoless ||
		artwork.fanartNoLogo ||
		artwork.fanartNoLogo2 ||
		detail.bannerImage ||
		artwork.fanart ||
		artwork.banner ||
		summary.bannerImage ||
		summary.banner;
	return {
		...summary,
		title: detail.title || summary.title,
		titles: detail.titles || summary.titles,
		ids: detail.ids || summary.ids,
		image: cover,
		coverImage: cover,
		bannerImage: banner,
		banner,
		artwork,
		description:
			detail.synopsis ||
			detail.description ||
			summary.synopsis ||
			summary.description,
		synopsis:
			detail.synopsis ||
			detail.description ||
			summary.synopsis ||
			summary.description,
		genres: detail.genres.length > 0 ? detail.genres : summary.genres,
		score: detail.score || summary.score,
		status: detail.status || summary.status,
		statusLabel: detail.statusLabel || summary.statusLabel,
		format: detail.format || summary.format,
		formatLabel: detail.formatLabel || summary.formatLabel,
		season: detail.season || summary.season,
		seasonLabel: detail.seasonLabel || summary.seasonLabel,
		episodes: detail.episodes ?? summary.episodes,
		year:
			detail.year !== undefined && detail.year !== null && detail.year !== "?"
				? detail.year
				: summary.year,
		trailer: detail.trailer || summary.trailer,
		trailerNormalized: detail.trailer || summary.trailerNormalized,
		trailerId: detail.trailer?.id || summary.trailerId,
		sourceType: summary.sourceType || detail.sourceType,
	};
}

export function normalizeAnime(
	anime: AnimeCardData,
	rank?: number,
): NormalizedAnimeCardData {
	const title =
		anime.titles?.display ||
		anime.titles?.romaji ||
		anime.titleRomaji ||
		anime.titleEnglish ||
		anime.title ||
		(rank ? `Título #${rank}` : "Título desconhecido");
	const cover =
		anime.artwork?.coverLarge ||
		anime.artwork?.coverMedium ||
		anime.artwork?.coverSmall ||
		anime.artwork?.cover ||
		anime.coverImage ||
		anime.image ||
		anime.artwork?.poster ||
		anime.bannerImage ||
		anime.banner ||
		"";
	const banner =
		anime.artwork?.fanartNoLogo ||
		anime.artwork?.fanartNoLogo2 ||
		anime.artwork?.fanart ||
		anime.artwork?.banner ||
		anime.bannerImage ||
		anime.banner ||
		anime.coverImage ||
		anime.image ||
		"";
	const formatLabel =
		anime.formatLabel || normalizeFormat(anime.format || anime.type);
	const yearLabel =
		anime.year !== undefined && anime.year !== null && anime.year !== "?"
			? String(anime.year)
			: "";
	const seasonYearLabel = formatAnimeSeason(
		anime.seasonLabel || anime.season,
		yearLabel,
	);

	return {
		id: String(anime.id),
		title,
		logo: resolveClearLogo(anime.artwork?.logo),
		cover,
		banner,
		yearLabel,
		formatLabel,
		episodesLabel:
			typeof anime.episodes === "number" && anime.episodes > 0
				? `${anime.episodes} episódios`
				: "",
		seasonYearLabel,
		scoreLabel: normalizeScore(anime.score),
		description: stripHtml(anime.synopsis || anime.description),
		genres: (anime.genres ?? []).map((genre) => genre.trim()).filter(Boolean),
		trailerId:
			anime.trailerNormalized?.id || anime.trailer?.id || anime.trailerId,
	};
}

export function parseEpisodeCount(value?: string) {
	const match = value?.match(/\d+/);
	if (!match) return undefined;
	const count = Number(match[0]);
	return Number.isFinite(count) && count > 0 ? count : undefined;
}

function stripHtml(value?: string) {
	if (!value) return "";
	return value
		.replace(/<br\s*\/?>/gi, " ")
		.replace(/<[^>]*>/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

export function normalizeScore(score?: number) {
	if (typeof score !== "number" || !Number.isFinite(score) || score <= 0)
		return "";
	const normalized = score > 10 ? score : score * 10;
	return `${Math.max(0, Math.min(100, Math.round(normalized)))}%`;
}

function normalizeFormat(value?: string) {
	const raw = value?.trim();
	if (!raw) return "";
	const key = raw.toUpperCase().replace(/\s+/g, "_");
	const formats: Record<string, string> = {
		TV: "Série",
		TV_SHORT: "Série",
		SERIE: "Série",
		SÉRIE: "Série",
		MOVIE: "Filme",
		FILME: "Filme",
		ONA: "ONA",
		OVA: "OVA",
		SPECIAL: "Especial",
	};
	return formats[key] || raw;
}
