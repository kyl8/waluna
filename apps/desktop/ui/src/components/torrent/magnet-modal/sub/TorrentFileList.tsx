import { Check, Loader2, Play } from "lucide-react";
import { formatBytes } from "@/lib/format-utils";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { TorrentFileItem } from "../types/magnet-modal.types";

interface TorrentFileListProps {
	files: TorrentFileItem[];
	selectedFileSet: Set<number>;
	isMultiFile: boolean;
	startingFileIndex: number | null;
	isUpdatingFiles: boolean;
	onToggleFile: (index: number) => void;
	onSelectAll: () => void;
	onWatchFile: (index: number) => void;
}

export function TorrentFileList({
	files,
	selectedFileSet,
	isMultiFile,
	startingFileIndex,
	isUpdatingFiles,
	onToggleFile,
	onSelectAll,
	onWatchFile,
}: TorrentFileListProps) {
	const { t } = useI18n();
	return (
		<div className="min-h-0 overflow-hidden rounded-xl bg-white/[0.03] p-2">
			<div className="mb-1.5 flex items-center justify-between gap-3 px-2 py-1">
				<span className="text-[11px] font-medium text-zinc-500">
					{t("torrentUi.tabs.files")}
				</span>
				<button
					type="button"
					onClick={onSelectAll}
					className="rounded-md px-2 py-0.5 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
				>
					{t("torrentUi.magnet.selectAll")}
				</button>
			</div>

			<div className="episode-source-scrollbar max-h-[min(320px,44vh)] space-y-0.5 overflow-y-auto pr-1">
				{files.map((file) => {
					const selected = selectedFileSet.has(file.index);
					const isVideo = file.path.match(/\.(mp4|mkv|avi|webm|m4v|mov)$/i);
					const isThisStarting = startingFileIndex === file.index;

					return (
						<div
							key={file.index}
							className={cn(
								"flex w-full min-w-0 items-center gap-2 rounded-lg px-2.5 py-2 text-left transition-colors",
								selected ? "bg-white/[0.08]" : "hover:bg-white/[0.04]",
							)}
						>
							<button
								type="button"
								onClick={() => onToggleFile(file.index)}
								className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md outline-none"
							>
								<span
									className={cn(
										"flex size-4 shrink-0 items-center justify-center rounded-full transition-colors",
										selected
											? "bg-zinc-200 text-zinc-950"
											: "bg-white/[0.08] text-transparent",
									)}
								>
									<Check className="size-2.5" strokeWidth={3} />
								</span>
								<div className="min-w-0 flex-1 text-left">
									<p
										className="truncate text-xs font-medium text-zinc-100"
										title={file.path}
									>
										{file.path.split(/[\\/]/).pop() || file.path}
									</p>
									{file.path.includes("/") || file.path.includes("\\") ? (
										<p
											className="truncate text-[10.5px] text-zinc-600"
											title={file.path}
										>
											{file.path}
										</p>
									) : null}
								</div>
								<span className="shrink-0 text-[11px] tabular-nums text-zinc-500">
									{formatBytes(file.size)}
								</span>
							</button>

							{isMultiFile && isVideo && (
								<button
									type="button"
									disabled={isUpdatingFiles}
									onClick={() => onWatchFile(file.index)}
									title={t("torrentUi.magnet.watchFileTitle")}
									aria-label={t("torrentUi.magnet.watchFileTitle")}
									className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-zinc-300 transition-colors hover:bg-zinc-200 hover:text-zinc-950 disabled:opacity-45"
								>
									{isThisStarting ? (
										<Loader2 className="size-3.5 animate-spin" />
									) : (
										<Play className="size-3 fill-current" />
									)}
								</button>
							)}
						</div>
					);
				})}
			</div>
		</div>
	);
}
