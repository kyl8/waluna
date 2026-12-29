import { invoke } from "@tauri-apps/api/core";
import {
	Maximize2,
	Pause,
	Play,
	SkipForward,
	Volume1,
	Volume2,
	VolumeX,
	X,
} from "lucide-react";
import {
	type KeyboardEvent as ReactKeyboardEvent,
	type PointerEvent as ReactPointerEvent,
	type ReactNode,
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { clamp, formatTime } from "../luna/luna-player-utils";
import {
	clampMiniplayerPosition,
	defaultMiniplayerPosition,
	loadStoredMiniplayerGeometry,
	MINIPLAYER_DEFAULT_WIDTH,
	MINIPLAYER_DRAG_THRESHOLD_PX,
	type MiniplayerPosition,
	miniplayerSizeForWidth,
	saveStoredMiniplayerGeometry,
} from "../utils/miniplayer-geometry";

const FRAME_PADDING_PX = 6;
const VIDEO_CORNER_RADIUS_PX = 8;

export function CompactSeekBar({
	currentTime,
	duration,
	onSeek,
	className,
}: {
	currentTime: number;
	duration: number;
	onSeek?: (timeSeconds: number) => void;
	className?: string;
}) {
	const { t } = useI18n();
	const trackRef = useRef<HTMLDivElement>(null);
	const [scrubTime, setScrubTime] = useState<number | null>(null);
	const [hoverState, setHoverState] = useState<{
		time: number;
		ratio: number;
	} | null>(null);
	const draggingPointerRef = useRef<number | null>(null);
	const lastSeekRef = useRef<number>(0);

	const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
	const displayTime =
		scrubTime !== null
			? clamp(scrubTime, 0, safeDuration || Number.MAX_SAFE_INTEGER)
			: clamp(Number.isFinite(currentTime) ? currentTime : 0, 0, safeDuration || Number.MAX_SAFE_INTEGER);
	const progressPct =
		safeDuration > 0 ? clamp((displayTime / safeDuration) * 100, 0, 100) : 0;

	const ratioFromClientX = useCallback((clientX: number) => {
		const el = trackRef.current;
		if (!el) return 0;
		const rect = el.getBoundingClientRect();
		if (rect.width <= 0) return 0;
		return clamp((clientX - rect.left) / rect.width, 0, 1);
	}, []);

	const handlePointerDown = useCallback(
		(event: ReactPointerEvent<HTMLDivElement>) => {
			if (event.button !== 0 || safeDuration <= 0 || !onSeek) return;
			event.stopPropagation();
			event.preventDefault();
			draggingPointerRef.current = event.pointerId;
			try {
				event.currentTarget.setPointerCapture?.(event.pointerId);
			} catch {
				// Ignore synthetic events in tests.
			}
			const ratio = ratioFromClientX(event.clientX);
			const nextTime = ratio * safeDuration;
			lastSeekRef.current = nextTime;
			setScrubTime(nextTime);
			setHoverState({ time: nextTime, ratio });
			onSeek(nextTime);
		},
		[onSeek, ratioFromClientX, safeDuration],
	);

	const handlePointerMove = useCallback(
		(event: ReactPointerEvent<HTMLDivElement>) => {
			if (safeDuration <= 0) return;
			const ratio = ratioFromClientX(event.clientX);
			const nextTime = ratio * safeDuration;
			setHoverState({ time: nextTime, ratio });
			if (draggingPointerRef.current === event.pointerId && onSeek) {
				event.stopPropagation();
				lastSeekRef.current = nextTime;
				setScrubTime(nextTime);
				onSeek(nextTime);
			}
		},
		[onSeek, ratioFromClientX, safeDuration],
	);

	const finishScrub = useCallback(
		(event: ReactPointerEvent<HTMLDivElement>, commit: boolean) => {
			if (draggingPointerRef.current !== event.pointerId) return;
			draggingPointerRef.current = null;
			event.stopPropagation();
			try {
				if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
					event.currentTarget.releasePointerCapture(event.pointerId);
				}
			} catch {
				// Ignore release errors.
			}
			if (commit && safeDuration > 0 && onSeek) {
				const ratio = ratioFromClientX(event.clientX);
				onSeek(ratio * safeDuration);
			}
			setScrubTime(null);
		},
		[onSeek, ratioFromClientX, safeDuration],
	);

	const handleKeyDown = useCallback(
		(event: ReactKeyboardEvent<HTMLDivElement>) => {
			if (safeDuration <= 0 || !onSeek) return;
			if (event.key === "ArrowLeft") {
				event.preventDefault();
				onSeek(clamp(displayTime - 5, 0, safeDuration));
			} else if (event.key === "ArrowRight") {
				event.preventDefault();
				onSeek(clamp(displayTime + 5, 0, safeDuration));
			}
		},
		[displayTime, onSeek, safeDuration],
	);

	const isScrubbing = scrubTime !== null;

	return (
		<div
			ref={trackRef}
			role="slider"
			tabIndex={0}
			data-no-mini-drag
			data-waluna-no-window-drag
			aria-label={t("player.controls.seek")}
			aria-valuemin={0}
			aria-valuemax={Math.round(safeDuration)}
			aria-valuenow={Math.round(displayTime)}
			aria-valuetext={formatTime(displayTime)}
			onClick={(event) => event.stopPropagation()}
			onDoubleClick={(event) => event.stopPropagation()}
			onPointerDown={handlePointerDown}
			onPointerMove={handlePointerMove}
			onPointerUp={(event) => finishScrub(event, true)}
			onPointerCancel={(event) => finishScrub(event, false)}
			onPointerLeave={() => {
				if (draggingPointerRef.current === null) setHoverState(null);
			}}
			onKeyDown={handleKeyDown}
			className={cn(
				"group/seek relative flex h-3.5 w-full cursor-pointer items-center touch-none select-none focus-visible:outline-none",
				className,
			)}
		>
			{hoverState && safeDuration > 0 && (
				<div
					className="pointer-events-none absolute bottom-full z-30 mb-1.5 -translate-x-1/2 rounded bg-zinc-950/92 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-white shadow-lg"
					style={{
						left: `${clamp(hoverState.ratio * 100, 8, 92)}%`,
					}}
				>
					{formatTime(hoverState.time)}
				</div>
			)}
			<div
				className={cn(
					"relative w-full overflow-hidden rounded-full bg-white/15 transition-[height] duration-150",
					isScrubbing ? "h-[4.5px]" : "h-[2.5px] group-hover/seek:h-[4px]",
				)}
			>
				{hoverState && !isScrubbing && (
					<div
						className="pointer-events-none absolute inset-y-0 left-0 bg-white/20"
						style={{ width: `${hoverState.ratio * 100}%` }}
					/>
				)}
				<div
					className="pointer-events-none absolute inset-y-0 left-0 rounded-full bg-white/90"
					style={{ width: `${progressPct}%` }}
				/>
			</div>
			<div
				className={cn(
					"pointer-events-none absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_6px_rgba(0,0,0,0.65)] transition-[transform,opacity] duration-150",
					isScrubbing
						? "scale-100 opacity-100"
						: "scale-0 opacity-0 group-hover/seek:scale-100 group-hover/seek:opacity-100",
				)}
				style={{ left: `${progressPct}%` }}
			/>
		</div>
	);
}

export function CompactVolumeControl({
	muted,
	volume,
	onMutedChange,
	onVolumeChange,
	className,
}: {
	muted: boolean;
	volume: number;
	onMutedChange: (muted: boolean) => void;
	onVolumeChange: (volume: number) => void;
	className?: string;
}) {
	const { t } = useI18n();
	const trackRef = useRef<HTMLDivElement>(null);
	const draggingPointerRef = useRef<number | null>(null);
	const effectiveVolume = muted ? 0 : clamp(volume, 0, 1);

	const applyClientX = useCallback(
		(clientX: number) => {
			const el = trackRef.current;
			if (!el) return;
			const rect = el.getBoundingClientRect();
			if (rect.width <= 0) return;
			const next = clamp((clientX - rect.left) / rect.width, 0, 1);
			if (muted && next > 0) onMutedChange(false);
			onVolumeChange(next);
		},
		[muted, onMutedChange, onVolumeChange],
	);

	return (
		<div
			data-no-mini-drag
			data-waluna-no-window-drag
			onClick={(event) => event.stopPropagation()}
			onDoubleClick={(event) => event.stopPropagation()}
			className={cn("group/vol flex items-center", className)}
		>
			<button
				type="button"
				data-no-mini-drag
				data-waluna-no-window-drag
				aria-label={
					effectiveVolume === 0
						? t("player.controls.unmute")
						: t("player.controls.mute")
				}
				title={
					effectiveVolume === 0
						? t("player.controls.unmute")
						: t("player.controls.mute")
				}
				onClick={(event) => {
					event.stopPropagation();
					onMutedChange(!muted);
				}}
				className="inline-flex size-7 items-center justify-center rounded-lg text-zinc-300 transition-[color,background-color] duration-150 hover:bg-white/[0.08] hover:text-white"
			>
				{effectiveVolume === 0 ? (
					<VolumeX size={13.5} />
				) : effectiveVolume < 0.5 ? (
					<Volume1 size={13.5} />
				) : (
					<Volume2 size={13.5} />
				)}
			</button>
			<div className="flex w-0 items-center overflow-hidden opacity-0 transition-[width,opacity,margin] duration-150 group-hover/vol:ml-1 group-hover/vol:w-14 group-hover/vol:opacity-100 group-focus-within/vol:ml-1 group-focus-within/vol:w-14 group-focus-within/vol:opacity-100">
				<div
					ref={trackRef}
					role="slider"
					tabIndex={0}
					data-no-mini-drag
					data-waluna-no-window-drag
					aria-label={t("player.controls.volume")}
					aria-valuemin={0}
					aria-valuemax={100}
					aria-valuenow={Math.round(effectiveVolume * 100)}
					onPointerDown={(event) => {
						if (event.button !== 0) return;
						event.stopPropagation();
						event.preventDefault();
						draggingPointerRef.current = event.pointerId;
						try {
							event.currentTarget.setPointerCapture?.(event.pointerId);
						} catch {
							// Ignore in tests.
						}
						applyClientX(event.clientX);
					}}
					onPointerMove={(event) => {
						if (draggingPointerRef.current !== event.pointerId) return;
						event.stopPropagation();
						applyClientX(event.clientX);
					}}
					onPointerUp={(event) => {
						if (draggingPointerRef.current !== event.pointerId) return;
						draggingPointerRef.current = null;
						event.stopPropagation();
						try {
							if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
								event.currentTarget.releasePointerCapture(event.pointerId);
							}
						} catch {
							// Ignore release errors.
						}
					}}
					onPointerCancel={(event) => {
						if (draggingPointerRef.current === event.pointerId) {
							draggingPointerRef.current = null;
						}
					}}
					onKeyDown={(event) => {
						if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
							event.preventDefault();
							onVolumeChange(clamp(effectiveVolume - 0.05, 0, 1));
						} else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
							event.preventDefault();
							if (muted) onMutedChange(false);
							onVolumeChange(clamp(effectiveVolume + 0.05, 0, 1));
						}
					}}
					className="relative flex h-4 w-full cursor-pointer items-center touch-none"
				>
					<div className="relative h-[3px] w-full overflow-hidden rounded-full bg-white/20">
						<div
							className="h-full rounded-full bg-white"
							style={{ width: `${effectiveVolume * 100}%` }}
						/>
					</div>
					<div
						className="pointer-events-none absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow"
						style={{ left: `${effectiveVolume * 100}%` }}
					/>
				</div>
			</div>
		</div>
	);
}

function getTopInsetPx(): number {
	if (typeof document === "undefined" || typeof window === "undefined") {
		return 0;
	}
	const root = document.documentElement;
	if (root.dataset.walunaWindowControls !== "on") return 0;
	const raw = window
		.getComputedStyle(root)
		.getPropertyValue("--waluna-titlebar-height")
		.trim();
	if (!raw) return 36;
	if (raw.endsWith("rem")) {
		const rems = Number.parseFloat(raw);
		const base = Number.parseFloat(window.getComputedStyle(root).fontSize) || 16;
		return Number.isFinite(rems) ? Math.max(0, Math.round(rems * base)) : 36;
	}
	const px = Number.parseFloat(raw);
	return Number.isFinite(px) ? Math.max(0, Math.round(px)) : 36;
}

function getViewport() {
	if (typeof window === "undefined") {
		return { width: 1280, height: 720, topInset: 36, margin: 12 };
	}
	return {
		width: window.innerWidth,
		height: window.innerHeight,
		topInset: getTopInsetPx(),
		margin: 12,
	};
}

interface MpvMiniplayerShellProps {
	title?: string;
	episodeTitle?: string;
	paused: boolean;
	currentTime?: number;
	duration?: number;
	muted?: boolean;
	volume?: number;
	hasNext: boolean;
	isWidMode: boolean;
	isTauriDesktop: boolean;
	videoContent: ReactNode;
	onTogglePlay: () => void;
	onSeek?: (timeSeconds: number) => void;
	onMutedChange?: (muted: boolean) => void;
	onVolumeChange?: (volume: number) => void;
	onNextEpisode?: () => void;
	onWheelVolume?: (deltaY: number) => void;
	onExpand: () => void;
	onClose: () => void;
}

export function MpvMiniplayerShell({
	title,
	episodeTitle,
	paused,
	currentTime = 0,
	duration = 0,
	muted = false,
	volume = 1,
	hasNext,
	isWidMode,
	isTauriDesktop,
	videoContent,
	onTogglePlay,
	onSeek,
	onMutedChange,
	onVolumeChange,
	onNextEpisode,
	onWheelVolume,
	onExpand,
	onClose,
}: MpvMiniplayerShellProps) {
	const { t } = useI18n();
	const videoBoxRef = useRef<HTMLDivElement>(null);
	const [width, setWidth] = useState<number>(() => {
		const stored = loadStoredMiniplayerGeometry();
		return miniplayerSizeForWidth(
			stored?.width ?? MINIPLAYER_DEFAULT_WIDTH,
			getViewport(),
		).width;
	});
	const size = miniplayerSizeForWidth(width, getViewport());
	const [position, setPosition] = useState<MiniplayerPosition>(() => {
		const viewport = getViewport();
		const initialSize = miniplayerSizeForWidth(width, viewport);
		const stored = loadStoredMiniplayerGeometry();
		if (stored && typeof stored.x === "number" && typeof stored.y === "number") {
			return clampMiniplayerPosition(
				{ x: stored.x, y: stored.y },
				initialSize,
				viewport,
			);
		}
		return defaultMiniplayerPosition(initialSize, viewport);
	});
	const [dragging, setDragging] = useState(false);

	const posRef = useRef(position);
	posRef.current = position;
	const widthRef = useRef(width);
	widthRef.current = width;
	const rafViewportRef = useRef(0);
	const suppressClickRef = useRef(false);
	const nativeDraggingRef = useRef(false);
	const nativeDragOriginRef = useRef<MiniplayerPosition>(position);

	const callbacksRef = useRef({
		onTogglePlay,
		onExpand,
		onWheelVolume,
	});
	callbacksRef.current = { onTogglePlay, onExpand, onWheelVolume };

	const dragOpRef = useRef<{
		mode: "move" | "resize";
		pointerId: number;
		startX: number;
		startY: number;
		originPos: MiniplayerPosition;
		originWidth: number;
		moved: boolean;
		target: HTMLElement | null;
	} | null>(null);

	const publishNativeViewport = useCallback(() => {
		if (!isTauriDesktop || !isWidMode || nativeDraggingRef.current) return;
		const box = videoBoxRef.current;
		if (!box) return;
		const rect = box.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return;
		const viewport = getViewport();
		const cardSize = miniplayerSizeForWidth(widthRef.current, viewport);
		const topLeftMin = clampMiniplayerPosition(
			{ x: -99999, y: -99999 },
			cardSize,
			viewport,
		);
		const bottomRightMax = clampMiniplayerPosition(
			{ x: 99999, y: 99999 },
			cardSize,
			viewport,
		);
		void invoke("waluna_mpv_set_viewport", {
			rect: {
				x: rect.left,
				y: rect.top,
				width: rect.width,
				height: rect.height,
				minX: topLeftMin.x + FRAME_PADDING_PX,
				minY: topLeftMin.y + FRAME_PADDING_PX,
				maxX: bottomRightMax.x + FRAME_PADDING_PX,
				maxY: bottomRightMax.y + FRAME_PADDING_PX,
				radius: VIDEO_CORNER_RADIUS_PX,
			},
		}).catch(() => {});
	}, [isTauriDesktop, isWidMode]);

	const syncNativeViewport = useCallback(() => {
		if (!isTauriDesktop || !isWidMode || nativeDraggingRef.current) return;
		window.cancelAnimationFrame(rafViewportRef.current);
		rafViewportRef.current = window.requestAnimationFrame(() => {
			publishNativeViewport();
		});
	}, [isTauriDesktop, isWidMode, publishNativeViewport]);

	useLayoutEffect(() => {
		publishNativeViewport();
	}, [position.x, position.y, size.width, size.height, publishNativeViewport]);

	useEffect(() => {
		const handleResize = () => {
			const viewport = getViewport();
			const nextSize = miniplayerSizeForWidth(widthRef.current, viewport);
			setWidth(nextSize.width);
			setPosition((current) =>
				clampMiniplayerPosition(current, nextSize, viewport),
			);
			syncNativeViewport();
		};
		window.addEventListener("resize", handleResize);
		const box = videoBoxRef.current;
		const ro =
			typeof ResizeObserver !== "undefined" && box
				? new ResizeObserver(() => syncNativeViewport())
				: null;
		if (box) ro?.observe(box);
		return () => {
			window.removeEventListener("resize", handleResize);
			ro?.disconnect();
			window.cancelAnimationFrame(rafViewportRef.current);
		};
	}, [syncNativeViewport]);

	// Listen to native Win32 surface events so dragging, clicking, double-clicking,
	// and wheel-volume work directly on the D3D11 video area with zero latency.
	useEffect(() => {
		if (!isTauriDesktop || !isWidMode) return;
		let cancelled = false;
		const unlisteners: Array<() => void> = [];

		void import("@tauri-apps/api/event")
			.then(async ({ listen }) => {
				if (cancelled) return;
				const uDrag = await listen<{
					phase?: string;
					deltaX?: number;
					deltaY?: number;
				}>("waluna:miniplayer-drag", (event) => {
					const { phase, deltaX = 0, deltaY = 0 } = event.payload ?? {};
					const viewport = getViewport();
					const currentSize = miniplayerSizeForWidth(widthRef.current, viewport);
					if (phase === "start") {
						nativeDragOriginRef.current = posRef.current;
						return;
					}
					if (phase === "move") {
						nativeDraggingRef.current = true;
						setDragging(true);
						const nextPos = clampMiniplayerPosition(
							{
								x: nativeDragOriginRef.current.x + deltaX,
								y: nativeDragOriginRef.current.y + deltaY,
							},
							currentSize,
							viewport,
						);
						posRef.current = nextPos;
						setPosition(nextPos);
						return;
					}
					if (phase === "end") {
						const nextPos = clampMiniplayerPosition(
							{
								x: nativeDragOriginRef.current.x + deltaX,
								y: nativeDragOriginRef.current.y + deltaY,
							},
							currentSize,
							viewport,
						);
						nativeDraggingRef.current = false;
						posRef.current = nextPos;
						setPosition(nextPos);
						setDragging(false);
						saveStoredMiniplayerGeometry({
							x: nextPos.x,
							y: nextPos.y,
							width: widthRef.current,
						});
						syncNativeViewport();
					}
				});
				const uClick = await listen("waluna:miniplayer-click", () => {
					callbacksRef.current.onTogglePlay();
				});
				const uDblClick = await listen("waluna:miniplayer-dblclick", () => {
					callbacksRef.current.onExpand();
				});
				const uWheel = await listen<{ delta?: number }>(
					"waluna:miniplayer-wheel",
					(event) => {
						const delta = Number(event.payload?.delta ?? 0);
						if (delta !== 0) {
							callbacksRef.current.onWheelVolume?.(delta > 0 ? -1 : 1);
						}
					},
				);
				if (cancelled) {
					uDrag();
					uClick();
					uDblClick();
					uWheel();
					return;
				}
				unlisteners.push(uDrag, uClick, uDblClick, uWheel);
			})
			.catch(() => {});

		return () => {
			cancelled = true;
			nativeDraggingRef.current = false;
			for (const unlisten of unlisteners) unlisten();
		};
	}, [isTauriDesktop, isWidMode, syncNativeViewport]);

	useEffect(() => {
		return () => {
			if (isTauriDesktop) {
				void invoke("waluna_mpv_set_viewport", { rect: null }).catch(() => {});
			}
		};
	}, [isTauriDesktop]);

	const applyPointerMove = useCallback((clientX: number, clientY: number) => {
		const op = dragOpRef.current;
		if (!op) return;
		const dx = clientX - op.startX;
		const dy = clientY - op.startY;
		if (!op.moved) {
			if (Math.hypot(dx, dy) < MINIPLAYER_DRAG_THRESHOLD_PX) return;
			op.moved = true;
			setDragging(true);
		}
		const viewport = getViewport();
		if (op.mode === "move") {
			const currentSize = miniplayerSizeForWidth(widthRef.current, viewport);
			const nextPos = clampMiniplayerPosition(
				{ x: op.originPos.x + dx, y: op.originPos.y + dy },
				currentSize,
				viewport,
			);
			posRef.current = nextPos;
			setPosition(nextPos);
		} else {
			const scaledDy = (dy * 16) / 9;
			const deltaWidth = Math.abs(dx) >= Math.abs(scaledDy) ? dx : scaledDy;
			const nextSize = miniplayerSizeForWidth(
				op.originWidth + deltaWidth,
				viewport,
			);
			const nextPos = clampMiniplayerPosition(op.originPos, nextSize, viewport);
			widthRef.current = nextSize.width;
			posRef.current = nextPos;
			setWidth(nextSize.width);
			setPosition(nextPos);
		}
	}, []);

	const finishPointerOp = useCallback((pointerId?: number) => {
		const op = dragOpRef.current;
		if (!op) return;
		if (pointerId !== undefined && op.pointerId !== pointerId) return;
		dragOpRef.current = null;
		setDragging(false);
		if (op.moved) {
			suppressClickRef.current = true;
			window.setTimeout(() => {
				suppressClickRef.current = false;
			}, 0);
			saveStoredMiniplayerGeometry({
				x: posRef.current.x,
				y: posRef.current.y,
				width: widthRef.current,
			});
		}
		if (
			op.target &&
			typeof op.target.hasPointerCapture === "function" &&
			op.target.hasPointerCapture(op.pointerId)
		) {
			op.target.releasePointerCapture(op.pointerId);
		}
	}, []);

	useEffect(() => {
		if (!dragging || nativeDraggingRef.current) return;
		const onMove = (event: PointerEvent) => {
			if (dragOpRef.current?.pointerId !== event.pointerId) return;
			applyPointerMove(event.clientX, event.clientY);
		};
		const onEnd = (event: PointerEvent) => {
			finishPointerOp(event.pointerId);
		};
		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onEnd);
		window.addEventListener("pointercancel", onEnd);
		return () => {
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", onEnd);
			window.removeEventListener("pointercancel", onEnd);
		};
	}, [applyPointerMove, dragging, finishPointerOp]);

	const beginPointerOp = useCallback(
		(event: ReactPointerEvent<HTMLElement>, mode: "move" | "resize") => {
			if (event.button !== 0) return;
			if (
				mode === "move" &&
				event.target instanceof Element &&
				event.target.closest("button, a, input, [data-no-mini-drag]")
			) {
				return;
			}
			event.stopPropagation();
			try {
				event.currentTarget.setPointerCapture?.(event.pointerId);
			} catch {
				// Ignore synthetic pointer events in tests.
			}
			dragOpRef.current = {
				mode,
				pointerId: event.pointerId,
				startX: event.clientX,
				startY: event.clientY,
				originPos: posRef.current,
				originWidth: widthRef.current,
				moved: mode === "resize",
				target: event.currentTarget,
			};
			if (mode === "resize") {
				event.preventDefault();
				setDragging(true);
			}
		},
		[],
	);

	const movePointerOp = useCallback(
		(event: ReactPointerEvent<HTMLElement>) => {
			if (dragOpRef.current?.pointerId !== event.pointerId) return;
			applyPointerMove(event.clientX, event.clientY);
		},
		[applyPointerMove],
	);

	const endPointerOp = useCallback(
		(event: ReactPointerEvent<HTMLElement>) => {
			finishPointerOp(event.pointerId);
		},
		[finishPointerOp],
	);

	const innerVideoWidth = Math.max(120, size.width - FRAME_PADDING_PX * 2);
	const videoHeight = Math.round((innerVideoWidth * 9) / 16);

	return (
		<section
			data-desktop-mpv-player
			data-waluna-miniplayer
			data-waluna-no-window-drag
			aria-label={t("player.controls.miniplayer")}
			onPointerDown={(event) => beginPointerOp(event, "move")}
			onPointerMove={movePointerOp}
			onPointerUp={endPointerOp}
			onPointerCancel={endPointerOp}
			onWheel={(event) => {
				if (onWheelVolume && event.deltaY !== 0) {
					onWheelVolume(event.deltaY);
				}
			}}
			className={cn(
				"group/mini pointer-events-auto fixed z-[280] flex flex-col overflow-hidden rounded-[14px] bg-[#0b0b0d]/96 p-1.5 text-zinc-100 shadow-[0_22px_56px_rgba(0,0,0,0.85)] select-none touch-none",
				dragging ? "cursor-grabbing" : "cursor-grab",
			)}
			style={{
				left: position.x,
				top: position.y,
				width: size.width,
			}}
		>
			<div
				ref={videoBoxRef}
				className={cn(
					"relative w-full shrink-0 overflow-hidden rounded-[8px]",
					isWidMode ? "bg-black/40" : "bg-black",
				)}
				style={{ height: videoHeight }}
				onClick={() => {
					if (suppressClickRef.current) return;
					onTogglePlay();
				}}
				onDoubleClick={() => {
					if (suppressClickRef.current) return;
					onExpand();
				}}
			>
				{videoContent}
			</div>

			<CompactSeekBar
				currentTime={currentTime}
				duration={duration}
				onSeek={onSeek}
				className="mt-0.5"
			/>

			<div className="relative flex h-9 shrink-0 items-center justify-between gap-1.5 px-1 pr-3">
				<div className="min-w-0 flex-1">
					<p className="truncate text-[12px] font-medium leading-tight text-zinc-100">
						{title || "Waluna"}
					</p>
					{episodeTitle && (
						<p className="mt-0.5 truncate text-[10.5px] leading-tight text-zinc-500">
							{episodeTitle}
						</p>
					)}
				</div>

				<div className="flex shrink-0 items-center gap-0.5">
					<button
						type="button"
						data-no-mini-drag
						aria-label={
							paused ? t("player.controls.play") : t("player.controls.pause")
						}
						title={
							paused ? t("player.controls.play") : t("player.controls.pause")
						}
						onClick={(event) => {
							event.stopPropagation();
							onTogglePlay();
						}}
						className="inline-flex size-7 items-center justify-center rounded-lg text-zinc-100 transition-[color,background-color] duration-150 hover:bg-white/[0.08] hover:text-white"
					>
						{paused ? (
							<Play size={13} className="fill-current" />
						) : (
							<Pause size={13} className="fill-current" />
						)}
					</button>
					{onMutedChange && onVolumeChange && (
						<CompactVolumeControl
							muted={muted}
							volume={volume}
							onMutedChange={onMutedChange}
							onVolumeChange={onVolumeChange}
						/>
					)}
					{hasNext && onNextEpisode && (
						<button
							type="button"
							data-no-mini-drag
							aria-label={t("player.controls.nextEpisode")}
							title={t("player.controls.nextEpisode")}
							onClick={(event) => {
								event.stopPropagation();
								onNextEpisode();
							}}
							className="inline-flex size-7 items-center justify-center rounded-lg text-zinc-400 transition-[color,background-color] duration-150 hover:bg-white/[0.08] hover:text-white"
						>
							<SkipForward size={13} />
						</button>
					)}
					<button
						type="button"
						data-no-mini-drag
						aria-label={t("player.mini.expandAria")}
						title={t("player.mini.expandTitle")}
						onClick={(event) => {
							event.stopPropagation();
							onExpand();
						}}
						className="inline-flex size-7 items-center justify-center rounded-lg text-zinc-400 transition-[color,background-color] duration-150 hover:bg-white/[0.08] hover:text-white"
					>
						<Maximize2 size={12.5} />
					</button>
					<button
						type="button"
						data-no-mini-drag
						aria-label={t("player.mini.closeAria")}
						title={t("common.close")}
						onClick={(event) => {
							event.stopPropagation();
							onClose();
						}}
						className="inline-flex size-7 items-center justify-center rounded-lg text-zinc-500 transition-[color,background-color] duration-150 hover:bg-white/[0.08] hover:text-zinc-100"
					>
						<X size={13.5} />
					</button>
				</div>
			</div>
			<button
				type="button"
				data-no-mini-drag
				aria-label={t("player.mini.resizeAria")}
				title={t("player.mini.resizeTitle")}
				onPointerDown={(event) => {
					event.stopPropagation();
					beginPointerOp(event, "resize");
				}}
				onPointerMove={movePointerOp}
				onPointerUp={endPointerOp}
				onPointerCancel={endPointerOp}
				className="absolute bottom-0 right-0 z-20 size-5 cursor-se-resize touch-none opacity-65 transition-opacity duration-150 hover:opacity-100"
			>
				<span
					aria-hidden="true"
					className="absolute bottom-1 right-1 size-2.5 border-b border-r border-white/45"
				/>
			</button>
		</section>
	);
}
