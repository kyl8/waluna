import { cn } from "@/lib/utils";
import type { LibraryAnime } from "@/server/library";
import { tabCopy } from "../constants/library.constants";
import type {
	HistoryCardItem,
	LibraryTab,
	ViewMode,
} from "../types/library.types";
import { AnimeRail } from "./AnimeRail";
import { HistoryCard } from "./HistoryCard";
import { HistoryList } from "./HistoryList";
import { LibraryAnimeCard } from "./LibraryAnimeCard";

const LOADING_SLOTS = Array.from({ length: 12 }, (_, index) => index);

interface LibraryContentProps {
	activeTab: LibraryTab;
	favoriteItems: LibraryAnime[];
	isLoading: boolean;
	mergedHistoryItems: HistoryCardItem[];
	plannedItems: LibraryAnime[];
	onRemove: (item: LibraryAnime | HistoryCardItem) => void;
	viewMode: ViewMode;
	hasMore: boolean;
	isLoadingMore: boolean;
	onLoadMore: () => void;
}

export function LibraryContent({
	activeTab,
	favoriteItems,
	isLoading,
	mergedHistoryItems,
	plannedItems,
	onRemove,
	viewMode,
	hasMore,
	isLoadingMore,
	onLoadMore,
}: LibraryContentProps) {
	if (isLoading) {
		return (
			<div
				className={cn(
					viewMode === "grid" ? "waluna-content-card-grid" : "space-y-3",
				)}
				aria-busy="true"
			>
				{LOADING_SLOTS.map((slot) =>
					activeTab === "history" ? (
						<HistoryCard key={slot} viewMode={viewMode} loading />
					) : (
						<LibraryAnimeCard key={slot} viewMode={viewMode} loading />
					),
				)}
			</div>
		);
	}

	return (
		<div
			key={`${activeTab}-${viewMode}`}
			className="library-reveal library-delay-2"
		>
			{activeTab === "favorites" && (
				<AnimeRail
					items={favoriteItems}
					emptyTitle={tabCopy.favorites.emptyTitle}
					emptyCopy={tabCopy.favorites.emptyCopy}
					onRemove={onRemove}
					viewMode={viewMode}
					hasMore={hasMore}
					isLoadingMore={isLoadingMore}
					onLoadMore={onLoadMore}
				/>
			)}
			{activeTab === "planned" && (
				<AnimeRail
					items={plannedItems}
					emptyTitle={tabCopy.planned.emptyTitle}
					emptyCopy={tabCopy.planned.emptyCopy}
					onRemove={onRemove}
					viewMode={viewMode}
					hasMore={hasMore}
					isLoadingMore={isLoadingMore}
					onLoadMore={onLoadMore}
				/>
			)}
			{activeTab === "history" && (
				<HistoryList
					items={mergedHistoryItems}
					onRemove={onRemove}
					viewMode={viewMode}
					hasMore={hasMore}
					isLoadingMore={isLoadingMore}
					onLoadMore={onLoadMore}
				/>
			)}
		</div>
	);
}
