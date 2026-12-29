import { getUiLocale, t, type UiLocale } from "@/lib/i18n";

type SeasonKey = "winter" | "spring" | "summer" | "fall";

const SEASON_KEY_MAP: Record<string, SeasonKey> = {
	WINTER: "winter",
	INVERNO: "winter",
	SPRING: "spring",
	PRIMAVERA: "spring",
	SUMMER: "summer",
	VERAO: "summer",
	VERÃO: "summer",
	FALL: "fall",
	AUTUMN: "fall",
	OUTONO: "fall",
};

function normalizeSeasonLabel(
	value?: string | null,
	locale: UiLocale = getUiLocale(),
) {
	const raw = value?.trim();
	if (!raw) return "";
	const upper = raw.toUpperCase();
	const key = SEASON_KEY_MAP[upper];
	if (key === "winter") return t("season.winter", undefined, locale);
	if (key === "spring") return t("season.spring", undefined, locale);
	if (key === "summer") return t("season.summer", undefined, locale);
	if (key === "fall") return t("season.fall", undefined, locale);
	return raw;
}

export function formatAnimeSeason(
	season?: string | null,
	year?: string | number | null,
	locale: UiLocale = getUiLocale(),
) {
	const seasonLabel = normalizeSeasonLabel(season, locale);
	const yearLabel =
		year !== undefined && year !== null && String(year).trim() !== "?"
			? String(year).trim()
			: "";

	if (seasonLabel && yearLabel) return `${seasonLabel} ${yearLabel}`;
	return seasonLabel || yearLabel;
}
