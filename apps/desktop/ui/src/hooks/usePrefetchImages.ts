import { useEffect, useMemo } from "react";
import {
	preloadOptimizedImage,
	shouldLimitImagePreload,
} from "@/components/ui/optimized-image";
import { useAppPerformanceLifecycle } from "@/lib/app-performance-lifecycle";
import { resolveClearLogo } from "@/lib/artwork";
import type { UnifiedAnimeItem } from "@/server/anime-adapter";

export function usePrefetchImages(
	animes: UnifiedAnimeItem[],
	limit = 3,
	kind: "hero" | "poster" = "poster",
) {
	const { uiActive } = useAppPerformanceLifecycle();
	const targets = useMemo(
		() =>
			animes
				.slice(0, limit)
				.flatMap((anime) =>
					kind === "hero"
						? [
								heroImage(anime),
								resolveClearLogo(anime.logo, anime.artwork?.logo),
							]
						: [posterImage(anime)],
				),
		[animes, kind, limit],
	);

	useEffect(() => {
		if (!uiActive || targets.length === 0 || shouldLimitImagePreload()) return;
		const run = () => {
			for (const target of targets) {
				void preloadOptimizedImage(
					target,
					kind === "hero" ? "backdrop" : "poster",
				);
			}
		};

		if (typeof window.requestIdleCallback === "function") {
			const handle = window.requestIdleCallback(run, { timeout: 1500 });
			return () => window.cancelIdleCallback(handle);
		}

		const handle = window.setTimeout(run, 500);
		return () => window.clearTimeout(handle);
	}, [kind, targets, uiActive]);
}

function heroImage(anime: UnifiedAnimeItem) {
	return (
		anime.fanartLogoless ||
		anime.artwork?.fanartNoLogo ||
		anime.artwork?.fanartNoLogo2 ||
		anime.artwork?.fanart ||
		anime.artwork?.banner ||
		anime.bannerImage ||
		anime.banner ||
		anime.coverImage ||
		anime.image
	);
}

function posterImage(anime: UnifiedAnimeItem) {
	return (
		anime.artwork?.poster ||
		anime.artwork?.coverLarge ||
		anime.artwork?.cover ||
		anime.coverImage ||
		anime.image
	);
}
