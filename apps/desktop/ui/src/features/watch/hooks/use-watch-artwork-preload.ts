import { useEffect, useMemo } from "react";
import type { Episode } from "@/components/player/player-types";
import {
	preloadOptimizedImage,
	shouldLimitImagePreload,
} from "@/components/ui/optimized-image";
import { useAppPerformanceLifecycle } from "@/lib/app-performance-lifecycle";

const EPISODE_IMAGE_PRELOAD_LIMIT = 18;

/**
 * Picks the thumbnails that are immediately visible around the current episode
 * when the list opens, nearest first. Long series never preload every image.
 */
export function selectEpisodeImagePreloadTargets(
	episodes: Episode[],
	currentEpisodeIndex: number,
	limit = EPISODE_IMAGE_PRELOAD_LIMIT,
): string[] {
	if (episodes.length === 0 || limit <= 0) return [];

	const fallbackIndex = Number.isFinite(currentEpisodeIndex)
		? Math.floor(currentEpisodeIndex)
		: 0;
	const center = Math.max(0, Math.min(episodes.length - 1, fallbackIndex));
	const targets = new Set<string>();

	for (let distance = 0; distance < episodes.length; distance += 1) {
		const forward = center + distance;
		if (forward < episodes.length) {
			const image = episodes[forward]?.image?.trim();
			if (image) targets.add(image);
		}
		if (distance > 0) {
			const backward = center - distance;
			if (backward >= 0) {
				const image = episodes[backward]?.image?.trim();
				if (image) targets.add(image);
			}
		}
		if (targets.size >= limit) break;
	}

	return [...targets].slice(0, limit);
}

export function useWatchArtworkPreload({
	logo,
	episodes,
	currentEpisodeIndex,
}: {
	logo?: string;
	episodes: Episode[];
	currentEpisodeIndex: number;
}) {
	const { uiActive } = useAppPerformanceLifecycle();
	const episodeTargets = useMemo(
		() => selectEpisodeImagePreloadTargets(episodes, currentEpisodeIndex),
		[currentEpisodeIndex, episodes],
	);

	useEffect(() => {
		if (!uiActive || !logo || shouldLimitImagePreload()) return;
		void preloadOptimizedImage(logo, "logo");
	}, [logo, uiActive]);

	useEffect(() => {
		if (!uiActive || episodeTargets.length === 0 || shouldLimitImagePreload()) {
			return;
		}
		for (const image of episodeTargets) {
			void preloadOptimizedImage(image, "episode");
		}
	}, [episodeTargets, uiActive]);
}
