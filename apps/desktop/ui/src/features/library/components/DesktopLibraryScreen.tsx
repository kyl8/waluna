import type { useLibraryPage } from "../hooks/useLibraryPage";
import type { LibraryTab, ViewMode } from "../types/library.types";
import { LibraryContent } from "./LibraryContent";
import { LibraryHero } from "./LibraryHero";
import { LibraryTabs } from "./LibraryTabs";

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
				/>
				<LibraryContent
					activeTab={activeTab}
					favoriteItems={library.favoriteItems}
					isLoading={library.isLoading}
					mergedHistoryItems={library.mergedHistoryItems}
					plannedItems={library.plannedItems}
					onRemove={library.removeAnime}
					hasMore={library.hasMore}
					isLoadingMore={library.isLoadingMore}
					onLoadMore={library.loadMore}
					viewMode={viewMode}
				/>
			</main>
		</div>
	);
}
