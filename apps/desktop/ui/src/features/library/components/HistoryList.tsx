import { useMemo } from "react";
import { useI18n } from "@/lib/i18n";
import type { LibraryHistoryEntry } from "@/server/library";
import { getLibraryTabCopy } from "../constants/library.constants";
import { groupHistoryByDate } from "../utils/library-utils";
import { EmptyLibrary } from "./EmptyLibrary";
import { HistoryCard } from "./HistoryCard";

interface HistoryListProps {
	items: LibraryHistoryEntry[];
	onRemove: (item: LibraryHistoryEntry) => void;
	hasMore?: boolean;
	isLoadingMore?: boolean;
	onLoadMore?: () => void;
}

export function HistoryList({
	items,
	onRemove,
	hasMore,
	isLoadingMore,
	onLoadMore,
}: HistoryListProps) {
	const { t, locale } = useI18n();
	const groups = useMemo(
		() => groupHistoryByDate(items, locale),
		[items, locale],
	);

	if (items.length === 0) {
		const historyCopy = getLibraryTabCopy("history", locale);
		return (
			<EmptyLibrary
				title={historyCopy.emptyTitle}
				copy={historyCopy.emptyCopy}
			/>
		);
	}

	return (
		<div className="space-y-6">
			{groups.map((group, groupIndex) => (
				<section
					key={group.key}
					className="library-reveal space-y-2"
					style={{ animationDelay: `${Math.min(groupIndex, 4) * 35}ms` }}
				>
					<header className="flex items-center gap-3">
						<h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
							{group.label}
						</h3>
						<span className="text-[11px] tabular-nums text-zinc-600">
							{group.items.length}
						</span>
						<div className="h-px flex-1 bg-white/[0.06]" />
					</header>
					<div className="space-y-2">
						{group.items.map((entry, idx) => (
							<HistoryCard
								key={entry.id}
								item={entry}
								index={idx}
								onRemove={onRemove}
							/>
						))}
					</div>
				</section>
			))}

			{hasMore && onLoadMore && (
				<div className="flex justify-center pt-2">
					<button
						type="button"
						onClick={onLoadMore}
						disabled={isLoadingMore}
						className="rounded-lg border border-white/10 bg-[#111113] px-4 py-2 text-xs font-semibold text-zinc-300 transition hover:bg-[#18181b] hover:text-zinc-100 disabled:opacity-50"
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
