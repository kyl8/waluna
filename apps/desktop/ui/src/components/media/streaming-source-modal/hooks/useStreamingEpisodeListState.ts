import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
	useCaptureSourceBrowserAuth,
	useRemoveSourceMatch,
	useSaveSourceMatch,
	useSourceAuthStatuses,
	useSourceCandidates,
	useSourceMatch,
} from "@/hooks/useSources";
import { useSourceEpisodes } from "@/hooks/useStreams";
import { useI18n } from "@/lib/i18n";
import {
	closeDesktopSourceAuthWindow,
	focusDesktopSourceAuthWindow,
	isSourceAuthRequiredError,
	sourceAuthErrorMessage,
	startSourceConnect,
	subscribeSourceAuthEvents,
} from "@/lib/source-auth-client";
import type {
	SourceAuthStatus,
	SourceCandidate,
	SourceInfo,
} from "@/server/sources";
import type {
	SourceEpisodeItem,
	SourceEpisodesResponse,
} from "@/server/streams";
import { isDesktopRuntime } from "@/server/utils";
import {
	isPlayableSourceCandidate,
	requiresManualSourceMatch,
	sourceAnimeIdFromCandidate,
	sourceCandidateTitle,
	sourcePayloadFromCandidate,
} from "../utils/source-candidate-utils";
import {
	detectPreferredSeason,
	directoryAnimePayload,
	episodeKey,
	episodeSeasonNumber,
	extractEpisodeSeasons,
	isDirectoryEpisode,
	selectStreamingEpisode,
} from "../utils/streaming-episode-utils";
import { useSourceAliases } from "./useSourceAliases";

export function useStreamingEpisodeListState({
	source,
	animeTitle,
	animeRomajiTitle,
	aliases: providedAliases,
	sourceAnime,
	infoSource,
	animeId,
	selectedEpisodeNumber,
}: {
	source: SourceInfo;
	animeTitle: string;
	animeRomajiTitle?: string;
	aliases?: string[];
	sourceAnime?: Record<string, unknown>;
	infoSource?: string;
	animeId?: string;
	selectedEpisodeNumber: number;
}) {
	const { t, locale } = useI18n();
	const sourceTitle = animeRomajiTitle || animeTitle;
	const aliases = useSourceAliases(
		animeTitle,
		animeRomajiTitle,
		providedAliases,
	);
	const queryClient = useQueryClient();
	const [directoryStack, setDirectoryStack] = useState<
		Record<string, unknown>[]
	>([]);
	const selectedDirectory = directoryStack.at(-1) || null;
	const [selectedFileKey, setSelectedFileKey] = useState<string | null>(null);
	const [forceMatchPicker, setForceMatchPicker] = useState(false);
	const [matchPickerDismissed, setMatchPickerDismissed] = useState(false);
	const [manualMatchFromError, setManualMatchFromError] = useState(false);
	const [authLoginStarted, setAuthLoginStarted] = useState(false);
	const [authLoginDismissed, setAuthLoginDismissed] = useState(false);
	const [authLoginMessage, setAuthLoginMessage] = useState<string | null>(null);
	const [authLoginError, setAuthLoginError] = useState<string | null>(null);
	const authAutoStartRef = useRef<string | null>(null);
	const authStatusesQuery = useSourceAuthStatuses();
	const authStatusesData = authStatusesQuery.data as
		| { ok: boolean; data: SourceAuthStatus[]; error?: string }
		| undefined;
	const [startingAuth, setStartingAuth] = useState(false);
	const { mutate: captureBrowserAuth, isPending: capturingAuth } =
		useCaptureSourceBrowserAuth();
	const anilistId = animeId ? Number(animeId) : undefined;
	const canPersistSourceMatch =
		typeof anilistId === "number" && Number.isFinite(anilistId);
	const sourceAuthStatus = authStatusesData?.data.find(
		(status) => status.sourceId === source.id,
	);
	const sourceHasAuth = Boolean(
		source.has_auth || (source.auth && source.auth.type !== "none"),
	);
	const sourceLoginUrl = normalizeSourceLoginUrl(
		source.id,
		sourceAuthStatus?.loginUrl || source.auth?.loginUrl,
	);
	const authDisconnected =
		sourceHasAuth && sourceAuthStatus?.connected === false;
	const authBlocksSource = authDisconnected && !authLoginDismissed;
	const canUseSourceMatch =
		(requiresManualSourceMatch(source) || manualMatchFromError) &&
		canPersistSourceMatch;

	const matchQuery = useSourceMatch(source.id, anilistId, canUseSourceMatch);
	const savedMatch = matchQuery.data?.data || null;
	const shouldPickMatch =
		canUseSourceMatch &&
		!matchPickerDismissed &&
		(!savedMatch || forceMatchPicker) &&
		!selectedDirectory &&
		!authBlocksSource;

	const candidatesQuery = useSourceCandidates(
		source.id,
		sourceTitle,
		{
			anilistId: anilistId ?? 0,
			titles: [sourceTitle, ...aliases].filter(Boolean),
			aliases,
			audioPreference: "auto",
		},
		shouldPickMatch,
	);
	const candidatesData = candidatesQuery.data as
		| { ok: boolean; data: SourceCandidate[]; error?: string }
		| undefined;

	const saveMatch = useSaveSourceMatch();
	const removeMatch = useRemoveSourceMatch();
	const canLoadEpisodes =
		!shouldPickMatch &&
		(!canUseSourceMatch || Boolean(savedMatch) || Boolean(selectedDirectory)) &&
		!authBlocksSource;

	const sourceEpisodesQuery = useSourceEpisodes(
		source.id,
		sourceTitle,
		aliases,
		canLoadEpisodes,
		"auto",
		selectedDirectory || (source.id === infoSource ? sourceAnime : undefined),
		anilistId,
	);
	const episodesData = sourceEpisodesQuery.data as
		| SourceEpisodesResponse
		| undefined;
	const { isLoading, refetch: refetchSourceEpisodes } = sourceEpisodesQuery;

	const rawEpisodes: SourceEpisodeItem[] = episodesData?.episodes || [];
	const seasons = useMemo(
		() => extractEpisodeSeasons(rawEpisodes),
		[rawEpisodes],
	);
	const defaultSeason = useMemo(
		() =>
			detectPreferredSeason(seasons, [
				animeTitle,
				animeRomajiTitle || "",
				...aliases,
			]),
		[aliases, animeRomajiTitle, animeTitle, seasons],
	);
	const [selectedSeason, setSelectedSeason] = useState<number>(0);
	const activeSeason =
		seasons.length > 0
			? seasons.includes(selectedSeason)
				? selectedSeason
				: defaultSeason
			: 0;
	const episodes = useMemo(() => {
		if (seasons.length === 0 || activeSeason <= 0) return rawEpisodes;
		return rawEpisodes.filter(
			(episode) =>
				isDirectoryEpisode(episode) ||
				episodeSeasonNumber(episode) === activeSeason,
		);
	}, [activeSeason, rawEpisodes, seasons.length]);
	const selectedEpisode = selectStreamingEpisode(
		episodes,
		selectedEpisodeNumber,
		selectedFileKey,
	);
	const activeEpisodeKey = selectedEpisode ? episodeKey(selectedEpisode) : "";
	const visibleCandidates = (candidatesData?.data || []).filter((candidate) =>
		isPlayableSourceCandidate(candidate, source),
	);
	const authErrorMessage = useMemo(
		() =>
			firstSourceAuthError([
				episodesData?.error,
				candidatesData?.error,
				candidatesQuery.error ? String(candidatesQuery.error) : undefined,
			]),
		[episodesData?.error, candidatesData?.error, candidatesQuery.error],
	);
	const authRequired =
		sourceHasAuth &&
		!authLoginDismissed &&
		(authDisconnected || Boolean(authErrorMessage));

	const startAuthLogin = useCallback(async () => {
		if (startingAuth) return;

		setAuthLoginError(null);

		if (!sourceLoginUrl) {
			setAuthLoginError(
				t("streamingModal.auth.noLoginUrl", { source: source.name }),
			);
			return;
		}

		setStartingAuth(true);
		try {
			const started = await startSourceConnect({
				sourceId: source.id,
				sourceName: source.name,
				loginUrl: sourceLoginUrl,
			});
			setAuthLoginStarted(true);
			setAuthLoginMessage(started.message);
			if (started.mode === "external-browser") {
				toast.message(
					t("streamingModal.auth.openedInBrowser", { source: source.name }),
				);
			}
			queryClient.invalidateQueries({ queryKey: ["sources", "auth"] });
		} catch (error) {
			const message = sourceAuthErrorMessage(error, source.name);
			setAuthLoginStarted(false);
			setAuthLoginError(message);
			toast.error(message);
		} finally {
			setStartingAuth(false);
		}
	}, [queryClient, source.id, source.name, sourceLoginUrl, startingAuth, t]);

	const focusAuthWindow = useCallback(() => {
		void focusDesktopSourceAuthWindow();
	}, []);

	const captureAuthLogin = useCallback(() => {
		if (capturingAuth) return;

		setAuthLoginError(null);
		captureBrowserAuth(source.id, {
			onSuccess: () => {
				setAuthLoginStarted(false);
				setAuthLoginDismissed(true);
				setAuthLoginMessage(null);
				authAutoStartRef.current = `${source.id}:captured`;
				toast.success(
					t("streamingModal.auth.sessionCaptured", { source: source.name }),
				);
				queryClient.invalidateQueries({ queryKey: ["sources", "auth"] });
				queryClient.invalidateQueries({ queryKey: ["source-episodes"] });
				queryClient.invalidateQueries({ queryKey: ["sources", "candidates"] });
				void authStatusesQuery.refetch();
				void refetchSourceEpisodes();
			},
			onError: (error) => {
				const message = sourceAuthErrorMessage(error, source.name);
				setAuthLoginError(message);
				toast.error(message);
			},
		});
	}, [
		captureBrowserAuth,
		capturingAuth,
		authStatusesQuery.refetch,
		queryClient,
		refetchSourceEpisodes,
		source.id,
		source.name,
		t,
	]);

	const cancelAuthLogin = useCallback(() => {
		setAuthLoginDismissed(true);
		setAuthLoginStarted(false);
		setAuthLoginMessage(null);
		setAuthLoginError(null);
		void closeDesktopSourceAuthWindow().catch(() => {});
	}, []);

	useEffect(() => {
		const sessionOwnerId = source.auth_session_source || source.id;
		return subscribeSourceAuthEvents((event) => {
			if (
				event.sourceId !== source.id &&
				event.sourceId !== sessionOwnerId &&
				event.requestedSourceId !== source.id
			) {
				return;
			}
			if (event.ok) {
				setAuthLoginStarted(false);
				setAuthLoginDismissed(true);
				setAuthLoginMessage(null);
				setAuthLoginError(null);
				authAutoStartRef.current = `${source.id}:connected`;
				toast.success(
					t("streamingModal.auth.sessionReady", { source: source.name }),
				);
				queryClient.invalidateQueries({ queryKey: ["sources", "auth"] });
				queryClient.invalidateQueries({ queryKey: ["source-episodes"] });
				queryClient.invalidateQueries({ queryKey: ["sources", "candidates"] });
				void authStatusesQuery.refetch();
				void refetchSourceEpisodes();
				return;
			}
			if (event.cancelled) {
				setAuthLoginStarted(false);
				setAuthLoginMessage(null);
			}
		});
	}, [
		authStatusesQuery.refetch,
		queryClient,
		refetchSourceEpisodes,
		source.auth_session_source,
		source.id,
		source.name,
		t,
	]);

	useEffect(() => {
		if (!authErrorMessage) return;
		queryClient.invalidateQueries({ queryKey: ["sources", "auth"] });
	}, [authErrorMessage, queryClient]);

	useEffect(() => {
		if (!authRequired || !sourceLoginUrl || authLoginStarted || startingAuth)
			return;

		const key = `${sourceAuthStatus?.profileId || "default"}:${source.id}:${authErrorMessage || "missing"}`;
		if (authAutoStartRef.current === key) return;
		authAutoStartRef.current = key;
		startAuthLogin();
	}, [
		authErrorMessage,
		authLoginStarted,
		authRequired,
		source.id,
		sourceAuthStatus?.profileId,
		sourceLoginUrl,
		startAuthLogin,
		startingAuth,
	]);

	useEffect(() => {
		if (!authLoginStarted) return;

		const interval = window.setInterval(() => {
			void authStatusesQuery.refetch();
		}, 2000);
		return () => window.clearInterval(interval);
	}, [authLoginStarted, authStatusesQuery.refetch]);

	useEffect(() => {
		if (!authLoginStarted || !sourceAuthStatus?.connected) return;

		setAuthLoginStarted(false);
		setAuthLoginDismissed(true);
		setAuthLoginMessage(null);
		setAuthLoginError(null);
		authAutoStartRef.current = `${source.id}:connected`;
		toast.success(
			t("streamingModal.auth.sessionReady", { source: source.name }),
		);
		queryClient.invalidateQueries({ queryKey: ["source-episodes"] });
		queryClient.invalidateQueries({ queryKey: ["sources", "candidates"] });
		void refetchSourceEpisodes();
	}, [
		authLoginStarted,
		queryClient,
		refetchSourceEpisodes,
		source.id,
		source.name,
		sourceAuthStatus?.connected,
		t,
	]);

	useEffect(() => {
		if (!canPersistSourceMatch || episodesData?.ok !== false) return;
		const error = String(episodesData.error || "");
		if (!isSourceMatchRequiredError(error)) return;

		setManualMatchFromError(true);
		setForceMatchPicker(true);
		setMatchPickerDismissed(false);
	}, [canPersistSourceMatch, episodesData?.error, episodesData?.ok]);

	function cancelMatchPicker() {
		setForceMatchPicker(false);
		if (!savedMatch) setMatchPickerDismissed(true);
	}

	function chooseCandidate(candidate: SourceCandidate) {
		const sourceAnimeId = sourceAnimeIdFromCandidate(candidate, source);

		if (!sourceAnimeId || !anilistId) {
			toast.error(t("streamingModal.match.unplayableCandidate"));
			return;
		}

		const previous = savedMatch;

		saveMatch.mutate(
			{
				sourceId: source.id,
				anilistId,
				sourceAnimeId,
				sourceTitle: candidate.title || candidate.anime_title,
				matchedTitle: sourceTitle,
				sourcePayload: sourcePayloadFromCandidate(candidate, sourceAnimeId),
			},
			{
				onSuccess: () => {
					setForceMatchPicker(false);
					setMatchPickerDismissed(false);

					toast.success(
						t("streamingModal.match.saved", {
							title: sourceCandidateTitle(candidate, locale) || sourceAnimeId,
						}),
						{
							action: {
								label: t("streamingModal.match.undo"),
								onClick: () => {
									if (previous) {
										saveMatch.mutate({
											sourceId: source.id,
											anilistId,
											sourceAnimeId: previous.sourceAnimeId,
											sourceTitle: previous.sourceTitle,
											matchedTitle: previous.matchedTitle,
											sourcePayload: previous.sourcePayload || undefined,
										});
									} else {
										removeMatch.mutate({ sourceId: source.id, anilistId });
									}
								},
							},
						},
					);
				},
				onError: (error) => toast.error(String(error)),
			},
		);
	}

	function removeSavedMatch() {
		if (!anilistId) return;

		removeMatch.mutate(
			{ sourceId: source.id, anilistId },
			{
				onSuccess: () => toast.success(t("streamingModal.match.removed")),
				onError: (error) => toast.error(String(error)),
			},
		);
	}

	function selectEpisode(episode: (typeof episodes)[number]) {
		if (isDirectoryEpisode(episode)) {
			setDirectoryStack((current) => [
				...current,
				directoryAnimePayload(episode),
			]);
			setSelectedFileKey(null);
			return;
		}

		setSelectedFileKey(episodeKey(episode));
	}

	function resetDirectory() {
		setDirectoryStack((current) => current.slice(0, -1));
		setSelectedFileKey(null);
	}

	return {
		activeEpisodeKey,
		authLogin: {
			canCapture: authLoginStarted && !isDesktopRuntime(),
			capture: captureAuthLogin,
			capturing: capturingAuth,
			cancel: cancelAuthLogin,
			focusWindow: focusAuthWindow,
			isDesktop: isDesktopRuntime(),
			error: authLoginError,
			message:
				authLoginError ||
				authLoginMessage ||
				authErrorMessage ||
				(authDisconnected
					? t("streamingModal.auth.sessionMissing", { source: source.name })
					: t("streamingModal.auth.loginRequired", { source: source.name })),
			shouldShow:
				authRequired ||
				startingAuth ||
				authLoginStarted ||
				Boolean(authLoginError),
			sourceName: source.name,
			start: startAuthLogin,
			started: authLoginStarted,
			starting: startingAuth,
		},
		canUseSourceMatch,
		candidatesError:
			candidatesData?.error ||
			(candidatesQuery.error ? String(candidatesQuery.error) : undefined),
		episodes,
		episodesData,
		isInitialLoading: isLoading || (canUseSourceMatch && matchQuery.isLoading),
		matchPicker: {
			cancel: cancelMatchPicker,
			choose: chooseCandidate,
			loading: candidatesQuery.isLoading || matchQuery.isLoading,
			saving: saveMatch.isPending || removeMatch.isPending,
			shouldShow: shouldPickMatch,
			visibleCandidates,
		},
		removeSavedMatch,
		requestMatchPicker: () => {
			setForceMatchPicker(true);
			setMatchPickerDismissed(false);
		},
		resetDirectory,
		savedMatch,
		seasons,
		selectedSeason: activeSeason,
		setSelectedSeason: (season: number) => {
			setSelectedSeason(season);
			setSelectedFileKey(null);
		},
		selectEpisode,
		selectedDirectory,
		selectedEpisode,
		showDismissedMatchState:
			canUseSourceMatch && !savedMatch && matchPickerDismissed,
	};
}

function normalizeSourceLoginUrl(_sourceId: string, loginUrl?: string | null) {
	return String(loginUrl || "").trim();
}

function isSourceMatchRequiredError(error: string) {
	const normalized = error.toLowerCase();
	return (
		normalized.includes("requires a saved user match") ||
		normalized.includes("saved source match") ||
		normalized.includes("saved match") ||
		normalized.includes("source match") ||
		normalized.includes("source_matches") ||
		normalized.includes("match salvo")
	);
}

function firstSourceAuthError(errors: Array<unknown>) {
	for (const error of errors) {
		const message = error == null ? "" : String(error);
		if (isSourceAuthRequiredError(message)) return message;
	}
	return null;
}
