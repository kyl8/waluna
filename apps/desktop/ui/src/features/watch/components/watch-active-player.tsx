import { useQueryClient } from "@tanstack/react-query";
import { BookmarkCheck, Check } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PlaybackProgressSnapshot } from "@/components/player/player-contract";
import { getPrimarySrc } from "@/components/player/utils/source-utils";
import { usePluginPlayerBridge } from "@/hooks/usePluginPlayerBridge";
import { useWatchTogether } from "@/features/rooms/context/watch-together-context";
import { t, useI18n } from "@/lib/i18n";
import { usePlayerOperationLifecycle } from "@/lib/observability-store";
import { testSourceAuthFn } from "@/server/sources";
import { useWatchArtworkPreload } from "../hooks/use-watch-artwork-preload";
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
			return t("watch.error.code", { code: record.code });
		}
	}
	return t("watch.error.loadFailed");
}

interface WatchActivePlayerProps {
	watch: ReturnType<typeof useWatchScreen>;
}

export function WatchActivePlayer({ watch }: WatchActivePlayerProps) {
	const { t: translate } = useI18n();
	usePlayerOperationLifecycle(watch.streamOperationId);
	useWatchArtworkPreload({
		logo: watch.logo,
		episodes: watch.playerEpisodes,
		currentEpisodeIndex: watch.playerEpisodeIndex,
	});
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
	const lastPlaybackRef = useRef<{
		currentTime: number;
		duration: number;
		paused: boolean;
	} | null>(null);
	const metadataSyncedRef = useRef(false);
	const syncedAnimeKeyRef = useRef<string>("");

	const isTmdbPrimary =
		watch.search.infoSource?.toLowerCase() === "tmdb" ||
		watch.anime?.meta?.source === "tmdb";

	const pluginContext = useMemo(() => {
		const rawAnilistId = watch.anime?.ids?.anilist ?? watch.anime?.id;
		const numericAnilistId =
			!isTmdbPrimary &&
			rawAnilistId !== undefined &&
			Number(rawAnilistId) > 0 &&
			String(rawAnilistId) !== String(watch.anime?.ids?.tmdb ?? "")
				? Number(rawAnilistId)
				: undefined;
		const coverImage =
			watch.anime?.artwork?.poster ||
			watch.anime?.artwork?.coverLarge ||
			watch.anime?.artwork?.coverMedium ||
			watch.anime?.artwork?.cover ||
			watch.anime?.coverImage ||
			watch.anime?.artwork?.banner ||
			watch.anime?.bannerImage ||
			undefined;
		const animeMeta = watch.anime
			? {
					title: watch.anime.titles?.display || watch.anime.title,
					romajiTitle: watch.anime.titles?.romaji || watch.anime.romajiTitle,
					englishTitle: watch.anime.titles?.english,
					anilistId: numericAnilistId,
					coverImage,
					bannerImage:
						watch.anime.artwork?.banner || watch.anime.bannerImage,
					format: watch.anime.format,
					totalEpisodes: watch.anime.episodes,
					trailerUrl:
						watch.anime.trailer?.site === "youtube" && watch.anime.trailer?.id
							? `https://www.youtube.com/watch?v=${watch.anime.trailer.id}`
							: watch.anime.trailerUrl,
				}
			: watch.title &&
					watch.title !== translate("watch.unknownAnime") &&
					watch.title !== "Unknown Anime"
				? { title: watch.title }
				: null;

		const episodeImage =
			watch.currentEpisodeImage || watch.currentEpData?.image || undefined;

		return {
			anime: animeMeta,
			episode: watch.currentEpData
				? {
						number: watch.currentEpData.number,
						title: getLibraryEpisodeTitle(
							watch.currentEpData.title,
							watch.currentEpData.number,
						),
						image: episodeImage,
						source: watch.search.source,
					}
				: {
						number: watch.search.ep ?? watch.currentEpisodeNumber,
						image: episodeImage,
						source: watch.search.source,
					},
			stream: watch.resolvedSrc
				? {
						type: "direct",
						quality:
							watch.selectedQuality !== "auto"
								? watch.selectedQuality
								: undefined,
					}
				: null,
		};
	}, [
		isTmdbPrimary,
		watch.anime,
		watch.title,
		watch.currentEpData,
		watch.currentEpisodeImage,
		watch.currentEpisodeNumber,
		watch.search.ep,
		watch.search.source,
		watch.resolvedSrc,
		watch.selectedQuality,
		translate,
	]);

	const bridge = usePluginPlayerBridge({
		context: pluginContext,
	});
	const watchTogether = useWatchTogether();
	const lastRoomMediaKeyRef = useRef<string>("");

	useEffect(() => {
		if (!watchTogether?.room) {
			lastRoomMediaKeyRef.current = "";
			return;
		}
		if (!watchTogether.room.isHost && !watchTogether.room.allowGuestControl) {
			return;
		}
		const anilistId = pluginContext.anime?.anilistId;
		const episodeNumber =
			pluginContext.episode?.number ?? watch.currentEpisodeNumber ?? 1;
		const animeTitle =
			pluginContext.anime?.title ||
			watch.title ||
			translate("watch.defaultAnimeTitle");
		if (!anilistId || !Number.isInteger(anilistId) || anilistId <= 0) return;

		const roomMedia = watchTogether.room.media;
		if (
			roomMedia &&
			roomMedia.anilistId === anilistId &&
			roomMedia.episodeNumber === episodeNumber
		) {
			lastRoomMediaKeyRef.current = `${anilistId}:${episodeNumber}`;
			return;
		}
		const key = `${anilistId}:${episodeNumber}`;
		if (lastRoomMediaKeyRef.current === key) return;
		lastRoomMediaKeyRef.current = key;

		const rawHash = watch.isTorrent ? (watch.torrentId ?? undefined) : undefined;
		const safeMagnetHash =
			rawHash && /^[0-9a-fA-F]{40}$|^[A-Za-z2-7]{32}$/.test(rawHash)
				? rawHash
				: undefined;

		watchTogether.notifyLocalEpisodeChange({
			anilistId,
			episodeNumber,
			animeTitle,
			animePoster: pluginContext.anime?.coverImage,
			preferredSourceId: watch.isTorrent
				? undefined
				: (watch.search.source ?? undefined),
			preferredSourceName: watch.isTorrent
				? undefined
				: (sourceAuth.sourceName || watch.search.source || undefined),
			preferredSourceRequiresAuth: Boolean(
				!watch.isTorrent &&
					(watch.externalStreamAuthRequired ||
						sourceAuth.isDiscord ||
						sourceAuth.required),
			),
			magnetHash: safeMagnetHash,
		});
	}, [
		pluginContext.anime?.anilistId,
		pluginContext.anime?.coverImage,
		pluginContext.anime?.title,
		pluginContext.episode?.number,
		sourceAuth.isDiscord,
		sourceAuth.required,
		sourceAuth.sourceName,
		watch.currentEpisodeNumber,
		watch.externalStreamAuthRequired,
		watch.isTorrent,
		watch.search.source,
		watch.title,
		watch.torrentId,
		watchTogether,
	]);

	useEffect(() => {
		lastEventRef.current = "";
		lastPlaybackRef.current = null;
		metadataSyncedRef.current = false;
		syncedAnimeKeyRef.current = "";
	}, [watch.search.ep, watch.torrentId, watch.resolvedSrc]);

	useEffect(() => {
		const pb = lastPlaybackRef.current;
		const title = pluginContext.anime?.title;
		if (!pb || !title) return;
		if (lastEventRef.current !== "play" && lastEventRef.current !== "pause") {
			return;
		}
		const key = [
			title,
			pluginContext.anime?.anilistId ?? "",
			pluginContext.anime?.coverImage ?? "",
			pluginContext.episode?.number ?? "",
			pluginContext.episode?.title ?? "",
			pluginContext.episode?.image ?? "",
		].join("|");
		if (syncedAnimeKeyRef.current === key) return;
		syncedAnimeKeyRef.current = key;
		bridge.sendMetadataReady(pb.currentTime, pb.duration, pb.paused);
	}, [pluginContext, bridge]);

	const handlePlaybackProgress = useCallback(
		(snapshot: PlaybackProgressSnapshot) => {
			watch.handlePlaybackProgress(snapshot);

			switch (snapshot.event) {
				case "play":
					lastPlaybackRef.current = {
						currentTime: snapshot.currentTime,
						duration: snapshot.duration,
						paused: false,
					};
					if (lastEventRef.current === "pause") {
						bridge.sendResume(snapshot.currentTime, snapshot.duration);
					} else if (lastEventRef.current !== "play") {
						bridge.sendPlay(snapshot.currentTime, snapshot.duration);
					}
					lastEventRef.current = "play";
					if (snapshot.duration > 0) {
						metadataSyncedRef.current = true;
					}
					break;
				case "loadedmetadata":
					lastPlaybackRef.current = {
						currentTime: snapshot.currentTime,
						duration: snapshot.duration,
						paused: lastEventRef.current === "pause",
					};
					if (
						snapshot.duration > 0 &&
						!metadataSyncedRef.current &&
						(lastEventRef.current === "play" || lastEventRef.current === "pause")
					) {
						metadataSyncedRef.current = true;
						bridge.sendMetadataReady(
							snapshot.currentTime,
							snapshot.duration,
							lastEventRef.current === "pause",
						);
					}
					break;
				case "pause":
					lastPlaybackRef.current = {
						currentTime: snapshot.currentTime,
						duration: snapshot.duration,
						paused: true,
					};
					bridge.sendPause(snapshot.currentTime, snapshot.duration);
					lastEventRef.current = "pause";
					break;
				case "seek":
					lastPlaybackRef.current = {
						currentTime: snapshot.currentTime,
						duration: snapshot.duration,
						paused: lastEventRef.current === "pause",
					};
					bridge.sendSeek(
						snapshot.currentTime,
						snapshot.duration,
						lastEventRef.current === "pause",
					);
					break;
				case "ended":
					lastPlaybackRef.current = null;
					bridge.sendEnded();
					lastEventRef.current = "ended";
					if (
						watchTogether?.room?.isHost &&
						watchTogether.room.queue.length > 0
					) {
						void watchTogether.playNextInQueue();
					}
					break;
				case "timeupdate": {
					const isPaused = lastEventRef.current === "pause";
					lastPlaybackRef.current = {
						currentTime: snapshot.currentTime,
						duration: snapshot.duration,
						paused: isPaused,
					};
					if (snapshot.duration > 0 && !metadataSyncedRef.current) {
						metadataSyncedRef.current = true;
						bridge.sendMetadataReady(
							snapshot.currentTime,
							snapshot.duration,
							isPaused,
						);
					} else {
						bridge.sendTimeupdate(
							snapshot.currentTime,
							snapshot.duration,
							isPaused,
						);
					}
					break;
				}
			}
		},
		[
			watch.handlePlaybackProgress,
			bridge,
		],
	);

	return (
		<>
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
				initialTimeSeconds={watch.qualityResumeTime ?? watch.initialTimeSeconds}
				skipIntro={watch.sourceSkipIntro}
				episodeSkipIds={{
					malId: watch.anime?.ids?.mal ?? undefined,
					anilistId: isTmdbPrimary
						? undefined
						: (watch.anime?.ids?.anilist ?? undefined),
					episode: watch.currentEpisodeNumber,
					title:
						watch.anime?.titles?.display || watch.anime?.title || watch.title,
					romajiTitle:
						watch.anime?.titles?.romaji ||
						watch.anime?.romajiTitle ||
						undefined,
					infoSource:
						watch.search.infoSource || watch.anime?.meta?.source || undefined,
				}}
				resumeCheckPending={watch.resumeCheckPending}
				resumePrompt={watch.resumePrompt}
				playerSrc={watch.resolvedSrc}
				poster={watch.currentEpisodeImage || watch.currentEpData?.image}
				backdrop={
					watch.anime?.artwork?.banner ||
					watch.anime?.bannerImage ||
					watch.anime?.artwork?.poster ||
					watch.anime?.artwork?.coverLarge ||
					watch.anime?.coverImage ||
					undefined
				}
				logo={watch.logo}
				title={watch.title}
				season={
					watch.torrentSeason ||
					(watch.title &&
					watch.title !== translate("watch.unknownAnime") &&
					watch.title !== "Unknown Anime"
						? watch.title
						: undefined)
				}
				episodeTitle={watch.subtitle}
				episodes={watch.playerEpisodes}
				currentEpisodeIndex={watch.playerEpisodeIndex}
				subtitles={watch.playerSubtitles}
				audioTracks={watch.playerAudioTracks}
				sourceAudioOptions={watch.sourceAudioOptions}
				selectedSourceAudio={watch.selectedSourceAudio}
				onSourceAudioChange={watch.selectSourceAudio}
				qualities={watch.playerQualities}
				selectedQuality={watch.selectedQuality}
				onQualityChange={watch.selectQuality}
				durationSecondsOverride={watch.durationOverride}
				autoPlay={!watch.playbackBlockedByResume && watch.autoPlayEnabled}
				onBack={watch.goBack}
				onEpisodeSelect={(episode) => watch.openEpisodeSource(episode)}
				onNextEpisode={watch.openNextEpisode}
				onPlaybackError={onPlaybackError}
				onPlaybackProgress={handlePlaybackProgress}
				scrobbleTelemetry={watch.scrobbleTelemetry}
				scrobbleNotice={watch.scrobbleNotice}
				onForceScrobble={watch.forceScrobble}
			/>
			{watch.externalEmbedUrl &&
				watch.scrobbleNotice &&
				typeof document !== "undefined" &&
				createPortal(
					<div
						role="status"
						aria-live="polite"
						className="waluna-library-popover pointer-events-none fixed right-5 top-12 z-[260] inline-flex items-center gap-2 rounded-lg bg-zinc-950/92 px-3.5 py-2 text-xs font-medium text-zinc-100 shadow-2xl backdrop-blur-md"
					>
						{watch.scrobbleNotice.kind === "scrobbled" ? (
							<Check className="size-3.5 shrink-0 text-zinc-100" />
						) : (
							<BookmarkCheck className="size-3.5 shrink-0 text-zinc-300" />
						)}
						<span>{watch.scrobbleNotice.message}</span>
					</div>,
					document.body,
				)}
		</>
	);
}
