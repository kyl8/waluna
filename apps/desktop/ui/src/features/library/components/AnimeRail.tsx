import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { LibraryAnime } from "@/server/library";
import type { ViewMode } from "../types/library.types";
import { EmptyLibrary } from "./EmptyLibrary";
import { LibraryAnimeCard } from "./LibraryAnimeCard";
import {
	shouldVirtualizeLibraryItems,
	VirtualizedCardRows,
} from "./VirtualizedCardRows";

interface AnimeRailProps {
	items: LibraryAnime[];
	emptyTitle: string;
	emptyCopy: string;
	onRemove: (item: LibraryAnime) => void;
	onIncrement?: (item: LibraryAnime) => void;
	onToggleFavorite?: (item: LibraryAnime) => void;
	onEdit?: (item: LibraryAnime) => void;
	onCardFocusIndex?: (index: number) => void;
	preferWatchLink?: boolean;
	removeMode?: "delete" | "dismiss-continue";
	viewMode: ViewMode;
	hasMore?: boolean;
	isLoadingMore?: boolean;
	onLoadMore?: () => void;
}

export function AnimeRail({
	items,
	emptyTitle,
	emptyCopy,
	onRemove,
	onIncrement,
	onToggleFavorite,
	onEdit,
	onCardFocusIndex,
	preferWatchLink = false,
	removeMode = "delete",
	viewMode,
	hasMore,
	isLoadingMore,
	onLoadMore,
}: AnimeRailProps) {
	const { t } = useI18n();
	if (items.length === 0) {
		return <EmptyLibrary title={emptyTitle} copy={emptyCopy} />;
	}
	if (shouldVirtualizeLibraryItems(items.length)) {
		return (
			<VirtualizedCardRows
				items={items}
				viewMode={viewMode}
				getKey={(item) => item.entryId ?? item.anilistId}
				hasMore={hasMore}
				isLoadingMore={isLoadingMore}
				onLoadMore={onLoadMore}
				renderItem={(item, index) => (
					<LibraryAnimeCard
						key={item.entryId ?? item.anilistId}
						item={item}
						index={index}
						onRemove={onRemove}
						onIncrement={onIncrement}
						onToggleFavorite={onToggleFavorite}
						onEdit={onEdit}
						onFocusIndex={onCardFocusIndex}
						preferWatchLink={preferWatchLink}
						removeMode={removeMode}
						viewMode={viewMode}
					/>
				)}
			/>
		);
	}

	return (
		<div className="space-y-4">
			<div
				className={cn(
					viewMode === "grid" ? "waluna-content-card-grid" : "space-y-2.5",
				)}
			>
				{items.map((item, index) => (
					<LibraryAnimeCard
						key={item.entryId ?? item.anilistId}
						item={item}
						index={index}
						onRemove={onRemove}
						onIncrement={onIncrement}
						onToggleFavorite={onToggleFavorite}
						onEdit={onEdit}
						onFocusIndex={onCardFocusIndex}
						preferWatchLink={preferWatchLink}
						removeMode={removeMode}
						viewMode={viewMode}
					/>
				))}
			</div>
			{hasMore && onLoadMore && (
				<div className="flex justify-center pt-2">
					<button
						type="button"
						onClick={onLoadMore}
						disabled={isLoadingMore}
						className="rounded-lg bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-50"
					>
						{isLoadingMore
							? t("library.loadMore.loading")
							: t("library.loadMore.action")}
					</button>
				</div>
			)}
		</div>
	);
}
