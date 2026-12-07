import { formatBytes } from "@/lib/format-utils";
import { cn } from "@/lib/utils";
import type { TorrentSeedInfo } from "@/server/torrent";
import type { TorrentStateConfig } from "./torrent-card.types";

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
	return (
		<div className="mb-4 space-y-1.5">
			<div className="flex items-center justify-between text-[11px] font-medium">
				<span className="tabular-nums text-zinc-100">
					{progressPercent.toFixed(1)}%
				</span>
				<span className="tabular-nums text-zinc-500">
					{formatBytes(torrent.progress_bytes)} /{" "}
					{formatBytes(torrent.total_bytes)}
				</span>
			</div>
			<div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
				<div
					className={cn(
						"h-full w-full origin-left rounded-full transition-transform duration-500 ease-out",
						state.barColor,
					)}
					style={{
						transform: `scaleX(${Math.min(100, Math.max(0, progressPercent)) / 100})`,
					}}
				/>
			</div>
		</div>
	);
}
