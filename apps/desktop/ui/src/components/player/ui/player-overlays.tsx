import { Loader2, X } from "lucide-react";
import {
	type ReactNode,
	type PointerEvent as ReactPointerEvent,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { formatUpNextRemaining } from "../utils/next-episode";

export function PlayerLoadingSpinner({
	progress = null,
	size = "medium",
	className,
}: {
	progress?: number | null;
	size?: "xsmall" | "small" | "medium" | "large";
	className?: string;
}) {
	const safeProgress =
		progress === null ? null : Math.max(0, Math.min(100, Math.round(progress)));

	return (
		<div
			className={cn(
				"relative grid shrink-0 place-items-center",
				size === "xsmall" && "size-2.5",
				size === "small" && "size-4",
				size === "medium" && "size-10",
				size === "large" && "size-20",
				className,
			)}
			aria-hidden="true"
		>
			<Loader2
				className={cn(
					"absolute inset-0 size-full animate-spin text-white/80",
					(size === "xsmall" || size === "small") && "stroke-[2.5]",
				)}
				aria-hidden="true"
			/>
			{safeProgress !== null && (
				<span
					className={cn(
						"font-semibold tabular-nums tracking-tight text-white/90",
						size === "large" ? "text-[13px]" : "text-[10px]",
					)}
				>
					{safeProgress}%
				</span>
			)}
		</div>
	);
}

export function PlayerSeekFeedback({
	direction,
}: {
	direction: "fwd" | "bwd" | null;
}) {
	return (
		<>
			{(["bwd", "fwd"] as const).map((dir) => (
				<div
					key={dir}
					className={cn(
						"absolute top-1/2 z-50 -translate-y-1/2 pointer-events-none transition-[opacity,transform] duration-200 ease-out",
						dir === "bwd" ? "left-[14%]" : "right-[14%]",
						direction === dir
							? "translate-x-0 opacity-100"
							: cn(
									"opacity-0",
									dir === "bwd" ? "-translate-x-3" : "translate-x-3",
								),
					)}
				>
					<div
						className={cn(
							"flex items-center gap-2.5 text-white drop-shadow-[0_1px_5px_rgba(0,0,0,0.9)]",
							dir === "fwd" && "flex-row-reverse",
						)}
					>
						<span className="h-px w-8 bg-gradient-to-r from-transparent to-white/80" />
						<span className="text-xl font-medium tracking-[-0.04em] tabular-nums">
							{dir === "bwd" ? "−10" : "+10"}
						</span>
					</div>
				</div>
			))}
		</>
	);
}

export function PlayerPausedTitle({
	title,
	logo,
	episodeTitle,
	className,
	children,
	active = true,
}: {
	title?: string;
	logo?: string;
	episodeTitle?: string;
	className?: string;
	children?: ReactNode;
	active?: boolean;
}) {
	const { t } = useI18n();
	return (
		<div
			data-visible={active ? "true" : "false"}
			className={cn(
				"waluna-paused-title absolute inset-0 z-[25] flex flex-col items-start justify-end px-10 pb-28 pointer-events-none transition-opacity duration-500 ease-out bg-gradient-to-t from-black/100 via-black/70 to-transparent",
				className,
			)}
		>
			{children}
			{title && (
				<>
					<span className="waluna-paused-label text-zinc-500 text-sm font-medium tracking-wide drop-shadow-lg">
						{t("player.paused.watching")}
					</span>
					{logo ? (
						<OptimizedImage
							src={logo}
							alt={title}
							variant="logo"
							priority
							placeholder="none"
							className="waluna-paused-logo mt-1 h-16 w-[min(520px,78vw)] bg-transparent md:h-24"
							imgClassName="object-contain object-left drop-shadow-xl"
							fallback={
								<h2 className="waluna-paused-logo mt-1 text-3xl font-bold text-white drop-shadow-xl md:text-4xl">
									{title}
								</h2>
							}
						/>
					) : (
						<h2 className="waluna-paused-logo mt-1 text-3xl font-bold text-white drop-shadow-xl md:text-4xl">
							{title}
						</h2>
					)}
				</>
			)}
			{episodeTitle && (
				<p className="waluna-paused-episode text-base font-medium text-zinc-500 mt-1.5 drop-shadow-md">
					{episodeTitle}
				</p>
			)}
		</div>
	);
}

export function PlayerSkipIntroButton({
	visible,
	controlsVisible,
	onSkip,
	label,
	className,
}: {
	visible: boolean;
	controlsVisible: boolean;
	onSkip: () => void;
	label?: string;
	className?: string;
}) {
	const { t } = useI18n();
	if (!visible) return null;

	return (
		<button
			type="button"
			onClick={onSkip}
			className={cn(
				"absolute right-6 z-40 rounded bg-zinc-300 px-5 py-2.5 text-sm font-semibold text-zinc-950 shadow-lg transition-[background-color,transform] hover:bg-zinc-200 active:scale-95",
				controlsVisible ? "bottom-36" : "bottom-8",
				className,
			)}
		>
			{label ?? t("player.skip.intro")}
		</button>
	);
}

export function PlayerNextEpisodeOverlay({
	episodeTitle,
	episodeNumber,
	thumbnail,
	secondsLeft,
	skippedFillers = 0,
	controlsVisible,
	onWatchNow,
	onCancel,
}: {
	episodeTitle: string;
	episodeNumber: number;
	thumbnail?: string;
	secondsLeft: number;
	skippedFillers?: number;
	controlsVisible: boolean;
	onWatchNow: () => void;
	onCancel: () => void;
}) {
	const { t } = useI18n();
	const hasDistinctTitle =
		Boolean(episodeTitle) &&
		episodeTitle !== `Episódio ${episodeNumber}` &&
		episodeTitle !== `Episode ${episodeNumber}` &&
		episodeTitle !==
			t("player.episodes.episodeNumber", { number: episodeNumber });
	return (
		<div
			role="dialog"
			aria-label={t("player.controls.nextEpisode")}
			className={cn(
				"waluna-overlay-font pointer-events-auto absolute right-6 z-[45] w-[min(320px,calc(100vw-3rem))] overflow-hidden rounded-xl bg-zinc-950/92 p-3 text-zinc-100 shadow-2xl backdrop-blur-md transition-[bottom,opacity,transform] duration-200",
				controlsVisible ? "bottom-28" : "bottom-6",
			)}
		>
			<div className="flex items-center gap-3">
				{thumbnail && (
					<OptimizedImage
						src={thumbnail}
						alt=""
						variant="poster"
						className="h-12 w-20 shrink-0 rounded-md bg-zinc-900"
						imgClassName="object-cover"
					/>
				)}
				<div className="min-w-0 flex-1">
					<div className="flex items-center justify-between gap-2">
						<span className="text-[11px] font-medium text-zinc-400">
							{t("player.upNext.inPrefix")}{" "}
							<span className="tabular-nums text-white/90">
								{formatUpNextRemaining(secondsLeft)}
							</span>
						</span>
						{skippedFillers > 0 && (
							<span className="text-[10px] text-zinc-400">
								{skippedFillers === 1
									? t("player.upNext.skippedFiller", { count: skippedFillers })
									: t("player.upNext.skippedFillers", {
											count: skippedFillers,
										})}
							</span>
						)}
					</div>
					<p className="mt-0.5 truncate text-xs font-semibold text-white">
						{t("player.episodes.epShort", { number: episodeNumber })}
						{hasDistinctTitle ? ` · ${episodeTitle}` : ""}
					</p>
				</div>
			</div>
			<div className="mt-2.5 flex items-center justify-end gap-1.5">
				<button
					type="button"
					onClick={onCancel}
					className="h-7 rounded-lg px-2.5 text-xs font-medium text-zinc-400 transition-[color,background-color] duration-150 hover:bg-white/[0.08] hover:text-zinc-100"
				>
					{t("common.cancel")}
				</button>
				<button
					type="button"
					onClick={onWatchNow}
					className="h-7 rounded-lg bg-zinc-300 px-3 text-xs font-semibold text-zinc-950 transition-[background-color,transform] duration-150 hover:bg-zinc-200 active:scale-[0.98]"
				>
					{t("player.upNext.watchNow")}
				</button>
			</div>
		</div>
	);
}

export function PlayerHudNotice({ message }: { message: string | null }) {
	if (!message) return null;
	return (
		<div
			role="status"
			aria-live="polite"
			className="pointer-events-none absolute left-1/2 top-14 z-50 -translate-x-1/2 rounded-lg bg-zinc-950/88 px-3 py-1.5 text-xs font-medium tabular-nums text-white/90 shadow-xl backdrop-blur-sm"
		>
			{message}
		</div>
	);
}

export interface PlayerOverlayFrame {
	x: number;
	y: number;
	width: number;
	height: number;
}

interface PlayerOverlayBounds {
	width: number;
	height: number;
	topInset?: number;
}

const STATS_MIN_WIDTH = 280;
const STATS_MIN_HEIGHT = 132;
const STATS_FRAME_STORAGE_KEY = "waluna-video-stats-frame-v1";
const STATS_INITIAL_FRAME: PlayerOverlayFrame = {
	x: 12,
	y: 12,
	width: 620,
	height: 480,
};

function clampNumber(value: number, min: number, max: number) {
	return Math.min(Math.max(value, min), Math.max(min, max));
}

function getTopSafeInset(): number {
	if (typeof document === "undefined" || typeof window === "undefined") {
		return 0;
	}
	const root = document.documentElement;
	if (root.dataset.walunaWindowControls !== "on") return 0;
	if (root.dataset.walunaFullscreen === "on" || document.fullscreenElement) {
		return 0;
	}
	const raw = window
		.getComputedStyle(root)
		.getPropertyValue("--waluna-titlebar-height")
		.trim();
	if (!raw) return 36;
	if (raw.endsWith("rem")) {
		const rems = Number.parseFloat(raw);
		const rootFontSize =
			Number.parseFloat(window.getComputedStyle(root).fontSize) || 16;
		return Number.isFinite(rems)
			? Math.max(0, Math.round(rems * rootFontSize))
			: 0;
	}
	const px = Number.parseFloat(raw);
	return Number.isFinite(px) ? Math.max(0, Math.round(px)) : 0;
}

function loadInitialOverlayFrame(
	storageKey: string,
	initialFrame: PlayerOverlayFrame,
): PlayerOverlayFrame {
	const topInset = getTopSafeInset();
	const fallback: PlayerOverlayFrame = {
		...initialFrame,
		y: topInset + initialFrame.y,
	};
	if (typeof window === "undefined") return fallback;
	try {
		const raw = window.localStorage.getItem(storageKey);
		if (!raw) return fallback;
		const parsed = JSON.parse(raw) as Partial<PlayerOverlayFrame> | null;
		if (
			parsed &&
			typeof parsed.x === "number" &&
			Number.isFinite(parsed.x) &&
			typeof parsed.y === "number" &&
			Number.isFinite(parsed.y) &&
			typeof parsed.width === "number" &&
			Number.isFinite(parsed.width) &&
			typeof parsed.height === "number" &&
			Number.isFinite(parsed.height)
		) {
			return {
				x: parsed.x,
				y: parsed.y,
				width: parsed.width,
				height: parsed.height,
			};
		}
	} catch {
		// Ignore corrupted storage entries.
	}
	return fallback;
}

function persistOverlayFrame(storageKey: string, frame: PlayerOverlayFrame) {
	if (typeof window === "undefined") return;
	try {
		window.localStorage.setItem(storageKey, JSON.stringify(frame));
	} catch {
		// Ignore storage quota / private mode errors.
	}
}

export function clampPlayerOverlayFrame(
	frame: PlayerOverlayFrame,
	bounds: PlayerOverlayBounds,
	minWidth = STATS_MIN_WIDTH,
	minHeight = STATS_MIN_HEIGHT,
): PlayerOverlayFrame {
	const availableWidth = Math.max(1, bounds.width);
	const availableHeight = Math.max(1, bounds.height);
	const minY = clampNumber(
		bounds.topInset ?? 0,
		0,
		Math.max(0, availableHeight - 1),
	);
	const usableHeight = Math.max(1, availableHeight - minY);
	const width = clampNumber(
		frame.width,
		Math.min(minWidth, availableWidth),
		availableWidth,
	);
	const height = clampNumber(
		frame.height,
		Math.min(minHeight, usableHeight),
		usableHeight,
	);

	return {
		x: clampNumber(frame.x, 0, availableWidth - width),
		y: clampNumber(frame.y, minY, availableHeight - height),
		width,
		height,
	};
}

export function resizePlayerOverlayFrame(
	frame: PlayerOverlayFrame,
	deltaX: number,
	deltaY: number,
	bounds: PlayerOverlayBounds,
	minWidth = STATS_MIN_WIDTH,
	minHeight = STATS_MIN_HEIGHT,
): PlayerOverlayFrame {
	const maxWidth = Math.max(1, bounds.width - frame.x);
	const maxHeight = Math.max(1, bounds.height - frame.y);
	return {
		...frame,
		width: clampNumber(
			frame.width + deltaX,
			Math.min(minWidth, maxWidth),
			maxWidth,
		),
		height: clampNumber(
			frame.height + deltaY,
			Math.min(minHeight, maxHeight),
			maxHeight,
		),
	};
}

export function useDraggableOverlayFrame({
	storageKey,
	initialFrame,
	minWidth = STATS_MIN_WIDTH,
	minHeight = STATS_MIN_HEIGHT,
}: {
	storageKey: string;
	initialFrame: PlayerOverlayFrame;
	minWidth?: number;
	minHeight?: number;
}) {
	const overlayRef = useRef<HTMLDivElement>(null);
	const scrollContainerRef = useRef<HTMLDivElement>(null);
	const pointerOperationRef = useRef<{
		mode: "move" | "resize";
		pointerId: number;
		startX: number;
		startY: number;
		frame: PlayerOverlayFrame;
		target: HTMLElement | null;
	} | null>(null);
	const [isDragging, setIsDragging] = useState(false);
	const [frame, setFrame] = useState<PlayerOverlayFrame>(() =>
		loadInitialOverlayFrame(storageKey, initialFrame),
	);
	const frameRef = useRef(frame);
	frameRef.current = frame;

	const getBounds = useCallback((): PlayerOverlayBounds => {
		const overlay = overlayRef.current;
		const parent = (overlay?.offsetParent ??
			overlay?.parentElement) as HTMLElement | null;
		return {
			width: parent?.clientWidth ?? window.innerWidth,
			height: parent?.clientHeight ?? window.innerHeight,
			topInset: getTopSafeInset(),
		};
	}, []);

	useEffect(() => {
		const overlay = overlayRef.current;
		const parent = (overlay?.offsetParent ??
			overlay?.parentElement) as HTMLElement | null;
		if (!parent) return;

		const keepInsidePlayer = () => {
			const bounds: PlayerOverlayBounds = {
				width: parent.clientWidth,
				height: parent.clientHeight,
				topInset: getTopSafeInset(),
			};
			setFrame((current) =>
				clampPlayerOverlayFrame(current, bounds, minWidth, minHeight),
			);
		};
		keepInsidePlayer();

		document.addEventListener("fullscreenchange", keepInsidePlayer);
		window.addEventListener("resize", keepInsidePlayer);

		const observer =
			typeof ResizeObserver !== "undefined"
				? new ResizeObserver(keepInsidePlayer)
				: null;
		observer?.observe(parent);
		return () => {
			document.removeEventListener("fullscreenchange", keepInsidePlayer);
			window.removeEventListener("resize", keepInsidePlayer);
			observer?.disconnect();
		};
	}, [minHeight, minWidth]);

	const updatePointerOperation = useCallback(
		(clientX: number, clientY: number) => {
			const operation = pointerOperationRef.current;
			if (!operation) return;
			const deltaX = clientX - operation.startX;
			const deltaY = clientY - operation.startY;
			const bounds = getBounds();

			const nextFrame =
				operation.mode === "move"
					? clampPlayerOverlayFrame(
							{
								...operation.frame,
								x: operation.frame.x + deltaX,
								y: operation.frame.y + deltaY,
							},
							bounds,
							minWidth,
							minHeight,
						)
					: resizePlayerOverlayFrame(
							operation.frame,
							deltaX,
							deltaY,
							bounds,
							minWidth,
							minHeight,
						);

			frameRef.current = nextFrame;
			setFrame(nextFrame);
		},
		[getBounds, minHeight, minWidth],
	);

	const finishPointerOperation = useCallback(
		(pointerId?: number) => {
			const operation = pointerOperationRef.current;
			if (!operation) return;
			if (pointerId !== undefined && operation.pointerId !== pointerId) return;
			pointerOperationRef.current = null;
			setIsDragging(false);
			persistOverlayFrame(storageKey, frameRef.current);
			if (
				operation.target &&
				typeof operation.target.hasPointerCapture === "function" &&
				operation.target.hasPointerCapture(operation.pointerId)
			) {
				operation.target.releasePointerCapture(operation.pointerId);
			}
		},
		[storageKey],
	);

	useEffect(() => {
		if (!isDragging) return;
		const onWindowPointerMove = (event: PointerEvent) => {
			if (pointerOperationRef.current?.pointerId !== event.pointerId) return;
			updatePointerOperation(event.clientX, event.clientY);
		};
		const onWindowPointerEnd = (event: PointerEvent) => {
			finishPointerOperation(event.pointerId);
		};
		window.addEventListener("pointermove", onWindowPointerMove);
		window.addEventListener("pointerup", onWindowPointerEnd);
		window.addEventListener("pointercancel", onWindowPointerEnd);
		return () => {
			window.removeEventListener("pointermove", onWindowPointerMove);
			window.removeEventListener("pointerup", onWindowPointerEnd);
			window.removeEventListener("pointercancel", onWindowPointerEnd);
		};
	}, [finishPointerOperation, isDragging, updatePointerOperation]);

	useEffect(() => {
		return () => {
			pointerOperationRef.current = null;
		};
	}, []);

	const beginPointerOperation = useCallback(
		(event: ReactPointerEvent<HTMLElement>, mode: "move" | "resize") => {
			if (event.button !== 0) return;
			if (mode === "move") {
				const target = event.target;
				if (
					target instanceof Element &&
					target.closest("button, a, input, [data-no-overlay-drag]")
				) {
					return;
				}
				const scrollEl = scrollContainerRef.current;
				if (
					scrollEl &&
					target === scrollEl &&
					scrollEl.scrollHeight > scrollEl.clientHeight &&
					event.clientX >=
						scrollEl.getBoundingClientRect().left + scrollEl.clientWidth
				) {
					return;
				}
			}

			event.preventDefault();
			event.stopPropagation();
			try {
				event.currentTarget.setPointerCapture?.(event.pointerId);
			} catch {
				// Synthetic pointer events in jsdom may reject pointer capture.
			}
			pointerOperationRef.current = {
				mode,
				pointerId: event.pointerId,
				startX: event.clientX,
				startY: event.clientY,
				frame: frameRef.current,
				target: event.currentTarget,
			};
			setIsDragging(true);
		},
		[],
	);

	const movePointerOperation = useCallback(
		(event: ReactPointerEvent<HTMLElement>) => {
			if (pointerOperationRef.current?.pointerId !== event.pointerId) return;
			updatePointerOperation(event.clientX, event.clientY);
		},
		[updatePointerOperation],
	);

	const endPointerOperation = useCallback(
		(event: ReactPointerEvent<HTMLElement>) => {
			finishPointerOperation(event.pointerId);
		},
		[finishPointerOperation],
	);

	return {
		overlayRef,
		scrollContainerRef,
		frame,
		isDragging,
		beginPointerOperation,
		movePointerOperation,
		endPointerOperation,
	};
}

export type PlayerStatsSection = {
	title: string;
	rows: { label: string; value: string }[];
};

export function PlayerStatsOverlay({
	nativeSections,
	onClose,
}: {
	nativeSections: PlayerStatsSection[];
	onClose: () => void;
}) {
	const { t } = useI18n();
	const {
		overlayRef,
		scrollContainerRef,
		frame,
		isDragging,
		beginPointerOperation,
		movePointerOperation,
		endPointerOperation,
	} = useDraggableOverlayFrame({
		storageKey: STATS_FRAME_STORAGE_KEY,
		initialFrame: STATS_INITIAL_FRAME,
	});

	const closeButton = (
		<button
			type="button"
			data-no-overlay-drag
			onClick={onClose}
			onMouseDown={(event) => event.stopPropagation()}
			onPointerDown={(event) => event.stopPropagation()}
			aria-label={t("player.stats.closeAria")}
			className="absolute right-1.5 top-1.5 z-10 flex size-8 items-center justify-center rounded-md text-zinc-300 transition-colors hover:bg-white/10 hover:text-zinc-100 focus-visible:outline-2 focus-visible:outline-zinc-400"
		>
			<X size={16} />
		</button>
	);

	return (
		<div
			ref={overlayRef}
			role="dialog"
			aria-label={t("player.stats.dialogAria")}
			data-waluna-no-window-drag
			onMouseDown={(event) => event.stopPropagation()}
			onPointerDown={(event) => beginPointerOperation(event, "move")}
			onPointerMove={movePointerOperation}
			onPointerUp={endPointerOperation}
			onPointerCancel={endPointerOperation}
			className={cn(
				"waluna-overlay-font @container pointer-events-auto absolute z-[60] flex min-h-0 flex-col overflow-hidden rounded-xl border border-white/10 bg-black/80 text-zinc-100 shadow-2xl backdrop-blur-sm select-none touch-none",
				isDragging ? "cursor-grabbing" : "cursor-grab",
			)}
			style={{
				left: frame.x,
				top: frame.y,
				width: frame.width,
				height: frame.height,
			}}
		>
			{closeButton}
			<div
				ref={scrollContainerRef}
				className="player-settings-scrollbar grid min-h-0 flex-1 grid-cols-1 content-start gap-x-5 gap-y-4 overflow-y-auto overscroll-contain py-3 pl-4 pr-10 @min-[36rem]:grid-cols-2"
			>
				{nativeSections.map(({ title, rows }) => (
					<section key={title} aria-label={title} className="min-w-0">
						<h3 className="mb-1.5 text-xs font-semibold tracking-tight text-zinc-100">
							{title}
						</h3>
						<dl className="space-y-1 text-[clamp(0.6875rem,1.95cqi,0.8125rem)] leading-snug">
							{rows.map(({ label, value }) => (
								<div
									key={label}
									className="grid grid-cols-1 items-baseline gap-x-2 @min-[15rem]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
								>
									<dt className="break-words font-normal text-zinc-400">
										{label}
									</dt>
									<dd className="break-words font-medium tabular-nums text-zinc-100">
										{value}
									</dd>
								</div>
							))}
						</dl>
					</section>
				))}
			</div>
			<button
				type="button"
				data-no-overlay-drag
				aria-label={t("player.stats.resizeAria")}
				className="absolute bottom-0 right-0 size-5 cursor-se-resize touch-none"
				onMouseDown={(event) => event.stopPropagation()}
				onPointerDown={(event) => {
					event.stopPropagation();
					beginPointerOperation(event, "resize");
				}}
				onPointerMove={movePointerOperation}
				onPointerUp={endPointerOperation}
				onPointerCancel={endPointerOperation}
			>
				<span
					aria-hidden="true"
					className="absolute bottom-1 right-1 size-2.5 border-b border-r border-white/35"
				/>
			</button>
		</div>
	);
}
