import { ArrowDown, ArrowUp, Clock, Users } from "lucide-react";
import { formatMbps } from "@/lib/format-utils";
import { useI18n } from "@/lib/i18n";
import type { TorrentSeedInfo } from "@/server/torrent";
import { getSeedRatio } from "./torrent-card-state";

export function TorrentCardStats({ torrent }: { torrent: TorrentSeedInfo }) {
	const { t } = useI18n();
	const ratio = getSeedRatio(torrent);

	return (
		<div className="mb-4 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[11px] text-zinc-400 tabular-nums">
			{!torrent.finished && (
				<span className="inline-flex items-center gap-1">
					<ArrowDown className="size-3 text-zinc-300" />
					<span>{formatMbps(torrent.download_speed_mbps)}</span>
				</span>
			)}
			<span className="inline-flex items-center gap-1">
				<ArrowUp
					className={
						torrent.is_seeding ? "size-3 text-zinc-200" : "size-3 text-zinc-500"
					}
				/>
				<span className={torrent.is_seeding ? "text-zinc-200" : undefined}>
					{formatMbps(torrent.upload_speed_mbps)}
				</span>
			</span>
			<span
				className="inline-flex items-center gap-1"
				title={t("torrentUi.card.peersTitle", {
					connected: torrent.peers_connected,
					seen: torrent.peers_seen,
				})}
			>
				<Users className="size-3 text-zinc-500" />
				<span>
					{torrent.peers_connected}
					<span className="text-zinc-600">/{torrent.peers_seen}</span>
				</span>
			</span>
			{!torrent.finished && ratio > 0 && (
				<span
					className="text-zinc-500"
					title={t("torrentUi.card.seedRatioTitle")}
				>
					{ratio.toFixed(2)}x
				</span>
			)}
			{torrent.eta && !torrent.finished && (
				<span className="ml-auto inline-flex items-center gap-1 text-zinc-500">
					<Clock className="size-3" />
					<span>{torrent.eta}</span>
				</span>
			)}
		</div>
	);
}
