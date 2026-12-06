import {
	getNekoBtVideoCodecName,
	getNekoBtVideoTypeName,
} from "@/lib/torrent/providers/nekobt";
import type {
	VideoCodecFilter,
	VideoTypeFilter,
} from "../types/episode-source.types";

const EPISODE_VIDEO_TYPE_IDS = [9, 13, 14, 8, 3, 6] as const;
const EPISODE_VIDEO_CODEC_IDS = [1, 2, 3, 4] as const;

export const VIDEO_TYPE_OPTIONS: Array<{
	value: VideoTypeFilter;
	label: string;
}> = [
	{ value: "all", label: "All" },
	...EPISODE_VIDEO_TYPE_IDS.map((id) => ({
		value: String(id) as VideoTypeFilter,
		label: getNekoBtVideoTypeName(id) ?? String(id),
	})),
];

export const VIDEO_CODEC_OPTIONS: Array<{
	value: VideoCodecFilter;
	label: string;
}> = [
	{ value: "all", label: "Any codec" },
	...EPISODE_VIDEO_CODEC_IDS.map((id) => ({
		value: String(id) as VideoCodecFilter,
		label: getNekoBtVideoCodecName(id) ?? String(id),
	})),
];
