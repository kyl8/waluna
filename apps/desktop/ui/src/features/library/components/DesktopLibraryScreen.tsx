import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { LibraryAnime } from "@/server/library";
import type { useLibraryPage } from "../hooks/useLibraryPage";
import type { LibraryTab, ViewMode } from "../types/library.types";
import {
	clearLibraryLogoCache,
	LIBRARY_LOGO_SLIDE_MARGIN,
	LIBRARY_LOGO_WINDOW_SIZE,
	prefetchAnimeLogo,
	syncLibraryLogoWindow,
} from "../utils/logo-preload";
import { LibraryContent } from "./LibraryContent";
import { LibraryEntryEditorModal } from "./LibraryEntryEditorModal";
import { LibraryHero } from "./LibraryHero";
import { LibraryTabs } from "./LibraryTabs";
import { LibraryTransferModal } from "./LibraryTransferModal";

interface DesktopLibraryScreenProps {
	activeTab: LibraryTab;
	viewMode: ViewMode;
	library: ReturnType<typeof useLibraryPage>;
	initialTransferOpen?: boolean;
	onTransferClose?: () => void;
	onTabChange: (tab: LibraryTab) => void;
	onViewModeChange: (view: ViewMode) => void;
}

export function DesktopLibraryScreen({
	activeTab,
	viewMode,
	library,
	initialTransferOpen = false,
	onTransferClose,
	onTabChange,
	onViewModeChange,
}: DesktopLibraryScreenProps) {
	const queryClient = useQueryClient();
	const [editingItem, setEditingItem] = useState<LibraryAnime | null>(null);
	const [transferOpen, setTransferOpen] = useState(initialTransferOpen);
	const [focusIndex, setFocusIndex] = useState(0);

	useEffect(() => {
		if (initialTransferOpen) setTransferOpen(true);
	}, [initialTransferOpen]);

	useEffect(() => {
		setFocusIndex(0);
	}, [activeTab]);

	// Keep a sliding RAM window of decoded anime clear logos ready for instant Editor Modal opens
	const logoWindowIds = useMemo(() => {
		if (activeTab === "history" || library.animeItems.length === 0) return [];
		const total = library.animeItems.length;
		const start = Math.max(
			0,
			Math.min(
				focusIndex - LIBRARY_LOGO_SLIDE_MARGIN,
				total - LIBRARY_LOGO_WINDOW_SIZE,
			),
		);
		return library.animeItems
			.slice(start, start + LIBRARY_LOGO_WINDOW_SIZE)
			.map((entry) => entry.anilistId);
	}, [activeTab, focusIndex, library.animeItems]);

	useEffect(() => {
		if (logoWindowIds.length === 0) return;
		return syncLibraryLogoWindow(queryClient, logoWindowIds);
	}, [logoWindowIds, queryClient]);

	// Free any on-demand logos when leaving the Library screen
	useEffect(() => {
		return () => {
			clearLibraryLogoCache();
		};
	}, []);

	const handleCardFocusIndex = useCallback(
		(idx: number) => {
			setFocusIndex((prev) => (prev === idx ? prev : idx));
			const target = library.animeItems[idx];
			if (target?.anilistId) {
				void prefetchAnimeLogo(queryClient, target.anilistId);
			}
		},
		[library.animeItems, queryClient],
	);

	const handleEditItem = useCallback(
		(item: LibraryAnime) => {
			void prefetchAnimeLogo(queryClient, item.anilistId);
			setEditingItem(item);
		},
		[queryClient],
	);

	return (
		<div className="min-h-[calc(100dvh-var(--waluna-nav-space,5rem))] bg-zinc-950 pb-4 text-zinc-100">
			<LibraryHero
				activeCount={library.activeCount}
				activeTab={activeTab}
				activeTabCopy={library.activeTabCopy}
				heroGoesToWatch={library.heroGoesToWatch}
				heroItem={library.heroItem}
				heroPrimaryLabel={library.heroPrimaryLabel}
				heroWatchSearch={library.heroWatchSearch}
			/>

			<main className="waluna-page-gutter relative z-20 mx-auto max-w-[1920px] space-y-4 pt-3">
				<LibraryTabs
					activeTab={activeTab}
					counts={library.tabCounts}
					onTabChange={onTabChange}
					onViewModeChange={onViewModeChange}
					viewMode={viewMode}
					search={library.searchInput}
					onSearchChange={library.setSearchInput}
					sort={library.sort}
					onSortChange={library.setSort}
					onOpenTransfer={() => setTransferOpen(true)}
				/>
				<LibraryContent
					activeTab={activeTab}
					animeItems={library.animeItems}
					historyItems={library.historyItems}
					isLoading={library.isLoading}
					onRemoveAnime={
						activeTab === "continue"
							? library.dismissContinueWatching
							: library.removeAnime
					}
					onRemoveHistory={library.removeHistoryEntry}
					onIncrement={library.incrementEpisode}
					onToggleFavorite={library.toggleFavorite}
					onEdit={handleEditItem}
					onCardFocusIndex={handleCardFocusIndex}
					hasMore={library.hasMore}
					isLoadingMore={library.isLoadingMore}
					onLoadMore={library.loadMore}
					viewMode={viewMode}
				/>
			</main>

			<LibraryEntryEditorModal
				item={editingItem}
				isSaving={library.isSavingEdit}
				onClose={() => setEditingItem(null)}
				onSave={(payload) =>
					library.saveEntryEdit(payload, () => setEditingItem(null))
				}
				onRemove={library.removeAnime}
			/>

			<LibraryTransferModal
				open={transferOpen}
				hasItems={
					(library.stats?.totalAnime ?? 0) > 0 ||
					library.tabCounts.history > 0 ||
					library.animeItems.length > 0
				}
				onClose={() => {
					setTransferOpen(false);
					onTransferClose?.();
				}}
			/>
		</div>
	);
}
