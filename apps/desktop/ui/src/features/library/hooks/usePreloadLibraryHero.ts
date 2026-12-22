import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { preloadOptimizedImage } from "@/components/ui/optimized-image";
import { getLibraryHeroBackground } from "@/features/library/components/LibraryHero";
import { syncLibraryLogoWindow } from "@/features/library/utils/logo-preload";
import { animeDetailsOptions } from "@/hooks/useAnimeDetails";
import {
	continueWatchingQueryOptions,
	libraryCountsQueryOptions,
	libraryPageQueryOptions,
	libraryStatsQueryOptions,
} from "@/hooks/useLibrary";
import { getRandomAnimeBackdrops } from "@/lib/random-backdrops";
import type { LibraryAnime } from "@/server/library";

/**
 * Prefetches the Library tabs, counts, stats, featured anime details, hero
 * background images, AND the Catalog random HD backdrop pool during startup
 * so opening `/library` or `/catalog` renders immediately with zero pop-in.
 */
export function usePreloadLibraryHero() {
	const queryClient = useQueryClient();

	useEffect(() => {
		if (typeof window === "undefined") return;

		let cancelled = false;

		const warmLibrary = async () => {
			void import("@/features/library/components/DesktopLibraryScreen").catch(
				() => undefined,
			);

			const [continueItems, favoritesPage, plannedPage, watchingPage] =
				await Promise.all([
					queryClient
						.ensureQueryData(continueWatchingQueryOptions())
						.catch(() => [] as LibraryAnime[]),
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
						.ensureInfiniteQueryData(
							libraryPageQueryOptions<LibraryAnime>("watching"),
						)
						.catch(() => null),
					queryClient
						.prefetchQuery(libraryCountsQueryOptions())
						.catch(() => undefined),
					queryClient
						.prefetchQuery(libraryStatsQueryOptions())
						.catch(() => undefined),
				]);

			if (cancelled) return;

			const heroIds = [
				continueItems[0]?.anilistId,
				watchingPage?.pages[0]?.items[0]?.anilistId,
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

			if (cancelled) return;

			// Also pre-decode the first clear logos across continue/watching/planned/favorites
			// so opening LibraryEntryEditorModal shows the logo on frame 0.
			const logoIds = [
				...continueItems.slice(0, 6).map((item) => item.anilistId),
				...(watchingPage?.pages[0]?.items ?? [])
					.slice(0, 6)
					.map((item) => item.anilistId),
				...(plannedPage?.pages[0]?.items ?? [])
					.slice(0, 6)
					.map((item) => item.anilistId),
				...(favoritesPage?.pages[0]?.items ?? [])
					.slice(0, 6)
					.map((item) => item.anilistId),
			];
			if (logoIds.length > 0) {
				syncLibraryLogoWindow(queryClient, logoIds);
			}
		};

		const warmCatalogBackdrop = async () => {
			void import("@/features/catalog/components/DesktopCatalogScreen").catch(
				() => undefined,
			);
			const urls = await getRandomAnimeBackdrops().catch(() => [] as string[]);
			if (cancelled || urls.length === 0) return;
			await Promise.all(
				urls.slice(0, 2).map((url) => preloadOptimizedImage(url, "backdrop")),
			);
		};

		void Promise.all([warmLibrary(), warmCatalogBackdrop()]);

		return () => {
			cancelled = true;
		};
	}, [queryClient]);
}
