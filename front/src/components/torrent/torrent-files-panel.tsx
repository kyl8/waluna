import { FileText, HardDrive, Loader2, type LucideIcon } from "lucide-react";
import { useActiveDownloads, useTorrentFiles } from "@/hooks/useTorrent";
import { formatBytes } from "@/lib/format-utils";
import { cn } from "@/lib/utils";
import type { TorrentSeedInfo } from "@/server/torrent";
import { getTorrentKey } from "./torrent-workspace-utils";

interface LocalDownloadInfo {
	download_id: string;
	name: string;
	downloaded?: number;
	downloaded_bytes?: number;
	total?: number;
	total_bytes?: number;
	progress?: number;
	status?: string;
	state?: string;
}

export function TorrentFilesPanel({
	torrent,
}: {
	torrent: TorrentSeedInfo | null;
}) {
	const torrentId = torrent ? getTorrentKey(torrent) : null;
	const { data: filesData, isLoading } = useTorrentFiles(torrentId);
	const { data: downloadsData } = useActiveDownloads();
	const files = filesData?.files ?? [];
	const downloads = (downloadsData?.downloads ?? []) as LocalDownloadInfo[];

	if (!torrent)
		return <EmptyState icon={FileText} title="Selecione um torrent" />;
	if (isLoading && !files.length)
		return (
			<div className="flex items-center justify-center py-10 text-zinc-500 gap-2">
				<Loader2 className="h-4 w-4 animate-spin" />
				<span className="text-sm">Carregando...</span>
			</div>
		);

	return (
		<div className="grid gap-6 xl:grid-cols-2">
			<div className="space-y-3">
				<div className="flex items-center justify-between">
					<h3 className="text-sm font-semibold text-zinc-200">Arquivos</h3>
					<span className="text-xs text-zinc-500">{files.length} itens</span>
				</div>
				{files.length === 0 ? (
					<EmptyState icon={HardDrive} title="Nenhum arquivo" />
				) : (
					<div className="max-h-[500px] space-y-1.5 overflow-y-auto ep-scrollbar">
						{files.map((file) => (
							<div
								key={`${file.index}-${file.path}`}
								className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800/40 px-3 py-2.5 hover:bg-zinc-900/30 transition-colors"
							>
								<div className="min-w-0 flex-1">
									<p className="truncate text-sm text-zinc-200">{file.name}</p>
									<p className="truncate text-[11px] text-zinc-600">
										{file.path}
									</p>
								</div>
								<span className="shrink-0 text-xs tabular-nums text-zinc-500">
									{formatBytes(file.size)}
								</span>
							</div>
						))}
					</div>
				)}
			</div>

			<div className="space-y-3">
				<div className="flex items-center justify-between">
					<h3 className="text-sm font-semibold text-zinc-200">
						Downloads locais
					</h3>
					<span className="text-xs text-zinc-500">{downloads.length}</span>
				</div>
				{downloads.length === 0 ? (
					<EmptyState icon={HardDrive} title="Nenhum download local" />
				) : (
					<div className="max-h-[500px] space-y-1.5 overflow-y-auto ep-scrollbar">
						{downloads.map((dl) => {
							const downloaded = Number(
								dl.downloaded ?? dl.downloaded_bytes ?? 0,
							);
							const total = Number(dl.total ?? dl.total_bytes ?? 0);
							const progress =
								total > 0
									? Math.min(100, (downloaded / total) * 100)
									: Number(dl.progress ?? 0);
							return (
								<div
									key={dl.download_id}
									className="rounded-lg border border-zinc-800/40 px-3 py-2.5 space-y-2"
								>
									<div className="flex items-center justify-between gap-3">
										<p className="truncate text-sm text-zinc-200">{dl.name}</p>
										<span
											className={cn(
												"text-[10px] font-medium",
												progress >= 100 ? "text-emerald-400" : "text-zinc-500",
											)}
										>
											{progress.toFixed(0)}%
										</span>
									</div>
									<div className="h-1 rounded-full bg-zinc-800">
										<div
											className="h-full w-full origin-left rounded-full bg-zinc-400 transition-transform"
											style={{
												transform: `scaleX(${Math.min(100, Math.max(0, progress)) / 100})`,
											}}
										/>
									</div>
									<div className="flex justify-between text-[11px] text-zinc-600">
										<span>
											{formatBytes(downloaded)} / {formatBytes(total)}
										</span>
										<span>{String(dl.status ?? dl.state ?? "")}</span>
									</div>
								</div>
							);
						})}
					</div>
				)}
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
