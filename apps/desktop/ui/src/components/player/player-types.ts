export interface Episode {
	id: string;
	number: number;
	title: string;
	image?: string;
	description?: string;
	duration?: string;
	airDate?: string;
	score?: number;
	filler?: boolean;
	isFiller?: boolean;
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
	url?: string;
	streamType?: string;
}
