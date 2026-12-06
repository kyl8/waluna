import { Activity, Loader2, X } from "lucide-react";
import {
	type ReactNode,
	type PointerEvent as ReactPointerEvent,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { cn } from "@/lib/utils";
import type { VideoStats } from "../player-types";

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
	episodeTitle,
	className,
	children,
}: {
	title?: string;
	episodeTitle?: string;
	className?: string;
	children?: ReactNode;
}) {
	return (
		<div
			className={cn(
				"absolute inset-0 z-[25] flex flex-col items-start justify-end px-10 pb-28 pointer-events-none transition-opacity duration-700 bg-gradient-to-t from-black/100 via-black/70 to-transparent",
				className,
			)}
		>
			{children}
			{title && (
				<>
					<span className="text-zinc-500 text-sm font-medium tracking-wide drop-shadow-lg">
						Você está assistindo
					</span>
					<h2 className="text-3xl md:text-4xl font-bold text-white mt-1 drop-shadow-xl">
						{title}
					</h2>
				</>
			)}
			{episodeTitle && (
				<p className="text-base font-medium text-blue-400 mt-1.5 drop-shadow-md">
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
	label = "Pular Intro",
	className,
}: {
	visible: boolean;
	controlsVisible: boolean;
	onSkip: () => void;
	label?: string;
	className?: string;
}) {
	if (!visible) return null;

	return (
		<button
			type="button"
			onClick={onSkip}
			className={cn(
				"absolute right-6 z-40 bg-white text-black text-sm font-semibold px-5 py-2.5 rounded transition-[background-color,transform] active:scale-95 shadow-lg hover:bg-white/90",
				controlsVisible ? "bottom-36" : "bottom-8",
				className,
			)}
		>
			{label}
		</button>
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
}

const STATS_MIN_WIDTH = 280;
const STATS_MIN_HEIGHT = 132;
const STATS_INITIAL_FRAME: PlayerOverlayFrame = {
	x: 12,
	y: 12,
	width: 432,
	height: 188,
};

function clampNumber(value: number, min: number, max: number) {
	return Math.min(Math.max(value, min), Math.max(min, max));
}

export function clampPlayerOverlayFrame(
	frame: PlayerOverlayFrame,
	bounds: PlayerOverlayBounds,
): PlayerOverlayFrame {
	const availableWidth = Math.max(1, bounds.width);
	const availableHeight = Math.max(1, bounds.height);
	const width = clampNumber(
		frame.width,
		Math.min(STATS_MIN_WIDTH, availableWidth),
		availableWidth,
	);
	const height = clampNumber(
		frame.height,
		Math.min(STATS_MIN_HEIGHT, availableHeight),
		availableHeight,
	);

	return {
		x: clampNumber(frame.x, 0, availableWidth - width),
		y: clampNumber(frame.y, 0, availableHeight - height),
		width,
		height,
	};
}

export function resizePlayerOverlayFrame(
	frame: PlayerOverlayFrame,
	deltaX: number,
	deltaY: number,
	bounds: PlayerOverlayBounds,
): PlayerOverlayFrame {
	const maxWidth = Math.max(1, bounds.width - frame.x);
	const maxHeight = Math.max(1, bounds.height - frame.y);
	return {
		...frame,
		width: clampNumber(
			frame.width + deltaX,
			Math.min(STATS_MIN_WIDTH, maxWidth),
			maxWidth,
		),
		height: clampNumber(
			frame.height + deltaY,
			Math.min(STATS_MIN_HEIGHT, maxHeight),
			maxHeight,
		),
	};
}

export interface PlayerStatsLayout {
	scale: number;
	columns: 1 | 2;
}

export function getPlayerStatsLayout(
	frame: Pick<PlayerOverlayFrame, "width" | "height">,
): PlayerStatsLayout {
	const widthScale = frame.width / STATS_INITIAL_FRAME.width;
	const heightScale = frame.height / STATS_INITIAL_FRAME.height;
	return {
		scale: clampNumber(Math.min(widthScale, heightScale), 0.72, 1.8),
		columns: frame.width >= 720 && frame.height >= 220 ? 2 : 1,
	};
}

export type PlayerStatsSection = {
	title: string;
	rows: { label: string; value: string }[];
};

export function PlayerStatsOverlay({
	stats,
	nativeSections,
	onClose,
}: {
	stats: VideoStats;
	engine?: "mpv";
	nativeSections?: PlayerStatsSection[];
	onClose: () => void;
}) {
	const overlayRef = useRef<HTMLDivElement>(null);
	const pointerOperationRef = useRef<{
		mode: "move" | "resize";
		pointerId: number;
		startX: number;
		startY: number;
		frame: PlayerOverlayFrame;
	} | null>(null);
	const [frame, setFrame] = useState<PlayerOverlayFrame>(() =>
		nativeSections
			? { ...STATS_INITIAL_FRAME, width: 620, height: 480 }
			: STATS_INITIAL_FRAME,
	);
	const layout = getPlayerStatsLayout(frame);
	const scaled = (pixels: number) => pixels * layout.scale;
	const bufferTarget = 30;
	const bandwidthValue = Number.parseFloat(stats.bandwidth);
	const bandwidthMbps = stats.bandwidth.includes("Mbps")
		? bandwidthValue
		: stats.bandwidth.includes("kbps")
			? bandwidthValue / 1000
			: 0;
	const rows = [
		{
			label: "Viewport / Frames",
			value: `${stats.resolution} / ${stats.decodedFrames} (${stats.droppedFrames} descartados)`,
		},
		{
			label: "Atual / Ideal",
			value: `${stats.resolution} / ${stats.currentQuality}`,
		},
		{
			label: "Bitrate / FPS",
			value: `${stats.bitrate} / ${stats.framerate}`,
		},
		{
			label: "Codecs",
			value: `${stats.codec} / ${stats.audioCodec}`,
		},
		{
			label: "Velocidade da conexão",
			value: stats.bandwidth,
			meter: Math.min(100, Math.max(0, (bandwidthMbps / 50) * 100)),
		},
		{
			label: "Atividade de rede",
			value: `${stats.downloaded} · ${stats.segments} segmentos`,
		},
		{
			label: "Buffer",
			value: `${stats.bufferHealth.toFixed(1)} s`,
			meter: Math.min(100, (stats.bufferHealth / bufferTarget) * 100),
		},
		{
			label: "Pipeline / Travamentos",
			value: `${stats.mode} / ${stats.stalls}`,
		},
	];

	const getBounds = useCallback((): PlayerOverlayBounds => {
		const overlay = overlayRef.current;
		const parent = (overlay?.offsetParent ??
			overlay?.parentElement) as HTMLElement | null;
		return {
			width: parent?.clientWidth ?? window.innerWidth,
			height: parent?.clientHeight ?? window.innerHeight,
		};
	}, []);

	useEffect(() => {
		const overlay = overlayRef.current;
		const parent = (overlay?.offsetParent ??
			overlay?.parentElement) as HTMLElement | null;
		if (!parent) return;

		const keepInsidePlayer = () => {
			const bounds = {
				width: parent.clientWidth,
				height: parent.clientHeight,
			};
			setFrame((current) => clampPlayerOverlayFrame(current, bounds));
		};
		keepInsidePlayer();

		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(keepInsidePlayer);
		observer.observe(parent);
		return () => observer.disconnect();
	}, []);

	const beginPointerOperation = useCallback(
		(event: ReactPointerEvent<HTMLElement>, mode: "move" | "resize") => {
			if (event.button !== 0) return;
			event.preventDefault();
			event.currentTarget.setPointerCapture(event.pointerId);
			pointerOperationRef.current = {
				mode,
				pointerId: event.pointerId,
				startX: event.clientX,
				startY: event.clientY,
				frame,
			};
		},
		[frame],
	);

	const movePointerOperation = useCallback(
		(event: ReactPointerEvent<HTMLElement>) => {
			const operation = pointerOperationRef.current;
			if (!operation || operation.pointerId !== event.pointerId) return;
			const deltaX = event.clientX - operation.startX;
			const deltaY = event.clientY - operation.startY;
			const bounds = getBounds();

			if (operation.mode === "move") {
				setFrame(
					clampPlayerOverlayFrame(
						{
							...operation.frame,
							x: operation.frame.x + deltaX,
							y: operation.frame.y + deltaY,
						},
						bounds,
					),
				);
				return;
			}

			setFrame(
				resizePlayerOverlayFrame(operation.frame, deltaX, deltaY, bounds),
			);
		},
		[getBounds],
	);

	const endPointerOperation = useCallback(
		(event: ReactPointerEvent<HTMLElement>) => {
			if (pointerOperationRef.current?.pointerId !== event.pointerId) return;
			pointerOperationRef.current = null;
			if (event.currentTarget.hasPointerCapture(event.pointerId)) {
				event.currentTarget.releasePointerCapture(event.pointerId);
			}
		},
		[],
	);

	const closeButton = (
		<button
			type="button"
			onClick={onClose}
			onPointerDown={(event) => event.stopPropagation()}
			aria-label="Fechar estatísticas"
			className={cn(
				"flex items-center justify-center rounded-md text-zinc-400 transition-colors hover:text-zinc-100 focus-visible:outline-2 focus-visible:outline-zinc-400",
				nativeSections
					? "absolute right-1.5 top-1.5 z-10 size-8 text-zinc-300 hover:bg-white/10"
					: "size-5",
			)}
		>
			<X size={nativeSections ? 16 : scaled(12)} />
		</button>
	);

	return (
		<div
			ref={overlayRef}
			role="dialog"
			aria-label="Estatísticas de vídeo"
			className={cn(
				"pointer-events-auto absolute z-[60] flex min-h-0 flex-col overflow-hidden text-zinc-100 shadow-2xl",
				nativeSections
					? "@container cursor-auto rounded-xl bg-black/80 backdrop-blur-sm"
					: "rounded-md border border-white/15 bg-black/90 backdrop-blur-sm",
			)}
			style={{
				left: frame.x,
				top: frame.y,
				width: frame.width,
				height: frame.height,
			}}
		>
			{nativeSections ? (
				<>
					<div
						className="absolute inset-x-0 top-0 z-10 h-3 cursor-move touch-none"
						onPointerDown={(event) => beginPointerOperation(event, "move")}
						onPointerMove={movePointerOperation}
						onPointerUp={endPointerOperation}
						onPointerCancel={endPointerOperation}
					/>
					{closeButton}
					<div className="player-settings-scrollbar grid min-h-0 flex-1 grid-cols-1 content-start gap-x-5 gap-y-4 overflow-y-auto overscroll-contain py-3 pl-4 pr-10 @min-[36rem]:grid-cols-2">
						{nativeSections.map(({ title, rows }) => (
							<section key={title} aria-label={title} className="min-w-0">
								<h3 className="mb-1.5 text-xs font-semibold text-zinc-100">
									{title}
								</h3>
								<dl className="space-y-0.5 text-[clamp(0.6875rem,1.95cqi,0.8125rem)] leading-snug">
									{rows.map(({ label, value }) => (
										<div
											key={label}
											className="grid grid-cols-1 items-baseline gap-x-2 @min-[15rem]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
										>
											<dt className="break-words text-zinc-300">{label}</dt>
											<dd className="select-text break-words font-mono tabular-nums text-zinc-100">
												{value}
											</dd>
										</div>
									))}
								</dl>
							</section>
						))}
					</div>
				</>
			) : (
				<>
					<div
						className="flex shrink-0 cursor-move touch-none select-none items-center justify-between border-b border-white/15"
						style={{ padding: `${scaled(8)}px ${scaled(12)}px` }}
						onPointerDown={(event) => beginPointerOperation(event, "move")}
						onPointerMove={movePointerOperation}
						onPointerUp={endPointerOperation}
						onPointerCancel={endPointerOperation}
					>
						<div className="flex items-center" style={{ gap: scaled(8) }}>
							<div
								className="flex items-center justify-center rounded bg-zinc-900 text-zinc-400"
								style={{ width: scaled(20), height: scaled(20) }}
							>
								<Activity size={scaled(12)} strokeWidth={2} />
							</div>
							<span
								className="font-medium tracking-wide text-zinc-400"
								style={{ fontSize: scaled(10) }}
							>
								MPV · Nativo
							</span>
						</div>
						{closeButton}
					</div>
					<div
						className="player-settings-scrollbar grid min-h-0 flex-1 content-start overflow-y-auto overscroll-contain"
						style={{
							gridTemplateColumns: `repeat(${layout.columns}, minmax(0, 1fr))`,
							columnGap: scaled(18),
							rowGap: scaled(1),
							padding: `${scaled(8)}px ${scaled(12)}px`,
						}}
					>
						{rows.map((row) => (
							<div
								key={row.label}
								className="grid items-center"
								style={{
									gridTemplateColumns: `${scaled(112)}px minmax(0, 1fr)`,
									gap: scaled(8),
									minHeight: scaled(16),
									fontSize: scaled(10),
									lineHeight: `${scaled(16)}px`,
								}}
							>
								<span className="text-right font-semibold text-zinc-300">
									{row.label}
								</span>
								<div className="relative min-w-0 overflow-hidden">
									{row.meter !== undefined && (
										<span
											className="absolute left-0 bg-cyan-400/35"
											style={{
												insetBlock: scaled(3),
												width: `${row.meter}%`,
											}}
											aria-hidden="true"
										/>
									)}
									<span className="relative block truncate font-mono tabular-nums text-zinc-100">
										{row.value}
									</span>
								</div>
							</div>
						))}
					</div>
				</>
			)}
			<button
				type="button"
				aria-label="Redimensionar Video Stats"
				className="absolute bottom-0 right-0 size-5 cursor-se-resize touch-none"
				onPointerDown={(event) => beginPointerOperation(event, "resize")}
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
