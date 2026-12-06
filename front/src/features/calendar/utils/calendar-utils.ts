import type { AiringRelease } from "@/server/anime";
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
	const label = new Intl.DateTimeFormat("pt-BR", {
		weekday: "long",
		day: "2-digit",
		month: "short",
	}).format(new Date(timestampMs));
	return label.charAt(0).toUpperCase() + label.slice(1);
}

export function formatLocalTime(timestampMs: number) {
	return new Intl.DateTimeFormat("pt-BR", {
		hour: "2-digit",
		minute: "2-digit",
	}).format(new Date(timestampMs));
}

export function formatLocalCalendarDate(timestampMs: number) {
	return new Intl.DateTimeFormat("pt-BR", {
		day: "numeric",
		month: "long",
		year: "numeric",
	}).format(new Date(timestampMs));
}

export function formatLocalDateTime(timestampMs: number) {
	return new Intl.DateTimeFormat("pt-BR", {
		day: "2-digit",
		month: "short",
		hour: "2-digit",
		minute: "2-digit",
	}).format(new Date(timestampMs));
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
	return releases
		.filter((release) => {
			if (scope === "all") return true;
			const anime = animeById.get(release.animeId);
			if (!anime) return false;
			return scope === "my-list" || anime.status === "watching";
		})
		.map((release) => {
			const anime = animeById.get(release.animeId);
			const watchedInAnime = anime?.progress.watchedEpisodes.includes(
				release.episode,
			);
			const watchedInHistory = library?.history.some(
				(entry) =>
					entry.anilistId === release.animeId &&
					entry.episodeNumber === release.episode,
			);
			return {
				release,
				watched: Boolean(watchedInAnime || watchedInHistory),
			};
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
