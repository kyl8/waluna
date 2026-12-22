import { LibraryBig } from "lucide-react";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { useAnimeDetails } from "@/hooks/useAnimeDetails";
import type { Anime } from "@/server/anime";
import type {
	HistoryCardItem,
	LibraryTab,
	LibraryTabCopy,
} from "../types/library.types";
import { LibraryHeroActions } from "./LibraryHeroActions";

interface LibraryHeroProps {
	activeCount: number;
	activeTab: LibraryTab;
	activeTabCopy: LibraryTabCopy;
	heroGoesToWatch: boolean;
	heroItem: HistoryCardItem | null;
	heroPrimaryLabel: string;
	heroWatchSearch?: Record<string, unknown>;
}

export function LibraryHero({
	activeCount,
	activeTab,
	activeTabCopy,
	heroGoesToWatch,
	heroItem,
	heroPrimaryLabel,
	heroWatchSearch,
}: LibraryHeroProps) {
	const heroId = heroItem?.anilistId ? String(heroItem.anilistId) : "";
	const { data: details } = useAnimeDetails(
		heroId,
		"anilist",
		undefined,
		Boolean(heroId),
	);
	const anime = details?.data;
	const animeMatchesHero = doesAnimeMatchHeroId(anime, heroId);

	const detailBackground =
		heroId && animeMatchesHero ? getLibraryHeroBackground(anime) : "";
	const bgImage = detailBackground;
	return (
		<section className="relative h-[clamp(228px,34dvh,360px)] bg-zinc-950">
			{bgImage ? (
				<div
					key={`${activeTab}-${heroId}`}
					aria-hidden="true"
					className="pointer-events-none absolute inset-x-0 top-0 h-[185%] overflow-hidden bg-zinc-950 transform-gpu"
				>
					<OptimizedImage
						key={`${activeTab}-${heroId}-${bgImage}`}
						src={bgImage}
						alt=""
						variant="backdrop"
						priority
						placeholder="none"
						className="library-hero-art absolute inset-0 size-full"
						imgClassName="object-top opacity-30"
					/>
					<div className="absolute inset-x-0 bottom-0 h-[115%] bg-gradient-to-t from-zinc-950 via-zinc-950/65 to-transparent" />
				</div>
			) : (
				<div
					key={`empty-${activeTab}`}
					aria-hidden="true"
					className="pointer-events-none absolute inset-0 bg-zinc-950"
				/>
			)}
			<div className="waluna-page-gutter relative z-10 mx-auto flex h-full max-w-[1920px] flex-col justify-end pb-5 pt-[calc(var(--waluna-titlebar-height,2.25rem)+1rem)] sm:pb-6">
				<div
					key={activeTab}
					className="library-reveal flex max-w-3xl flex-col justify-end"
				>
					<div className="mb-2.5 inline-flex w-fit items-center gap-2 rounded-md bg-zinc-900/85 px-2.5 py-1 text-xs font-semibold text-zinc-300">
						<LibraryBig className="size-3.5" />
						{activeTabCopy.badge}
					</div>
					<h1 className="line-clamp-2 max-w-[760px] text-2xl font-semibold leading-tight tracking-tight text-zinc-100 sm:text-3xl lg:text-4xl">
						{activeTabCopy.title}
					</h1>
					{activeTabCopy.copy && (
						<p className="mt-1.5 line-clamp-2 max-w-2xl text-xs leading-5 text-zinc-400 sm:text-sm sm:leading-6">
							{activeTabCopy.copy}
						</p>
					)}
					<LibraryHeroActions
						activeCount={activeCount}
						heroGoesToWatch={heroGoesToWatch}
						heroItem={heroItem}
						heroPrimaryLabel={heroPrimaryLabel}
						heroWatchSearch={heroWatchSearch}
						hasCopy={Boolean(activeTabCopy.copy)}
					/>
				</div>
			</div>
		</section>
	);
}

export function getLibraryHeroBackground(anime: Anime | undefined) {
	return (
		anime?.artwork?.fanartNoLogo2 ||
		anime?.artwork?.fanartNoLogo ||
		anime?.artwork?.fanart ||
		anime?.artwork?.banner ||
		anime?.bannerImage ||
		""
	);
}

function doesAnimeMatchHeroId(anime: Anime | undefined, heroId: string) {
	if (!anime || !heroId) return false;
	return [anime.id, anime.ids?.anilist].some((id) => String(id) === heroId);
}
