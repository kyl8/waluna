import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import type { LibraryAnime } from "@/server/library";
import type { useLibraryPage } from "../hooks/useLibraryPage";
import type { LibraryTab, ViewMode } from "../types/library.types";
import {
	clearLibraryLogoCache,
	LIBRARY_LOGO_SLIDE_MARGIN,
	LIBRARY_LOGO_WINDOW_SIZE,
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
	onTabChange: (tab: LibraryTab) => void;
	onViewModeChange: (view: ViewMode) => void;
}

export function DesktopLibraryScreen({
	activeTab,
	viewMode,
	library,
	onTabChange,
	onViewModeChange,
}: DesktopLibraryScreenProps) {
	const queryClient = useQueryClient();
	const [editingItem, setEditingItem] = useState<LibraryAnime | null>(null);
	const [transferOpen, setTransferOpen] = useState(false);
	const [logoWindowStart, setLogoWindowStart] = useState(0);

	// Reset sliding window when tab changes
	useEffect(() => {
		void activeTab;
		setLogoWindowStart(0);
	}, [activeTab]);

	// Keep only the active sliding window (18 logos) decoded in RAM
	useEffect(() => {
		const items = library.animeItems;
		if (items.length === 0) return;
		const maxStart = Math.max(0, items.length - LIBRARY_LOGO_WINDOW_SIZE);
		const safeStart = Math.min(logoWindowStart, maxStart);
		const windowIds = items
			.slice(safeStart, safeStart + LIBRARY_LOGO_WINDOW_SIZE)
			.map((entry) => entry.anilistId);
		return syncLibraryLogoWindow(queryClient, windowIds);
	}, [library.animeItems, logoWindowStart, queryClient]);

	// Free all preloaded logos and blob URLs when leaving the Library screen
	useEffect(() => {
		return () => {
			clearLibraryLogoCache();
		};
	}, []);

	const handleTouchLogoIndex = useCallback(
		(index: number) => {
			const total = library.animeItems.length;
			if (total <= LIBRARY_LOGO_WINDOW_SIZE || index < 0) return;
			setLogoWindowStart((currentStart) => {
				const windowEnd = currentStart + LIBRARY_LOGO_WINDOW_SIZE - 1;
				const nearEnd = index >= windowEnd - LIBRARY_LOGO_SLIDE_MARGIN;
				const beforeStart = index < currentStart;
				const beyondEnd = index > windowEnd;
				if (!nearEnd && !beforeStart && !beyondEnd) {
					return currentStart;
				}
				const maxStart = Math.max(0, total - LIBRARY_LOGO_WINDOW_SIZE);
				const nextStart = beforeStart
					? Math.max(0, index - (LIBRARY_LOGO_WINDOW_SIZE - 4))
					: Math.min(maxStart, Math.max(0, index - 2));
				return nextStart === currentStart ? currentStart : nextStart;
			});
		},
		[library.animeItems.length],
	);

	const handleEditItem = useCallback(
		(item: LibraryAnime) => {
			const idx = library.animeItems.findIndex(
				(candidate) => candidate.anilistId === item.anilistId,
			);
			if (idx >= 0) {
				handleTouchLogoIndex(idx);
			}
			setEditingItem(item);
		},
		[handleTouchLogoIndex, library.animeItems],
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
					stats={library.stats}
					isLoading={library.isLoading}
					onRemoveAnime={library.removeAnime}
					onRemoveHistory={library.removeHistoryEntry}
					onIncrement={library.incrementEpisode}
					onToggleFavorite={library.toggleFavorite}
					onEdit={handleEditItem}
					onCardFocusIndex={handleTouchLogoIndex}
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
				onClose={() => setTransferOpen(false)}
			/>
		</div>
	);
}
