import { t, type TranslationKey, type UiLocale } from "@/lib/i18n";
import type {
	VideoCodecFilter,
	VideoTypeFilter,
} from "../types/episode-source.types";

const EPISODE_VIDEO_TYPE_IDS = [9, 13, 14, 8, 3, 6] as const;
const EPISODE_VIDEO_CODEC_IDS = [1, 2, 3, 4] as const;

const VIDEO_TYPE_LABEL_KEYS: Record<number, TranslationKey> = {
	0: "torrents.videoType.other",
	1: "torrents.videoType.vhs",
	2: "torrents.videoType.laserDisc",
	3: "torrents.videoType.tvEncode",
	4: "torrents.videoType.tvRaw",
	5: "torrents.videoType.dvdRemux",
	6: "torrents.videoType.dvdEncode",
	7: "torrents.videoType.webMini",
	8: "torrents.videoType.webEncode",
	9: "torrents.videoType.webDl",
	11: "torrents.videoType.bdDisc",
	12: "torrents.videoType.bdMini",
	13: "torrents.videoType.bdEncode",
	14: "torrents.videoType.bdRemux",
	15: "torrents.videoType.hybrid",
	16: "torrents.videoType.dvdDisc",
};

const VIDEO_CODEC_LABEL_KEYS: Record<number, TranslationKey> = {
	0: "torrents.videoCodec.other",
	1: "torrents.videoCodec.h264",
	2: "torrents.videoCodec.h265",
	3: "torrents.videoCodec.av1",
	4: "torrents.videoCodec.vp9",
};

export const VIDEO_TYPE_OPTIONS: Array<{
	value: VideoTypeFilter;
	labelKey: TranslationKey;
}> = [
	{ value: "all", labelKey: "torrents.videoType.all" },
	...EPISODE_VIDEO_TYPE_IDS.map((id) => ({
		value: String(id) as VideoTypeFilter,
		labelKey: VIDEO_TYPE_LABEL_KEYS[id],
	})),
];

export const VIDEO_CODEC_OPTIONS: Array<{
	value: VideoCodecFilter;
	labelKey: TranslationKey;
}> = [
	{ value: "all", labelKey: "torrents.videoCodec.all" },
	...EPISODE_VIDEO_CODEC_IDS.map((id) => ({
		value: String(id) as VideoCodecFilter,
		labelKey: VIDEO_CODEC_LABEL_KEYS[id],
	})),
];

export function videoTypeLabel(
	id: number,
	fallback?: string,
	locale?: UiLocale,
) {
	const key = VIDEO_TYPE_LABEL_KEYS[id];
	return key ? t(key, undefined, locale) : fallback || String(id);
}

export function videoCodecLabel(
	id: number,
	fallback?: string,
	locale?: UiLocale,
) {
	const key = VIDEO_CODEC_LABEL_KEYS[id];
	return key ? t(key, undefined, locale) : fallback || String(id);
}
