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
		<div className="rounded-xl bg-white/[0.04] px-3.5 py-3">
			<div className="flex min-w-0 items-center gap-2">
				<p
					className="min-w-0 flex-1 truncate text-xs font-semibold text-zinc-100"
					title={title}
				>
					{title}
				</p>
				<span className="shrink-0 rounded-full bg-white/[0.07] px-2 py-0.5 text-[10px] font-medium text-zinc-400">
					{isMultiFile
						? `${fileCount} arquivos`
						: hasSelection
							? "Arquivo único"
							: "Lendo"}
				</span>
			</div>
			<p
				className="mt-1 truncate font-mono text-[10.5px] text-zinc-600"
				title={downloadId}
			>
				{downloadId}
			</p>
		</div>
	);
}
