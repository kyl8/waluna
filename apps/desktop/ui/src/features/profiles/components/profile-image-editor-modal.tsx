import {
	Check,
	FlipHorizontal2,
	FlipVertical2,
	Loader2,
	RotateCcw,
	RotateCw,
	X,
	ZoomIn,
	ZoomOut,
} from "lucide-react";
import {
	type PointerEvent as ReactPointerEvent,
	type WheelEvent as ReactWheelEvent,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { getApiUrl } from "@/server/utils";

export type ProfileImageEditorKind = "avatar" | "banner";

interface ProfileImageEditorModalProps {
	kind: ProfileImageEditorKind;
	src: string;
	onCancel: () => void;
	onApply: (dataUrl: string) => void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 3;

function toCorsSafeSrc(rawUrl: string): string {
	if (
		!rawUrl ||
		rawUrl.startsWith("data:") ||
		rawUrl.startsWith("blob:")
	) {
		return rawUrl;
	}
	const apiUrl = getApiUrl();
	if (rawUrl.startsWith(apiUrl) || rawUrl.startsWith("/")) {
		return rawUrl;
	}
	if (/^https?:\/\//i.test(rawUrl)) {
		return `${apiUrl}/images/proxy?url=${encodeURIComponent(rawUrl)}`;
	}
	return rawUrl;
}

export function ProfileImageEditorModal({
	kind,
	src,
	onCancel,
	onApply,
}: ProfileImageEditorModalProps) {
	const isAvatar = kind === "avatar";
	const [zoom, setZoom] = useState(1);
	const [pan, setPan] = useState({ x: 0, y: 0 });
	const [flipX, setFlipX] = useState(false);
	const [flipY, setFlipY] = useState(false);
	const [rotation, setRotation] = useState(0); // 0, 90, 180, 270
	const [exporting, setExporting] = useState(false);
	const [imgLoaded, setImgLoaded] = useState(false);

	const viewportRef = useRef<HTMLDivElement | null>(null);
	const imgRef = useRef<HTMLImageElement | null>(null);
	const dragRef = useRef<{
		pointerId: number;
		startX: number;
		startY: number;
		originX: number;
		originY: number;
	} | null>(null);
	const rafRef = useRef<number | null>(null);
	const pendingPanRef = useRef<{ x: number; y: number } | null>(null);

	const resolvedSrc = toCorsSafeSrc(src);

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") {
				e.stopPropagation();
				onCancel();
			}
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [onCancel]);

	useEffect(
		() => () => {
			if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
		},
		[],
	);

	const handleReset = useCallback(() => {
		setZoom(1);
		setPan({ x: 0, y: 0 });
		setFlipX(false);
		setFlipY(false);
		setRotation(0);
	}, []);

	const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
		if (e.button !== 0) return;
		e.currentTarget.setPointerCapture?.(e.pointerId);
		dragRef.current = {
			pointerId: e.pointerId,
			startX: e.clientX,
			startY: e.clientY,
			originX: pan.x,
			originY: pan.y,
		};
	};

	const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
		const drag = dragRef.current;
		if (!drag || drag.pointerId !== e.pointerId) return;
		pendingPanRef.current = {
			x: Math.max(-420, Math.min(420, drag.originX + (e.clientX - drag.startX))),
			y: Math.max(-280, Math.min(280, drag.originY + (e.clientY - drag.startY))),
		};
		if (rafRef.current === null) {
			rafRef.current = requestAnimationFrame(() => {
				rafRef.current = null;
				if (pendingPanRef.current) {
					setPan(pendingPanRef.current);
				}
			});
		}
	};

	const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
		const drag = dragRef.current;
		if (!drag || drag.pointerId !== e.pointerId) return;
		dragRef.current = null;
		try {
			e.currentTarget.releasePointerCapture?.(e.pointerId);
		} catch {
			// Ignore release errors
		}
	};

	const handleWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
		e.preventDefault();
		const delta = -e.deltaY * 0.0015;
		setZoom((prev) =>
			Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number((prev + delta).toFixed(3)))),
		);
	};

	const handleExport = async () => {
		const viewport = viewportRef.current;
		const img = imgRef.current;
		if (!viewport || !img || !img.naturalWidth || !img.naturalHeight) {
			toast.error("Aguarde a imagem carregar");
			return;
		}

		setExporting(true);
		try {
			const vpRect = viewport.getBoundingClientRect();
			const outW = isAvatar ? 512 : 1600;
			const outH = isAvatar ? 512 : 500;
			const scaleToOutX = outW / Math.max(1, vpRect.width);
			const scaleToOutY = outH / Math.max(1, vpRect.height);

			// Load a clean CORS-enabled image for canvas drawing
			const drawImg = await new Promise<HTMLImageElement>((resolve, reject) => {
				const el = new Image();
				el.crossOrigin = "anonymous";
				el.onload = () => resolve(el);
				el.onerror = () => reject(new Error("Falha ao processar imagem"));
				el.src = resolvedSrc;
			});

			const canvas = document.createElement("canvas");
			canvas.width = outW;
			canvas.height = outH;
			const ctx = canvas.getContext("2d");
			if (!ctx) throw new Error("Canvas indisponível");

			ctx.imageSmoothingEnabled = true;
			ctx.imageSmoothingQuality = "high";
			ctx.fillStyle = "#09090b";
			ctx.fillRect(0, 0, outW, outH);

			// Match object-cover baseline sizing inside the viewport
			const natW = drawImg.naturalWidth;
			const natH = drawImg.naturalHeight;
			const coverScale = Math.max(vpRect.width / natW, vpRect.height / natH);
			const baseDrawW = natW * coverScale;
			const baseDrawH = natH * coverScale;

			ctx.save();
			ctx.translate(
				outW / 2 + pan.x * scaleToOutX,
				outH / 2 + pan.y * scaleToOutY,
			);
			ctx.scale(
				scaleToOutX * zoom * (flipX ? -1 : 1),
				scaleToOutY * zoom * (flipY ? -1 : 1),
			);
			ctx.rotate((rotation * Math.PI) / 180);
			ctx.drawImage(
				drawImg,
				-baseDrawW / 2,
				-baseDrawH / 2,
				baseDrawW,
				baseDrawH,
			);
			ctx.restore();

			const dataUrl = canvas.toDataURL("image/png");
			onApply(dataUrl);
		} catch (err) {
			toast.error(
				err instanceof Error ? err.message : "Não foi possível salvar a imagem",
			);
		} finally {
			setExporting(false);
		}
	};

	if (typeof document === "undefined") return null;

	return createPortal(
		<div
			role="dialog"
			aria-modal="true"
			aria-label={isAvatar ? "Ajustar avatar" : "Ajustar banner"}
			onPointerDown={(e) => e.stopPropagation()}
			onClick={(e) => {
				e.stopPropagation();
				onCancel();
			}}
			className="profile-modal-backdrop fixed inset-0 z-[280] flex items-center justify-center bg-black/80 px-4 py-8 backdrop-blur-sm"
		>
			<section
				onClick={(e) => e.stopPropagation()}
				className={cn(
					"profile-modal-panel flex w-full flex-col overflow-hidden rounded-2xl bg-zinc-950 shadow-2xl ring-1 ring-white/[0.08]",
					isAvatar ? "max-w-sm" : "max-w-2xl",
				)}
			>
				<div className="flex items-center justify-between px-5 py-3.5">
					<h3 className="text-sm font-semibold text-zinc-100">
						{isAvatar ? "Ajustar avatar" : "Ajustar banner"}
					</h3>
					<button
						type="button"
						onClick={onCancel}
						aria-label="Fechar"
						className="flex size-7 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-zinc-900 hover:text-zinc-100"
					>
						<X className="size-4" />
					</button>
				</div>

				{/* Preview Viewport */}
				<div className="px-5">
					<div
						ref={viewportRef}
						onPointerDown={handlePointerDown}
						onPointerMove={handlePointerMove}
						onPointerUp={handlePointerUp}
						onPointerCancel={handlePointerUp}
						onWheel={handleWheel}
						className={cn(
							"relative mx-auto cursor-grab touch-none select-none overflow-hidden bg-zinc-900 ring-1 ring-white/[0.08] active:cursor-grabbing",
							isAvatar
								? "aspect-square w-64 rounded-full"
								: "aspect-[16/5] w-full rounded-xl",
						)}
					>
						<img
							ref={imgRef}
							src={resolvedSrc}
							alt=""
							draggable={false}
							crossOrigin="anonymous"
							onLoad={() => setImgLoaded(true)}
							className={cn(
								"pointer-events-none size-full transform-gpu object-cover transition-opacity duration-150",
								imgLoaded ? "opacity-100" : "opacity-0",
							)}
							style={{
								transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom * (flipX ? -1 : 1)}, ${zoom * (flipY ? -1 : 1)}) rotate(${rotation}deg)`,
							}}
						/>
						{!imgLoaded && (
							<div className="absolute inset-0 flex items-center justify-center text-zinc-600">
								<Loader2 className="size-5 animate-spin" />
							</div>
						)}
					</div>
				</div>

				{/* Minimal Icon Controls */}
				<div className="mt-4 flex flex-wrap items-center justify-center gap-3 px-5">
					<div className="flex min-w-44 flex-1 items-center gap-2 rounded-lg bg-zinc-900/75 px-3 py-1.5">
						<ZoomOut className="size-3.5 shrink-0 text-zinc-500" />
						<input
							type="range"
							min={MIN_ZOOM}
							max={MAX_ZOOM}
							step={0.01}
							value={zoom}
							aria-label="Zoom"
							onChange={(e) => setZoom(Number(e.target.value))}
							className="h-1 flex-1 cursor-pointer appearance-none rounded-full bg-zinc-700 accent-zinc-200"
						/>
						<ZoomIn className="size-3.5 shrink-0 text-zinc-500" />
					</div>

					<div className="flex items-center gap-1">
						<button
							type="button"
							title="Inverter horizontal"
							aria-label="Inverter horizontal"
							onClick={() => setFlipX((v) => !v)}
							className={cn(
								"flex size-8 items-center justify-center rounded-lg transition",
								flipX
									? "bg-zinc-200 text-zinc-950"
									: "bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white",
							)}
						>
							<FlipHorizontal2 className="size-3.5" />
						</button>
						<button
							type="button"
							title="Inverter vertical"
							aria-label="Inverter vertical"
							onClick={() => setFlipY((v) => !v)}
							className={cn(
								"flex size-8 items-center justify-center rounded-lg transition",
								flipY
									? "bg-zinc-200 text-zinc-950"
									: "bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white",
							)}
						>
							<FlipVertical2 className="size-3.5" />
						</button>
						<button
							type="button"
							title="Girar 90°"
							aria-label="Girar 90 graus"
							onClick={() => setRotation((r) => (r + 90) % 360)}
							className="flex size-8 items-center justify-center rounded-lg bg-zinc-900 text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
						>
							<RotateCw className="size-3.5" />
						</button>
						<button
							type="button"
							title="Resetar"
							aria-label="Resetar ajustes"
							onClick={handleReset}
							className="flex size-8 items-center justify-center rounded-lg bg-zinc-900 text-zinc-400 transition hover:bg-zinc-800 hover:text-white"
						>
							<RotateCcw className="size-3.5" />
						</button>
					</div>
				</div>

				{/* Footer */}
				<div className="mt-4 flex items-center justify-end gap-2 border-t border-white/[0.06] px-5 py-3.5">
					<button
						type="button"
						onClick={onCancel}
						className="h-9 rounded-lg px-3.5 text-xs font-medium text-zinc-400 transition hover:bg-zinc-900 hover:text-zinc-100"
					>
						Cancelar
					</button>
					<button
						type="button"
						disabled={exporting || !imgLoaded}
						onClick={() => void handleExport()}
						className="inline-flex h-9 transform-gpu items-center gap-1.5 rounded-lg bg-zinc-300 px-4 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200 active:scale-[0.97] disabled:opacity-40"
					>
						{exporting ? (
							<Loader2 className="size-3.5 animate-spin" />
						) : (
							<Check className="size-3.5" />
						)}
						<span>Aplicar</span>
					</button>
				</div>
			</section>
		</div>,
		document.body,
	);
}
