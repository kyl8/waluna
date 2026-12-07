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
		<div className="flex min-h-[280px] flex-col items-center justify-center rounded-xl border border-zinc-900 bg-zinc-900/35 px-6 py-12 text-center">
			<Icon className="mb-3.5 size-8 text-zinc-500" aria-hidden="true" />
			<h2 className="text-base font-semibold text-zinc-100">{title}</h2>
			<p className="mt-1.5 max-w-md text-sm leading-6 text-zinc-400">{copy}</p>
			{action && <div className="mt-5">{action}</div>}
		</div>
	);
}

export function CalendarDayHeader({
	title,
	subtitle,
	countLabel,
	loading = false,
}: {
	title?: string;
	subtitle?: string;
	countLabel?: string;
	loading?: boolean;
}) {
	if (loading || !title) {
		return (
			<div className="flex items-center gap-3">
				<span className="text-sm font-semibold">
					<Skeleton width={96} />
				</span>
				<div className="h-px flex-1 bg-zinc-900" />
				<span className="text-xs">
					<Skeleton width={56} />
				</span>
			</div>
		);
	}

	return (
		<div className="flex items-baseline gap-3">
			<div className="flex min-w-0 items-baseline gap-2.5">
				<h2 className="text-[15px] font-semibold tracking-tight text-zinc-100">
					{title}
				</h2>
				{subtitle && (
					<span className="hidden truncate text-xs capitalize text-zinc-500 sm:inline">
						{subtitle}
					</span>
				)}
			</div>
			<div className="h-px flex-1 self-center bg-zinc-900" />
			{countLabel && (
				<span className="shrink-0 text-xs font-medium tabular-nums text-zinc-400">
					{countLabel}
				</span>
			)}
		</div>
	);
}
