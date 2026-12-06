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
	{ value: "WINTER", label: "Inverno" },
	{ value: "SPRING", label: "Primavera" },
	{ value: "SUMMER", label: "Verão" },
	{ value: "FALL", label: "Outono" },
] as const;

export const formatOptions = [
	{ value: "TV", label: "TV" },
	{ value: "TV_SHORT", label: "TV Curta" },
	{ value: "MOVIE", label: "Filme" },
	{ value: "OVA", label: "OVA" },
	{ value: "ONA", label: "ONA" },
	{ value: "SPECIAL", label: "Especial" },
	{ value: "MUSIC", label: "Música" },
] as const;

export const statusOptions = [
	{ value: "RELEASING", label: "Em exibição" },
	{ value: "FINISHED", label: "Finalizado" },
	{ value: "NOT_YET_RELEASED", label: "Em breve" },
	{ value: "CANCELLED", label: "Cancelado" },
	{ value: "HIATUS", label: "Em hiato" },
] as const;

export const sortOptions = [
	{ value: "POPULARITY_DESC", label: "Popularidade" },
	{ value: "TRENDING_DESC", label: "Em alta" },
	{ value: "SCORE_DESC", label: "Melhor nota" },
	{ value: "START_DATE_DESC", label: "Mais recentes" },
	{ value: "TITLE_ROMAJI", label: "Título (A-Z)" },
] as const;

export const sourceOptions = [
	{ value: "ORIGINAL", label: "Original" },
	{ value: "MANGA", label: "Mangá" },
	{ value: "LIGHT_NOVEL", label: "Light Novel" },
	{ value: "VISUAL_NOVEL", label: "Visual Novel" },
	{ value: "VIDEO_GAME", label: "Video Game" },
	{ value: "NOVEL", label: "Novel" },
	{ value: "DOUJINSHI", label: "Doujinshi" },
	{ value: "ANIME", label: "Anime" },
	{ value: "WEB_NOVEL", label: "Web Novel" },
	{ value: "LIVE_ACTION", label: "Live Action" },
	{ value: "GAME", label: "Jogo" },
	{ value: "COMIC", label: "Quadrinho" },
	{ value: "MULTIMEDIA_PROJECT", label: "Projeto Multimídia" },
	{ value: "PICTURE_BOOK", label: "Livro Ilustrado" },
	{ value: "OTHER", label: "Outro" },
] as const;

export const countryOptions = [
	{ value: "JP", label: "Japão" },
	{ value: "KR", label: "Coreia do Sul" },
	{ value: "CN", label: "China" },
	{ value: "TW", label: "Taiwan" },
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
