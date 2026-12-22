import { useState } from "react";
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
	selected = false,
	files = [],
	recommendedFile,
	onPause,
	onResume,
	onWatchDirect,
	onDelete,
	onSelect,
	onViewPeers,
	onViewFiles,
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
		<div
			role="button"
			tabIndex={0}
			onClick={() => onSelect?.(torrentId)}
			onKeyDown={(event) => {
				if (event.key === "Enter" || event.key === " ") {
					event.preventDefault();
					onSelect?.(torrentId);
				}
			}}
			className={cn(
				"waluna-list-item group flex h-full transform-gpu cursor-pointer flex-col overflow-hidden rounded-2xl p-5 text-left text-zinc-100 transition-[background-color,transform] duration-200 ease-out hover:-translate-y-0.5 hover:bg-[#15151a] focus-visible:outline-none",
				selected ? "bg-[#131317]" : "bg-[#0f0f12]",
			)}
		>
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
				<p className="mb-3 rounded-xl bg-red-500/10 px-3 py-2 text-[11px] font-medium text-red-300">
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
				isSeeding={torrent.is_seeding}
				paused={paused}
				isMultiFile={isMultiFile}
				defaultFileIndex={defaultFileIndex}
				canWatchDirect={Boolean(onWatchDirect) && files.length > 0}
				onPause={onPause}
				onResume={onResume}
				onWatchDirect={onWatchDirect}
				onDelete={onDelete}
				onViewPeers={onViewPeers}
				onViewFiles={onViewFiles}
				onPickFile={() => setPickingFile(true)}
			/>
		</div>
	);
}
