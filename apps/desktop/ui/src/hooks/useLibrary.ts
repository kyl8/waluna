import {
	useInfiniteQuery,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import {
	deleteLibraryAnimeFn,
	getContinueWatchingFn,
	getLibraryAnimeFn,
	getLibraryCalendarStateFn,
	getLibraryCountsFn,
	getLibraryPageFn,
	type LibraryAnime,
	type LibraryCalendarRelease,
	type LibraryHistoryEntry,
	type LibraryPage,
	type LibraryPageCursor,
	type LibraryPageKind,
	type PatchLibraryAnimeInput,
	patchLibraryAnimeFn,
	type SaveLibraryProgressInput,
	saveLibraryProgressFn,
	type UpsertLibraryAnimeInput,
	upsertLibraryAnimeFn,
} from "@/server/library";

const LIBRARY_STALE_TIME = 1000 * 60 * 60;
const LIBRARY_GC_TIME = 1000 * 60 * 60 * 24;

const libraryKeys = {
	all: ["library"] as const,
	anime: (id: number | string | undefined) =>
		["library", "anime", String(id || "")] as const,
	continueWatching: ["library", "continue-watching"] as const,
	history: ["library", "history"] as const,
	favorites: ["library", "favorites"] as const,
	planned: ["library", "planned"] as const,
	page: (kind: LibraryPageKind, search: string) =>
		["library", "page", kind, search] as const,
	counts: ["library", "counts"] as const,
	calendarState: (key: string) => ["library", "calendar-state", key] as const,
};

const LIBRARY_PAGE_SIZE = 80;

export const libraryCountsQueryOptions = () => ({
	queryKey: libraryKeys.counts,
	queryFn: () => getLibraryCountsFn(),
	staleTime: LIBRARY_STALE_TIME,
	gcTime: LIBRARY_GC_TIME,
});

export function libraryPageQueryOptions<
	T extends LibraryAnime | LibraryHistoryEntry,
>(kind: LibraryPageKind, search = "") {
	return {
		queryKey: libraryKeys.page(kind, search),
		queryFn: async ({ pageParam }: { pageParam: unknown }) =>
			(await getLibraryPageFn({
				data: {
					kind,
					cursor: (pageParam as LibraryPageCursor | null) ?? null,
					limit: LIBRARY_PAGE_SIZE,
					search,
				},
			})) as LibraryPage<T>,
		initialPageParam: null as LibraryPageCursor | null,
		getNextPageParam: (lastPage: LibraryPage<T>) =>
			lastPage.nextCursor ?? undefined,
		staleTime: LIBRARY_STALE_TIME,
		gcTime: LIBRARY_GC_TIME,
	};
}

export function useLibraryPageWindow<
	T extends LibraryAnime | LibraryHistoryEntry,
>(kind: LibraryPageKind, search = "", enabled = true) {
	return useInfiniteQuery<LibraryPage<T>>({
		...libraryPageQueryOptions<T>(kind, search),
		enabled,
		placeholderData: (previousData) => previousData,
	});
}

export function useLibraryCounts() {
	return useQuery(libraryCountsQueryOptions());
}

export function useLibraryCalendarState(releases: LibraryCalendarRelease[]) {
	const key = releases
		.map((release) => `${release.anilistId}:${release.episodeNumber}`)
		.join("|");
	return useQuery({
		queryKey: libraryKeys.calendarState(key),
		queryFn: () => getLibraryCalendarStateFn({ data: releases }),
		enabled: releases.length > 0,
		staleTime: LIBRARY_STALE_TIME,
		gcTime: LIBRARY_GC_TIME,
	});
}

export function useLibraryAnime(
	id: number | string | undefined,
	enabled = true,
) {
	const numericId = Number(id);
	return useQuery<LibraryAnime | null>({
		queryKey: libraryKeys.anime(id),
		queryFn: () => getLibraryAnimeFn({ data: numericId }),
		enabled: enabled && Number.isFinite(numericId) && numericId > 0,
		staleTime: LIBRARY_STALE_TIME,
		gcTime: LIBRARY_GC_TIME,
		retry: false,
	});
}

export const continueWatchingQueryOptions = () => ({
	queryKey: libraryKeys.continueWatching,
	queryFn: () => getContinueWatchingFn(),
	staleTime: LIBRARY_STALE_TIME,
	gcTime: LIBRARY_GC_TIME,
});

export function useContinueWatching(enabled = true) {
	return useQuery({
		...continueWatchingQueryOptions(),
		enabled,
		refetchOnWindowFocus: false,
		placeholderData: (previousData) => previousData,
	});
}

function invalidateLibrary(
	queryClient: ReturnType<typeof useQueryClient>,
	id?: number | string,
) {
	queryClient.invalidateQueries({ queryKey: libraryKeys.all });
	queryClient.invalidateQueries({ queryKey: libraryKeys.continueWatching });
	queryClient.invalidateQueries({ queryKey: libraryKeys.history });
	queryClient.invalidateQueries({ queryKey: libraryKeys.favorites });
	queryClient.invalidateQueries({ queryKey: libraryKeys.planned });
	if (id !== undefined)
		queryClient.invalidateQueries({ queryKey: libraryKeys.anime(id) });
}

export function useUpsertLibraryAnime() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: UpsertLibraryAnimeInput) =>
			upsertLibraryAnimeFn({ data: payload }),
		onSuccess: (anime) => invalidateLibrary(queryClient, anime.anilistId),
	});
}

export function usePatchLibraryAnime() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: PatchLibraryAnimeInput) =>
			patchLibraryAnimeFn({ data: payload }),
		onSuccess: (anime) => invalidateLibrary(queryClient, anime.anilistId),
	});
}

export function useDeleteLibraryAnime() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (id: number) => deleteLibraryAnimeFn({ data: id }),
		onSuccess: (_deleted, id) => invalidateLibrary(queryClient, id),
	});
}

export function useSaveLibraryProgress() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: SaveLibraryProgressInput) =>
			saveLibraryProgressFn({ data: payload }),
		onSuccess: (anime) => invalidateLibrary(queryClient, anime.anilistId),
	});
}
