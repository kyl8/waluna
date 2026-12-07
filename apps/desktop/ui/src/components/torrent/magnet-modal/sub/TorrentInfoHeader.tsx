interface TorrentInfoHeaderProps {
	name: string | null;
	downloadId: string;
	isMultiFile: boolean;
	fileCount: number;
	hasSelection: boolean;
}

export function TorrentInfoHeader({
	name,
	downloadId,
	isMultiFile,
	fileCount,
	hasSelection,
}: TorrentInfoHeaderProps) {
	const title = name || downloadId;

	return (
		<div className="rounded-lg bg-zinc-900 px-4 py-3">
			<div className="flex min-w-0 flex-wrap items-center gap-2">
				<p
					className="min-w-0 flex-1 truncate text-sm font-semibold text-zinc-100"
					title={title}
				>
					{title}
				</p>
				<span className="rounded-full bg-zinc-950 px-2 py-0.5 text-[10px] font-medium text-zinc-400">
					{isMultiFile
						? `${fileCount} arquivos`
						: hasSelection
							? "arquivo unico"
							: "lendo"}
				</span>
			</div>
			<p
				className="mt-1 truncate font-mono text-[11px] text-zinc-600"
				title={downloadId}
			>
				{downloadId}
			</p>
		</div>
	);
}
