import { ChevronLeft, ChevronRight } from "lucide-react";
import {
	type ReactNode,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface HorizontalRailProps {
	ariaLabel: string;
	children: ReactNode;
	className?: string;
	contentClassName?: string;
	maxVisibleItems?: number;
}

export function HorizontalRail({
	ariaLabel,
	children,
	className,
	contentClassName,
	maxVisibleItems,
}: HorizontalRailProps) {
	const { t, locale } = useI18n();
	const outerRef = useRef<HTMLDivElement>(null);
	const wrapperRef = useRef<HTMLDivElement>(null);
	const viewportRef = useRef<HTMLDivElement>(null);
	const contentRef = useRef<HTMLDivElement>(null);
	const [scrollState, setScrollState] = useState({
		left: false,
		right: false,
		endSpacerWidth: 0,
		viewportWidth: undefined as number | undefined,
	});

	const updateScrollState = useCallback(() => {
		const outer = outerRef.current;
		const wrapper = wrapperRef.current;
		const viewport = viewportRef.current;
		const content = contentRef.current;
		if (!viewport || !content) return;
		const items = getRailItems(content);
		const firstItem = items[0];
		const lastItem = items.at(-1);
		if (!firstItem || !lastItem) {
			setScrollState({
				left: false,
				right: false,
				endSpacerWidth: 0,
				viewportWidth: undefined,
			});
			return;
		}

		const firstBounds = firstItem.getBoundingClientRect();
		const lastBounds = lastItem.getBoundingClientRect();
		const itemWidth = firstBounds.width;
		const gap = items[1]
			? Math.max(0, items[1].getBoundingClientRect().left - firstBounds.right)
			: Number.parseFloat(window.getComputedStyle(content).columnGap) || 0;
		const stride = itemWidth + gap;

		const viewportBounds = viewport.getBoundingClientRect();
		const styles = window.getComputedStyle(viewport);
		const leftInset = Number.parseFloat(styles.paddingLeft) || 0;
		const rightInset = Number.parseFloat(styles.paddingRight) || 0;

		let viewportWidth: number | undefined;
		if (outer && itemWidth > 0) {
			const outerStyles = window.getComputedStyle(outer);
			const outerPadding =
				(Number.parseFloat(outerStyles.paddingLeft) || 0) +
				(Number.parseFloat(outerStyles.paddingRight) || 0);
			const wrapperStyles = wrapper ? window.getComputedStyle(wrapper) : null;
			const wrapperPadding = wrapperStyles
				? (Number.parseFloat(wrapperStyles.paddingLeft) || 0) +
					(Number.parseFloat(wrapperStyles.paddingRight) || 0)
				: 0;
			const availableForViewport = Math.max(
				itemWidth + leftInset + rightInset,
				outer.clientWidth - outerPadding - wrapperPadding,
			);
			viewportWidth = calculateHorizontalRailViewportWidth({
				availableWidth: availableForViewport,
				itemCount: items.length,
				itemWidth,
				gap,
				maxVisibleItems,
				viewportHorizontalInset: leftInset + rightInset,
			});
		}
		const availableWidth = viewportWidth
			? Math.max(itemWidth, viewportWidth - leftInset - rightInset)
			: viewport.clientWidth - leftInset - rightInset;
		const naturalWidth = lastBounds.right - firstBounds.left;
		const visibleCount = Math.max(
			1,
			Math.floor((availableWidth + gap + 1) / Math.max(1, stride)),
		);
		const finalPageStart = Math.max(0, items.length - visibleCount);
		const finalPageItem = items[finalPageStart];
		const lastPageWidth = finalPageItem
			? lastBounds.right - finalPageItem.getBoundingClientRect().left
			: naturalWidth;
		const next = {
			left: firstBounds.left < viewportBounds.left + leftInset - 2,
			right: lastBounds.right > viewportBounds.right - rightInset + 2,
			endSpacerWidth:
				naturalWidth > availableWidth + 2
					? Math.max(0, Math.ceil(availableWidth - lastPageWidth))
					: 0,
			viewportWidth,
		};
		setScrollState((current) => {
			if (
				current.left === next.left &&
				current.right === next.right &&
				current.endSpacerWidth === next.endSpacerWidth &&
				current.viewportWidth === next.viewportWidth
			) {
				return current;
			}
			return next;
		});
	}, [maxVisibleItems]);

	useEffect(() => {
		updateScrollState();
		const frame = window.requestAnimationFrame(updateScrollState);
		const outer = outerRef.current;
		const viewport = viewportRef.current;
		const content = contentRef.current;
		if (!viewport || typeof ResizeObserver === "undefined") {
			return () => window.cancelAnimationFrame(frame);
		}

		const observer = new ResizeObserver(updateScrollState);
		if (outer) observer.observe(outer);
		observer.observe(viewport);
		if (content) observer.observe(content);
		return () => {
			window.cancelAnimationFrame(frame);
			observer.disconnect();
		};
	}, [updateScrollState]);

	const scroll = (direction: -1 | 1) => {
		const viewport = viewportRef.current;
		const content = contentRef.current;
		if (!viewport || !content) return;
		const target = getHorizontalRailScrollTarget(viewport, content, direction);
		if (target === null) return;
		viewport.scrollTo({
			left: target,
			behavior: "smooth",
		});
		window.setTimeout(updateScrollState, 320);
	};

	return (
		<div
			ref={outerRef}
			className="mx-auto flex w-full max-w-5xl justify-center"
		>
			<div
				ref={wrapperRef}
				className="relative inline-flex max-w-full items-center px-10 sm:px-12"
			>
				<RailArrow
					direction="left"
					label={t("infoPage.rail.previous", { label: ariaLabel })}
					visible={scrollState.left}
					onClick={() => scroll(-1)}
				/>
				<section
					ref={viewportRef}
					aria-label={ariaLabel}
					onScroll={updateScrollState}
					style={
						scrollState.viewportWidth
							? { width: scrollState.viewportWidth, maxWidth: "100%" }
							: undefined
					}
					className={cn(
						"home-row-scroll snap-x snap-mandatory overflow-x-auto scroll-smooth",
						className,
					)}
				>
					<div
						ref={contentRef}
						className={cn(
							"flex w-max min-w-full justify-center",
							contentClassName,
						)}
					>
						{children}
						{scrollState.endSpacerWidth > 0 && (
							<div
								data-rail-spacer
								aria-hidden="true"
								className="shrink-0"
								style={{ width: scrollState.endSpacerWidth }}
							/>
						)}
					</div>
				</section>
				<RailArrow
					direction="right"
					label={t("infoPage.rail.next", {
						label: ariaLabel.toLocaleLowerCase(locale),
					})}
					visible={scrollState.right}
					onClick={() => scroll(1)}
				/>
			</div>
		</div>
	);
}

function RailArrow({
	direction,
	label,
	visible,
	onClick,
}: {
	direction: "left" | "right";
	label: string;
	visible: boolean;
	onClick: () => void;
}) {
	const Icon = direction === "left" ? ChevronLeft : ChevronRight;

	return (
		<button
			type="button"
			aria-label={label}
			aria-hidden={!visible}
			tabIndex={visible ? 0 : -1}
			onClick={onClick}
			className={cn(
				"absolute top-1/2 z-20 flex size-8 -translate-y-1/2 items-center justify-center bg-transparent text-white/45 transition-[color,opacity,transform] duration-200 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/70 active:scale-95 sm:size-10",
				direction === "left" ? "left-0" : "right-0",
				visible ? "opacity-100" : "pointer-events-none opacity-0",
			)}
		>
			<Icon className="size-6 sm:size-7" strokeWidth={1.6} aria-hidden="true" />
		</button>
	);
}

export function getHorizontalRailScrollTarget(
	viewport: HTMLDivElement,
	content: HTMLDivElement,
	direction: -1 | 1,
) {
	const items = getRailItems(content);
	const firstItem = items[0];
	if (!firstItem) return null;

	const viewportBounds = viewport.getBoundingClientRect();
	const styles = window.getComputedStyle(viewport);
	const leftInset = Number.parseFloat(styles.paddingLeft) || 0;
	const rightInset = Number.parseFloat(styles.paddingRight) || 0;
	const positions = items.map((item) => {
		const bounds = item.getBoundingClientRect();
		return viewport.scrollLeft + bounds.left - viewportBounds.left - leftInset;
	});
	const firstBounds = firstItem.getBoundingClientRect();
	const itemWidth = firstBounds.width;
	const stride = positions[1] ? positions[1] - positions[0] : itemWidth;
	const gap = Math.max(0, stride - itemWidth);
	const availableWidth = viewport.clientWidth - leftInset - rightInset;
	const visibleCount = Math.max(
		1,
		Math.floor((availableWidth + gap) / Math.max(1, stride)),
	);
	const currentIndex = positions.reduce((nearest, position, index) => {
		return Math.abs(position - viewport.scrollLeft) <
			Math.abs(positions[nearest] - viewport.scrollLeft)
			? index
			: nearest;
	}, 0);
	const finalPageStart = Math.max(0, items.length - visibleCount);
	const targetIndex = Math.min(
		finalPageStart,
		Math.max(0, currentIndex + direction * visibleCount),
	);

	return Math.max(0, positions[targetIndex]);
}

export function calculateHorizontalRailViewportWidth({
	availableWidth,
	itemCount,
	itemWidth,
	gap,
	maxVisibleItems,
	viewportHorizontalInset = 0,
}: {
	availableWidth: number;
	itemCount: number;
	itemWidth: number;
	gap: number;
	maxVisibleItems?: number;
	viewportHorizontalInset?: number;
}) {
	if (itemCount <= 0 || itemWidth <= 0) return undefined;
	const contentAvailable = Math.max(
		itemWidth,
		availableWidth - viewportHorizontalInset,
	);
	const stride = itemWidth + gap;
	const fitCount = Math.max(
		1,
		Math.floor((contentAvailable + gap + 1) / Math.max(1, stride)),
	);
	const visibleCount = maxVisibleItems
		? Math.min(itemCount, maxVisibleItems, fitCount)
		: Math.min(itemCount, fitCount);
	return (
		Math.ceil(visibleCount * itemWidth + Math.max(0, visibleCount - 1) * gap) +
		viewportHorizontalInset
	);
}

function getRailItems(content: HTMLDivElement) {
	return Array.from(content.children).filter(
		(child): child is HTMLElement =>
			child instanceof HTMLElement && !child.hasAttribute("data-rail-spacer"),
	);
}
