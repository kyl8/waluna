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

	const detailBackground = animeMatchesHero
		? getLibraryHeroBackground(anime)
		: "";
	const bgImage = detailBackground;
	return (
		<section className="relative h-[clamp(340px,62vh,430px)] sm:h-[clamp(360px,58vh,440px)]">
			{bgImage ? (
				<>
					<OptimizedImage
						key={`${activeTab}-${heroItem?.anilistId ?? "empty"}`}
						src={bgImage}
						alt=""
						variant="backdrop"
						priority
						placeholder="none"
						className="pointer-events-none absolute left-0 top-0 h-[200%] w-full"
						imgClassName="object-top opacity-30"
					/>
					<div
						className="absolute top-0 left-0 w-full pointer-events-none"
						style={{ height: "200%" }}
					>
						<div
							className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-zinc-950 to-transparent"
							style={{ height: "120%" }}
						/>
					</div>
				</>
			) : (
				<div className="absolute inset-0 bg-zinc-950" />
			)}
			<div className="waluna-page-gutter relative z-10 mx-auto flex h-full max-w-[1920px] flex-col justify-end pb-8 pt-20 sm:pb-10 sm:pt-24">
				<div
					key={activeTab}
					className="flex min-h-[230px] max-w-3xl flex-col justify-end sm:min-h-[258px]"
				>
					<div className="mb-4 inline-flex w-fit items-center gap-2 rounded-md border border-transparent bg-zinc-900/80 px-3 py-1.5 text-xs font-semibold text-zinc-300 shadow-2xl">
						<LibraryBig className="size-4" />
						{activeTabCopy.badge}
					</div>
					<h1 className="line-clamp-2 min-h-[2.5rem] max-w-[760px] text-3xl font-semibold leading-tight tracking-tight text-zinc-100 sm:min-h-[2.75rem] sm:text-4xl">
						{activeTabCopy.title}
					</h1>
					<p className="mt-3 line-clamp-2 min-h-[3rem] max-w-2xl text-sm leading-6 text-zinc-400 sm:text-base">
						{activeTabCopy.copy}
					</p>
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
