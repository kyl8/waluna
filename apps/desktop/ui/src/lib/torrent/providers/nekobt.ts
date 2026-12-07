export const NEKOBT_VIDEO_TYPES = [
	{ id: 0, name: "Other" },
	{ id: 1, name: "VHS" },
	{ id: 2, name: "LaserDisc" },
	{ id: 3, name: "TV - Encode" },
	{ id: 4, name: "TV - Raw" },
	{ id: 5, name: "DVD - Remux" },
	{ id: 6, name: "DVD - Encode" },
	{ id: 7, name: "WEB - Mini" },
	{ id: 8, name: "WEB - Encode" },
	{ id: 9, name: "WEB-DL" },
	{ id: 11, name: "BD - Disc" },
	{ id: 12, name: "BD - Mini" },
	{ id: 13, name: "BD - Encode" },
	{ id: 14, name: "BD - Remux" },
	{ id: 15, name: "Hybrid" },
	{ id: 16, name: "DVD - Disc" },
] as const;

export const NEKOBT_VIDEO_CODECS = [
	{ id: 0, name: "Other" },
	{ id: 1, name: "H264" },
	{ id: 2, name: "H265" },
	{ id: 3, name: "AV1" },
	{ id: 4, name: "VP9" },
	{ id: 5, name: "MPEG-2" },
	{ id: 6, name: "MPEG-4" },
	{ id: 7, name: "WMV" },
	{ id: 8, name: "VC1" },
] as const;

export function getNekoBtVideoTypeName(id: number) {
	return NEKOBT_VIDEO_TYPES.find((item) => item.id === id)?.name ?? null;
}

export function getNekoBtVideoCodecName(id: number) {
	return NEKOBT_VIDEO_CODECS.find((item) => item.id === id)?.name ?? null;
}
