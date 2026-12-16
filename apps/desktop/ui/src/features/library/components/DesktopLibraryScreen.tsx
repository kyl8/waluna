import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { LibraryAnime } from "@/server/library";
import type { useLibraryPage } from "../hooks/useLibraryPage";
import type { LibraryTab, ViewMode } from "../types/library.types";
import { preloadLibraryLogos } from "../utils/logo-preload";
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

	useEffect(() => {
		if (library.animeItems.length === 0) return;
		return preloadLibraryLogos(
			queryClient,
			library.animeItems.slice(0, 24).map((entry) => entry.anilistId),
		);
	}, [library.animeItems, queryClient]);

	return (
		<div className="min-h-dvh bg-zinc-950 pb-8 text-zinc-100">
			<LibraryHero
				activeCount={library.activeCount}
				activeTab={activeTab}
				activeTabCopy={library.activeTabCopy}
				heroGoesToWatch={library.heroGoesToWatch}
				heroItem={library.heroItem}
				heroPrimaryLabel={library.heroPrimaryLabel}
				heroWatchSearch={library.heroWatchSearch}
			/>

			<main className="waluna-page-gutter relative z-20 mx-auto max-w-[1920px] space-y-6 pt-5">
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
					onEdit={setEditingItem}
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
				onClose={() => setTransferOpen(false)}
			/>
		</div>
	);
}
