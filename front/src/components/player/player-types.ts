export interface Episode {
	id: string;
	number: number;
	title: string;
	image?: string;
	description?: string;
	duration?: string;
	airDate?: string;
	score?: number;
	numberDisplay?: string;
	sourceEpisode?: import("@/server/streams").SourceEpisodeItem;
}

export interface SubtitleTrack {
	id: string;
	label: string;
	language: string;
	src: string;
	isDefault?: boolean;
}

export interface AudioTrack {
	id: string;
	label: string;
	language: string;
}

export interface QualityLevel {
	id: string;
	label: string;
	height: number;
}

export interface VideoStats {
	resolution: string;
	bitrate: string;
	framerate: string;
	codec: string;
	bufferHealth: number;
	bandwidth: string;
	latency: string;
	downloaded: string;
	segments: number;
	decodedFrames: number;
	droppedFrames: number;
	stalls: number;
	audioCodec: string;
	currentQuality: string;
	mode: string;
}
