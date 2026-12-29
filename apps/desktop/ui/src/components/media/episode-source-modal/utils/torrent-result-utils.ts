import { getUiLocale, type UiLocale } from "@/lib/i18n";
import type { TorrentResult } from "../types/episode-source.types";

export function episodeLabel(value: number) {
	return String(value).padStart(2, "0");
}

export function timeAgo(
	timestamp: number | null,
	locale: UiLocale = getUiLocale(),
) {
	if (!timestamp) return "";
	const date = new Date(timestamp);
	if (!Number.isFinite(date.getTime())) return "";

	const elapsedSeconds = Math.max(
		0,
		Math.floor((Date.now() - date.getTime()) / 1000),
	);
	const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
	if (elapsedSeconds < 60) return relative.format(-elapsedSeconds, "second");
	const minutes = Math.floor(elapsedSeconds / 60);
	if (minutes < 60) return relative.format(-minutes, "minute");
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return relative.format(-hours, "hour");
	const days = Math.floor(hours / 24);
	if (days < 30) return relative.format(-days, "day");
	const months = Math.floor(days / 30);
	if (months < 12) return relative.format(-months, "month");
	return relative.format(-Math.floor(months / 12), "year");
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
			videoTypeId: result.quality.videoType?.id ?? null,
			videoCodec: result.quality.videoCodec?.name || null,
			videoCodecId: result.quality.videoCodec?.id ?? null,
			resolution: null,
			dualAudio: result.quality.audioLanguages.length > 1,
		};
	}
	const parsed = result.fallbackMetadata;
	return {
		uploader: parsed?.uploader || "Nyaa",
		batch: parsed?.batch === true,
		videoType: parsed?.source || null,
		videoTypeId: null,
		videoCodec: parsed?.codecs[0]?.toUpperCase() || null,
		videoCodecId: null,
		resolution: parsed?.quality || null,
		dualAudio: parsed?.audio.includes("dual") === true,
	};
}
