import { describe, expect, it } from "vitest";
import type { AiringRelease } from "@/server/anime";
import type { LibraryState } from "@/server/library";
import type { NekoBtMedia, TorrentResult } from "@/server/torrent-providers";
import {
	buildEpisodeCalendarItems,
	buildMonthCalendarGrid,
	filterCalendarReleases,
	formatAiringCountdown,
	formatReleaseEpisode,
	getAiringState,
	getSeasonForMonth,
	getSingleReleaseEpisode,
	groupAiringReleasesByDay,
	groupCalendarReleases,
	groupReleaseGroupsByDay,
	localDayKey,
} from "./calendar-utils";

const NOW = new Date(2026, 7, 12, 12, 0, 0).getTime();

describe("calendar time helpers", () => {
	it("formats future, current and released countdowns without card timers", () => {
		expect(formatAiringCountdown((NOW + 42 * 60_000) / 1000, NOW)).toBe(
			"em 42 min",
		);
		expect(
			formatAiringCountdown((NOW + 2 * 60 * 60_000 + 14 * 60_000) / 1000, NOW),
		).toBe("em 2h 14min");
		expect(formatAiringCountdown((NOW + 10_000) / 1000, NOW)).toBe("agora");
		expect(formatAiringCountdown((NOW - 20 * 60_000) / 1000, NOW)).toBe(
			"lançado há 20 min",
		);
	});

	it("groups by the user's local calendar day", () => {
		const today = airing({ id: "today", airingAt: NOW / 1000 });
		const tomorrowAt = new Date(2026, 7, 13, 1, 0, 0).getTime();
		const tomorrow = airing({ id: "tomorrow", airingAt: tomorrowAt / 1000 });
		const groups = groupAiringReleasesByDay([today, tomorrow], NOW);

		expect(groups.map((group) => group.title)).toEqual(["Hoje", "Amanhã"]);
		expect(groups.map((group) => group.key)).toEqual([
			localDayKey(NOW),
			localDayKey(tomorrowAt),
		]);
	});

	it("distinguishes future, today and aired entries", () => {
		expect(getAiringState((NOW - 1) / 1000, NOW)).toBe("aired");
		expect(getAiringState((NOW + 60_000) / 1000, NOW)).toBe("today");
		expect(
			getAiringState(new Date(2026, 7, 13, 12).getTime() / 1000, NOW),
		).toBe("upcoming");
	});
});

describe("episode calendar filters", () => {
	const first = airing({ id: "1", animeId: 10, episode: 3 });
	const second = airing({ id: "2", animeId: 20, episode: 7 });
	const library: LibraryState = {
		version: 1,
		activeProfileId: "profile",
		anime: [
			{
				anilistId: 10,
				title: "Watching",
				poster: "",
				progress: {
					watchedEpisodes: [3],
					completed: false,
					started: true,
				},
				status: "watching",
				favorite: false,
				updatedAt: NOW,
				createdAt: NOW,
			},
		],
		history: [],
		customLists: [],
	};

	it("uses the existing library for My List, Watching and watched status", () => {
		expect(
			buildEpisodeCalendarItems([first, second], "my-list", library),
		).toEqual([{ release: first, watched: true }]);
		expect(
			buildEpisodeCalendarItems([first, second], "watching", library),
		).toEqual([{ release: first, watched: true }]);
		expect(
			buildEpisodeCalendarItems([first, second], "all", library),
		).toHaveLength(2);
	});

	it("applies the shared mobile search and temporal filters", () => {
		const future = airing({
			id: "future",
			displayTitle: "Dan Da Dan",
			airingAt: (NOW + 60_000) / 1000,
		});
		const past = airing({
			id: "past",
			displayTitle: "Kaiju No. 8",
			airingAt: (NOW - 60_000) / 1000,
		});

		expect(filterCalendarReleases([future, past], "dan", "all", NOW)).toEqual([
			future,
		]);
		expect(filterCalendarReleases([future, past], "", "aired", NOW)).toEqual([
			past,
		]);
		expect(filterCalendarReleases([future, past], "", "upcoming", NOW)).toEqual(
			[future],
		);
	});

	it("marks episodes watched from Library v2 episodesWatched progress", () => {
		const ep2 = airing({ id: "ep2", animeId: 99, episode: 2 });
		const ep5 = airing({ id: "ep5", animeId: 99, episode: 5 });
		const items = buildEpisodeCalendarItems([ep2, ep5], "my-list", {
			anime: [
				{
					anilistId: 99,
					title: "Imported Show",
					poster: "",
					episodesWatched: 3,
					progress: { watchedEpisodes: [], completed: false, started: true },
					status: "watching",
					favorite: false,
					updatedAt: NOW,
					createdAt: NOW,
				},
			],
			history: [],
		});
		expect(items).toEqual([
			{ release: ep2, watched: true },
			{ release: ep5, watched: false },
		]);
	});

	it("builds month calendar grids with weekends, holidays, and season resolution", () => {
		const grid = buildMonthCalendarGrid(2026, 7, NOW); // August 2026
		expect(grid.length % 7).toBe(0);
		expect(grid.some((cell) => cell.isToday && cell.dayNumber === 12)).toBe(
			true,
		);
		expect(grid.filter((cell) => cell.inCurrentMonth)).toHaveLength(31);
		expect(grid.filter((cell) => cell.inCurrentMonth && cell.isWeekend).length).toBeGreaterThan(0);

		const decGrid = buildMonthCalendarGrid(2026, 11, NOW);
		const christmas = decGrid.find(
			(cell) => cell.inCurrentMonth && cell.dayNumber === 25,
		);
		expect(christmas?.holiday).toBe("Natal");

		expect(getSeasonForMonth(2026, 0)).toEqual({
			season: "WINTER",
			year: 2026,
		});
		expect(getSeasonForMonth(2026, 11)).toEqual({
			season: "FALL",
			year: 2026,
		});
	});
});

describe("structured nekoBT release grouping", () => {
	const media: NekoBtMedia = {
		id: "media-1",
		title: "Dan Da Dan",
		year: 2026,
		genres: ["Anime"],
		overview: null,
		status: "Continuing",
		bannerUrl: null,
		runtime: 24,
		tvdbId: 123,
		tmdbId: null,
		imdbId: null,
		alternateTitles: [],
		notes: null,
		episodes: [
			{
				id: "ep-7",
				title: "Episode 7",
				season: 1,
				episode: 7,
				absolute: 7,
				overview: null,
				runtime: 24,
				airDateUtc: null,
				tvdbId: 777,
			},
		],
	};

	it("groups alternate releases only by structured media and episode IDs", () => {
		const older = torrent({
			id: "older",
			title: "Title says episode 99 and is intentionally ignored",
			uploadedAt: NOW - 60_000,
			mediaId: media.id,
			mediaEpisodeIds: ["ep-7"],
		});
		const latest = torrent({
			id: "latest",
			uploadedAt: NOW,
			mediaId: media.id,
			mediaEpisodeIds: ["ep-7"],
		});
		const groups = groupCalendarReleases([older, latest], {
			[media.id]: media,
		});

		expect(groups).toHaveLength(1);
		expect(groups[0].primary.id).toBe("latest");
		expect(groups[0].releases).toHaveLength(2);
		expect(formatReleaseEpisode(groups[0])).toBe("Episódio 7");
		expect(getSingleReleaseEpisode(groups[0])).toBe(7);
	});

	it("keeps releases without structured identity separate", () => {
		const groups = groupCalendarReleases(
			[
				torrent({ id: "a", mediaId: null, mediaEpisodeIds: [] }),
				torrent({ id: "b", mediaId: null, mediaEpisodeIds: [] }),
			],
			{},
		);
		expect(groups).toHaveLength(2);
	});

	it("supports batch and missing optional metadata", () => {
		const batch = groupCalendarReleases(
			[
				torrent({
					id: "batch",
					mediaId: "unknown",
					mediaEpisodeIds: ["1", "2"],
					release: { ...torrent({}).release, batch: true },
				}),
			],
			{},
		)[0];
		expect(formatReleaseEpisode(batch)).toBe("Batch");
		expect(getSingleReleaseEpisode(batch)).toBeUndefined();
		expect(groupReleaseGroupsByDay([batch], NOW)).toHaveLength(1);

		const unknownDate = groupCalendarReleases(
			[torrent({ id: "missing", uploadedAt: null })],
			{},
		)[0];
		expect(groupReleaseGroupsByDay([unknownDate], NOW)[0].title).toBe(
			"Data desconhecida",
		);
	});
});

function airing(overrides: Partial<AiringRelease>): AiringRelease {
	return {
		id: "airing",
		animeId: 1,
		title: { romaji: "Anime" },
		displayTitle: "Anime",
		episode: 1,
		airingAt: NOW / 1000,
		timeUntilAiring: 0,
		...overrides,
	};
}

function torrent(overrides: Partial<TorrentResult>): TorrentResult {
	return {
		provider: "nekobt",
		id: "torrent",
		title: "Torrent",
		autoTitle: null,
		magnet: "magnet:?xt=urn:btih:test",
		infohash: "test",
		link: null,
		sizeBytes: null,
		sizeLabel: null,
		uploadedAt: NOW,
		seeders: 1,
		leechers: 0,
		completed: 0,
		category: null,
		mediaId: null,
		mediaEpisodeIds: [],
		quality: {
			videoType: null,
			videoCodec: null,
			audioLanguages: [],
			subtitleLanguages: [],
			fansubLanguages: [],
			forcedSubtitleLanguages: [],
			hardsub: null,
		},
		release: {
			batch: null,
			level: null,
			originalTranslation: null,
			machineTranslation: null,
			uploader: null,
			groups: [],
		},
		health: null,
		activity: null,
		description: null,
		files: null,
		mediainfo: null,
		hasMediainfo: null,
		screenshots: [],
		animetosho: null,
		upgradedTo: null,
		origin: { importedFromNyaa: null, nyaaUploadedAt: null },
		capabilities: {
			torrentDetails: true,
			detailedMetadata: true,
			screenshots: true,
			mediainfo: true,
			structuredQuality: true,
			health: true,
		},
		...overrides,
	};
}
