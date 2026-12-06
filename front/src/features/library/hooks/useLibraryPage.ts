import { useCallback, useMemo } from "react";
import { toast } from "sonner";
import {
	useContinueWatching,
	useDeleteLibraryAnime,
	useLibraryCounts,
	useLibraryPageWindow,
	useUpsertLibraryAnime,
} from "@/hooks/useLibrary";
import type { LibraryAnime, LibraryHistoryEntry } from "@/server/library";
import { tabCopy } from "../constants/library.constants";
import type { HistoryCardItem, LibraryTab } from "../types/library.types";
import {
	buildUndoPayload,
	buildWatchSearch,
	getHistoryHeroAction,
	mergeHistoryItems,
} from "../utils/library-utils";

export function useLibraryPage(activeTab: LibraryTab) {
	const continueQuery = useContinueWatching(activeTab === "history");
	const countsQuery = useLibraryCounts();
	const favoritesQuery = useLibraryPageWindow<LibraryAnime>(
		"favorites",
		"",
		activeTab === "favorites",
	);
	const plannedQuery = useLibraryPageWindow<LibraryAnime>(
		"planned",
		"",
		activeTab === "planned",
	);
	const historyQuery = useLibraryPageWindow<LibraryHistoryEntry>(
		"history",
		"",
		activeTab === "history",
	);
	const upsertAnime = useUpsertLibraryAnime();
	const deleteAnime = useDeleteLibraryAnime();

	const continueItems = continueQuery.data ?? [];
	const favoriteItems = useMemo(
		() => favoritesQuery.data?.pages.flatMap((page) => page.items) ?? [],
		[favoritesQuery.data],
	);
	const plannedItems = useMemo(
		() => plannedQuery.data?.pages.flatMap((page) => page.items) ?? [],
		[plannedQuery.data],
	);
	const historyItems = useMemo(
		() => historyQuery.data?.pages.flatMap((page) => page.items) ?? [],
		[historyQuery.data],
	);
	const mergedHistoryItems = useMemo(
		() => mergeHistoryItems(continueItems, historyItems),
		[continueItems, historyItems],
	);

	const activeItems = useMemo(() => {
		if (activeTab === "favorites") return favoriteItems;
		if (activeTab === "planned") return plannedItems;
		return mergedHistoryItems;
	}, [activeTab, favoriteItems, mergedHistoryItems, plannedItems]);

	const deleteAnimeMutate = deleteAnime.mutate;
	const upsertAnimeMutate = upsertAnime.mutate;
	const removeAnime = useCallback(
		(item: LibraryAnime | HistoryCardItem) => {
			const restorePayload = buildUndoPayload(item);
			deleteAnimeMutate(item.anilistId, {
				onSuccess: () =>
					toast.success("Removido da biblioteca", {
						action: {
							label: "Desfazer",
							onClick: () => {
								upsertAnimeMutate(restorePayload, {
									onSuccess: () => toast.success("Item restaurado"),
									onError: () => toast.error("Não foi possível desfazer"),
								});
							},
						},
					}),
				onError: () => toast.error("Não foi possível remover"),
			});
		},
		[deleteAnimeMutate, upsertAnimeMutate],
	);

	const heroItem = activeItems[0] ?? null;
	const activeTabCopy = tabCopy[activeTab];
	const heroPrimaryLabel = heroItem
		? activeTab === "history"
			? getHistoryHeroAction(heroItem)
			: activeTabCopy.heroAction
		: "Explorar catálogo";
	const activePageQuery =
		activeTab === "favorites"
			? favoritesQuery
			: activeTab === "planned"
				? plannedQuery
				: historyQuery;
	const hasMore = Boolean(activePageQuery.hasNextPage);
	const isLoadingMore = activePageQuery.isFetchingNextPage;
	const fetchNextPage = activePageQuery.fetchNextPage;
	const loadMore = useCallback(() => {
		if (!hasMore || isLoadingMore) return;
		void fetchNextPage();
	}, [fetchNextPage, hasMore, isLoadingMore]);

	return {
		activeItems,
		activeCount: activeItems.length,
		activeTabCopy,
		continueItems,
		favoriteItems,
		heroGoesToWatch:
			activeTab === "history" && Boolean(heroItem?.sourceId?.trim()),
		heroItem,
		heroPrimaryLabel,
		heroWatchSearch: heroItem ? buildWatchSearch(heroItem) : undefined,
		isLoading:
			continueQuery.isLoading ||
			countsQuery.isLoading ||
			activePageQuery.isLoading,
		mergedHistoryItems,
		hasMore,
		isLoadingMore,
		loadMore,
		plannedItems,
		removeAnime,
		tabCounts: {
			favorites: countsQuery.data?.favorites ?? favoriteItems.length,
			planned: countsQuery.data?.planned ?? plannedItems.length,
			history: countsQuery.data?.history ?? mergedHistoryItems.length,
		} satisfies Record<LibraryTab, number>,
	};
}
