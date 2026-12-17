import type { LucideIcon } from "lucide-react";
import { CalendarX2 } from "lucide-react";
import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";

export function CalendarMessage({
	title,
	copy,
	icon: Icon = CalendarX2,
	action,
}: {
	title: string;
	copy: string;
	icon?: LucideIcon;
	action?: ReactNode;
}) {
	return (
		<div className="flex min-h-[260px] flex-col items-center justify-center rounded-2xl bg-zinc-900/35 px-6 py-12 text-center">
			<Icon className="mb-3.5 size-7 text-zinc-500" aria-hidden="true" />
			<h2 className="text-base font-semibold text-zinc-100">{title}</h2>
			<p className="mt-1.5 max-w-md text-sm leading-6 text-zinc-400">{copy}</p>
			{action && <div className="mt-5">{action}</div>}
		</div>
	);
}

export function CalendarDayHeader({
	title,
	loading = false,
}: {
	title?: string;
	loading?: boolean;
}) {
	if (loading || !title) {
		return (
			<div className="flex items-center gap-3">
				<span className="text-sm font-semibold">
					<Skeleton width={96} />
				</span>
				<div className="h-px flex-1 bg-white/[0.06]" />
			</div>
		);
	}

	return (
		<div className="flex items-center gap-3">
			<h2 className="text-[15px] font-semibold tracking-tight text-zinc-100">
				{title}
			</h2>
			<div className="h-px flex-1 bg-white/[0.06]" />
		</div>
	);
}
