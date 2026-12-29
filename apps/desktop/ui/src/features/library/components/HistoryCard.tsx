import { Link } from "@tanstack/react-router";
import { Check, Play, Trash2 } from "lucide-react";
import { memo } from "react";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";
import type { LibraryHistoryEntry } from "@/server/library";
import {
	buildWatchSearch,
	formatEpisodeNumber,
	formatTime,
	historyEpisodeLine,
} from "../utils/library-utils";

interface HistoryCardProps {
	item?: LibraryHistoryEntry;
	index?: number;
	onRemove?: (item: LibraryHistoryEntry) => void;
	loading?: boolean;
}

export const HistoryCard = memo(function HistoryCard({
	item,
	index = 0,
	onRemove,
}: HistoryCardProps) {
	const { t, locale } = useI18n();
	if (!item) {
		return (
			<article
				className="flex items-center gap-3.5 rounded-lg bg-zinc-950 p-2.5"
				aria-busy="true"
			>
				<Skeleton
					containerClassName="block h-[62px] w-[44px] shrink-0 leading-none"
					className="h-full rounded-md"
				/>
				<div className="min-w-0 flex-1 space-y-1.5">
					<Skeleton width="42%" height={14} />
					<Skeleton width="28%" height={11} />
				</div>
				<Skeleton width={48} height={14} />
			</article>
		);
	}

	const hasSource = Boolean(item.sourceId?.trim());
	const cardLinkProps = hasSource
		? {
				to: "/watch/$id" as const,
				params: { id: String(item.anilistId) },
				search: buildWatchSearch(item),
			}
		: {
				to: "/info/$id" as const,
				params: { id: String(item.anilistId) },
			};
	const isCompleted = Boolean(item.completed || item.progressPercent >= 85);
	const progressLabel = isCompleted
		? t("library.status.completedPast")
		: `${Math.round(item.progressPercent)}%`;
	const episodeLabel = historyEpisodeLine(item, locale);
	const timeLabel = formatTime(item.watchedAt, locale);

	return (
		<article
			className="library-stagger-item waluna-card-hover group flex items-center gap-3.5 rounded-lg p-2.5 pr-3 [contain:layout_style_paint] hover:bg-zinc-800/35"
			style={{ animationDelay: `${Math.min(index, 8) * 18}ms` }}
		>
			<Link
				{...cardLinkProps}
				className="relative h-[62px] w-[44px] shrink-0 overflow-hidden rounded-md bg-zinc-900"
			>
				<OptimizedImage
					src={item.poster || item.banner}
					alt={item.title}
					variant="poster"
					className="size-full"
					imgClassName="waluna-media-zoom opacity-95 group-hover:scale-105"
				/>
				<div className="absolute inset-0 flex items-center justify-center bg-black/35 opacity-0 transition-opacity group-hover:opacity-100">
					<Play className="size-4 fill-current text-zinc-100" />
				</div>
			</Link>

			<Link
				{...cardLinkProps}
				className="min-w-0 flex-1 focus-visible:outline-none"
			>
				<div className="flex items-center gap-2">
					<h4 className="truncate text-sm font-semibold text-zinc-100 group-hover:text-white">
						{item.title}
					</h4>
					<span className="shrink-0 rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-zinc-300">
						{t("library.progress.epBadge", {
							ep: formatEpisodeNumber(item.episodeNumber),
						})}
					</span>
				</div>
				<div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
					<span className="truncate">{episodeLabel}</span>
					<span>·</span>
					<span className="inline-flex items-center gap-1 text-zinc-300">
						{isCompleted && <Check className="size-3 text-zinc-300" />}
						{progressLabel}
					</span>
				</div>
			</Link>

			<div className="flex shrink-0 items-center gap-2">
				{timeLabel && (
					<span className="text-xs tabular-nums text-zinc-500">
						{timeLabel}
					</span>
				)}
				{onRemove && (
					<button
						type="button"
						onClick={() => onRemove(item)}
						className="inline-flex size-8 items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-zinc-800/70 hover:text-white sm:opacity-0 sm:group-hover:opacity-100"
						aria-label={t("library.history.removeAria")}
						title={t("library.history.removeTitle")}
					>
						<Trash2 className="size-3.5" />
					</button>
				)}
			</div>
		</article>
	);
});
