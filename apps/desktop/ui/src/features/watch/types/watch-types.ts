export interface WatchSearch {
	type?: "anime" | "torrent";
	name?: string;
	fileName?: string;
	streamMode?: "hls" | "direct";
	animeId?: string;
	animeTitle?: string;
	animeRomajiTitle?: string;
	aliases?: string;
	source?: string;
	infoSource?: string;
	sourceEpisode?: string;
	ep?: number;
	fileIndex?: number;
	operationId?: string;
}

export interface ParsedTorrentTitle {
	title: string;
	seasonNumber: number | null;
	episodeNumber: number | null;
	resolution: string | null;
	codecs: string | null;
	subber: string | null;
}
