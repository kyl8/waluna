// Backend owns enrichment/localized labels; this adapter only maps API payloads into the UI model.

import type {
	AnimeDetailsResponse,
	AnimeListResponse,
	AnimeSeasonOption,
} from "@/server/anime";
import type { JsonObject, JsonValue } from "./json";

export interface UnifiedAnimeItem {
	id: number;
	title: string;
	titles?: {
		display: string;
		romaji?: string;
		english?: string;
		native?: string;
		portuguese?: string;
	};
	ids?: {
		anilist: number;
		mal?: number;
		tvdb?: number;
		tmdb?: string;
		anidb?: number;
		kitsu?: number;
		animePlanet?: string;
	};
	titleRomaji?: string;
	titleEnglish?: string;
	image: string;
	coverImage?: string;
	bannerImage?: string;
	banner: string;
	artwork?: {
		cover?: string;
		coverSmall?: string;
		coverMedium?: string;
		coverLarge?: string;
		banner?: string;
		poster?: string;
		fanart?: string;
		fanartNoLogo?: string;
		fanartNoLogo2?: string;
		logo?: string;
		color?: string;
	};
	fanartLogoless?: string;
	logo?: string;
	description: string;
	synopsis?: string;
	score: number;
	type: string;
	genres: string[];
	formatLabel?: string;
	statusLabel?: string;
	seasonLabel?: string;
	mappings?: {
		mal_id?: number;
		anilist_id?: number;
		themoviedb_id?: string;
		imdb_id?: string;
		thetvdb_id?: number;
	};
	externalUrl?: string;
	status?: string;
	season?: string;
	format?: string;
	episodes?: number;
	startDate?: { year?: number; month?: number; day?: number } | JsonObject;
	year: number | string;
	rank: number;
	sourceType: string;
	meta?: {
		source: "anilist" | "tmdb";
		enrichedFrom: Array<"tvdb" | "tmdb" | "anizip" | "jikan" | "fanarttv">;
		language: string;
		translationValidated: boolean;
		localizedFields: string[];
	};
	trailer?: {
		id?: string;
		site?: string;
		thumbnail?: string;
	};
	trailerNormalized?: {
		site: "youtube";
		id: string;
		thumbnail?: string;
	};
	trailerId?: string;
}

export interface UnifiedEpisode {
	id: string | number;
	number: number;
	numberDisplay: string;
	title: string;
	image: string;
	description: string;
	summary: string;
	airDate: string;
	duration: string;
	isSpecial: boolean;
	seasonNumber?: number;
	externalId?: string;
	raw?: JsonValue;
}

export interface UnifiedPerson {
	id?: number;
	name: string;
	nativeName?: string;
	role: string;
	image?: string;
}

export interface UnifiedStudio {
	id?: number;
	name: string;
	isMain?: boolean;
	logo?: string;
	countryCode?: string;
}

export interface UnifiedRelation {
	id: number;
	relationType: string;
	title: string;
	poster: string;
	format?: string;
	year?: number | string;
	episodes?: number;
}

export interface UnifiedAnime {
	id: string | number;
	title: string;
	titles?: {
		display: string;
		romaji?: string;
		english?: string;
		native?: string;
		portuguese?: string;
	};
	ids?: {
		anilist: number;
		mal?: number;
		tvdb?: number;
		tmdb?: string;
		anidb?: number;
		kitsu?: number;
		animePlanet?: string;
	};
	romajiTitle?: string;
	nativeTitle?: string;
	synonyms: string[];
	description: string;
	synopsis?: string;
	backgroundInfo?: string;
	coverImage: string;
	bannerImage: string;
	artwork?: {
		cover?: string;
		coverSmall?: string;
		coverMedium?: string;
		coverLarge?: string;
		banner?: string;
		poster?: string;
		fanart?: string;
		fanartNoLogo?: string;
		fanartNoLogo2?: string;
		logo?: string;
		color?: string;
	};
	fanartLogoless?: string;
	logo?: string;
	score: number;
	formatLabel?: string;
	statusLabel?: string;
	seasonLabel?: string;
	ranked?: number;
	popularity: number;
	favorites: number;
	rating?: string;
	status: string;
	format: string;
	episodes?: number;
	seasonOptions: AnimeSeasonOption[];
	source: string;
	sourceUrl?: string;
	sourceTitle?: string;
	countryOfOrigin?: string;
	year: string | number;
	season: string;
	airedString: string;
	startDate?: string;
	startDateParts?: { year?: number; month?: number; day?: number };
	endDate?: string;
	broadcast?: string;
	duration: string;
	genres: string[];
	studios: string[];
	studioDetails: UnifiedStudio[];
	producers: string[];
	licensors: string[];
	characters: UnifiedPerson[];
	staff: UnifiedPerson[];
	relations: UnifiedRelation[];
	trailerUrl?: string;
	trailer?: {
		site: "youtube";
		id: string;
		thumbnail?: string;
	};
	externalUrl?: string;
	color: string;
	sourceType: string;
	meta?: {
		source: "anilist" | "tmdb";
		enrichedFrom: Array<"tvdb" | "tmdb" | "anizip" | "jikan" | "fanarttv">;
		language: string;
		translationValidated: boolean;
		localizedFields: string[];
	};
	themes: string[];
	demographics: string[];
	externalSourcePayload?: JsonObject;
}

export type LocalizedAnimeField = "title" | "synopsis" | "genres";

export function hasLocalizedAnimeMetadata(
	anime: Pick<UnifiedAnime, "meta">,
	locale: string,
) {
	const requestedLanguage = locale.trim().toLowerCase().split(/[-_]/u)[0];
	const responseLanguage = anime.meta?.language
		?.trim()
		.toLowerCase()
		.split(/[-_]/u)[0];

	return Boolean(
		requestedLanguage &&
			responseLanguage === requestedLanguage &&
			anime.meta?.translationValidated &&
			anime.meta.enrichedFrom.includes("tmdb"),
	);
}

export function hasLocalizedAnimeField(
	anime: Pick<UnifiedAnime, "meta">,
	locale: string,
	field: LocalizedAnimeField,
) {
	return Boolean(
		hasLocalizedAnimeMetadata(anime, locale) &&
			anime.meta?.localizedFields.includes(field),
	);
}

// HELPERS

// biome-ignore lint/suspicious/noExplicitAny: legacy compatibility adapter for mixed payloads during migration
function resolveScore(data: any): number {
	if (!data) return 0;
	if (data.score) return parseFloat(data.score);
	if (data.averageScore) return data.averageScore / 10;
	if (data.meanScore) return data.meanScore / 10;
	return 0;
}

// biome-ignore lint/suspicious/noExplicitAny: legacy compatibility adapter for mixed payloads during migration
function resolveList(data: any): string[] {
	if (!data) return [];
	if (Array.isArray(data)) {
		return data
			.map(
				(
					item:
						| string
						| { name?: string; node?: { name?: string } }
						| null
						| undefined,
				) => (typeof item === "string" ? item : item?.name || item?.node?.name),
			)
			.filter((genre): genre is string => Boolean(genre));
	}
	return [];
}

// biome-ignore lint/suspicious/noExplicitAny: accepts normalized and legacy provider studio shapes
function resolveStudioDetails(data: any): UnifiedStudio[] {
	if (!Array.isArray(data)) return [];

	return data
		.map((item: unknown): UnifiedStudio | null => {
			if (typeof item === "string") {
				const name = item.trim();
				return name ? { name } : null;
			}
			if (!item || typeof item !== "object") return null;

			const studio = item as {
				id?: unknown;
				name?: unknown;
				node?: { name?: unknown };
				isMain?: unknown;
				logo?: unknown;
				countryCode?: unknown;
			};
			const rawName =
				typeof studio.name === "string"
					? studio.name
					: studio.name && typeof studio.name === "object"
						? (studio.name as { name?: unknown }).name
						: studio.node?.name;
			const name = typeof rawName === "string" ? rawName.trim() : "";
			if (!name) return null;

			return {
				id: typeof studio.id === "number" ? studio.id : undefined,
				name,
				isMain: typeof studio.isMain === "boolean" ? studio.isMain : undefined,
				logo: typeof studio.logo === "string" ? studio.logo : undefined,
				countryCode:
					typeof studio.countryCode === "string"
						? studio.countryCode
						: undefined,
			};
		})
		.filter((studio): studio is UnifiedStudio => studio !== null);
}

// biome-ignore lint/suspicious/noExplicitAny: legacy compatibility adapter for mixed payloads during migration
function formatDate(date: any, legacyString?: string): string {
	if (date && typeof date === "object" && date.year) {
		const { year, month, day } = date;
		const m = month ? (month < 10 ? `0${month}` : month) : "";
		const d = day ? (day < 10 ? `0${day}` : day) : "";
		return d && m ? `${d}/${m}/${year}` : m ? `${m}/${year}` : `${year}`;
	}
	return legacyString ? legacyString.split(" to ")[0] : "?";
}

// biome-ignore lint/suspicious/noExplicitAny: legacy compatibility adapter for mixed payloads during migration
function resolveNormalizedTitles(item: any) {
	const titles = item?.titles ?? {};
	const display = titles.display || item?.title || "Sem Título";

	return {
		display,
		romaji: titles.romaji || item?.title?.romaji || item?.romajiTitle,
		english:
			titles.english ||
			item?.titleEnglish ||
			item?.title_english ||
			item?.title?.english,
		native:
			titles.native ||
			item?.nativeTitle ||
			item?.title_japanese ||
			item?.title?.native,
		portuguese:
			titles.portuguese || item?.titlePortuguese || item?.title_portuguese,
	};
}

// biome-ignore lint/suspicious/noExplicitAny: legacy compatibility adapter for mixed payloads during migration
function resolveNormalizedIds(item: any) {
	const ids = item?.ids ?? {};

	return {
		anilist: ids.anilist || item?.id || item?.mappings?.anilist_id || 0,
		mal: ids.mal || item?.mal_id || item?.mappings?.mal_id,
		tvdb: ids.tvdb || item?.mappings?.thetvdb_id,
		tmdb: ids.tmdb || item?.mappings?.themoviedb_id,
		anidb: ids.anidb || item?.mappings?.anidb_id,
		kitsu: ids.kitsu || item?.mappings?.kitsu_id,
		animePlanet: ids.animePlanet || item?.mappings?.animeplanet_id,
	};
}

// biome-ignore lint/suspicious/noExplicitAny: legacy compatibility adapter for mixed payloads during migration
function resolveNormalizedArtwork(item: any) {
	const artwork = item?.artwork ?? {};
	const poster =
		artwork.coverLarge ||
		artwork.coverMedium ||
		artwork.coverSmall ||
		artwork.cover ||
		item?.coverImage?.extraLarge ||
		item?.coverImage?.large ||
		item?.coverImage?.medium ||
		artwork.poster ||
		item?.image ||
		"";

	const banner =
		artwork.fanartNoLogo ||
		artwork.fanartNoLogo2 ||
		artwork.banner ||
		artwork.fanart ||
		item?.bannerImage ||
		item?.banner ||
		poster;

	return {
		cover:
			artwork.coverLarge ||
			artwork.coverMedium ||
			artwork.coverSmall ||
			artwork.cover ||
			poster ||
			banner,
		coverSmall: artwork.coverSmall || item?.coverImage?.medium || undefined,
		coverMedium: artwork.coverMedium || item?.coverImage?.large || undefined,
		coverLarge: artwork.coverLarge || item?.coverImage?.extraLarge || undefined,
		banner,
		poster,
		fanart: artwork.fanart || undefined,
		fanartNoLogo: artwork.fanartNoLogo || undefined,
		fanartNoLogo2: artwork.fanartNoLogo2 || undefined,
		logo: artwork.logo || undefined,
		color: artwork.color || item?.coverImage?.color || undefined,
	};
}

// biome-ignore lint/suspicious/noExplicitAny: legacy compatibility adapter for mixed payloads during migration
function resolveNormalizedMeta(item: any) {
	const meta = item?.meta ?? {};

	return {
		source: meta.source || "anilist",
		enrichedFrom: Array.isArray(meta.enrichedFrom) ? meta.enrichedFrom : [],
		language: meta.language || "en",
		translationValidated: Boolean(meta.translationValidated),
		localizedFields: Array.isArray(meta.localizedFields)
			? meta.localizedFields.filter(
					(field: unknown): field is string => typeof field === "string",
				)
			: [],
	};
}

function resolveNormalizedTrailer(
	item: unknown,
): UnifiedAnimeItem["trailerNormalized"] {
	const source = item as { trailerNormalized?: unknown; trailer?: unknown };
	const trailer = source.trailerNormalized || source.trailer;
	if (!trailer || typeof trailer !== "object") return undefined;

	const trailerRecord = trailer as {
		site?: unknown;
		id?: unknown;
		thumbnail?: unknown;
	};
	const site = trailerRecord.site === "youtube" ? "youtube" : undefined;
	const id = trailerRecord.id;
	if (!site || typeof id !== "string" || !id.trim()) return undefined;

	return {
		site,
		id,
		thumbnail:
			typeof trailerRecord.thumbnail === "string"
				? trailerRecord.thumbnail
				: undefined,
	};
}

// NORMALIZERS

export function normalizeAnimeList(
	response: AnimeListResponse,
): UnifiedAnimeItem[] {
	if (!response?.data) return [];
	const currentSource = response.source?.primary || "anilist";

	// biome-ignore lint/suspicious/noExplicitAny: legacy compatibility adapter for mixed payloads during migration
	return response.data.map((item: any, index) => {
		const titles = resolveNormalizedTitles(item);
		const ids = resolveNormalizedIds(item);
		const artwork = resolveNormalizedArtwork(item);
		const meta = resolveNormalizedMeta(item);
		const trailer = resolveNormalizedTrailer(item);
		const finalId = Number(item.id || ids.anilist || 0);
		const title = titles.display;
		const posterUrl =
			artwork.coverLarge ||
			artwork.coverMedium ||
			artwork.coverSmall ||
			artwork.cover ||
			artwork.poster ||
			"";
		const finalBanner = artwork.banner || posterUrl;

		return {
			id: finalId,
			title,
			titles,
			ids,
			titleRomaji: titles.romaji,
			titleEnglish: titles.english,
			image: posterUrl,
			coverImage: posterUrl,
			bannerImage: finalBanner,
			banner: finalBanner,
			artwork,
			fanartLogoless: artwork.fanartNoLogo || undefined,
			logo: artwork.logo || undefined,
			description: item.synopsis || item.description || "",
			synopsis: item.synopsis || item.description || "",
			score: resolveScore(item),
			type: item.type || item.format || "TV",
			genres: resolveList(item.genres),
			formatLabel: item.formatLabel,
			statusLabel: item.statusLabel,
			seasonLabel: item.seasonLabel,
			mappings: item.mappings,
			externalUrl: item.siteUrl || item.externalUrl,
			status: item.status,
			season: item.season,
			format: item.format || item.type || "TV",
			episodes: item.episodes,
			startDate: item.startDate,
			year: item.year || item.seasonYear || "?",
			rank: index + 1,
			sourceType: item.sourceType || currentSource,
			meta,
			trailer: item.trailer || trailer,
			trailerNormalized: trailer,
			trailerId: trailer?.id || item.trailerId,
		};
	});
}

export function normalizeAnimeData(
	response: AnimeDetailsResponse,
): UnifiedAnime {
	// biome-ignore lint/suspicious/noExplicitAny: legacy compatibility adapter for mixed payloads during migration
	const rawData: any = response.data || {};
	const currentSource = response.source?.primary || "anilist";
	const titles = resolveNormalizedTitles(rawData);
	const ids = resolveNormalizedIds(rawData);
	const artwork = resolveNormalizedArtwork(rawData);
	const meta = resolveNormalizedMeta(rawData);
	const trailer = resolveNormalizedTrailer(rawData);
	const studioDetails = resolveStudioDetails(rawData.studios);

	return {
		id: rawData.id || ids.anilist || rawData.mal_id || 0,
		title: titles.display,
		titles,
		ids,
		romajiTitle: titles.romaji,
		nativeTitle: titles.native,
		synonyms: Array.isArray(rawData.synonyms)
			? rawData.synonyms
			: Array.isArray(rawData.title_synonyms)
				? rawData.title_synonyms
				: [],
		description: rawData.synopsis || rawData.description || "",
		synopsis: rawData.synopsis || rawData.description || "",
		backgroundInfo: rawData.background,
		coverImage:
			artwork.coverLarge ||
			artwork.coverMedium ||
			artwork.coverSmall ||
			artwork.cover ||
			artwork.poster ||
			"",
		bannerImage: artwork.banner || artwork.poster || "",
		artwork,
		fanartLogoless: artwork.fanartNoLogo || undefined,
		logo: artwork.logo || undefined,
		score: resolveScore(rawData),
		ranked: rawData.rank,
		popularity: rawData.popularity || 0,
		favorites: rawData.favorites || rawData.favourites || 0,
		rating: rawData.rating,
		status: rawData.status || "Unknown",
		statusLabel: rawData.statusLabel,
		format: rawData.format || rawData.type || "TV",
		episodes: Number.isFinite(Number(rawData.episodes))
			? Number(rawData.episodes)
			: undefined,
		seasonOptions: Array.isArray(rawData.seasonOptions)
			? rawData.seasonOptions
					.map((season: Partial<AnimeSeasonOption>) => ({
						number: Number(season.number),
						name: String(season.name || "").trim(),
						episodesCount: Number.isFinite(Number(season.episodesCount))
							? Number(season.episodesCount)
							: undefined,
						poster: season.poster,
					}))
					.filter(
						(season: AnimeSeasonOption) =>
							season.number > 0 && Boolean(season.name),
					)
			: [],
		formatLabel: rawData.formatLabel,
		source: rawData.sourceMaterial || rawData.source || "",
		sourceUrl: rawData.sourceUrl || undefined,
		sourceTitle: rawData.sourceTitle || undefined,
		countryOfOrigin: rawData.countryOfOrigin || undefined,
		year: rawData.year || rawData.seasonYear || "?",
		season: rawData.season || "",
		seasonLabel: rawData.seasonLabel,
		airedString: rawData.aired?.string || formatDate(rawData.startDate),
		startDate: formatDate(rawData.startDate),
		startDateParts:
			rawData.startDate &&
			typeof rawData.startDate === "object" &&
			Number.isFinite(Number(rawData.startDate.year))
				? {
						year: Number(rawData.startDate.year),
						month: Number.isFinite(Number(rawData.startDate.month))
							? Number(rawData.startDate.month)
							: undefined,
						day: Number.isFinite(Number(rawData.startDate.day))
							? Number(rawData.startDate.day)
							: undefined,
					}
				: undefined,
		endDate: formatDate(rawData.endDate),
		broadcast: rawData.broadcast?.string,
		duration: String(rawData.duration || "?"),
		genres: resolveList(rawData.genres),
		themes: resolveList(rawData.themes),
		demographics: resolveList(rawData.demographics),
		studios: studioDetails.map((studio) => studio.name),
		studioDetails,
		producers: resolveList(rawData.producers),
		licensors: resolveList(rawData.licensors),
		characters:
			(Array.isArray(rawData.characters)
				? rawData.characters
				: rawData.characters?.edges
			)?.map(
				(edge: {
					role?: string;
					node?: {
						id?: number;
						name?: { full?: string; native?: string };
						image?: { large?: string } | string;
					};
				}) => ({
					id: edge.node?.id,
					name: edge.node?.name?.full || "Unknown",
					nativeName: edge.node?.name?.native,
					role: edge.role,
					image:
						typeof edge.node?.image === "string"
							? edge.node.image
							: edge.node?.image?.large,
				}),
			) || [],
		staff:
			(Array.isArray(rawData.staff)
				? rawData.staff
				: rawData.staff?.edges
			)?.map(
				(edge: {
					role?: string;
					node?: {
						id?: number;
						name?: { full?: string; native?: string };
						image?: { large?: string } | string;
					};
				}) => ({
					id: edge.node?.id,
					name: edge.node?.name?.full || "Unknown",
					nativeName: edge.node?.name?.native,
					role: edge.role,
					image:
						typeof edge.node?.image === "string"
							? edge.node.image
							: edge.node?.image?.large,
				}),
			) || [],
		relations: (Array.isArray(rawData.relations)
			? rawData.relations
			: Array.isArray(rawData.relations?.edges)
				? rawData.relations.edges
				: []
		)
			.map(
				// biome-ignore lint/suspicious/noExplicitAny: legacy compatibility adapter for mixed payloads during migration
				(edge: any): UnifiedRelation | null => {
					const node = edge?.node;
					const relId = Number(node?.ids?.anilist || node?.id || 0);
					if (!Number.isFinite(relId) || relId <= 0) return null;
					const nodeTitles = resolveNormalizedTitles(node);
					const nodeArtwork = resolveNormalizedArtwork(node);
					return {
						id: relId,
						relationType: String(
							edge?.relationType || edge?.relation_type || "OTHER",
						).toUpperCase(),
						title: nodeTitles.display,
						poster:
							nodeArtwork.coverLarge ||
							nodeArtwork.coverMedium ||
							nodeArtwork.coverSmall ||
							nodeArtwork.poster ||
							nodeArtwork.banner ||
							"",
						format: node?.format || undefined,
						year: node?.year || node?.seasonYear || node?.startDate?.year,
						episodes: Number.isFinite(Number(node?.episodes))
							? Number(node.episodes)
							: undefined,
					};
				},
			)
			.filter((rel: UnifiedRelation | null): rel is UnifiedRelation =>
				Boolean(rel),
			),
		trailerUrl:
			rawData.trailer?.embed_url ||
			(trailer?.site === "youtube"
				? `https://www.youtube.com/embed/${trailer.id}`
				: undefined),
		trailer: trailer || rawData.trailer,
		externalUrl: rawData.siteUrl || rawData.externalUrl,
		color: artwork.color || rawData.coverImage?.color || "#3db4f2",
		sourceType: currentSource,
		meta,
		externalSourcePayload:
			rawData.externalSourcePayload &&
			typeof rawData.externalSourcePayload === "object"
				? rawData.externalSourcePayload
				: undefined,
	};
}

// biome-ignore lint/suspicious/noExplicitAny: legacy compatibility adapter for mixed payloads during migration
export function normalizeEpisodes(response: any): UnifiedEpisode[] {
	const episodesSource = response?.data || response?.episodes;
	if (!episodesSource) return [];

	const rawEpisodes = Array.isArray(episodesSource)
		? episodesSource
		: Object.values(episodesSource);

	return rawEpisodes
		.map(
			(ep: {
				id?: string;
				uid?: string;
				number?: number;
				episode?: number;
				titles?: {
					display?: string;
					english?: string;
					portuguese?: string;
					native?: string;
				};
				title?:
					| string
					| {
							display?: string;
							romaji?: string;
							portuguese?: string;
							english?: string;
							native?: string;
					  };
				synopsis?: string;
				overview?: string;
				summary?: string;
				image?: string;
				thumbnail?: string;
				airDate?: string;
				runtime?: number;
				season?: number;
				seasonNumber?: number;
				externalId?: string;
				raw?: JsonValue;
				artwork?: { thumbnail?: string };
			}) => {
				const episodeNumber = Number(ep.number ?? ep.episode ?? 0);
				const episodeKey = String(ep.number ?? ep.episode ?? (ep.uid || "0"));
				const titles = ep.titles ?? {};
				const title = resolveEpisodeTitleLabel(titles, ep.title, episodeKey);
				const description =
					ep.synopsis ||
					ep.overview ||
					ep.summary ||
					"no description available.";
				const image = ep.artwork?.thumbnail || ep.image || ep.thumbnail || "";

				return {
					id: ep.id || ep.uid || episodeKey,
					number: Number.isFinite(episodeNumber)
						? episodeNumber
						: parseFloat(episodeKey.replace(/[^0-9.]/g, "")) || 0,
					numberDisplay: episodeKey,
					title,
					image,
					description: description,
					summary: ep.summary || description,
					airDate: ep.airDate || "?",
					duration: `${ep.runtime || 0}m`,
					isSpecial: Number.isNaN(Number(episodeKey)),
					seasonNumber: Number(ep.seasonNumber ?? ep.season ?? 1),
					externalId: ep.externalId,
					raw: ep.raw,
				};
			},
		)
		.sort(
			(a, b) =>
				Number(a.seasonNumber || 1) - Number(b.seasonNumber || 1) ||
				a.number - b.number,
		);
}

function resolveEpisodeTitleLabel(
	titles: {
		display?: string;
		english?: string;
		portuguese?: string;
		native?: string;
	},
	title: unknown,
	episodeKey: string,
) {
	return (
		cleanEpisodeTitleValue(titles.portuguese, episodeKey) ||
		cleanEpisodeTitleValue(titles.english, episodeKey) ||
		cleanEpisodeTitleValue(titles.display, episodeKey) ||
		cleanEpisodeTitleValue(resolveLocalizedEpisodeTitle(title), episodeKey) ||
		`Episódio ${episodeKey}`
	);
}

function cleanEpisodeTitleValue(value: unknown, episodeKey: string) {
	if (typeof value !== "string") return "";
	const normalized = value.trim();
	if (!normalized) return "";
	return isGenericEpisodeTitle(normalized, episodeKey) ? "" : normalized;
}

function isGenericEpisodeTitle(value: string, episodeKey: string) {
	const escapedKey = episodeKey.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return new RegExp(`^(episode|episodio|episódio)\\s*${escapedKey}$`, "i").test(
		value,
	);
}

function resolveLocalizedEpisodeTitle(title: unknown) {
	if (typeof title === "string") return title.trim();
	if (!title || typeof title !== "object") return "";

	const values = title as Record<string, unknown>;
	const preferredKeys = [
		"ptBR",
		"pt-BR",
		"pt_br",
		"pt",
		"por",
		"portuguese",
		"en",
		"eng",
		"english",
	];

	for (const key of preferredKeys) {
		const value = values[key];
		if (typeof value === "string" && value.trim()) return value.trim();
	}

	return "";
}
