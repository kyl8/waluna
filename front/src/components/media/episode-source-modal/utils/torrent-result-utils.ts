import type { TorrentResult } from "../types/episode-source.types";

export function episodeLabel(value: number) {
	return String(value).padStart(2, "0");
}

export function timeAgo(timestamp: number | null) {
	if (!timestamp) return "";
	try {
		const date = new Date(timestamp);
		const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
		if (seconds < 60) return `${seconds} seconds ago`;
		const minutes = Math.floor(seconds / 60);
		if (minutes < 60) return `${minutes} minutes ago`;
		const hours = Math.floor(minutes / 60);
		if (hours < 24) return `${hours} hours ago`;
		const days = Math.floor(hours / 24);
		if (days < 30) return `${days} days ago`;
		const months = Math.floor(days / 30);
		if (months < 12) return `${months} months ago`;
		return `${Math.floor(months / 12)} years ago`;
	} catch {
		return "";
	}
}

export function torrentDisplayMetadata(result: TorrentResult) {
	if (result.provider === "nekobt") {
		const uploader = result.release.uploader;
		return {
			uploader:
				uploader?.displayName ||
				uploader?.username ||
				result.release.groups[0]?.tag ||
				result.release.groups[0]?.displayName ||
				"nekoBT",
			batch: result.release.batch === true,
			videoType: result.quality.videoType?.name || null,
			videoCodec: result.quality.videoCodec?.name || null,
			resolution: null,
			dualAudio: result.quality.audioLanguages.length > 1,
		};
	}
	const parsed = result.fallbackMetadata;
	return {
		uploader: parsed?.uploader || "Nyaa",
		batch: parsed?.batch === true,
		videoType: parsed?.source || null,
		videoCodec: parsed?.codecs[0]?.toUpperCase() || null,
		resolution: parsed?.quality || null,
		dualAudio: parsed?.audio.includes("dual") === true,
	};
}
