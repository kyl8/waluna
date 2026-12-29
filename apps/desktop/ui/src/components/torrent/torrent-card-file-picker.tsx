import { ChevronRight, Film } from "lucide-react";
import { formatBytes } from "@/lib/format-utils";
import { useI18n } from "@/lib/i18n";
import type { TorrentFileInfo } from "@/server/torrent";

interface TorrentCardFilePickerProps {
	files: TorrentFileInfo[];
	torrentId: string;
	onCancel: () => void;
	onSelectFile?: (id: string, fileIndex: number) => void | Promise<void>;
	converting: boolean;
}

export function TorrentCardFilePicker({
	files,
	torrentId,
	onCancel,
	onSelectFile,
	converting,
}: TorrentCardFilePickerProps) {
	const { t } = useI18n();
	return (
		<div className="mb-3 overflow-hidden rounded-xl bg-black/45 p-1.5">
			<p className="px-2.5 py-1.5 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
				{converting
					? t("torrentUi.filePicker.chooseFile")
					: t("torrentUi.filePicker.chooseVideo")}
			</p>
			<div className="max-h-40 space-y-0.5 overflow-y-auto ep-scrollbar">
				{files.map((file) => (
					<button
						key={file.index}
						type="button"
						className="group/file flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-white/[0.06]"
						onClick={(event) => {
							event.stopPropagation();
							onSelectFile?.(torrentId, file.index);
							onCancel();
						}}
					>
						<Film className="size-3 shrink-0 text-zinc-400" />
						<span
							className="flex-1 truncate text-[11px] font-medium text-zinc-200"
							title={file.name}
						>
							{file.name}
						</span>
						<span className="shrink-0 text-[10px] tabular-nums text-zinc-500">
							{formatBytes(file.size)}
						</span>
						<ChevronRight className="size-3 shrink-0 text-zinc-600 transition-transform duration-150 group-hover/file:translate-x-0.5 group-hover/file:text-zinc-200" />
					</button>
				))}
			</div>
			<button
				type="button"
				className="mt-1 w-full rounded-lg py-1.5 text-[11px] font-medium text-zinc-500 transition-colors hover:bg-white/[0.05] hover:text-zinc-200"
				onClick={(event) => {
					event.stopPropagation();
					onCancel();
				}}
			>
				{t("common.cancel")}
			</button>
		</div>
	);
}
