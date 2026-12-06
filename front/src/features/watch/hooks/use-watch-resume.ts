import { useCallback, useEffect, useRef, useState } from "react";
import type { PlaybackProgressSnapshot } from "@/components/player/player-contract";
import { useLibraryAnime, useSaveLibraryProgress } from "@/hooks/useLibrary";
import {
	formatResumeTime,
	getLibraryEpisodeTitle,
} from "../utils/watch-progress-utils";

interface WatchResumeAnime {
	artwork?: {
		banner?: string | null;
		poster?: string | null;
	};
	bannerImage?: string | null;
	coverImage?: string | null;
	episodes?: number | null;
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

	useEffect(() => {
		void episodeKey;
		lastProgressSaveRef.current = 0;
	}, [episodeKey]);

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

			const now = Date.now();
			const force = snapshot.event !== "timeupdate";
			if (!force && now - lastProgressSaveRef.current < 9000) return;
			lastProgressSaveRef.current = now;
			const duration = Math.max(
				0,
				Number(snapshot.duration || durationOverride || 0),
			);
			if (!force && currentTime <= 0 && duration <= 0) return;
			saveLibraryProgress.mutate({
				anilistId: numericSourceAnimeId,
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
				completed:
					snapshot.event === "ended" ||
					(duration > 0 && currentTime / duration >= 0.92),
			});
		},
		[
			anime?.artwork?.banner,
			anime?.artwork?.poster,
			anime?.bannerImage,
			anime?.coverImage,
			anime?.episodes,
			currentEpData?.image,
			currentEpData?.title,
			currentEpTitle,
			currentEpisodeNumber,
			decideResume,
			durationOverride,
			numericSourceAnimeId,
			playerEpisodesCount,
			resumeDecision,
			resumeSeconds,
			saveLibraryProgress,
			sourceAnimeTitle,
			sourceId,
			sourceEpisode,
		],
	);

	return {
		handlePlaybackProgress,
		initialTimeSeconds: resumeDecision === "resume" ? resumeSeconds : null,
		playbackBlockedByResume: resumeCheckPending || showResumePrompt,
		resumeCheckPending,
		resumePrompt: showResumePrompt
			? {
					timeLabel: formatResumeTime(resumeSeconds),
					onResume: () => decideResume("resume"),
					onStartOver: () => decideResume("start"),
				}
			: null,
	};
}
