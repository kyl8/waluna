import type {
	AudioTrack,
	Episode,
	QualityLevel,
	SubtitleTrack,
} from "./player-types";

export type PlayerSrc =
	| string
	| { src: string; type?: string }
	| Array<{ src: string; type?: string }>;

export interface PlayerProps {
	operationId?: string | null;
	src: PlayerSrc;
	poster?: string;
	loadingImageSrc?: string;
	logo?: string;
	title?: string;
	season?: string;
	episodeTitle?: string;
	episodes?: Episode[];
	currentEpisodeIndex?: number;
	onBack?: () => void;
	onEpisodeSelect?: (episode: Episode, index: number) => void;
	onNextEpisode?: () => void;
	skipIntro?: { start: number; end: number } | null;
	episodeSkipIds?: {
		malId?: number;
		anilistId?: number;
		episode: number;
		title?: string;
		romajiTitle?: string;
		infoSource?: string;
	};
	autoPlay?: boolean;
	subtitles?: SubtitleTrack[];
	audioTracks?: AudioTrack[];
	sourceAudioOptions?: AudioTrack[];
	selectedSourceAudio?: string;
	onSourceAudioChange?: (audioId: string, currentTimeSeconds: number) => void;
	qualities?: QualityLevel[];
	selectedQuality?: string;
	onQualityChange?: (qualityId: string, currentTimeSeconds: number) => void;
	durationSecondsOverride?: number | null;
	onPlaybackError?: (error: unknown) => void;
	initialTimeSeconds?: number | null;
	onPlaybackProgress?: (snapshot: PlaybackProgressSnapshot) => void;
	scrobbleTelemetry?: PlayerScrobbleTelemetry | null;
	scrobbleNotice?: PlayerScrobbleNotice | null;
	onForceScrobble?: () => void;
	suppressInitialLoading?: boolean;
	onReadyToDisplay?: () => void;
}

export interface PlayerScrobbleNotice {
	message: string;
	kind: "scrobbled" | "saved";
}

export interface PlayerScrobbleTelemetry {
	state: "monitoring" | "scrobbled" | "saving" | "unavailable" | "error";
	episodeNumber: number;
	thresholdPercent: number;
	thresholdRemainingSeconds: number;
	minDurationForRemaining: number;
	lastSavedAt: number | null;
	lastSavedPosition: number | null;
	scrobbledAt: number | null;
	scrobbledPosition: number | null;
	scrobbledPercent: number | null;
	libraryProgress: number | null;
	totalEpisodes: number | null;
	libraryStatus: string | null;
	lastError: string | null;
	reason: string | null;
}

export type PlaybackProgressEvent =
	| "play"
	| "pause"
	| "seek"
	| "timeupdate"
	| "ended"
	| "loadedmetadata";

export interface PlaybackProgressSnapshot {
	event: PlaybackProgressEvent;
	currentTime: number;
	duration: number;
}

export interface ResumePrompt {
	timeLabel: string;
	onResume: () => void;
	onStartOver: () => void;
}
