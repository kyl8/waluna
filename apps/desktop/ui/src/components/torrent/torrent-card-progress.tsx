import { formatBytes } from "@/lib/format-utils";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { TorrentSeedInfo } from "@/server/torrent";
import type { TorrentStateConfig } from "./torrent-card.types";
import { getSeedRatio, RECOMMENDED_SEED_RATIO } from "./torrent-card-state";

interface TorrentCardProgressProps {
	torrent: TorrentSeedInfo;
	progressPercent: number;
	state: TorrentStateConfig;
}

export function TorrentCardProgress({
	torrent,
	progressPercent,
	state,
}: TorrentCardProgressProps) {
	const { t } = useI18n();
	const ratio = getSeedRatio(torrent);
	const showSeedGoal = torrent.finished;
	const barScale = showSeedGoal
		? Math.min(1, ratio / RECOMMENDED_SEED_RATIO)
		: Math.min(100, Math.max(0, progressPercent)) / 100;

	return (
		<div className="mb-3.5 space-y-1.5">
			<div className="flex items-center justify-between text-[11px] font-medium tabular-nums">
				{showSeedGoal ? (
					<>
						<span className="text-zinc-200">
							{t("torrentUi.card.seedRatio", { ratio: ratio.toFixed(2) })}
							<span className="text-zinc-500">
								{" "}
								/ {RECOMMENDED_SEED_RATIO}.0x
							</span>
						</span>
						<span className="text-zinc-500">
							↑ {formatBytes(torrent.uploaded_bytes)}
						</span>
					</>
				) : (
					<>
						<span className="text-zinc-200">{progressPercent.toFixed(1)}%</span>
						<span className="text-zinc-500">
							{formatBytes(torrent.progress_bytes)} /{" "}
							{formatBytes(torrent.total_bytes)}
						</span>
					</>
				)}
			</div>
			<div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.08]">
				<div
					className={cn(
						"h-full w-full origin-left rounded-full transition-transform duration-300 ease-out",
						state.barColor,
					)}
					style={{
						transform: `scaleX(${Math.max(0, Math.min(1, barScale))})`,
					}}
				/>
			</div>
		</div>
	);
}
