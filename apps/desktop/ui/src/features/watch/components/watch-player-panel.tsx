import {
	MpvLoadingStage,
	useMpvLoadingImage,
} from "@/components/player/mpv/mpv-loading-stage";
import { AnimePlayer } from "@/components/player/videoplayer";
import { usePlayerOperationTask } from "@/lib/observability-store";
import { isDesktopRuntime } from "@/server/utils";
import type { WatchPlayerPanelProps } from "../types/watch-player-panel.types";
import { EmbedPlayerShell } from "./embed-player-shell";
import {
	ExternalStreamErrorState,
	ResolvingStreamState,
	ResumeCheckingState,
	ResumePromptState,
	WatchSourceAuthPanel,
} from "./watch-player-states";

export function WatchPlayerPanel(props: WatchPlayerPanelProps) {
	const operationTask = usePlayerOperationTask(props.operationId);
	const {
		resolvingStream,
		externalStreamFailed = false,
		resumeCheckPending = false,
		resumePrompt = null,
	} = props;
	const desktopMpv =
		isDesktopRuntime() && !props.embedUrl && !externalStreamFailed;
	const loadingImageSrc = useMpvLoadingImage(
		`${props.operationId ?? props.title}:${props.currentEpisodeIndex}`,
		desktopMpv,
	);
	const playbackSurfaceKey = resolvingStream
		? "resolving"
		: externalStreamFailed
			? "external-error"
			: resumeCheckPending
				? "resume-check"
				: resumePrompt
					? "resume-prompt"
					: props.embedUrl
						? "embed-player"
						: "anime-player";

	if (desktopMpv && (resolvingStream || resumeCheckPending || resumePrompt)) {
		return (
			<MpvLoadingStage
				onBack={props.onBack}
				imageSrc={loadingImageSrc}
				resumePrompt={
					resolvingStream || resumeCheckPending ? null : resumePrompt
				}
			/>
		);
	}

	return (
		<div className={desktopMpv ? "contents" : "relative z-50 w-full"}>
			<div
				key={playbackSurfaceKey}
				className={
					desktopMpv
						? "contents"
						: "overflow-hidden rounded-xl border border-border/50 bg-black shadow-2xl"
				}
			>
				{resolvingStream ? (
					<ResolvingStreamState
						sourceLabel={props.sourceLabel}
						message={operationTask?.message}
						progress={operationTask?.aggregateProgress}
					/>
				) : externalStreamFailed ? (
					props.sourceAuth?.required ? (
						<WatchSourceAuthPanel
							auth={props.sourceAuth}
							onRetry={props.onRetryExternalStream}
						/>
					) : (
						<ExternalStreamErrorState
							error={props.externalStreamError}
							sourceLabel={props.sourceLabel}
							onRetry={props.onRetryExternalStream}
						/>
					)
				) : resumeCheckPending ? (
					<ResumeCheckingState />
				) : resumePrompt ? (
					<ResumePromptState prompt={resumePrompt} />
				) : props.embedUrl ? (
					<EmbedPlayerShell
						embedUrl={props.embedUrl}
						title={props.title}
						episodeTitle={props.episodeTitle}
						season={props.season}
						episodes={props.episodes}
						currentEpisodeIndex={props.currentEpisodeIndex}
						sourceLabel={props.sourceLabel}
						initialTimeSeconds={props.initialTimeSeconds}
						durationSeconds={props.durationSecondsOverride}
						onBack={props.onBack}
						onEpisodeSelect={props.onEpisodeSelect}
						onNextEpisode={props.onNextEpisode}
						onPlaybackProgress={props.onPlaybackProgress}
					/>
				) : (
					<AnimePlayer
						loadingImageSrc={loadingImageSrc}
						operationId={props.operationId}
						src={props.playerSrc}
						poster={props.poster}
						autoPlay={props.autoPlay}
						title={props.title}
						season={props.season}
						episodeTitle={props.episodeTitle}
						episodes={props.episodes}
						currentEpisodeIndex={props.currentEpisodeIndex}
						subtitles={props.subtitles}
						audioTracks={props.audioTracks}
						qualities={props.qualities}
						selectedQuality={props.selectedQuality}
						onQualityChange={props.onQualityChange}
						skipIntro={props.skipIntro}
						durationSecondsOverride={props.durationSecondsOverride}
						initialTimeSeconds={props.initialTimeSeconds ?? null}
						episodeSkipIds={props.episodeSkipIds}
						onPlaybackProgress={props.onPlaybackProgress}
						onBack={props.onBack}
						onEpisodeSelect={props.onEpisodeSelect}
						onNextEpisode={props.onNextEpisode}
						onPlaybackError={props.onPlaybackError}
						scrobbleTelemetry={props.scrobbleTelemetry}
						scrobbleNotice={props.scrobbleNotice}
						onForceScrobble={props.onForceScrobble}
					/>
				)}
			</div>
		</div>
	);
}
