import type {
	AudioTrack,
	Episode,
	QualityLevel,
	SubtitleTrack,
	VideoStats,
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
	title?: string;
	season?: string;
	episodeTitle?: string;
	episodes?: Episode[];
	currentEpisodeIndex?: number;
	onBack?: () => void;
	onEpisodeSelect?: (episode: Episode, index: number) => void;
	onNextEpisode?: () => void;
	skipIntro?: { start: number; end: number } | null;
	episodeSkipIds?: { malId?: number; anilistId?: number; episode: number };
	autoPlay?: boolean;
	subtitles?: SubtitleTrack[];
	audioTracks?: AudioTrack[];
	qualities?: QualityLevel[];
	durationSecondsOverride?: number | null;
	initialStats?: Partial<VideoStats>;
	onPlaybackError?: (error: unknown) => void;
	initialTimeSeconds?: number | null;
	onPlaybackProgress?: (snapshot: PlaybackProgressSnapshot) => void;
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

export function formatCompactTime(totalSeconds: number): string {
	if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return "00:00";
	const seconds = Math.floor(totalSeconds);
	const hours = Math.floor(seconds / 3600);
	const minutes = Math.floor((seconds % 3600) / 60);
	const secs = seconds % 60;
	if (hours > 0)
		return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
	return `${minutes}:${String(secs).padStart(2, "0")}`;
}
