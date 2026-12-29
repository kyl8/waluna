import { Link } from "@tanstack/react-router";
import {
	type CSSProperties,
	type FocusEvent,
	type RefObject,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import { toWalunaImageUrl } from "@/components/ui/optimized-image";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { ProfileAnimeHighlight } from "@/server/profiles";

export interface ProfileHighlightSelection {
	key: string;
	label: string;
	emptyLabel?: string;
	items: ProfileAnimeHighlight[];
}

interface PreviewState {
	selection: ProfileHighlightSelection;
	anchor: HTMLElement;
}

interface PreviewPosition {
	top: number;
	left: number;
	width: number;
}

const PREVIEW_OPEN_DELAY = 90;
const PREVIEW_CLOSE_DELAY = 200;
const PREVIEW_EXIT_DELAY = 150;
const PREVIEW_WIDTH = 272;
const PREVIEW_VIEWPORT_MARGIN = 16;
const PREVIEW_ROW_HEIGHT = 60;
const PREVIEW_PADDING = 16;

function computePreviewPosition(
	anchor: HTMLElement,
	itemCount: number,
): PreviewPosition {
	const rect = anchor.getBoundingClientRect();
	const viewportWidth = window.innerWidth;
	const viewportHeight = window.innerHeight;
	const width = Math.min(PREVIEW_WIDTH, viewportWidth - PREVIEW_VIEWPORT_MARGIN * 2);
	const visibleItems = Math.max(0, Math.min(5, itemCount));
	const estimatedHeight =
		PREVIEW_PADDING +
		(visibleItems > 0
			? visibleItems * PREVIEW_ROW_HEIGHT + Math.max(0, visibleItems - 1) * 4
			: 64);
	const gap = 12;

	let top = rect.top + rect.height / 2 - estimatedHeight / 2;
	top = Math.max(
		PREVIEW_VIEWPORT_MARGIN,
		Math.min(top, viewportHeight - estimatedHeight - PREVIEW_VIEWPORT_MARGIN),
	);

	const right = rect.right + gap;
	const left = rect.left - gap - width;
	const centered = Math.max(
		PREVIEW_VIEWPORT_MARGIN,
		Math.min(
			rect.left + (rect.width - width) / 2,
			viewportWidth - width - PREVIEW_VIEWPORT_MARGIN,
		),
	);

	return {
		top,
		left:
			right + width <= viewportWidth - PREVIEW_VIEWPORT_MARGIN
				? right
				: left >= PREVIEW_VIEWPORT_MARGIN
					? left
					: centered,
		width,
	};
}

function coverSrc(url?: string) {
	return url ? toWalunaImageUrl(url) : undefined;
}

export function useProfileHighlightPreview() {
	const previewRef = useRef<HTMLDivElement | null>(null);
	const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const rafRef = useRef<number | null>(null);
	const pendingSyncRef = useRef<{
		anchor: HTMLElement;
		itemCount: number;
	} | null>(null);
	const [preview, setPreview] = useState<PreviewState | null>(null);
	const [visible, setVisible] = useState(false);
	const [position, setPosition] = useState<PreviewPosition>({
		top: 0,
		left: 0,
		width: PREVIEW_WIDTH,
	});

	const clearTimer = useCallback(
		(ref: RefObject<ReturnType<typeof setTimeout> | null>) => {
			if (ref.current) clearTimeout(ref.current);
			ref.current = null;
		},
		[],
	);

	const syncPosition = useCallback(
		(anchor: HTMLElement, itemCount: number) => {
			if (!anchor.isConnected) return;
			pendingSyncRef.current = { anchor, itemCount };
			if (rafRef.current !== null) return;
			rafRef.current = requestAnimationFrame(() => {
				rafRef.current = null;
				const pending = pendingSyncRef.current;
				pendingSyncRef.current = null;
				if (!pending || !pending.anchor.isConnected) return;
				setPosition(
					computePreviewPosition(pending.anchor, pending.itemCount),
				);
			});
		},
		[],
	);

	const closePreview = useCallback(() => {
		clearTimer(openTimerRef);
		clearTimer(closeTimerRef);
		clearTimer(exitTimerRef);
		setVisible(false);
		setPreview(null);
	}, [clearTimer]);

	const openPreview = useCallback(
		(selection: ProfileHighlightSelection, anchor: HTMLElement, immediate = false) => {
			if (typeof window === "undefined") return;
			clearTimer(openTimerRef);
			clearTimer(closeTimerRef);
			clearTimer(exitTimerRef);
			const show = () => {
				setPosition(computePreviewPosition(anchor, selection.items.length));
				setPreview({ selection, anchor });
				setVisible(true);
			};
			if (immediate || preview) {
				show();
				return;
			}
			openTimerRef.current = setTimeout(show, PREVIEW_OPEN_DELAY);
		},
		[clearTimer, preview],
	);

	const scheduleClose = useCallback(() => {
		clearTimer(openTimerRef);
		clearTimer(closeTimerRef);
		clearTimer(exitTimerRef);
		closeTimerRef.current = setTimeout(() => {
			setVisible(false);
			exitTimerRef.current = setTimeout(() => {
				setPreview(null);
			}, PREVIEW_EXIT_DELAY);
		}, PREVIEW_CLOSE_DELAY);
	}, [clearTimer]);

	const keepOpen = useCallback(() => {
		clearTimer(closeTimerRef);
		clearTimer(exitTimerRef);
		setVisible(true);
	}, [clearTimer]);

	useEffect(
		() => () => {
			clearTimer(openTimerRef);
			clearTimer(closeTimerRef);
			clearTimer(exitTimerRef);
			if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
		},
		[clearTimer],
	);

	useEffect(() => {
		if (!preview) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				event.stopPropagation();
				closePreview();
			}
		};
		const onPointerDown = (event: PointerEvent) => {
			const target = event.target;
			if (!(target instanceof Node)) return;
			if (previewRef.current?.contains(target)) return;
			if (preview.anchor.contains(target)) return;
			closePreview();
		};
		const onScrollOrResize = () => {
			const anchor = preview.anchor;
			if (!anchor.isConnected) {
				closePreview();
				return;
			}
			const rect = anchor.getBoundingClientRect();
			if (
				rect.bottom < 0 ||
				rect.top > window.innerHeight ||
				rect.right < 0 ||
				rect.left > window.innerWidth
			) {
				closePreview();
				return;
			}
			syncPosition(anchor, preview.selection.items.length);
		};
		window.addEventListener("keydown", onKeyDown);
		document.addEventListener("pointerdown", onPointerDown);
		window.addEventListener("resize", onScrollOrResize);
		window.addEventListener("scroll", onScrollOrResize, true);
		return () => {
			window.removeEventListener("keydown", onKeyDown);
			document.removeEventListener("pointerdown", onPointerDown);
			window.removeEventListener("resize", onScrollOrResize);
			window.removeEventListener("scroll", onScrollOrResize, true);
		};
	}, [closePreview, preview, syncPosition]);

	return {
		preview,
		visible,
		position,
		previewRef,
		openPreview,
		scheduleClose,
		keepOpen,
		closePreview,
	};
}

function PreviewRow({ item, index }: { item: ProfileAnimeHighlight; index: number }) {
	const src = coverSrc(item.coverUrl);
	const content = (
		<>
			<span className="relative flex h-13 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-900">
				{src ? (
					<img
						src={src}
						alt=""
						loading="eager"
						decoding="async"
						draggable={false}
						className="size-full transform-gpu object-cover transition-transform duration-200 group-hover:scale-[1.04]"
					/>
				) : (
					<span className="text-[10px] font-semibold tabular-nums text-zinc-600">
						{index + 1}
					</span>
				)}
			</span>
			<span className="min-w-0 flex-1 text-left text-xs font-medium leading-snug text-zinc-200 transition-colors duration-150 group-hover:text-white">
				<span className="line-clamp-2">{item.title}</span>
			</span>
		</>
	);
	const className =
		"group flex w-full transform-gpu items-center justify-start gap-3 rounded-xl px-2 py-1.5 text-left outline-none transition-colors duration-150 hover:bg-white/[0.06] focus-visible:bg-white/[0.06] focus-visible:ring-1 focus-visible:ring-white/15";
	return /^\d+$/.test(item.animeId) ? (
		<Link
			to="/info/$id"
			params={{ id: item.animeId }}
			search={{ source: "anilist" as const }}
			className={className}
		>
			{content}
		</Link>
	) : (
		<div className={className}>{content}</div>
	);
}

export function ProfileHighlightPreview({
	preview,
	visible,
	position,
	previewRef,
	onKeepOpen,
	onLeave,
}: {
	preview: PreviewState | null;
	visible: boolean;
	position: PreviewPosition;
	previewRef: RefObject<HTMLDivElement | null>;
	accent?: string;
	onKeepOpen: () => void;
	onLeave: () => void;
}) {
	const { t } = useI18n();
	const items = useMemo(
		() => (preview?.selection.items ?? []).slice(0, 5),
		[preview],
	);
	if (!preview || typeof document === "undefined") return null;

	const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
		const next = event.relatedTarget;
		if (next instanceof Node && event.currentTarget.contains(next)) return;
		onLeave();
	};

	return createPortal(
		<div
			ref={previewRef}
			role="dialog"
			aria-label={preview.selection.label}
			style={
				{
					transform: visible
						? `translate3d(${position.left}px, ${position.top}px, 0) scale3d(1, 1, 1)`
						: `translate3d(${position.left}px, ${position.top}px, 0) scale3d(0.97, 0.97, 1)`,
					width: position.width,
				} satisfies CSSProperties
			}
			onMouseEnter={onKeepOpen}
			onMouseLeave={onLeave}
			onFocus={onKeepOpen}
			onBlur={handleBlur}
			className={cn(
				"waluna-profile-preview fixed left-0 top-0 z-[9999] isolate transform-gpu overflow-hidden rounded-2xl bg-[#0b0b0e]/95 p-2 text-zinc-100 shadow-[0_24px_64px_-16px_rgba(0,0,0,0.92)] ring-1 ring-white/[0.06] backdrop-blur-md [backface-visibility:hidden] motion-safe:transition-[opacity,transform] motion-safe:duration-150 motion-safe:ease-out",
				visible
					? "pointer-events-auto opacity-100"
					: "pointer-events-none opacity-0",
			)}
		>
			{items.length > 0 ? (
				<div className="flex flex-col gap-1">
					{items.map((item, index) => (
						<PreviewRow
							key={`${item.animeId}-${index}`}
							item={item}
							index={index}
						/>
					))}
				</div>
			) : (
				<div className="flex min-h-[64px] items-center justify-center px-4 text-center">
					<p className="text-[11px] text-zinc-500">
						{preview.selection.emptyLabel ?? t("profileOverview.emptyHighlight")}
					</p>
				</div>
			)}
		</div>,
		document.body,
	);
}
