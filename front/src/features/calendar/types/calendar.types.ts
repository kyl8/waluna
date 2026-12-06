import type { AiringRelease } from "@/server/anime";
import type {
	NekoBtMedia,
	NekoBtMediaEpisode,
	TorrentResult,
} from "@/server/torrent-providers";

export const calendarTabValues = ["releases", "episodes"] as const;
export type CalendarTab = (typeof calendarTabValues)[number];

export type CalendarFilter = "all" | "today" | "week" | "aired";
export type EpisodeCalendarScope = "all" | "my-list" | "watching";

export interface CalendarDay<T> {
	key: string;
	title: string;
	items: T[];
}

export interface ReleaseCalendarFilters {
	videoType: number | null;
	videoCodec: number | null;
	audioLanguage: string | null;
	subtitleLanguage: string | null;
	groupId: string | null;
	batch: boolean | null;
	hardsub: boolean | null;
}

export interface CalendarReleaseGroup {
	key: string;
	mediaId: string | null;
	episodeIds: string[];
	episodes: NekoBtMediaEpisode[];
	media: NekoBtMedia | null;
	releases: TorrentResult[];
	primary: TorrentResult;
	uploadedAt: number | null;
	batch: boolean;
}

export interface EpisodeCalendarItem {
	release: AiringRelease;
	watched: boolean;
}
