import { type Query, useQueries, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import { useLibraryAllEntries } from "@/hooks/useLibrary";
import { resolveClearLogo } from "@/lib/artwork";
import {
	type Anime,
	type AnimeDetailsResponse,
	getAnimeDetailsFn,
} from "@/server/anime";
import type { LibraryAnime } from "@/server/library";

const FAVORITE_DETAILS_STALE_TIME_MS = 1000 * 60 * 15;

export interface ProfileFavoriteItem {
	id: string;
	title: string;
	coverUrl?: string;
	logo?: string;
}

export const FAVORITE_DETAILS_LOCALE = "pt-BR";

export const favoriteDetailsQueryKey = (id: string) =>
	["anime", "details", id, "anilist", FAVORITE_DETAILS_LOCALE] as const;

function animeCoverUrl(anime: Anime): string | undefined {
	return (
		anime.artwork?.coverLarge ||
		anime.artwork?.coverMedium ||
		anime.artwork?.coverSmall ||
		anime.artwork?.cover ||
		anime.artwork?.poster ||
		anime.coverImage?.extraLarge ||
		anime.coverImage?.large ||
		anime.coverImage?.medium ||
		undefined
	);
}

function animeLogo(anime: Anime): string | undefined {
	return resolveClearLogo(anime.artwork?.logo, anime.logo) || undefined;
}

function animeTitle(anime: Anime, fallbackId: string): string {
	return (
		anime.titles?.display ||
		anime.titles?.portuguese ||
		anime.titles?.english ||
		anime.titles?.romaji ||
		anime.title ||
		`Anime #${fallbackId}`
	);
}

export function favoriteFromAnime(
	anime: Anime,
	fallbackId?: string,
): ProfileFavoriteItem {
	const id = String(anime.ids?.anilist || anime.id || fallbackId || "");
	return {
		id,
		title: animeTitle(anime, id),
		coverUrl: animeCoverUrl(anime),
		logo: animeLogo(anime),
	};
}

export function favoriteFromLibraryItem(
	item: LibraryAnime,
): ProfileFavoriteItem {
	return {
		id: String(item.anilistId),
		title: item.title,
		coverUrl: item.coverUrl || item.poster || undefined,
	};
}

export function useResolvedProfileFavorites(
	favoriteIds: string[],
	enabled = true,
) {
	const queryClient = useQueryClient();
	const refreshedSeedIds = useRef(new Set<string>());
	const libraryQuery = useLibraryAllEntries(enabled);
	const libraryItems = libraryQuery.data ?? [];

	const libraryById = useMemo(() => {
		const map = new Map<string, ProfileFavoriteItem>();
		for (const item of libraryItems) {
			const favorite = favoriteFromLibraryItem(item);
			map.set(favorite.id, favorite);
		}
		return map;
	}, [libraryItems]);

	const detailIds = useMemo(
		() => Array.from(new Set(favoriteIds.filter(Boolean))),
		[favoriteIds],
	);

	const detailQueries = useQueries({
		queries: detailIds.map((id) => ({
			queryKey: favoriteDetailsQueryKey(id),
			queryFn: () =>
				getAnimeDetailsFn({
					data: {
						id,
						source: "anilist",
						locale: FAVORITE_DETAILS_LOCALE,
					},
				}),
			// Search-seeded entries only carry cover/title. Treat them as stale so
			// the enriched details (with clear logo) are fetched right away.
			staleTime: (query: Query<AnimeDetailsResponse | null>) =>
				query.state.data?.source?.strategy === "search"
					? 0
					: FAVORITE_DETAILS_STALE_TIME_MS,
			gcTime: 1000 * 60 * 10,
			enabled: enabled && Boolean(id),
			retry: 1,
		})),
	});

	useEffect(() => {
		detailIds.forEach((id, index) => {
			const result = detailQueries[index];
			if (result?.data?.source?.strategy !== "search") return;
			if (result.isFetching) return;
			if (refreshedSeedIds.current.has(id)) return;
			refreshedSeedIds.current.add(id);
			void queryClient.invalidateQueries({
				queryKey: favoriteDetailsQueryKey(id),
				exact: true,
			});
		});
	}, [detailIds, detailQueries, queryClient]);

	const detailsById = new Map<string, ProfileFavoriteItem>();
	detailIds.forEach((id, index) => {
		const response = detailQueries[index]?.data;
		if (response?.data) {
			detailsById.set(id, favoriteFromAnime(response.data, id));
		}
	});

	const items = favoriteIds.map((id) => {
		const library = libraryById.get(id);
		const details = detailsById.get(id);
		if (library || details) {
			return {
				id,
				title: library?.title || details?.title || `Anime #${id}`,
				coverUrl: library?.coverUrl || details?.coverUrl,
				logo: details?.logo,
			};
		}
		return {
			id,
			title: `Anime #${id}`,
			coverUrl: undefined,
			logo: undefined,
		};
	});

	const detailsLoading = detailQueries.some((query) => query.isLoading);

	return {
		items,
		libraryItems,
		libraryById,
		loading: libraryQuery.isLoading || detailsLoading,
		detailsLoading,
	};
}
