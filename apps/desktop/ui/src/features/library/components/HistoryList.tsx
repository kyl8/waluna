import { cn } from "@/lib/utils";
import { tabCopy } from "../constants/library.constants";
import type { HistoryCardItem, ViewMode } from "../types/library.types";
import { EmptyLibrary } from "./EmptyLibrary";
import { HistoryCard } from "./HistoryCard";
import {
	shouldVirtualizeLibraryItems,
	VirtualizedCardRows,
} from "./VirtualizedCardRows";

interface HistoryListProps {
	items: HistoryCardItem[];
	onRemove: (item: HistoryCardItem) => void;
	viewMode: ViewMode;
	hasMore?: boolean;
	isLoadingMore?: boolean;
	onLoadMore?: () => void;
}

export function HistoryList({
	items,
	onRemove,
	viewMode,
	hasMore,
	isLoadingMore,
	onLoadMore,
}: HistoryListProps) {
	if (items.length === 0) {
		return (
			<EmptyLibrary
				title={tabCopy.history.emptyTitle}
				copy={tabCopy.history.emptyCopy}
			/>
		);
	}
	if (shouldVirtualizeLibraryItems(items.length)) {
		return (
			<VirtualizedCardRows
				items={items}
				viewMode={viewMode}
				getKey={(item) =>
					"progress" in item
						? `continue-${item.anilistId}`
						: `history-${item.id}`
				}
				hasMore={hasMore}
				isLoadingMore={isLoadingMore}
				onLoadMore={onLoadMore}
				renderItem={(item, index) => (
					<HistoryCard
						key={
							"progress" in item
								? `continue-${item.anilistId}`
								: `history-${item.id}`
						}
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
				<HistoryCard
					key={
						"progress" in item
							? `continue-${item.anilistId}`
							: `history-${item.id}`
					}
					item={item}
					index={index}
					onRemove={onRemove}
					viewMode={viewMode}
				/>
			))}
		</div>
	);
}
