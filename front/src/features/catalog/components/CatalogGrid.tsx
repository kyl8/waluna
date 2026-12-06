import { CatalogCard } from "@/components/catalog/catalog-card";
import type { UnifiedAnimeItem } from "@/server/anime-adapter";

interface CatalogGridProps {
	animes: UnifiedAnimeItem[];
	loading?: boolean;
}

const LOADING_SLOTS = Array.from({ length: 12 }, (_, index) => index);

export function CatalogGrid({ animes, loading = false }: CatalogGridProps) {
	return (
		<div
			className="grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6"
			aria-busy={loading || undefined}
		>
			{loading
				? LOADING_SLOTS.map((slot) => <CatalogCard key={slot} loading />)
				: animes.map((anime) => (
						<CatalogCard
							key={`${anime.sourceType}-${anime.id}`}
							anime={anime}
						/>
					))}
		</div>
	);
}
