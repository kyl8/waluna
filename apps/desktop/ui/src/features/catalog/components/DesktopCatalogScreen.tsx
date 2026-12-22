import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { useIsRouteActive } from "@/components/layout/KeepAliveTabs";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { animeDetailsOptions } from "@/hooks/useAnimeDetails";
import {
	extractHdBackdrops,
	getCachedAnimeBackdrops,
	getRandomAnimeBackdrops,
	pickHdBackdrop,
	pickHdBackdropFromDetails,
} from "@/lib/random-backdrops";
import type { UnifiedAnimeItem } from "@/server/anime-adapter";
import type { useCatalogNavigation } from "../hooks/useCatalogNavigation";
import type { useCatalogPage } from "../hooks/useCatalogPage";
import type { CatalogFilters } from "../types/catalog.types";
import { CatalogEmptyState } from "./CatalogEmptyState";
import { CatalogFilterBar } from "./CatalogFilterBar";
import { CatalogGrid } from "./CatalogGrid";
import { Pagination } from "./Pagination";

interface DesktopCatalogScreenProps {
	filters: CatalogFilters;
	currentPage: number;
	catalog: ReturnType<typeof useCatalogPage>;
	onPatch: ReturnType<typeof useCatalogNavigation>["patchFilters"];
	onToggleGenre: (genre: string) => void;
	onToggleTag: (tag: string) => void;
	onClear: () => void;
	onPageChange: (page: number) => void;
}

export function DesktopCatalogScreen({
	filters,
	currentPage,
	catalog,
	onPatch,
	onToggleGenre,
	onToggleTag,
	onClear,
	onPageChange,
}: DesktopCatalogScreenProps) {
	const queryClient = useQueryClient();
	const isRouteActive = useIsRouteActive();
	const [ambientPool, setAmbientPool] = useState<string[]>(() =>
		getCachedAnimeBackdrops(),
	);
	const [ambientIndex, setAmbientIndex] = useState(0);
	const [hoveredBackdrop, setHoveredBackdrop] = useState<string | null>(null);
	const hoverTimerRef = useRef<number | null>(null);
	const hoverRequestRef = useRef(0);

	// Load a random shuffled pool of true 16:9 HD anime fanart backdrops on mount if not preloaded
	useEffect(() => {
		if (ambientPool.length > 0) return;
		let active = true;
		void getRandomAnimeBackdrops().then((urls) => {
			if (!active || urls.length === 0) return;
			setAmbientPool(urls);
			setAmbientIndex(0);
		});
		return () => {
			active = false;
		};
	}, [ambientPool.length]);

	// Fallback to any true 16:9 HD backdrops already present on the catalog page
	useEffect(() => {
		if (ambientPool.length > 0 || catalog.animes.length === 0) return;
		const fromCatalog = extractHdBackdrops(catalog.animes);
		if (fromCatalog.length > 0) {
			setAmbientPool(fromCatalog);
			setAmbientIndex(0);
		}
	}, [ambientPool.length, catalog.animes]);

	// Gently cycle ambient backdrop when idle and not hovering a specific card
	useEffect(() => {
		if (!isRouteActive || ambientPool.length <= 1 || hoveredBackdrop) return;
		const timer = window.setTimeout(() => {
			setAmbientIndex((prev) => (prev + 1) % ambientPool.length);
		}, 12000);
		return () => window.clearTimeout(timer);
	}, [ambientPool.length, ambientIndex, hoveredBackdrop, isRouteActive]);

	useEffect(() => {
		return () => {
			if (hoverTimerRef.current != null) {
				window.clearTimeout(hoverTimerRef.current);
			}
		};
	}, []);

	const handleHighlight = useCallback(
		(anime: UnifiedAnimeItem) => {
			if (hoverTimerRef.current != null) {
				window.clearTimeout(hoverTimerRef.current);
			}
			const requestId = ++hoverRequestRef.current;

			hoverTimerRef.current = window.setTimeout(() => {
				const directHd = pickHdBackdrop(anime);
				if (directHd) {
					setHoveredBackdrop((prev) => (prev === directHd ? prev : directHd));
					return;
				}

				// Resolve cached enriched 16:9 HD fanart (same as LibraryHero), never stretching narrow AniList banners
				void queryClient
					.fetchQuery(
						animeDetailsOptions(
							String(anime.id),
							anime.sourceType || "anilist",
						),
					)
					.then((res) => {
						if (hoverRequestRef.current !== requestId) return;
						const hdUrl = pickHdBackdropFromDetails(res?.data);
						if (hdUrl) {
							setHoveredBackdrop((prev) => (prev === hdUrl ? prev : hdUrl));
						}
					})
					.catch(() => undefined);
			}, 200);
		},
		[queryClient],
	);

	const activeBackdrop =
		hoveredBackdrop ||
		(ambientPool.length > 0
			? ambientPool[ambientIndex % ambientPool.length]
			: "");

	const hasActiveQuery =
		catalog.activeFilterCount > 0 ||
		(filters.sort && filters.sort !== "POPULARITY_DESC");
	const sectionHeading = filters.search.trim()
		? `Resultados para "${filters.search.trim()}"`
		: hasActiveQuery
			? "Resultados filtrados"
			: "Em alta agora";

	return (
		<div className="relative min-h-screen overflow-x-clip bg-zinc-950 pb-24 text-zinc-100">
			{/* Full-viewport GPU-pinned 16:9 HD anime backdrop (stays smooth on scroll) */}
			<div
				aria-hidden="true"
				className="pointer-events-none fixed inset-0 z-0 overflow-hidden [contain:strict] transform-gpu"
			>
				{activeBackdrop ? (
					<OptimizedImage
						key={activeBackdrop}
						src={activeBackdrop}
						alt=""
						variant="backdrop"
						sizes="1920px"
						priority
						placeholder="none"
						className="library-hero-art absolute inset-0 size-full"
						imgClassName="object-cover object-center opacity-[0.34]"
					/>
				) : (
					<div
						className="absolute inset-0"
						style={{
							backgroundImage:
								"radial-gradient(ellipse 75% 65% at 50% 28%, rgba(255,255,255,0.06), transparent 72%)",
						}}
					/>
				)}
				<div
					className="absolute inset-0"
					style={{
						backgroundImage:
							"radial-gradient(ellipse 85% 75% at 50% 36%, rgba(9,9,11,0.42) 0%, rgba(9,9,11,0.74) 68%, rgba(9,9,11,0.92) 100%)",
					}}
				/>
				<div className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-zinc-950/70 to-transparent" />
				<div className="absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-zinc-950/90 via-zinc-950/45 to-transparent" />
			</div>

			<div className="relative z-10 mx-auto max-w-[1080px] px-6 pt-12 sm:px-10 sm:pt-16 lg:px-14">
				<header className="flex flex-col items-center text-center">
					<h1
						style={{
							fontFamily: '"Poppins", "Segoe UI", system-ui, sans-serif',
						}}
						className="text-2xl font-semibold tracking-[-0.03em] text-zinc-100 drop-shadow-[0_4px_20px_rgba(0,0,0,0.65)] sm:text-[30px]"
					>
						O que vamos assistir?
					</h1>

					<div className="mt-5 w-full">
						<CatalogFilterBar
							filters={filters}
							genres={catalog.sortedGenres}
							tags={catalog.availableTags}
							isFetching={catalog.isFetching}
							activeFilterCount={catalog.activeFilterCount}
							onPatch={onPatch}
							onToggleGenre={onToggleGenre}
							onToggleTag={onToggleTag}
							onClearAll={onClear}
						/>
					</div>
				</header>

				<section className="mt-10 sm:mt-12">
					<p className="mb-5 text-center text-xs font-medium tracking-wide text-zinc-400">
						{sectionHeading}
					</p>

					{catalog.isInitialLoading ? (
						<CatalogGrid animes={[]} loading />
					) : catalog.animes.length === 0 ? (
						<CatalogEmptyState onClear={onClear} />
					) : (
						<>
							<CatalogGrid
								animes={catalog.animes}
								onHighlight={handleHighlight}
							/>
							<Pagination
								currentPage={currentPage}
								hasMore={catalog.hasMore}
								isFetching={catalog.isFetching}
								onPageChange={onPageChange}
							/>
						</>
					)}
				</section>
			</div>
		</div>
	);
}
