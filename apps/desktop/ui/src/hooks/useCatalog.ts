import { queryOptions, useQuery } from "@tanstack/react-query";
import type { CatalogFilters } from "@/features/catalog/types/catalog.types";
import {
	getAnimeGenresBasedOnSettingsFn,
	getCatalogAnimeFn,
} from "@/server/anime";

const QUERY_GC_TIME_MS = 1000 * 60 * 30;
const CATALOG_QUERY_STALE_TIME_MS = 1000 * 60 * 5;
const FALLBACK_RECOVERY_INTERVAL_MS = 1000 * 60;

/** Items per catalog page. Must be divisible by every grid column count
 * (2/3/4/6) so the last row is always full — never a partial/empty slot. */
export const CATALOG_PER_PAGE = 24;

/** Stable query fragment built from the active filter set. */
function filtersKey(filters: CatalogFilters): string {
	return [
		filters.search || "_",
		(filters.genres ?? []).join("+") || "_",
		(filters.tags ?? []).join("+") || "_",
		filters.year ?? "_",
		filters.season ?? "_",
		filters.format ?? "_",
		filters.status ?? "_",
		filters.source ?? "_",
		filters.country ?? "_",
		filters.epMin ?? "_",
		filters.epMax ?? "_",
		filters.durMin ?? "_",
		filters.durMax ?? "_",
		filters.sort,
	].join("|");
}

export const catalogGenresOptions = () =>
	queryOptions({
		queryKey: ["anime", "genres"],
		queryFn: () => getAnimeGenresBasedOnSettingsFn({ data: {} }),
		staleTime: 1000 * 60 * 60 * 24,
		gcTime: QUERY_GC_TIME_MS,
		refetchOnMount: true,
		refetchOnWindowFocus: false,
		refetchOnReconnect: true,
	});

export const catalogAnimeOptions = (
	filters: CatalogFilters,
	page: number = 1,
) =>
	queryOptions({
		queryKey: ["anime", "catalog", filtersKey(filters), page],
		queryFn: () =>
			getCatalogAnimeFn({
				data: {
					search: filters.search || undefined,
					genres: filters.genres.length ? filters.genres : undefined,
					tags: filters.tags.length ? filters.tags : undefined,
					year: filters.year,
					season: filters.season,
					format: filters.format,
					status: filters.status,
					source: filters.source,
					country: filters.country,
					epMin: filters.epMin,
					epMax: filters.epMax,
					durMin: filters.durMin,
					durMax: filters.durMax,
					sort: filters.sort,
					page,
					perPage: CATALOG_PER_PAGE,
				},
			}),
		staleTime: CATALOG_QUERY_STALE_TIME_MS,
		gcTime: QUERY_GC_TIME_MS,
		refetchOnMount: true,
		refetchOnWindowFocus: false,
		refetchOnReconnect: true,
		refetchInterval: (query) => {
			const payload = query.state.data;
			return payload?.source?.primary === "anilist"
				? FALLBACK_RECOVERY_INTERVAL_MS
				: false;
		},
	});

export function useCatalogGenres(enabled = true) {
	return useQuery({ ...catalogGenresOptions(), enabled });
}

export function useCatalogAnime(
	filters: CatalogFilters,
	page: number = 1,
	enabled = true,
) {
	return useQuery({ ...catalogAnimeOptions(filters, page), enabled });
}
