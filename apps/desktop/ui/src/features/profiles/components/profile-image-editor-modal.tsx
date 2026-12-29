import {
	Check,
	FlipHorizontal2,
	FlipVertical2,
	Loader2,
	Move,
	RotateCcw,
	X,
	ZoomIn,
	ZoomOut,
} from "lucide-react";
import {
	type PointerEvent as ReactPointerEvent,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
	DEFAULT_MEDIA_FRAMING,
	isDefaultMediaFraming,
	type ProfileMediaFraming,
	parseProfileMediaFraming,
	serializeProfileMediaFraming,
} from "../utils/profile-media-framing";

export type ProfileImageEditorKind = "avatar" | "banner";

interface ProfileImageEditorModalProps {
	kind: ProfileImageEditorKind;
	/** Original stored value (may contain an existing #wf=... framing hash). */
	rawValue: string;
	/** Resolved URL used to render the uncropped image in the editor. */
	displaySrc: string;
	onCancel: () => void;
	/** Returns the non-destructive value (original URL + optional #wf=...). */
	onApply: (nextValue: string) => void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 3;

function clamp(v: number, min: number, max: number) {
	return Math.max(min, Math.min(max, v));
}

export function ProfileImageEditorModal({
	kind,
	rawValue,
	displaySrc,
	onCancel,
	onApply,
}: ProfileImageEditorModalProps) {
	const { t } = useI18n();
	const isAvatar = kind === "avatar";
	const initial = useMemo(
		() => parseProfileMediaFraming(rawValue).framing,
		[rawValue],
	);

	const [framing, setFraming] = useState<ProfileMediaFraming>(initial);
	const [imgLoaded, setImgLoaded] = useState(false);
	const [naturalSize, setNaturalSize] = useState({ w: 0, h: 0 });
	const [frameSize, setFrameSize] = useState({ w: 0, h: 0 });
	const [dragging, setDragging] = useState(false);

	const backdropRef = useRef<HTMLDivElement | null>(null);
	const stageRef = useRef<HTMLDivElement | null>(null);
	const frameRef = useRef<HTMLDivElement | null>(null);
	const imgRef = useRef<HTMLImageElement | null>(null);
	const dragRef = useRef<{
		pointerId: number;
		startX: number;
		startY: number;
		originX: number;
		originY: number;
	} | null>(null);
	const rafRef = useRef<number | null>(null);
	const pendingXYRef = useRef<{ x: number; y: number } | null>(null);

	useEffect(() => {
		setFraming(initial);
	}, [initial]);

	useEffect(() => {
		const el = frameRef.current;
		if (!el) return;
		const update = () => {
			const rect = el.getBoundingClientRect();
			if (rect.width > 0 && rect.height > 0) {
				setFrameSize({ w: rect.width, h: rect.height });
			}
		};
		update();
		const ro = new ResizeObserver(update);
		ro.observe(el);
		return () => ro.disconnect();
	}, []);

	useEffect(() => {
		const img = imgRef.current;
		if (img && img.complete && img.naturalWidth > 0) {
			setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
			setImgLoaded(true);
		}
	}, [displaySrc]);

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") {
				e.stopPropagation();
				onCancel();
			}
		};
		const prevBody = document.body.style.overflow;
		const prevHtml = document.documentElement.style.overflow;
		document.body.style.overflow = "hidden";
		document.documentElement.style.overflow = "hidden";
		window.addEventListener("keydown", onKey, true);
		return () => {
			window.removeEventListener("keydown", onKey, true);
			document.body.style.overflow = prevBody;
			document.documentElement.style.overflow = prevHtml;
		};
	}, [onCancel]);

	// Native non-passive wheel listeners: React synthetic onWheel is passive in Chromium/WebView2,
	// so preventDefault() there gets ignored and leaks scroll to the page underneath.
	useEffect(() => {
		const backdrop = backdropRef.current;
		const stage = stageRef.current;
		if (!backdrop) return;

		const onBackdropWheel = (e: WheelEvent) => {
			e.preventDefault();
			e.stopPropagation();
		};
		const onStageWheel = (e: WheelEvent) => {
			e.preventDefault();
			e.stopPropagation();
			const delta = -e.deltaY * 0.0014;
			setFraming((prev) => ({
				...prev,
				zoom: clamp(Number((prev.zoom + delta).toFixed(3)), MIN_ZOOM, MAX_ZOOM),
			}));
		};

		stage?.addEventListener("wheel", onStageWheel, { passive: false });
		backdrop.addEventListener("wheel", onBackdropWheel, { passive: false });
		return () => {
			stage?.removeEventListener("wheel", onStageWheel);
			backdrop.removeEventListener("wheel", onBackdropWheel);
		};
	}, []);

	useEffect(
		() => () => {
			if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
		},
		[],
	);

	// Exact cover dimensions & available pan range (guaranteed 0 black edges)
	const geometry = useMemo(() => {
		const { w: fw, h: fh } = frameSize;
		const { w: nw, h: nh } = naturalSize;
		if (!fw || !fh || !nw || !nh) {
			return {
				baseW: fw || 1,
				baseH: fh || 1,
				overflowX: 0,
				overflowY: 0,
				offsetX: 0,
				offsetY: 0,
			};
		}
		const coverScale = Math.max(fw / nw, fh / nh);
		const baseW = nw * coverScale;
		const baseH = nh * coverScale;
		const drawW = baseW * framing.zoom;
		const drawH = baseH * framing.zoom;
		const overflowX = Math.max(0, drawW - fw);
		const overflowY = Math.max(0, drawH - fh);
		const offsetX = ((50 - framing.x) / 100) * overflowX;
		const offsetY = ((50 - framing.y) / 100) * overflowY;
		return { baseW, baseH, overflowX, overflowY, offsetX, offsetY };
	}, [frameSize, naturalSize, framing.x, framing.y, framing.zoom]);

	const handleReset = useCallback(() => {
		setFraming({ ...DEFAULT_MEDIA_FRAMING });
	}, []);

	const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
		if (e.button !== 0 || !imgLoaded) return;
		e.currentTarget.setPointerCapture?.(e.pointerId);
		setDragging(true);
		dragRef.current = {
			pointerId: e.pointerId,
			startX: e.clientX,
			startY: e.clientY,
			originX: framing.x,
			originY: framing.y,
		};
	};

	const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
		const drag = dragRef.current;
		if (!drag || drag.pointerId !== e.pointerId) return;
		const dx = e.clientX - drag.startX;
		const dy = e.clientY - drag.startY;
		const nextX =
			geometry.overflowX > 0.5
				? clamp(drag.originX - (dx / geometry.overflowX) * 100, 0, 100)
				: 50;
		const nextY =
			geometry.overflowY > 0.5
				? clamp(drag.originY - (dy / geometry.overflowY) * 100, 0, 100)
				: 50;
		pendingXYRef.current = { x: nextX, y: nextY };
		if (rafRef.current === null) {
			rafRef.current = requestAnimationFrame(() => {
				rafRef.current = null;
				const next = pendingXYRef.current;
				if (next) {
					setFraming((prev) => ({ ...prev, x: next.x, y: next.y }));
				}
			});
		}
	};

	const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
		const drag = dragRef.current;
		if (!drag || drag.pointerId !== e.pointerId) return;
		dragRef.current = null;
		setDragging(false);
		try {
			e.currentTarget.releasePointerCapture?.(e.pointerId);
		} catch {
			// Ignore release errors
		}
	};

	const handleApply = () => {
		onApply(serializeProfileMediaFraming(rawValue, framing));
	};

	const isDefault = isDefaultMediaFraming(framing);
	const canPan = geometry.overflowX > 1 || geometry.overflowY > 1;

	if (typeof document === "undefined") return null;

	return createPortal(
		<div
			ref={backdropRef}
			role="dialog"
			aria-modal="true"
			aria-label={
				isAvatar
					? t("profileEditor.adjustPhoto")
					: t("profileEditor.adjustBanner")
			}
			onPointerDown={(e) => e.stopPropagation()}
			onClick={(e) => {
				e.stopPropagation();
				onCancel();
			}}
			className="profile-modal-backdrop fixed inset-0 z-[280] flex items-center justify-center overflow-hidden overscroll-contain bg-black/80 px-4 py-8 backdrop-blur-sm"
		>
			<section
				onClick={(e) => e.stopPropagation()}
				className={cn(
					"profile-modal-panel flex w-full flex-col overflow-hidden rounded-2xl bg-[#0e0e11] shadow-2xl ring-1 ring-white/[0.08]",
					isAvatar ? "max-w-sm" : "max-w-2xl",
				)}
			>
				{/* Clean Header */}
				<div className="flex items-center justify-between px-5 py-3.5">
					<h3 className="text-sm font-semibold text-zinc-100">
						{isAvatar
							? t("profileEditor.adjustPhoto")
							: t("profileEditor.adjustBanner")}
					</h3>
					<button
						type="button"
						onClick={onCancel}
						aria-label={t("common.close")}
						className="flex size-7 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-white/[0.06] hover:text-zinc-100"
					>
						<X className="size-4" />
					</button>
				</div>

				{/* Non-destructive Interactive Stage: full image visible behind crisp frame cutout */}
				<div className="px-5">
					<div
						ref={stageRef}
						onPointerDown={handlePointerDown}
						onPointerMove={handlePointerMove}
						onPointerUp={handlePointerUp}
						onPointerCancel={handlePointerUp}
						className={cn(
							"relative flex w-full touch-none select-none items-center justify-center overflow-hidden rounded-xl bg-zinc-950",
							canPan
								? dragging
									? "cursor-grabbing"
									: "cursor-grab"
								: "cursor-default",
							isAvatar ? "h-[280px] p-7" : "h-[300px] px-4 py-12 sm:h-[340px]",
						)}
					>
						{/* Full uncropped image moving smoothly via GPU transform */}
						<img
							ref={imgRef}
							src={displaySrc}
							alt=""
							draggable={false}
							onLoad={(e) => {
								const el = e.currentTarget;
								setNaturalSize({
									w: el.naturalWidth,
									h: el.naturalHeight,
								});
								setImgLoaded(true);
							}}
							className={cn(
								"pointer-events-none max-w-none shrink-0 transform-gpu transition-opacity duration-150",
								imgLoaded ? "opacity-100" : "opacity-0",
							)}
							style={{
								width: `${geometry.baseW}px`,
								height: `${geometry.baseH}px`,
								transform: `translate3d(${geometry.offsetX}px, ${geometry.offsetY}px, 0) scale(${framing.zoom * (framing.flipX ? -1 : 1)}, ${framing.zoom * (framing.flipY ? -1 : 1)})`,
								transformOrigin: "50% 50%",
							}}
						/>

						{/* Highlighted visible area cutout (everything outside is softly dimmed) */}
						<div
							ref={frameRef}
							aria-hidden="true"
							className={cn(
								"pointer-events-none absolute z-10 ring-1 ring-white/35 transition-[box-shadow,border-color] duration-150",
								dragging && "ring-white/60",
								isAvatar
									? "size-56 rounded-full"
									: "inset-x-4 aspect-[16/5] rounded-xl",
							)}
							style={{
								boxShadow: "0 0 0 9999px rgba(9, 9, 11, 0.72)",
							}}
						>
							{!isAvatar && (
								<span className="absolute left-2.5 top-2 inline-flex items-center gap-1 rounded-md bg-black/55 px-2 py-0.5 text-[10px] font-medium text-zinc-200/90 backdrop-blur-xs">
									<Move className="size-2.5 text-zinc-400" />
									{t("profileEditor.bannerArea")}
								</span>
							)}
						</div>

						{!imgLoaded && (
							<div className="absolute inset-0 z-20 flex items-center justify-center bg-zinc-950/60 text-zinc-500">
								<Loader2 className="size-5 animate-spin" />
							</div>
						)}
					</div>
				</div>

				{/* Simple Waluna Controls */}
				<div className="mt-4 flex flex-wrap items-center justify-center gap-2.5 px-5">
					<div className="flex min-w-44 flex-1 items-center gap-2.5 rounded-xl bg-white/[0.04] px-3 py-2">
						<ZoomOut className="size-3.5 shrink-0 text-zinc-500" />
						<input
							type="range"
							min={MIN_ZOOM}
							max={MAX_ZOOM}
							step={0.01}
							value={framing.zoom}
							aria-label={t("profileEditor.zoomAria")}
							onChange={(e) =>
								setFraming((prev) => ({
									...prev,
									zoom: clamp(Number(e.target.value), MIN_ZOOM, MAX_ZOOM),
								}))
							}
							className="h-1 flex-1 cursor-pointer appearance-none rounded-full bg-zinc-700 accent-zinc-200"
						/>
						<ZoomIn className="size-3.5 shrink-0 text-zinc-500" />
						<span className="w-10 text-right font-mono text-[11px] tabular-nums text-zinc-400">
							{Math.round(framing.zoom * 100)}%
						</span>
					</div>

					<div className="flex items-center gap-1">
						<button
							type="button"
							title={t("profileEditor.flipHorizontal")}
							aria-label={t("profileEditor.flipHorizontal")}
							onClick={() =>
								setFraming((prev) => ({ ...prev, flipX: !prev.flipX }))
							}
							className={cn(
								"flex size-8 items-center justify-center rounded-lg transition-colors",
								framing.flipX
									? "bg-zinc-200 text-zinc-950"
									: "bg-white/[0.04] text-zinc-300 hover:bg-white/[0.08] hover:text-white",
							)}
						>
							<FlipHorizontal2 className="size-3.5" />
						</button>
						<button
							type="button"
							title={t("profileEditor.flipVertical")}
							aria-label={t("profileEditor.flipVertical")}
							onClick={() =>
								setFraming((prev) => ({ ...prev, flipY: !prev.flipY }))
							}
							className={cn(
								"flex size-8 items-center justify-center rounded-lg transition-colors",
								framing.flipY
									? "bg-zinc-200 text-zinc-950"
									: "bg-white/[0.04] text-zinc-300 hover:bg-white/[0.08] hover:text-white",
							)}
						>
							<FlipVertical2 className="size-3.5" />
						</button>
						<button
							type="button"
							disabled={isDefault}
							title={t("profileEditor.resetFramingTitle")}
							aria-label={t("profileEditor.resetFramingAria")}
							onClick={handleReset}
							className="flex size-8 items-center justify-center rounded-lg bg-white/[0.04] text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-white disabled:opacity-35"
						>
							<RotateCcw className="size-3.5" />
						</button>
					</div>
				</div>

				{/* Footer */}
				<div className="mt-4 flex items-center justify-end gap-2 px-5 pb-4 pt-1">
					<button
						type="button"
						onClick={onCancel}
						className="h-9 rounded-lg px-3.5 text-xs font-medium text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
					>
						{t("common.cancel")}
					</button>
					<button
						type="button"
						disabled={!imgLoaded}
						onClick={handleApply}
						className="inline-flex h-9 transform-gpu items-center gap-1.5 rounded-lg bg-zinc-200 px-4 text-xs font-semibold text-zinc-950 transition-[background-color,transform] duration-150 hover:bg-zinc-100 active:scale-[0.97] disabled:opacity-40"
					>
						<Check className="size-3.5" />
						<span>{t("profileEditor.apply")}</span>
					</button>
				</div>
			</section>
		</div>,
		document.body,
	);
}
