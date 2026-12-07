import { expect, it } from "vitest";
import {
	episodeKey,
	episodeRowCopy,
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
