interface TorrentSectionHeaderProps {
	title: string;
}

export function TorrentSectionHeader({ title }: TorrentSectionHeaderProps) {
	return (
		<div className="flex min-w-0 items-center">
			<h2 className="truncate text-sm font-semibold text-zinc-100">{title}</h2>
		</div>
	);
}
