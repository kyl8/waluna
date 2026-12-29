import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type PickerView = "days" | "months" | "years";

function capitalize(value: string): string {
	return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

function getLocaleCalendarLabels(locale: string) {
	const weekdayFormatter = new Intl.DateTimeFormat(locale, {
		weekday: "narrow",
	});
	const monthFormatter = new Intl.DateTimeFormat(locale, { month: "long" });
	const monthShortFormatter = new Intl.DateTimeFormat(locale, {
		month: "short",
	});

	const weekdays = Array.from({ length: 7 }, (_, dayIdx) =>
		weekdayFormatter.format(new Date(2024, 0, 7 + dayIdx)).toUpperCase(),
	);
	const months = Array.from({ length: 12 }, (_, monthIdx) =>
		capitalize(monthFormatter.format(new Date(2024, monthIdx, 1))),
	);
	const monthsShort = Array.from({ length: 12 }, (_, monthIdx) =>
		capitalize(
			monthShortFormatter
				.format(new Date(2024, monthIdx, 1))
				.replace(/\.$/, ""),
		),
	);
	return { weekdays, months, monthsShort };
}

function parseIsoDate(value: string): { year: number; month: number; day: number } | null {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
	if (!match) return null;
	const year = Number(match[1]);
	const month = Number(match[2]) - 1;
	const day = Number(match[3]);
	if (month < 0 || month > 11 || day < 1 || day > 31) return null;
	return { year, month, day };
}

function toIsoDate(year: number, month: number, day: number): string {
	const mm = String(month + 1).padStart(2, "0");
	const dd = String(day).padStart(2, "0");
	return `${year}-${mm}-${dd}`;
}

function formatDisplayDate(value: string, locale: string): string {
	const parsed = parseIsoDate(value);
	if (!parsed) return "";
	return new Intl.DateTimeFormat(locale, {
		day: "2-digit",
		month: "2-digit",
		year: "numeric",
	}).format(new Date(parsed.year, parsed.month, parsed.day));
}

interface LibraryDatePickerProps {
	value: string;
	onChange: (value: string) => void;
	placeholder?: string;
	ariaLabel: string;
}

export function LibraryDatePicker({
	value,
	onChange,
	placeholder,
	ariaLabel,
}: LibraryDatePickerProps) {
	const { t, locale } = useI18n();
	const resolvedPlaceholder = placeholder ?? t("library.datePicker.placeholder");
	const { weekdays, months, monthsShort } = useMemo(
		() => getLocaleCalendarLabels(locale),
		[locale],
	);
	const today = useMemo(() => {
		const now = new Date();
		return {
			year: now.getFullYear(),
			month: now.getMonth(),
			day: now.getDate(),
		};
	}, []);

	const parsed = parseIsoDate(value);
	const [open, setOpen] = useState(false);
	const [viewMode, setViewMode] = useState<PickerView>("days");
	const [viewYear, setViewYear] = useState(parsed?.year ?? today.year);
	const [viewMonth, setViewMonth] = useState(parsed?.month ?? today.month);
	const [yearPageStart, setYearPageStart] = useState(
		Math.floor((parsed?.year ?? today.year) / 12) * 12,
	);
	const [coords, setCoords] = useState<{ top: number; left: number } | null>(
		null,
	);
	const triggerRef = useRef<HTMLButtonElement>(null);
	const popoverRef = useRef<HTMLDivElement>(null);

	useLayoutEffect(() => {
		if (!open || !triggerRef.current) return;
		const updatePosition = () => {
			const rect = triggerRef.current?.getBoundingClientRect();
			if (!rect) return;
			const popWidth = 248;
			const popHeight = 292;
			const spaceBelow = window.innerHeight - rect.bottom;
			const top =
				spaceBelow >= popHeight + 12
					? rect.bottom + 6
					: Math.max(48, rect.top - popHeight - 6);
			const left = Math.min(
				Math.max(12, rect.left),
				window.innerWidth - popWidth - 12,
			);
			setCoords({ top, left });
		};
		updatePosition();
		window.addEventListener("resize", updatePosition);
		return () => window.removeEventListener("resize", updatePosition);
	}, [open]);

	useEffect(() => {
		if (!open) {
			setViewMode("days");
			return;
		}
		const next = parseIsoDate(value);
		const targetYear = next?.year ?? today.year;
		if (next) {
			setViewYear(next.year);
			setViewMonth(next.month);
		}
		setYearPageStart(Math.floor(targetYear / 12) * 12);
	}, [open, today.year, value]);

	useEffect(() => {
		if (!open) return;
		const onPointerDown = (event: MouseEvent) => {
			const target = event.target as Node;
			if (
				!triggerRef.current?.contains(target) &&
				!popoverRef.current?.contains(target)
			) {
				setOpen(false);
			}
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				event.stopPropagation();
				setOpen(false);
			}
		};
		document.addEventListener("mousedown", onPointerDown);
		document.addEventListener("keydown", onKeyDown, true);
		return () => {
			document.removeEventListener("mousedown", onPointerDown);
			document.removeEventListener("keydown", onKeyDown, true);
		};
	}, [open]);

	const cells = useMemo(() => {
		const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
		const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
		const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate();
		const list: Array<{
			year: number;
			month: number;
			day: number;
			inMonth: boolean;
		}> = [];

		for (let i = firstWeekday - 1; i >= 0; i -= 1) {
			const prevMonth = viewMonth === 0 ? 11 : viewMonth - 1;
			const prevYear = viewMonth === 0 ? viewYear - 1 : viewYear;
			list.push({
				year: prevYear,
				month: prevMonth,
				day: prevMonthDays - i,
				inMonth: false,
			});
		}
		for (let day = 1; day <= daysInMonth; day += 1) {
			list.push({ year: viewYear, month: viewMonth, day, inMonth: true });
		}
		while (list.length < 42) {
			const nextDay = list.length - (firstWeekday + daysInMonth) + 1;
			const nextMonth = viewMonth === 11 ? 0 : viewMonth + 1;
			const nextYear = viewMonth === 11 ? viewYear + 1 : viewYear;
			list.push({
				year: nextYear,
				month: nextMonth,
				day: nextDay,
				inMonth: false,
			});
		}
		return list;
	}, [viewYear, viewMonth]);

	const stepNavigation = (delta: number) => {
		if (viewMode === "days") {
			const next = new Date(viewYear, viewMonth + delta, 1);
			setViewYear(next.getFullYear());
			setViewMonth(next.getMonth());
			return;
		}
		if (viewMode === "months") {
			setViewYear((prev) => prev + delta);
			return;
		}
		setYearPageStart((prev) => prev + delta * 12);
	};

	const yearsGrid = useMemo(
		() => Array.from({ length: 12 }, (_, idx) => yearPageStart + idx),
		[yearPageStart],
	);

	const display = formatDisplayDate(value, locale);

	return (
		<div className="relative">
			<button
				ref={triggerRef}
				type="button"
				onClick={() => setOpen((prev) => !prev)}
				aria-label={ariaLabel}
				aria-expanded={open}
				className="flex h-9 w-full items-center justify-between rounded-lg bg-zinc-900/80 px-3 text-xs transition-colors hover:bg-zinc-800/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400/40"
			>
				<span
					className={cn(
						"tabular-nums",
						display ? "text-zinc-100" : "text-zinc-500",
					)}
				>
					{display || resolvedPlaceholder}
				</span>
				<Calendar className="size-3.5 text-zinc-500" />
			</button>

			{open &&
				coords &&
				typeof document !== "undefined" &&
				createPortal(
					<div
						ref={popoverRef}
						style={{ top: coords.top, left: coords.left }}
						onClick={(e) => e.stopPropagation()}
						className="waluna-library-popover fixed z-[340] w-[248px] rounded-xl bg-zinc-950 p-3 shadow-2xl"
					>
					<div className="mb-2.5 flex items-center justify-between gap-1">
						<div className="flex items-center gap-0.5">
							<button
								type="button"
								onClick={() =>
									setViewMode((prev) => (prev === "months" ? "days" : "months"))
								}
								className={cn(
									"rounded-md px-1.5 py-1 text-xs font-semibold transition-colors",
									viewMode === "months"
										? "bg-zinc-800 text-white"
										: "text-zinc-100 hover:bg-zinc-800/80 hover:text-white",
								)}
								aria-label={t("library.datePicker.selectMonthAria")}
							>
								{months[viewMonth]}
							</button>
							<button
								type="button"
								onClick={() => {
									setYearPageStart(Math.floor(viewYear / 12) * 12);
									setViewMode((prev) => (prev === "years" ? "days" : "years"));
								}}
								className={cn(
									"rounded-md px-1.5 py-1 text-xs font-semibold tabular-nums transition-colors",
									viewMode === "years"
										? "bg-zinc-800 text-white"
										: "text-zinc-400 hover:bg-zinc-800/80 hover:text-white",
								)}
								aria-label={t("library.datePicker.selectYearAria")}
							>
								{viewMode === "years"
									? `${yearPageStart}–${yearPageStart + 11}`
									: viewYear}
							</button>
						</div>
						<div className="flex items-center gap-0.5">
							<button
								type="button"
								onClick={() => stepNavigation(-1)}
								className="rounded-md p-1 text-zinc-400 transition-colors hover:bg-zinc-800/80 hover:text-zinc-100"
								aria-label={
									viewMode === "days"
										? t("library.datePicker.prevMonthAria")
										: viewMode === "months"
											? t("library.datePicker.prevYearAria")
											: t("library.datePicker.prevYearsAria")
								}
							>
								<ChevronLeft className="size-3.5" />
							</button>
							<button
								type="button"
								onClick={() => stepNavigation(1)}
								className="rounded-md p-1 text-zinc-400 transition-colors hover:bg-zinc-800/80 hover:text-zinc-100"
								aria-label={
									viewMode === "days"
										? t("library.datePicker.nextMonthAria")
										: viewMode === "months"
											? t("library.datePicker.nextYearAria")
											: t("library.datePicker.nextYearsAria")
								}
							>
								<ChevronRight className="size-3.5" />
							</button>
						</div>
					</div>

					{viewMode === "days" && (
						<>
							<div className="mb-1 grid grid-cols-7 text-center text-[10px] font-medium text-zinc-500">
								{weekdays.map((day, idx) => (
									<span key={`${day}-${idx}`} className="py-1">
										{day}
									</span>
								))}
							</div>

							<div className="grid grid-cols-7 gap-0.5 text-center">
								{cells.map((cell) => {
									const iso = toIsoDate(cell.year, cell.month, cell.day);
									const selected = value === iso;
									const isToday =
										cell.year === today.year &&
										cell.month === today.month &&
										cell.day === today.day;
									return (
										<button
											key={iso}
											type="button"
											onClick={() => {
												onChange(iso);
												setOpen(false);
											}}
											className={cn(
												"flex h-7 w-full items-center justify-center rounded-md text-[11px] tabular-nums transition-colors",
												selected
													? "bg-zinc-300 font-semibold text-zinc-950"
													: isToday
														? "bg-zinc-800/80 font-semibold text-zinc-100 hover:bg-zinc-700"
														: cell.inMonth
															? "text-zinc-300 hover:bg-zinc-800/70 hover:text-white"
															: "text-zinc-600 hover:bg-zinc-900 hover:text-zinc-400",
											)}
										>
											{cell.day}
										</button>
									);
								})}
							</div>
						</>
					)}

					{viewMode === "months" && (
						<div className="grid grid-cols-3 gap-1.5 py-1">
							{monthsShort.map((label, monthIndex) => {
								const selected = viewMonth === monthIndex;
								const isCurrent =
									viewYear === today.year && monthIndex === today.month;
								return (
									<button
										key={label}
										type="button"
										onClick={() => {
											setViewMonth(monthIndex);
											setViewMode("days");
										}}
										className={cn(
											"flex h-9 items-center justify-center rounded-lg text-xs font-medium transition-colors",
											selected
												? "bg-zinc-300 font-semibold text-zinc-950"
												: isCurrent
													? "bg-zinc-800/80 text-zinc-100 hover:bg-zinc-700"
													: "text-zinc-300 hover:bg-zinc-800/70 hover:text-white",
										)}
									>
										{label}
									</button>
								);
							})}
						</div>
					)}

					{viewMode === "years" && (
						<div className="grid grid-cols-3 gap-1.5 py-1">
							{yearsGrid.map((year) => {
								const selected = viewYear === year;
								const isCurrent = year === today.year;
								return (
									<button
										key={year}
										type="button"
										onClick={() => {
											setViewYear(year);
											setViewMode("days");
										}}
										className={cn(
											"flex h-9 items-center justify-center rounded-lg text-xs font-medium tabular-nums transition-colors",
											selected
												? "bg-zinc-300 font-semibold text-zinc-950"
												: isCurrent
													? "bg-zinc-800/80 text-zinc-100 hover:bg-zinc-700"
													: "text-zinc-300 hover:bg-zinc-800/70 hover:text-white",
										)}
									>
										{year}
									</button>
								);
							})}
						</div>
					)}

					<div className="mt-2.5 flex items-center justify-between pt-2">
						<button
							type="button"
							onClick={() => {
								onChange("");
								setOpen(false);
							}}
							className="rounded-md px-2 py-1 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-zinc-100"
						>
							{t("common.clear")}
						</button>
						<button
							type="button"
							onClick={() => {
								onChange(toIsoDate(today.year, today.month, today.day));
								setOpen(false);
							}}
							className="rounded-md bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition-colors hover:bg-zinc-800 hover:text-white"
						>
							{t("library.date.today")}
						</button>
					</div>
				</div>,
					document.body,
				)}
		</div>
	);
}
