import { queryOptions, useQuery } from "@tanstack/react-query";
import {
	type AnimeOstParams,
	getAnimeSoundtracksFn,
	getOstCacheStatsFn,
	type OstAnimeData,
	type OstCacheStats,
} from "@/server/ost";

export const ostQueryKeys = {
	anime: (animeId: number) => ["ost", "anime", animeId] as const,
	cacheStats: ["ost", "cache-stats"] as const,
};

export function animeSoundtracksQueryOptions(
	params: AnimeOstParams,
	enabled = true,
) {
	return queryOptions<OstAnimeData | null>({
		queryKey: [
			...ostQueryKeys.anime(params.animeId),
			params.romaji || "",
			params.english || "",
			params.native || "",
		],
		queryFn: async () => {
			const res = await getAnimeSoundtracksFn({ data: params });
			return res?.ok ? res.data : null;
		},
		enabled:
			enabled &&
			Number.isFinite(params.animeId) &&
			params.animeId > 0 &&
			Boolean(
				params.romaji?.trim() || params.english?.trim() || params.native?.trim(),
			),
		staleTime: 1000 * 60 * 30,
		gcTime: 1000 * 60 * 60,
		retry: 1,
	});
}

export function useAnimeSoundtracks(params: AnimeOstParams, enabled = true) {
	return useQuery(animeSoundtracksQueryOptions(params, enabled));
}

export function ostCacheStatsQueryOptions(enabled = true) {
	return queryOptions<OstCacheStats | null>({
		queryKey: ostQueryKeys.cacheStats,
		queryFn: async () => {
			const res = await getOstCacheStatsFn();
			return res?.ok ? res.data : null;
		},
		enabled,
		staleTime: 1000 * 60 * 2,
		gcTime: 1000 * 60 * 15,
	});
}

export function useOstCacheStats(enabled = true) {
	return useQuery(ostCacheStatsQueryOptions(enabled));
}
