import { Film } from "lucide-react";
import { formatBytes } from "@/lib/format-utils";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { TorrentFileInfo, TorrentSeedInfo } from "@/server/torrent";
import type { TorrentStateConfig } from "./torrent-card.types";

interface TorrentCardHeaderProps {
	torrent: TorrentSeedInfo;
	files: TorrentFileInfo[];
	isMultiFile: boolean;
	state: TorrentStateConfig;
}

export function TorrentCardHeader({
	torrent,
	files,
	isMultiFile,
	state,
}: TorrentCardHeaderProps) {
	const { t } = useI18n();
	const StateIcon = state.icon;

	return (
		<div className="mb-4 flex items-start justify-between gap-3">
			<div className="flex min-w-0 flex-1 items-center gap-3">
				<div
					className={cn(
						"flex size-9 shrink-0 items-center justify-center rounded-xl",
						state.bg,
					)}
				>
					<StateIcon
						className={cn("size-4", state.color, state.spin && "animate-spin")}
					/>
				</div>
				<div className="min-w-0">
					<h3
						className="truncate text-sm font-semibold text-zinc-100 transition-colors group-hover:text-white"
						title={torrent.name}
					>
						{torrent.name}
					</h3>
					<p className="mt-0.5 flex items-center gap-2 text-[11px] text-zinc-500 tabular-nums">
						<span>{formatBytes(torrent.total_bytes)}</span>
						{isMultiFile && files.length > 0 && (
							<span className="inline-flex items-center gap-1">
								<Film className="size-3" />
								<span>
									{files.length === 1
										? t("torrentUi.files.countOne", { count: files.length })
										: t("torrentUi.files.countMany", { count: files.length })}
								</span>
							</span>
						)}
					</p>
				</div>
			</div>
			<span
				className={cn(
					"shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-medium",
					state.bg,
					state.color,
				)}
			>
				{t(state.labelKey)}
			</span>
		</div>
	);
}
