import { useNavigate } from "@tanstack/react-router";
import {
	Activity,
	ArrowDown,
	ArrowUp,
	HardDrive,
	Network,
	Users,
	WifiOff,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/ui/stat-card";
import {
	useDeleteDownload,
	usePauseDownload,
	useResumeDownload,
	useSeedList,
	useUpdateOnlyTorrentFiles,
} from "@/hooks/useTorrent";
import { formatBytes, formatMbps } from "@/lib/format-utils";
import { cn } from "@/lib/utils";
import { TorrentCardWithFiles } from "./torrent-card-with-files";
import { TorrentFilesPanel } from "./torrent-files-panel";
import { TorrentPeersTable } from "./torrent-peers-table";
import { TorrentProtocolDot } from "./torrent-protocol-dot";
import { TorrentSectionHeader } from "./torrent-section-header";
import {
	SECTION_META,
	type TorrentWorkspaceProps,
	type WorkspaceSection,
} from "./torrent-workspace.types";
import { getTorrentKey } from "./torrent-workspace-utils";

export function TorrentWorkspace({ onSelectTorrent }: TorrentWorkspaceProps) {
	const { data, isLoading, error } = useSeedList();
	const { mutate: pauseDownload } = usePauseDownload();
	const { mutate: resumeDownload } = useResumeDownload();
	const { mutate: deleteDownload } = useDeleteDownload();
	const { mutateAsync: updateOnlyFiles } = useUpdateOnlyTorrentFiles();
	const navigate = useNavigate();

	const [section, setSection] = useState<WorkspaceSection>("overview");
	const [selectedTorrentKey, setSelectedTorrentKey] = useState<string | null>(
		null,
	);

	const torrents = data?.torrents ?? [];
	const stats = data?.stats;
	const connectivity = data?.connectivity;

	const selectedTorrent = useMemo(() => {
		if (!torrents.length) return null;
		if (!selectedTorrentKey) return torrents[0] ?? null;
		return (
			torrents.find(
				(torrent) => getTorrentKey(torrent) === selectedTorrentKey,
			) ??
			torrents[0] ??
			null
		);
	}, [selectedTorrentKey, torrents]);

	const selectedTorrentKeyResolved = selectedTorrent
		? getTorrentKey(selectedTorrent)
		: null;
	const totalPeersLive = stats?.total_peers_connected ?? 0;
	const totalPeersSeen = stats?.total_peers_seen ?? 0;
	const totalPeersDead = stats?.total_peers_dead ?? 0;

	useEffect(() => {
		if (!torrents.length) return;

		const keyExists = selectedTorrentKey
			? torrents.some(
					(torrent) => getTorrentKey(torrent) === selectedTorrentKey,
				)
			: false;
		if (!selectedTorrentKey || !keyExists) {
			setSelectedTorrentKey(getTorrentKey(torrents[0]));
		}
	}, [selectedTorrentKey, torrents]);

	useEffect(() => {
		if (selectedTorrentKeyResolved) {
			onSelectTorrent?.(selectedTorrentKeyResolved);
		}
	}, [onSelectTorrent, selectedTorrentKeyResolved]);

	if (isLoading) {
		return (
			<div className="space-y-5" aria-busy="true">
				<div className="flex flex-wrap items-center gap-2">
					{SECTION_META.map((item) => (
						<Skeleton
							key={item.id}
							containerClassName="min-w-0 flex-1 basis-[calc(50%_-_0.25rem)] sm:w-32 sm:flex-none sm:basis-auto"
							height={36}
							borderRadius={8}
						/>
					))}
				</div>
				<div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
					{["total", "live", "seen", "uploaded"].map((slot) => (
						<Skeleton key={slot} height={80} borderRadius={8} />
					))}
				</div>
				<div className="grid gap-4 xl:grid-cols-2">
					<Skeleton height={256} borderRadius={8} />
					<Skeleton height={256} borderRadius={8} />
				</div>
			</div>
		);
	}

	if (error) {
		return (
			<div className="flex flex-col items-center justify-center rounded-lg border border-zinc-800/50 bg-zinc-950 px-6 py-20 text-zinc-500">
				<WifiOff className="mb-3 h-9 w-9 text-red-300" />
				<p className="text-sm font-semibold text-zinc-100">
					Falha na conexao com o servidor de torrents
				</p>
				<p className="mt-1 text-xs font-medium text-zinc-400">
					Verifique se o backend esta rodando
				</p>
			</div>
		);
	}

	return (
		<div className="sources-reveal flex flex-col gap-5">
			<nav className="flex flex-wrap items-center gap-2 text-zinc-100">
				{SECTION_META.map((item) => {
					const Icon = item.icon;
					const active = section === item.id;

					return (
						<button
							key={item.id}
							type="button"
							onClick={() => setSection(item.id)}
							className={cn(
								"inline-flex min-w-[116px] shrink-0 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-[background-color,color,transform] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100 active:translate-y-0 sm:min-w-[124px] sm:flex-none",
								active
									? "translate-y-0 bg-zinc-800/80 text-zinc-100"
									: "bg-zinc-950 text-zinc-400 hover:-translate-y-0.5 hover:bg-zinc-800/50 hover:text-zinc-100",
							)}
							aria-pressed={active}
						>
							<Icon className="size-4" />
							{item.label}
						</button>
					);
				})}
			</nav>

			<main className="min-w-0 space-y-5">
				{section === "overview" && (
					<div className="space-y-6">
						<div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
							<StatCard
								className="border-zinc-800/50 bg-zinc-950"
								icon={Activity}
								label="Torrent totais"
								value={data?.count || 0}
							/>
							<StatCard
								className="border-zinc-800/50 bg-zinc-950"
								icon={Users}
								label="Peers Live"
								value={totalPeersLive}
							/>
							<StatCard
								className="border-zinc-800/50 bg-zinc-950"
								icon={Network}
								label="Peers Vistos"
								value={totalPeersSeen}
							/>
							<StatCard
								className="border-zinc-800/50 bg-zinc-950"
								icon={ArrowUp}
								label="Uploaded"
								value={formatBytes(stats?.total_uploaded_bytes || 0)}
							/>
						</div>

						<div className="grid gap-4 xl:grid-cols-2">
							<div className="space-y-3 rounded-lg border border-zinc-800/50 bg-zinc-950 p-5">
								<TorrentSectionHeader title="Velocidade e Transferência" />
								<div className="grid grid-cols-2 gap-3 text-xs tabular-nums">
									<div className="rounded-md bg-zinc-900/70 p-3">
										<p className="text-zinc-400">Download</p>
										<p className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-zinc-100">
											<ArrowDown className="size-3.5 text-emerald-400" />
											{formatMbps(stats?.total_download_speed_mbps || 0)}
										</p>
									</div>
									<div className="rounded-md bg-zinc-900/70 p-3">
										<p className="text-zinc-400">Upload</p>
										<p className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-zinc-100">
											<ArrowUp className="size-3.5 text-zinc-300" />
											{formatMbps(stats?.total_upload_speed_mbps || 0)}
										</p>
									</div>
									<div className="rounded-md bg-zinc-900/70 p-3">
										<p className="text-zinc-400">Baixado</p>
										<p className="mt-1 text-sm font-semibold text-zinc-100">
											{formatBytes(stats?.total_downloaded_bytes || 0)}
										</p>
									</div>
									<div className="rounded-md bg-zinc-900/70 p-3">
										<p className="text-zinc-400">Peers Inativos</p>
										<p className="mt-1 text-sm font-semibold text-zinc-100">
											{totalPeersDead}
										</p>
									</div>
								</div>
							</div>

							<div className="space-y-3 rounded-lg border border-zinc-800/50 bg-zinc-950 p-5">
								<TorrentSectionHeader title="Conectividade" />
								<div className="flex flex-wrap gap-2">
									<TorrentProtocolDot
										active={connectivity?.has_dht ?? false}
										label="DHT"
									/>
									<TorrentProtocolDot
										active={connectivity?.has_pex ?? true}
										label="PEX"
									/>
									<TorrentProtocolDot
										active={connectivity?.has_lpd ?? false}
										label="LSD"
									/>
									<TorrentProtocolDot
										active={connectivity?.upnp_enabled ?? false}
										label="UPnP"
									/>
									<TorrentProtocolDot
										active={Boolean(connectivity?.tcp_listen_port)}
										label={
											connectivity?.tcp_listen_port
												? `TCP ${connectivity.tcp_listen_port}`
												: "Sem porta TCP"
										}
									/>
								</div>
							</div>
						</div>
					</div>
				)}

				{section === "torrents" && (
					<div className="space-y-4">
						<TorrentSectionHeader title="Torrents" />

						{torrents.length === 0 ? (
							<div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-zinc-800 py-20 text-zinc-400">
								<HardDrive className="mb-4 h-12 w-12 opacity-20" />
								<p className="text-sm font-semibold text-zinc-100">
									Nenhum torrent ativo
								</p>
								<p className="mt-1 text-xs font-medium text-zinc-400">
									Use Magnet para adicionar um torrent
								</p>
							</div>
						) : (
							<div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
								{torrents.map((torrent) => (
									<TorrentCardWithFiles
										key={getTorrentKey(torrent)}
										torrent={torrent}
										onSelect={(id) => {
											setSelectedTorrentKey(id);
											onSelectTorrent?.(id);
										}}
										onPause={(id) => {
											pauseDownload(id, {
												onSuccess: () => toast.success("Torrent pausado"),
												onError: (err: unknown) =>
													toast.error(`Erro ao pausar: ${String(err)}`),
											});
										}}
										onResume={(id) => {
											resumeDownload(id, {
												onSuccess: () => toast.success("Torrent retomado"),
												onError: (err: unknown) =>
													toast.error(`Erro ao retomar: ${String(err)}`),
											});
										}}
										onDelete={(id) => {
											deleteDownload(id, {
												onSuccess: () =>
													toast.success("Torrent e arquivos removidos"),
												onError: (err: unknown) =>
													toast.error(`Erro ao remover: ${String(err)}`),
											});
										}}
										onWatchDirect={async (id, fileIndex) => {
											const selectedFileIndex = fileIndex ?? 0;
											if (torrent.status === "selecting_files") {
												try {
													await updateOnlyFiles({
														id,
														onlyFiles: [selectedFileIndex],
													});
												} catch (err) {
													toast.error(
														`Erro ao selecionar arquivo: ${String(err)}`,
													);
													return;
												}
											}

											navigate({
												to: "/watch/$id",
												params: { id },
												search: {
													type: "torrent",
													name: torrent.name,
													fileIndex: selectedFileIndex,
													streamMode: "direct",
												},
											});
										}}
										onViewPeers={(id, name) => {
											setSelectedTorrentKey(id);
											setSection("peers");
											onSelectTorrent?.(id);
											toast.message(`Peers de ${name}`);
										}}
									/>
								))}
							</div>
						)}
					</div>
				)}

				{section === "peers" && (
					<div className="space-y-4">
						<TorrentSectionHeader title="Peers" />
						<TorrentPeersTable torrent={selectedTorrent} />
					</div>
				)}

				{section === "files" && (
					<div className="space-y-4">
						<TorrentSectionHeader title="Arquivos" />
						<TorrentFilesPanel torrent={selectedTorrent} />
					</div>
				)}
			</main>
		</div>
	);
}
