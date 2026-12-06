import { queryOptions, useQuery } from "@tanstack/react-query";
import { type AnimeDetailsResponse, getAnimeDetailsFn } from "@/server/anime";

const QUERY_GC_TIME_MS = 1000 * 60 * 10;
const ANIME_DETAILS_DEFAULT_LOCALE = "pt-BR";

export const animeDetailsOptions = (
	id: string,
	source: string = "anilist",
	initialData?: AnimeDetailsResponse,
	enabled = true,
	locale = ANIME_DETAILS_DEFAULT_LOCALE,
) =>
	queryOptions({
		queryKey: ["anime", "details", id, source, locale],
		queryFn: () =>
			getAnimeDetailsFn({
				data: { id, source, locale },
			}),
		initialData,
		staleTime: 1000 * 60 * 15,
		gcTime: QUERY_GC_TIME_MS,
		// Route loader data already came from Rust; do not repeat that request on
		// the same mount. Reconnect is allowed so Rust can apply its stale policy.
		refetchOnMount: false,
		refetchOnWindowFocus: false,
		refetchOnReconnect: true,
		retry: 1,
		enabled: enabled && Boolean(id),
	});

export function useAnimeDetails(
	id: string,
	source?: string,
	initialData?: AnimeDetailsResponse,
	enabled?: boolean,
	locale?: string,
) {
	return useQuery(
		animeDetailsOptions(id, source, initialData, enabled, locale),
	);
}
