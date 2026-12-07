import { clamp, formatTime } from "./luna-player-utils";

interface LunaTimelineProps {
	displayTime: number;
	duration: number;
	durationLabel: string;
	seekProgress: number;
	onDragStart: () => void;
	onDragChange: (time: number) => void;
	onDragFinish: (time: number) => void;
	onDragCancel?: () => void;
}

export function LunaTimeline({
	displayTime,
	duration,
	durationLabel,
	seekProgress,
	onDragStart,
	onDragChange,
	onDragFinish,
	onDragCancel,
}: LunaTimelineProps) {
	const max = Math.max(1, duration || 1);

	return (
		<div className="flex w-full items-center gap-3">
			<span className="min-w-[38px] text-center text-xs font-medium tabular-nums text-zinc-300">
				{formatTime(displayTime)}
			</span>
			<div className="group/slider relative flex h-5 flex-1 touch-none cursor-pointer items-center">
				<div className="relative h-[3px] w-full overflow-hidden rounded-full bg-white/20 transition-[height] duration-150 group-hover/slider:h-[5px]">
					<div
						className="absolute inset-y-0 left-0 w-full origin-left scale-x-[var(--timeline-progress)] bg-white/40"
						style={
							{
								"--timeline-progress": seekProgress / 100,
							} as React.CSSProperties
						}
					/>
					<div
						className="absolute inset-y-0 left-0 w-full origin-left scale-x-[var(--timeline-progress)] bg-blue-500"
						style={
							{
								"--timeline-progress": seekProgress / 100,
							} as React.CSSProperties
						}
					/>
				</div>
				<div
					className="absolute top-1/2 z-10 h-3 w-3 -translate-x-1/2 -translate-y-1/2 scale-0 rounded-full bg-blue-500 opacity-0 shadow-lg transition-[transform,opacity] group-hover/slider:scale-100 group-hover/slider:opacity-100"
					style={{ left: `${seekProgress}%` }}
				/>
				<input
					aria-label="Buscar no vídeo"
					type="range"
					min={0}
					max={max}
					step={0.1}
					value={clamp(displayTime, 0, max)}
					onPointerDown={onDragStart}
					onChange={(event) => onDragChange(Number(event.currentTarget.value))}
					onPointerUp={(event) =>
						onDragFinish(
							Number((event.currentTarget as HTMLInputElement).value),
						)
					}
					onPointerCancel={onDragCancel}
					onBlur={onDragCancel}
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
