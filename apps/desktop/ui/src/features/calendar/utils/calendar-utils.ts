import type { AiringRelease, AiringSeason } from "@/server/anime";
import type { LibraryAnime } from "@/server/library";
import type { NekoBtMedia, TorrentResult } from "@/server/torrent-providers";
import type {
	CalendarDay,
	CalendarFilter,
	CalendarReleaseGroup,
	EpisodeCalendarItem,
	EpisodeCalendarScope,
} from "../types/calendar.types";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const DAY_TITLE_FORMATTER = new Intl.DateTimeFormat("pt-BR", {
	weekday: "long",
	day: "2-digit",
	month: "short",
});
const LOCAL_TIME_FORMATTER = new Intl.DateTimeFormat("pt-BR", {
	hour: "2-digit",
	minute: "2-digit",
});
const LOCAL_CALENDAR_DATE_FORMATTER = new Intl.DateTimeFormat("pt-BR", {
	day: "numeric",
	month: "long",
	year: "numeric",
});
const LOCAL_DATE_TIME_FORMATTER = new Intl.DateTimeFormat("pt-BR", {
	day: "2-digit",
	month: "short",
	hour: "2-digit",
	minute: "2-digit",
});
const MONTH_YEAR_FORMATTER = new Intl.DateTimeFormat("pt-BR", {
	month: "long",
	year: "numeric",
});

export function localDayKey(timestampMs: number) {
	const date = new Date(timestampMs);
	return [
		date.getFullYear(),
		String(date.getMonth() + 1).padStart(2, "0"),
		String(date.getDate()).padStart(2, "0"),
	].join("-");
}

function isSameLocalDay(aMs: number, bMs: number) {
	return localDayKey(aMs) === localDayKey(bMs);
}

export function formatCalendarDayTitle(
	timestampMs: number,
	nowMs = Date.now(),
) {
	if (isSameLocalDay(timestampMs, nowMs)) return "Hoje";
	const tomorrow = shiftLocalDay(nowMs, 1);
	if (isSameLocalDay(timestampMs, tomorrow)) return "Amanhã";
	const yesterday = shiftLocalDay(nowMs, -1);
	if (isSameLocalDay(timestampMs, yesterday)) return "Ontem";
	const label = DAY_TITLE_FORMATTER.format(new Date(timestampMs));
	return label.charAt(0).toUpperCase() + label.slice(1);
}

export function formatLocalTime(timestampMs: number) {
	return LOCAL_TIME_FORMATTER.format(new Date(timestampMs));
}

export function formatLocalCalendarDate(timestampMs: number) {
	return LOCAL_CALENDAR_DATE_FORMATTER.format(new Date(timestampMs));
}

export function formatLocalDateTime(timestampMs: number) {
	return LOCAL_DATE_TIME_FORMATTER.format(new Date(timestampMs));
}

export function formatAiringCountdown(
	airingAtSeconds: number,
	nowMs = Date.now(),
) {
	const diffMs = airingAtSeconds * 1000 - nowMs;
	const absolute = Math.abs(diffMs);
	if (absolute < 30_000) return "agora";

	if (diffMs > 0) {
		if (absolute < HOUR_MS) {
			const minutes = Math.max(1, Math.ceil(absolute / MINUTE_MS));
			return `em ${minutes} min`;
		}
		if (absolute < DAY_MS) {
			const hours = Math.max(1, Math.floor(absolute / HOUR_MS));
			const minutes = Math.floor((absolute % HOUR_MS) / MINUTE_MS);
			return minutes > 0 ? `em ${hours}h ${minutes}min` : `em ${hours}h`;
		}
		if (isTomorrow(airingAtSeconds * 1000, nowMs)) return "amanhã";
		const days = Math.ceil(absolute / DAY_MS);
		return `em ${days} ${days === 1 ? "dia" : "dias"}`;
	}

	if (absolute < HOUR_MS) {
		const minutes = Math.max(1, Math.floor(absolute / MINUTE_MS));
		return `lançado há ${minutes} min`;
	}
	if (absolute < DAY_MS) {
		const hours = Math.max(1, Math.floor(absolute / HOUR_MS));
		return `lançado há ${hours} ${hours === 1 ? "hora" : "horas"}`;
	}
	if (isSameLocalDay(airingAtSeconds * 1000, shiftLocalDay(nowMs, -1))) {
		return "lançado ontem";
	}
	const days = Math.floor(absolute / DAY_MS);
	return `lançado há ${days} ${days === 1 ? "dia" : "dias"}`;
}

export function getAiringState(airingAtSeconds: number, nowMs = Date.now()) {
	const timestampMs = airingAtSeconds * 1000;
	if (timestampMs <= nowMs) return "aired" as const;
	if (isSameLocalDay(timestampMs, nowMs)) return "today" as const;
	return "upcoming" as const;
}

export function filterCalendarReleases(
	releases: AiringRelease[],
	search: string,
	filter: CalendarFilter,
	nowMs = Date.now(),
) {
	const query = search.trim().toLocaleLowerCase("pt-BR");
	return releases.filter((release) => {
		if (
			query &&
			!release.displayTitle.toLocaleLowerCase("pt-BR").includes(query)
		) {
			return false;
		}

		const airingMs = release.airingAt * 1000;
		switch (filter) {
			case "today":
				return isSameLocalDay(airingMs, nowMs);
			case "upcoming":
				return airingMs >= nowMs;
			case "week":
				return airingMs >= nowMs && airingMs <= nowMs + 7 * DAY_MS;
			case "aired":
				return airingMs < nowMs;
			default:
				return true;
		}
	});
}

export function buildEpisodeCalendarItems(
	releases: AiringRelease[],
	scope: EpisodeCalendarScope,
	library:
		| {
				anime: LibraryAnime[];
				history: Array<{ anilistId: number; episodeNumber: number }>;
		  }
		| undefined,
): EpisodeCalendarItem[] {
	const animeById = new Map(
		(library?.anime ?? []).map((anime) => [anime.anilistId, anime]),
	);
	const historySet = new Set(
		(library?.history ?? []).map(
			(entry) => `${entry.anilistId}:${entry.episodeNumber}`,
		),
	);
	return releases
		.filter((release) => {
			if (scope === "all") return true;
			const anime = animeById.get(release.animeId);
			if (!anime) return false;
			return scope === "my-list" || anime.status === "watching";
		})
		.map((release) => {
			const anime = animeById.get(release.animeId);
			const watchedByList = anime?.progress.watchedEpisodes.includes(
				release.episode,
			);
			const watchedByCount =
				typeof anime?.episodesWatched === "number" &&
				anime.episodesWatched >= release.episode;
			const watchedInHistory = historySet.has(
				`${release.animeId}:${release.episode}`,
			);
			return {
				release,
				watched: Boolean(watchedByList || watchedByCount || watchedInHistory),
			};
		});
}

export interface MonthCalendarCell {
	key: string;
	year: number;
	month: number;
	dayNumber: number;
	inCurrentMonth: boolean;
	isToday: boolean;
	isWeekend: boolean;
	holiday: string | null;
	timestampMs: number;
}

const holidayCacheByYear = new Map<number, Map<string, string>>();

function computeEasterDate(year: number): Date {
	const a = year % 19;
	const b = Math.floor(year / 100);
	const c = year % 100;
	const d = Math.floor(b / 4);
	const e = b % 4;
	const f = Math.floor((b + 8) / 25);
	const g = Math.floor((b - f + 1) / 3);
	const h = (19 * a + b - d - g + 15) % 30;
	const i = Math.floor(c / 4);
	const k = c % 4;
	const l = (32 + 2 * e + 2 * i - h - k) % 7;
	const m = Math.floor((a + 11 * h + 22 * l) / 451);
	const month = Math.floor((h + l - 7 * m + 114) / 31) - 1;
	const day = ((h + l - 7 * m + 114) % 31) + 1;
	return new Date(year, month, day);
}

function getBrazilHolidaysForYear(year: number): Map<string, string> {
	const cached = holidayCacheByYear.get(year);
	if (cached) return cached;

	const map = new Map<string, string>([
		[`${year}-01-01`, "Ano Novo"],
		[`${year}-04-21`, "Tiradentes"],
		[`${year}-05-01`, "Dia do Trabalho"],
		[`${year}-09-07`, "Independência"],
		[`${year}-10-12`, "N. Sra. Aparecida"],
		[`${year}-11-02`, "Finados"],
		[`${year}-11-15`, "Proclamação da República"],
		[`${year}-11-20`, "Consciência Negra"],
		[`${year}-12-25`, "Natal"],
	]);

	const easter = computeEasterDate(year);
	const addOffset = (days: number, label: string) => {
		const date = new Date(
			easter.getFullYear(),
			easter.getMonth(),
			easter.getDate() + days,
		);
		map.set(localDayKey(date.getTime()), label);
	};

	addOffset(-48, "Carnaval");
	addOffset(-47, "Carnaval");
	addOffset(-2, "Sexta-Feira Santa");
	addOffset(0, "Páscoa");
	addOffset(60, "Corpus Christi");

	holidayCacheByYear.set(year, map);
	return map;
}

export function getBrazilHolidayName(year: number, key: string): string | null {
	return getBrazilHolidaysForYear(year).get(key) ?? null;
}

export function buildMonthCalendarGrid(
	year: number,
	month: number,
	nowMs = Date.now(),
): MonthCalendarCell[] {
	const firstDay = new Date(year, month, 1);
	const startOffset = firstDay.getDay();
	const daysInMonth = new Date(year, month + 1, 0).getDate();
	const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;
	const todayKey = localDayKey(nowMs);
	const cells: MonthCalendarCell[] = [];

	for (let index = 0; index < totalCells; index++) {
		const date = new Date(year, month, 1 - startOffset + index);
		const timestampMs = date.getTime();
		const key = localDayKey(timestampMs);
		const dayOfWeek = date.getDay();
		const cellYear = date.getFullYear();
		cells.push({
			key,
			year: cellYear,
			month: date.getMonth(),
			dayNumber: date.getDate(),
			inCurrentMonth: date.getMonth() === month && cellYear === year,
			isToday: key === todayKey,
			isWeekend: dayOfWeek === 0 || dayOfWeek === 6,
			holiday: getBrazilHolidayName(cellYear, key),
			timestampMs,
		});
	}

	return cells;
}

export function getSeasonForMonth(
	year: number,
	month: number,
): { season: AiringSeason; year: number } {
	if (month <= 2) return { season: "WINTER", year };
	if (month <= 5) return { season: "SPRING", year };
	if (month <= 8) return { season: "SUMMER", year };
	return { season: "FALL", year };
}

export function getDefaultMonthForSeason(
	season: AiringSeason,
	year: number,
	nowMs = Date.now(),
): { year: number; month: number } {
	const now = new Date(nowMs);
	const current = getSeasonForMonth(now.getFullYear(), now.getMonth());
	if (current.season === season && current.year === year) {
		return { year: now.getFullYear(), month: now.getMonth() };
	}
	const seasonStartMonth: Record<AiringSeason, number> = {
		WINTER: 0,
		SPRING: 3,
		SUMMER: 6,
		FALL: 9,
	};
	return { year, month: seasonStartMonth[season] };
}

export function formatMonthYearLabel(year: number, month: number) {
	const label = MONTH_YEAR_FORMATTER.format(new Date(year, month, 1));
	return label.charAt(0).toUpperCase() + label.slice(1);
}

export function normalizeMatchTitle(raw: string): string {
	return raw
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/\[[^\]]*\]/g, " ")
		.replace(/\([^)]*\)/g, " ")
		.replace(/[^a-z0-9]+/g, " ")
		.trim();
}

export function filterReleaseGroupsByLibrary(
	groups: CalendarReleaseGroup[],
	libraryEntries: LibraryAnime[],
	scope: EpisodeCalendarScope,
): CalendarReleaseGroup[] {
	if (scope === "all") return groups;
	const filteredEntries =
		scope === "watching"
			? libraryEntries.filter((entry) => entry.status === "watching")
			: libraryEntries;
	if (filteredEntries.length === 0) return [];

	const libraryTitles = filteredEntries
		.map((entry) => normalizeMatchTitle(entry.title))
		.filter((title) => title.length >= 2);
	if (libraryTitles.length === 0) return [];

	const exactSet = new Set(libraryTitles);

	return groups.filter((group) => {
		const candidates = [
			group.media?.title,
			...(group.media?.alternateTitles ?? []),
			group.primary.autoTitle,
			group.primary.title,
		]
			.filter((value): value is string => Boolean(value))
			.map(normalizeMatchTitle)
			.filter((value) => value.length >= 2);

		for (const candidate of candidates) {
			if (exactSet.has(candidate)) return true;
			for (const libTitle of libraryTitles) {
				if (
					libTitle.length >= 4 &&
					(candidate.includes(libTitle) || libTitle.includes(candidate))
				) {
					return true;
				}
			}
		}
		return false;
	});
}

export function groupEpisodeItemsByDay(
	items: EpisodeCalendarItem[],
	nowMs = Date.now(),
) {
	return groupByDay(items, (item) => item.release.airingAt * 1000, nowMs);
}

export function groupAiringReleasesByDay(
	releases: AiringRelease[],
	nowMs = Date.now(),
) {
	return groupByDay(releases, (release) => release.airingAt * 1000, nowMs);
}

export function groupCalendarReleases(
	releases: TorrentResult[],
	mediaById: Record<string, NekoBtMedia>,
): CalendarReleaseGroup[] {
	const groups = new Map<string, TorrentResult[]>();
	for (const release of releases) {
		const episodeIds = [...release.mediaEpisodeIds].sort();
		const canGroup = Boolean(release.mediaId && episodeIds.length > 0);
		const key = canGroup
			? `${release.mediaId}:${episodeIds.join(",")}`
			: `torrent:${release.id ?? release.infohash ?? release.title}`;
		const current = groups.get(key) ?? [];
		current.push(release);
		groups.set(key, current);
	}

	return Array.from(groups.entries())
		.map(([key, items]) => {
			const sorted = [...items].sort(compareTorrentRecency);
			const primary = sorted[0];
			const media = primary.mediaId
				? (mediaById[primary.mediaId] ?? null)
				: null;
			const episodeIds = [...primary.mediaEpisodeIds].sort();
			const episodeIdSet = new Set(episodeIds);
			return {
				key,
				mediaId: primary.mediaId,
				episodeIds,
				episodes:
					media?.episodes.filter((episode) => episodeIdSet.has(episode.id)) ??
					[],
				media,
				releases: sorted,
				primary,
				uploadedAt: primary.uploadedAt,
				batch: sorted.some((release) => release.release.batch === true),
			} satisfies CalendarReleaseGroup;
		})
		.sort((a, b) => (b.uploadedAt ?? 0) - (a.uploadedAt ?? 0));
}

export function groupReleaseGroupsByDay(
	groups: CalendarReleaseGroup[],
	nowMs = Date.now(),
) {
	const dated = groups.filter(
		(group): group is CalendarReleaseGroup & { uploadedAt: number } =>
			group.uploadedAt !== null,
	);
	const result: CalendarDay<CalendarReleaseGroup>[] = groupByDay(
		dated,
		(group) => group.uploadedAt,
		nowMs,
	);
	const unknown = groups.filter((group) => group.uploadedAt === null);
	if (unknown.length > 0) {
		result.push({
			key: "unknown-date",
			title: "Data desconhecida",
			items: unknown,
		});
	}
	return result;
}

export function formatReleaseEpisode(group: CalendarReleaseGroup) {
	const numbers = group.episodes
		.map((episode) => episode.absolute ?? episode.episode)
		.filter((value): value is number => value !== null)
		.sort((a, b) => a - b);
	if (numbers.length === 1) return `Episódio ${numbers[0]}`;
	if (numbers.length > 1) {
		const first = numbers[0];
		const last = numbers[numbers.length - 1];
		return group.batch
			? `Batch · episódios ${first}–${last}`
			: `Episódios ${first}–${last}`;
	}
	if (group.batch) return "Batch";
	if (group.episodeIds.length === 1) return "Episódio identificado";
	if (group.episodeIds.length > 1)
		return `${group.episodeIds.length} episódios`;
	return "Release";
}

export function getSingleReleaseEpisode(group: CalendarReleaseGroup) {
	if (group.episodes.length !== 1 || group.batch) return undefined;
	return group.episodes[0].absolute ?? group.episodes[0].episode ?? undefined;
}

export function formatBytes(bytes: number | null) {
	if (!bytes || bytes <= 0) return "Tamanho desconhecido";
	const units = ["B", "KB", "MB", "GB", "TB"];
	const index = Math.min(
		Math.floor(Math.log(bytes) / Math.log(1024)),
		units.length - 1,
	);
	const value = bytes / 1024 ** index;
	return `${value >= 10 || index === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[index]}`;
}

export function getReleaseGroupName(release: TorrentResult) {
	const group = release.release.groups[0];
	return (
		group?.displayName ||
		group?.tag ||
		group?.name ||
		release.release.uploader?.displayName ||
		release.release.uploader?.username ||
		"nekoBT"
	);
}

export function getReleaseLanguageCodes(release: TorrentResult) {
	return Array.from(
		new Set([
			...release.quality.audioLanguages,
			...release.quality.subtitleLanguages,
			...release.quality.fansubLanguages,
		]),
	);
}

function groupByDay<T>(
	items: T[],
	getTimestamp: (item: T) => number,
	nowMs: number,
): CalendarDay<T>[] {
	const groups = new Map<string, CalendarDay<T>>();
	for (const item of items) {
		const timestamp = getTimestamp(item);
		const key = localDayKey(timestamp);
		const current = groups.get(key) ?? {
			key,
			title: formatCalendarDayTitle(timestamp, nowMs),
			items: [],
		};
		current.items.push(item);
		groups.set(key, current);
	}
	return Array.from(groups.values());
}

function compareTorrentRecency(a: TorrentResult, b: TorrentResult) {
	const timeDifference = (b.uploadedAt ?? 0) - (a.uploadedAt ?? 0);
	if (timeDifference !== 0) return timeDifference;
	return b.seeders - a.seeders;
}

function startOfLocalDay(timestampMs: number) {
	const date = new Date(timestampMs);
	return new Date(
		date.getFullYear(),
		date.getMonth(),
		date.getDate(),
	).getTime();
}

function isTomorrow(timestampMs: number, nowMs: number) {
	return isSameLocalDay(timestampMs, shiftLocalDay(nowMs, 1));
}

function shiftLocalDay(timestampMs: number, amount: number) {
	const date = new Date(startOfLocalDay(timestampMs));
	date.setDate(date.getDate() + amount);
	return date.getTime();
}
