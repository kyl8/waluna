import { useMemo } from "react";
import {
	CATALOG_PER_PAGE,
	useCatalogAnime,
	useCatalogGenres,
} from "@/hooks/useCatalog";
import { usePrefetchImages } from "@/hooks/usePrefetchImages";
import type { CatalogLoaderData } from "../types/catalog.types";
import {
	extractSortedGenres,
	extractTags,
	normalizeUniqueAnime,
} from "../utils/catalog-utils";

export function useCatalogPage({ filters, currentPage }: CatalogLoaderData) {
	const { data: genresData } = useCatalogGenres();
	const {
		data: catalogData,
		isLoading,
		isFetching,
	} = useCatalogAnime(filters, currentPage);

	const sortedGenres = useMemo(
		() => extractSortedGenres(genresData),
		[genresData],
	);
	const availableTags = useMemo(() => extractTags(genresData), [genresData]);
	const rawAnimes = catalogData?.data || [];
	const animes = useMemo(() => normalizeUniqueAnime(rawAnimes), [rawAnimes]);

	usePrefetchImages(animes);

	const activeFilterCount =
		(filters.search ? 1 : 0) +
		filters.genres.length +
		filters.tags.length +
		(filters.year ? 1 : 0) +
		(filters.season ? 1 : 0) +
		(filters.format ? 1 : 0) +
		(filters.status ? 1 : 0) +
		(filters.source ? 1 : 0) +
		(filters.country ? 1 : 0) +
		(filters.epMin != null || filters.epMax != null ? 1 : 0) +
		(filters.durMin != null || filters.durMax != null ? 1 : 0);

	return {
		animes,
		filters,
		sortedGenres,
		availableTags,
		hasMore:
			catalogData?.source?.primary === "tmdb"
				? rawAnimes.length > 0
				: rawAnimes.length >= CATALOG_PER_PAGE,
		isFetching,
		isInitialLoading: isLoading && !catalogData,
		activeFilterCount,
	};
}
