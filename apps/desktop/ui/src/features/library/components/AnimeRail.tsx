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
	viewMode,
	hasMore,
	isLoadingMore,
	onLoadMore,
}: AnimeRailProps) {
	if (items.length === 0) {
		return <EmptyLibrary title={emptyTitle} copy={emptyCopy} />;
	}
	if (shouldVirtualizeLibraryItems(items.length)) {
		return (
			<VirtualizedCardRows
				items={items}
				viewMode={viewMode}
				getKey={(item) => item.anilistId}
				hasMore={hasMore}
				isLoadingMore={isLoadingMore}
				onLoadMore={onLoadMore}
				renderItem={(item, index) => (
					<LibraryAnimeCard
						key={item.anilistId}
						item={item}
						index={index}
						onRemove={onRemove}
						viewMode={viewMode}
					/>
				)}
			/>
		);
	}

	return (
		<div
			className={cn(
				viewMode === "grid" ? "waluna-content-card-grid" : "space-y-3",
			)}
		>
			{items.map((item, index) => (
				<LibraryAnimeCard
					key={item.anilistId}
					item={item}
					index={index}
					onRemove={onRemove}
					viewMode={viewMode}
				/>
			))}
		</div>
	);
}
