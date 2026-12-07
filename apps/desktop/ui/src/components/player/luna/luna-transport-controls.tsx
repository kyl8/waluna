import {
	Pause,
	Play,
	RotateCcw,
	RotateCw,
	Volume2,
	VolumeX,
} from "lucide-react";

interface LunaTransportControlsProps {
	paused: boolean;
	muted: boolean;
	volume: number;
	volumeProgress: number;
	onTogglePlay: () => void;
	onSeekBy: (seconds: number) => void;
	onFlashSeek: (direction: "fwd" | "bwd") => void;
	onMutedChange: (muted: boolean) => void;
	onVolumeChange: (volume: number) => void;
}

export function LunaTransportControls({
	paused,
	muted,
	volume,
	volumeProgress,
	onTogglePlay,
	onSeekBy,
	onFlashSeek,
	onMutedChange,
	onVolumeChange,
}: LunaTransportControlsProps) {
	return (
		<div className="flex items-center gap-0.5">
			<button
				type="button"
				aria-label="Voltar 10 segundos"
				className="rounded-full p-2 text-white/80 transition-[color,background-color,transform] hover:bg-white/10 hover:text-white active:scale-90"
				onClick={() => {
					onSeekBy(-10);
					onFlashSeek("bwd");
				}}
			>
				<RotateCcw size={20} />
			</button>
			<button
				type="button"
				aria-label={paused ? "Reproduzir" : "Pausar"}
				className="mx-0.5 rounded-full p-2 text-white transition-[color,background-color,transform] hover:bg-white/10 active:scale-90"
				onClick={onTogglePlay}
			>
				{paused ? (
					<Play size={24} className="ml-px fill-current" />
				) : (
					<Pause size={24} className="fill-current" />
				)}
			</button>
			<button
				type="button"
				aria-label="Avançar 10 segundos"
				className="rounded-full p-2 text-white/80 transition-[color,background-color,transform] hover:bg-white/10 hover:text-white active:scale-90"
				onClick={() => {
					onSeekBy(10);
					onFlashSeek("fwd");
				}}
			>
				<RotateCw size={20} />
			</button>

			<div className="group/vol relative ml-1 flex items-center">
				<button
					type="button"
					aria-label={muted ? "Ativar som" : "Silenciar"}
					className="rounded-full p-2 text-white/80 transition-[color,background-color,transform] hover:bg-white/10 hover:text-white active:scale-90"
					onClick={() => onMutedChange(!muted)}
				>
					{muted || volume === 0 ? (
						<VolumeX size={20} />
					) : (
						<Volume2 size={20} />
					)}
				</button>
				<div className="flex max-w-0 items-center overflow-hidden transition-[max-width] duration-150 ease-out group-hover/vol:max-w-24 group-focus-within/vol:max-w-24">
					<div className="relative mx-1.5 flex h-5 w-20 cursor-pointer items-center">
						<div className="relative h-[3px] w-full overflow-hidden rounded-full bg-white/20">
							<div
								className="absolute left-0 top-0 h-full origin-left bg-white"
								style={{ width: `${volumeProgress}%` }}
							/>
						</div>
						<div
							className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-md"
							style={{ left: `${volumeProgress}%` }}
						/>
						<input
							aria-label="Volume"
							type="range"
							min={0}
							max={1}
							step={0.01}
							value={muted ? 0 : volume}
							onChange={(event) =>
								onVolumeChange(Number(event.currentTarget.value))
							}
							className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
						/>
					</div>
				</div>
			</div>
		</div>
	);
}
