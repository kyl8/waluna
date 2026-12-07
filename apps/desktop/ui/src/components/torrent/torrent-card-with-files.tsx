import { useTorrentFiles } from "@/hooks/useTorrent";
import type { TorrentSeedInfo } from "@/server/torrent";
import { TorrentCard } from "./torrent-card";
import { getTorrentKey } from "./torrent-workspace-utils";

interface TorrentCardWithFilesProps {
	torrent: TorrentSeedInfo;
	onPause: (id: string) => void;
	onResume: (id: string) => void;
	onDelete: (id: string) => void;
	onSelect: (id: string) => void;
	onWatchDirect: (
		id: string,
		fileIndex?: number,
		ready?: boolean,
	) => void | Promise<void>;
	onViewPeers: (id: string, name: string) => void;
}

export function TorrentCardWithFiles({
	torrent,
	onPause,
	onResume,
	onDelete,
	onSelect,
	onWatchDirect,
	onViewPeers,
}: TorrentCardWithFilesProps) {
	const torrentId = getTorrentKey(torrent);
	const { data: filesData } = useTorrentFiles(torrentId);
	const files = filesData?.files ?? [];

	return (
		<TorrentCard
			torrent={torrent}
			files={files}
			recommendedFile={filesData?.recommended_file}
			onSelect={onSelect}
			onPause={onPause}
			onResume={onResume}
			onDelete={onDelete}
			onWatchDirect={onWatchDirect}
			onViewPeers={onViewPeers}
		/>
	);
}
