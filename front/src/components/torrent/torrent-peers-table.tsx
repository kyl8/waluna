import { Loader2, type LucideIcon, Users } from "lucide-react";
import { useTorrentPeers } from "@/hooks/useTorrent";
import { formatBytes } from "@/lib/format-utils";
import { cn } from "@/lib/utils";
import type { TorrentSeedInfo } from "@/server/torrent";
import { getTorrentKey } from "./torrent-workspace-utils";

export function TorrentPeersTable({
	torrent,
}: {
	torrent: TorrentSeedInfo | null;
}) {
	const torrentId = torrent ? getTorrentKey(torrent) : null;
	const { data, isLoading, error } = useTorrentPeers(torrentId);
	const rows = data?.peers ?? [];

	if (!torrent) return <EmptyState icon={Users} title="Selecione um torrent" />;
	if (isLoading && !rows.length)
		return (
			<div className="flex items-center justify-center py-10 text-zinc-500 gap-2">
				<Loader2 className="h-4 w-4 animate-spin" />
				<span className="text-sm">Carregando...</span>
			</div>
		);
	if ((error || data?.ok === false) && !rows.length)
		return <EmptyState icon={Users} title="Nenhum peer disponível" />;
	if (!rows.length)
		return <EmptyState icon={Users} title="Nenhum peer na sessão" />;

	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-zinc-500">
				<span>{torrent.peers_connected} conectados</span>
				<span>{torrent.peers_seen} vistos</span>
				<span>{torrent.peers_dead ?? 0} mortos</span>
			</div>
			<div className="overflow-x-auto rounded-lg border border-zinc-800/50 ep-scrollbar">
				<div className="max-h-[500px] min-w-[680px] overflow-y-auto ep-scrollbar">
					<table className="w-full text-left text-xs">
						<thead className="sticky top-0 z-10 bg-zinc-950/95 backdrop-blur text-zinc-500 text-[10px] uppercase tracking-wider">
							<tr>
								<th className="px-3 py-2.5">Peer</th>
								<th className="px-3 py-2.5">Estado</th>
								<th className="px-3 py-2.5">↓</th>
								<th className="px-3 py-2.5">↑</th>
								<th className="px-3 py-2.5">Tempo</th>
								<th className="px-3 py-2.5 text-right">Erros</th>
							</tr>
						</thead>
						<tbody className="divide-y divide-zinc-800/30">
							{rows.map((peer, i) => (
								<tr
									key={`${peer.ip}-${i}`}
									className="hover:bg-zinc-900/30 transition-colors"
								>
									<td className="px-3 py-2.5 font-mono text-[11px] text-zinc-300 truncate max-w-[180px]">
										{peer.peer_ip}
									</td>
									<td className="px-3 py-2.5">
										<span
											className={cn(
												"text-[10px] font-medium",
												peer.is_live ? "text-emerald-400" : "text-zinc-500",
											)}
										>
											{peer.state.replace(/\(|\)/g, "")}
										</span>
									</td>
									<td className="px-3 py-2.5 text-zinc-400 tabular-nums">
										{formatBytes(peer.downloaded_bytes)}
									</td>
									<td className="px-3 py-2.5 text-zinc-400 tabular-nums">
										{formatBytes(peer.uploaded_bytes)}
									</td>
									<td className="px-3 py-2.5 text-zinc-500 tabular-nums">
										{(peer.connection_time_ms / 1000).toFixed(0)}s
									</td>
									<td className="px-3 py-2.5 text-right tabular-nums text-zinc-400">
										{peer.errors}
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			</div>
		</div>
	);
}

function EmptyState({
	icon: Icon,
	title,
}: {
	icon: LucideIcon;
	title: string;
}) {
	return (
		<div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-zinc-800/50 px-4 py-14 text-center">
			<Icon className="mb-2 h-6 w-6 text-zinc-700" />
			<p className="text-sm text-zinc-500">{title}</p>
		</div>
	);
}
