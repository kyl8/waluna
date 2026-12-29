export const fallbackGenres = [
	"Action",
	"Adventure",
	"Drama",
	"Fantasy",
	"Sci-Fi",
	"Supernatural",
];

export const DEFAULT_SORT = "POPULARITY_DESC" as const;

export const seasonOptions = [
	{ value: "WINTER", labelKey: "catalog.season.winter" },
	{ value: "SPRING", labelKey: "catalog.season.spring" },
	{ value: "SUMMER", labelKey: "catalog.season.summer" },
	{ value: "FALL", labelKey: "catalog.season.fall" },
] as const;

export const formatOptions = [
	{ value: "TV", labelKey: "catalog.format.tv" },
	{ value: "TV_SHORT", labelKey: "catalog.format.tvShort" },
	{ value: "MOVIE", labelKey: "catalog.format.movie" },
	{ value: "OVA", labelKey: "catalog.format.ova" },
	{ value: "ONA", labelKey: "catalog.format.ona" },
	{ value: "SPECIAL", labelKey: "catalog.format.special" },
	{ value: "MUSIC", labelKey: "catalog.format.music" },
] as const;

export const statusOptions = [
	{ value: "RELEASING", labelKey: "catalog.status.releasing" },
	{ value: "FINISHED", labelKey: "catalog.status.finished" },
	{ value: "NOT_YET_RELEASED", labelKey: "catalog.status.notYetReleased" },
	{ value: "CANCELLED", labelKey: "catalog.status.cancelled" },
	{ value: "HIATUS", labelKey: "catalog.status.hiatus" },
] as const;

export const sortOptions = [
	{ value: "POPULARITY_DESC", labelKey: "catalog.sort.popularity" },
	{ value: "TRENDING_DESC", labelKey: "catalog.sort.trending" },
	{ value: "SCORE_DESC", labelKey: "catalog.sort.score" },
	{ value: "START_DATE_DESC", labelKey: "catalog.sort.startDate" },
	{ value: "TITLE_ROMAJI", labelKey: "catalog.sort.titleRomaji" },
] as const;

export const sourceOptions = [
	{ value: "ORIGINAL", labelKey: "catalog.source.original" },
	{ value: "MANGA", labelKey: "catalog.source.manga" },
	{ value: "LIGHT_NOVEL", labelKey: "catalog.source.lightNovel" },
	{ value: "VISUAL_NOVEL", labelKey: "catalog.source.visualNovel" },
	{ value: "VIDEO_GAME", labelKey: "catalog.source.videoGame" },
	{ value: "NOVEL", labelKey: "catalog.source.novel" },
	{ value: "DOUJINSHI", labelKey: "catalog.source.doujinshi" },
	{ value: "ANIME", labelKey: "catalog.source.anime" },
	{ value: "WEB_NOVEL", labelKey: "catalog.source.webNovel" },
	{ value: "LIVE_ACTION", labelKey: "catalog.source.liveAction" },
	{ value: "GAME", labelKey: "catalog.source.game" },
	{ value: "COMIC", labelKey: "catalog.source.comic" },
	{
		value: "MULTIMEDIA_PROJECT",
		labelKey: "catalog.source.multimediaProject",
	},
	{ value: "PICTURE_BOOK", labelKey: "catalog.source.pictureBook" },
	{ value: "OTHER", labelKey: "catalog.source.other" },
] as const;

export const countryOptions = [
	{ value: "JP", labelKey: "catalog.country.jp" },
	{ value: "KR", labelKey: "catalog.country.kr" },
	{ value: "CN", labelKey: "catalog.country.cn" },
	{ value: "TW", labelKey: "catalog.country.tw" },
] as const;

/** Year list from next year down to 1960. */
export const yearOptions: number[] = (() => {
	const max = new Date().getFullYear() + 1;
	const years: number[] = [];
	for (let y = max; y >= 1960; y -= 1) years.push(y);
	return years;
})();

export const VALID_SEASONS = seasonOptions.map((o) => o.value);
export const VALID_FORMATS = formatOptions.map((o) => o.value);
export const VALID_STATUSES = statusOptions.map((o) => o.value);
export const VALID_SORTS = sortOptions.map((o) => o.value);
export const VALID_SOURCES = sourceOptions.map((o) => o.value);
export const VALID_COUNTRIES = countryOptions.map((o) => o.value);

/** Episode/duration range bounds for the advanced panel sliders. */
export const EPISODES_RANGE = { min: 1, max: 150 } as const;
export const DURATION_RANGE = { min: 1, max: 170 } as const;
