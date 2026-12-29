import { useNavigate } from "@tanstack/react-router";
import {
	Activity,
	ArrowDown,
	ArrowUp,
	HardDrive,
	Magnet,
	Trash2,
	Users,
	WifiOff,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import {
	useDeleteDownload,
	usePauseDownload,
	useResumeDownload,
	useSeedList,
	useUpdateOnlyTorrentFiles,
} from "@/hooks/useTorrent";
import { formatBytes, formatMbps } from "@/lib/format-utils";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { TorrentSeedInfo } from "@/server/torrent";
import { getSeedRatio, RECOMMENDED_SEED_RATIO } from "./torrent-card-state";
import { TorrentCardWithFiles } from "./torrent-card-with-files";
import { TorrentFilesPanel } from "./torrent-files-panel";
import { TorrentPeersTable } from "./torrent-peers-table";
import { TorrentProtocolDot } from "./torrent-protocol-dot";
import {
	SECTION_META,
	type TorrentWorkspaceProps,
	type WorkspaceSection,
} from "./torrent-workspace.types";
import { getTorrentKey } from "./torrent-workspace-utils";

export function TorrentWorkspace({
	onSelectTorrent,
	onOpenMagnet,
}: TorrentWorkspaceProps) {
	const { t } = useI18n();
	const { data, isLoading, error } = useSeedList();
	const { mutate: pauseDownload } = usePauseDownload();
	const { mutate: resumeDownload } = useResumeDownload();
	const { mutate: deleteDownload } = useDeleteDownload();
	const { mutateAsync: updateOnlyFiles } = useUpdateOnlyTorrentFiles();
	const navigate = useNavigate();

	const [section, setSection] = useState<WorkspaceSection>("torrents");
	const [selectedTorrentKey, setSelectedTorrentKey] = useState<string | null>(
		null,
	);
	const [pendingDelete, setPendingDelete] = useState<TorrentSeedInfo | null>(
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

	const executeDelete = useCallback(
		(id: string) => {
			deleteDownload(id, {
				onSuccess: () => toast.success(t("torrentUi.toast.removed")),
				onError: (err: unknown) =>
					toast.error(t("torrentUi.toast.removeError", { error: String(err) })),
			});
		},
		[deleteDownload, t],
	);

	const handleRequestDelete = useCallback(
		(torrent: TorrentSeedInfo) => {
			if (torrent.is_seeding || torrent.finished) {
				setPendingDelete(torrent);
				return;
			}
			executeDelete(getTorrentKey(torrent));
		},
		[executeDelete],
	);

	const handleWatchDirect = useCallback(
		async (torrent: TorrentSeedInfo, fileIndex?: number) => {
			const id = getTorrentKey(torrent);
			const selectedFileIndex = fileIndex ?? 0;
			if (torrent.selecting_files) {
				try {
					await updateOnlyFiles({ id, onlyFiles: [selectedFileIndex] });
				} catch (err) {
					toast.error(
						t("torrentUi.toast.selectFileError", { error: String(err) }),
					);
					return;
				}
			}
			void navigate({
				to: "/watch/$id",
				params: { id },
				search: {
					type: "torrent",
					name: torrent.name,
					fileIndex: selectedFileIndex,
					streamMode: "direct",
				},
			});
		},
		[navigate, t, updateOnlyFiles],
	);

	if (isLoading) {
		return (
			<div className="flex flex-col gap-5" aria-busy="true">
				<div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
					{["ativos", "dl", "ul", "peers"].map((slot) => (
						<div key={slot} className="h-[74px] rounded-2xl bg-[#101013]" />
					))}
				</div>
				<div className="mx-auto h-10 w-72 rounded-xl bg-[#101013]" />
				<div className="grid gap-3.5 md:grid-cols-2">
					<div className="h-48 rounded-2xl bg-[#101013]" />
					<div className="h-48 rounded-2xl bg-[#101013]" />
				</div>
			</div>
		);
	}

	if (error) {
		return (
			<div className="flex flex-col items-center justify-center rounded-2xl bg-[#101013] px-6 py-20 text-center">
				<WifiOff className="mb-3 size-8 text-zinc-500" />
				<p className="text-sm font-semibold text-zinc-100">
					{t("torrentUi.error.noConnection")}
				</p>
				<p className="mt-1 text-xs text-zinc-500">
					{t("torrentUi.error.checkBackend")}
				</p>
			</div>
		);
	}

	const totalPeersLive = stats?.total_peers_connected ?? 0;
	const totalPeersSeen = stats?.total_peers_seen ?? 0;
	const seedingCount =
		stats?.seeding ?? torrents.filter((t) => t.is_seeding).length;

	return (
		<div className="flex flex-col gap-5">
			{/* Compact unified telemetry strip */}
			<div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
				<MetricTile
					icon={Activity}
					label={t("torrentUi.metrics.active")}
					value={String(data?.count ?? torrents.length)}
					sub={
						seedingCount > 0
							? t("torrentUi.metrics.seedingCount", { count: seedingCount })
							: undefined
					}
				/>
				<MetricTile
					icon={ArrowDown}
					label={t("torrentUi.metrics.download")}
					value={formatMbps(stats?.total_download_speed_mbps || 0)}
					sub={formatBytes(stats?.total_downloaded_bytes || 0)}
				/>
				<MetricTile
					icon={ArrowUp}
					label={t("torrentUi.metrics.upload")}
					value={formatMbps(stats?.total_upload_speed_mbps || 0)}
					sub={formatBytes(stats?.total_uploaded_bytes || 0)}
				/>
				<MetricTile
					icon={Users}
					label={t("torrentUi.metrics.peers")}
					value={String(totalPeersLive)}
					sub={t("torrentUi.metrics.seenCount", { count: totalPeersSeen })}
				/>
			</div>

			{/* Inline protocol pills */}
			<div className="flex flex-wrap items-center justify-center gap-1.5">
				<TorrentProtocolDot
					active={connectivity?.has_dht ?? false}
					label="DHT"
				/>
				<TorrentProtocolDot
					active={connectivity?.has_pex ?? false}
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
							? t("torrentUi.protocol.tcpPort", {
									port: connectivity.tcp_listen_port,
								})
							: t("torrentUi.protocol.noTcp")
					}
				/>
			</div>

			{/* Centered Waluna segmented tabs + discrete magnet trigger */}
			<nav
				aria-label={t("torrentUi.tabsAria")}
				className="flex items-center justify-center gap-2"
			>
				<div className="inline-flex items-center gap-1 rounded-xl bg-white/[0.04] p-1">
					{SECTION_META.map((item) => {
						const Icon = item.icon;
						const active = section === item.id;
						const badge =
							item.id === "torrents" && torrents.length > 0
								? torrents.length
								: item.id === "peers" && totalPeersLive > 0
									? totalPeersLive
									: null;
						return (
							<button
								key={item.id}
								type="button"
								onClick={() => setSection(item.id)}
								aria-pressed={active}
								className={cn(
									"inline-flex h-8 transform-gpu items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.96]",
									active
										? "bg-zinc-200 font-semibold text-zinc-950"
										: "font-medium text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100",
								)}
							>
								<Icon className="size-3.5" aria-hidden="true" />
								<span>{t(item.labelKey)}</span>
								{badge !== null && (
									<span
										className={cn(
											"rounded-full px-1.5 py-0.2 text-[10px] tabular-nums",
											active
												? "bg-black/15 text-zinc-950"
												: "bg-white/[0.07] text-zinc-400",
										)}
									>
										{badge}
									</span>
								)}
							</button>
						);
					})}
				</div>
				{onOpenMagnet && (
					<button
						type="button"
						onClick={onOpenMagnet}
						title={t("torrentUi.addMagnetShortcut")}
						aria-label={t("torrentUi.addMagnet")}
						className="inline-flex size-10 transform-gpu items-center justify-center rounded-xl bg-white/[0.05] text-zinc-300 transition-[background-color,color,transform] duration-150 ease-out hover:bg-white/[0.1] hover:text-white active:scale-[0.95]"
					>
						<Magnet className="size-4" aria-hidden="true" />
					</button>
				)}
			</nav>

			{/* Torrent selector when inspecting Arquivos or Peers with 2+ torrents */}
			{section !== "torrents" && torrents.length > 1 && (
				<div className="flex flex-wrap items-center justify-center gap-1.5">
					{torrents.map((item) => {
						const key = getTorrentKey(item);
						const active = key === selectedTorrentKeyResolved;
						return (
							<button
								key={key}
								type="button"
								onClick={() => setSelectedTorrentKey(key)}
								className={cn(
									"max-w-[240px] truncate rounded-full px-3 py-1 text-[11px] font-medium transition-colors",
									active
										? "bg-white/[0.14] text-zinc-100"
										: "bg-white/[0.04] text-zinc-500 hover:bg-white/[0.08] hover:text-zinc-200",
								)}
							>
								{item.name}
							</button>
						);
					})}
				</div>
			)}

			<div key={section} className="waluna-settings-panel min-w-0">
				{section === "torrents" &&
					(torrents.length === 0 ? (
						<div className="flex flex-col items-center justify-center rounded-2xl bg-[#101013] px-6 py-20 text-center">
							<HardDrive className="mb-3 size-8 text-zinc-600" />
							<p className="text-sm font-semibold text-zinc-100">
								{t("torrentUi.empty.title")}
							</p>
							<p className="mt-1 text-xs text-zinc-500">
								{t("torrentUi.empty.hint")}
							</p>
							{onOpenMagnet && (
								<button
									type="button"
									onClick={onOpenMagnet}
									className="mt-4 inline-flex h-9 transform-gpu items-center gap-2 rounded-xl bg-white/[0.07] px-4 text-xs font-medium text-zinc-200 transition-[background-color,transform] duration-150 hover:bg-white/[0.12] hover:text-white active:scale-[0.96]"
								>
									<Magnet className="size-3.5" />
									<span>{t("torrentUi.addMagnet")}</span>
								</button>
							)}
						</div>
					) : (
						<div
							className={cn(
								"grid gap-3.5",
								torrents.length === 1
									? "mx-auto max-w-lg grid-cols-1"
									: "md:grid-cols-2",
							)}
						>
							{torrents.map((torrent) => {
								const key = getTorrentKey(torrent);
								return (
									<TorrentCardWithFiles
										key={key}
										torrent={torrent}
										selected={key === selectedTorrentKeyResolved}
										onSelect={(id) => {
											setSelectedTorrentKey(id);
											onSelectTorrent?.(id);
										}}
										onPause={(id) => {
											pauseDownload(id, {
												onSuccess: () =>
													toast.success(
														torrent.is_seeding
															? t("torrentUi.toast.seedingPaused")
															: t("torrentUi.toast.paused"),
													),
												onError: (err: unknown) =>
													toast.error(
														t("torrentUi.toast.pauseError", {
															error: String(err),
														}),
													),
											});
										}}
										onResume={(id) => {
											resumeDownload(id, {
												onSuccess: () =>
													toast.success(
														torrent.finished
															? t("torrentUi.toast.seedingResumed")
															: t("torrentUi.toast.resumed"),
													),
												onError: (err: unknown) =>
													toast.error(
														t("torrentUi.toast.resumeError", {
															error: String(err),
														}),
													),
											});
										}}
										onDelete={() => handleRequestDelete(torrent)}
										onWatchDirect={async (_id, fileIndex) => {
											await handleWatchDirect(torrent, fileIndex);
										}}
										onViewFiles={(id) => {
											setSelectedTorrentKey(id);
											setSection("files");
											onSelectTorrent?.(id);
										}}
										onViewPeers={(id) => {
											setSelectedTorrentKey(id);
											setSection("peers");
											onSelectTorrent?.(id);
										}}
									/>
								);
							})}
						</div>
					))}

				{section === "files" && (
					<TorrentFilesPanel
						torrent={selectedTorrent}
						onWatchFile={(t, idx) => void handleWatchDirect(t, idx)}
					/>
				)}

				{section === "peers" && <TorrentPeersTable torrent={selectedTorrent} />}
			</div>

			<SeedingDeleteDialog
				torrent={pendingDelete}
				onClose={() => setPendingDelete(null)}
				onConfirmDelete={(t) => {
					executeDelete(getTorrentKey(t));
					setPendingDelete(null);
				}}
			/>
		</div>
	);
}

function SeedingDeleteDialog({
	torrent,
	onClose,
	onConfirmDelete,
}: {
	torrent: TorrentSeedInfo | null;
	onClose: () => void;
	onConfirmDelete: (torrent: TorrentSeedInfo) => void;
}) {
	const { t } = useI18n();
	if (!torrent) return null;
	const ratio = getSeedRatio(torrent);
	const reachedGoal = ratio >= RECOMMENDED_SEED_RATIO;
	const progress = Math.min(1, ratio / RECOMMENDED_SEED_RATIO);
	const baseBytes =
		torrent.progress_bytes > 0 ? torrent.progress_bytes : torrent.total_bytes;

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="w-[calc(100vw-2rem)] max-w-[440px] gap-0 overflow-hidden rounded-2xl border-0 bg-[#0d0d10] p-6 text-zinc-100 shadow-[0_24px_80px_rgba(0,0,0,0.85)]">
				<DialogHeader className="text-left">
					<div className="flex items-center gap-3">
						<div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] text-zinc-200">
							<ArrowUp className="size-4" />
						</div>
						<div className="min-w-0">
							<DialogTitle className="text-sm font-semibold text-zinc-100">
								{torrent.is_seeding
									? t("torrentUi.deleteDialog.seedingTitle")
									: t("torrentUi.deleteDialog.finishedTitle")}
							</DialogTitle>
							<DialogDescription className="truncate text-[11px] text-zinc-500">
								{torrent.name}
							</DialogDescription>
						</div>
					</div>
				</DialogHeader>

				<div className="mt-4 space-y-3">
					<div className="rounded-xl bg-white/[0.04] p-3.5">
						<div className="flex items-center justify-between text-[11px] tabular-nums">
							<span className="font-medium text-zinc-200">
								{t("torrentUi.deleteDialog.currentRatio", {
									ratio: ratio.toFixed(2),
								})}
								<span className="text-zinc-500">
									{" "}
									/ {RECOMMENDED_SEED_RATIO}.0x
								</span>
							</span>
							<span className="text-zinc-500">
								↑ {formatBytes(torrent.uploaded_bytes)} /{" "}
								{formatBytes(baseBytes)}
							</span>
						</div>
						<div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/[0.08]">
							<div
								className="h-full w-full origin-left rounded-full bg-zinc-200 transition-transform duration-300 ease-out"
								style={{ transform: `scaleX(${progress})` }}
							/>
						</div>
					</div>

					<p className="text-xs leading-relaxed text-zinc-400">
						{reachedGoal
							? t("torrentUi.deleteDialog.reachedGoalDesc", {
									ratio: ratio.toFixed(2),
								})
							: t("torrentUi.deleteDialog.belowGoalDesc", {
									goal: RECOMMENDED_SEED_RATIO,
								})}
					</p>
				</div>

				<div className="mt-5 flex items-center justify-end gap-2">
					<button
						type="button"
						onClick={() => onConfirmDelete(torrent)}
						className="inline-flex h-9 transform-gpu items-center justify-center gap-1.5 rounded-xl bg-red-500/14 px-3.5 text-xs font-medium text-red-200 transition-[background-color,transform] duration-150 hover:bg-red-500/22 active:scale-[0.96]"
					>
						<Trash2 className="size-3.5" />
						<span>{t("torrentUi.deleteDialog.confirmDelete")}</span>
					</button>
					<button
						type="button"
						onClick={onClose}
						className="inline-flex h-9 transform-gpu items-center justify-center rounded-xl bg-zinc-200 px-4 text-xs font-semibold text-zinc-950 transition-[background-color,transform] duration-150 hover:bg-zinc-100 active:scale-[0.96]"
					>
						{t("torrentUi.deleteDialog.keepSeeding")}
					</button>
				</div>
			</DialogContent>
		</Dialog>
	);
}

function MetricTile({
	icon: Icon,
	label,
	value,
	sub,
}: {
	icon: typeof Activity;
	label: string;
	value: string;
	sub?: string;
}) {
	return (
		<div className="flex flex-col items-center justify-center rounded-2xl bg-[#101013] px-4 py-3.5 text-center">
			<div className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-zinc-500">
				<Icon className="size-3.5" aria-hidden="true" />
				<span>{label}</span>
			</div>
			<p className="mt-1 text-base font-semibold tabular-nums text-zinc-100">
				{value}
			</p>
			{sub && (
				<p className="mt-0.5 text-[10.5px] tabular-nums text-zinc-500">{sub}</p>
			)}
		</div>
	);
}
