import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
	PlaybackProgressSnapshot,
	PlayerScrobbleTelemetry,
} from "@/components/player/player-contract";
import { useLibraryAnime, useSaveLibraryProgress } from "@/hooks/useLibrary";
import { useI18n } from "@/lib/i18n";
import type { SaveLibraryProgressInput } from "@/server/library";
import {
	formatResumeTime,
	getLibraryEpisodeTitle,
} from "../utils/watch-progress-utils";

const SAVE_INTERVAL_MS = 12_000;
const SCROBBLE_PERCENT = 0.85;
const SCROBBLE_REMAINING_SECONDS = 120;
const SCROBBLE_MIN_DURATION_FOR_REMAINING = 180;
const SCROBBLE_TOAST_DURATION_MS = 4000;
const MIN_FLUSH_TOAST_SECONDS = 3;

export interface ScrobbleNotice {
	message: string;
	kind: "scrobbled" | "saved";
}

interface ScrobbleRuntimeRecord {
	episodeKey: string;
	saving: boolean;
	lastSavedAt: number | null;
	lastSavedPosition: number | null;
	scrobbledAt: number | null;
	scrobbledPosition: number | null;
	scrobbledPercent: number | null;
	libraryProgress: number | null;
	libraryStatus: string | null;
	lastError: string | null;
}

function formatEpisodeNumber(episode: number): string {
	return Number.isInteger(episode) ? String(episode) : episode.toFixed(1);
}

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
	const { t } = useI18n();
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
	const [scrobbleNotice, setScrobbleNotice] = useState<ScrobbleNotice | null>(
		null,
	);
	const isMountedRef = useRef(true);
	const [scrobbleRecord, setScrobbleRecord] =
		useState<ScrobbleRuntimeRecord | null>(null);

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

	const showNotice = useCallback((notice: ScrobbleNotice) => {
		if (!isMountedRef.current) return;
		setScrobbleNotice(notice);
		if (toastTimerRef.current !== null && typeof window !== "undefined") {
			window.clearTimeout(toastTimerRef.current);
		}
		if (typeof window !== "undefined") {
			toastTimerRef.current = window.setTimeout(() => {
				if (isMountedRef.current) {
					setScrobbleNotice(null);
				}
				toastTimerRef.current = null;
			}, SCROBBLE_TOAST_DURATION_MS);
		}
	}, []);

	const saveMutateRef = useRef(saveLibraryProgress.mutate);
	saveMutateRef.current = saveLibraryProgress.mutate;

	const flushPendingPosition = useCallback(
		(notifyOnFlush: boolean) => {
			const pending = latestSnapshotRef.current;
			if (!pending) return;
			if (scrobbledEpisodesRef.current.has(pending.episodeKey)) {
				latestSnapshotRef.current = null;
				return;
			}
			const pos = pending.payload.currentTime ?? 0;
			const dur = pending.payload.duration ?? 0;
			if (pos <= 0 && dur <= 0) {
				return;
			}
			latestSnapshotRef.current = null;
			const epNum = pending.payload.episodeNumber;
			saveMutateRef.current(pending.payload, {
				onSuccess: (res) => {
					if (!notifyOnFlush || pos < MIN_FLUSH_TOAST_SECONDS) return;
					if (res?.scrobbled) {
						showNotice({
							kind: "scrobbled",
							message: t("watch.scrobble.completedSaved", {
								ep: formatEpisodeNumber(epNum),
							}),
						});
					} else {
						showNotice({
							kind: "saved",
							message: t("watch.scrobble.progressSaved", {
								ep: formatEpisodeNumber(epNum),
								time: formatResumeTime(pos),
							}),
						});
					}
				},
			});
		},
		[showNotice, t],
	);

	useEffect(() => {
		isMountedRef.current = true;
		return () => {
			isMountedRef.current = false;
		};
	}, []);

	// Flush on episode change (with feedback toast) and on unmount (silent)
	useEffect(() => {
		void episodeKey;
		lastProgressSaveRef.current = 0;
		return () => {
			flushPendingPosition(isMountedRef.current);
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
			const capturedPercent =
				duration > 0
					? Math.max(0, Math.min(100, Math.round((currentTime / duration) * 100)))
					: isEnded
						? 100
						: null;

			if (triggerScrobbleNow) {
				scrobbledEpisodesRef.current.add(episodeKey);
				latestSnapshotRef.current = null;
				setScrobbleRecord((prev) => ({
					episodeKey,
					saving: true,
					lastSavedAt: prev?.episodeKey === episodeKey ? prev.lastSavedAt : null,
					lastSavedPosition:
						prev?.episodeKey === episodeKey ? prev.lastSavedPosition : null,
					scrobbledAt: prev?.episodeKey === episodeKey ? prev.scrobbledAt : null,
					scrobbledPosition:
						prev?.episodeKey === episodeKey ? prev.scrobbledPosition : null,
					scrobbledPercent:
						prev?.episodeKey === episodeKey ? prev.scrobbledPercent : null,
					libraryProgress:
						prev?.episodeKey === episodeKey ? prev.libraryProgress : null,
					libraryStatus:
						prev?.episodeKey === episodeKey ? prev.libraryStatus : null,
					lastError: null,
				}));
				saveLibraryProgress.mutate(payload, {
					onSuccess: (res) => {
						const completedAt = Date.now();
						setScrobbleRecord({
							episodeKey,
							saving: false,
							lastSavedAt: completedAt,
							lastSavedPosition: currentTime,
							scrobbledAt: completedAt,
							scrobbledPosition: currentTime,
							scrobbledPercent: capturedPercent,
							libraryProgress: res?.progress ?? null,
							libraryStatus: res?.status ?? null,
							lastError: null,
						});
						const epLabel = formatEpisodeNumber(currentEpisodeNumber);
						const isDone =
							String(res?.status ?? "").toLowerCase() === "completed";
						if (res && res.scrobbled === false) {
							showNotice({
								kind: "scrobbled",
								message: t("watch.scrobble.completedAlreadySaved", {
									ep: epLabel,
								}),
							});
						} else {
							showNotice({
								kind: "scrobbled",
								message: isDone
									? t("watch.scrobble.completedAnimeDone", { ep: epLabel })
									: t("watch.scrobble.completedSaved", { ep: epLabel }),
							});
						}
					},
					onError: (err) => {
						scrobbledEpisodesRef.current.delete(episodeKey);
						setScrobbleRecord((prev) => ({
							episodeKey,
							saving: false,
							lastSavedAt:
								prev?.episodeKey === episodeKey ? prev.lastSavedAt : null,
							lastSavedPosition:
								prev?.episodeKey === episodeKey ? prev.lastSavedPosition : null,
							scrobbledAt: null,
							scrobbledPosition: null,
							scrobbledPercent: null,
							libraryProgress:
								prev?.episodeKey === episodeKey ? prev.libraryProgress : null,
							libraryStatus:
								prev?.episodeKey === episodeKey ? prev.libraryStatus : null,
							lastError:
								err instanceof Error
									? err.message
									: t("watch.scrobble.saveError"),
						}));
					},
				});
				return;
			}

			saveLibraryProgress.mutate(payload, {
				onSuccess: (res) => {
					const savedNow = Date.now();
					setScrobbleRecord((prev) => {
						const same = prev?.episodeKey === episodeKey;
						return {
							episodeKey,
							saving: false,
							lastSavedAt: savedNow,
							lastSavedPosition: currentTime,
							scrobbledAt: same ? prev.scrobbledAt : null,
							scrobbledPosition: same ? prev.scrobbledPosition : null,
							scrobbledPercent: same ? prev.scrobbledPercent : null,
							libraryProgress:
								res?.progress ?? (same ? prev.libraryProgress : null),
							libraryStatus: res?.status ?? (same ? prev.libraryStatus : null),
							lastError: null,
						};
					});
				},
				onError: (err) => {
					setScrobbleRecord((prev) => {
						const same = prev?.episodeKey === episodeKey;
						return {
							episodeKey,
							saving: false,
							lastSavedAt: same ? prev.lastSavedAt : null,
							lastSavedPosition: same ? prev.lastSavedPosition : null,
							scrobbledAt: same ? prev.scrobbledAt : null,
							scrobbledPosition: same ? prev.scrobbledPosition : null,
							scrobbledPercent: same ? prev.scrobbledPercent : null,
							libraryProgress: same ? prev.libraryProgress : null,
							libraryStatus: same ? prev.libraryStatus : null,
							lastError:
								err instanceof Error
									? err.message
									: t("watch.scrobble.progressError"),
						};
					});
				},
			});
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
			showNotice,
			sourceAnimeTitle,
			sourceEpisode,
			sourceId,
			t,
		],
	);

	const scrobbleTelemetry = useMemo<PlayerScrobbleTelemetry>(() => {
		const validId =
			Number.isFinite(numericSourceAnimeId) && numericSourceAnimeId > 0;
		const activeRecord =
			scrobbleRecord?.episodeKey === episodeKey ? scrobbleRecord : null;
		const totalEpisodes =
			playerEpisodesCount ||
			anime?.episodes ||
			libraryAnime.data?.totalEpisodes ||
			null;
		const dbWatched =
			libraryAnime.data?.episodesWatched ??
			libraryAnime.data?.progress?.watchedEpisodes?.length ??
			null;
		const alreadyCompletedInDb = Boolean(
			libraryAnime.data?.progress?.watchedEpisodes?.includes(
				currentEpisodeNumber,
			) ||
				(typeof dbWatched === "number" &&
					dbWatched >= currentEpisodeNumber &&
					currentEpisodeNumber > 0 &&
					libraryAnime.data?.progress?.currentEpisode !== currentEpisodeNumber),
		);
		const isScrobbled =
			Boolean(activeRecord?.scrobbledAt) ||
			scrobbledEpisodesRef.current.has(episodeKey);

		let state: PlayerScrobbleTelemetry["state"] = "monitoring";
		let reason: string | null = null;
		if (!validId) {
			state = "unavailable";
			reason = t("watch.scrobble.reasonNoAnilistId");
		} else if (!sourceAnimeTitle) {
			state = "unavailable";
			reason = t("watch.scrobble.reasonWaitingMeta");
		} else if (activeRecord?.lastError) {
			state = "error";
		} else if (activeRecord?.saving) {
			state = "saving";
		} else if (isScrobbled) {
			state = "scrobbled";
		} else if (alreadyCompletedInDb) {
			reason = t("watch.scrobble.reasonAlreadyCompleted");
		}

		return {
			state,
			episodeNumber: currentEpisodeNumber,
			thresholdPercent: Math.round(SCROBBLE_PERCENT * 100),
			thresholdRemainingSeconds: SCROBBLE_REMAINING_SECONDS,
			minDurationForRemaining: SCROBBLE_MIN_DURATION_FOR_REMAINING,
			lastSavedAt: activeRecord?.lastSavedAt ?? null,
			lastSavedPosition: activeRecord?.lastSavedPosition ?? null,
			scrobbledAt: activeRecord?.scrobbledAt ?? null,
			scrobbledPosition: activeRecord?.scrobbledPosition ?? null,
			scrobbledPercent: activeRecord?.scrobbledPercent ?? null,
			libraryProgress: activeRecord?.libraryProgress ?? dbWatched,
			totalEpisodes,
			libraryStatus:
				activeRecord?.libraryStatus ?? libraryAnime.data?.status ?? null,
			lastError: activeRecord?.lastError ?? null,
			reason,
		};
	}, [
		anime?.episodes,
		currentEpisodeNumber,
		episodeKey,
		libraryAnime.data,
		numericSourceAnimeId,
		playerEpisodesCount,
		scrobbleRecord,
		sourceAnimeTitle,
		t,
	]);

	const forceScrobble = useCallback(() => {
		if (!Number.isFinite(numericSourceAnimeId) || numericSourceAnimeId <= 0) {
			return;
		}
		if (!sourceAnimeTitle) return;

		const latest = latestSnapshotRef.current;
		const currentTime =
			latest && latest.episodeKey === episodeKey
				? Math.max(0, latest.payload.currentTime ?? 0)
				: (scrobbleRecord?.episodeKey === episodeKey
						? (scrobbleRecord.lastSavedPosition ?? 0)
						: 0);
		const duration =
			latest && latest.episodeKey === episodeKey
				? Math.max(0, latest.payload.duration ?? durationOverride ?? 0)
				: Math.max(0, durationOverride ?? 0);
		const capturedPercent =
			duration > 0
				? Math.max(0, Math.min(100, Math.round((currentTime / duration) * 100)))
				: 100;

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
			positionMs: Math.round(currentTime * 1000),
			durationMs: Math.round(duration * 1000),
			completed: true,
		};

		scrobbledEpisodesRef.current.add(episodeKey);
		latestSnapshotRef.current = null;
		setScrobbleRecord((prev) => ({
			episodeKey,
			saving: true,
			lastSavedAt: prev?.episodeKey === episodeKey ? prev.lastSavedAt : null,
			lastSavedPosition:
				prev?.episodeKey === episodeKey ? prev.lastSavedPosition : null,
			scrobbledAt: prev?.episodeKey === episodeKey ? prev.scrobbledAt : null,
			scrobbledPosition:
				prev?.episodeKey === episodeKey ? prev.scrobbledPosition : null,
			scrobbledPercent:
				prev?.episodeKey === episodeKey ? prev.scrobbledPercent : null,
			libraryProgress:
				prev?.episodeKey === episodeKey ? prev.libraryProgress : null,
			libraryStatus:
				prev?.episodeKey === episodeKey ? prev.libraryStatus : null,
			lastError: null,
		}));

		saveLibraryProgress.mutate(payload, {
			onSuccess: (res) => {
				const completedAt = Date.now();
				setScrobbleRecord({
					episodeKey,
					saving: false,
					lastSavedAt: completedAt,
					lastSavedPosition: currentTime,
					scrobbledAt: completedAt,
					scrobbledPosition: currentTime,
					scrobbledPercent: capturedPercent,
					libraryProgress: res?.progress ?? null,
					libraryStatus: res?.status ?? null,
					lastError: null,
				});
				const epLabel = formatEpisodeNumber(currentEpisodeNumber);
				const isDone = String(res?.status ?? "").toLowerCase() === "completed";
				showNotice({
					kind: "scrobbled",
					message: isDone
						? t("watch.scrobble.manualAnimeDone", { ep: epLabel })
						: t("watch.scrobble.manualSaved", { ep: epLabel }),
				});
			},
			onError: (err) => {
				scrobbledEpisodesRef.current.delete(episodeKey);
				setScrobbleRecord((prev) => ({
					episodeKey,
					saving: false,
					lastSavedAt:
						prev?.episodeKey === episodeKey ? prev.lastSavedAt : null,
					lastSavedPosition:
						prev?.episodeKey === episodeKey ? prev.lastSavedPosition : null,
					scrobbledAt: null,
					scrobbledPosition: null,
					scrobbledPercent: null,
					libraryProgress:
						prev?.episodeKey === episodeKey ? prev.libraryProgress : null,
					libraryStatus:
						prev?.episodeKey === episodeKey ? prev.libraryStatus : null,
					lastError:
						err instanceof Error
							? err.message
							: t("watch.scrobble.forceError"),
				}));
			},
		});
	}, [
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
		durationOverride,
		episodeKey,
		numericSourceAnimeId,
		playerEpisodesCount,
		saveLibraryProgress,
		scrobbleRecord,
		showNotice,
		sourceAnimeTitle,
		sourceEpisode,
		sourceId,
		t,
	]);

	return {
		forceScrobble,
		handlePlaybackProgress,
		initialTimeSeconds: resumeDecision === "resume" ? resumeSeconds : null,
		playbackBlockedByResume: resumeCheckPending || showResumePrompt,
		resumeCheckPending,
		scrobbleNotice,
		scrobbleTelemetry,
		resumePrompt: showResumePrompt
			? {
					timeLabel: formatResumeTime(resumeSeconds),
					onResume: () => decideResume("resume"),
					onStartOver: () => decideResume("start"),
				}
			: null,
	};
}
