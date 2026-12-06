import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { TorrentCardProps } from "./torrent-card.types";
import { TorrentCardActions } from "./torrent-card-actions";
import { TorrentCardFilePicker } from "./torrent-card-file-picker";
import { TorrentCardHeader } from "./torrent-card-header";
import { TorrentCardProgress } from "./torrent-card-progress";
import { getTorrentStateConfig, isTorrentPaused } from "./torrent-card-state";
import { TorrentCardStats } from "./torrent-card-stats";

export function TorrentCard({
	torrent,
	files = [],
	recommendedFile,
	onPause,
	onResume,
	onWatchDirect,
	onDelete,
	onSelect,
	onViewPeers,
}: TorrentCardProps) {
	const [pickingFile, setPickingFile] = useState(false);
	const torrentId = torrent.download_id || String(torrent.id);
	const progressPercent = Math.min(100, Math.max(0, torrent.progress));
	const currentTotalBytes = Number(
		(torrent as { total_bytes?: number; total?: number }).total_bytes ??
			(torrent as { total?: number }).total ??
			0,
	);
	const selectedFileByTotal = files.find(
		(file) =>
			currentTotalBytes > 0 && Math.abs(file.size - currentTotalBytes) < 1024,
	);
	const defaultFileIndex = selectedFileByTotal
		? selectedFileByTotal.index
		: (recommendedFile?.index ?? 0);
	const isMultiFile = files.length > 1;
	const state = getTorrentStateConfig(torrent);
	const paused = isTorrentPaused(torrent);

	return (
		<Card
			className={cn(
				"sources-row-enter group flex h-full cursor-pointer flex-col overflow-hidden rounded-lg border border-zinc-800/50 bg-zinc-950 text-zinc-100 shadow-2xl transition-[background-color,border-color,transform] duration-200 ease-out hover:-translate-y-0.5 hover:border-zinc-700/60 hover:bg-zinc-900/80",
				torrent.error && "border-red-400/25 hover:border-red-400/40",
			)}
			onClick={() => onSelect?.(torrentId)}
		>
			<CardContent className="flex flex-1 flex-col p-4 sm:p-5">
				<TorrentCardHeader
					torrent={torrent}
					files={files}
					isMultiFile={isMultiFile}
					state={state}
				/>
				<TorrentCardProgress
					torrent={torrent}
					progressPercent={progressPercent}
					state={state}
				/>
				<TorrentCardStats torrent={torrent} />
				{torrent.error && (
					<p className="mb-4 rounded-lg border border-red-400/20 bg-red-400/10 px-3 py-2 text-[11px] font-medium text-red-300">
						{torrent.error}
					</p>
				)}
				{pickingFile && isMultiFile && (
					<TorrentCardFilePicker
						files={files}
						torrentId={torrentId}
						onSelectFile={onWatchDirect}
						converting={false}
						onCancel={() => setPickingFile(false)}
					/>
				)}
				<TorrentCardActions
					torrentId={torrentId}
					torrentName={torrent.name}
					finished={torrent.finished}
					paused={paused}
					isMultiFile={isMultiFile}
					defaultFileIndex={defaultFileIndex}
					canWatchDirect={Boolean(onWatchDirect) && files.length > 0}
					onPause={onPause}
					onResume={onResume}
					onWatchDirect={onWatchDirect}
					onDelete={onDelete}
					onViewPeers={onViewPeers}
					onPickFile={() => setPickingFile(true)}
				/>
			</CardContent>
		</Card>
	);
}
