import { queryOptions, useQuery } from "@tanstack/react-query";
import { getAnimeEpisodesFn } from "@/server/anime";

const QUERY_GC_TIME_MS = 1000 * 60 * 30;

export const animeEpisodesOptions = (
	animeId: string | number,
	_sourceType: string,
) =>
	queryOptions({
		queryKey: ["anime", "episodes", animeId, "anilist"],
		queryFn: () =>
			getAnimeEpisodesFn({ data: { id: animeId, source: "anilist" } }),
		staleTime: 1000 * 60 * 15,
		gcTime: QUERY_GC_TIME_MS,
		refetchOnMount: true,
		refetchOnWindowFocus: false,
		refetchOnReconnect: true,
		retry: 1,
	});

export function useAnimeEpisodes(
	animeId: string | number,
	sourceType: string,
	enabled = true,
) {
	const query = useQuery({
		...animeEpisodesOptions(animeId, sourceType),
		enabled,
	});
	const episodes = query.data?.data;

	const getThumbnail = async (episodeNum: number) =>
		episodes?.find((episode) => episode.number === episodeNum)?.image || null;

	return { ...query, getThumbnail };
}
