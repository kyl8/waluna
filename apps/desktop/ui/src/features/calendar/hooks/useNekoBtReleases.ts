import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { t } from "@/lib/i18n";
import {
	getNekoBtReleasesFn,
	getTorrentDetailsFn,
	type TorrentResult,
	type TorrentSearchInput,
} from "@/server/torrent-providers";
import type { ReleaseCalendarFilters } from "../types/calendar.types";

interface ReleasePageParam {
	offset: number;
	limit: number;
}

export function useNekoBtReleases({
	filters,
	enabled,
	query,
	initialPageSize,
	nextPageSize,
}: {
	filters: ReleaseCalendarFilters;
	enabled: boolean;
	query: string;
	initialPageSize: number;
	nextPageSize: number;
}) {
	return useInfiniteQuery({
		queryKey: ["torrent-provider", "releases", "v4", filters, query],
		queryFn: ({ pageParam }) =>
			getNekoBtReleasesFn({
				data: toSearchInput(filters, query, pageParam),
			}),
		initialPageParam: {
			offset: 0,
			limit: initialPageSize,
		} satisfies ReleasePageParam,
		getNextPageParam: (lastPage, _pages, lastPageParam) =>
			lastPage.more
				? {
						offset: lastPage.offset + lastPageParam.limit,
						limit: nextPageSize,
					}
				: undefined,
		enabled,
		staleTime: 1000 * 60 * 10,
		gcTime: 1000 * 60 * 60,
		refetchOnMount: false,
		refetchOnWindowFocus: false,
		refetchOnReconnect: false,
	});
}

export function useTorrentReleaseDetails(release: TorrentResult | null) {
	return useQuery({
		queryKey: ["torrent-provider", "details", release?.provider, release?.id],
		queryFn: () => {
			if (!release?.id) throw new Error(t("calendar.releases.missingId"));
			return getTorrentDetailsFn({
				data: { provider: release.provider, id: release.id },
			});
		},
		enabled: Boolean(release?.id && release.capabilities.torrentDetails),
		staleTime: 1000 * 60 * 15,
		gcTime: 1000 * 60 * 60,
		refetchOnMount: false,
		refetchOnWindowFocus: false,
		retry: 1,
	});
}

function toSearchInput(
	filters: ReleaseCalendarFilters,
	query: string,
	page: ReleasePageParam,
): Omit<TorrentSearchInput, "sortBy"> {
	return {
		query,
		limit: page.limit,
		offset: page.offset,
		videoType: filters.videoType === null ? undefined : [filters.videoType],
		videoCodec: filters.videoCodec === null ? undefined : [filters.videoCodec],
		audioLang:
			filters.audioLanguage === null ? undefined : [filters.audioLanguage],
		subLang:
			filters.subtitleLanguage === null
				? undefined
				: [filters.subtitleLanguage],
		groupId: filters.groupId === null ? undefined : [filters.groupId],
		batch: filters.batch ?? undefined,
		hardsub: filters.hardsub ?? undefined,
	};
}
