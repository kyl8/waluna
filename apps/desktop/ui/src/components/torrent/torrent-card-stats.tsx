import { ArrowDown, ArrowUp, type LucideIcon, Users } from "lucide-react";
import type { ReactNode } from "react";
import { formatBytes, formatMbps } from "@/lib/format-utils";
import type { TorrentSeedInfo } from "@/server/torrent";

export function TorrentCardStats({ torrent }: { torrent: TorrentSeedInfo }) {
	return (
		<>
			<div className="mb-4 flex flex-wrap items-center gap-2 text-[10px] font-medium text-zinc-500">
				<StatChip icon={ArrowDown}>
					{formatMbps(torrent.download_speed_mbps)}
				</StatChip>
				<StatChip icon={ArrowUp}>
					{formatMbps(torrent.upload_speed_mbps)}
				</StatChip>
				<StatChip icon={Users} title="Resumo de peers">
					{torrent.peers_connected}
				</StatChip>
				{torrent.uploaded_bytes > 0 && (
					<StatChip icon={ArrowUp} title="Total enviado">
						{formatBytes(torrent.uploaded_bytes)}
					</StatChip>
				)}
				{torrent.eta && (
					<span className="ml-auto text-zinc-500">ETA: {torrent.eta}</span>
				)}
			</div>
			<div className="mb-4 grid grid-cols-2 gap-2 text-[10px] font-medium text-zinc-500 sm:grid-cols-4">
				<TorrentPeerMetric label="Conectados" value={torrent.peers_connected} />
				<TorrentPeerMetric label="Vistos" value={torrent.peers_seen} />
				<TorrentPeerMetric label="Queued" value={torrent.peers_queued ?? 0} />
				<TorrentPeerMetric label="Dead" value={torrent.peers_dead ?? 0} />
			</div>
		</>
	);
}

function StatChip({
	icon: Icon,
	children,
	title,
}: {
	icon: LucideIcon;
	children: ReactNode;
	title?: string;
}) {
	return (
		<span
			className="inline-flex items-center gap-1 rounded-md border border-zinc-800/60 bg-zinc-950 px-2 py-0.5"
			title={title}
		>
			<Icon className="h-2.5 w-2.5 text-zinc-400" />
			{children}
		</span>
	);
}

function TorrentPeerMetric({ label, value }: { label: string; value: number }) {
	return (
		<span className="inline-flex items-center justify-between gap-2 rounded-md border border-zinc-800/60 bg-zinc-950 px-2 py-1">
			<span className="truncate">{label}</span>
			<span className="shrink-0 tabular-nums text-zinc-100">{value}</span>
		</span>
	);
}
