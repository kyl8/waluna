import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { clamp, formatTime } from "./luna-player-utils";

export interface TimelineBufferedRange {
	start: number;
	end: number;
}

export interface TimelineChapter {
	time: number;
	title?: string | null;
}

export interface TimelineThumbnailFrame {
	width: number;
	height: number;
	rgba: Uint8ClampedArray;
}

interface LunaTimelineProps {
	displayTime: number;
	duration: number;
	durationLabel: string;
	seekProgress: number;
	bufferedRanges?: TimelineBufferedRange[];
	bufferedUntil?: number | null;
	chapters?: TimelineChapter[];
	videoAspect?: number | null;
	onRequestThumbnail?: (
		timeSeconds: number,
	) => Promise<TimelineThumbnailFrame | null>;
	getCachedThumbnail?: (timeSeconds: number) => TimelineThumbnailFrame | null;
	onDragStart: () => void;
	onDragChange: (time: number) => void;
	onDragFinish: (time: number) => void;
	onDragCancel?: () => void;
}

interface HoverState {
	time: number;
	ratio: number;
	trackWidth: number;
}

interface ChapterSegment {
	start: number;
	end: number;
	title?: string | null;
}

interface ThumbState {
	bucket: number;
	frame: TimelineThumbnailFrame;
}

const PREVIEW_MAX_WIDTH = 220;
const PREVIEW_MAX_HEIGHT = 124;

function thumbnailStepForDuration(duration: number): number {
	if (duration > 3600) return 10;
	if (duration > 600) return 4;
	return 1;
}

function quantizeThumbnailBucket(timeSeconds: number, step: number): number {
	const safe = Math.max(0, timeSeconds);
	return Math.round(safe / step) * step;
}

function computePreviewBox(
	frame: TimelineThumbnailFrame | null,
	aspect?: number | null,
) {
	const safeAspect =
		frame && frame.height > 0
			? frame.width / frame.height
			: aspect && Number.isFinite(aspect) && aspect > 0.25 && aspect < 4.5
				? aspect
				: 16 / 9;
	if (PREVIEW_MAX_WIDTH / safeAspect <= PREVIEW_MAX_HEIGHT) {
		return {
			width: PREVIEW_MAX_WIDTH,
			height: Math.round(PREVIEW_MAX_WIDTH / safeAspect),
		};
	}
	return {
		width: Math.round(PREVIEW_MAX_HEIGHT * safeAspect),
		height: PREVIEW_MAX_HEIGHT,
	};
}

export function LunaTimeline({
	displayTime,
	duration,
	durationLabel,
	seekProgress,
	bufferedRanges,
	bufferedUntil,
	chapters,
	videoAspect,
	onRequestThumbnail,
	getCachedThumbnail,
	onDragStart,
	onDragChange,
	onDragFinish,
	onDragCancel,
}: LunaTimelineProps) {
	const { t } = useI18n();
	const max = Math.max(1, duration || 1);
	const trackRef = useRef<HTMLDivElement>(null);
	const thumbCanvasRef = useRef<HTMLCanvasElement>(null);
	const [hover, setHover] = useState<HoverState | null>(null);
	const [dragging, setDragging] = useState(false);
	const [thumbState, setThumbState] = useState<ThumbState | null>(null);
	const [thumbLoading, setThumbLoading] = useState(false);

	const latestSeq = useRef(0);
	const latestBucket = useRef<number | null>(null);
	const thumbStateRef = useRef<ThumbState | null>(null);
	thumbStateRef.current = thumbState;
	const debounceTimer = useRef<number | null>(null);
	const spinnerTimer = useRef<number | null>(null);
	const mounted = useRef(true);
	const requestRef = useRef(onRequestThumbnail);
	requestRef.current = onRequestThumbnail;
	const cachedLookupRef = useRef(getCachedThumbnail);
	cachedLookupRef.current = getCachedThumbnail;

	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
			if (debounceTimer.current !== null) {
				window.clearTimeout(debounceTimer.current);
				debounceTimer.current = null;
			}
			if (spinnerTimer.current !== null) {
				window.clearTimeout(spinnerTimer.current);
				spinnerTimer.current = null;
			}
		};
	}, []);

	// Reset preview frame when the thumbnail provider changes (e.g. new episode).
	useEffect(() => {
		setThumbState(null);
		setThumbLoading(false);
		latestBucket.current = null;
		latestSeq.current += 1;
	}, [onRequestThumbnail]);

	const normalizedBuffers = useMemo(() => {
		if (duration <= 0) return [];
		if (bufferedRanges && bufferedRanges.length > 0) {
			return bufferedRanges
				.map((range) => ({
					start: clamp(range.start, 0, max),
					end: clamp(range.end, 0, max),
				}))
				.filter((range) => range.end > range.start);
		}
		if (
			typeof bufferedUntil === "number" &&
			Number.isFinite(bufferedUntil) &&
			bufferedUntil > 0
		) {
			return [{ start: 0, end: clamp(bufferedUntil, 0, max) }];
		}
		return [];
	}, [bufferedRanges, bufferedUntil, duration, max]);

	const sortedChapters = useMemo(() => {
		if (!chapters || chapters.length === 0 || duration <= 0) return [];
		return chapters
			.filter(
				(chapter) =>
					Number.isFinite(chapter.time) &&
					chapter.time >= 0 &&
					chapter.time < max,
			)
			.sort((a, b) => a.time - b.time);
	}, [chapters, duration, max]);

	// Build distinct chapter segments separated by real transparent gaps (video editor style).
	const segments = useMemo<ChapterSegment[]>(() => {
		const cuts = sortedChapters.filter(
			(chapter) => chapter.time > 0.5 && chapter.time < max - 0.5,
		);
		if (cuts.length === 0) {
			return [{ start: 0, end: max, title: sortedChapters[0]?.title }];
		}
		const out: ChapterSegment[] = [];
		let cursor = 0;
		let currentTitle =
			sortedChapters[0] && sortedChapters[0].time <= 0.5
				? sortedChapters[0].title
				: null;
		for (const cut of cuts) {
			if (cut.time > cursor + 0.25) {
				out.push({ start: cursor, end: cut.time, title: currentTitle });
				cursor = cut.time;
			}
			currentTitle = cut.title;
		}
		if (max > cursor + 0.1) {
			out.push({ start: cursor, end: max, title: currentTitle });
		}
		return out.length > 0 ? out : [{ start: 0, end: max }];
	}, [sortedChapters, max]);

	const previewRatio = dragging
		? clamp(displayTime / max, 0, 1)
		: (hover?.ratio ?? null);
	const previewTime = dragging
		? clamp(displayTime, 0, max)
		: (hover?.time ?? null);
	const previewTrackWidth =
		hover?.trackWidth || trackRef.current?.clientWidth || 0;

	const activeChapter = useMemo(() => {
		if (previewTime === null || sortedChapters.length === 0) return null;
		let matched: TimelineChapter | null = null;
		for (const chapter of sortedChapters) {
			if (chapter.time <= previewTime + 0.05) {
				matched = chapter;
			} else {
				break;
			}
		}
		const title = matched?.title?.trim();
		return title ? title : null;
	}, [previewTime, sortedChapters]);

	const thumbStep = thumbnailStepForDuration(duration);
	const currentBucket =
		previewTime !== null ? quantizeThumbnailBucket(previewTime, thumbStep) : null;
	const isCurrentBucketBuffered =
		currentBucket !== null &&
		normalizedBuffers.some(
			(range) =>
				currentBucket >= range.start - 1 && currentBucket <= range.end + 1,
		);
	const isBufferedRef = useRef(false);
	isBufferedRef.current = isCurrentBucketBuffered;

	useEffect(() => {
		const clearTimers = () => {
			if (debounceTimer.current !== null) {
				window.clearTimeout(debounceTimer.current);
				debounceTimer.current = null;
			}
			if (spinnerTimer.current !== null) {
				window.clearTimeout(spinnerTimer.current);
				spinnerTimer.current = null;
			}
		};
		if (currentBucket === null || duration <= 0 || !requestRef.current) {
			clearTimers();
			setThumbLoading(false);
			return;
		}
		latestBucket.current = currentBucket;
		const cached = cachedLookupRef.current?.(currentBucket) ?? null;
		if (cached) {
			clearTimers();
			setThumbLoading(false);
			setThumbState((prev) =>
				prev?.bucket === currentBucket && prev.frame === cached
					? prev
					: { bucket: currentBucket, frame: cached },
			);
			return;
		}

		clearTimers();
		// Only show the dimmed loading state + spinner if the seek actually takes >250ms,
		// so fast local/cached seeks never flash a loading indicator.
		spinnerTimer.current = window.setTimeout(() => {
			spinnerTimer.current = null;
			if (mounted.current) setThumbLoading(true);
		}, 250);
		const delay =
			thumbStateRef.current === null
				? 0
				: isBufferedRef.current
					? 16
					: 50;
		debounceTimer.current = window.setTimeout(() => {
			debounceTimer.current = null;
			const target = latestBucket.current;
			const fn = requestRef.current;
			if (target === null || !fn || !mounted.current) return;
			const seq = ++latestSeq.current;
			void fn(target).then((frame) => {
				if (!mounted.current) return;
				if (frame) {
					const activeTarget = latestBucket.current;
					const noPreviewYet = thumbStateRef.current === null;
					if (
						noPreviewYet ||
						seq === latestSeq.current ||
						(activeTarget !== null &&
							Math.abs(activeTarget - target) <= thumbStep * 2)
					) {
						if (seq === latestSeq.current && spinnerTimer.current !== null) {
							window.clearTimeout(spinnerTimer.current);
							spinnerTimer.current = null;
						}
						setThumbState({ bucket: target, frame });
						if (seq === latestSeq.current) {
							setThumbLoading(false);
						}
					}
				} else if (seq === latestSeq.current) {
					if (spinnerTimer.current !== null) {
						window.clearTimeout(spinnerTimer.current);
						spinnerTimer.current = null;
					}
					setThumbLoading(false);
				}
			});
		}, delay);
	}, [currentBucket, duration, thumbStep]);

	const thumb = thumbState?.frame ?? null;
	const thumbStale =
		thumbState !== null &&
		currentBucket !== null &&
		Math.abs(thumbState.bucket - currentBucket) > thumbStep * 2;
	const previewVisible = previewTime !== null;
	useEffect(() => {
		const canvas = thumbCanvasRef.current;
		if (!previewVisible || !canvas || !thumb || typeof ImageData === "undefined")
			return;
		if (canvas.width !== thumb.width) canvas.width = thumb.width;
		if (canvas.height !== thumb.height) canvas.height = thumb.height;
		const ctx = canvas.getContext("2d", { alpha: false });
		if (!ctx) return;
		ctx.putImageData(
			new ImageData(
				thumb.rgba as Uint8ClampedArray<ArrayBuffer>,
				thumb.width,
				thumb.height,
			),
			0,
			0,
		);
	}, [thumb, previewVisible]);

	const updateHoverFromPointer = (clientX: number) => {
		const track = trackRef.current;
		if (!track || duration <= 0) return;
		const rect = track.getBoundingClientRect();
		if (rect.width <= 0) return;
		const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
		setHover({
			time: ratio * max,
			ratio,
			trackWidth: rect.width,
		});
	};

	const hasThumbCard = Boolean(thumb);
	const previewBox = computePreviewBox(thumb, videoAspect);
	const tooltipHalfWidth = hasThumbCard ? previewBox.width / 2 : 52;
	const tooltipLeftStyle =
		previewRatio !== null
			? previewTrackWidth > tooltipHalfWidth * 2
				? `${clamp(
						previewRatio * previewTrackWidth,
						tooltipHalfWidth,
						previewTrackWidth - tooltipHalfWidth,
					)}px`
				: `${clamp(previewRatio * 100, 10, 90)}%`
			: undefined;

	const currentPlayedTime = (clamp(seekProgress, 0, 100) / 100) * max;

	return (
		<div className="flex w-full items-center gap-3">
			<span className="min-w-[38px] text-center text-xs font-medium tabular-nums text-zinc-300">
				{formatTime(displayTime)}
			</span>
			<div
				ref={trackRef}
				className="group/slider relative flex h-5 flex-1 touch-none cursor-pointer items-center"
				onPointerMove={(event) => updateHoverFromPointer(event.clientX)}
				onPointerEnter={(event) => updateHoverFromPointer(event.clientX)}
				onPointerLeave={() => {
					if (!dragging) setHover(null);
				}}
			>
				{previewTime !== null && tooltipLeftStyle && (
					<div
						data-timeline-preview
						className="pointer-events-none absolute bottom-full z-30 mb-3 -translate-x-1/2"
						style={{ left: tooltipLeftStyle }}
					>
						{thumb ? (
							<div
								className="relative overflow-hidden rounded-xl bg-black shadow-[0_14px_36px_rgba(0,0,0,0.75)]"
								style={{
									width: `${previewBox.width}px`,
									height: `${previewBox.height}px`,
								}}
							>
								<canvas
									ref={thumbCanvasRef}
									width={thumb.width}
									height={thumb.height}
									className={cn(
										"block size-full object-cover transition-opacity duration-150",
										thumbStale && thumbLoading ? "opacity-35" : "opacity-100",
									)}
								/>
								{thumbStale && thumbLoading && (
									<div className="pointer-events-none absolute inset-0 flex items-center justify-center">
										<span className="h-4 w-4 animate-spin rounded-full border-2 border-white/25 border-t-white/90" />
									</div>
								)}
								<div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-gradient-to-t from-black/90 via-black/45 to-transparent px-3 pb-2 pt-7">
									{activeChapter ? (
										<span
											data-timeline-chapter-title
											className="min-w-0 truncate text-[12px] font-semibold leading-tight text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]"
										>
											{activeChapter}
										</span>
									) : (
										<span />
									)}
									<span
										data-timeline-hover-time
										className="shrink-0 text-[11px] font-medium leading-tight tabular-nums text-white/85 drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]"
									>
										{formatTime(previewTime)}
									</span>
								</div>
							</div>
						) : (
							<div className="flex flex-col items-center gap-0.5 rounded-lg bg-zinc-950/90 px-3 py-1.5 text-center shadow-xl">
								{activeChapter && (
									<span
										data-timeline-chapter-title
										className="max-w-[220px] truncate text-[12px] font-semibold leading-tight text-white"
									>
										{activeChapter}
									</span>
								)}
								<span
									data-timeline-hover-time
									className="text-[11px] font-medium leading-tight tabular-nums text-zinc-300"
								>
									{formatTime(previewTime)}
								</span>
							</div>
						)}
					</div>
				)}
				<div className="relative flex w-full items-center gap-[3px]">
					{segments.map((segment, segIndex) => {
						const span = Math.max(0.001, segment.end - segment.start);
						const isHoveredSegment =
							previewTime !== null &&
							previewTime >= segment.start &&
							previewTime <= segment.end;
						const playedRatio = clamp(
							(currentPlayedTime - segment.start) / span,
							0,
							1,
						);
						const hoverRatio =
							hover && !dragging
								? clamp((hover.time - segment.start) / span, 0, 1)
								: 0;
						const segBuffers = normalizedBuffers
							.map((range) => ({
								start: Math.max(segment.start, range.start),
								end: Math.min(segment.end, range.end),
							}))
							.filter((range) => range.end > range.start);

						return (
							<div
								key={`${segment.start}-${segment.end}-${segIndex}`}
								data-timeline-segment
								className={cn(
									"relative overflow-hidden rounded-[2px] bg-white/15 transition-[height] duration-150 first:rounded-l-full last:rounded-r-full",
									isHoveredSegment
										? "h-[6px]"
										: "h-[3px] group-hover/slider:h-[4px]",
								)}
								style={{ flex: `${span} 1 0%` }}
							>
								{segBuffers.map((range, bufIndex) => {
									const leftPct = ((range.start - segment.start) / span) * 100;
									const widthPct = ((range.end - range.start) / span) * 100;
									return (
										<div
											key={`${range.start}-${range.end}-${bufIndex}`}
											data-timeline-buffer
											className="pointer-events-none absolute inset-y-0 bg-white/30 transition-[left,width] duration-200"
											style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
										/>
									);
								})}
								{hoverRatio > 0 && (
									<div
										className="pointer-events-none absolute inset-y-0 left-0 bg-white/25"
										style={{ width: `${hoverRatio * 100}%` }}
									/>
								)}
								{playedRatio > 0 && (
									<div
										data-timeline-played
										className="pointer-events-none absolute inset-y-0 left-0 w-full origin-left scale-x-[var(--seg-progress)] bg-white"
										style={
											{
												"--seg-progress": playedRatio,
											} as React.CSSProperties
										}
									/>
								)}
							</div>
						);
					})}
				</div>
				<div
					className="pointer-events-none absolute top-1/2 z-10 h-3 w-3 -translate-x-1/2 -translate-y-1/2 scale-0 rounded-full bg-white opacity-0 shadow-[0_0_8px_rgba(255,255,255,0.45)] transition-[transform,opacity] group-hover/slider:scale-100 group-hover/slider:opacity-100"
					style={{ left: `${seekProgress}%` }}
				/>
				<input
					aria-label={t("player.controls.seek")}
					type="range"
					min={0}
					max={max}
					step={0.1}
					value={clamp(displayTime, 0, max)}
					onPointerDown={(event) => {
						setDragging(true);
						updateHoverFromPointer(event.clientX);
						onDragStart();
					}}
					onChange={(event) => onDragChange(Number(event.currentTarget.value))}
					onPointerUp={(event) => {
						setDragging(false);
						onDragFinish(
							Number((event.currentTarget as HTMLInputElement).value),
						);
					}}
					onPointerCancel={() => {
						setDragging(false);
						setHover(null);
						onDragCancel?.();
					}}
					onBlur={() => {
						setDragging(false);
						onDragCancel?.();
					}}
					onKeyDown={(event) => {
						if (event.key === "Enter")
							onDragFinish(
								Number((event.currentTarget as HTMLInputElement).value),
							);
					}}
					onKeyUp={(event) => {
						if (
							[
								"ArrowLeft",
								"ArrowRight",
								"ArrowUp",
								"ArrowDown",
								"PageUp",
								"PageDown",
								"Home",
								"End",
							].includes(event.key)
						) {
							onDragFinish(Number(event.currentTarget.value));
						}
					}}
					className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
				/>
			</div>
			<span className="min-w-[38px] text-center text-xs font-medium tabular-nums text-zinc-500">
				{durationLabel}
			</span>
		</div>
	);
}
