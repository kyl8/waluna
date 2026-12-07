import { Check, Loader2, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatBytes } from "@/lib/format-utils";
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
	return (
		<div className="min-h-0 overflow-hidden rounded-lg bg-zinc-950 ring-1 ring-zinc-900">
			<div className="flex items-center justify-between gap-3 border-b border-zinc-900 px-3 py-2">
				<span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
					Arquivos
				</span>
				<Button
					type="button"
					variant="ghost"
					size="sm"
					className="h-7 rounded-md px-2 text-[10px] font-semibold text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
					onClick={onSelectAll}
				>
					Selecionar tudo
				</Button>
			</div>

			<div className="episode-source-scrollbar max-h-[min(330px,45vh)] overflow-y-auto pr-1">
				{files.map((file) => {
					const selected = selectedFileSet.has(file.index);
					const isVideo = file.path.match(/\.(mp4|mkv|avi|webm|m4v|mov)$/i);
					const isThisStarting = startingFileIndex === file.index;

					return (
						<div
							key={file.index}
							className={cn(
								"flex w-full min-w-0 items-center gap-2 px-3 py-2.5 text-left transition-colors sm:gap-3",
								selected ? "bg-zinc-800/70" : "hover:bg-zinc-900",
							)}
						>
							<button
								type="button"
								onClick={() => onToggleFile(file.index)}
								className="flex min-w-0 flex-1 items-center gap-3 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-zinc-100/20"
							>
								<span
									className={cn(
										"flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors",
										selected
											? "border-zinc-100 bg-zinc-100 text-zinc-950"
											: "border-zinc-700 text-transparent",
									)}
								>
									<Check className="h-3 w-3" />
								</span>
								<div className="min-w-0 flex-1 text-left">
									<p
										className="truncate text-sm font-medium text-zinc-100"
										title={file.path}
									>
										{file.path.split(/[\\/]/).pop() || file.path}
									</p>
									{file.path.includes("/") || file.path.includes("\\") ? (
										<p
											className="truncate text-[11px] text-zinc-600"
											title={file.path}
										>
											{file.path}
										</p>
									) : null}
								</div>
								<span className="shrink-0 rounded-full bg-zinc-950 px-2 py-0.5 text-[11px] tabular-nums text-zinc-500">
									{formatBytes(file.size)}
								</span>
							</button>

							{isMultiFile && isVideo && (
								<div className="shrink-0 border-l border-zinc-900 pl-2 sm:pl-3">
									<Button
										type="button"
										variant="ghost"
										size="icon"
										className="h-8 w-8 rounded-full text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
										disabled={isUpdatingFiles}
										onClick={() => onWatchFile(file.index)}
										title="Assistir este arquivo"
									>
										{isThisStarting ? (
											<Loader2 className="h-4 w-4 animate-spin" />
										) : (
											<Play className="h-4 w-4" />
										)}
									</Button>
								</div>
							)}
						</div>
					);
				})}
			</div>
		</div>
	);
}
