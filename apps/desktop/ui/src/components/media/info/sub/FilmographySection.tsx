import { Calendar, ChevronDown, LayoutGrid, Search, X } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const UNKNOWN_YEAR_KEY = "__unknown__";

interface FilmographySectionProps<T> {
	title: string;
	items: T[];
	getKey: (item: T) => string | number;
	getYear: (item: T) => number | null | undefined;
	getSearchText: (item: T) => string;
	renderItem: (item: T) => ReactNode;
	gridClassName?: string;
	defaultGrouped?: boolean;
	defaultOpen?: boolean;
}

export function FilmographySection<T>({
	title,
	items,
	getKey,
	getYear,
	getSearchText,
	renderItem,
	gridClassName = "grid grid-cols-3 gap-2.5 sm:grid-cols-5",
	defaultGrouped = true,
	defaultOpen = false,
}: FilmographySectionProps<T>) {
	const { t } = useI18n();
	const [expanded, setExpanded] = useState(defaultOpen);
	const [selectedYear, setSelectedYear] = useState<string>("all");
	const [query, setQuery] = useState("");
	const [groupByYear, setGroupByYear] = useState(defaultGrouped);

	const { years, hasUnknownYear } = useMemo(() => {
		const yearSet = new Set<number>();
		let unknown = false;
		for (const item of items) {
			const y = getYear(item);
			if (typeof y === "number" && y > 0) {
				yearSet.add(y);
			} else {
				unknown = true;
			}
		}
		const sorted = Array.from(yearSet).sort((a, b) => b - a);
		return { years: sorted, hasUnknownYear: unknown };
	}, [getYear, items]);

	const hasMultipleBuckets =
		years.length > 1 || (years.length === 1 && hasUnknownYear);

	const effectiveYear = useMemo(() => {
		if (selectedYear === "all") return "all";
		if (selectedYear === UNKNOWN_YEAR_KEY) {
			return hasUnknownYear ? UNKNOWN_YEAR_KEY : "all";
		}
		return years.includes(Number(selectedYear)) ? selectedYear : "all";
	}, [hasUnknownYear, selectedYear, years]);

	const filteredItems = useMemo(() => {
		const needle = query.trim().toLowerCase();
		return items.filter((item) => {
			if (effectiveYear !== "all") {
				const y = getYear(item);
				if (effectiveYear === UNKNOWN_YEAR_KEY) {
					if (typeof y === "number" && y > 0) return false;
				} else if (String(y ?? "") !== effectiveYear) {
					return false;
				}
			}
			if (needle) {
				return getSearchText(item).toLowerCase().includes(needle);
			}
			return true;
		});
	}, [effectiveYear, getSearchText, getYear, items, query]);

	const groupedBuckets = useMemo(() => {
		if (!groupByYear || effectiveYear !== "all" || !hasMultipleBuckets) {
			return null;
		}
		const map = new Map<
			string,
			{ label: string; sortKey: number; items: T[] }
		>();
		for (const item of filteredItems) {
			const y = getYear(item);
			const key = typeof y === "number" && y > 0 ? String(y) : UNKNOWN_YEAR_KEY;
			let bucket = map.get(key);
			if (!bucket) {
				bucket = {
					label:
						key === UNKNOWN_YEAR_KEY ? t("infoPage.filmography.noDate") : key,
					sortKey: typeof y === "number" && y > 0 ? y : -1,
					items: [],
				};
				map.set(key, bucket);
			}
			bucket.items.push(item);
		}
		return Array.from(map.values()).sort((a, b) => b.sortKey - a.sortKey);
	}, [
		effectiveYear,
		filteredItems,
		getYear,
		groupByYear,
		hasMultipleBuckets,
		t,
	]);

	if (items.length === 0) return null;

	const showSearch = items.length > 6;

	return (
		<div className="space-y-3">
			{/* Minimalist disclosure trigger */}
			<button
				type="button"
				aria-expanded={expanded}
				onClick={() => setExpanded((open) => !open)}
				className="group/disc flex w-full cursor-pointer items-center justify-between rounded-xl bg-white/[0.03] px-3.5 py-2.5 text-left transition-colors duration-150 hover:bg-white/[0.065]"
			>
				<div className="flex items-baseline gap-2">
					<span className="text-xs font-medium leading-none text-zinc-200 transition-colors group-hover/disc:text-white">
						{title}
					</span>
					<span className="font-mono text-[11px] leading-none tabular-nums text-zinc-500">
						{items.length}
					</span>
				</div>
				<ChevronDown
					className={cn(
						"size-3.5 text-zinc-500 transition-[transform,color] duration-200 group-hover/disc:text-zinc-200",
						expanded && "rotate-180 text-zinc-300",
					)}
				/>
			</button>

			{/* Full filmography + filters (only mounted when expanded) */}
			{expanded && (
				<div className="animate-in fade-in-0 slide-in-from-top-1 space-y-3 pt-0.5 duration-150">
					{(showSearch || hasMultipleBuckets) && (
						<div className="flex flex-wrap items-center justify-between gap-2">
							<span className="font-mono text-[10.5px] tabular-nums text-zinc-500">
								{filteredItems.length === 1
									? t("infoPage.filmography.itemCountOne", {
											count: filteredItems.length,
										})
									: t("infoPage.filmography.itemCountOther", {
											count: filteredItems.length,
										})}
							</span>
							<div className="flex items-center gap-1.5">
								{showSearch && (
									<label className="relative flex h-7 items-center rounded-lg bg-white/[0.04] px-2 text-zinc-400 transition-colors focus-within:bg-white/[0.08] focus-within:text-zinc-200">
										<Search className="mr-1.5 size-3 shrink-0 text-zinc-500" />
										<input
											type="text"
											value={query}
											onChange={(e) => setQuery(e.target.value)}
											placeholder={t("infoPage.filmography.filterPlaceholder")}
											aria-label={t("infoPage.filmography.filterAria")}
											className="w-20 bg-transparent text-[11px] text-zinc-100 placeholder:text-zinc-500 outline-none transition-[width] duration-150 focus:w-28"
										/>
										{query && (
											<button
												type="button"
												onClick={() => setQuery("")}
												aria-label={t("infoPage.filmography.clearFilter")}
												className="ml-1 text-zinc-500 hover:text-zinc-200"
											>
												<X className="size-3" />
											</button>
										)}
									</label>
								)}

								{hasMultipleBuckets && effectiveYear === "all" && (
									<button
										type="button"
										onClick={() => setGroupByYear((v) => !v)}
										title={
											groupByYear
												? t("infoPage.filmography.viewSingleGrid")
												: t("infoPage.filmography.groupByYear")
										}
										className={cn(
											"inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-[11px] font-medium transition-colors",
											groupByYear
												? "bg-white/[0.08] text-zinc-200 hover:bg-white/[0.12]"
												: "bg-white/[0.04] text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-200",
										)}
									>
										{groupByYear ? (
											<>
												<Calendar className="size-3" />
												<span>{t("infoPage.filmography.byYear")}</span>
											</>
										) : (
											<>
												<LayoutGrid className="size-3" />
												<span>{t("infoPage.filmography.grid")}</span>
											</>
										)}
									</button>
								)}
							</div>
						</div>
					)}

					{hasMultipleBuckets && (
						<div
							role="tablist"
							aria-label={t("infoPage.filmography.filterByYearAria")}
							className="no-scrollbar flex items-center gap-1 overflow-x-auto pb-0.5"
						>
							<button
								type="button"
								role="tab"
								aria-selected={effectiveYear === "all"}
								onClick={() => setSelectedYear("all")}
								className={cn(
									"h-6 shrink-0 rounded-md px-2 text-[11px] font-medium transition-colors",
									effectiveYear === "all"
										? "bg-zinc-200 text-zinc-950"
										: "bg-white/[0.04] text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-200",
								)}
							>
								{t("infoPage.filmography.all")}
							</button>
							{years.map((year) => {
								const key = String(year);
								const active = effectiveYear === key;
								return (
									<button
										key={key}
										type="button"
										role="tab"
										aria-selected={active}
										onClick={() => setSelectedYear(key)}
										className={cn(
											"h-6 shrink-0 rounded-md px-2 font-mono text-[11px] font-medium tabular-nums transition-colors",
											active
												? "bg-zinc-200 text-zinc-950"
												: "bg-white/[0.04] text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-200",
										)}
									>
										{year}
									</button>
								);
							})}
							{hasUnknownYear && (
								<button
									type="button"
									role="tab"
									aria-selected={effectiveYear === UNKNOWN_YEAR_KEY}
									onClick={() => setSelectedYear(UNKNOWN_YEAR_KEY)}
									className={cn(
										"h-6 shrink-0 rounded-md px-2 text-[11px] font-medium transition-colors",
										effectiveYear === UNKNOWN_YEAR_KEY
											? "bg-zinc-200 text-zinc-950"
											: "bg-white/[0.04] text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-200",
									)}
								>
									{t("infoPage.filmography.noDate")}
								</button>
							)}
						</div>
					)}

					{filteredItems.length === 0 ? (
						<p className="py-5 text-center text-xs text-zinc-500">
							{t("infoPage.filmography.noResults")}
						</p>
					) : groupedBuckets ? (
						<div className="space-y-4">
							{groupedBuckets.map((bucket) => (
								<div key={bucket.label} className="space-y-2">
									<div className="flex items-center gap-2">
										<span className="font-mono text-[11px] font-semibold tabular-nums text-zinc-400">
											{bucket.label}
										</span>
										<span className="h-px flex-1 bg-white/[0.05]" />
									</div>
									<div className={gridClassName}>
										{bucket.items.map((item) => (
											<div key={getKey(item)} className="min-w-0">
												{renderItem(item)}
											</div>
										))}
									</div>
								</div>
							))}
						</div>
					) : (
						<div className={gridClassName}>
							{filteredItems.map((item) => (
								<div key={getKey(item)} className="min-w-0">
									{renderItem(item)}
								</div>
							))}
						</div>
					)}
				</div>
			)}
		</div>
	);
}
