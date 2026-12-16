import { useCallback, useEffect, useRef, useState } from "react";
import type { PlaybackProgressSnapshot } from "@/components/player/player-contract";
import { useLibraryAnime, useSaveLibraryProgress } from "@/hooks/useLibrary";
import type { SaveLibraryProgressInput } from "@/server/library";
import {
	formatResumeTime,
	getLibraryEpisodeTitle,
} from "../utils/watch-progress-utils";

const SAVE_INTERVAL_MS = 12_000;
const SCROBBLE_PERCENT = 0.85;
const SCROBBLE_REMAINING_SECONDS = 120;
const SCROBBLE_MIN_DURATION_FOR_REMAINING = 180;
const SCROBBLE_TOAST_DURATION_MS = 3200;

interface WatchResumeAnime {
	artwork?: {
		banner?: string | null;
		poster?: string | null;
	};
	bannerImage?: string | null;
	coverImage?: string | null;
	episodes?: number | null;
	ids?: {
		mal?: number | null;
	};
}

interface WatchResumeEpisode {
	image?: string | null;
	title?: string | null;
}

interface UseWatchResumeArgs {
	anime?: WatchResumeAnime | null;
	canUseResumeLibrary: boolean;
	currentEpisodeNumber: number;
	currentEpData?: WatchResumeEpisode | null;
	currentEpTitle?: string;
	durationOverride: number | null;
	playerEpisodesCount: number;
	sourceAnimeId: string;
	sourceAnimeTitle?: string;
	sourceId?: string;
	sourceEpisode?: string;
}

function meetsScrobbleThreshold(
	currentTime: number,
	duration: number,
	isEnded: boolean,
): boolean {
	if (isEnded) return true;
	if (!Number.isFinite(duration) || duration <= 0) return false;
	if (currentTime / duration >= SCROBBLE_PERCENT) return true;
	return (
		duration > SCROBBLE_MIN_DURATION_FOR_REMAINING &&
		duration - currentTime <= SCROBBLE_REMAINING_SECONDS
	);
}

export function useWatchResume({
	anime,
	canUseResumeLibrary,
	currentEpisodeNumber,
	currentEpData,
	currentEpTitle,
	durationOverride,
	playerEpisodesCount,
	sourceAnimeId,
	sourceAnimeTitle,
	sourceId,
	sourceEpisode,
}: UseWatchResumeArgs) {
	const numericSourceAnimeId = Number(sourceAnimeId);
	const libraryAnime = useLibraryAnime(
		numericSourceAnimeId,
		canUseResumeLibrary,
	);
	const saveLibraryProgress = useSaveLibraryProgress();
	const lastProgressSaveRef = useRef(0);
	// Per-session in-memory lock so each (anime, episode) scrobbles at most once
	const scrobbledEpisodesRef = useRef<Set<string>>(new Set());
	const latestSnapshotRef = useRef<{
		episodeKey: string;
		payload: SaveLibraryProgressInput;
	} | null>(null);
	const toastTimerRef = useRef<number | null>(null);
	const [scrobbleNotice, setScrobbleNotice] = useState<string | null>(null);

	const episodeKey = `${sourceAnimeId}:${currentEpisodeNumber}`;
	const [resume, setResume] = useState<{
		episodeKey: string;
		seconds: number;
		decision: "pending" | "resume" | "start" | "done";
	} | null>(null);
	const episodeResume = resume?.episodeKey === episodeKey ? resume : null;
	const saved = libraryAnime.data?.progress;
	const savedTime = Number(saved?.currentTime || 0);
	const savedDuration = Number(saved?.duration || 0);
	const candidate =
		canUseResumeLibrary &&
		Number(saved?.currentEpisode) === Number(currentEpisodeNumber) &&
		!saved?.completed &&
		Number.isFinite(savedTime) &&
		savedTime >= 30 &&
		(savedDuration <= 0 || savedTime / savedDuration <= 0.9)
			? savedTime
			: 0;

	const showScrobbleToast = useCallback((episode: number) => {
		const epLabel = Number.isInteger(episode)
			? String(episode)
			: episode.toFixed(1);
		setScrobbleNotice(`Ep. ${epLabel} salvo na biblioteca`);
		if (toastTimerRef.current !== null && typeof window !== "undefined") {
			window.clearTimeout(toastTimerRef.current);
		}
		if (typeof window !== "undefined") {
			toastTimerRef.current = window.setTimeout(() => {
				setScrobbleNotice(null);
				toastTimerRef.current = null;
			}, SCROBBLE_TOAST_DURATION_MS);
		}
	}, []);

	const saveMutateRef = useRef(saveLibraryProgress.mutate);
	saveMutateRef.current = saveLibraryProgress.mutate;

	const flushPendingPosition = useCallback(() => {
		const pending = latestSnapshotRef.current;
		if (!pending) return;
		if (scrobbledEpisodesRef.current.has(pending.episodeKey)) {
			latestSnapshotRef.current = null;
			return;
		}
		if (
			(pending.payload.currentTime ?? 0) <= 0 &&
			(pending.payload.duration ?? 0) <= 0
		) {
			return;
		}
		latestSnapshotRef.current = null;
		saveMutateRef.current(pending.payload);
	}, []);

	// Flush on episode change and unmount
	useEffect(() => {
		void episodeKey;
		lastProgressSaveRef.current = 0;
		return () => {
			flushPendingPosition();
		};
	}, [episodeKey, flushPendingPosition]);

	useEffect(() => {
		return () => {
			if (toastTimerRef.current !== null && typeof window !== "undefined") {
				window.clearTimeout(toastTimerRef.current);
			}
		};
	}, []);

	useEffect(() => {
		if (!canUseResumeLibrary || !libraryAnime.isFetched || episodeResume)
			return;
		setResume({ episodeKey, seconds: candidate, decision: "pending" });
	}, [
		candidate,
		canUseResumeLibrary,
		episodeKey,
		episodeResume,
		libraryAnime.isFetched,
	]);

	const resumeSeconds = episodeResume?.seconds ?? 0;
	const resumeDecision = episodeResume?.decision;
	const resumeCheckPending = canUseResumeLibrary && !episodeResume;
	const showResumePrompt =
		canUseResumeLibrary && resumeDecision === "pending" && resumeSeconds > 0;

	const decideResume = useCallback(
		(decision: "resume" | "start" | "done") => {
			setResume((current) =>
				current?.episodeKey === episodeKey ? { ...current, decision } : current,
			);
		},
		[episodeKey],
	);

	const handlePlaybackProgress = useCallback(
		(snapshot: PlaybackProgressSnapshot) => {
			if (!Number.isFinite(numericSourceAnimeId) || numericSourceAnimeId <= 0)
				return;
			const currentTime = Math.max(0, Number(snapshot.currentTime || 0));
			if (
				resumeDecision === "resume" &&
				(snapshot.event === "seek" ||
					snapshot.event === "loadedmetadata" ||
					snapshot.event === "play") &&
				Math.abs(currentTime - resumeSeconds) < 5
			) {
				decideResume("done");
			}
			if (!sourceAnimeTitle) return;

			const shouldSave =
				snapshot.event === "timeupdate" ||
				snapshot.event === "pause" ||
				snapshot.event === "seek" ||
				snapshot.event === "ended";
			if (!shouldSave) return;

			const duration = Math.max(
				0,
				Number(snapshot.duration || durationOverride || 0),
			);
			const positionMs = Math.round(currentTime * 1000);
			const durationMs = Math.round(duration * 1000);
			const isEnded = snapshot.event === "ended";
			const crossedThreshold = meetsScrobbleThreshold(
				currentTime,
				duration,
				isEnded,
			);
			const alreadyScrobbled = scrobbledEpisodesRef.current.has(episodeKey);
			const triggerScrobbleNow = crossedThreshold && !alreadyScrobbled;

			const payload: SaveLibraryProgressInput = {
				anilistId: numericSourceAnimeId,
				malId: anime?.ids?.mal ?? undefined,
				title: sourceAnimeTitle,
				poster:
					anime?.artwork?.poster ||
					anime?.coverImage ||
					currentEpData?.image ||
					"",
				banner:
					anime?.artwork?.banner ||
					anime?.bannerImage ||
					currentEpData?.image ||
					undefined,
				totalEpisodes: playerEpisodesCount || anime?.episodes || undefined,
				sourceId,
				sourceEpisode,
				episodeNumber: currentEpisodeNumber,
				episodeTitle: getLibraryEpisodeTitle(
					currentEpData?.title || currentEpTitle,
					currentEpisodeNumber,
				),
				currentTime,
				duration,
				positionMs,
				durationMs,
				completed: triggerScrobbleNow,
			};

			latestSnapshotRef.current = { episodeKey, payload };

			// Once scrobbled in this session, skip redundant ended/timeupdate scrobbles
			if (alreadyScrobbled && (isEnded || crossedThreshold)) {
				return;
			}

			const now = Date.now();
			const force =
				triggerScrobbleNow ||
				snapshot.event === "pause" ||
				snapshot.event === "seek" ||
				isEnded;
			if (!force && now - lastProgressSaveRef.current < SAVE_INTERVAL_MS) {
				return;
			}
			if (!force && currentTime <= 0 && duration <= 0) return;

			lastProgressSaveRef.current = now;
			if (triggerScrobbleNow) {
				scrobbledEpisodesRef.current.add(episodeKey);
				latestSnapshotRef.current = null;
				saveLibraryProgress.mutate(payload, {
					onSuccess: (res) => {
						if (!res || res.scrobbled !== false) {
							showScrobbleToast(currentEpisodeNumber);
						}
					},
					onError: () => {
						scrobbledEpisodesRef.current.delete(episodeKey);
					},
				});
				return;
			}

			saveLibraryProgress.mutate(payload);
		},
		[
			anime?.artwork?.banner,
			anime?.artwork?.poster,
			anime?.bannerImage,
			anime?.coverImage,
			anime?.episodes,
			anime?.ids?.mal,
			currentEpData?.image,
			currentEpData?.title,
			currentEpTitle,
			currentEpisodeNumber,
			decideResume,
			durationOverride,
			episodeKey,
			numericSourceAnimeId,
			playerEpisodesCount,
			resumeDecision,
			resumeSeconds,
			saveLibraryProgress,
			showScrobbleToast,
			sourceAnimeTitle,
			sourceEpisode,
			sourceId,
		],
	);

	return {
		handlePlaybackProgress,
		initialTimeSeconds: resumeDecision === "resume" ? resumeSeconds : null,
		playbackBlockedByResume: resumeCheckPending || showResumePrompt,
		resumeCheckPending,
		scrobbleNotice,
		resumePrompt: showResumePrompt
			? {
					timeLabel: formatResumeTime(resumeSeconds),
					onResume: () => decideResume("resume"),
					onStartOver: () => decideResume("start"),
				}
			: null,
	};
}
