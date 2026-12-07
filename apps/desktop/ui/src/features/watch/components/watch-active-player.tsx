import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PlaybackProgressSnapshot } from "@/components/player/player-contract";
import { getPrimarySrc } from "@/components/player/utils/source-utils";
import { usePluginPlayerBridge } from "@/hooks/usePluginPlayerBridge";
import { usePlayerOperationLifecycle } from "@/lib/observability-store";
import { walunaSocket } from "@/lib/waluna-socket";
import { testSourceAuthFn } from "@/server/sources";
import type { useWatchScreen } from "../hooks/use-watch-screen";
import { useWatchSourceAuth } from "../hooks/use-watch-source-auth";
import { getLibraryEpisodeTitle } from "../utils/watch-progress-utils";
import { WatchPlayerPanel } from "./watch-player-panel";

function extractPlaybackErrorMessage(error: unknown): string {
	if (typeof error === "string" && error.trim()) return error.trim();
	if (error instanceof Error && error.message.trim())
		return error.message.trim();
	if (error && typeof error === "object") {
		const record = error as { message?: unknown; code?: unknown };
		if (typeof record.message === "string" && record.message.trim()) {
			return record.message.trim();
		}
		if (typeof record.code === "number") {
			return `Erro de reprodução (código ${record.code})`;
		}
	}
	return "Não foi possível carregar este vídeo.";
}

interface WatchActivePlayerProps {
	watch: ReturnType<typeof useWatchScreen>;
}

export function WatchActivePlayer({ watch }: WatchActivePlayerProps) {
	usePlayerOperationLifecycle(watch.streamOperationId);
	const queryClient = useQueryClient();
	const currentSrc = getPrimarySrc(watch.resolvedSrc);
	const [playbackErrorState, setPlaybackErrorState] = useState<{
		src: string;
		error: string;
	} | null>(null);
	const runtimePlaybackError =
		playbackErrorState && playbackErrorState.src === currentSrc
			? playbackErrorState.error
			: null;
	const retryExternalStream = useCallback(async () => {
		setPlaybackErrorState(null);
		return watch.retryExternalStream();
	}, [watch]);
	const sourceAuth = useWatchSourceAuth({
		sourceId: watch.isTorrent ? null : watch.search.source,
		authRequired: watch.externalStreamAuthRequired,
		error: runtimePlaybackError || watch.externalStreamError,
		onAuthenticated: retryExternalStream,
	});
	const onPlaybackError = useCallback(
		(error: unknown) => {
			console.error("Playback Error:", error);
			const message = extractPlaybackErrorMessage(error);
			setPlaybackErrorState({ src: currentSrc, error: message });
			if (!watch.isTorrent && watch.search.source) {
				void testSourceAuthFn({ data: watch.search.source })
					.catch((authError) => {
						const authMessage = extractPlaybackErrorMessage(authError);
						setPlaybackErrorState({ src: currentSrc, error: authMessage });
					})
					.finally(() => {
						void queryClient.invalidateQueries({
							queryKey: ["sources", "auth"],
						});
					});
			}
		},
		[currentSrc, queryClient, watch.isTorrent, watch.search.source],
	);
	const lastEventRef = useRef<string>("");

	const pluginContext = useMemo(
		() => ({
			anime: watch.anime
				? {
						title: watch.anime.title,
						anilistId: watch.anime.id,
						coverImage: watch.anime.coverImage,
						format: watch.anime.format,
						totalEpisodes: watch.anime.episodes,
					}
				: null,
			episode: watch.currentEpData
				? {
						number: watch.currentEpData.number,
						title: getLibraryEpisodeTitle(
							watch.currentEpData.title,
							watch.currentEpData.number,
						),
						source: watch.search.source,
					}
				: { number: watch.search.ep, source: watch.search.source },
			stream: watch.resolvedSrc ? { type: "direct" } : null,
		}),
		[
			watch.anime,
			watch.currentEpData,
			watch.search.ep,
			watch.search.source,
			watch.resolvedSrc,
		],
	);

	const bridge = usePluginPlayerBridge({
		context: pluginContext,
	});

	useEffect(() => {
		lastEventRef.current = "";
	}, [watch.search.ep, watch.torrentId, watch.resolvedSrc]);

	const handlePlaybackProgress = useCallback(
		(snapshot: PlaybackProgressSnapshot) => {
			watch.handlePlaybackProgress(snapshot);
			const socketPayload = {
				session_id: String(
					watch.torrentId ||
						`${watch.search.source || "source"}:${watch.search.animeId || watch.search.name || "watch"}:${watch.search.ep || 1}`,
				),
				position_seconds: snapshot.currentTime,
				duration_seconds: snapshot.duration,
				event: snapshot.event,
			};

			switch (snapshot.event) {
				case "play":
					walunaSocket.send("playback.play", socketPayload);
					if (lastEventRef.current !== "play") {
						bridge.sendPlay(snapshot.currentTime, snapshot.duration);
						lastEventRef.current = "play";
					}
					break;
				case "pause":
					walunaSocket.send("playback.pause", socketPayload);
					bridge.sendPause(snapshot.currentTime, snapshot.duration);
					lastEventRef.current = "pause";
					break;
				case "seek":
					walunaSocket.send("playback.seek", {
						...socketPayload,
						position_seconds: snapshot.currentTime,
					});
					bridge.sendSeek(
						snapshot.currentTime,
						snapshot.duration,
						lastEventRef.current === "pause",
					);
					break;
				case "ended":
					walunaSocket.send("playback.stop", socketPayload);
					bridge.sendEnded();
					lastEventRef.current = "ended";
					break;
				case "timeupdate":
					walunaSocket.send("client.report_progress", socketPayload);
					bridge.sendTimeupdate(snapshot.currentTime, snapshot.duration, false);
					break;
			}
		},
		[
			watch.handlePlaybackProgress,
			watch.torrentId,
			watch.search.source,
			watch.search.animeId,
			watch.search.name,
			watch.search.ep,
			bridge,
		],
	);

	return (
		<WatchPlayerPanel
			operationId={watch.streamOperationId}
			resolvingStream={watch.resolvingStream}
			externalStreamFailed={
				watch.externalStreamFailed || Boolean(runtimePlaybackError)
			}
			externalStreamError={runtimePlaybackError || watch.externalStreamError}
			sourceAuth={sourceAuth}
			onRetryExternalStream={retryExternalStream}
			sourceLabel={watch.search.source}
			embedUrl={watch.externalEmbedUrl}
			initialTimeSeconds={watch.initialTimeSeconds}
			episodeSkipIds={{
				malId: watch.anime?.ids?.mal ?? undefined,
				anilistId: watch.anime?.ids?.anilist ?? undefined,
				episode: watch.currentEpisodeNumber,
			}}
			resumeCheckPending={watch.resumeCheckPending}
			resumePrompt={watch.resumePrompt}
			playerSrc={watch.resolvedSrc}
			poster={watch.currentEpData?.image}
			title={watch.title}
			season={watch.torrentSeason}
			episodeTitle={watch.subtitle}
			episodes={watch.playerEpisodes}
			currentEpisodeIndex={watch.playerEpisodeIndex}
			subtitles={watch.playerSubtitles}
			audioTracks={watch.playerAudioTracks}
			qualities={watch.playerQualities}
			durationSecondsOverride={watch.durationOverride}
			autoPlay={!watch.playbackBlockedByResume && watch.autoPlayEnabled}
			onBack={watch.goBack}
			onEpisodeSelect={(episode) => watch.openEpisodeSource(episode)}
			onNextEpisode={watch.openNextEpisode}
			onPlaybackError={onPlaybackError}
			onPlaybackProgress={handlePlaybackProgress}
		/>
	);
}
