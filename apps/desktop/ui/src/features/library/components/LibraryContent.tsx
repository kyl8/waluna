import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { LibraryAnime, LibraryHistoryEntry } from "@/server/library";
import { getLibraryTabCopy } from "../constants/library.constants";
import type { LibraryTab, ViewMode } from "../types/library.types";
import { AnimeRail } from "./AnimeRail";
import { HistoryCard } from "./HistoryCard";
import { HistoryList } from "./HistoryList";
import { LibraryAnimeCard } from "./LibraryAnimeCard";

const LOADING_SLOTS = Array.from({ length: 12 }, (_, index) => index);

interface LibraryContentProps {
	activeTab: LibraryTab;
	animeItems: LibraryAnime[];
	historyItems: LibraryHistoryEntry[];
	isLoading: boolean;
	onRemoveAnime: (item: LibraryAnime) => void;
	onRemoveHistory: (item: LibraryHistoryEntry) => void;
	onIncrement: (item: LibraryAnime) => void;
	onToggleFavorite: (item: LibraryAnime) => void;
	onEdit: (item: LibraryAnime) => void;
	onCardFocusIndex?: (index: number) => void;
	viewMode: ViewMode;
	hasMore: boolean;
	isLoadingMore: boolean;
	onLoadMore: () => void;
}

export function LibraryContent({
	activeTab,
	animeItems,
	historyItems,
	isLoading,
	onRemoveAnime,
	onRemoveHistory,
	onIncrement,
	onToggleFavorite,
	onEdit,
	onCardFocusIndex,
	viewMode,
	hasMore,
	isLoadingMore,
	onLoadMore,
}: LibraryContentProps) {
	const { locale } = useI18n();
	if (isLoading) {
		return (
			<div
				className={cn(
					activeTab === "history"
						? "space-y-2.5"
						: viewMode === "grid"
							? "waluna-content-card-grid"
							: "space-y-2.5",
				)}
				aria-busy="true"
			>
				{LOADING_SLOTS.map((slot) =>
					activeTab === "history" ? (
						<HistoryCard key={slot} loading />
					) : (
						<LibraryAnimeCard key={slot} viewMode={viewMode} loading />
					),
				)}
			</div>
		);
	}

	if (activeTab === "history") {
		return (
			<div key="history">
				<HistoryList
					items={historyItems}
					onRemove={onRemoveHistory}
					hasMore={hasMore}
					isLoadingMore={isLoadingMore}
					onLoadMore={onLoadMore}
				/>
			</div>
		);
	}

	const copy = getLibraryTabCopy(activeTab, locale);
	return (
		<div key={`${activeTab}-${viewMode}`}>
			<AnimeRail
				items={animeItems}
				emptyTitle={copy.emptyTitle}
				emptyCopy={copy.emptyCopy}
				onRemove={onRemoveAnime}
				onIncrement={onIncrement}
				onToggleFavorite={onToggleFavorite}
				onEdit={onEdit}
				onCardFocusIndex={onCardFocusIndex}
				preferWatchLink={activeTab === "continue" || activeTab === "watching"}
				removeMode={activeTab === "continue" ? "dismiss-continue" : "delete"}
				viewMode={viewMode}
				hasMore={hasMore}
				isLoadingMore={isLoadingMore}
				onLoadMore={onLoadMore}
			/>
		</div>
	);
}
