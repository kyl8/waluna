import { ArrowLeft, ChevronRight, FileVideo, Folder } from "lucide-react";
import { formatBytes } from "@/lib/format-utils";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { PickerFile } from "../types/episode-source.types";

export function FilePickerView({
	title,
	files,
	startingTitle,
	onBack,
	onSelect,
}: {
	title: string;
	files: PickerFile[];
	startingTitle: string | null;
	onBack: () => void;
	onSelect: (fileIndex: number) => void;
}) {
	return (
		<div className="space-y-3 p-3 sm:p-4">
			<button
				type="button"
				onClick={onBack}
				className="inline-flex items-center gap-1.5 rounded-full text-xs font-semibold text-zinc-500 hover:text-zinc-200 transition-colors px-1 py-1"
			>
				<ArrowLeft className="size-4" />
				{t("torrents.backToResults")}
			</button>

			<div className="flex items-center gap-3 rounded-xl border border-white/[0.035] bg-zinc-900/80 p-3">
				<div className="flex size-9 items-center justify-center rounded-lg bg-zinc-800 text-amber-400">
					<Folder className="size-4" />
				</div>
				<div className="min-w-0">
					<p className="text-sm font-semibold text-white">
						{t("torrents.multiFile")}
					</p>
					<p className="mt-0.5 truncate text-xs text-zinc-400">{title}</p>
				</div>
			</div>

			<div className="overflow-hidden rounded-xl border border-white/[0.035]">
				{[...files]
					.sort((a, b) =>
						a.name.localeCompare(b.name, undefined, { numeric: true }),
					)
					.map((file) => (
						<FilePickerRow
							key={file.index}
							file={file}
							disabled={!!startingTitle}
							onSelect={onSelect}
						/>
					))}
			</div>
		</div>
	);
}

function FilePickerRow({
	file,
	disabled,
	onSelect,
}: {
	file: PickerFile;
	disabled: boolean;
	onSelect: (fileIndex: number) => void;
}) {
	return (
		<button
			type="button"
			onClick={() => onSelect(file.index)}
			disabled={disabled}
			className={cn(
				"group flex min-h-14 w-full items-center gap-3 border-b border-white/[0.035] px-3 py-3 text-left transition-colors last:border-b-0 sm:px-4",
				disabled ? "opacity-50 cursor-not-allowed" : "hover:bg-zinc-800/60",
			)}
		>
			<div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-zinc-800 text-zinc-400">
				<FileVideo className="size-4" />
			</div>
			<div className="min-w-0 flex-1">
				<p
					className="truncate text-sm font-medium text-white"
					title={file.name}
				>
					{file.name}
				</p>
				<p className="mt-0.5 text-xs text-zinc-500">{formatBytes(file.size)}</p>
			</div>
			<ChevronRight className="size-4 text-zinc-600 group-hover:text-zinc-300 transition-colors" />
		</button>
	);
}
