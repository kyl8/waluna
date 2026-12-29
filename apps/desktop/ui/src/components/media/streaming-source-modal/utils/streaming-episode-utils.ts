import { getUiLocale, t, type UiLocale } from "@/lib/i18n";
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

export function episodeRowCopy(
	episode: SourceEpisodeItem,
	locale: UiLocale = getUiLocale(),
) {
	if (isDirectoryEpisode(episode))
		return { title: episode.title, detail: undefined };
	const release = episode.title?.trim() || "";
	if (!/\bs\d{1,3}[ ._-]*e\d{1,4}/i.test(release)) {
		return {
			title:
				release ||
				t(
					"streamingModal.episodeNumber",
					{ number: episode.number },
					locale,
				),
			detail: undefined,
		};
	}
	const quality = release.match(/\b(?:2160|1080|720|480)p\b/i)?.[0];
	const audio = /\bdual\b/i.test(release)
		? t("streamingModal.dualAudio", undefined, locale)
		: undefined;
	const format = release
		.match(/\b(?:blu-?ray|bdrip|bd|web[ ._-]?dl|webrip)\b/i)?.[0]
		?.toUpperCase();
	return {
		title: t(
			"streamingModal.episodeNumber",
			{ number: episode.number },
			locale,
		),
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

export function extractEpisodeSeasons(episodes: SourceEpisodeItem[]): number[] {
	const files = episodes.filter((episode) => !isDirectoryEpisode(episode));
	const bySeason = new Map<number, Set<number>>();
	for (const episode of files) {
		const rawSeason =
			typeof episode.season === "number"
				? episode.season
				: typeof episode.raw?.season === "number"
					? episode.raw.season
					: undefined;
		if (!rawSeason || !Number.isInteger(rawSeason) || rawSeason <= 0) continue;
		let bucket = bySeason.get(rawSeason);
		if (!bucket) {
			bucket = new Set();
			bySeason.set(rawSeason, bucket);
		}
		bucket.add(episode.number);
	}
	if (bySeason.size <= 1) return [];
	const seen = new Set<number>();
	let hasReset = false;
	for (const bucket of bySeason.values()) {
		for (const num of bucket) {
			if (seen.has(num)) {
				hasReset = true;
				break;
			}
			seen.add(num);
		}
		if (hasReset) break;
	}
	return hasReset ? [...bySeason.keys()].sort((a, b) => a - b) : [];
}

export function detectPreferredSeason(
	seasons: number[],
	titles: string[],
): number {
	if (seasons.length === 0) return 0;
	for (const raw of titles) {
		const text = String(raw || "").trim();
		if (!text) continue;
		const match =
			/\b(?:season|temporada|s)\s*(\d{1,2})\b|\b(\d{1,2})(?:st|nd|rd|th|[º°ª])\s*(?:season|temporada)\b/i.exec(
				text,
			);
		const candidate = Number.parseInt(match?.[1] || match?.[2] || "", 10);
		if (Number.isInteger(candidate) && seasons.includes(candidate)) {
			return candidate;
		}
	}
	return seasons[0];
}

export function episodeSeasonNumber(episode: SourceEpisodeItem): number {
	if (typeof episode.season === "number" && episode.season > 0) {
		return episode.season;
	}
	if (typeof episode.raw?.season === "number" && episode.raw.season > 0) {
		return episode.raw.season;
	}
	return 0;
}

function stringValue(value: unknown) {
	return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
