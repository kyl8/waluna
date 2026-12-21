export interface EpisodeSourceModalProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	animeTitle: string;
	animeLogo?: string;
	animeRomajiTitle?: string;
	episodeNumber: number;
	animeId: string;
	infoSource?: string;
}

import type { TorrentPlaybackFile } from "@/hooks/useTorrentPlayback";

export type TorrentResult = ProviderTorrentResult;
export type VideoTypeFilter = "all" | "9" | "13" | "14" | "8" | "3" | "6";
export type VideoCodecFilter = "all" | "1" | "2" | "3" | "4";

export type PickerFile = TorrentPlaybackFile;

import type { TorrentResult as ProviderTorrentResult } from "@/server/torrent-providers";
