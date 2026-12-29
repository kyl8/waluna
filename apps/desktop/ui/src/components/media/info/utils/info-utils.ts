import {
	getUiLocale,
	t,
	type TranslationKey,
	translateInfoTab,
	type UiLocale,
} from "@/lib/i18n";

const SEASON_KEY_MAP: Record<string, TranslationKey> = {
	WINTER: "infoPage.season.winter",
	INVERNO: "infoPage.season.winter",
	SPRING: "infoPage.season.spring",
	PRIMAVERA: "infoPage.season.spring",
	SUMMER: "infoPage.season.summer",
	VERAO: "infoPage.season.summer",
	FALL: "infoPage.season.fall",
	AUTUMN: "infoPage.season.fall",
	OUTONO: "infoPage.season.fall",
};

export function translateSeasonName(
	season?: string | null,
	locale: UiLocale = getUiLocale(),
): string {
	const raw = season?.trim();
	if (!raw) return "";
	const normalized = raw
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toUpperCase();
	const directKey = SEASON_KEY_MAP[normalized];
	if (directKey) return t(directKey, undefined, locale);
	for (const [token, key] of Object.entries(SEASON_KEY_MAP)) {
		if (normalized.includes(token)) return t(key, undefined, locale);
	}
	return raw;
}

export function formatLocalizedAnimeSeason(
	season?: string | null,
	year?: string | number | null,
	locale: UiLocale = getUiLocale(),
): string {
	const seasonLabel = translateSeasonName(season, locale);
	const yearLabel =
		year !== undefined && year !== null && String(year).trim() !== "?"
			? String(year).trim()
			: "";

	if (seasonLabel && yearLabel) return `${seasonLabel} ${yearLabel}`;
	return seasonLabel || yearLabel;
}

export function extractYouTubeId(url: string): string | null {
	try {
		const parsed = new URL(url);
		if (parsed.hostname.includes("youtube.com")) {
			if (parsed.pathname.includes("/embed/")) {
				return parsed.pathname.split("/").pop() || null;
			}
			return parsed.searchParams.get("v");
		}
		if (parsed.hostname.includes("youtu.be")) return parsed.pathname.slice(1);
	} catch {
		// Ignore malformed trailer URLs from upstream metadata.
	}
	return null;
}

export function heroImageOf(anime: {
	artwork?: {
		poster?: string;
		banner?: string;
		fanart?: string;
		fanartNoLogo?: string;
		fanartNoLogo2?: string;
	};
	fanartLogoless?: string;
	bannerImage?: string;
	coverImage?: string;
}) {
	return (
		anime.artwork?.fanartNoLogo ||
		anime.artwork?.fanartNoLogo2 ||
		anime.artwork?.fanart ||
		anime.fanartLogoless ||
		anime.bannerImage ||
		anime.artwork?.banner ||
		anime.coverImage ||
		""
	);
}

export function tabLabel(tab: string, locale?: UiLocale) {
	return translateInfoTab(tab, locale);
}
