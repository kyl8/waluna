import { Link } from "@tanstack/react-router";
import { Heart, Pencil, Play, Plus, Star, Trash2, X } from "lucide-react";
import { memo } from "react";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { LibraryAnime } from "@/server/library";
import type { ViewMode } from "../types/library.types";
import {
	buildWatchSearch,
	formatDate,
	formatScore,
	getEpisodesWatched,
	getLibraryCardProgressInfo,
	getProgressPercent,
	statusLabel,
} from "../utils/library-utils";
import { InfoLink } from "./InfoLink";
import { LibraryProgressBar } from "./LibraryProgressBar";

interface LibraryAnimeCardProps {
	item?: LibraryAnime;
	index?: number;
	onRemove?: (item: LibraryAnime) => void;
	onIncrement?: (item: LibraryAnime) => void;
	onToggleFavorite?: (item: LibraryAnime) => void;
	onEdit?: (item: LibraryAnime) => void;
	onFocusIndex?: (index: number) => void;
	preferWatchLink?: boolean;
	removeMode?: "delete" | "dismiss-continue";
	viewMode: ViewMode;
	loading?: boolean;
}

export const LibraryAnimeCard = memo(function LibraryAnimeCard({
	item,
	index = 0,
	onRemove,
	onIncrement,
	onToggleFavorite,
	onEdit,
	onFocusIndex,
	preferWatchLink = false,
	removeMode = "delete",
	viewMode,
}: LibraryAnimeCardProps) {
	const { t, locale } = useI18n();
	if (!item) {
		if (viewMode === "grid") {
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
						<p className="mt-2 text-[11px]">
							<Skeleton width="55%" />
						</p>
					</div>
				</article>
			);
		}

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
						<p className="mt-2 text-xs leading-5">
							<Skeleton count={2} />
						</p>
						<p className="mt-auto pt-3 text-[11px]">
							<Skeleton width={80} />
						</p>
					</div>
				</div>
			</article>
		);
	}

	const progress = getProgressPercent(item);
	const updatedDateLabel = formatDate(item.updatedAt, locale);
	const progressInfo = getLibraryCardProgressInfo(item, locale);
	const scoreLabel = formatScore(item.score);
	const watched = getEpisodesWatched(item);
	const canIncrement =
		!item.totalEpisodes ||
		item.totalEpisodes <= 0 ||
		watched < item.totalEpisodes;
	const isDismissContinue = removeMode === "dismiss-continue";
	const removeAriaLabel = isDismissContinue
		? t("library.card.dismissContinueAria")
		: t("library.card.removeAria");
	const removeTitle = isDismissContinue
		? t("library.card.dismissContinueTitle")
		: t("common.remove");
	const canWatchDirectly = preferWatchLink && Boolean(item.sourceId?.trim());

	const renderPrimaryLink = (
		children: React.ReactNode,
		className?: string,
	) =>
		canWatchDirectly ? (
			<Link
				to="/watch/$id"
				params={{ id: String(item.anilistId) }}
				search={buildWatchSearch(item)}
				className={className}
			>
				{children}
			</Link>
		) : (
			<InfoLink item={item} className={className}>
				{children}
			</InfoLink>
		);

	if (viewMode === "grid") {
		return (
			<article
				onMouseEnter={() => onFocusIndex?.(index)}
				onFocus={() => onFocusIndex?.(index)}
				className={cn(
					"library-stagger-item waluna-card-hover group relative overflow-hidden rounded-lg bg-zinc-900/40 text-zinc-100 outline-none [contain:layout_style_paint] hover:bg-zinc-800/55 focus-within:bg-zinc-900/80",
					"w-full",
				)}
				style={{ animationDelay: `${Math.min(index, 10) * 20}ms` }}
			>
				<div className="relative aspect-[2/3] overflow-hidden bg-zinc-900">
					{renderPrimaryLink(
						<>
							<OptimizedImage
								src={item.poster || item.banner}
								alt={item.title}
								variant="poster"
								className="size-full"
								imgClassName="waluna-media-zoom opacity-90 group-hover:scale-[1.04] group-hover:opacity-100"
							/>
							{canWatchDirectly && (
								<div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
									<span className="inline-flex size-10 scale-90 items-center justify-center rounded-full bg-zinc-950/80 text-zinc-100 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-100">
										<Play className="ml-0.5 size-4 fill-current" />
									</span>
								</div>
							)}
						</>,
						"block size-full focus-visible:outline-none",
					)}

					{scoreLabel && (
						<div className="pointer-events-none absolute left-2.5 top-2 inline-flex items-center gap-0.5 text-[11px] font-semibold tabular-nums text-white [text-shadow:0_1px_4px_rgba(0,0,0,0.9)]">
							<Star className="size-3 fill-current" />
							{scoreLabel}
						</div>
					)}

					<div className="absolute right-2 top-2 flex flex-col gap-1.5 sm:translate-y-1 sm:opacity-0 sm:transition-[opacity,transform] sm:duration-150 sm:ease-[cubic-bezier(0.22,1,0.36,1)] sm:group-hover:translate-y-0 sm:group-hover:opacity-100 sm:group-focus-within:translate-y-0 sm:group-focus-within:opacity-100">
						<button
							type="button"
							onClick={(e) => {
								e.stopPropagation();
								onToggleFavorite?.(item);
							}}
							className={cn(
								"inline-flex size-7 items-center justify-center rounded-md bg-zinc-950/90 transition-colors hover:bg-zinc-800 hover:text-white",
								item.favorite ? "text-white" : "text-zinc-300",
							)}
							aria-label={
								item.favorite
									? t("library.card.removeFavoriteAria")
									: t("library.card.addFavoriteAria")
							}
							title={
								item.favorite
									? t("library.status.favorite")
									: t("library.card.favoriteTitle")
							}
						>
							<Heart
								className={cn("size-3.5", item.favorite && "fill-current")}
							/>
						</button>
						{onEdit && (
							<button
								type="button"
								onClick={(e) => {
									e.stopPropagation();
									onEdit(item);
								}}
								className="inline-flex size-7 items-center justify-center rounded-md bg-zinc-950/90 text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-white"
								aria-label={t("library.card.editAria")}
								title={t("library.card.editTitle")}
							>
								<Pencil className="size-3.5" />
							</button>
						)}
						<button
							type="button"
							onClick={(e) => {
								e.stopPropagation();
								onRemove?.(item);
							}}
							className="inline-flex size-7 items-center justify-center rounded-md bg-zinc-950/90 text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-white"
							aria-label={removeAriaLabel}
							title={removeTitle}
						>
							{isDismissContinue ? (
								<X className="size-3.5" />
							) : (
								<Trash2 className="size-3.5" />
							)}
						</button>
					</div>

					{canIncrement && onIncrement && (
						<button
							type="button"
							onClick={(e) => {
								e.stopPropagation();
								onIncrement(item);
							}}
							className="absolute bottom-2.5 right-2 inline-flex h-6 transform-gpu items-center justify-center gap-0.5 rounded-md bg-zinc-300 px-2 text-[10px] font-bold text-zinc-950 transition-[opacity,transform,background-color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-zinc-200 active:scale-95 sm:translate-y-1 sm:opacity-0 sm:group-hover:translate-y-0 sm:group-hover:opacity-100 sm:group-focus-within:translate-y-0 sm:group-focus-within:opacity-100"
							aria-label={t("library.card.incrementAria")}
							title={t("library.card.incrementTitle")}
						>
							<Plus className="size-3" />
							<span>1</span>
						</button>
					)}

					<LibraryProgressBar value={progress} />
				</div>

				{renderPrimaryLink(
					<div className="p-2.5">
						<h4 className="line-clamp-2 min-h-8 text-[13px] font-semibold leading-4 text-zinc-100 transition-colors group-hover:text-white">
							{item.title}
						</h4>
						<div className="mt-2 flex items-center justify-between gap-1.5 text-[11px] tabular-nums">
							<span className="truncate font-medium text-zinc-300">
								{progressInfo.compactLabel}
							</span>
							<span className="shrink-0 text-zinc-500">
								{updatedDateLabel || statusLabel(item.status, locale)}
							</span>
						</div>
					</div>,
					"block focus-visible:outline-none",
				)}
			</article>
		);
	}

	return (
		<article
			onMouseEnter={() => onFocusIndex?.(index)}
			onFocus={() => onFocusIndex?.(index)}
			className="library-stagger-item waluna-card-hover group overflow-hidden rounded-lg text-zinc-100 [contain:layout_style_paint] hover:bg-zinc-800/35"
			style={{ animationDelay: `${Math.min(index, 8) * 18}ms` }}
		>
			<div className="flex items-center gap-3.5 p-2 sm:px-3">
				{renderPrimaryLink(
					<div className="relative h-20 w-14 shrink-0 overflow-hidden rounded-lg bg-zinc-900">
						<OptimizedImage
							src={item.poster || item.banner}
							alt={item.title}
							variant="poster"
							className="size-full"
							imgClassName="waluna-media-zoom opacity-90 group-hover:scale-[1.03] group-hover:opacity-100"
						/>
						<LibraryProgressBar value={progress} />
					</div>,
				)}

				<div className="min-w-0 flex-1">
					<div className="flex items-center gap-2">
						<Link
							to="/info/$id"
							params={{ id: String(item.anilistId) }}
							className="truncate text-sm font-semibold text-white hover:text-zinc-100"
						>
							{item.title}
						</Link>
						{scoreLabel && (
							<span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-zinc-900 px-1.5 py-0.5 text-[11px] font-semibold text-zinc-200">
								<Star className="size-3 fill-current text-zinc-400" />
								{scoreLabel}
							</span>
						)}
					</div>
					<div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
						<span className="font-medium text-zinc-200">
							{progressInfo.listPrimaryLabel}
						</span>
						{progressInfo.hasActivePlayback ? (
							<>
								<span>·</span>
								<span>{progressInfo.watchedCountLabel}</span>
							</>
						) : (
							<>
								<span>·</span>
								<span>{statusLabel(item.status, locale)}</span>
							</>
						)}
						{updatedDateLabel && (
							<>
								<span>·</span>
								<span className="text-zinc-500">{updatedDateLabel}</span>
							</>
						)}
					</div>
					{item.notes && (
						<p className="mt-1 line-clamp-1 text-xs text-zinc-500">
							{item.notes}
						</p>
					)}
				</div>

				<div className="flex shrink-0 items-center gap-1">
					{canIncrement && onIncrement && (
						<button
							type="button"
							onClick={() => onIncrement(item)}
							className="inline-flex h-8 items-center justify-center gap-0.5 rounded-md bg-zinc-900 px-2.5 text-xs font-semibold text-zinc-200 transition-colors hover:bg-zinc-300 hover:text-zinc-950"
							aria-label={t("library.card.incrementShortAria")}
							title={t("library.card.incrementTitle")}
						>
							<Plus className="size-3" />
							<span>1</span>
						</button>
					)}
					<button
						type="button"
						onClick={() => onToggleFavorite?.(item)}
						className={cn(
							"inline-flex size-8 items-center justify-center rounded-md transition-colors hover:bg-zinc-800/70 hover:text-white",
							item.favorite ? "text-white" : "text-zinc-500",
						)}
						aria-label={
							item.favorite
								? t("library.card.removeFavoriteAria")
								: t("library.card.addFavoriteAria")
						}
					>
						<Heart className={cn("size-4", item.favorite && "fill-current")} />
					</button>
					{onEdit && (
						<button
							type="button"
							onClick={() => onEdit(item)}
							className="inline-flex size-8 items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-zinc-800/70 hover:text-white"
							aria-label={t("library.card.editAria")}
						>
							<Pencil className="size-4" />
						</button>
					)}
					<button
						type="button"
						onClick={() => onRemove?.(item)}
						className="inline-flex size-8 items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-zinc-800/70 hover:text-white"
						aria-label={removeAriaLabel}
						title={removeTitle}
					>
						{isDismissContinue ? (
							<X className="size-4" />
						) : (
							<Trash2 className="size-4" />
						)}
					</button>
				</div>
			</div>
		</article>
	);
});
