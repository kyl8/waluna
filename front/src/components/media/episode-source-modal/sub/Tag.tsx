import { cn } from "@/lib/utils";

export function Tag({
	label,
	colorClass,
}: {
	label: string;
	colorClass: string;
}) {
	return (
		<span
			className={cn(
				"inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-bold leading-none",
				colorClass,
			)}
		>
			{label}
		</span>
	);
}
