import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import {
	preloadOptimizedImage,
	shouldLimitImagePreload,
} from "@/components/ui/optimized-image";
import { getLibraryHeroBackground } from "@/features/library/components/LibraryHero";
import { mergeHistoryItems } from "@/features/library/utils/library-utils";
import { animeDetailsOptions } from "@/hooks/useAnimeDetails";
import {
	continueWatchingQueryOptions,
	libraryCountsQueryOptions,
	libraryPageQueryOptions,
} from "@/hooks/useLibrary";
import type { LibraryAnime, LibraryHistoryEntry } from "@/server/library";

/**
 * Prefetches the Library tabs, their featured anime details, and the hero
 * background image during idle startup so opening `/library` renders the
 * backdrop immediately with zero pop-in.
 */
export function usePreloadLibraryHero() {
	const queryClient = useQueryClient();

	useEffect(() => {
		if (typeof window === "undefined" || shouldLimitImagePreload()) return;

		let cancelled = false;

		const warm = async () => {
			void import("@/features/library/components/DesktopLibraryScreen").catch(
				() => undefined,
			);

			const [continueItems, historyPage, favoritesPage, plannedPage] =
				await Promise.all([
					queryClient
						.ensureQueryData(continueWatchingQueryOptions())
						.catch(() => [] as LibraryAnime[]),
					queryClient
						.ensureInfiniteQueryData(
							libraryPageQueryOptions<LibraryHistoryEntry>("history"),
						)
						.catch(() => null),
					queryClient
						.ensureInfiniteQueryData(
							libraryPageQueryOptions<LibraryAnime>("favorites"),
						)
						.catch(() => null),
					queryClient
						.ensureInfiniteQueryData(
							libraryPageQueryOptions<LibraryAnime>("planned"),
						)
						.catch(() => null),
					queryClient
						.prefetchQuery(libraryCountsQueryOptions())
						.catch(() => undefined),
				]);

			if (cancelled) return;

			const mergedHistory = mergeHistoryItems(
				continueItems,
				historyPage?.pages.flatMap((page) => page.items) ?? [],
			);
			const heroIds = [
				mergedHistory[0]?.anilistId,
				favoritesPage?.pages[0]?.items[0]?.anilistId,
				plannedPage?.pages[0]?.items[0]?.anilistId,
			].filter((id): id is number => typeof id === "number" && id > 0);

			const uniqueHeroIds = [...new Set(heroIds)];
			if (uniqueHeroIds.length === 0) return;

			await Promise.all(
				uniqueHeroIds.map(async (id) => {
					const details = await queryClient
						.ensureQueryData(animeDetailsOptions(String(id), "anilist"))
						.catch(() => null);
					if (cancelled) return;
					const bg = getLibraryHeroBackground(details?.data);
					if (bg) {
						await preloadOptimizedImage(bg, "backdrop");
					}
				}),
			);
		};

		void warm();

		return () => {
			cancelled = true;
		};
	}, [queryClient]);
}
