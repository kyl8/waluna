import { cn } from "@/lib/utils";

interface TorrentProtocolDotProps {
	active: boolean;
	label: string;
}

export function TorrentProtocolDot({ active, label }: TorrentProtocolDotProps) {
	return (
		<div className="flex min-w-0 items-center gap-2 rounded-xl border border-border/50 bg-muted/20 px-3 py-2">
			<span
				className={cn(
					"h-2.5 w-2.5 shrink-0 rounded-full",
					active ? "bg-foreground" : "bg-muted-foreground/20",
				)}
			/>
			<span
				className={cn(
					"truncate text-[11px] font-semibold",
					active ? "text-foreground" : "text-muted-foreground",
				)}
				title={label}
			>
				{label}
			</span>
		</div>
	);
}
