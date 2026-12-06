import { Link } from "@tanstack/react-router";
import { Play, Trash2 } from "lucide-react";
import { memo } from "react";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { HistoryCardItem, ViewMode } from "../types/library.types";
import {
	buildWatchSearch,
	formatDate,
	getProgressPercent,
	getWatchEpisodeNumberLabel,
	historyEpisodeLine,
	secondaryLine,
	statusLabel,
} from "../utils/library-utils";
import { LibraryProgressBar } from "./LibraryProgressBar";

interface HistoryCardProps {
	item?: HistoryCardItem;
	index?: number;
	onRemove?: (item: HistoryCardItem) => void;
	viewMode: ViewMode;
	loading?: boolean;
}

export const HistoryCard = memo(function HistoryCard({
	item,
	index = 0,
	onRemove,
	viewMode,
}: HistoryCardProps) {
	if (!item) {
		if (viewMode === "list") {
			return (
				<article
					className="overflow-hidden rounded-lg bg-zinc-950"
					aria-busy="true"
				>
					<div className="grid gap-0 sm:grid-cols-[140px_minmax(0,1fr)]">
						<Skeleton
							containerClassName="block aspect-[2/3] leading-none sm:aspect-auto sm:min-h-[100px]"
							className="h-full rounded-lg"
						/>
						<div className="flex min-w-0 flex-col px-4 py-3">
							<h4 className="text-sm font-semibold leading-[1.2]">
								<Skeleton width="72%" />
							</h4>
							<p className="mt-1 text-xs leading-5">
								<Skeleton count={2} />
							</p>
							<p className="mt-auto pt-3 text-[11px]">
								<Skeleton width={96} />
							</p>
						</div>
					</div>
				</article>
			);
		}

		return (
			<article
				className="overflow-hidden rounded-lg bg-zinc-950"
				aria-busy="true"
			>
				<Skeleton
					containerClassName="block aspect-[2/3] leading-none"
					className="h-full rounded-none"
				/>
				<div className="p-2.5">
					<h4 className="min-h-8 text-[13px] font-semibold leading-4">
						<Skeleton count={2} />
					</h4>
					<p className="mt-1 text-[11px] leading-4">
						<Skeleton width="75%" />
					</p>
					<p className="mt-2 text-[11px]">
						<Skeleton width="52%" />
					</p>
				</div>
			</article>
		);
	}

	const isContinueItem = "progress" in item;
	const progress = isContinueItem
		? getProgressPercent(item)
		: item.progressPercent;
	const subtitle = isContinueItem
		? secondaryLine(item)
		: historyEpisodeLine(item);
	const statusBadge = isContinueItem ? statusLabel(item.status) : "Assistindo";
	const dateLabel = formatDate(
		isContinueItem ? item.updatedAt : item.watchedAt,
	);
	const episodeBadge = getWatchEpisodeNumberLabel(item);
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

	if (viewMode === "list") {
		return (
			<article
				className="library-stagger-item group overflow-hidden rounded-lg text-zinc-100 transition-[background-color,transform] duration-200 ease-out hover:-translate-y-0.5 hover:bg-zinc-800/30"
				style={{ animationDelay: `${Math.min(index, 8) * 55}ms` }}
			>
				<div className="grid gap-0 sm:grid-cols-[140px_minmax(0,1fr)]">
					<Link
						{...cardLinkProps}
						className="relative block aspect-[2/3] overflow-hidden rounded-lg bg-zinc-900 sm:aspect-auto sm:min-h-[100px]"
					>
						<OptimizedImage
							src={item.poster || item.banner}
							alt={item.title}
							variant="poster"
							className="size-full"
							imgClassName="opacity-90 transition duration-500 group-hover:scale-[1.03] group-hover:opacity-100"
						/>
						<div className="absolute inset-0 flex items-center justify-center bg-black/25 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
							<Play className="size-6 fill-current text-zinc-100" />
						</div>
						<div className="absolute left-2 top-2 rounded bg-zinc-950/80 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-100">
							{episodeBadge}
						</div>
						<LibraryProgressBar value={progress} />
					</Link>

					<div className="flex min-w-0 flex-col justify-between px-4 py-3">
						<div className="flex items-start gap-3">
							<div className="min-w-0 flex-1">
								<Link
									{...cardLinkProps}
									className="line-clamp-2 text-sm font-semibold leading-[1.2] text-white hover:text-zinc-100"
								>
									{item.title}
								</Link>
								<p className="mt-1 line-clamp-2 text-xs leading-5 text-zinc-400">
									{subtitle}
								</p>
							</div>
							<button
								type="button"
								onClick={() => onRemove?.(item)}
								className="rounded-md p-1.5 text-zinc-500 transition hover:text-zinc-100 sm:opacity-0 sm:group-hover:opacity-100"
								aria-label="Remover da biblioteca"
							>
								<Trash2 className="size-3.5" />
							</button>
						</div>
						<div className="mt-auto flex flex-wrap items-center gap-2 pt-3">
							{dateLabel && (
								<span className="rounded bg-zinc-900 px-2 py-1 text-[11px] font-semibold text-zinc-400">
									{dateLabel}
								</span>
							)}
							<span className="rounded bg-zinc-900 px-2 py-1 text-[11px] font-semibold text-zinc-400">
								{statusBadge}
							</span>
						</div>
					</div>
				</div>
			</article>
		);
	}

	return (
		<article
			className={cn(
				"library-stagger-item group relative cursor-pointer overflow-hidden rounded-lg border border-transparent bg-zinc-950 shadow-2xl outline-none transition-[background-color,transform] duration-200 ease-out hover:-translate-y-0.5 hover:bg-zinc-800/50 focus-within:bg-zinc-900/80",
				"w-full",
			)}
			style={{ animationDelay: `${Math.min(index, 10) * 45}ms` }}
		>
			<Link
				{...cardLinkProps}
				className="block focus-visible:outline-none"
			>
				<div className="relative aspect-[2/3] overflow-hidden bg-zinc-900">
					<OptimizedImage
						src={item.poster || item.banner}
						alt={item.title}
						variant="poster"
						className="size-full"
						imgClassName="opacity-90 transition duration-300 group-hover:scale-[1.03] group-hover:opacity-100"
					/>
					<div className="absolute inset-0 flex items-center justify-center bg-black/25 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
						<Play className="size-6 fill-current text-zinc-100" />
					</div>
					<div className="absolute left-2.5 top-2.5 rounded bg-zinc-950/85 px-2 py-1 text-[10px] font-semibold text-zinc-100 shadow-2xl">
						{episodeBadge}
					</div>
				</div>

				<div className="p-2.5">
					<h4 className="line-clamp-2 min-h-8 text-[13px] font-semibold leading-4 text-zinc-100 transition-colors group-hover:text-white">
						{item.title}
					</h4>
					<p className="mt-1 line-clamp-1 text-[11px] leading-4 text-zinc-400">
						{subtitle}
					</p>
					<div className="mt-2 flex flex-wrap items-center gap-1.5">
						{dateLabel && (
							<span className="rounded bg-zinc-900 px-2 py-1 text-[11px] font-semibold text-zinc-400">
								{dateLabel}
							</span>
						)}
						<span className="rounded bg-zinc-900 px-2 py-1 text-[11px] font-semibold text-zinc-400">
							{progress > 0 ? statusBadge : statusBadge}
						</span>
					</div>
				</div>
			</Link>

			<button
				type="button"
				onClick={() => onRemove?.(item)}
				className="absolute right-2 top-2 rounded-md bg-zinc-950/85 p-1.5 text-zinc-500 transition hover:bg-zinc-800/80 hover:text-zinc-100 sm:opacity-0 sm:group-hover:opacity-100"
				aria-label="Remover da biblioteca"
			>
				<Trash2 className="size-4" />
			</button>
		</article>
	);
});
