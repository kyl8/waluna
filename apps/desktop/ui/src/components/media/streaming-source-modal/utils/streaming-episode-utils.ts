import type { SourceEpisodeItem } from "@/server/streams";

export function episodeKey(episode: SourceEpisodeItem) {
	const rawPath = stringValue(episode.raw?.path);
	return String(
		episode.path ??
			rawPath ??
			episode.url ??
			episode.id ??
			`${episode.number}:${episode.title}`,
	);
}

export function selectStreamingEpisode(
	episodes: SourceEpisodeItem[],
	requestedNumber: number,
	selectionKey: string | null,
) {
	const files = episodes.filter((episode) => !isDirectoryEpisode(episode));
	const selected = files.find(
		(episode) => episodeKey(episode) === selectionKey,
	);
	if (selected) return selected;
	const matches = files.filter((episode) => episode.number === requestedNumber);
	return matches.length === 1 ? matches[0] : undefined;
}

export function episodeRowCopy(episode: SourceEpisodeItem) {
	if (isDirectoryEpisode(episode))
		return { title: episode.title, detail: undefined };
	const release = episode.title?.trim() || "";
	if (!/\bs\d{1,3}[ ._-]*e\d{1,4}/i.test(release)) {
		return {
			title: release || `Episódio ${episode.number}`,
			detail: undefined,
		};
	}
	const quality = release.match(/\b(?:2160|1080|720|480)p\b/i)?.[0];
	const audio = /\bdual\b/i.test(release) ? "Áudio dual" : undefined;
	const format = release
		.match(/\b(?:blu-?ray|bdrip|bd|web[ ._-]?dl|webrip)\b/i)?.[0]
		?.toUpperCase();
	return {
		title: `Episódio ${episode.number}`,
		detail: [quality, audio, format].filter(Boolean).join(" · ") || undefined,
	};
}

export function isDirectoryEpisode(episode: SourceEpisodeItem) {
	const raw = episode.raw || {};

	return (
		episode.isDirectory === true ||
		raw.isDirectory === true ||
		raw.is_directory === true ||
		raw.type === "directory"
	);
}

export function directoryAnimePayload(episode: SourceEpisodeItem) {
	const raw = episode.raw || {};
	const rawPath = stringValue(raw.path);
	const path =
		episode.path || episode.url || rawPath || String(episode.id || "");

	return {
		...raw,
		id: episode.id,
		title: episode.title,
		path,
		url: path,
		isDirectory: true,
		walunaBrowseSelection: true,
	};
}

function stringValue(value: unknown) {
	return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
