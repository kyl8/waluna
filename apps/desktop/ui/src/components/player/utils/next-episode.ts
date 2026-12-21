import type { Episode } from "../player-types";

export interface NextEpisodeResolution {
	episode: Episode;
	index: number;
	skippedFillers: number;
}

export function isEpisodeFiller(episode: Episode): boolean {
	if (episode.filler === true || episode.isFiller === true) return true;
	const raw = episode.sourceEpisode?.raw as
		| Record<string, unknown>
		| undefined;
	return raw?.filler === true || raw?.isFiller === true;
}

/**
 * Resolves the next playable episode in sequence, optionally skipping
 * consecutive filler episodes.
 */
export function resolveNextEpisode(
	episodes: readonly Episode[],
	currentEpisode: Episode | number | null | undefined,
	options?: { skipFillers?: boolean },
): NextEpisodeResolution | null {
	if (episodes.length === 0) return null;
	let currentIndex = -1;
	if (typeof currentEpisode === "number") {
		currentIndex = currentEpisode;
	} else if (currentEpisode) {
		currentIndex = episodes.findIndex(
			(ep) =>
				(currentEpisode.id && ep.id === currentEpisode.id) ||
				ep.number === currentEpisode.number,
		);
	}
	if (currentIndex < 0 || currentIndex >= episodes.length - 1) return null;

	const skipFillers = Boolean(options?.skipFillers);
	let skippedFillers = 0;
	for (let i = currentIndex + 1; i < episodes.length; i += 1) {
		const candidate = episodes[i];
		if (!candidate) continue;
		if (skipFillers && isEpisodeFiller(candidate)) {
			skippedFillers += 1;
			continue;
		}
		return { episode: candidate, index: i, skippedFillers };
	}
	return null;
}

export function shouldShowUpNextCard({
	time,
	duration,
	ended,
	endingStart = null,
	leadSeconds = 90,
}: {
	time: number;
	duration: number;
	ended: boolean;
	endingStart?: number | null;
	leadSeconds?: number;
}): boolean {
	if (ended) return true;
	if (!Number.isFinite(duration) || duration <= 0) return false;
	if (!Number.isFinite(time) || time <= 0) return false;
	if (
		endingStart !== null &&
		Number.isFinite(endingStart) &&
		endingStart > 0 &&
		endingStart < duration
	) {
		return time >= endingStart;
	}
	const effectiveLead =
		duration >= 180 ? leadSeconds : Math.min(30, duration * 0.25);
	return duration - time <= effectiveLead;
}

export function formatUpNextRemaining(seconds: number): string {
	const safe = Math.max(0, Math.ceil(Number.isFinite(seconds) ? seconds : 0));
	if (safe >= 60) {
		const mins = Math.floor(safe / 60);
		const secs = safe % 60;
		return `${mins}:${String(secs).padStart(2, "0")}`;
	}
	return `${safe}s`;
}
