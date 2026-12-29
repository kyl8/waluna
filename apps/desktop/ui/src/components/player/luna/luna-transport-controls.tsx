import {
	Pause,
	Play,
	RotateCcw,
	RotateCw,
	Volume2,
	VolumeX,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";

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

function formatVolumePercent(value: number): string {
	const pct = Math.max(0, Math.min(100, value * 100));
	const rounded = Math.round(pct * 10) / 10;
	return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function parseVolumePercent(raw: string): number | null {
	const normalized = raw.trim().replace(",", ".").replace(/%$/, "");
	if (!normalized) return null;
	const num = Number(normalized);
	if (!Number.isFinite(num)) return null;
	return Math.max(0, Math.min(100, num)) / 100;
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
	const { t } = useI18n();
	const effectiveVolume = muted ? 0 : volume;
	const [editingVolume, setEditingVolume] = useState(false);
	const [volumeDraft, setVolumeDraft] = useState(() =>
		formatVolumePercent(effectiveVolume),
	);

	useEffect(() => {
		if (!editingVolume) {
			setVolumeDraft(formatVolumePercent(effectiveVolume));
		}
	}, [editingVolume, effectiveVolume]);

	const commitVolumeDraft = () => {
		const parsed = parseVolumePercent(volumeDraft);
		setEditingVolume(false);
		if (parsed === null) {
			setVolumeDraft(formatVolumePercent(effectiveVolume));
			return;
		}
		onVolumeChange(parsed);
		if (parsed > 0 && muted) {
			onMutedChange(false);
		}
		setVolumeDraft(formatVolumePercent(parsed));
	};

	return (
		<div className="flex items-center gap-0.5">
			<button
				type="button"
				aria-label={t("player.controls.rewind10s")}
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
				aria-label={
					paused ? t("player.controls.play") : t("player.controls.pause")
				}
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
				aria-label={t("player.controls.forward10s")}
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
					aria-label={
						muted ? t("player.controls.unmute") : t("player.controls.mute")
					}
					className="rounded-full p-2 text-white/80 transition-[color,background-color,transform] hover:bg-white/10 hover:text-white active:scale-90"
					onClick={() => onMutedChange(!muted)}
				>
					{muted || volume === 0 ? (
						<VolumeX size={20} />
					) : (
						<Volume2 size={20} />
					)}
				</button>
				<div className="flex max-w-0 items-center gap-1.5 overflow-hidden transition-[max-width] duration-150 ease-out group-hover/vol:max-w-40 group-focus-within/vol:max-w-40">
					<div className="relative ml-1.5 flex h-5 w-20 shrink-0 cursor-pointer items-center">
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
							aria-label={t("player.controls.volume")}
							type="range"
							min={0}
							max={1}
							step={0.001}
							value={effectiveVolume}
							onChange={(event) =>
								onVolumeChange(Number(event.currentTarget.value))
							}
							className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
						/>
					</div>
					<label className="flex shrink-0 items-center rounded-md px-1 text-[11px] font-medium tabular-nums text-white/75 transition-colors hover:bg-white/[0.08] hover:text-white focus-within:bg-white/[0.12] focus-within:text-white">
						<input
							aria-label={t("player.controls.volumePercent")}
							type="text"
							inputMode="decimal"
							value={volumeDraft}
							onFocus={(event) => {
								setEditingVolume(true);
								event.currentTarget.select();
							}}
							onChange={(event) => {
								const next = event.currentTarget.value.replace(/[^0-9.,]/g, "");
								if (next.length <= 5) setVolumeDraft(next);
							}}
							onBlur={commitVolumeDraft}
							onKeyDown={(event) => {
								event.stopPropagation();
								if (event.key === "Enter") {
									event.currentTarget.blur();
								} else if (event.key === "Escape") {
									setEditingVolume(false);
									setVolumeDraft(formatVolumePercent(effectiveVolume));
									event.currentTarget.blur();
								}
							}}
							className="h-5 w-8 bg-transparent text-right text-[11px] font-medium tabular-nums text-inherit outline-none"
						/>
						<span className="select-none text-[10px] text-white/50">%</span>
					</label>
				</div>
			</div>
		</div>
	);
}
