import {
	CalendarClock,
	CalendarDays,
	ChevronDown,
	Film,
	Inbox,
	Sparkles,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";
import type { UpcomingReleaseInfo } from "../utils/upcoming-release";

export function EmptyState({
	type,
	upcoming,
}: {
	type: string;
	upcoming?: UpcomingReleaseInfo | null;
}) {
	const { translateEmptyStateType } = useI18n();

	if (upcoming) {
		const hasSchedule = Boolean(
			upcoming.scheduleLabel || upcoming.countdownLabel,
		);
		return (
			<div className="col-span-full flex flex-col items-center justify-center rounded-2xl bg-[#111114] px-6 py-14 text-center">
				<span className="mb-4 flex size-11 items-center justify-center rounded-full bg-white/[0.05] text-zinc-300">
					<CalendarClock className="size-5" strokeWidth={1.75} aria-hidden="true" />
				</span>
				<p className="text-[15px] font-semibold tracking-tight text-zinc-100">
					{upcoming.title}
				</p>
				<p className="mt-1.5 max-w-md text-xs leading-relaxed text-zinc-400">
					{upcoming.description}
				</p>
				{hasSchedule && (
					<>
						<ChevronDown
							className="my-2 size-3.5 text-zinc-600"
							strokeWidth={2}
							aria-hidden="true"
						/>
						<div className="flex flex-wrap items-center justify-center gap-2">
							{upcoming.scheduleLabel && (
								<span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-3.5 py-1.5 text-xs font-medium tabular-nums text-zinc-200">
									<CalendarDays
										className="size-3.5 text-zinc-400"
										strokeWidth={1.8}
										aria-hidden="true"
									/>
									{upcoming.scheduleLabel}
								</span>
							)}
							{upcoming.countdownLabel && (
								<span className="inline-flex items-center rounded-full bg-zinc-200 px-3 py-1.5 text-[11px] font-semibold tabular-nums text-zinc-950">
									{upcoming.countdownLabel}
								</span>
							)}
						</div>
					</>
				)}
			</div>
		);
	}

	const Icon =
		type === "Episodes"
			? Film
			: type === "Recommendations"
				? Sparkles
				: Inbox;

	return (
		<div className="col-span-full flex flex-col items-center justify-center rounded-2xl bg-[#111114] px-6 py-14 text-center text-zinc-500">
			<span className="mb-3 flex size-10 items-center justify-center rounded-full bg-white/[0.04] text-zinc-500">
				<Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />
			</span>
			<p className="text-xs font-medium text-zinc-400">
				{translateEmptyStateType(type)}
			</p>
		</div>
	);
}
