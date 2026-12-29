import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { sourceStreamSkipInterval } from "@/components/player/mpv/episode-skips";
import type { PlayerSrc } from "@/components/player/player-contract";
import type {
	AudioTrack,
	QualityLevel,
	SubtitleTrack,
} from "@/components/player/player-types";
import { animeDetailsOptions } from "@/hooks/useAnimeDetails";
import { animeEpisodesOptions } from "@/hooks/useAnimeEpisodes";
import { useResolveAnimeStream, useSourceEpisodes } from "@/hooks/useStreams";
import { useTorrentFiles } from "@/hooks/useTorrent";
import { t as translateI18n, useI18n } from "@/lib/i18n";
import { reportPlayerMilestone } from "@/lib/observability-store";
import type { WalunaSettings } from "@/lib/settings";
import { getSettings } from "@/lib/settings";
import { isSourceAuthRequiredError } from "@/lib/source-auth-client";
import { normalizeAnimeData, normalizeEpisodes } from "@/server/anime-adapter";
import type { SourceEpisodeItem } from "@/server/streams";
import { getTorrentStreamUrl } from "@/server/torrent";
import { isDesktopRuntime, resolveClientApiUrl } from "@/server/utils";
import type { WatchSearch } from "../types/watch-types";
import {
	decodeRouteId,
	formatQualityLabel,
	isContainerOnlyQuality,
	isLikelyTorrentIdentifier,
	parseQualityHeight,
	parseTorrentTitle,
} from "../utils/watch-utils";

interface UseWatchMediaDataOptions extends WatchSearch {
	routeId: string;
}

const EMPTY_AUDIO_TRACKS: AudioTrack[] = [];
const EMPTY_QUALITIES: QualityLevel[] = [];

export function useWatchMediaData({
	routeId,
	type,
	name,
	fileName,
	animeTitle,
	animeRomajiTitle,
	aliases: serializedAliases,
	source,
	sourceEpisode,
	infoSource,
	ep,
	fileIndex,
	animeId,
	operationId,
}: UseWatchMediaDataOptions) {
	const { t } = useI18n();
	const queryClient = useQueryClient();
	const [settings, setSettingsState] = useState<WalunaSettings>(() =>
		getSettings(),
	);

	const torrentId = useMemo(() => decodeRouteId(routeId), [routeId]);
	const desktopMpv = isDesktopRuntime();
	const isTorrent =
		type === "torrent" || (!type && isLikelyTorrentIdentifier(torrentId));
	const animeContextId = useMemo(() => {
		if (!isTorrent) return String(routeId || "");
		return String(animeId || "").trim();
	}, [animeId, isTorrent, routeId]);
	const shouldLoadAnimeContext = !isTorrent || animeContextId.length > 0;
	const externalInfoContext = Boolean(infoSource && infoSource !== "anilist");
	const requestedTorrentFileIndex = Number.isFinite(Number(fileIndex))
		? Math.max(0, Math.floor(Number(fileIndex)))
		: undefined;
	const requestedTorrentFileName =
		typeof fileName === "string" ? fileName.trim() : "";
	const torrentOperationId = useMemo(() => {
		if (!isTorrent) return null;
		if (operationId) return operationId;
		const suffix = globalThis.crypto?.randomUUID
			? globalThis.crypto.randomUUID()
			: `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
		return `torrent_${torrentId}_${requestedTorrentFileIndex ?? 0}_${suffix}`;
	}, [isTorrent, operationId, requestedTorrentFileIndex, torrentId]);
	const autoPlayEnabled = settings.playback.autoplay;

	useEffect(() => {
		const handleSettingsChanged = (event: Event) => {
			const payload = (event as CustomEvent).detail;
			if (payload && typeof payload === "object") {
				setSettingsState((prev) => ({ ...prev, ...payload }));
				return;
			}
			setSettingsState(getSettings());
		};

		window.addEventListener(
			"waluna-settings-changed",
			handleSettingsChanged as EventListener,
		);
		return () => {
			window.removeEventListener(
				"waluna-settings-changed",
				handleSettingsChanged as EventListener,
			);
		};
	}, []);

	const { data: rawDetails, isLoading: loadingAnimeDetails } = useQuery({
		...animeDetailsOptions(animeContextId || routeId, infoSource || "anilist"),
		enabled: shouldLoadAnimeContext && !!(animeContextId || routeId),
	});

	const { data: rawEpisodes } = useQuery({
		...animeEpisodesOptions(animeContextId || routeId, infoSource || "anilist"),
		enabled:
			!externalInfoContext &&
			shouldLoadAnimeContext &&
			!!(animeContextId || routeId),
	});

	const anime = useMemo(
		() => (rawDetails ? normalizeAnimeData(rawDetails) : null),
		[rawDetails],
	);
	const episodes = useMemo(() => normalizeEpisodes(rawEpisodes), [rawEpisodes]);

	const routeAliases = useMemo(
		() => parseWatchAliases(serializedAliases),
		[serializedAliases],
	);
	const playbackTitle =
		anime?.titles?.romaji ||
		anime?.titles?.display ||
		anime?.title ||
		animeRomajiTitle ||
		animeTitle ||
		name;
	const streamAliases = useMemo(() => {
		const candidates = [
			anime?.titles?.romaji,
			anime?.titles?.native,
			anime?.titles?.display,
			animeRomajiTitle,
			animeTitle,
			name,
			...(anime?.synonyms || []).slice(0, 6),
			...routeAliases,
		]
			.filter(Boolean)
			.map((titleText) => String(titleText).trim())
			.flatMap((titleText) => {
				const base = [titleText];
				if (titleText.includes(":")) base.push(titleText.split(":")[0].trim());
				if (titleText.includes("-")) base.push(titleText.split("-")[0].trim());
				return base;
			});

		return [...new Set(candidates)].filter(Boolean);
	}, [anime, animeRomajiTitle, animeTitle, name, routeAliases]);

	const targetEpisodeNumber = ep || 1;
	const resolvedSourceEpisode = useMemo(
		() => parseSourceEpisode(sourceEpisode),
		[sourceEpisode],
	);
	const sourceEpisodeDirectory = useMemo(
		() => sourceEpisodeDirectoryPayload(resolvedSourceEpisode),
		[resolvedSourceEpisode],
	);
	const sourceEpisodesQuery = useSourceEpisodes(
		!isTorrent ? source : undefined,
		playbackTitle,
		streamAliases,
		!isTorrent && !!source && !!playbackTitle,
		settings.content.preferredAudio,
		sourceEpisodeDirectory || undefined,
		animeId ? Number(animeId) : undefined,
	);
	const matchingSourceEpisode = useMemo(() => {
		if (
			resolvedSourceEpisode &&
			!resolvedSourceEpisode.isDirectory &&
			isSourceEpisodeForNumber(resolvedSourceEpisode, targetEpisodeNumber)
		) {
			return resolvedSourceEpisode;
		}
		const sourceEps = sourceEpisodesQuery?.data?.episodes;
		if (sourceEps && sourceEps.length > 0) {
			return (
				sourceEps.find(
					(e) =>
						Math.floor(e.number) === Math.floor(targetEpisodeNumber) &&
						!e.isDirectory,
				) || null
			);
		}
		return null;
	}, [
		resolvedSourceEpisode,
		targetEpisodeNumber,
		sourceEpisodesQuery?.data?.episodes,
	]);
	const sourceEpisodesLoading =
		!isTorrent &&
		!!source &&
		Boolean(sourceEpisodesQuery?.isLoading) &&
		(!resolvedSourceEpisode || !!sourceEpisodeDirectory);
	const sourceHasOnlyDirectories =
		!isTorrent &&
		!!source &&
		!sourceEpisodesQuery?.isLoading &&
		Boolean(sourceEpisodesQuery?.data?.episodes) &&
		(sourceEpisodesQuery?.data?.episodes?.length ?? 0) > 0 &&
		!matchingSourceEpisode;
	const waitingForCanonicalTitles =
		!isTorrent &&
		shouldLoadAnimeContext &&
		loadingAnimeDetails &&
		!resolvedSourceEpisode &&
		!matchingSourceEpisode;
	const streamQuery = useResolveAnimeStream(
		!isTorrent &&
			!waitingForCanonicalTitles &&
			!sourceEpisodesLoading &&
			!sourceHasOnlyDirectories
			? source
			: undefined,
		playbackTitle,
		targetEpisodeNumber,
		streamAliases,
		settings.content.preferredAudio,
		matchingSourceEpisode,
		animeId ? Number(animeId) : undefined,
	);
	const streamData = streamQuery?.data;
	const resolvingStream = Boolean(streamQuery?.isLoading);
	const externalStreamRequested = !isTorrent && Boolean(source);
	const externalEmbedUrl =
		!isTorrent && isExternalEmbedStream(streamData?.url, streamData?.streamType)
			? streamData?.url || null
			: null;
	const sourceEpisodesAuthFailed = Boolean(
		!matchingSourceEpisode &&
			isSourceAuthRequiredError(sourceEpisodesQuery?.data?.error),
	);
	const resolvedExternalStreamError =
		streamData?.error ||
		(streamQuery?.error ? String(streamQuery.error) : null) ||
		(sourceEpisodesQuery?.data?.ok === false
			? sourceEpisodesQuery.data.error
			: null) ||
		(sourceEpisodesQuery?.isError ? String(sourceEpisodesQuery.error) : null);
	const externalStreamAuthRequired = Boolean(
		externalStreamRequested &&
			(streamData?.code === "AuthRequired" ||
				isSourceAuthRequiredError(resolvedExternalStreamError)),
	);
	const animeContextPending = Boolean(
		!isTorrent &&
			!externalInfoContext &&
			shouldLoadAnimeContext &&
			loadingAnimeDetails &&
			!playbackTitle,
	);
	const externalStreamFailed = Boolean(
		externalStreamRequested &&
			!animeContextPending &&
			!waitingForCanonicalTitles &&
			!resolvingStream &&
			!sourceEpisodesLoading &&
			(sourceHasOnlyDirectories ||
				sourceEpisodesAuthFailed ||
				sourceEpisodesQuery?.isError ||
				(sourceEpisodesQuery?.data?.ok === false && !streamData?.ok) ||
				streamQuery?.isError ||
				(streamData && (!streamData.ok || !streamData.url))),
	);
	const retryExternalStream = useCallback(async () => {
		if (!source) return;
		await queryClient.invalidateQueries({ queryKey: ["sources", "auth"] });
		await queryClient.invalidateQueries({
			queryKey: ["source-episodes", source],
		});
		await queryClient.invalidateQueries({
			queryKey: ["resolve-stream", source],
		});
	}, [queryClient, source]);

	const { data: torrentFilesData, isLoading: torrentFilesLoading } =
		useTorrentFiles(isTorrent ? torrentId : null);

	const currentEpisodeNumber = targetEpisodeNumber;
	const currentEpData = episodes.find(
		(item) => item.number === currentEpisodeNumber,
	);
	const currentEpTitle = currentEpData?.title || "Unknown";

	const normalizedTorrentName = typeof name === "string" ? name.trim() : "";
	const torrentDisplaySource = normalizedTorrentName || torrentId;
	const torrentInfo = isTorrent
		? parseTorrentTitle(torrentDisplaySource)
		: null;
	const torrentTitle = torrentInfo?.title || torrentDisplaySource;
	const torrentSeason = torrentInfo?.seasonNumber
		? t("watch.torrent.season", { number: torrentInfo.seasonNumber })
		: undefined;
	const torrentEpisodeTitle = torrentInfo?.episodeNumber
		? t("player.episodes.episodeNumber", { number: torrentInfo.episodeNumber })
		: t("watch.torrent.episodeFallback");

	const torrentPlaybackSelection = useMemo(() => {
		if (!isTorrent) return null;

		const files: Array<{
			name: string;
			path: string;
			size: number;
			index: number;
		}> = torrentFilesData?.files || [];

		if (requestedTorrentFileIndex !== undefined && requestedTorrentFileName) {
			const selectedFromRoute = {
				name: requestedTorrentFileName,
				path: requestedTorrentFileName,
				size: 0,
				index: requestedTorrentFileIndex,
			};

			if (files.length === 0) return selectedFromRoute;
			const matchedFile = files.find(
				(file) => file.index === requestedTorrentFileIndex,
			);
			return matchedFile || selectedFromRoute;
		}

		if (files.length === 0) return null;

		if (requestedTorrentFileIndex !== undefined) {
			return (
				files.find((file) => file.index === requestedTorrentFileIndex) ?? null
			);
		}

		return torrentFilesData?.recommended_file ?? files[0] ?? null;
	}, [
		isTorrent,
		requestedTorrentFileIndex,
		requestedTorrentFileName,
		torrentFilesData?.files,
		torrentFilesData?.recommended_file,
	]);

	const torrentMediaResolved = Boolean(
		isTorrent &&
			torrentFilesData?.ok &&
			!torrentFilesData.pending &&
			((torrentFilesData.files?.length ?? 0) > 0 ||
				requestedTorrentFileIndex !== undefined),
	);

	useEffect(() => {
		if (!torrentOperationId) return;
		reportPlayerMilestone(torrentOperationId, "media_resolve_started");
	}, [torrentOperationId]);

	useEffect(() => {
		if (!torrentOperationId || !torrentMediaResolved) return;
		reportPlayerMilestone(torrentOperationId, "media_resolved");
		reportPlayerMilestone(torrentOperationId, "stream_ready");
	}, [torrentMediaResolved, torrentOperationId]);

	const [selectedQuality, setSelectedQuality] = useState("auto");
	const [selectedSourceAudio, setSelectedSourceAudio] = useState<string>("");
	const [qualityResumeTime, setQualityResumeTime] = useState<number | null>(
		null,
	);

	const sourceAudioEntries = useMemo(() => {
		const byLabel = new Map<
			string,
			{ id: string; label: string; url: string; streamType?: string }
		>();
		for (const stream of streamData?.streams ?? []) {
			if (!stream?.url) continue;
			const rawHint = String(
				(stream.raw as { audio?: string } | undefined)?.audio ||
					stream.title ||
					stream.quality ||
					"",
			);
			const isDub = /\bdub(?:lado)?\b/i.test(rawHint);
			const isLeg = /\bleg(?:endado)?\b/i.test(rawHint);
			if (!isDub && !isLeg) continue;
			const label = isDub ? t("watch.audio.dubbed") : t("watch.audio.subbed");
			const id = isDub ? "dublado" : "legendado";
			if (!byLabel.has(id)) {
				byLabel.set(id, {
					id,
					label,
					url: stream.url.trim(),
					streamType: stream.streamType,
				});
			}
		}
		return byLabel.size > 1 ? [...byLabel.values()] : [];
	}, [streamData?.streams, t]);

	const sourceAudioOptions = useMemo(
		() =>
			sourceAudioEntries.map((entry) => ({
				id: entry.id,
				label: entry.label,
				language: "",
			})),
		[sourceAudioEntries],
	);

	const activeSourceAudioId =
		selectedSourceAudio &&
		sourceAudioEntries.some((entry) => entry.id === selectedSourceAudio)
			? selectedSourceAudio
			: (sourceAudioEntries[0]?.id ?? "");

	const animeQualities = useMemo((): QualityLevel[] => {
		const byUrl = new Map<string, QualityLevel>();
		const seenLabels = new Set<string>();
		const pushOption = (
			rawLabel: string,
			rawUrl: string,
			streamType?: string,
			titleHint?: string,
		) => {
			const cleanUrl = rawUrl.trim();
			if (!cleanUrl || byUrl.has(cleanUrl)) return;
			const height =
				parseQualityHeight(rawLabel) || parseQualityHeight(titleHint || "");
			if (
				height === 0 &&
				/\b(dublado|legendado|dub|leg)\b/i.test(rawLabel)
			) {
				// Audio variants (e.g. "Dublado (Alt)") belong to audio selection, not video quality.
				return;
			}
			if (height === 0 && isContainerOnlyQuality(rawLabel)) {
				// Avoid labeling a single container file (e.g. "MKV" / "MP4") as a video quality.
				byUrl.set(cleanUrl, {
					id: cleanUrl,
					label: t("watch.quality.original"),
					height: 0,
					url: cleanUrl,
					streamType,
				});
				return;
			}
			const baseLabel =
				height > 0
					? formatQualityLabel(height, rawLabel)
					: rawLabel.trim() || t("player.settings.auto");
			let label = baseLabel;
			let suffix = 2;
			while (seenLabels.has(label)) {
				label = `${baseLabel} (${suffix})`;
				suffix += 1;
			}
			seenLabels.add(label);
			byUrl.set(cleanUrl, {
				id: label,
				label,
				height,
				url: cleanUrl,
				streamType,
			});
		};

		for (const stream of streamData?.streams ?? []) {
			if (!stream?.url) continue;
			const label =
				stream.quality?.trim() ||
				stream.resolution?.trim() ||
				stream.title?.trim() ||
				"Auto";
			pushOption(label, stream.url, stream.streamType, stream.title);
		}
		for (const [label, url] of Object.entries(streamData?.qualities ?? {})) {
			pushOption(label, url);
		}

		const list = [...byUrl.values()];
		// A single URL cannot switch qualities on the server (and if it's an HLS
		// master playlist, letting the player inspect its embedded video tracks
		// exposes all real 240p..4K variants).
		if (list.length <= 1) return EMPTY_QUALITIES;
		return list.sort((a, b) => b.height - a.height);
	}, [streamData?.qualities, streamData?.streams, t]);

	useEffect(() => {
		setSelectedQuality("auto");
		setSelectedSourceAudio("");
		setQualityResumeTime(null);
	}, [routeId, source, targetEpisodeNumber, streamData?.url]);

	const playerEpisodes = useMemo(() => {
		const apiByNumber = new Map(episodes.map((ep) => [ep.number, ep]));

		const sourceEps = sourceEpisodesQuery?.data?.episodes;
		if (!isTorrent && sourceEps && sourceEps.length > 0) {
			const playableSourceEps = sourceEps.filter(
				(ep) => !isDirectorySourceEpisode(ep) && ep.number > 0,
			);
			const compatibleEpisodeCount =
				episodes.length > 0 &&
				(playableSourceEps.length === 0 ||
					Math.abs(episodes.length - playableSourceEps.length) <= 2);
			if (compatibleEpisodeCount) {
				return episodes.map((episode, index) => {
					const srcEp = selectSourceEpisodeForApiEpisode(
						playableSourceEps,
						episode.number,
						index,
						source,
					);
					return {
						id: String(episode.id),
						number: episode.number,
						title: resolveEpisodeTitle(
							srcEp?.title,
							episode.title,
							episode.number,
							episode.numberDisplay,
						),
						image: episode.image || "",
						description: episode.description || episode.summary || "",
						duration: episode.duration,
						airDate: episode.airDate,
						numberDisplay: episode.numberDisplay,
						sourceEpisode: srcEp,
					};
				});
			}
			if (playableSourceEps.length > 0) {
				return playableSourceEps.map((srcEp) => {
					const apiEp = apiByNumber.get(srcEp.number);
					return {
						id: String(srcEp.id || apiEp?.id || `ep-${srcEp.number}`),
						number: srcEp.number,
						title: resolveEpisodeTitle(
							srcEp.title,
							apiEp?.title,
							srcEp.number,
							apiEp?.numberDisplay,
						),
						image: apiEp?.image || sourceEpisodeImage(srcEp),
						description:
							apiEp?.description ||
							apiEp?.summary ||
							sourceEpisodeText(srcEp, "description"),
						duration: apiEp?.duration || sourceEpisodeText(srcEp, "duration"),
						airDate: apiEp?.airDate || srcEp.airDate || "",
						numberDisplay: apiEp?.numberDisplay || `${srcEp.number}`,
						sourceEpisode: srcEp,
					};
				});
			}
		}

		return episodes.map((episode) => ({
			id: String(episode.id),
			number: episode.number,
			title: resolveEpisodeTitle(
				episode.title,
				episode.title,
				episode.number,
				episode.numberDisplay,
			),
			image: episode.image || "",
			description: episode.description || episode.summary || "",
			duration: episode.duration,
			airDate: episode.airDate,
			numberDisplay: episode.numberDisplay,
			sourceEpisode: isSourceEpisodeForNumber(
				resolvedSourceEpisode,
				episode.number,
			)
				? resolvedSourceEpisode || undefined
				: undefined,
		}));
	}, [
		episodes,
		isTorrent,
		resolvedSourceEpisode,
		source,
		sourceEpisodesQuery?.data?.episodes,
		t,
	]);

	const playerSubtitles = useMemo((): SubtitleTrack[] => {
		if (isTorrent || !streamData?.subtitles?.length) return [];
		return streamData.subtitles
			.map((sub, index) => {
				const rawSrc = String(sub.url || sub.src || "").trim();
				if (!rawSrc) return null;
				const language = String(sub.language || sub.lang || "").trim();
				const label =
					String(sub.label || sub.title || language || "").trim() ||
					t("player.tracks.subtitleNumber", { id: index + 1 });
				return {
					id: String(sub.id || `sub-${index}`),
					label,
					language,
					src: desktopMpv ? rawSrc : resolveClientApiUrl(rawSrc),
				};
			})
			.filter((track): track is SubtitleTrack => track !== null);
	}, [desktopMpv, isTorrent, streamData?.subtitles, t]);

	const playerEpisodeIndex = useMemo(() => {
		if (playerEpisodes.length === 0) return 0;
		const index = playerEpisodes.findIndex(
			(episode) => episode.number === currentEpisodeNumber,
		);
		return index >= 0 ? index : 0;
	}, [playerEpisodes, currentEpisodeNumber]);

	const activeStreamChoice = useMemo(() => {
		if (activeSourceAudioId) {
			const audioMatch = sourceAudioEntries.find(
				(entry) => entry.id === activeSourceAudioId,
			);
			if (audioMatch?.url && selectedQuality === "auto") {
				return {
					url: audioMatch.url,
					streamType: audioMatch.streamType || streamData?.streamType,
				};
			}
		}
		if (selectedQuality !== "auto") {
			const matched = animeQualities.find(
				(item) => item.id === selectedQuality && item.url,
			);
			if (matched?.url) {
				return {
					url: matched.url,
					streamType: matched.streamType || streamData?.streamType,
				};
			}
		}
		return {
			url: streamData?.url || "",
			streamType: streamData?.streamType,
		};
	}, [
		activeSourceAudioId,
		animeQualities,
		selectedQuality,
		sourceAudioEntries,
		streamData?.streamType,
		streamData?.url,
	]);

	const selectSourceAudio = useCallback(
		(audioId: string, currentTimeSeconds: number) => {
			const nextEntry = sourceAudioEntries.find((entry) => entry.id === audioId);
			setSelectedSourceAudio(audioId);
			setSelectedQuality("auto");
			if (
				nextEntry?.url &&
				nextEntry.url !== activeStreamChoice.url &&
				Number.isFinite(currentTimeSeconds) &&
				currentTimeSeconds > 0
			) {
				setQualityResumeTime(currentTimeSeconds);
			}
		},
		[activeStreamChoice.url, sourceAudioEntries],
	);

	const selectQuality = useCallback(
		(qualityId: string, currentTimeSeconds: number) => {
			const nextUrl =
				qualityId === "auto"
					? streamData?.url || ""
					: animeQualities.find((item) => item.id === qualityId)?.url ||
						streamData?.url ||
						"";
			setSelectedQuality(qualityId);
			if (
				nextUrl &&
				nextUrl !== activeStreamChoice.url &&
				Number.isFinite(currentTimeSeconds) &&
				currentTimeSeconds > 0
			) {
				setQualityResumeTime(currentTimeSeconds);
			}
		},
		[activeStreamChoice.url, animeQualities, streamData?.url],
	);

	const isHlsStreamType = activeStreamChoice.streamType?.toLowerCase() === "hls";
	const resolvedSrc = useMemo((): PlayerSrc => {
		if (isTorrent) {
			const selectedIndex =
				torrentPlaybackSelection?.index ?? requestedTorrentFileIndex ?? 0;
			const src = getTorrentStreamUrl(
				torrentId,
				selectedIndex,
				desktopMpv
					? (window.__WALUNA_DESKTOP_API_URL__ ?? undefined)
					: undefined,
			);
			return { src, type: "video/mp4" as const };
		}

		const raw = activeStreamChoice.url;
		const url = desktopMpv ? raw : resolveClientApiUrl(raw);
		if (!url) return { src: "", type: "video/mp4" as const };
		if (isHlsStreamType || url.includes(".m3u8")) {
			return { src: url, type: "application/x-mpegurl" as const };
		}
		return { src: url, type: "video/mp4" as const };
	}, [
		activeStreamChoice.url,
		desktopMpv,
		isHlsStreamType,
		isTorrent,
		requestedTorrentFileIndex,
		torrentId,
		torrentPlaybackSelection?.index,
	]);

	const currentEpisodeImage = useMemo(() => {
		const activePlayerEp = playerEpisodes[playerEpisodeIndex];
		return (
			currentEpData?.image ||
			activePlayerEp?.image ||
			(matchingSourceEpisode
				? sourceEpisodeImage(matchingSourceEpisode)
				: "") ||
			(resolvedSourceEpisode
				? sourceEpisodeImage(resolvedSourceEpisode)
				: "") ||
			""
		);
	}, [
		currentEpData?.image,
		matchingSourceEpisode,
		playerEpisodeIndex,
		playerEpisodes,
		resolvedSourceEpisode,
	]);

	const sourceSkipIntro = useMemo(
		() => (isTorrent ? null : sourceStreamSkipInterval(streamData?.streams)),
		[isTorrent, streamData?.streams],
	);

	return {
		streamOperationId: isTorrent
			? torrentOperationId
			: streamQuery?.correlationId,
		torrentId,
		isTorrent,
		autoPlayEnabled,
		resolvingStream:
			animeContextPending ||
			waitingForCanonicalTitles ||
			resolvingStream ||
			sourceEpisodesLoading ||
			(isTorrent &&
				requestedTorrentFileIndex === undefined &&
				Boolean(torrentFilesLoading || torrentFilesData?.pending)),
		externalStreamFailed,
		externalStreamError: resolvedExternalStreamError,
		externalStreamAuthRequired,
		retryExternalStream,
		externalEmbedUrl,
		anime,
		episodes,
		streamData,
		currentEpisodeNumber,
		currentEpData,
		currentEpisodeImage,
		currentEpTitle,
		resolvedSourceEpisodeId: (() => {
			const candidate =
				matchingSourceEpisode?.path ||
				matchingSourceEpisode?.id ||
				resolvedSourceEpisode?.path ||
				resolvedSourceEpisode?.id;
			return candidate != null && String(candidate).trim()
				? String(candidate)
				: undefined;
		})(),
		sourceSkipIntro,
		torrentTitle,
		torrentSeason,
		torrentEpisodeTitle,
		playerEpisodes,
		playerEpisodeIndex,
		playerSubtitles,
		playerAudioTracks: EMPTY_AUDIO_TRACKS,
		sourceAudioOptions,
		selectedSourceAudio: activeSourceAudioId,
		selectSourceAudio,
		playerQualities: isTorrent ? EMPTY_QUALITIES : animeQualities,
		selectedQuality,
		selectQuality,
		qualityResumeTime,
		durationOverride: null,
		resolvedSrc,
	};
}

function resolveEpisodeTitle(
	sourceTitle: string | undefined,
	apiTitle: string | undefined,
	episodeNumber: number,
	numberDisplay?: string,
) {
	const displayNumber =
		String(numberDisplay ?? episodeNumber).trim() || String(episodeNumber);
	const fallback = translateI18n("player.episodes.episodeNumber", {
		number: displayNumber,
	});
	for (const candidate of [apiTitle, sourceTitle]) {
		const cleanTitle = cleanEpisodeTitle(candidate);
		if (cleanTitle && !isGeneratedEpisodeTitle(cleanTitle, episodeNumber)) {
			return cleanTitle;
		}
	}

	return fallback;
}

function sourceEpisodeImage(episode: SourceEpisodeItem) {
	return (
		episode.poster ||
		sourceEpisodeText(episode, "poster") ||
		sourceEpisodeText(episode, "thumbnail")
	);
}

function sourceEpisodeText(episode: SourceEpisodeItem, key: string) {
	const direct = (episode as unknown as Record<string, unknown>)[key];
	if (typeof direct === "string" && direct.trim()) return direct.trim();

	const raw = episode.raw || {};
	const rawValue = raw[key];
	if (typeof rawValue === "string" && rawValue.trim()) return rawValue.trim();

	const nested = raw.raw;
	if (nested && typeof nested === "object" && !Array.isArray(nested)) {
		const nestedValue = nested[key];
		if (typeof nestedValue === "string" && nestedValue.trim())
			return nestedValue.trim();
	}

	return "";
}

function parseWatchAliases(value?: string): string[] {
	if (!value) return [];
	try {
		const parsed = JSON.parse(value);
		return Array.isArray(parsed)
			? parsed.filter(
					(item): item is string =>
						typeof item === "string" && Boolean(item.trim()),
				)
			: [];
	} catch {
		return [];
	}
}

function selectSourceEpisodeForApiEpisode(
	sourceEpisodes: SourceEpisodeItem[],
	episodeNumber: number,
	index: number,
	source?: string,
) {
	if (sourceEpisodes.length === 0) return undefined;

	const normalizedSource = String(source || "").toLowerCase();
	if (normalizedSource === "animefire") {
		return (
			sourceEpisodes[index] ||
			sourceEpisodes.find((episode) =>
				isSourceEpisodeForNumber(episode, episodeNumber),
			)
		);
	}

	return (
		sourceEpisodes.find((episode) =>
			isSourceEpisodeForNumber(episode, episodeNumber),
		) ||
		sourceEpisodes[index] ||
		undefined
	);
}

function isDirectorySourceEpisode(episode?: SourceEpisodeItem | null) {
	if (!episode) return false;
	if (episode.isDirectory === true) return true;

	const raw = episode.raw;
	if (!raw || typeof raw !== "object") return false;

	return (
		(raw as { isDirectory?: unknown }).isDirectory === true ||
		(raw as { is_directory?: unknown }).is_directory === true ||
		(raw as { type?: unknown }).type === "directory"
	);
}

function cleanEpisodeTitle(title?: string) {
	return String(title || "")
		.replace(/<[^>]*>/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

function normalizeEpisodeTitleText(title: string) {
	return title
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/\s+/g, " ")
		.trim();
}

function isGeneratedEpisodeTitle(title: string, episodeNumber: number) {
	const rawTitle = title.trim();
	if (!rawTitle) return true;
	if (/^\d+(?:\.\d+)?$/.test(rawTitle)) return true;

	const normalizedTitle = normalizeEpisodeTitleText(rawTitle);
	if (!normalizedTitle) return true;

	const normalizedNumber = normalizeEpisodeTitleText(String(episodeNumber));
	if (normalizedTitle === normalizedNumber) return true;

	const escapedNumber = String(episodeNumber).replace(
		/[.*+?^${}()|[\]\\]/g,
		"\\$&",
	);
	return new RegExp(
		`^(ep\\.?|episode|episodio)[\\W_]*0*${escapedNumber}$`,
		"i",
	).test(normalizedTitle);
}

function isExternalEmbedStream(url?: string, streamType?: string) {
	const lower = String(url || "").toLowerCase();
	return (
		streamType === "embed" ||
		lower.includes("blogger.com/video.g") ||
		lower.includes("blogspot.com")
	);
}

function parseSourceEpisode(value?: string): SourceEpisodeItem | null {
	if (!value) return null;
	const trimmed = value.trim();
	if (!trimmed) return null;
	if (trimmed.startsWith("{")) {
		try {
			const parsed = JSON.parse(trimmed) as SourceEpisodeItem;
			return parsed && typeof parsed === "object" ? parsed : null;
		} catch {
			return null;
		}
	}

	// Continue Watching / SQLite watch_progress persists plain source paths
	// (e.g. "Animes/Letra S/Sousou no Frieren/Season 1/[Anitsu] ... S01E01.mkv").
	// Reconstruct a structured SourceEpisodeItem so both exact-episode reuse
	// and parent-directory resolution work seamlessly.
	if (
		trimmed.includes("/") ||
		trimmed.includes("\\") ||
		/^https?:\/\//i.test(trimmed)
	) {
		const cleanPath = trimmed.split(/[?#]/)[0] || trimmed;
		const fileName =
			cleanPath.split(/[\\/]/).filter(Boolean).pop() || cleanPath;
		const isMediaFile = /\.(mkv|mp4|webm|avi|mov|m4v|ts|m3u8)$/i.test(fileName);
		const isDir = !isMediaFile && !/^https?:\/\//i.test(trimmed);
		const inferredNumber = isDir
			? 0
			: inferEpisodeNumberFromFilename(fileName) ?? 0;

		return {
			id: trimmed,
			number: inferredNumber,
			title: fileName,
			url: trimmed,
			path: trimmed,
			isDirectory: isDir,
		};
	}

	return null;
}

function inferEpisodeNumberFromFilename(fileName: string): number | null {
	const cleaned = fileName
		.replace(/\.[a-z0-9]{2,5}$/i, "")
		.replace(/\[[^\]]*\]/g, " ")
		.replace(/\([^)]*\)/g, " ");
	const seasonEp = cleaned.match(/\bS\d{1,2}\s*E(\d{1,4}(?:\.\d+)?)\b/i);
	if (seasonEp) {
		const num = Number(seasonEp[1]);
		if (Number.isFinite(num) && num > 0) return num;
	}
	const epTagged = cleaned.match(
		/\b(?:ep(?:isode|is[oó]dio)?\.?\s*|e)(\d{1,4}(?:\.\d+)?)\b/i,
	);
	if (epTagged) {
		const num = Number(epTagged[1]);
		if (Number.isFinite(num) && num > 0) return num;
	}
	const dashed = cleaned.match(/(?:^|\s)[-\u2013]\s*0*(\d{1,4}(?:\.\d+)?)(?:\s|$)/);
	if (dashed) {
		const num = Number(dashed[1]);
		if (Number.isFinite(num) && num > 0) return num;
	}
	return null;
}

function sourceEpisodeDirectoryPayload(
	episode: SourceEpisodeItem | null,
): Record<string, unknown> | null {
	if (!episode) return null;

	if (isDirectorySourceEpisode(episode)) {
		const raw = episode.raw || {};
		const path = sourcePathFromEpisode(episode);
		return {
			...raw,
			id: episode.id,
			title: episode.title,
			path,
			url: path,
			type: "directory",
			isDirectory: true,
			is_directory: true,
		};
	}

	const filePath = sourcePathFromEpisode(episode);
	const parentPath = parentSourcePath(filePath);
	if (!parentPath) return null;

	const raw = episode.raw || {};
	const title =
		parentPath.split(/[\\/]/).filter(Boolean).pop() || episode.title;
	return {
		...raw,
		id: `dir:${parentPath}`,
		title,
		path: parentPath,
		url: parentPath,
		type: "directory",
		isDirectory: true,
		is_directory: true,
	};
}

function sourcePathFromEpisode(episode: SourceEpisodeItem) {
	const raw = episode.raw || {};
	const rawPath = stringValue(raw.path);
	const rawUrl = stringValue(raw.url);
	const candidate = episode.path || episode.url || rawPath || rawUrl || "";

	if (/^https?:\/\//i.test(candidate)) {
		try {
			const url = new URL(candidate);
			const path = url.searchParams.get("path");
			if (path) return path;
			return "";
		} catch {
			return "";
		}
	}

	return candidate;
}

function parentSourcePath(path: string) {
	const clean = path.split(/[?#]/)[0]?.replace(/[\\/]+$/, "") || "";
	const index = Math.max(clean.lastIndexOf("/"), clean.lastIndexOf("\\"));
	if (index <= 0) return null;
	return clean.slice(0, index);
}

function stringValue(value: unknown) {
	return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function isSourceEpisodeForNumber(
	episode: SourceEpisodeItem | null,
	targetEpisodeNumber: number,
) {
	if (!episode) return false;
	const episodeNumber = Number(episode.number);
	if (!Number.isFinite(episodeNumber) || episodeNumber <= 0) return false;
	return Math.floor(episodeNumber) === Math.floor(targetEpisodeNumber);
}
