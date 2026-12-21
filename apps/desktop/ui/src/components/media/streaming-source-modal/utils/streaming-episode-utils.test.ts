import { expect, it } from "vitest";
import {
	detectPreferredSeason,
	episodeKey,
	episodeRowCopy,
	extractEpisodeSeasons,
	selectStreamingEpisode,
} from "./streaming-episode-utils";

it("preselects the requested file after opening its folder, not a folder with the same number", () => {
	const folder = {
		id: "folder",
		number: 2,
		title: "Temporada 2",
		isDirectory: true,
	};
	const file = {
		id: "file",
		number: 2,
		title:
			"[Anitsu] Tokyo Revengers S02E02 [BD 1080p x265 Opus] [DUAL][656C933E]",
	};
	expect(selectStreamingEpisode([folder, file], 2, null)).toEqual(file);
	expect(episodeRowCopy(file)).toEqual({
		title: "Episódio 2",
		detail: "1080p · Áudio dual · BD",
	});
});

it("leaves multiple versions unselected until the viewer picks a specific file", () => {
	const a = { id: 1, path: "first.mkv", number: 1, title: "Primeira versão" };
	const b = { id: 1, path: "second.mkv", number: 1, title: "Segunda versão" };
	expect(selectStreamingEpisode([a, b], 1, null)).toBeUndefined();
	expect(selectStreamingEpisode([a, b], 1, episodeKey(b))).toEqual(b);
});

it("extracts overlapping multi-season groups and detects requested season from anime title", () => {
	const episodes = [
		{ id: "s1e1", season: 1, number: 1, title: "Episódio 1" },
		{ id: "s1e2", season: 1, number: 2, title: "Episódio 2" },
		{ id: "s2e1", season: 2, number: 1, title: "Episódio 1" },
		{ id: "s2e2", season: 2, number: 2, title: "Episódio 2" },
	];
	const seasons = extractEpisodeSeasons(episodes);
	expect(seasons).toEqual([1, 2]);
	expect(detectPreferredSeason(seasons, ["Shangri-La Frontier"])).toBe(1);
	expect(
		detectPreferredSeason(seasons, ["Shangri-La Frontier Season 2"]),
	).toBe(2);
	expect(
		detectPreferredSeason(seasons, ["Shangri-La Frontier 2ª Temporada"]),
	).toBe(2);
});

it("does not split continuously numbered episodes into artificial season tabs", () => {
	const continuous = [
		{ id: "e1", season: 1, number: 1, title: "Ep 1" },
		{ id: "e26", season: 2, number: 26, title: "Ep 26" },
	];
	expect(extractEpisodeSeasons(continuous)).toEqual([]);
});
