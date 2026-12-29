import { FileText, Film, HardDrive, Loader2, Play } from "lucide-react";
import { useTorrentFiles } from "@/hooks/useTorrent";
import { formatBytes } from "@/lib/format-utils";
import { useI18n } from "@/lib/i18n";
import type { TorrentSeedInfo } from "@/server/torrent";
import { getTorrentKey } from "./torrent-workspace-utils";

const VIDEO_EXT_RE = /\.(mkv|mp4|webm|avi|mov|m4v|ts)$/i;

export function TorrentFilesPanel({
	torrent,
	onWatchFile,
}: {
	torrent: TorrentSeedInfo | null;
	onWatchFile?: (torrent: TorrentSeedInfo, fileIndex: number) => void;
}) {
	const { t } = useI18n();
	const torrentId = torrent ? getTorrentKey(torrent) : null;
	const { data: filesData, isLoading } = useTorrentFiles(torrentId);
	const files = filesData?.files ?? [];

	if (!torrent) {
		return (
			<EmptyState icon={FileText} title={t("torrentUi.empty.noSelection")} />
		);
	}
	if (isLoading && !files.length) {
		return (
			<div className="flex items-center justify-center gap-2 py-16 text-xs text-zinc-500">
				<Loader2 className="size-4 animate-spin" />
				<span>{t("torrentUi.files.loading")}</span>
			</div>
		);
	}
	if (files.length === 0) {
		return <EmptyState icon={HardDrive} title={t("torrentUi.files.empty")} />;
	}

	return (
		<div className="overflow-hidden rounded-2xl bg-[#101013] p-4 sm:p-5">
			<div className="mb-3 flex items-center justify-between gap-3 px-1">
				<p className="truncate text-xs font-medium text-zinc-300">
					{torrent.name}
				</p>
				<span className="shrink-0 text-[11px] text-zinc-500 tabular-nums">
					{files.length === 1
						? t("torrentUi.files.countOne", { count: files.length })
						: t("torrentUi.files.countMany", { count: files.length })}
				</span>
			</div>

			<div className="max-h-[520px] space-y-1 overflow-y-auto ep-scrollbar">
				{files.map((file) => {
					const isVideo = VIDEO_EXT_RE.test(file.name);
					return (
						<div
							key={`${file.index}-${file.path}`}
							className="group flex items-center justify-between gap-3 rounded-xl bg-white/[0.02] px-3.5 py-2.5 transition-colors hover:bg-white/[0.06]"
						>
							<div className="flex min-w-0 flex-1 items-center gap-3">
								{isVideo ? (
									<Film className="size-4 shrink-0 text-zinc-400" />
								) : (
									<FileText className="size-4 shrink-0 text-zinc-600" />
								)}
								<div className="min-w-0 flex-1">
									<p className="truncate text-xs font-medium text-zinc-200">
										{file.name}
									</p>
									{file.path !== file.name && (
										<p className="truncate text-[10.5px] text-zinc-600">
											{file.path}
										</p>
									)}
								</div>
							</div>

							<div className="flex shrink-0 items-center gap-2.5">
								<span className="text-[11px] text-zinc-500 tabular-nums">
									{formatBytes(file.size)}
								</span>
								{isVideo && onWatchFile && (
									<button
										type="button"
										onClick={() => onWatchFile(torrent, file.index)}
										className="inline-flex h-7 transform-gpu items-center gap-1 rounded-lg bg-zinc-200 px-2.5 text-[11px] font-semibold text-zinc-950 transition-[background-color,transform] duration-150 hover:bg-zinc-100 active:scale-[0.95]"
									>
										<Play className="size-3 fill-current" />
										<span>{t("common.play")}</span>
									</button>
								)}
							</div>
						</div>
					);
				})}
			</div>
		</div>
	);
}

function EmptyState({
	icon: Icon,
	title,
}: {
	icon: typeof FileText;
	title: string;
}) {
	return (
		<div className="flex flex-col items-center justify-center rounded-2xl bg-[#101013] px-6 py-16 text-center">
			<Icon className="mb-2.5 size-6 text-zinc-600" />
			<p className="text-xs font-medium text-zinc-500">{title}</p>
		</div>
	);
}
