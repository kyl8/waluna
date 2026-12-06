import {
	type QueryClient,
	queryOptions,
	useQuery,
} from "@tanstack/react-query";
import { preloadOptimizedImage } from "@/components/ui/optimized-image";
import {
	type Anime,
	type AnimeListResponse,
	getAllTimePopularAnimeFn,
	getPopularThisSeasonFn,
	getTrendingNowFn,
	getUpcomingAnimeFn,
} from "@/server/anime";
import {
	normalizeAnimeList,
	type UnifiedAnimeItem,
} from "@/server/anime-adapter";

const HOME_QUERY_GC_TIME_MS = 1000 * 60 * 10;
const HOME_QUERY_STALE_TIME_MS = 1000 * 60 * 5;
const FALLBACK_RECOVERY_INTERVAL_MS = 1000 * 60;

const createHomeQueryOptions = (
	key: string,
	fetchFn: () => Promise<AnimeListResponse>,
	serverData?: Anime[],
) =>
	queryOptions({
		queryKey: ["anime", "home", key],
		queryFn: async () => {
			const payload = await fetchFn();
			if (payload?.ok === false) {
				throw new Error(`Falha ao atualizar a seção ${key}`);
			}
			return normalizeAnimeList({
				data: payload?.data ?? [],
				ok: true,
				source: payload?.source,
			});
		},
		initialData:
			Array.isArray(serverData) && serverData.length > 0
				? normalizeAnimeList({ data: serverData, ok: true })
				: undefined,
		staleTime: HOME_QUERY_STALE_TIME_MS,
		gcTime: HOME_QUERY_GC_TIME_MS,
		refetchOnMount: true,
		refetchOnWindowFocus: false,
		refetchOnReconnect: true,
		refetchInterval: (query) => {
			const items = query.state.data;
			return Array.isArray(items) &&
				items.some((item) => item.sourceType !== "tmdb")
				? FALLBACK_RECOVERY_INTERVAL_MS
				: false;
		},
	});

const trendingOptions = (serverData?: Anime[]) =>
	createHomeQueryOptions("trending", getTrendingNowFn, serverData);

const seasonOptions = () =>
	createHomeQueryOptions("season", getPopularThisSeasonFn);

function warmHomeArtwork(items: UnifiedAnimeItem[] | undefined) {
	if (!Array.isArray(items) || typeof Image === "undefined") return;
	for (const anime of items.slice(0, 6)) {
		const artwork =
			anime.fanartLogoless ||
			anime.artwork?.fanartNoLogo ||
			anime.artwork?.fanart ||
			anime.artwork?.banner ||
			anime.bannerImage ||
			anime.coverImage ||
			anime.image;
		if (artwork) {
			void preloadOptimizedImage(artwork, "backdrop");
		}
		const poster = anime.artwork?.poster || anime.coverImage || anime.image;
		if (poster && poster !== artwork) {
			void preloadOptimizedImage(poster, "poster");
		}
	}
}

export async function prefetchHomeFeeds(queryClient: QueryClient) {
	await Promise.allSettled([
		queryClient.prefetchQuery(seasonOptions()),
		queryClient.prefetchQuery(trendingOptions()),
	]);
	warmHomeArtwork(queryClient.getQueryData(seasonOptions().queryKey));
	warmHomeArtwork(queryClient.getQueryData(trendingOptions().queryKey));
}

export function useTrending(serverData?: Anime[], enabled = true) {
	return useQuery({
		...trendingOptions(serverData),
		enabled,
		placeholderData: (previousData) => previousData,
	});
}

export function usePopularSeason(enabled = true) {
	return useQuery({
		...seasonOptions(),
		enabled,
		placeholderData: (previousData) => previousData,
	});
}

export function useUpcomingAnime(enabled = true) {
	return useQuery({
		...createHomeQueryOptions("upcoming", getUpcomingAnimeFn),
		enabled,
		placeholderData: (previousData) => previousData,
	});
}

export function useAllTimePopular(enabled = true) {
	return useQuery({
		...createHomeQueryOptions("alltime", getAllTimePopularAnimeFn),
		enabled,
		placeholderData: (previousData) => previousData,
	});
}
