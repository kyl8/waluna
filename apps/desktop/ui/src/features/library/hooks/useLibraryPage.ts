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
import type {
	LibraryAnime,
	LibraryHistoryEntry,
	LibrarySort,
	PatchLibraryAnimeInput,
} from "@/server/library";
import { tabCopy } from "../constants/library.constants";
import type { HistoryCardItem, LibraryTab } from "../types/library.types";
import {
	buildUndoPayload,
	buildWatchSearch,
	getHistoryHeroAction,
} from "../utils/library-utils";

export function useLibraryPage(activeTab: LibraryTab) {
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
				onSuccess: () =>
					toast.success("Removido de Continuar assistindo"),
				onError: () =>
					toast.error("Não foi possível remover de Continuar assistindo"),
			});
		},
		[dismissContinueMutate],
	);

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

	const removeHistoryEntry = useCallback(
		(entry: LibraryHistoryEntry) => {
			const numericId = entry.historyId ?? Number(entry.id);
			if (!Number.isFinite(numericId) || numericId <= 0) return;
			deleteHistoryMutate(numericId, {
				onSuccess: () => toast.success("Registro removido do histórico"),
				onError: () => toast.error("Não foi possível remover do histórico"),
			});
		},
		[deleteHistoryMutate],
	);

	const incrementEpisode = useCallback(
		(item: LibraryAnime) => {
			incrementMutate(item.anilistId, {
				onSuccess: (updated) => {
					const ep = updated.episodesWatched ?? 0;
					const msg =
						updated.status === "completed"
							? `${updated.title} marcado como completo!`
							: `${updated.title} · Ep. ${ep}`;
					toast.success(msg);
				},
				onError: () => toast.error("Não foi possível incrementar episódio"),
			});
		},
		[incrementMutate],
	);

	const toggleFavorite = useCallback(
		(item: LibraryAnime) => {
			const nextFav = !item.favorite;
			patchAnimeMutate(
				{ id: item.anilistId, favorite: nextFav },
				{
					onSuccess: () =>
						toast.success(
							nextFav ? "Adicionado aos favoritos" : "Removido dos favoritos",
						),
					onError: () => toast.error("Não foi possível atualizar favorito"),
				},
			);
		},
		[patchAnimeMutate],
	);

	const saveEntryEdit = useCallback(
		(payload: PatchLibraryAnimeInput, onDone?: () => void) => {
			patchAnimeMutate(payload, {
				onSuccess: () => {
					toast.success("Alterações salvas");
					onDone?.();
				},
				onError: () => toast.error("Não foi possível salvar alterações"),
			});
		},
		[patchAnimeMutate],
	);

	const activePageQuery = isHistoryTab ? historyPageQuery : animePageQuery;
	const heroItem = activeItems[0] ?? null;
	const activeTabCopy = tabCopy[activeTab];
	const heroGoesToWatch =
		(activeTab === "continue" ||
			activeTab === "watching" ||
			activeTab === "history") &&
		Boolean(heroItem?.sourceId?.trim());
	const heroPrimaryLabel = heroItem
		? heroGoesToWatch
			? getHistoryHeroAction(heroItem)
			: activeTabCopy.heroAction
		: "Explorar catálogo";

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
