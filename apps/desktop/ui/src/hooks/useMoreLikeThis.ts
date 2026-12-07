import {
	queryOptions,
	useInfiniteQuery,
	useQuery,
} from "@tanstack/react-query";
import { useMemo } from "react";
import {
	normalizeAnimeList,
	type UnifiedAnimeItem,
} from "@/server/anime-adapter";
import {
	getMoreLikeThisFn,
	type MoreLikeThisResponse,
} from "@/server/recommendations";

export interface MoreLikeThisItem extends UnifiedAnimeItem {
	matchScore: number;
	matchReasons: string[];
}

function mapMoreLikeThisItems(
	payload: MoreLikeThisResponse,
): MoreLikeThisItem[] {
	const normalized = normalizeAnimeList({
		ok: payload.ok,
		data: payload.data,
		source: payload.source,
	});

	return normalized.map((item, index) => {
		const raw = payload.data[index];
		return {
			...item,
			matchScore: Number(raw?.matchScore ?? 0),
			matchReasons: Array.isArray(raw?.matchReasons) ? raw.matchReasons : [],
		};
	});
}

const moreLikeThisOptions = (id: number | string, limit = 18) =>
	queryOptions({
		queryKey: ["anime", "more-like-this", id, limit],
		queryFn: async (): Promise<MoreLikeThisItem[]> => {
			const payload = (await getMoreLikeThisFn({
				data: { id, limit },
			})) as MoreLikeThisResponse;
			return mapMoreLikeThisItems(payload);
		},
		enabled: Boolean(id),
		staleTime: 1000 * 60 * 5,
		gcTime: 1000 * 60 * 30,
		refetchOnWindowFocus: false,
		refetchOnReconnect: true,
		retry: 1,
	});

export function useMoreLikeThis(id: number | string, limit = 18) {
	return useQuery(moreLikeThisOptions(id, limit));
}

export function useMoreLikeThisInfinite(
	animeId: string | number | undefined,
	pageSize = 18,
) {
	const query = useInfiniteQuery({
		queryKey: ["anime", "more-like-this", "infinite", animeId, pageSize],
		initialPageParam: 0,
		queryFn: async ({ pageParam }) => {
			const payload = await getMoreLikeThisFn({
				data: {
					id: animeId ?? "",
					limit: pageSize,
					offset: pageParam,
				},
			});
			return {
				items: mapMoreLikeThisItems(payload),
				total: payload.total ?? payload.data.length,
				hasMore: Boolean(payload.hasMore),
				nextOffset:
					typeof payload.nextOffset === "number"
						? payload.nextOffset
						: undefined,
			};
		},
		getNextPageParam: (lastPage) =>
			lastPage.hasMore ? lastPage.nextOffset : undefined,
		enabled: Boolean(animeId),
		staleTime: 1000 * 60 * 5,
		gcTime: 1000 * 60 * 30,
		refetchOnWindowFocus: false,
		refetchOnReconnect: true,
		retry: 1,
	});

	const items = useMemo(() => {
		const seen = new Set<string>();
		const flattened: MoreLikeThisItem[] = [];
		for (const page of query.data?.pages ?? []) {
			for (const item of page.items) {
				const key = String(item.id);
				if (seen.has(key)) continue;
				seen.add(key);
				flattened.push(item);
			}
		}
		return flattened;
	}, [query.data?.pages]);

	const latestPage = query.data?.pages[query.data.pages.length - 1];

	return {
		items,
		total: latestPage?.total ?? items.length,
		hasMore: Boolean(query.hasNextPage),
		isLoading: query.isLoading,
		isFetchingNextPage: query.isFetchingNextPage,
		isError: query.isError,
		fetchNextPage: query.fetchNextPage,
		refetch: query.refetch,
	};
}
