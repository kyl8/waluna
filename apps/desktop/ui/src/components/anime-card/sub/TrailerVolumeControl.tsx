import { Volume2, VolumeX } from "lucide-react";
import { Slider } from "radix-ui";
import { cn } from "@/lib/utils";

interface TrailerVolumeControlProps {
	muted: boolean;
	volume: number;
	title: string;
	className?: string;
	onToggleMute: () => void;
	onVolumeChange: (volume: number) => void;
}

export function TrailerVolumeControl({
	muted,
	volume,
	title,
	className,
	onToggleMute,
	onVolumeChange,
}: TrailerVolumeControlProps) {
	const displayedVolume = muted ? 0 : volume;

	return (
		<div
			className={cn(
				"group/volume pointer-events-auto absolute z-30 flex h-8 items-center justify-end text-white/75 drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)] transition-colors hover:text-white focus-within:text-white",
				className,
			)}
		>
			<div className="w-0 overflow-hidden opacity-0 transition-[width,opacity,margin] duration-300 ease-out group-hover/volume:mr-1 group-hover/volume:w-28 group-hover/volume:opacity-100 group-focus-within/volume:mr-1 group-focus-within/volume:w-28 group-focus-within/volume:opacity-100">
				<div className="mx-1 flex h-7 items-center px-3 drop-shadow-[0_2px_5px_rgba(0,0,0,0.85)]">
					<Slider.Root
						min={0}
						max={100}
						step={1}
						value={[displayedVolume]}
						onValueChange={([nextVolume]) => onVolumeChange(nextVolume)}
						onClick={(event) => event.stopPropagation()}
						onPointerDown={(event) => event.stopPropagation()}
						className="relative flex h-5 w-20 touch-none select-none items-center"
					>
						<Slider.Track className="relative h-[3px] grow overflow-hidden rounded-full bg-white/15">
							<Slider.Range className="absolute h-full rounded-full bg-gradient-to-r from-white/65 to-white" />
						</Slider.Track>
						<Slider.Thumb
							className="block size-2.5 rounded-full border border-white/70 bg-white shadow-[0_1px_5px_rgba(0,0,0,0.7)] outline-none transition-[transform,box-shadow] hover:scale-110 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-black/70"
							aria-label={`Volume do trailer de ${title}`}
							title={`Volume: ${displayedVolume}%`}
						/>
					</Slider.Root>
				</div>
			</div>
			<button
				type="button"
				onClick={(event) => {
					event.stopPropagation();
					onToggleMute();
				}}
				className="flex size-7 shrink-0 items-center justify-center opacity-85 transition-[opacity,transform] hover:scale-105 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
				aria-label={
					muted
						? `Ativar som do trailer de ${title}`
						: `Mutar trailer de ${title}`
				}
				title={muted ? "Ativar som" : "Mutar"}
			>
				{muted ? (
					<VolumeX className="size-3.5" />
				) : (
					<Volume2 className="size-3.5" />
				)}
			</button>
		</div>
	);
}
