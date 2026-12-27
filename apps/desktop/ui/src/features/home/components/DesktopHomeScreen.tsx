import { useCallback, useMemo, useState } from "react";
import { HeroCarousel } from "@/components/layout/home/carousel";
import { ContinueWatching } from "@/components/layout/home/continue-watching";
import {
	DeferredAllTimePopularRow,
	DeferredComingSoonRow,
} from "@/components/layout/home/deferred-home-rows";
import { MediaRow } from "@/components/layout/home/media-row";
import { RandomAnimeCta } from "@/components/layout/home/random-anime-cta";
import { SectionErrorBoundary } from "@/components/runtime/SectionErrorBoundary";
import { useI18n } from "@/lib/i18n";
import type { UnifiedAnimeItem } from "@/server/anime-adapter";
import { useHomePage } from "../hooks/useHomePage";
import { GenreBrowseSection } from "./GenreBrowseSection";

function sameItemIds(
	left: readonly UnifiedAnimeItem[],
	right: readonly UnifiedAnimeItem[],
) {
	return (
		left.length === right.length &&
		left.every((item, index) => item.id === right[index]?.id)
	);
}

export function DesktopHomeScreen() {
	const { t } = useI18n();
	const home = useHomePage();
	const [allTimeItems, setAllTimeItems] = useState<readonly UnifiedAnimeItem[]>(
		[],
	);
	const [upcomingItems, setUpcomingItems] = useState<
		readonly UnifiedAnimeItem[]
	>([]);

	const handleAllTimeChange = useCallback(
		(items: readonly UnifiedAnimeItem[]) => {
			setAllTimeItems((prev) => (sameItemIds(prev, items) ? prev : items));
		},
		[],
	);
	const handleUpcomingChange = useCallback(
		(items: readonly UnifiedAnimeItem[]) => {
			setUpcomingItems((prev) => (sameItemIds(prev, items) ? prev : items));
		},
		[],
	);

	const topRowExclusions = useMemo(
		() => [...home.seasonAnimes, ...home.trendingAnimes],
		[home.seasonAnimes, home.trendingAnimes],
	);
	const upcomingExclusions = useMemo(
		() => [...topRowExclusions, ...allTimeItems],
		[topRowExclusions, allTimeItems],
	);
	const genreExclusions = useMemo(
		() => [...upcomingExclusions, ...upcomingItems],
		[upcomingExclusions, upcomingItems],
	);

	return (
		<div className="min-h-screen bg-zinc-950 pb-28 text-zinc-100 font-sans selection:bg-white/15">
			<HeroCarousel
				animes={home.carouselAnimes}
				isLoading={home.trendingIsLoading || home.seasonIsLoading}
			/>

			<div className="waluna-home-gutter relative z-20 space-y-6 pt-6 md:space-y-8 md:pt-8">
				<SectionErrorBoundary>
					<ContinueWatching items={home.continueWatching} />
				</SectionErrorBoundary>
				<SectionErrorBoundary>
					<MediaRow
						title={t("home.popularThisSeason")}
						items={home.seasonAnimes}
						isLoading={home.seasonIsLoading}
						eagerPosterCount={12}
					/>
				</SectionErrorBoundary>
				<SectionErrorBoundary>
					<MediaRow
						title={t("home.trendingNow")}
						items={home.trendingAnimes}
						isLoading={home.trendingIsLoading}
					/>
				</SectionErrorBoundary>
				<div className="waluna-offscreen-section">
					<SectionErrorBoundary>
						<DeferredAllTimePopularRow
							excludedItems={topRowExclusions}
							onItemsChange={handleAllTimeChange}
						/>
					</SectionErrorBoundary>
				</div>
				<div className="waluna-offscreen-section">
					<SectionErrorBoundary>
						<DeferredComingSoonRow
							excludedItems={upcomingExclusions}
							onItemsChange={handleUpcomingChange}
						/>
					</SectionErrorBoundary>
				</div>
				<SectionErrorBoundary>
					<GenreBrowseSection excludedItems={genreExclusions} />
				</SectionErrorBoundary>
			</div>

			<SectionErrorBoundary>
				<RandomAnimeCta />
			</SectionErrorBoundary>
		</div>
	);
}
