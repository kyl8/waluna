import { ChevronRight, Film } from "lucide-react";
import { formatBytes } from "@/lib/format-utils";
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
	return (
		<div className="mb-4 overflow-hidden rounded-xl border border-border/50 bg-muted/20">
			<p className="border-b border-border/30 px-3 py-2 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
				{converting
					? "Selecione o arquivo para converter"
					: "Selecione o arquivo para assistir"}
			</p>
			<div className="max-h-40 overflow-y-auto">
				{files.map((file) => (
					<button
						key={file.index}
						type="button"
						className="group/file flex w-full items-center gap-2.5 border-b border-border/10 px-3 py-2 text-left transition-colors last:border-0 hover:bg-primary/5"
						onClick={(event) => {
							event.stopPropagation();
							onSelectFile?.(torrentId, file.index);
							onCancel();
						}}
					>
						<Film className="h-3 w-3 shrink-0 text-primary/60" />
						<span
							className="flex-1 truncate text-[11px] font-medium text-foreground"
							title={file.name}
						>
							{file.name}
						</span>
						<span className="shrink-0 text-[10px] text-muted-foreground">
							{formatBytes(file.size)}
						</span>
						<ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground/30 transition-colors group-hover/file:text-primary" />
					</button>
				))}
			</div>
			<button
				type="button"
				className="w-full py-1.5 text-[11px] font-bold text-muted-foreground transition-colors hover:text-foreground"
				onClick={(event) => {
					event.stopPropagation();
					onCancel();
				}}
			>
				Cancelar
			</button>
		</div>
	);
}
