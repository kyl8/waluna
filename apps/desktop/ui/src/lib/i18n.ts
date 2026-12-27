import { useMemo } from "react";

export type UiLocale = "pt-BR" | "en-US";

const TRANSLATIONS = {
	"pt-BR": {
		"common.play": "Assistir",
		"common.close": "Fechar",
		"common.unknown": "Desconhecido",
		"common.clearFilters": "Limpar filtros",
		"common.previous": "Anterior",
		"common.next": "Próxima",
		"common.go": "Ir",
		"info.tabs.episodes": "Episódios",
		"info.tabs.details": "Detalhes",
		"info.tabs.similar": "Semelhantes",
		"info.orderLabel": "Ordem",
		"info.orderOldest": "Mais antigos",
		"info.orderNewest": "Mais novos",
		"info.cast": "Elenco",
		"info.creators": "Criadores",
		"info.standardStream": "Episódio",
		"info.episodePrefix": "Ep {number}:",
		"info.pageOf": "Página {current} de {total}",
		"info.jumpEpisodePlaceholder": "Ir para ep...",
		"info.jumpEpisodeTitle": "Ir direto para o número do episódio",
		"info.jumpEpisodeAria": "Ir para o episódio número",
		"info.emptyEpisodes": "Nenhum episódio disponível.",
		"info.emptyRecommendations": "Nenhuma recomendação disponível.",
		"info.emptyGeneric": "Sem informações disponíveis.",
		"info.upcomingTitle": "Este anime ainda não lançou",
		"info.upcomingScheduled": "Estreia prevista",
		"info.upcomingUnannounced": "A data de estreia ainda não foi anunciada.",
		"info.upcomingTomorrow": "Estreia amanhã",
		"info.upcomingInDays": "Em {days} dias",
		"home.continueWatching": "Continuar assistindo",
		"home.viewLibrary": "Ver biblioteca",
		"home.popularThisSeason": "Populares nesta temporada",
		"home.trendingNow": "Em alta agora",
		"home.allTimePopular": "Mais populares",
		"home.comingSoon": "Em breve",
		"home.seeMore": "Ver mais",
		"home.scrollLeft": "Rolar fileira para a esquerda",
		"home.scrollRight": "Rolar fileira para a direita",
		"home.featuredLoading": "Carregando animes em destaque",
		"home.featuredUnavailable": "Animes em destaque indisponíveis",
		"torrents.noneFound": "Nenhum torrent encontrado",
		"torrents.noneFoundHint":
			"Tente remover os filtros aplicados ou ajustar o número do episódio.",
		"torrents.noneAutoSelect": "Nenhum torrent disponível para seleção automática.",
		"torrents.searchPlaceholder": "Buscar por título ou colar magnet",
		"torrents.episode": "Episódio",
		"torrents.episodePlaceholder": "Episódio",
		"torrents.videoType": "Tipo",
		"torrents.videoCodec": "Codec de vídeo",
		"torrents.videoType.all": "Todos",
		"torrents.videoType.other": "Outro",
		"torrents.videoType.vhs": "VHS",
		"torrents.videoType.laserDisc": "LaserDisc",
		"torrents.videoType.tvEncode": "TV - Codificado",
		"torrents.videoType.tvRaw": "TV - Original",
		"torrents.videoType.dvdRemux": "DVD - Remux",
		"torrents.videoType.dvdEncode": "DVD - Codificado",
		"torrents.videoType.webMini": "WEB - Compacto",
		"torrents.videoType.webEncode": "WEB - Codificado",
		"torrents.videoType.webDl": "WEB-DL",
		"torrents.videoType.bdDisc": "Blu-ray - Disco",
		"torrents.videoType.bdMini": "Blu-ray - Compacto",
		"torrents.videoType.bdEncode": "Blu-ray - Codificado",
		"torrents.videoType.bdRemux": "Blu-ray - Remux",
		"torrents.videoType.hybrid": "Híbrido",
		"torrents.videoType.dvdDisc": "DVD - Disco",
		"torrents.videoCodec.all": "Qualquer codec",
		"torrents.videoCodec.other": "Outro",
		"torrents.videoCodec.h264": "H.264",
		"torrents.videoCodec.h265": "H.265",
		"torrents.videoCodec.av1": "AV1",
		"torrents.videoCodec.vp9": "VP9",
		"torrents.autoSelect": "Selecionar torrent automaticamente",
		"torrents.starting": "Iniciando…",
		"torrents.selectTitle": "Selecionar fonte para o episódio {episode}",
		"torrents.selectDescription": "Escolha um torrent para baixar e iniciar a reprodução.",
		"torrents.readingMetadata": "Lendo metadados do torrent",
		"torrents.resolveHint": "O player continuará assim que os arquivos forem identificados.",
		"torrents.backToResults": "Voltar aos resultados",
		"torrents.multiFile": "Torrent com vários arquivos",
		"torrents.recommended": "Recomendado",
		"torrents.batch": "Temporada completa",
		"torrents.seeders": "Seeders",
		"torrents.dualAudio": "Áudio duplo",
		"torrents.hardSub": "Legenda fixa",
		"torrents.updated": "Atualizado",
		"analytics.overview": "Visão geral",
	},
	"en-US": {
		"common.play": "Play",
		"common.close": "Close",
		"common.unknown": "Unknown",
		"common.clearFilters": "Clear filters",
		"common.previous": "Previous",
		"common.next": "Next",
		"common.go": "Go",
		"info.tabs.episodes": "Episodes",
		"info.tabs.details": "Details",
		"info.tabs.similar": "More Like This",
		"info.orderLabel": "Order",
		"info.orderOldest": "Oldest",
		"info.orderNewest": "Newest",
		"info.cast": "Cast",
		"info.creators": "Creators",
		"info.standardStream": "Standard Stream",
		"info.episodePrefix": "Ep {number}:",
		"info.pageOf": "Page {current} of {total}",
		"info.jumpEpisodePlaceholder": "Jump to ep...",
		"info.jumpEpisodeTitle": "Jump directly to an episode number",
		"info.jumpEpisodeAria": "Jump to episode number",
		"info.emptyEpisodes": "No Episodes information available.",
		"info.emptyRecommendations": "No Recommendations information available.",
		"info.emptyGeneric": "No information available.",
		"info.upcomingTitle": "This anime hasn't aired yet",
		"info.upcomingScheduled": "Expected premiere",
		"info.upcomingUnannounced": "Release date has not been announced yet.",
		"info.upcomingTomorrow": "Premieres tomorrow",
		"info.upcomingInDays": "In {days} days",
		"home.continueWatching": "Continue watching",
		"home.viewLibrary": "View library",
		"home.popularThisSeason": "Popular this season",
		"home.trendingNow": "Trending now",
		"home.allTimePopular": "All-time popular",
		"home.comingSoon": "Coming soon",
		"home.seeMore": "See more",
		"home.scrollLeft": "Scroll row left",
		"home.scrollRight": "Scroll row right",
		"home.featuredLoading": "Loading featured anime",
		"home.featuredUnavailable": "Featured anime unavailable",
		"torrents.noneFound": "No torrents found",
		"torrents.noneFoundHint":
			"Try removing the structured filters or adjusting the episode number.",
		"torrents.noneAutoSelect": "No torrents available for auto-select.",
		"torrents.searchPlaceholder": "Search by title or paste magnet",
		"torrents.episode": "Episode",
		"torrents.episodePlaceholder": "Episode",
		"torrents.videoType": "Type",
		"torrents.videoCodec": "Video codec",
		"torrents.videoType.all": "All",
		"torrents.videoType.other": "Other",
		"torrents.videoType.vhs": "VHS",
		"torrents.videoType.laserDisc": "LaserDisc",
		"torrents.videoType.tvEncode": "TV - Encode",
		"torrents.videoType.tvRaw": "TV - Raw",
		"torrents.videoType.dvdRemux": "DVD - Remux",
		"torrents.videoType.dvdEncode": "DVD - Encode",
		"torrents.videoType.webMini": "WEB - Mini",
		"torrents.videoType.webEncode": "WEB - Encode",
		"torrents.videoType.webDl": "WEB-DL",
		"torrents.videoType.bdDisc": "BD - Disc",
		"torrents.videoType.bdMini": "BD - Mini",
		"torrents.videoType.bdEncode": "BD - Encode",
		"torrents.videoType.bdRemux": "BD - Remux",
		"torrents.videoType.hybrid": "Hybrid",
		"torrents.videoType.dvdDisc": "DVD - Disc",
		"torrents.videoCodec.all": "Any codec",
		"torrents.videoCodec.other": "Other",
		"torrents.videoCodec.h264": "H.264",
		"torrents.videoCodec.h265": "H.265",
		"torrents.videoCodec.av1": "AV1",
		"torrents.videoCodec.vp9": "VP9",
		"torrents.autoSelect": "Auto Select Torrent",
		"torrents.starting": "Starting…",
		"torrents.selectTitle": "Select source for episode {episode}",
		"torrents.selectDescription": "Choose a torrent to download and start playback.",
		"torrents.readingMetadata": "Reading torrent metadata",
		"torrents.resolveHint": "The player will continue once files are resolved.",
		"torrents.backToResults": "Back to results",
		"torrents.multiFile": "Multi-file torrent",
		"torrents.recommended": "Recommended",
		"torrents.batch": "Batch",
		"torrents.seeders": "Seeders",
		"torrents.dualAudio": "Dual Audio",
		"torrents.hardSub": "Hardsub",
		"torrents.updated": "Updated",
		"analytics.overview": "Overview",
	},
} as const;

export type TranslationKey = keyof (typeof TRANSLATIONS)["pt-BR"];

const PERSON_ROLE_MAP_PT: Record<string, string> = {
	main: "Principal",
	supporting: "Coadjuvante",
	background: "Figurante",
	cast: "Elenco",
	director: "Diretor",
	"chief director": "Diretor-chefe",
	"assistant director": "Assistente de direção",
	"episode director": "Diretor de episódio",
	"original creator": "Criador original",
	"original story": "História original",
	"series composition": "Composição da série",
	script: "Roteiro",
	screenplay: "Roteiro",
	music: "Trilha sonora",
	"character design": "Design de personagens",
	"chief animation director": "Diretor-chefe de animação",
	"animation director": "Diretor de animação",
	"art director": "Diretor de arte",
	"sound director": "Diretor de som",
	"director of photography": "Diretor de fotografia",
	producer: "Produtor",
	"executive producer": "Produtor executivo",
	creator: "Criador",
	author: "Autor",
	illustrator: "Ilustrador",
	"theme song performance": "Tema musical",
};

export function normalizeUiLocale(locale?: string | null): UiLocale {
	const normalized = (locale || "").trim().toLowerCase();
	if (normalized.startsWith("en")) return "en-US";
	return "pt-BR";
}

export function getUiLocale(): UiLocale {
	if (typeof document !== "undefined") {
		const htmlLang = document.documentElement.lang?.trim();
		if (htmlLang) return normalizeUiLocale(htmlLang);
	}
	return "pt-BR";
}

export function t(
	key: TranslationKey,
	vars?: Record<string, string | number>,
	locale: UiLocale = getUiLocale(),
): string {
	let text: string = TRANSLATIONS[locale][key] ?? TRANSLATIONS["pt-BR"][key];
	if (!vars) return text;
	for (const [name, value] of Object.entries(vars)) {
		text = text.replaceAll(`{${name}}`, String(value));
	}
	return text;
}

export function translateInfoTab(
	tab: string,
	locale: UiLocale = getUiLocale(),
): string {
	if (tab === "Episodes") return t("info.tabs.episodes", undefined, locale);
	if (tab === "Relations") return t("info.tabs.details", undefined, locale);
	if (tab === "Recommendations") return t("info.tabs.similar", undefined, locale);
	return tab;
}

export function translateEmptyStateType(
	type: string,
	locale: UiLocale = getUiLocale(),
): string {
	const normalized = type.trim().toLowerCase();
	if (normalized === "episodes" || normalized === "episódios") {
		return t("info.emptyEpisodes", undefined, locale);
	}
	if (normalized === "recommendations" || normalized === "recomendações") {
		return t("info.emptyRecommendations", undefined, locale);
	}
	return t("info.emptyGeneric", undefined, locale);
}

export function translatePersonRole(
	role?: string,
	locale: UiLocale = getUiLocale(),
): string {
	const normalized = String(role || "")
		.replace(/[_-]+/g, " ")
		.replace(/\s+/g, " ")
		.trim();
	if (!normalized) return "";
	if (locale === "pt-BR") {
		const mapped = PERSON_ROLE_MAP_PT[normalized.toLowerCase()];
		if (mapped) return mapped;
	}
	return normalized
		.toLocaleLowerCase("en-US")
		.replace(/(^|\s)\p{L}/gu, (match) => match.toUpperCase());
}

const GENRE_MAP_PT: Record<string, string> = {
	action: "Ação",
	acao: "Ação",
	adventure: "Aventura",
	aventura: "Aventura",
	comedy: "Comédia",
	comedia: "Comédia",
	drama: "Drama",
	ecchi: "Ecchi",
	fantasy: "Fantasia",
	fantasia: "Fantasia",
	horror: "Terror",
	terror: "Terror",
	"mahou shoujo": "Mahou Shoujo",
	mecha: "Mecha",
	music: "Música",
	musica: "Música",
	mystery: "Mistério",
	misterio: "Mistério",
	psychological: "Psicológico",
	psicologico: "Psicológico",
	romance: "Romance",
	"sci-fi": "Ficção Científica",
	scifi: "Ficção Científica",
	"science fiction": "Ficção Científica",
	"ficcao cientifica": "Ficção Científica",
	"slice of life": "Cotidiano",
	cotidiano: "Cotidiano",
	sports: "Esportes",
	esportes: "Esportes",
	supernatural: "Sobrenatural",
	sobrenatural: "Sobrenatural",
	thriller: "Suspense",
	suspense: "Suspense",
	crime: "Crime",
	family: "Família",
	familia: "Família",
	history: "Histórico",
	historico: "Histórico",
	kids: "Infantil",
	infantil: "Infantil",
	war: "Guerra",
	guerra: "Guerra",
	politics: "Política",
	politica: "Política",
	western: "Faroeste",
	documentary: "Documentário",
	documentario: "Documentário",
	hentai: "Hentai",
	"action & adventure": "Ação e Aventura",
	"sci-fi & fantasy": "Ficção Científica e Fantasia",
	"war & politics": "Guerra e Política",
};

const GENRE_MAP_EN: Record<string, string> = {
	action: "Action",
	acao: "Action",
	adventure: "Adventure",
	aventura: "Adventure",
	comedy: "Comedy",
	comedia: "Comedy",
	drama: "Drama",
	ecchi: "Ecchi",
	fantasy: "Fantasy",
	fantasia: "Fantasy",
	horror: "Horror",
	terror: "Horror",
	"mahou shoujo": "Mahou Shoujo",
	mecha: "Mecha",
	music: "Music",
	musica: "Music",
	mystery: "Mystery",
	misterio: "Mystery",
	psychological: "Psychological",
	psicologico: "Psychological",
	romance: "Romance",
	"sci-fi": "Sci-Fi",
	scifi: "Sci-Fi",
	"science fiction": "Sci-Fi",
	"ficcao cientifica": "Sci-Fi",
	"slice of life": "Slice of Life",
	cotidiano: "Slice of Life",
	sports: "Sports",
	esportes: "Sports",
	supernatural: "Supernatural",
	sobrenatural: "Supernatural",
	thriller: "Thriller",
	suspense: "Thriller",
	crime: "Crime",
	family: "Family",
	familia: "Family",
	history: "History",
	historico: "History",
	kids: "Kids",
	infantil: "Kids",
	war: "War",
	guerra: "War",
	politics: "Politics",
	politica: "Politics",
	western: "Western",
	documentary: "Documentary",
	documentario: "Documentary",
	hentai: "Hentai",
};

const STATUS_MAP_PT: Record<string, string> = {
	RELEASING: "Em exibição",
	CURRENTLY_AIRING: "Em exibição",
	AIRING: "Em exibição",
	FINISHED: "Finalizado",
	FINISHED_AIRING: "Finalizado",
	COMPLETED: "Finalizado",
	NOT_YET_RELEASED: "Em breve",
	NOT_YET_AIRED: "Em breve",
	UPCOMING: "Em breve",
	CANCELLED: "Cancelado",
	CANCELED: "Cancelado",
	HIATUS: "Em hiato",
};

const STATUS_MAP_EN: Record<string, string> = {
	RELEASING: "Airing",
	CURRENTLY_AIRING: "Airing",
	AIRING: "Airing",
	FINISHED: "Finished",
	FINISHED_AIRING: "Finished",
	COMPLETED: "Finished",
	NOT_YET_RELEASED: "Upcoming",
	NOT_YET_AIRED: "Upcoming",
	UPCOMING: "Upcoming",
	CANCELLED: "Cancelled",
	CANCELED: "Cancelled",
	HIATUS: "Hiatus",
};

const FORMAT_MAP_PT: Record<string, string> = {
	TV: "Série",
	TV_SHORT: "TV Curta",
	MOVIE: "Filme",
	OVA: "OVA",
	ONA: "ONA",
	SPECIAL: "Especial",
	MUSIC: "Música",
};

const FORMAT_MAP_EN: Record<string, string> = {
	TV: "TV",
	TV_SHORT: "TV Short",
	MOVIE: "Movie",
	OVA: "OVA",
	ONA: "ONA",
	SPECIAL: "Special",
	MUSIC: "Music",
};

const TAG_CATEGORY_SEGMENT_PT: Record<string, string> = {
	cast: "Elenco",
	"main cast": "Elenco principal",
	traits: "Traços",
	demographic: "Demografia",
	setting: "Cenário",
	scene: "Ambiente",
	time: "Época",
	universe: "Universo",
	technical: "Técnico",
	theme: "Tema",
	action: "Ação",
	arts: "Artes",
	comedy: "Comédia",
	drama: "Drama",
	fantasy: "Fantasia",
	game: "Jogos",
	"other-organisations": "Organizações",
	"other-vehicles": "Veículos",
	other: "Outros",
	romance: "Romance",
	"sci-fi": "Ficção Científica",
	"slice of life": "Cotidiano",
	"sexual content": "Conteúdo adulto",
};

function normalizeLookupKey(raw: string): string {
	return raw
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.trim()
		.toLowerCase();
}

export function translateGenre(
	genre: string,
	locale: UiLocale = getUiLocale(),
): string {
	const trimmed = genre.trim();
	if (!trimmed) return "";
	const key = normalizeLookupKey(trimmed);
	const map = locale === "en-US" ? GENRE_MAP_EN : GENRE_MAP_PT;
	return map[key] ?? trimmed;
}

export function translateAnimeStatus(
	status?: string | null,
	locale: UiLocale = getUiLocale(),
): string {
	const trimmed = (status || "").trim();
	if (!trimmed) return "";
	const key = trimmed.toUpperCase().replace(/[\s-]+/g, "_");
	const map = locale === "en-US" ? STATUS_MAP_EN : STATUS_MAP_PT;
	return map[key] ?? trimmed;
}

export function translateAnimeFormat(
	format?: string | null,
	locale: UiLocale = getUiLocale(),
): string {
	const trimmed = (format || "").trim();
	if (!trimmed) return "";
	const key = trimmed.toUpperCase().replace(/[\s-]+/g, "_");
	const map = locale === "en-US" ? FORMAT_MAP_EN : FORMAT_MAP_PT;
	return map[key] ?? trimmed;
}

export function translateTagCategory(
	category: string,
	locale: UiLocale = getUiLocale(),
): string {
	const trimmed = category.trim();
	if (!trimmed) return "";

	const dashIndex = trimmed.indexOf("-");
	const parts =
		dashIndex === -1
			? [trimmed]
			: [trimmed.slice(0, dashIndex).trim(), trimmed.slice(dashIndex + 1).trim()].filter(
					Boolean,
				);

	if (locale === "en-US") return parts.join(" · ");

	const normalizedWhole = normalizeLookupKey(trimmed);
	if (TAG_CATEGORY_SEGMENT_PT[normalizedWhole]) {
		return TAG_CATEGORY_SEGMENT_PT[normalizedWhole];
	}

	return parts
		.map((segment) => {
			const normalized = normalizeLookupKey(segment);
			if (TAG_CATEGORY_SEGMENT_PT[normalized]) {
				return TAG_CATEGORY_SEGMENT_PT[normalized];
			}
			if (segment.includes("-")) {
				return segment
					.split("-")
					.map((sub) => {
						const cleaned = sub.trim();
						return (
							TAG_CATEGORY_SEGMENT_PT[normalizeLookupKey(cleaned)] ?? cleaned
						);
					})
					.join(" · ");
			}
			return segment;
		})
		.join(" · ");
}

export function useI18n(preferredLocale?: string | null) {
	const locale = preferredLocale
		? normalizeUiLocale(preferredLocale)
		: getUiLocale();
	return useMemo(
		() => ({
			locale,
			t: (key: TranslationKey, vars?: Record<string, string | number>) =>
				t(key, vars, locale),
			translateInfoTab: (tab: string) => translateInfoTab(tab, locale),
			translateEmptyStateType: (type: string) =>
				translateEmptyStateType(type, locale),
			translatePersonRole: (role?: string) => translatePersonRole(role, locale),
			translateGenre: (genre: string) => translateGenre(genre, locale),
			translateAnimeStatus: (status?: string | null) =>
				translateAnimeStatus(status, locale),
			translateAnimeFormat: (format?: string | null) =>
				translateAnimeFormat(format, locale),
			translateTagCategory: (category: string) =>
				translateTagCategory(category, locale),
		}),
		[locale],
	);
}
