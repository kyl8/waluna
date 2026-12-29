import {
	getUiLocale,
	normalizeUiLocale,
	t,
	type UiLocale,
} from "@/lib/i18n";
import { translateSeasonName } from "./info-utils";

export interface UpcomingReleaseSource {
	status?: string;
	statusLabel?: string;
	season?: string;
	seasonLabel?: string;
	year?: string | number;
	startDate?: string;
	startDateParts?: {
		year?: number;
		month?: number;
		day?: number;
	};
}

export interface UpcomingReleaseInfo {
	title: string;
	description: string;
	scheduleLabel: string | null;
	countdownLabel: string | null;
}

const MONTHS_PT = [
	"janeiro",
	"fevereiro",
	"março",
	"abril",
	"maio",
	"junho",
	"julho",
	"agosto",
	"setembro",
	"outubro",
	"novembro",
	"dezembro",
];

const MONTHS_EN = [
	"January",
	"February",
	"March",
	"April",
	"May",
	"June",
	"July",
	"August",
	"September",
	"October",
	"November",
	"December",
];

function seasonLabelForLocale(raw?: string, locale: UiLocale = "pt-BR"): string {
	return translateSeasonName(raw, locale);
}

function seasonStartMonth(raw?: string): number | null {
	const value = (raw || "").trim().toUpperCase();
	if (value.includes("WINTER") || value.includes("INVERNO")) return 1;
	if (value.includes("SPRING") || value.includes("PRIMAVERA")) return 4;
	if (value.includes("SUMMER") || value.includes("VERÃO") || value.includes("VERAO")) return 7;
	if (value.includes("FALL") || value.includes("AUTUMN") || value.includes("OUTONO")) return 10;
	return null;
}

function parseStartDateParts(
	anime: UpcomingReleaseSource,
): { year: number; month?: number; day?: number } | null {
	const parts = anime.startDateParts;
	if (parts && Number.isFinite(parts.year) && (parts.year ?? 0) > 1900) {
		const year = Math.trunc(parts.year!);
		const month =
			parts.month && parts.month >= 1 && parts.month <= 12
				? Math.trunc(parts.month)
				: undefined;
		const day =
			month && parts.day && parts.day >= 1 && parts.day <= 31
				? Math.trunc(parts.day)
				: undefined;
		return { year, month, day };
	}

	const raw = (anime.startDate || "").trim();
	if (!raw || raw === "?") return null;

	// dd/mm/yyyy
	const dmy = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
	if (dmy) {
		return {
			day: Number(dmy[1]),
			month: Number(dmy[2]),
			year: Number(dmy[3]),
		};
	}

	// yyyy-mm-dd
	const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
	if (iso) {
		return {
			year: Number(iso[1]),
			month: Number(iso[2]),
			day: Number(iso[3]),
		};
	}

	// mm/yyyy
	const my = raw.match(/^(\d{1,2})\/(\d{4})$/);
	if (my) {
		return {
			month: Number(my[1]),
			year: Number(my[2]),
		};
	}

	// yyyy
	const yOnly = raw.match(/^(\d{4})$/);
	if (yOnly) {
		return { year: Number(yOnly[1]) };
	}

	return null;
}

function parseYear(raw?: string | number): number | null {
	if (typeof raw === "number" && Number.isFinite(raw) && raw > 1900) {
		return Math.trunc(raw);
	}
	const match = String(raw ?? "").match(/\b(\d{4})\b/);
	return match ? Number(match[1]) : null;
}

function capitalize(text: string): string {
	return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

export function resolveUpcomingRelease(
	anime?: UpcomingReleaseSource | null,
	now: Date = new Date(),
	locale: UiLocale = getUiLocale(),
): UpcomingReleaseInfo | null {
	if (!anime) return null;

	const statusRaw = `${anime.status ?? ""} ${anime.statusLabel ?? ""}`
		.trim()
		.toUpperCase();
	const explicitlyUpcoming =
		statusRaw.includes("NOT_YET_RELEASED") ||
		statusRaw.includes("UPCOMING") ||
		statusRaw.includes("EM BREVE") ||
		statusRaw.includes("NÃO LANÇADO") ||
		statusRaw.includes("NAO LANCADO");

	const todayStart = new Date(
		now.getFullYear(),
		now.getMonth(),
		now.getDate(),
	);
	const currentYear = todayStart.getFullYear();
	const currentMonth = todayStart.getMonth() + 1;

	const dateParts = parseStartDateParts(anime);
	const fallbackYear = parseYear(anime.year);
	const effectiveYear = dateParts?.year ?? fallbackYear;
	const seasonFormatted = seasonLabelForLocale(
		anime.seasonLabel || anime.season,
		locale,
	);
	const seasonMonth = seasonStartMonth(anime.season || anime.seasonLabel);

	let dateIsFuture = false;
	let daysUntil: number | null = null;

	if (dateParts?.year && dateParts.month && dateParts.day) {
		const releaseDate = new Date(
			dateParts.year,
			dateParts.month - 1,
			dateParts.day,
		);
		const diffMs = releaseDate.getTime() - todayStart.getTime();
		if (diffMs > 0) {
			dateIsFuture = true;
			daysUntil = Math.ceil(diffMs / 86_400_000);
		}
	} else if (dateParts?.year && dateParts.month) {
		dateIsFuture =
			dateParts.year > currentYear ||
			(dateParts.year === currentYear && dateParts.month > currentMonth);
	} else if (effectiveYear && seasonMonth) {
		dateIsFuture =
			effectiveYear > currentYear ||
			(effectiveYear === currentYear && seasonMonth > currentMonth);
	} else if (effectiveYear) {
		dateIsFuture = effectiveYear > currentYear;
	}

	if (!explicitlyUpcoming && !dateIsFuture) {
		return null;
	}

	const normalizedLocale = normalizeUiLocale(locale);
	const isEnglish = normalizedLocale.toLowerCase().startsWith("en");
	const isPortuguese = normalizedLocale.toLowerCase().startsWith("pt");
	const months = isEnglish ? MONTHS_EN : MONTHS_PT;
	let scheduleLabel: string | null = null;

	if (dateParts?.year && dateParts.month && dateParts.day) {
		if (isEnglish) {
			const monthName = months[dateParts.month - 1];
			if (monthName) {
				scheduleLabel = `${monthName} ${dateParts.day}, ${dateParts.year}`;
			}
		} else if (isPortuguese) {
			const monthName = months[dateParts.month - 1];
			if (monthName) {
				scheduleLabel = `${dateParts.day} de ${monthName} de ${dateParts.year}`;
			}
		} else {
			scheduleLabel = new Intl.DateTimeFormat(normalizedLocale, {
				year: "numeric",
				month: "long",
				day: "numeric",
			}).format(new Date(dateParts.year, dateParts.month - 1, dateParts.day));
		}
	} else if (dateParts?.year && dateParts.month) {
		if (isEnglish) {
			const monthName = months[dateParts.month - 1];
			if (monthName) {
				scheduleLabel = `${monthName} ${dateParts.year}`;
			}
		} else if (isPortuguese) {
			const monthName = months[dateParts.month - 1];
			if (monthName) {
				scheduleLabel = `${capitalize(monthName)} de ${dateParts.year}`;
			}
		} else {
			scheduleLabel = new Intl.DateTimeFormat(normalizedLocale, {
				year: "numeric",
				month: "long",
			}).format(new Date(dateParts.year, dateParts.month - 1, 1));
		}
	} else if (seasonFormatted && effectiveYear) {
		scheduleLabel = isPortuguese
			? `${seasonFormatted} de ${effectiveYear}`
			: `${seasonFormatted} ${effectiveYear}`;
	} else if (effectiveYear) {
		scheduleLabel = String(effectiveYear);
	} else if (seasonFormatted) {
		scheduleLabel = seasonFormatted;
	}

	const description = scheduleLabel
		? t("info.upcomingScheduled", undefined, normalizedLocale)
		: t("info.upcomingUnannounced", undefined, normalizedLocale);

	let countdownLabel: string | null = null;
	if (daysUntil !== null && daysUntil > 0 && daysUntil <= 180) {
		countdownLabel =
			daysUntil === 1
				? t("info.upcomingTomorrow", undefined, normalizedLocale)
				: t("info.upcomingInDays", { days: daysUntil }, normalizedLocale);
	}

	return {
		title: t("info.upcomingTitle", undefined, normalizedLocale),
		description,
		scheduleLabel,
		countdownLabel,
	};
}
