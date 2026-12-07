// AniList-style catalog search params. Persisted in the URL via TanStack Router.

export type CatalogSeason = "WINTER" | "SPRING" | "SUMMER" | "FALL";

export type CatalogFormat =
	| "TV"
	| "TV_SHORT"
	| "MOVIE"
	| "OVA"
	| "ONA"
	| "SPECIAL"
	| "MUSIC";

export type CatalogStatus =
	| "RELEASING"
	| "FINISHED"
	| "NOT_YET_RELEASED"
	| "CANCELLED"
	| "HIATUS";

export type CatalogSource =
	| "ORIGINAL"
	| "MANGA"
	| "LIGHT_NOVEL"
	| "VISUAL_NOVEL"
	| "VIDEO_GAME"
	| "NOVEL"
	| "DOUJINSHI"
	| "ANIME"
	| "WEB_NOVEL"
	| "LIVE_ACTION"
	| "GAME"
	| "COMIC"
	| "MULTIMEDIA_PROJECT"
	| "PICTURE_BOOK"
	| "OTHER";

export type CatalogCountry = "JP" | "KR" | "CN" | "TW";

export type CatalogSort =
	| "POPULARITY_DESC"
	| "TRENDING_DESC"
	| "SCORE_DESC"
	| "START_DATE_DESC"
	| "TITLE_ROMAJI";

export type CatalogSearch = {
	/** Free-text title search. */
	search?: string;
	/** Comma-separated genre list. */
	genres?: string;
	/** Comma-separated tag list. */
	tags?: string;
	year?: number;
	season?: CatalogSeason;
	format?: CatalogFormat;
	status?: CatalogStatus;
	source?: CatalogSource | string;
	country?: CatalogCountry;
	epMin?: number;
	epMax?: number;
	durMin?: number;
	durMax?: number;
	sort?: CatalogSort;
	page?: number;
};

/** Normalized filter set passed around the catalog feature. */
export interface CatalogFilters {
	search: string;
	genres: string[];
	tags: string[];
	year?: number;
	season?: CatalogSeason;
	format?: CatalogFormat;
	status?: CatalogStatus;
	source?: CatalogSource | string;
	country?: CatalogCountry;
	epMin?: number;
	epMax?: number;
	durMin?: number;
	durMax?: number;
	sort: CatalogSort;
}

export interface CatalogLoaderData {
	filters: CatalogFilters;
	currentPage: number;
}
