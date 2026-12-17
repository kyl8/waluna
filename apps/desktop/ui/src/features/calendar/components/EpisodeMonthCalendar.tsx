import { Link } from "@tanstack/react-router";
import { Check, ChevronRight, Clock3, X } from "lucide-react";
import { memo, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { EpisodeCalendarItem } from "../types/calendar.types";
import {
	buildMonthCalendarGrid,
	formatAiringCountdown,
	formatCalendarDayTitle,
	formatLocalCalendarDate,
	formatLocalTime,
	getAiringState,
	localDayKey,
	type MonthCalendarCell,
} from "../utils/calendar-utils";

const WEEKDAY_COLUMNS = [
	{ full: "Domingo", short: "Dom", weekend: true },
	{ full: "Segunda", short: "Seg", weekend: false },
	{ full: "Terça", short: "Ter", weekend: false },
	{ full: "Quarta", short: "Qua", weekend: false },
	{ full: "Quinta", short: "Qui", weekend: false },
	{ full: "Sexta", short: "Sex", weekend: false },
	{ full: "Sábado", short: "Sáb", weekend: true },
] as const;

export const EpisodeMonthCalendar = memo(function EpisodeMonthCalendar({
	year,
	month,
	items,
	now,
	loading = false,
}: {
	year: number;
	month: number;
	items: EpisodeCalendarItem[];
	now: number;
	loading?: boolean;
}) {
	const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);

	const cells = useMemo(
		() => buildMonthCalendarGrid(year, month, now),
		[month, now, year],
	);

	const itemsByDay = useMemo(() => {
		const map = new Map<string, EpisodeCalendarItem[]>();
		for (const item of items) {
			const key = localDayKey(item.release.airingAt * 1000);
			const list = map.get(key);
			if (list) list.push(item);
			else map.set(key, [item]);
		}
		for (const list of map.values()) {
			list.sort((a, b) => a.release.airingAt - b.release.airingAt);
		}
		return map;
	}, [items]);

	const selectedCell = useMemo(
		() =>
			selectedDayKey
				? (cells.find((cell) => cell.key === selectedDayKey) ?? null)
				: null,
		[cells, selectedDayKey],
	);
	const selectedItems = selectedDayKey
		? (itemsByDay.get(selectedDayKey) ?? [])
		: [];

	useEffect(() => {
		if (selectedDayKey && !cells.some((cell) => cell.key === selectedDayKey)) {
			setSelectedDayKey(null);
		}
	}, [cells, selectedDayKey]);

	return (
		<div className="space-y-3">
			<div className="overflow-hidden rounded-2xl bg-white/[0.07] p-px">
				<div className="overflow-hidden rounded-[15px] bg-white/[0.07]">
					<div className="grid grid-cols-7 gap-px bg-white/[0.07]">
						{WEEKDAY_COLUMNS.map((col) => (
							<div
								key={col.full}
								className={cn(
									"px-3 py-2.5 text-center text-[11px] font-semibold uppercase tracking-wider",
									col.weekend
										? "bg-[#12131c] text-indigo-300/85"
										: "bg-zinc-900/80 text-zinc-400",
								)}
							>
								<span className="hidden lg:inline">{col.full}</span>
								<span className="lg:hidden">{col.short}</span>
							</div>
						))}
					</div>

					{loading ? (
						<div
							className="mt-px grid grid-cols-7 gap-px bg-white/[0.07]"
							aria-busy="true"
						>
							<span className="sr-only">Carregando calendário mensal</span>
							{Array.from({ length: 35 }, (_, idx) => (
								<div
									key={`skeleton-${idx}`}
									className="min-h-[126px] bg-zinc-950 p-2.5 lg:min-h-[144px]"
								>
									<Skeleton width={20} height={14} borderRadius={6} />
									<div className="mt-2.5 space-y-1.5">
										<Skeleton height={24} borderRadius={6} />
										<Skeleton height={24} borderRadius={6} />
									</div>
								</div>
							))}
						</div>
					) : (
						<div
							className="mt-px grid grid-cols-7 gap-px bg-white/[0.07]"
							role="grid"
							aria-label="Grade mensal de episódios"
						>
							{cells.map((cell) => {
								const dayItems = itemsByDay.get(cell.key) ?? [];
								return (
									<CalendarDayCell
										key={cell.key}
										cell={cell}
										items={dayItems}
										onSelect={() => {
											if (dayItems.length > 0) setSelectedDayKey(cell.key);
										}}
									/>
								);
							})}
						</div>
					)}
				</div>
			</div>

			<div className="flex flex-wrap items-center justify-end gap-4 px-1 text-[11px] text-zinc-400">
				<span className="inline-flex items-center gap-1.5">
					<span className="size-2 rounded-full bg-sky-400" />
					Hoje
				</span>
				<span className="inline-flex items-center gap-1.5">
					<span className="size-2 rounded-full bg-indigo-400/85" />
					Fim de semana
				</span>
				<span className="inline-flex items-center gap-1.5">
					<span className="size-2 rounded-full bg-amber-400/90" />
					Feriado
				</span>
				<span className="inline-flex items-center gap-1.5">
					<span className="size-2 rounded-full bg-emerald-400" />
					Assistido
				</span>
			</div>

			{selectedCell && selectedItems.length > 0 && (
				<DayEpisodesModal
					cell={selectedCell}
					items={selectedItems}
					now={now}
					onClose={() => setSelectedDayKey(null)}
				/>
			)}
		</div>
	);
});

const CalendarDayCell = memo(function CalendarDayCell({
	cell,
	items,
	onSelect,
}: {
	cell: MonthCalendarCell;
	items: EpisodeCalendarItem[];
	onSelect: () => void;
}) {
	const hasItems = items.length > 0;
	const visibleItems = items.slice(0, 3);
	const overflowCount = items.length - visibleItems.length;

	const backgroundClass = !cell.inCurrentMonth
		? "bg-black/65"
		: cell.isToday
			? "bg-[#0d1824] ring-1 ring-inset ring-sky-400/45 hover:bg-[#112030]"
			: cell.holiday
				? "bg-[#1a140b] hover:bg-[#231b0e]"
				: cell.isWeekend
					? "bg-[#0e0f17] hover:bg-[#151724]"
					: hasItems
						? "bg-zinc-950 hover:bg-zinc-900/60"
						: "bg-zinc-950";

	const cellClasses = cn(
		"group flex min-h-[126px] flex-col p-2 text-left transition-colors duration-150 lg:min-h-[148px] lg:p-2.5",
		backgroundClass,
		hasItems &&
			"cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-zinc-100",
	);

	const content = (
		<>
			<div className="mb-1.5 flex items-center justify-between gap-1">
				<div className="flex min-w-0 items-center gap-1.5">
					<span
						className={cn(
							"inline-flex size-6 shrink-0 items-center justify-center rounded-full text-xs tabular-nums",
							cell.isToday
								? "bg-sky-400 font-bold text-zinc-950"
								: !cell.inCurrentMonth
									? "font-normal text-zinc-700"
									: cell.holiday
										? "font-semibold text-amber-300"
										: cell.isWeekend
											? "font-medium text-indigo-300/90"
											: hasItems
												? "font-medium text-zinc-200"
												: "font-normal text-zinc-500",
						)}
					>
						{cell.dayNumber}
					</span>
					{cell.isToday && (
						<span className="hidden truncate text-[10px] font-semibold text-sky-300 xl:inline">
							Hoje
						</span>
					)}
					{!cell.isToday && cell.holiday && cell.inCurrentMonth && (
						<span
							title={cell.holiday}
							className="truncate rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium leading-none text-amber-300"
						>
							{cell.holiday}
						</span>
					)}
				</div>
			</div>

			{hasItems && (
				<div
					className={cn(
						"flex flex-1 flex-col gap-1",
						!cell.inCurrentMonth && "opacity-40",
					)}
				>
					{visibleItems.map((item) => {
						const poster =
							item.release.coverImage?.medium ||
							item.release.coverImage?.large ||
							item.release.coverImage?.extraLarge ||
							item.release.bannerImage;
						return (
							<div
								key={item.release.id}
								title={`${item.release.displayTitle} · EP ${item.release.episode} · ${formatLocalTime(item.release.airingAt * 1000)}`}
								className={cn(
									"flex items-center gap-1.5 rounded-md p-1 pr-1.5 transition-colors",
									cell.isToday
										? "bg-sky-400/10 group-hover:bg-sky-400/15"
										: cell.holiday
											? "bg-amber-400/10 group-hover:bg-amber-400/15"
											: "bg-zinc-900/85 group-hover:bg-zinc-800/85",
								)}
							>
								<div className="relative h-6 w-4 shrink-0 overflow-hidden rounded-[3px] bg-zinc-800">
									<OptimizedImage
										src={poster}
										alt={item.release.displayTitle}
										variant="poster"
										className="size-full"
										imgClassName="size-full object-cover"
									/>
								</div>
								<span className="min-w-0 flex-1 truncate text-[11px] font-medium leading-none text-zinc-200">
									{item.release.displayTitle}
								</span>
								<span className="hidden shrink-0 text-[10px] font-medium tabular-nums text-zinc-500 xl:inline">
									E{item.release.episode}
								</span>
								{item.watched && (
									<span className="size-1.5 shrink-0 rounded-full bg-emerald-400" />
								)}
							</div>
						);
					})}

					{overflowCount > 0 && (
						<span className="mt-auto px-1 pt-0.5 text-[11px] font-medium tabular-nums text-zinc-400 transition-colors group-hover:text-zinc-200">
							+{overflowCount} mais
						</span>
					)}
				</div>
			)}
		</>
	);

	if (!hasItems) {
		return <div className={cellClasses}>{content}</div>;
	}

	return (
		<button
			type="button"
			onClick={onSelect}
			aria-label={`Dia ${cell.dayNumber}, ${items.length} ${items.length === 1 ? "episódio" : "episódios"}`}
			className={cellClasses}
		>
			{content}
		</button>
	);
});

function DayEpisodesModal({
	cell,
	items,
	now,
	onClose,
}: {
	cell: MonthCalendarCell;
	items: EpisodeCalendarItem[];
	now: number;
	onClose: () => void;
}) {
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") onClose();
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [onClose]);

	const title = formatCalendarDayTitle(cell.timestampMs, now);
	const fullDate = formatLocalCalendarDate(cell.timestampMs);

	const modal = (
		<div
			className="waluna-library-backdrop fixed inset-0 z-[250] flex items-center justify-center bg-black/70 p-4 pt-12"
			role="dialog"
			aria-modal="true"
			aria-label={`Episódios de ${fullDate}`}
			onMouseDown={(event) => {
				if (event.target === event.currentTarget) onClose();
			}}
		>
			<div className="waluna-library-modal flex max-h-[min(80dvh,640px)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-zinc-950 text-zinc-100 shadow-2xl">
				<div className="flex items-center justify-between gap-4 px-6 pb-4 pt-5">
					<div className="min-w-0">
						<div className="flex items-center gap-2">
							<h2 className="truncate text-base font-semibold tracking-tight text-zinc-100">
								{title}
							</h2>
							{cell.holiday && (
								<span className="shrink-0 rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-300">
									{cell.holiday}
								</span>
							)}
						</div>
						<p className="mt-0.5 text-xs text-zinc-400">
							{items.length}{" "}
							{items.length === 1 ? "episódio" : "episódios"}
						</p>
					</div>
					<button
						type="button"
						onClick={onClose}
						aria-label="Fechar"
						className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100"
					>
						<X className="size-4" aria-hidden="true" />
					</button>
				</div>

				<div className="episode-source-scrollbar flex-1 space-y-1.5 overflow-y-auto px-4 pb-5 sm:px-6">
					{items.map((item) => {
						const { release, watched } = item;
						const state = getAiringState(release.airingAt, now);
						const poster =
							release.coverImage?.large ||
							release.coverImage?.medium ||
							release.coverImage?.extraLarge ||
							release.bannerImage;
						const localTime = formatLocalTime(release.airingAt * 1000);
						const countdown = formatAiringCountdown(release.airingAt, now);
						const meta = [
							`Episódio ${release.episode}`,
							release.format,
							release.duration ? `${release.duration} min` : null,
						].filter(Boolean);

						return (
							<Link
								key={release.id}
								to="/info/$id"
								params={{ id: String(release.animeId) }}
								search={{ source: "anilist" }}
								onClick={onClose}
								className="group flex items-center gap-3.5 rounded-xl bg-zinc-900/40 p-2.5 transition-colors duration-150 hover:bg-zinc-900/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100"
							>
								<div className="relative aspect-[2/3] w-11 shrink-0 overflow-hidden rounded-lg bg-zinc-900">
									<OptimizedImage
										src={poster}
										alt={release.displayTitle}
										variant="poster"
										className="size-full"
										imgClassName="size-full object-cover opacity-90 transition-opacity group-hover:opacity-100"
									/>
								</div>

								<div className="min-w-0 flex-1">
									<p className="truncate text-sm font-medium text-zinc-100 transition-colors group-hover:text-white">
										{release.displayTitle}
									</p>
									<p className="mt-0.5 truncate text-xs text-zinc-400">
										{meta.join(" · ")}
									</p>
								</div>

								<div className="flex shrink-0 items-center gap-3">
									<div className="text-right tabular-nums">
										<div className="flex items-center justify-end gap-1.5">
											{watched && (
												<span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
													<Check className="size-2.5" aria-hidden="true" />
													Visto
												</span>
											)}
											<span className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-100">
												<Clock3
													className="size-3 text-zinc-500"
													aria-hidden="true"
												/>
												{localTime}
											</span>
										</div>
										<p
											className={cn(
												"mt-0.5 text-[11px]",
												state === "today" ? "text-zinc-200" : "text-zinc-500",
											)}
										>
											{countdown}
										</p>
									</div>
									<ChevronRight
										className="size-4 text-zinc-600 transition-colors group-hover:text-zinc-300"
										aria-hidden="true"
									/>
								</div>
							</Link>
						);
					})}
				</div>
			</div>
		</div>
	);

	return typeof document !== "undefined"
		? createPortal(modal, document.body)
		: modal;
}
