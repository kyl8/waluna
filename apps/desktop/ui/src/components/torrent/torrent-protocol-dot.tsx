import { cn } from "@/lib/utils";

interface TorrentProtocolDotProps {
	active: boolean;
	label: string;
}

export function TorrentProtocolDot({ active, label }: TorrentProtocolDotProps) {
	return (
		<span
			className={cn(
				"inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors",
				active
					? "bg-white/[0.06] text-zinc-200"
					: "bg-white/[0.02] text-zinc-600",
			)}
			title={label}
		>
			<span
				className={cn(
					"size-1.5 shrink-0 rounded-full",
					active ? "bg-zinc-200" : "bg-zinc-700",
				)}
			/>
			<span className="truncate">{label}</span>
		</span>
	);
}
