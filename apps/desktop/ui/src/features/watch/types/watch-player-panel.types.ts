import type {
	PlaybackProgressSnapshot,
	PlayerProps,
	PlayerSrc,
	ResumePrompt,
} from "@/components/player/player-contract";
import type {
	AudioTrack,
	Episode,
	QualityLevel,
	SubtitleTrack,
} from "@/components/player/player-types";

import type { WatchSourceAuthState } from "../hooks/use-watch-source-auth";

export interface WatchPlayerPanelProps {
	operationId?: string | null;
	resolvingStream: boolean;
	externalStreamFailed?: boolean;
	externalStreamError?: string | null;
	sourceAuth?: WatchSourceAuthState;
	onRetryExternalStream?: () => Promise<unknown> | unknown;
	sourceLabel?: string;
	embedUrl?: string | null;
	initialTimeSeconds?: number | null;
	episodeSkipIds?: PlayerProps["episodeSkipIds"];
	skipIntro?: { start: number; end: number } | null;
	resumeCheckPending?: boolean;
	resumePrompt?: ResumePrompt | null;
	playerSrc: PlayerSrc;
	poster?: string;
	backdrop?: string;
	logo?: string;
	title: string;
	season?: string;
	episodeTitle: string;
	episodes: Episode[];
	currentEpisodeIndex: number;
	subtitles: SubtitleTrack[];
	audioTracks: AudioTrack[];
	sourceAudioOptions?: AudioTrack[];
	selectedSourceAudio?: string;
	onSourceAudioChange?: (audioId: string, currentTimeSeconds: number) => void;
	qualities: QualityLevel[];
	selectedQuality?: string;
	onQualityChange?: (qualityId: string, currentTimeSeconds: number) => void;
	durationSecondsOverride: number | null;
	autoPlay: boolean;
	onBack: () => void;
	onEpisodeSelect: (episode: Episode, index: number) => void;
	onNextEpisode: () => void;
	onPlaybackError: (error: unknown) => void;
	onPlaybackProgress?: (snapshot: PlaybackProgressSnapshot) => void;
	scrobbleTelemetry?: PlayerProps["scrobbleTelemetry"];
	scrobbleNotice?: PlayerProps["scrobbleNotice"];
	onForceScrobble?: PlayerProps["onForceScrobble"];
}
