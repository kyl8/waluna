import { useCallback, useDeferredValue, useMemo, useState } from "react";
import { toast } from "sonner";
import {
	useDeleteLibraryAnime,
	useDeleteLibraryHistoryEntry,
	useDismissContinueWatching,
	useIncrementLibraryEpisode,
	useLibraryCounts,
	useLibraryPageWindow,
	useLibraryStats,
	usePatchLibraryAnime,
	useUpsertLibraryAnime,
} from "@/hooks/useLibrary";
import { useI18n } from "@/lib/i18n";
import type {
	LibraryAnime,
	LibraryHistoryEntry,
	LibrarySort,
	PatchLibraryAnimeInput,
} from "@/server/library";
import { getLibraryTabCopy } from "../constants/library.constants";
import type { HistoryCardItem, LibraryTab } from "../types/library.types";
import {
	buildUndoPayload,
	buildWatchSearch,
	getHistoryHeroAction,
} from "../utils/library-utils";

export function useLibraryPage(activeTab: LibraryTab) {
	const { t, locale } = useI18n();
	const [searchInput, setSearchInput] = useState("");
	const deferredSearch = useDeferredValue(searchInput.trim());
	const [sort, setSort] = useState<LibrarySort>("recent");

	const countsQuery = useLibraryCounts();
	const statsQuery = useLibraryStats();

	const isHistoryTab = activeTab === "history";
	const animePageQuery = useLibraryPageWindow<LibraryAnime>(
		isHistoryTab ? "continue" : activeTab,
		deferredSearch,
		!isHistoryTab,
		sort,
	);
	const historyPageQuery = useLibraryPageWindow<LibraryHistoryEntry>(
		"history",
		deferredSearch,
		isHistoryTab,
		"recent",
	);

	const upsertAnime = useUpsertLibraryAnime();
	const patchAnime = usePatchLibraryAnime();
	const incrementEpisodeMutation = useIncrementLibraryEpisode();
	const deleteAnime = useDeleteLibraryAnime();
	const dismissContinue = useDismissContinueWatching();
	const deleteHistory = useDeleteLibraryHistoryEntry();

	const animeItems = useMemo(
		() => animePageQuery.data?.pages.flatMap((page) => page.items) ?? [],
		[animePageQuery.data],
	);
	const historyItems = useMemo(
		() => historyPageQuery.data?.pages.flatMap((page) => page.items) ?? [],
		[historyPageQuery.data],
	);

	const activeItems: HistoryCardItem[] = isHistoryTab
		? historyItems
		: animeItems;

	const deleteAnimeMutate = deleteAnime.mutate;
	const dismissContinueMutate = dismissContinue.mutate;
	const upsertAnimeMutate = upsertAnime.mutate;
	const patchAnimeMutate = patchAnime.mutate;
	const incrementMutate = incrementEpisodeMutation.mutate;
	const deleteHistoryMutate = deleteHistory.mutate;

	const dismissContinueWatching = useCallback(
		(item: LibraryAnime | HistoryCardItem) => {
			dismissContinueMutate(item.anilistId, {
				onSuccess: () => toast.success(t("library.toast.dismissedContinue")),
				onError: () => toast.error(t("library.toast.dismissContinueError")),
			});
		},
		[dismissContinueMutate, t],
	);

	const removeAnime = useCallback(
		(item: LibraryAnime | HistoryCardItem) => {
			const restorePayload = buildUndoPayload(item);
			deleteAnimeMutate(item.anilistId, {
				onSuccess: () =>
					toast.success(t("library.toast.removed"), {
						action: {
							label: t("library.toast.undo"),
							onClick: () => {
								upsertAnimeMutate(restorePayload, {
									onSuccess: () => toast.success(t("library.toast.restored")),
									onError: () => toast.error(t("library.toast.undoError")),
								});
							},
						},
					}),
				onError: () => toast.error(t("library.toast.removeError")),
			});
		},
		[deleteAnimeMutate, t, upsertAnimeMutate],
	);

	const removeHistoryEntry = useCallback(
		(entry: LibraryHistoryEntry) => {
			const numericId = entry.historyId ?? Number(entry.id);
			if (!Number.isFinite(numericId) || numericId <= 0) return;
			deleteHistoryMutate(numericId, {
				onSuccess: () => toast.success(t("library.toast.historyRemoved")),
				onError: () => toast.error(t("library.toast.historyRemoveError")),
			});
		},
		[deleteHistoryMutate, t],
	);

	const incrementEpisode = useCallback(
		(item: LibraryAnime) => {
			incrementMutate(item.anilistId, {
				onSuccess: (updated) => {
					const ep = updated.episodesWatched ?? 0;
					const msg =
						updated.status === "completed"
							? t("library.toast.completedAnime", { title: updated.title })
							: t("library.toast.incrementedEpisode", {
									title: updated.title,
									ep,
								});
					toast.success(msg);
				},
				onError: () => toast.error(t("library.toast.incrementError")),
			});
		},
		[incrementMutate, t],
	);

	const toggleFavorite = useCallback(
		(item: LibraryAnime) => {
			const nextFav = !item.favorite;
			patchAnimeMutate(
				{ id: item.anilistId, favorite: nextFav },
				{
					onSuccess: () =>
						toast.success(
							nextFav
								? t("library.toast.favoriteAdded")
								: t("library.toast.favoriteRemoved"),
						),
					onError: () => toast.error(t("library.toast.favoriteError")),
				},
			);
		},
		[patchAnimeMutate, t],
	);

	const saveEntryEdit = useCallback(
		(payload: PatchLibraryAnimeInput, onDone?: () => void) => {
			patchAnimeMutate(payload, {
				onSuccess: () => {
					toast.success(t("library.toast.saved"));
					onDone?.();
				},
				onError: () => toast.error(t("library.toast.saveError")),
			});
		},
		[patchAnimeMutate, t],
	);

	const activePageQuery = isHistoryTab ? historyPageQuery : animePageQuery;
	const heroItem = activeItems[0] ?? null;
	const activeTabCopy = useMemo(
		() => getLibraryTabCopy(activeTab, locale),
		[activeTab, locale],
	);
	const heroGoesToWatch =
		(activeTab === "continue" ||
			activeTab === "watching" ||
			activeTab === "history") &&
		Boolean(heroItem?.sourceId?.trim());
	const heroPrimaryLabel = heroItem
		? heroGoesToWatch
			? getHistoryHeroAction(heroItem, locale)
			: activeTabCopy.heroAction
		: t("library.action.exploreCatalog");

	const hasMore = Boolean(activePageQuery.hasNextPage);
	const isLoadingMore = activePageQuery.isFetchingNextPage;
	const fetchNextPage = activePageQuery.fetchNextPage;
	const loadMore = useCallback(() => {
		if (!hasMore || isLoadingMore) return;
		void fetchNextPage();
	}, [fetchNextPage, hasMore, isLoadingMore]);

	const counts = countsQuery.data;
	const tabCounts: Record<LibraryTab, number> = {
		continue: counts?.continueWatching ?? 0,
		watching: counts?.watching ?? 0,
		planned: counts?.planned ?? 0,
		completed: counts?.completed ?? 0,
		paused: counts?.paused ?? 0,
		dropped: counts?.dropped ?? 0,
		favorites: counts?.favorites ?? 0,
		history: counts?.history ?? 0,
	};

	const activeTotal =
		activePageQuery.data?.pages[0]?.total ?? tabCounts[activeTab];
	const knownEmptyTab =
		Boolean(counts) && !deferredSearch && tabCounts[activeTab] === 0;
	const resolvedHeroItem =
		knownEmptyTab || activePageQuery.isPlaceholderData || !activePageQuery.data
			? null
			: heroItem;

	return {
		activeItems: knownEmptyTab ? [] : activeItems,
		animeItems: knownEmptyTab && !isHistoryTab ? [] : animeItems,
		historyItems: knownEmptyTab && isHistoryTab ? [] : historyItems,
		activeCount: deferredSearch ? activeItems.length : activeTotal,
		activeTabCopy,
		heroGoesToWatch,
		heroItem: resolvedHeroItem,
		heroPrimaryLabel,
		heroWatchSearch: resolvedHeroItem
			? buildWatchSearch(resolvedHeroItem)
			: undefined,
		isLoading:
			countsQuery.isLoading || (!knownEmptyTab && activePageQuery.isLoading),
		isSavingEdit: patchAnime.isPending,
		hasMore,
		isLoadingMore,
		loadMore,
		dismissContinueWatching,
		removeAnime,
		removeHistoryEntry,
		incrementEpisode,
		toggleFavorite,
		saveEntryEdit,
		searchInput,
		setSearchInput,
		sort,
		setSort,
		stats: statsQuery.data,
		tabCounts,
	};
}
