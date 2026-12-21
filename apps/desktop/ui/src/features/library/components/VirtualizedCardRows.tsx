import { useWindowVirtualizer } from "@tanstack/react-virtual";
import type { CSSProperties, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import type { ViewMode } from "../types/library.types";

const GRID_MIN_WIDTH_PX = 152;
const GRID_GAP_PX = 12;
export const LIBRARY_VIRTUALIZATION_THRESHOLD = 60;

interface VirtualizedCardRowsProps<T> {
	items: T[];
	viewMode: ViewMode;
	getKey: (item: T) => string | number;
	renderItem: (item: T, index: number) => ReactNode;
	hasMore?: boolean;
	isLoadingMore?: boolean;
	onLoadMore?: () => void;
}

export function shouldVirtualizeLibraryItems(itemCount: number) {
	return itemCount > LIBRARY_VIRTUALIZATION_THRESHOLD;
}

export function getLibraryColumnCount(width: number, viewMode: ViewMode) {
	if (viewMode === "list") return 1;
	return Math.max(
		1,
		Math.floor(
			(Math.max(0, width) + GRID_GAP_PX) / (GRID_MIN_WIDTH_PX + GRID_GAP_PX),
		),
	);
}

export function VirtualizedCardRows<T>({
	items,
	viewMode,
	getKey,
	renderItem,
	hasMore = false,
	isLoadingMore = false,
	onLoadMore,
}: VirtualizedCardRowsProps<T>) {
	const containerRef = useRef<HTMLDivElement>(null);
	const [layout, setLayout] = useState(() => ({
		columns: getLibraryColumnCount(
			typeof window === "undefined" ? 1280 : window.innerWidth,
			viewMode,
		),
		scrollMargin: 0,
	}));

	useEffect(() => {
		const container = containerRef.current;
		if (!container) return;

		const update = () => {
			const rect = container.getBoundingClientRect();
			const width = rect.width;
			const next = {
				columns: getLibraryColumnCount(width, viewMode),
				scrollMargin: rect.top + window.scrollY,
			};
			setLayout((current) =>
				current.columns === next.columns &&
				Math.abs(current.scrollMargin - next.scrollMargin) < 1
					? current
					: next,
			);
		};

		update();
		const observer =
			typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
		observer?.observe(container);
		window.addEventListener("resize", update, { passive: true });
		return () => {
			observer?.disconnect();
			window.removeEventListener("resize", update);
		};
	}, [viewMode]);

	const rowCount = Math.ceil(items.length / layout.columns);
	const virtualizer = useWindowVirtualizer({
		count: rowCount,
		estimateSize: () => (viewMode === "grid" ? 330 : 124),
		getItemKey: (rowIndex) => {
			const item = items[rowIndex * layout.columns];
			return item ? `${viewMode}:${getKey(item)}` : `${viewMode}:${rowIndex}`;
		},
		overscan: 3,
		scrollMargin: layout.scrollMargin,
	});

	const rowStyle: CSSProperties =
		viewMode === "grid"
			? {
					columnGap: GRID_GAP_PX,
					gridTemplateColumns: `repeat(${layout.columns}, minmax(0, 1fr))`,
				}
			: { gridTemplateColumns: "minmax(0, 1fr)" };
	const virtualRows = virtualizer.getVirtualItems();
	const lastVirtualRow = virtualRows[virtualRows.length - 1];

	useEffect(() => {
		if (
			!hasMore ||
			isLoadingMore ||
			!onLoadMore ||
			!lastVirtualRow ||
			lastVirtualRow.index < rowCount - 3
		) {
			return;
		}
		onLoadMore();
	}, [hasMore, isLoadingMore, lastVirtualRow, onLoadMore, rowCount]);

	return (
		<div
			ref={containerRef}
			data-virtualized-library="true"
			style={{
				height: `${virtualizer.getTotalSize()}px`,
				position: "relative",
				width: "100%",
			}}
		>
			{virtualRows.map((virtualRow) => {
				const start = virtualRow.index * layout.columns;
				const rowItems = items.slice(start, start + layout.columns);
				return (
					<div
						key={virtualRow.key}
						ref={virtualizer.measureElement}
						data-index={virtualRow.index}
						className="absolute left-0 top-0 grid w-full pb-3 will-change-transform"
						style={{
							...rowStyle,
							transform: `translate3d(0, ${Math.round(virtualRow.start - layout.scrollMargin)}px, 0)`,
						}}
					>
						{rowItems.map((item, itemOffset) =>
							renderItem(item, start + itemOffset),
						)}
					</div>
				);
			})}
		</div>
	);
}
