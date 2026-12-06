import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { Loader2 } from "lucide-react";
import {
	type CSSProperties,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	type MoreLikeThisItem,
	useMoreLikeThisInfinite,
} from "@/hooks/useMoreLikeThis";
import { EmptyState } from "./EmptyState";
import { MoreLikeThisCard } from "./MoreLikeThisCard";

const PAGE_SIZE = 18;
const INITIAL_SKELETON_SLOTS = Array.from(
	{ length: 12 },
	(_, index) => `initial-${index}`,
);
const NEXT_PAGE_SKELETON_SLOTS = Array.from(
	{ length: 6 },
	(_, index) => `next-${index}`,
);
const VIRTUALIZATION_THRESHOLD = 48;
const ROW_CLASS = "flex flex-wrap justify-center gap-x-5 gap-y-7";
const SLOT_CLASS =
	"min-w-0 flex-none w-[calc((100%+1.25rem)/var(--similar-columns)-1.25rem)]";
const SKELETON_GRID_CLASS =
	"grid grid-cols-[repeat(var(--similar-columns),minmax(0,1fr))] gap-x-5 gap-y-7";

export function getSimilarColumns(contentWidth: number) {
	const posterWidth = 150;
	const gap = 20;
	return Math.max(
		2,
		Math.min(6, Math.floor((contentWidth + gap) / (posterWidth + gap))),
	);
}

export function groupSimilarTitles<T>(items: readonly T[], columns: number) {
	const rows: T[][] = [];
	for (let start = 0; start < items.length; ) {
		const remaining = items.length - start;
		const size =
			remaining === columns + 1 && columns > 2 ? columns - 1 : columns;
		rows.push(items.slice(start, start + size));
		start += size;
	}
	return rows;
}

function VirtualizedMoreLikeThisGrid({
	rows,
	hasMore,
	isFetchingNextPage,
	onLoadMore,
}: {
	rows: MoreLikeThisItem[][];
	hasMore: boolean;
	isFetchingNextPage: boolean;
	onLoadMore: () => void;
}) {
	const containerRef = useRef<HTMLDivElement>(null);
	const [scrollMargin, setScrollMargin] = useState(0);

	useEffect(() => {
		const container = containerRef.current;
		if (!container) return;

		const update = () => {
			const rect = container.getBoundingClientRect();
			const next = rect.top + window.scrollY;
			setScrollMargin((current) =>
				Math.abs(current - next) < 1 ? current : next,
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
	}, []);

	const rowCount = rows.length;
	const virtualizer = useWindowVirtualizer({
		count: rowCount,
		estimateSize: () => 332,
		getItemKey: (rowIndex) => {
			const first = rows[rowIndex]?.[0];
			return first ? `mlt-row:${first.id}` : `mlt-row:${rowIndex}`;
		},
		overscan: 3,
		scrollMargin,
	});
	const virtualRows = virtualizer.getVirtualItems();
	const lastVirtualRow = virtualRows[virtualRows.length - 1];

	useEffect(() => {
		if (
			!hasMore ||
			isFetchingNextPage ||
			!lastVirtualRow ||
			lastVirtualRow.index < rowCount - 2
		) {
			return;
		}
		onLoadMore();
	}, [hasMore, isFetchingNextPage, lastVirtualRow, onLoadMore, rowCount]);

	return (
		<div
			ref={containerRef}
			data-virtualized-recommendations="true"
			style={{
				height: `${virtualizer.getTotalSize()}px`,
				position: "relative",
				width: "100%",
			}}
		>
			{virtualRows.map((virtualRow) => {
				const rowItems = rows[virtualRow.index];
				return (
					<div
						key={virtualRow.key}
						ref={virtualizer.measureElement}
						data-index={virtualRow.index}
						className={`absolute left-0 top-0 w-full pb-6 ${ROW_CLASS}`}
						style={{
							transform: `translateY(${virtualRow.start - scrollMargin}px)`,
						}}
					>
						{rowItems.map((item) => (
							<div key={item.id} className={SLOT_CLASS}>
								<MoreLikeThisCard item={item} fluid />
							</div>
						))}
					</div>
				);
			})}
		</div>
	);
}

export function MoreLikeThisSection({ animeId }: { animeId: string | number }) {
	const headingId = useId();
	const sectionRef = useRef<HTMLElement>(null);
	const sentinelRef = useRef<HTMLDivElement>(null);
	const [columns, setColumns] = useState(6);
	const {
		items,
		hasMore,
		isLoading,
		isFetchingNextPage,
		isError,
		fetchNextPage,
		refetch,
	} = useMoreLikeThisInfinite(animeId, PAGE_SIZE);
	const hasSection = isLoading || isError || items.length > 0;
	const rows = useMemo(
		() => groupSimilarTitles(items, columns),
		[items, columns],
	);

	useEffect(() => {
		if (!hasSection) return;
		const section = sectionRef.current;
		if (!section) return;
		const update = () => {
			const width = section.clientWidth;
			setColumns(getSimilarColumns(width || window.innerWidth));
		};
		update();
		const observer =
			typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
		observer?.observe(section);
		window.addEventListener("resize", update);
		return () => {
			observer?.disconnect();
			window.removeEventListener("resize", update);
		};
	}, [hasSection]);

	useEffect(() => {
		const target = sentinelRef.current;
		if (!target || !hasMore || isLoading || isFetchingNextPage) return;
		if (typeof IntersectionObserver === "undefined") return;

		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) {
					void fetchNextPage();
				}
			},
			{ rootMargin: "420px 0px" },
		);
		observer.observe(target);
		return () => observer.disconnect();
	}, [fetchNextPage, hasMore, isFetchingNextPage, isLoading]);

	if (!hasSection) {
		return (
			<div className="mx-auto w-full max-w-5xl">
				<EmptyState type="Recommendations" />
			</div>
		);
	}

	const useVirtualizedGrid = items.length > VIRTUALIZATION_THRESHOLD;

	return (
		<section
			ref={sectionRef}
			className="animate-in fade-in slide-in-from-bottom-4 mx-auto w-full max-w-6xl space-y-7 pb-16 duration-500"
			style={{ "--similar-columns": columns } as CSSProperties}
			aria-labelledby={headingId}
			aria-busy={isLoading || isFetchingNextPage || undefined}
		>
			<h4
				id={headingId}
				className="text-center text-xl font-semibold tracking-tight text-foreground"
			>
				Títulos similares
			</h4>

			{isError && items.length === 0 ? (
				<div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-white/[0.02] px-6 py-10 text-center">
					<p className="text-sm text-zinc-400">
						Não foi possível carregar títulos similares agora.
					</p>
					<button
						type="button"
						onClick={() => void refetch()}
						className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/10"
					>
						Tentar novamente
					</button>
				</div>
			) : isLoading ? (
				<div className={SKELETON_GRID_CLASS}>
					{INITIAL_SKELETON_SLOTS.map((slot) => (
						<MoreLikeThisCard key={slot} loading fluid />
					))}
				</div>
			) : useVirtualizedGrid ? (
				<VirtualizedMoreLikeThisGrid
					rows={rows}
					hasMore={hasMore}
					isFetchingNextPage={isFetchingNextPage}
					onLoadMore={() => void fetchNextPage()}
				/>
			) : (
				<div className="space-y-7">
					{rows.map((row) => (
						<div key={row[0].id} className={ROW_CLASS}>
							{row.map((item) => (
								<div key={item.id} className={SLOT_CLASS}>
									<MoreLikeThisCard item={item} fluid />
								</div>
							))}
						</div>
					))}
				</div>
			)}

			{isFetchingNextPage && (
				<div className={`${SKELETON_GRID_CLASS} pt-2`}>
					{NEXT_PAGE_SKELETON_SLOTS.map((slot) => (
						<MoreLikeThisCard key={slot} loading fluid />
					))}
				</div>
			)}

			<div
				ref={sentinelRef}
				className="flex min-h-8 items-center justify-center pt-2"
			>
				{isFetchingNextPage && (
					<span className="inline-flex items-center gap-2 text-xs text-zinc-400">
						<Loader2 className="size-3.5 animate-spin" />
						Carregando mais títulos similares...
					</span>
				)}
				{!isLoading && !isFetchingNextPage && hasMore && (
					<button
						type="button"
						onClick={() => void fetchNextPage()}
						className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2 text-xs font-medium text-zinc-300 transition hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
					>
						Carregar mais títulos
					</button>
				)}
				{!isLoading && !hasMore && items.length > PAGE_SIZE && (
					<span className="text-xs text-zinc-500">
						Todos os títulos similares foram carregados
					</span>
				)}
			</div>
		</section>
	);
}
