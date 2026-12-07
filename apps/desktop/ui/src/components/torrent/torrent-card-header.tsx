import { Film } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatBytes } from "@/lib/format-utils";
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
	const StateIcon = state.icon;

	return (
		<div className="mb-4 flex items-start justify-between gap-3">
			<div className="flex min-w-0 flex-1 items-center gap-3">
				<div
					className={cn(
						"flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
						state.bg,
					)}
				>
					<StateIcon
						className={cn(
							"h-4 w-4",
							state.color,
							!torrent.finished && !torrent.error && "animate-spin",
						)}
					/>
				</div>
				<div className="min-w-0">
					<h3
						className="truncate text-sm font-semibold text-zinc-100 transition-colors group-hover:text-white"
						title={torrent.name}
					>
						{torrent.name}
					</h3>
					<p className="mt-0.5 flex items-center gap-1.5 text-[10px] font-medium text-zinc-500">
						{formatBytes(torrent.total_bytes)}
						{isMultiFile && files.length > 0 && (
							<span className="inline-flex items-center gap-0.5 text-zinc-500">
								<Film className="h-2.5 w-2.5" />
								{files.length} arquivos
							</span>
						)}
					</p>
				</div>
			</div>
			<Badge
				className={cn(
					"shrink-0 rounded-md border px-2 py-0 text-[10px] font-semibold",
					state.bg,
					state.color,
				)}
			>
				{state.label}
			</Badge>
		</div>
	);
}
