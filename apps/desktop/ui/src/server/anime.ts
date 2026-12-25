import { createServerFn } from "./client-fn";
import type { JsonObject, JsonValue } from "./json";
import { rustFetch as fetch, getApiUrl } from "./utils";

interface BackendImage {
	coverType: "Banner" | "Poster" | "Fanart" | "FanartLogoless" | "Clearlogo";
	url: string;
}

interface AnimeMappings {
	mal_id?: number;
	anilist_id?: number;
	themoviedb_id?: string;
	imdb_id?: string;
	thetvdb_id?: number;
	animeplanet_id?: string;
	kitsu_id?: number;
}

interface AnimeIds {
	anilist: number;
	mal?: number;
	tvdb?: number;
	tmdb?: string;
	anidb?: number;
	kitsu?: number;
	animePlanet?: string;
}

interface AnimeTitles {
	display: string;
	romaji?: string;
	english?: string;
	native?: string;
	portuguese?: string;
}

interface AnimeArtwork {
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
}

interface AnimeMeta {
	source: "anilist" | "tmdb";
	enrichedFrom: Array<"tvdb" | "tmdb" | "anizip" | "jikan" | "fanarttv">;
	language: string;
	translationValidated: boolean;
	localizedFields?: string[];
}

interface AnimeTrailer {
	site: "youtube";
	id: string;
	thumbnail?: string;
}

interface AnimeStudio {
	id?: number;
	name: string | { name: string };
	node?: { name: string };
	isMain?: boolean;
	logo?: string;
	countryCode?: string;
}

export interface AnimeSeasonOption {
	number: number;
	name: string;
	episodesCount?: number;
	poster?: string;
}

interface AnimeResponseSource {
	primary: string;
	strategy:
		| "search"
		| "season"
		| "trending"
		| "upcoming"
		| "alltime"
		| "recommendations"
		| "calendar"
		| "detail"
		| "detail_fallback";
}

export interface Anime {
	id: string | number;
	sourceType?: string;
	mal_id?: number;
	title: string;
	title_english?: string;
	title_japanese?: string;
	title_synonyms?: string[];
	titles?: AnimeTitles;
	ids?: AnimeIds;

	images?: BackendImage[];
	coverImage?: {
		extraLarge?: string;
		large?: string;
		medium?: string;
	};
	bannerImage?: string;
	logo?: string;
	artwork?: AnimeArtwork;

	synopsis?: string;
	description?: string;
	background?: string;
	formatLabel?: string;
	statusLabel?: string;
	seasonLabel?: string;
	meta?: AnimeMeta;

	score?: number | string;
	popularity?: number;
	rank?: number;
	favorites?: number;
	rating?: string;
	isAdult?: boolean;

	year?: number;
	season?: string;
	status?: string;
	type?: string;

	format?: string;
	source?: string;
	countryOfOrigin?: string;

	startDate?: { year: number; month: number; day: number } | JsonObject;
	endDate?: { year: number; month: number; day: number } | JsonObject;
	aired?: { string: string; from?: string; to?: string };

	episodes?: number;
	duration?: string | number;
	seasonOptions?: AnimeSeasonOption[];

	genres?: Array<string | { name: string }>;
	studios?: Array<string | AnimeStudio>;
	producers?: Array<{ name: string | { name: string } }>;
	licensors?: Array<{ name: string | { name: string } }>;

	broadcast?: { string: string };

	characters?: {
		edges?: Array<{
			role: string;
			node: {
				id: number;
				name: { full: string; native?: string };
				image: { large: string };
			};
		}>;
	};
	staff?: {
		edges?: Array<{
			role: string;
			node: {
				id: number;
				name: { full: string; native?: string };
				image: { large: string };
			};
		}>;
	};
	trailer?: {
		id?: string;
		site?: string;
		thumbnail?: string;
		embed_url?: string;
	};
	trailerNormalized?: AnimeTrailer;
	trailerId?: string;
	siteUrl?: string;
	mappings?: AnimeMappings;
	externalSourcePayload?: JsonObject;
}

export interface AnimeListResponse {
	data: Anime[];
	ok: boolean;
	cached?: boolean;
	cache_age_ms?: number;
	page?: number;
	perPage?: number;
	count?: number;
	total?: number;
	source?: AnimeResponseSource;
}

export interface AnimeDetailsResponse {
	data: Anime;
	images?: BackendImage[];
	ok: boolean;
	cached?: boolean;
	cache_age_ms?: number;
	source: AnimeResponseSource;
}

interface EpisodeRaw {
	id?: string;
	animeId?: { anilist: number; tvdb?: number };
	absoluteNumber: number;
	airDate: string; // "1999-10-20"
	image: string; // can be empty string
	isAired: boolean;
	number: number;
	overview: string;
	runtime: number;
	season: number;
	seasonNumber?: number;
	externalId?: string;
	raw?: JsonValue;
	title: string;
	uid: string; // "21-key-1"
	titles?: {
		display: string;
		english?: string;
		portuguese?: string;
		native?: string;
	};
	synopsis?: string;
	aired?: boolean;
	artwork?: { thumbnail?: string };
	source?: {
		provider: "tvdb" | "anizip" | "anilist" | "local";
		translated: boolean;
	};
}

export interface AnimeEpisodesResponse {
	animeId?: { anilist: number; tvdb?: number };
	count?: number;
	data: EpisodeRaw[];

	episodeCount?: number;
	ok: boolean;
	cached?: boolean;
	cache_age_ms?: number;
}

export type AiringSeason = "WINTER" | "SPRING" | "SUMMER" | "FALL";

interface AiringCalendarTitle {
	romaji?: string;
	english?: string;
	native?: string;
}

interface AiringCalendarImage {
	extraLarge?: string;
	large?: string;
	medium?: string;
	color?: string;
}

export interface AiringRelease {
	id: string;
	animeId: number;
	title: AiringCalendarTitle;
	displayTitle: string;
	episode: number;
	airingAt: number;
	timeUntilAiring: number;
	format?: string;
	season?: AiringSeason;
	seasonYear?: number;
	episodes?: number;
	duration?: number;
	genres?: string[];
	siteUrl?: string;
	coverImage?: AiringCalendarImage;
	bannerImage?: string;
}

export interface AiringCalendarResponse {
	ok: boolean;
	cached?: boolean;
	season: AiringSeason;
	year: number;
	timezone: string;
	page?: number;
	perPage?: number;
	pageInfo?: {
		total?: number;
		currentPage?: number;
		hasNextPage?: boolean;
		perPage?: number;
	};
	data: AiringRelease[];
	source?: AnimeResponseSource;
}

const ANIME_LIST_TIMEOUT_MS = 10_000;
const ANIME_DETAILS_TIMEOUT_MS = 15_000;

function timeoutSignal(ms: number) {
	if (typeof AbortSignal !== "undefined" && "timeout" in AbortSignal) {
		return AbortSignal.timeout(ms);
	}
	return undefined;
}

async function fetchAnimeListFromApi(
	path: string,
	label: string,
): Promise<AnimeListResponse> {
	const res = await fetch(`${getApiUrl()}${path}`, {
		signal: timeoutSignal(ANIME_LIST_TIMEOUT_MS),
		cache: "no-store",
	});
	if (!res.ok) throw new Error(`failed to fetch API ${label}`);
	return (await res.json()) as AnimeListResponse;
}

export const getTrendingNowFn = createServerFn({ method: "GET" }).handler(
	async (): Promise<AnimeListResponse> => {
		try {
			return await fetchAnimeListFromApi(
				"/anime/trending?per_page=30",
				"Trending",
			);
		} catch (err) {
			console.error("Erro getTrendingNowFn:", err);
			return { data: [], ok: false };
		}
	},
);

export const getPopularThisSeasonFn = createServerFn({ method: "GET" }).handler(
	async (): Promise<AnimeListResponse> => {
		try {
			return await fetchAnimeListFromApi("/anime/season?per_page=30", "Season");
		} catch (err) {
			console.error("Erro getPopularThisSeasonFn:", err);
			return { data: [], ok: false };
		}
	},
);

export const getAllTimePopularAnimeFn = createServerFn({
	method: "GET",
}).handler(async (): Promise<AnimeListResponse> => {
	try {
		return await fetchAnimeListFromApi("/anime/alltime", "AllTime");
	} catch (err) {
		console.error("Erro getAllTimePopularAnimeFn:", err);
		return { data: [], ok: false };
	}
});

export const getUpcomingAnimeFn = createServerFn({ method: "GET" }).handler(
	async (): Promise<AnimeListResponse> => {
		try {
			const primary = await fetchAnimeListFromApi(
				"/anime/upcoming?per_page=30",
				"Upcoming",
			);
			if (primary.source?.primary !== "tmdb" || primary.data.length >= 18) {
				return primary;
			}

			const fallback = await fetchAnimeListFromApi(
				"/anime/upcoming?source=anilist&per_page=30",
				"Upcoming (AniList)",
			).catch(() => null);
			if (!fallback?.ok) return primary;

			const data = [
				...primary.data,
				...fallback.data.map((item) => ({ ...item, sourceType: "anilist" })),
			];
			return { ...primary, data, count: data.length };
		} catch (err) {
			console.error("Error getUpcomingAnimeFn:", err);
			return { data: [], ok: false };
		}
	},
);
export const getAnimeDetailsFn = createServerFn({ method: "GET" })
	.inputValidator(
		(params: { id: string; source?: string; locale?: string }) => params,
	)
	.handler(async ({ data }): Promise<AnimeDetailsResponse | null> => {
		const { id, source, locale = "pt-BR" } = data;
		try {
			const url = new URL(`${getApiUrl()}/anime/${id}`);
			if (source) url.searchParams.append("source", source);
			url.searchParams.set("locale", locale);

			const res = await fetch(url.toString(), {
				signal: timeoutSignal(ANIME_DETAILS_TIMEOUT_MS),
			});
			if (!res.ok) return null;
			return (await res.json()) as AnimeDetailsResponse;
		} catch {
			return null;
		}
	});

export const getAnimeEpisodesFn = createServerFn({ method: "GET" })
	.inputValidator(
		(params: { id: string | number; source?: "anilist" }) => params,
	)
	.handler(async ({ data }): Promise<AnimeEpisodesResponse | null> => {
		try {
			const res = await fetch(`${getApiUrl()}/anime/${data.id}/episodes`, {
				signal: timeoutSignal(ANIME_DETAILS_TIMEOUT_MS),
			});

			if (!res.ok) return null;

			return (await res.json()) as AnimeEpisodesResponse;
		} catch (err) {
			console.error("Error getAnimeEpisodesFn:", err);
			return null;
		}
	});

export const getAnimeGenresBasedOnSettingsFn = createServerFn({ method: "GET" })
	.inputValidator((params: { source?: string } = {}) => params)
	.handler(async () => {
		try {
			// AniList GenreCollection + MediaTagCollection, proxied by the backend
			// at /anime/genres (returns { data: { genres, tags } }).
			const res = await fetch(`${getApiUrl()}/anime/genres`);
			if (!res.ok) return null;
			return await res.json();
		} catch (err) {
			console.error("Error getAnimeGenresBasedOnSettingsFn:", err);
			return null;
		}
	});

export const getAiringCalendarFn = createServerFn({ method: "GET" })
	.inputValidator(
		(
			params: {
				season?: AiringSeason;
				year?: number;
				page?: number;
				perPage?: number;
			} = {},
		) => params,
	)
	.handler(async ({ data }): Promise<AiringCalendarResponse> => {
		try {
			const url = new URL(`${getApiUrl()}/anime/calendar`);
			if (data?.season) url.searchParams.append("season", data.season);
			if (data?.year) url.searchParams.append("year", String(data.year));
			if (data?.page) url.searchParams.append("page", String(data.page));
			if (data?.perPage)
				url.searchParams.append("per_page", String(data.perPage));

			const res = await fetch(url.toString());
			if (!res.ok) {
				throw new Error(`calendar request failed with status ${res.status}`);
			}
			return (await res.json()) as AiringCalendarResponse;
		} catch (err) {
			console.error("Error getAiringCalendarFn:", err);
			throw err;
		}
	});

export const getCatalogAnimeFn = createServerFn({ method: "GET" })
	.inputValidator(
		(
			params: {
				search?: string;
				genres?: string[];
				year?: number;
				season?: string;
				format?: string;
				status?: string;
				sort?: string;
				tags?: string[];
				source?: string;
				country?: string;
				epMin?: number;
				epMax?: number;
				durMin?: number;
				durMax?: number;
				page?: number;
				perPage?: number;
			} = {},
		) => params,
	)
	.handler(async ({ data }): Promise<AnimeListResponse | null> => {
		try {
			const url = new URL(`${getApiUrl()}/anime/search`);

			if (data?.search) url.searchParams.append("name", data.search);
			if (data?.genres?.length)
				url.searchParams.append("genre", data.genres.join(","));
			if (data?.tags?.length)
				url.searchParams.append("tag", data.tags.join(","));
			if (data?.year) url.searchParams.append("year", data.year.toString());
			if (data?.season) url.searchParams.append("season", data.season);
			if (data?.format) url.searchParams.append("format", data.format);
			if (data?.status) url.searchParams.append("status", data.status);
			if (data?.source) url.searchParams.append("source_material", data.source);
			if (data?.country) url.searchParams.append("country", data.country);
			if (data?.epMin != null)
				url.searchParams.append("episodes_min", data.epMin.toString());
			if (data?.epMax != null)
				url.searchParams.append("episodes_max", data.epMax.toString());
			if (data?.durMin != null)
				url.searchParams.append("duration_min", data.durMin.toString());
			if (data?.durMax != null)
				url.searchParams.append("duration_max", data.durMax.toString());
			if (data?.sort) url.searchParams.append("sort", data.sort);
			if (data?.page) url.searchParams.append("page", data.page.toString());
			if (data?.perPage)
				url.searchParams.append("per_page", data.perPage.toString());

			const res = await fetch(url.toString());
			if (!res.ok) return null;
			return (await res.json()) as AnimeListResponse;
		} catch (err) {
			console.error("Error getCatalogAnimeFn:", err);
			return null;
		}
	});

export interface CharacterMentionRef {
	id: number;
	name: string;
	nativeName?: string;
	alternativeNames?: string[];
	image?: string;
	role?: string;
}

export interface CharacterVoiceActor {
	id?: number;
	name: string;
	nativeName?: string;
	image?: string;
	language?: string;
}

export interface CharacterAppearanceRef {
	id: number;
	title: string;
	cover?: string | null;
	year?: number | null;
	role?: string | null;
}

export interface CharacterDetail {
	id: number;
	name: string;
	nativeName?: string | null;
	alternativeNames?: string[];
	image?: string | null;
	description?: string | null;
	gender?: string | null;
	age?: string | null;
	bloodType?: string | null;
	birthday?: string | null;
	favourites?: number | null;
	siteUrl?: string | null;
	role?: string | null;
	voiceActor?: CharacterVoiceActor | null;
	relatedCharacters?: CharacterMentionRef[];
	appearances?: CharacterAppearanceRef[];
}

export interface CharacterDetailResponse {
	ok: boolean;
	data?: CharacterDetail;
}

export const getCharacterDetailsFn = createServerFn({ method: "GET" })
	.inputValidator((params: { id: number; mediaId?: number }) => params)
	.handler(async ({ data }): Promise<CharacterDetail | null> => {
		try {
			const url = new URL(`${getApiUrl()}/anime/character/${data.id}`);
			if (data.mediaId && data.mediaId > 0) {
				url.searchParams.set("mediaId", String(data.mediaId));
			}
			const res = await fetch(url.toString());
			if (!res.ok) return null;
			const payload = (await res.json()) as CharacterDetailResponse;
			return payload?.ok ? (payload.data ?? null) : null;
		} catch (err) {
			console.error("Error getCharacterDetailsFn:", err);
			return null;
		}
	});

export interface StaffWorkRef {
	id: number;
	title: string;
	cover?: string | null;
	role?: string | null;
	year?: number | null;
}

export interface StaffVoicedCharacterRef {
	id: number;
	name: string;
	nativeName?: string | null;
	image?: string | null;
	role?: string | null;
	animeId?: number | null;
	animeTitle?: string | null;
	animeCover?: string | null;
	year?: number | null;
}

export interface StaffDetail {
	id: number;
	name: string;
	nativeName?: string | null;
	image?: string | null;
	description?: string | null;
	language?: string | null;
	gender?: string | null;
	age?: number | null;
	birthday?: string | null;
	homeTown?: string | null;
	occupations?: string[];
	favourites?: number | null;
	siteUrl?: string | null;
	works?: StaffWorkRef[];
	voicedCharacters?: StaffVoicedCharacterRef[];
}

export interface StaffDetailResponse {
	ok: boolean;
	data?: StaffDetail;
}

export const getStaffDetailsFn = createServerFn({ method: "GET" })
	.inputValidator((params: { id: number }) => params)
	.handler(async ({ data }): Promise<StaffDetail | null> => {
		try {
			const res = await fetch(`${getApiUrl()}/anime/staff/${data.id}`);
			if (!res.ok) return null;
			const payload = (await res.json()) as StaffDetailResponse;
			return payload?.ok ? (payload.data ?? null) : null;
		} catch (err) {
			console.error("Error getStaffDetailsFn:", err);
			return null;
		}
	});

export interface StudioWorkRef {
	id: number;
	title: string;
	cover?: string | null;
	year?: number | null;
	format?: string | null;
}

export interface StudioDetail {
	id: number;
	name: string;
	isAnimationStudio?: boolean;
	favourites?: number | null;
	siteUrl?: string | null;
	works?: StudioWorkRef[];
}

export interface StudioDetailResponse {
	ok: boolean;
	data?: StudioDetail;
}

export const getStudioDetailsFn = createServerFn({ method: "GET" })
	.inputValidator((params: { id: number }) => params)
	.handler(async ({ data }): Promise<StudioDetail | null> => {
		try {
			const res = await fetch(`${getApiUrl()}/anime/studio/${data.id}`);
			if (!res.ok) return null;
			const payload = (await res.json()) as StudioDetailResponse;
			return payload?.ok ? (payload.data ?? null) : null;
		} catch (err) {
			console.error("Error getStudioDetailsFn:", err);
			return null;
		}
	});

export interface AnimePreviewRef {
	id: number;
	title: string;
	cover?: string | null;
	year?: number | null;
	format?: string | null;
	episodes?: number | null;
	score?: number | null;
}

export interface AnimePreviewResponse {
	ok: boolean;
	data?: AnimePreviewRef;
}

export const getAnimePreviewFn = createServerFn({ method: "GET" })
	.inputValidator((params: { id: number }) => params)
	.handler(async ({ data }): Promise<AnimePreviewRef | null> => {
		try {
			const res = await fetch(`${getApiUrl()}/anime/media-preview/${data.id}`);
			if (!res.ok) return null;
			const payload = (await res.json()) as AnimePreviewResponse;
			return payload?.ok ? (payload.data ?? null) : null;
		} catch (err) {
			console.error("Error getAnimePreviewFn:", err);
			return null;
		}
	});
