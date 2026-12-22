import { CatalogCard } from "@/components/catalog/catalog-card";
import type { UnifiedAnimeItem } from "@/server/anime-adapter";

interface CatalogGridProps {
	animes: UnifiedAnimeItem[];
	loading?: boolean;
	onHighlight?: (anime: UnifiedAnimeItem) => void;
}

const LOADING_SLOTS = Array.from({ length: 15 }, (_, index) => index);

export function CatalogGrid({
	animes,
	loading = false,
	onHighlight,
}: CatalogGridProps) {
	return (
		<div
			className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5 md:grid-cols-4 lg:grid-cols-5"
			aria-busy={loading || undefined}
		>
			{loading
				? LOADING_SLOTS.map((slot) => <CatalogCard key={slot} loading />)
				: animes.map((anime, index) => (
						<CatalogCard
							key={`${anime.sourceType}-${anime.id}`}
							anime={anime}
							priority={index < 10}
							index={index}
							onHighlight={onHighlight}
						/>
					))}
		</div>
	);
}
