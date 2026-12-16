import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["D", "S", "T", "Q", "Q", "S", "S"];
const MONTHS_PT = [
	"janeiro",
	"fevereiro",
	"março",
	"abril",
	"maio",
	"junho",
	"julho",
	"agosto",
	"setembro",
	"outubro",
	"novembro",
	"dezembro",
];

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

function formatDisplayDate(value: string): string {
	const parsed = parseIsoDate(value);
	if (!parsed) return "";
	return `${String(parsed.day).padStart(2, "0")}/${String(parsed.month + 1).padStart(2, "0")}/${parsed.year}`;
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
	placeholder = "dd/mm/aaaa",
	ariaLabel,
}: LibraryDatePickerProps) {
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
	const [viewYear, setViewYear] = useState(parsed?.year ?? today.year);
	const [viewMonth, setViewMonth] = useState(parsed?.month ?? today.month);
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
		if (!open) return;
		const next = parseIsoDate(value);
		if (next) {
			setViewYear(next.year);
			setViewMonth(next.month);
		}
	}, [open, value]);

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

	const stepMonth = (delta: number) => {
		const next = new Date(viewYear, viewMonth + delta, 1);
		setViewYear(next.getFullYear());
		setViewMonth(next.getMonth());
	};

	const display = formatDisplayDate(value);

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
					{display || placeholder}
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
					<div className="mb-2.5 flex items-center justify-between">
						<span className="text-xs font-semibold capitalize text-zinc-100">
							{MONTHS_PT[viewMonth]} de {viewYear}
						</span>
						<div className="flex items-center gap-0.5">
							<button
								type="button"
								onClick={() => stepMonth(-1)}
								className="rounded-md p-1 text-zinc-400 transition-colors hover:bg-zinc-800/80 hover:text-zinc-100"
								aria-label="Mês anterior"
							>
								<ChevronLeft className="size-3.5" />
							</button>
							<button
								type="button"
								onClick={() => stepMonth(1)}
								className="rounded-md p-1 text-zinc-400 transition-colors hover:bg-zinc-800/80 hover:text-zinc-100"
								aria-label="Próximo mês"
							>
								<ChevronRight className="size-3.5" />
							</button>
						</div>
					</div>

					<div className="mb-1 grid grid-cols-7 text-center text-[10px] font-medium text-zinc-500">
						{WEEKDAYS.map((day, idx) => (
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
											? "bg-zinc-100 font-semibold text-zinc-950"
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

					<div className="mt-2.5 flex items-center justify-between pt-2">
						<button
							type="button"
							onClick={() => {
								onChange("");
								setOpen(false);
							}}
							className="rounded-md px-2 py-1 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-zinc-100"
						>
							Limpar
						</button>
						<button
							type="button"
							onClick={() => {
								onChange(toIsoDate(today.year, today.month, today.day));
								setOpen(false);
							}}
							className="rounded-md bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition-colors hover:bg-zinc-800 hover:text-white"
						>
							Hoje
						</button>
					</div>
				</div>,
					document.body,
				)}
		</div>
	);
}
