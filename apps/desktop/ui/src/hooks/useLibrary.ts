import {
	useInfiniteQuery,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { clearLibraryLogoCache } from "@/features/library/utils/logo-preload";
import {
	clearLibraryFn,
	deleteLibraryAnimeFn,
	deleteLibraryHistoryEntryFn,
	dismissContinueWatchingFn,
	getContinueWatchingFn,
	getLibraryAnimeFn,
	getLibraryBackupConfigFn,
	getLibraryCalendarStateFn,
	getLibraryCountsFn,
	getLibraryPageFn,
	getLibraryStatsFn,
	type ImportAnilistInput,
	type ImportFileInput,
	importAnilistLibraryFn,
	importLibraryFileFn,
	incrementLibraryEpisodeFn,
	type LibraryAnime,
	type LibraryCalendarRelease,
	type LibraryHistoryEntry,
	type LibraryPage,
	type LibraryPageCursor,
	type LibraryPageKind,
	type LibrarySort,
	type PatchLibraryAnimeInput,
	patchLibraryAnimeFn,
	previewAnilistLibraryFn,
	runLibraryBackupFn,
	type SaveLibraryProgressInput,
	saveLibraryProgressFn,
	type UpdateBackupConfigInput,
	type UpsertLibraryAnimeInput,
	updateLibraryBackupConfigFn,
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
	page: (kind: LibraryPageKind, search: string, sort: LibrarySort) =>
		["library", "page", kind, search, sort] as const,
	counts: ["library", "counts"] as const,
	stats: ["library", "stats"] as const,
	backupConfig: ["library", "backup-config"] as const,
	calendarState: (key: string) => ["library", "calendar-state", key] as const,
};

const LIBRARY_PAGE_SIZE = 80;

export const libraryCountsQueryOptions = () => ({
	queryKey: libraryKeys.counts,
	queryFn: () => getLibraryCountsFn(),
	staleTime: LIBRARY_STALE_TIME,
	gcTime: LIBRARY_GC_TIME,
});

export const libraryStatsQueryOptions = () => ({
	queryKey: libraryKeys.stats,
	queryFn: () => getLibraryStatsFn(),
	staleTime: LIBRARY_STALE_TIME,
	gcTime: LIBRARY_GC_TIME,
});

export function libraryPageQueryOptions<
	T extends LibraryAnime | LibraryHistoryEntry,
>(kind: LibraryPageKind, search = "", sort: LibrarySort = "recent") {
	return {
		queryKey: libraryKeys.page(kind, search, sort),
		queryFn: async ({ pageParam }: { pageParam: unknown }) =>
			(await getLibraryPageFn({
				data: {
					kind,
					cursor: (pageParam as LibraryPageCursor | null) ?? null,
					limit: LIBRARY_PAGE_SIZE,
					search,
					sort,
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
>(
	kind: LibraryPageKind,
	search = "",
	enabled = true,
	sort: LibrarySort = "recent",
) {
	return useInfiniteQuery<LibraryPage<T>>({
		...libraryPageQueryOptions<T>(kind, search, sort),
		enabled,
		// Keep previous rows only while refining search/sort on the SAME tab;
		// never leak another tab's cached items across tab switches.
		placeholderData: (previousData, previousQuery) =>
			previousQuery?.queryKey?.[2] === kind ? previousData : undefined,
	});
}

export function useLibraryCounts() {
	return useQuery(libraryCountsQueryOptions());
}

export function useLibraryStats() {
	return useQuery(libraryStatsQueryOptions());
}

export function useLibraryCalendarState(releases: LibraryCalendarRelease[]) {
	const uniqueIds = Array.from(
		new Set(
			releases
				.map((release) => release.anilistId)
				.filter((id) => Number.isFinite(id) && id > 0),
		),
	).sort((a, b) => a - b);
	const key = uniqueIds.join(",");
	return useQuery({
		queryKey: libraryKeys.calendarState(key),
		queryFn: () =>
			getLibraryCalendarStateFn({
				data: uniqueIds.map((anilistId) => ({ anilistId, episodeNumber: 1 })),
			}),
		enabled: uniqueIds.length > 0,
		staleTime: LIBRARY_STALE_TIME,
		gcTime: LIBRARY_GC_TIME,
	});
}

export function useLibraryAllEntries(enabled = true) {
	return useQuery<LibraryAnime[]>({
		queryKey: ["library", "all-entries"] as const,
		queryFn: async () => {
			const page = (await getLibraryPageFn({
				data: { kind: "all", limit: 500, sort: "recent" },
			})) as LibraryPage<LibraryAnime>;
			return page.items ?? [];
		},
		enabled,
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
	// Drop stale inactive tab pages immediately so switching tabs never flashes deleted/moved items.
	queryClient.removeQueries({
		queryKey: ["library", "page"],
		type: "inactive",
	});
	queryClient.invalidateQueries({ queryKey: libraryKeys.all });
	queryClient.invalidateQueries({ queryKey: libraryKeys.continueWatching });
	queryClient.invalidateQueries({ queryKey: libraryKeys.history });
	queryClient.invalidateQueries({ queryKey: libraryKeys.favorites });
	queryClient.invalidateQueries({ queryKey: libraryKeys.planned });
	queryClient.invalidateQueries({ queryKey: libraryKeys.counts });
	queryClient.invalidateQueries({ queryKey: libraryKeys.stats });
	queryClient.invalidateQueries({ queryKey: ["profiles"] });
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

export function useIncrementLibraryEpisode() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (id: number) => incrementLibraryEpisodeFn({ data: id }),
		onSuccess: (anime) => invalidateLibrary(queryClient, anime.anilistId),
	});
}

export function useDismissContinueWatching() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (id: number) => dismissContinueWatchingFn({ data: id }),
		onSuccess: (_dismissed, id) => invalidateLibrary(queryClient, id),
	});
}

export function useDeleteLibraryAnime() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (id: number) => deleteLibraryAnimeFn({ data: id }),
		onSuccess: (_deleted, id) => invalidateLibrary(queryClient, id),
	});
}

export function useDeleteLibraryHistoryEntry() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (historyId: number) =>
			deleteLibraryHistoryEntryFn({ data: historyId }),
		onSuccess: () => invalidateLibrary(queryClient),
	});
}

export function useSaveLibraryProgress() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: SaveLibraryProgressInput) =>
			saveLibraryProgressFn({ data: payload }),
		onSuccess: (res) =>
			invalidateLibrary(queryClient, res.entry?.anilistId ?? res.data?.anilistId),
	});
}

export function usePreviewAnilistLibrary() {
	return useMutation({
		mutationFn: (username: string) =>
			previewAnilistLibraryFn({ data: username }),
	});
}

export function useImportAnilistLibrary() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: ImportAnilistInput) =>
			importAnilistLibraryFn({ data: payload }),
		onSuccess: () => invalidateLibrary(queryClient),
	});
}

export function useClearLibrary() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: () => clearLibraryFn(),
		onSuccess: () => {
			clearLibraryLogoCache();
			void queryClient.cancelQueries({ queryKey: libraryKeys.all });
			// Wipe every cached tab page (including prefetched inactive tabs like planned/history)
			// so switching tabs immediately shows the empty state with zero stale glimpse.
			queryClient.removeQueries({ queryKey: libraryKeys.all });
			queryClient.setQueryData(libraryKeys.counts, {
				continueWatching: 0,
				watching: 0,
				planned: 0,
				completed: 0,
				paused: 0,
				dropped: 0,
				favorites: 0,
				history: 0,
			});
			queryClient.setQueryData(libraryKeys.continueWatching, []);
			invalidateLibrary(queryClient);
		},
	});
}

export function useImportLibraryFile() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: ImportFileInput) =>
			importLibraryFileFn({ data: payload }),
		onSuccess: () => invalidateLibrary(queryClient),
	});
}

export function useLibraryBackupConfig(enabled = true) {
	return useQuery({
		queryKey: libraryKeys.backupConfig,
		queryFn: () => getLibraryBackupConfigFn(),
		enabled,
		staleTime: 1000 * 60,
	});
}

export function useUpdateLibraryBackupConfig() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: UpdateBackupConfigInput) =>
			updateLibraryBackupConfigFn({ data: payload }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: libraryKeys.backupConfig });
		},
	});
}

export function useRunLibraryBackup() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: () => runLibraryBackupFn(),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: libraryKeys.backupConfig });
		},
	});
}
