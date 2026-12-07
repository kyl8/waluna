import type { TorrentSeedInfo } from "@/server/torrent";

export function getTorrentKey(torrent: TorrentSeedInfo) {
	return torrent.download_id || String(torrent.id);
}
