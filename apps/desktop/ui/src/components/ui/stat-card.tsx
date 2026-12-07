import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface StatCardProps {
	icon: LucideIcon;
	label: string;
	value: string | number;
	className?: string;
}

export function StatCard({
	icon: Icon,
	label,
	value,
	className,
}: StatCardProps) {
	return (
		<div
			className={cn(
				"flex items-center gap-3 p-3 bg-muted/30 rounded-xl border border-border/40 min-w-0",
				className,
			)}
		>
			<div className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center shrink-0">
				<Icon className="w-4 h-4 text-foreground" />
			</div>
			<div className="min-w-0 flex-1">
				<p className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider">
					{label}
				</p>
				<p className="text-sm font-bold text-foreground truncate">{value}</p>
			</div>
		</div>
	);
}
