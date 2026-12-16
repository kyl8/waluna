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
		}),
		[locale],
	);
}
