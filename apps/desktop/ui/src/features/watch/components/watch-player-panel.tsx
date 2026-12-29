import { useCallback, useEffect, useState } from "react";
import {
	MpvLoadingStage,
	useMpvLoadingImage,
} from "@/components/player/mpv/mpv-loading-stage";
import { getPrimarySrc } from "@/components/player/utils/source-utils";
import { AnimePlayer } from "@/components/player/videoplayer";
import { usePlayerOperationTask } from "@/lib/observability-store";
import { isDesktopRuntime } from "@/server/utils";
import { usePlayerSession } from "../context/player-session-store";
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
	const isDesktop = isDesktopRuntime();
	const desktopMpv = isDesktop && !props.embedUrl && !externalStreamFailed;
	const loadingImageSrc = useMpvLoadingImage(
		`${props.operationId ?? props.title}:${props.currentEpisodeIndex}`,
		desktopMpv,
	);
	const playerSession = usePlayerSession();
	const isMiniMode = playerSession?.mode === "mini";
	const primarySrc = getPrimarySrc(props.playerSrc);
	const [readySrc, setReadySrc] = useState<string>("");
	useEffect(() => {
		if (!primarySrc || resolvingStream || resumeCheckPending || resumePrompt) {
			setReadySrc("");
		}
	}, [primarySrc, resolvingStream, resumeCheckPending, resumePrompt]);
	const handleReadyToDisplay = useCallback(() => {
		if (primarySrc) setReadySrc(primarySrc);
	}, [primarySrc]);
	const canMountDesktopPlayer =
		desktopMpv &&
		!resolvingStream &&
		!resumeCheckPending &&
		!resumePrompt &&
		Boolean(primarySrc);
	const waitingForPlayer =
		desktopMpv &&
		!isMiniMode &&
		!resolvingStream &&
		!resumeCheckPending &&
		!resumePrompt &&
		(!primarySrc || readySrc !== primarySrc);
	const showDesktopLoadingStage =
		desktopMpv &&
		!isMiniMode &&
		(resolvingStream ||
			resumeCheckPending ||
			Boolean(resumePrompt) ||
			waitingForPlayer);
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

	if (isDesktop && externalStreamFailed && !resolvingStream) {
		const backdropImage = props.backdrop || props.poster;
		if (props.sourceAuth?.required) {
			return (
				<WatchSourceAuthPanel
					auth={props.sourceAuth}
					backdrop={backdropImage}
					fullscreenStage
					onBack={props.onBack}
					onRetry={props.onRetryExternalStream}
				/>
			);
		}
		return (
			<ExternalStreamErrorState
				error={props.externalStreamError}
				sourceLabel={props.sourceLabel}
				title={props.title}
				episodeTitle={props.episodeTitle}
				backdrop={backdropImage}
				fullscreenStage
				onBack={props.onBack}
				onRetry={props.onRetryExternalStream}
			/>
		);
	}

	if (desktopMpv) {
		return (
			<>
				{showDesktopLoadingStage && (
					<MpvLoadingStage
						elevated={canMountDesktopPlayer}
						onBack={props.onBack}
						imageSrc={loadingImageSrc}
						title={props.title}
						logo={props.logo}
						episodeTitle={props.episodeTitle}
						poster={props.poster}
						backdrop={props.backdrop}
						resumePrompt={
							resolvingStream || resumeCheckPending ? null : resumePrompt
						}
					/>
				)}
				{canMountDesktopPlayer && (
					<div className="contents">
						<AnimePlayer
							loadingImageSrc={loadingImageSrc}
							operationId={props.operationId}
							src={props.playerSrc}
							poster={props.poster}
							logo={props.logo}
							autoPlay={props.autoPlay}
							title={props.title}
							season={props.season}
							episodeTitle={props.episodeTitle}
							episodes={props.episodes}
							currentEpisodeIndex={props.currentEpisodeIndex}
							subtitles={props.subtitles}
							audioTracks={props.audioTracks}
							sourceAudioOptions={props.sourceAudioOptions}
							selectedSourceAudio={props.selectedSourceAudio}
							onSourceAudioChange={props.onSourceAudioChange}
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
							suppressInitialLoading={showDesktopLoadingStage}
							onReadyToDisplay={handleReadyToDisplay}
						/>
					</div>
				)}
			</>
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
							onBack={props.onBack}
							onRetry={props.onRetryExternalStream}
						/>
					) : (
						<ExternalStreamErrorState
							error={props.externalStreamError}
							sourceLabel={props.sourceLabel}
							title={props.title}
							episodeTitle={props.episodeTitle}
							onBack={props.onBack}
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
						logo={props.logo}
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
						logo={props.logo}
						autoPlay={props.autoPlay}
						title={props.title}
						season={props.season}
						episodeTitle={props.episodeTitle}
						episodes={props.episodes}
						currentEpisodeIndex={props.currentEpisodeIndex}
						subtitles={props.subtitles}
						audioTracks={props.audioTracks}
						sourceAudioOptions={props.sourceAudioOptions}
						selectedSourceAudio={props.selectedSourceAudio}
						onSourceAudioChange={props.onSourceAudioChange}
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
