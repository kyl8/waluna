import { AnimeCard } from "@/components/anime-card/AnimeCard";
import type { UnifiedAnimeItem } from "@/server/anime-adapter";

export function TrendingCard({
	anime,
	rank,
	sourceOverride,
	trailerPreviewsEnabled,
	eagerPoster,
}: {
	anime: UnifiedAnimeItem;
	rank?: number;
	big?: boolean;
	sourceOverride?: string;
	trailerPreviewsEnabled?: boolean;
	eagerPoster?: boolean;
}) {
	return (
		<AnimeCard
			anime={anime}
			rank={rank}
			sourceOverride={sourceOverride}
			trailerPreviewsEnabled={trailerPreviewsEnabled}
			eagerPoster={eagerPoster}
		/>
	);
}
