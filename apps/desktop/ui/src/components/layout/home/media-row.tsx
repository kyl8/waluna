import { Link } from "@tanstack/react-router";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import {
	type RefObject,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { useInfoSettings } from "@/components/media/info/hooks/useInfoSettings";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { UnifiedAnimeItem } from "@/server/anime-adapter";
import { TrendingCard } from "./trendingcard";

interface MediaRowProps {
	title: string;
	items: UnifiedAnimeItem[];
	showArrow?: boolean;
	rank?: boolean;
	isLoading?: boolean;
	eagerPosterCount?: number;
}

export function MediaRow({
	title,
	items,
	showArrow = false,
	rank = false,
	isLoading = false,
	eagerPosterCount = 0,
}: MediaRowProps) {
	const { t } = useI18n();
	const settings = useInfoSettings();
	const displayItems = useDisambiguatedItems(items);
	const showSkeletons = isLoading && displayItems.length === 0;
	const scrollRef = useRef<HTMLDivElement>(null);
	const scrollBusyRef = useRef(false);
	const {
		canScrollLeft,
		canScrollRight,
		posterWidth,
		leftMaskWidth,
		railGap,
		rightMaskWidth,
		visibleSlots,
		update: updateScrollState,
	} = useRowScrollState(scrollRef, {
		itemCount: displayItems.length,
		loading: showSkeletons,
	});
	const scrollRow = useCallback(
		(direction: -1 | 1) => {
			if (scrollBusyRef.current) return;
			const node = scrollRef.current;
			if (!node) return;
			const target = getRowScrollTarget(node, direction);
			if (target === null) return;
			scrollBusyRef.current = true;
			node.scrollTo({
				behavior: "smooth",
				left: target,
			});
			requestAnimationFrame(updateScrollState);
			window.setTimeout(updateScrollState, 180);
			window.setTimeout(() => {
				updateScrollState();
				scrollBusyRef.current = false;
			}, 400);
		},
		[updateScrollState],
	);

	if (!showSkeletons && displayItems.length === 0) return null;

	return (
		<section
			className="group/row animate-in fade-in duration-300"
			aria-label={title}
			aria-busy={showSkeletons}
			style={
				eagerPosterCount > 0
					? undefined
					: {
							contentVisibility: "auto",
							containIntrinsicSize: "280px",
						}
			}
		>
			<div className="relative mb-3 flex min-h-7 items-center justify-between px-5 sm:px-7">
				<h2 className="text-base font-semibold tracking-tight text-zinc-100 md:text-lg">
					{title}
				</h2>
				{showArrow && (
					<Link
						to="/catalog"
						className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500 transition-colors duration-150 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/25"
					>
						{t("home.seeMore")}
						<ArrowRight
							size={13}
							className="transition-transform duration-150 group-hover/row:translate-x-0.5"
						/>
					</Link>
				)}
			</div>

			<div className="relative px-4 group/scroll sm:px-6">
				{!showSkeletons && leftMaskWidth > 0 && (
					<div
						aria-hidden="true"
						className="pointer-events-none absolute inset-y-0 left-4 z-10 bg-zinc-950 sm:left-6"
						style={{ width: leftMaskWidth + 1 }}
					/>
				)}
				{!showSkeletons && rightMaskWidth > 0 && (
					<div
						aria-hidden="true"
						className="pointer-events-none absolute inset-y-0 right-4 z-10 bg-zinc-950 sm:right-6"
						style={{ width: rightMaskWidth + 1 }}
					/>
				)}
				{!showSkeletons && (
					<RowArrowButton
						direction="left"
						visible={canScrollLeft}
						onClick={() => scrollRow(-1)}
					/>
				)}
				<div
					ref={scrollRef}
					className={cn(
						"home-row-scroll relative flex snap-x snap-mandatory scroll-px-1 scroll-smooth px-1 pb-4 pt-1 [--poster-target:132px] sm:[--poster-target:144px] lg:[--poster-target:152px] 2xl:[--poster-target:160px]",
						showSkeletons ? "overflow-hidden" : "overflow-x-auto",
					)}
					style={{ columnGap: railGap }}
				>
					{showSkeletons
						? Array.from({ length: visibleSlots || 10 }, (_, index) => `slot-${index}`).map((slot) => (
								<div
									key={slot}
									data-media-row-item
									aria-hidden="true"
									className="shrink-0 snap-start"
									style={{ width: posterWidth ?? "var(--poster-target)" }}
								>
									<Skeleton
										containerClassName="block"
										className="aspect-[2/3] rounded-xl"
									/>
								</div>
							))
						: displayItems.map((anime, idx) => (
								<div
									key={`${anime.sourceType}-${anime.id}-${idx}`}
									data-media-row-item
									className="relative shrink-0 snap-start"
									style={{ width: posterWidth ?? "var(--poster-target)" }}
								>
									<TrendingCard
										anime={anime}
										eagerPoster={idx < eagerPosterCount}
										rank={rank ? idx + 1 : undefined}
										trailerPreviewsEnabled={settings.playback.trailerPreviews}
									/>
								</div>
							))}
				</div>
				{!showSkeletons && (
					<RowArrowButton
						direction="right"
						visible={canScrollRight}
						onClick={() => scrollRow(1)}
					/>
				)}
			</div>
		</section>
	);
}

export function RowArrowButton({
	direction,
	visible,
	onClick,
}: {
	direction: "left" | "right";
	visible: boolean;
	onClick: () => void;
}) {
	const { t } = useI18n();
	const Icon = direction === "left" ? ChevronLeft : ChevronRight;

	return (
		<button
			type="button"
			onClick={onClick}
			aria-label={
				direction === "left" ? t("home.scrollLeft") : t("home.scrollRight")
			}
			aria-hidden={!visible}
			tabIndex={visible ? 0 : -1}
			className={cn(
				"absolute top-1/2 z-20 flex size-8 -translate-y-1/2 items-center justify-center bg-transparent text-zinc-400 opacity-0 transition-[color,opacity,transform] duration-200 hover:text-white group-hover/scroll:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/25 active:scale-95",
				direction === "left" ? "-left-2" : "-right-2",
				!visible && "!opacity-0 pointer-events-none",
				visible ? "opacity-100" : "pointer-events-none opacity-0",
			)}
		>
			<Icon
				className={cn("size-6 transition duration-200 sm:size-7")}
				aria-hidden="true"
			/>
		</button>
	);
}

export function useRowScrollState(
	scrollRef: RefObject<HTMLDivElement | null>,
	options?: { fixedGap?: number; itemCount?: number; loading?: boolean },
) {
	const fixedGap = options?.fixedGap;
	const itemCount = options?.itemCount ?? 0;
	const loading = options?.loading ?? false;
	const [state, setState] = useState({
		canScrollLeft: false,
		canScrollRight: false,
		posterWidth: undefined as number | undefined,
		leftMaskWidth: 0,
		railGap: fixedGap ?? 16,
		rightMaskWidth: 0,
		visibleSlots: 0,
	});

	const update = useCallback(() => {
		const node = scrollRef.current;
		if (!node) return;

		const items = node.querySelectorAll<HTMLElement>("[data-media-row-item]");
		const firstItem = items.item(0);
		const lastItem = items.item(items.length - 1);
		if (!firstItem || !lastItem || node.clientWidth === 0) return;

		const viewportBounds = node.getBoundingClientRect();
		const firstBounds = firstItem.getBoundingClientRect();
		const lastBounds = lastItem.getBoundingClientRect();
		const styles = window.getComputedStyle(node);
		const leftInset = Number.parseFloat(styles.paddingLeft) || 0;
		const rightInset = Number.parseFloat(styles.paddingRight) || 0;
		const availableWidth = node.clientWidth - leftInset - rightInset;
		const contentLeft = viewportBounds.left + leftInset;
		const contentRight = viewportBounds.right - rightInset;
		const fullyVisibleItems = Array.from(items).filter((item) => {
			const bounds = item.getBoundingClientRect();
			return bounds.left >= contentLeft - 1 && bounds.right <= contentRight + 1;
		});
		const firstFullyVisible = fullyVisibleItems[0];
		const lastFullyVisible = fullyVisibleItems.at(-1);
		const railGap = fixedGap ?? 16;
		const targetWidth = Number.parseFloat(
			styles.getPropertyValue("--poster-target"),
		);
		const visibleSlots = targetWidth > 0
			? getPosterSlots(availableWidth, targetWidth, railGap)
			: 0;
		const posterWidth =
			fixedGap === undefined && targetWidth > 0
				? getFittedPosterWidth(
						availableWidth,
						targetWidth,
						loading ? visibleSlots : items.length,
						railGap,
					)
				: undefined;
		setState((current) => {
			const next = {
				canScrollLeft: firstBounds.left < viewportBounds.left + leftInset - 4,
				canScrollRight:
					lastBounds.right > viewportBounds.right - rightInset + 4,
				posterWidth,
				visibleSlots,
				leftMaskWidth:
					typeof fixedGap === "number"
						? 0
						: firstFullyVisible
							? Math.max(
									0,
									firstFullyVisible.getBoundingClientRect().left - contentLeft,
								)
							: 0,
				railGap,
				rightMaskWidth:
					typeof fixedGap === "number"
						? 0
						: lastFullyVisible
							? Math.max(
									0,
									contentRight - lastFullyVisible.getBoundingClientRect().right,
								)
							: 0,
			};
			if (
				current.canScrollLeft === next.canScrollLeft &&
				current.canScrollRight === next.canScrollRight &&
				current.posterWidth === next.posterWidth &&
				current.visibleSlots === next.visibleSlots &&
				current.leftMaskWidth === next.leftMaskWidth &&
				current.railGap === next.railGap &&
				current.rightMaskWidth === next.rightMaskWidth
			) {
				return current;
			}
			return next;
		});
	}, [fixedGap, loading, scrollRef]);

	useEffect(() => {
		update();
	}, [update]);

	useEffect(() => {
		if (state.posterWidth === undefined) return;
		const frame = window.requestAnimationFrame(update);
		return () => window.cancelAnimationFrame(frame);
	}, [state.posterWidth, update]);

	useEffect(() => {
		const node = scrollRef.current;
		if (!node) return;

		update();
		const raf = window.requestAnimationFrame(update);
		let scrollRaf = 0;
		const onScroll = () => {
			if (scrollRaf) return;
			scrollRaf = window.requestAnimationFrame(() => {
				scrollRaf = 0;
				update();
			});
		};
		node.addEventListener("scroll", onScroll, { passive: true });
		window.addEventListener("resize", update);

		const observer =
			"ResizeObserver" in window ? new ResizeObserver(update) : undefined;
		observer?.observe(node);

		return () => {
			window.cancelAnimationFrame(raf);
			if (scrollRaf) window.cancelAnimationFrame(scrollRaf);
			node.removeEventListener("scroll", onScroll);
			window.removeEventListener("resize", update);
			observer?.disconnect();
		};
	}, [itemCount, scrollRef, update]);

	return { ...state, update };
}

export function getFittedPosterWidth(
	availableWidth: number,
	targetWidth: number,
	itemCount: number,
	gap: number,
) {
	const slots = getPosterSlots(availableWidth, targetWidth, gap);
	if (itemCount < slots) return targetWidth;
	return Math.max(1, (availableWidth - (slots - 1) * gap) / slots);
}

export function getPosterSlots(availableWidth: number, targetWidth: number, gap: number) {
	return Math.max(1, Math.round((availableWidth + gap) / (targetWidth + gap)));
}

export function getRowScrollTarget(node: HTMLDivElement, direction: -1 | 1) {
	const items = Array.from(
		node.querySelectorAll<HTMLElement>("[data-media-row-item]"),
	);
	const firstItem = items[0];
	if (!firstItem) return null;

	const styles = window.getComputedStyle(node);
	const leftInset = Number.parseFloat(styles.paddingLeft) || 0;
	const rightInset = Number.parseFloat(styles.paddingRight) || 0;
	const firstBounds = firstItem.getBoundingClientRect();
	const itemWidth = firstBounds.width || firstItem.offsetWidth;
	const secondItem = items[1];
	const stride = secondItem
		? Math.max(
				itemWidth,
				secondItem.getBoundingClientRect().left - firstBounds.left ||
					secondItem.offsetLeft - firstItem.offsetLeft,
			)
		: itemWidth;
	const gap = Math.max(0, stride - itemWidth);
	const availableWidth = Math.max(
		itemWidth,
		node.clientWidth - leftInset - rightInset,
	);
	const visibleItems = Math.max(
		1,
		Math.floor((availableWidth + gap + 1) / Math.max(1, stride)),
	);
	const itemOffsets = items.map((item) => item.offsetLeft - leftInset);
	const currentIndex = itemOffsets.reduce(
		(closestIndex, offset, index) =>
			Math.abs(offset - node.scrollLeft) <
			Math.abs(itemOffsets[closestIndex] - node.scrollLeft)
				? index
				: closestIndex,
		0,
	);
	const lastPageStart = Math.max(0, items.length - visibleItems);
	const targetIndex = Math.min(
		lastPageStart,
		Math.max(0, currentIndex + direction * visibleItems),
	);

	return Math.max(0, itemOffsets[targetIndex]);
}

function useDisambiguatedItems(items: UnifiedAnimeItem[]) {
	return useMemo(() => {
		const titleCounts = new Map<string, number>();
		for (const item of items) {
			const key = getTitleKey(item);
			titleCounts.set(key, (titleCounts.get(key) ?? 0) + 1);
		}

		return items.map((item) => {
			const isDuplicateTitle = (titleCounts.get(getTitleKey(item)) ?? 0) > 1;
			const title = isDuplicateTitle ? getDistinctTitle(item) : item.title;
			const cover = getSeasonSpecificCover(item);

			if (title === item.title && cover === item.image) return item;

			return {
				...item,
				title,
				titles: {
					...item.titles,
					display: title,
				},
				image: cover,
				coverImage: cover,
				artwork: {
					...item.artwork,
					cover,
					poster: cover,
				},
			};
		});
	}, [items]);
}

function getTitleKey(item: UnifiedAnimeItem) {
	return (item.titles?.display || item.title).trim().toLowerCase();
}

function getDistinctTitle(item: UnifiedAnimeItem) {
	const baseTitle = item.titles?.display || item.title;
	const candidates = [
		item.titles?.english,
		item.titleEnglish,
		item.titles?.romaji,
		item.titleRomaji,
		item.titles?.portuguese,
		item.titles?.native,
	].filter((candidate): candidate is string => Boolean(candidate?.trim()));

	const betterTitle = candidates.find((candidate) =>
		isDistinctTitle(candidate, baseTitle),
	);
	if (betterTitle) return betterTitle;

	const year = item.year && item.year !== "?" ? String(item.year) : "";
	const season = item.seasonLabel || item.season || "";
	const suffix = [season, year].filter(Boolean).join(" ");
	return suffix ? `${baseTitle} (${suffix})` : baseTitle;
}

function isDistinctTitle(candidate: string, baseTitle: string) {
	const normalizedCandidate = candidate.trim().toLowerCase();
	const normalizedBase = baseTitle.trim().toLowerCase();
	if (!normalizedCandidate || normalizedCandidate === normalizedBase)
		return false;
	return normalizedCandidate.length > normalizedBase.length + 2;
}

function getSeasonSpecificCover(item: UnifiedAnimeItem) {
	return (
		item.artwork?.coverLarge ||
		item.artwork?.coverMedium ||
		item.artwork?.coverSmall ||
		item.artwork?.cover ||
		item.coverImage ||
		item.image ||
		item.artwork?.poster ||
		item.banner
	);
}
