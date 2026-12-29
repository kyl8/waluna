import { RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
	countryOptions,
	DURATION_RANGE,
	EPISODES_RANGE,
	formatOptions,
	seasonOptions,
	sortOptions,
	sourceOptions,
	statusOptions,
	yearOptions,
} from "../constants/catalog.constants";
import type { CatalogFilters } from "../types/catalog.types";
import type { CatalogTag } from "../utils/catalog-utils";
import { FilterSelect } from "./FilterSelect";
import { RangeField } from "./RangeField";

interface AdvancedPanelProps {
	filters: CatalogFilters;
	genres: string[];
	tags: CatalogTag[];
	activeFilterCount: number;
	onToggleGenre: (genre: string) => void;
	onToggleTag: (tag: string) => void;
	// biome-ignore lint/suspicious/noExplicitAny: heterogeneous patch keys
	onPatch: (patch: Record<string, any>) => void;
	onClearAll: () => void;
	onClose: () => void;
	triggerRef?: React.RefObject<HTMLElement | null>;
}

type PanelTab = "general" | "genres" | "tags";

const yearSelectOptions = yearOptions.map((y) => ({
	value: String(y),
	label: String(y),
}));

export function AdvancedPanel({
	filters,
	genres,
	tags,
	activeFilterCount,
	onToggleGenre,
	onToggleTag,
	onPatch,
	onClearAll,
	onClose,
	triggerRef,
}: AdvancedPanelProps) {
	const { t, translateGenre, translateTagCategory } = useI18n();
	const ref = useRef<HTMLDivElement>(null);
	const [tab, setTab] = useState<PanelTab>("general");
	const [tagQuery, setTagQuery] = useState("");
	const [activeTagCategory, setActiveTagCategory] = useState<string>("all");

	const localizedSeasonOptions = useMemo(
		() => seasonOptions.map((o) => ({ value: o.value, label: t(o.labelKey) })),
		[t],
	);
	const localizedFormatOptions = useMemo(
		() => formatOptions.map((o) => ({ value: o.value, label: t(o.labelKey) })),
		[t],
	);
	const localizedStatusOptions = useMemo(
		() => statusOptions.map((o) => ({ value: o.value, label: t(o.labelKey) })),
		[t],
	);
	const localizedCountryOptions = useMemo(
		() => countryOptions.map((o) => ({ value: o.value, label: t(o.labelKey) })),
		[t],
	);
	const localizedSourceOptions = useMemo(
		() => sourceOptions.map((o) => ({ value: o.value, label: t(o.labelKey) })),
		[t],
	);
	const localizedSortOptions = useMemo(
		() => sortOptions.map((o) => ({ value: o.value, label: t(o.labelKey) })),
		[t],
	);

	useEffect(() => {
		const onClick = (e: MouseEvent) => {
			const target = e.target as Element | null;
			if (!target) return;
			if (ref.current?.contains(target)) return;
			if (triggerRef?.current?.contains(target)) return;
			if (target.closest("[data-radix-popper-content-wrapper]")) return;
			onClose();
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") onClose();
		};
		document.addEventListener("mousedown", onClick);
		document.addEventListener("keydown", onKey);
		return () => {
			document.removeEventListener("mousedown", onClick);
			document.removeEventListener("keydown", onKey);
		};
	}, [onClose, triggerRef]);

	const groupedTags = useMemo(() => groupTagsByCategory(tags), [tags]);
	const tagCategories = useMemo(
		() => groupedTags.map(([cat]) => cat),
		[groupedTags],
	);

	const visibleTagGroups = useMemo(() => {
		const q = tagQuery.trim().toLowerCase();
		return groupedTags
			.filter(([cat]) => activeTagCategory === "all" || cat === activeTagCategory)
			.map(([cat, items]) => [
				cat,
				q
					? items.filter((item) => item.name.toLowerCase().includes(q))
					: items,
			] as [string, CatalogTag[]])
			.filter(([, items]) => items.length > 0);
	}, [activeTagCategory, groupedTags, tagQuery]);

	return (
		<div
			ref={ref}
			role="dialog"
			aria-label={t("catalog.advanced.dialogAria")}
			className="waluna-catalog-panel absolute left-1/2 top-full z-40 mt-3 w-[min(calc(100vw-2rem),620px)] -translate-x-1/2 overflow-hidden rounded-2xl bg-[#09090b] text-left text-zinc-100 shadow-[0_32px_90px_rgba(0,0,0,0.92)] ring-1 ring-white/[0.05]"
		>
			{/* Header */}
			<div className="flex items-center justify-between gap-3 border-b border-white/[0.05] px-5 py-3.5">
				<div className="flex items-center gap-2.5">
					<SlidersHorizontal className="size-4 text-zinc-400" />
					<span className="text-xs font-semibold text-zinc-100">
						{t("catalog.advancedSearch")}
					</span>
					{activeFilterCount > 0 && (
						<span className="rounded-md bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-zinc-300">
							{activeFilterCount}
						</span>
					)}
				</div>

				<div className="flex items-center gap-1.5">
					{activeFilterCount > 0 && (
						<button
							type="button"
							onClick={onClearAll}
							className="inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
						>
							<RotateCcw className="size-3" />
							{t("common.clear")}
						</button>
					)}
					<button
						type="button"
						onClick={onClose}
						aria-label={t("catalog.advanced.closeAria")}
						className="inline-flex size-7 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
					>
						<X className="size-3.5" />
					</button>
				</div>
			</div>

			{/* Sub-tabs */}
			<div className="px-5 pt-3.5">
				<div className="grid grid-cols-3 gap-1 rounded-xl bg-white/[0.03] p-1">
					{(
						[
							["general", t("catalog.advanced.tabGeneral")],
							[
								"genres",
								filters.genres.length > 0
									? t("catalog.advanced.tabGenresCount", {
											count: filters.genres.length,
										})
									: t("catalog.advanced.tabGenres"),
							],
							[
								"tags",
								filters.tags.length > 0
									? t("catalog.advanced.tabTagsCount", {
											count: filters.tags.length,
										})
									: t("catalog.advanced.tabTags"),
							],
						] as const
					).map(([id, label]) => (
						<button
							key={id}
							type="button"
							onClick={() => setTab(id)}
							className={cn(
								"h-8 rounded-lg text-xs font-medium transition-[background-color,color,transform] duration-150 active:scale-[0.97]",
								tab === id
									? "bg-zinc-300 font-semibold text-zinc-950"
									: "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100",
							)}
						>
							{label}
						</button>
					))}
				</div>
			</div>

			{/* Body */}
			<div className="player-settings-scrollbar max-h-[58vh] overflow-y-auto px-5 py-4">
				{tab === "general" ? (
					<div key="general" className="waluna-settings-panel space-y-4">
						<div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
							<Field label={t("catalog.advanced.year")}>
								<FilterSelect
									value={filters.year ? String(filters.year) : undefined}
									placeholder={t("catalog.advanced.any")}
									options={yearSelectOptions}
									onChange={(v) =>
										onPatch({ year: v ? Number(v) : undefined })
									}
								/>
							</Field>
							<Field label={t("catalog.advanced.season")}>
								<FilterSelect
									value={filters.season}
									placeholder={t("catalog.advanced.any")}
									options={localizedSeasonOptions}
									onChange={(v) => onPatch({ season: v })}
								/>
							</Field>
							<Field label={t("catalog.advanced.format")}>
								<FilterSelect
									value={filters.format}
									placeholder={t("catalog.advanced.any")}
									options={localizedFormatOptions}
									onChange={(v) => onPatch({ format: v })}
								/>
							</Field>
							<Field label={t("catalog.advanced.status")}>
								<FilterSelect
									value={filters.status}
									placeholder={t("catalog.advanced.any")}
									options={localizedStatusOptions}
									onChange={(v) => onPatch({ status: v })}
								/>
							</Field>
						</div>

						<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
							<Field label={t("catalog.advanced.country")}>
								<FilterSelect
									value={filters.country}
									placeholder={t("catalog.advanced.any")}
									options={localizedCountryOptions}
									onChange={(v) => onPatch({ country: v })}
								/>
							</Field>
							<Field label={t("catalog.advanced.source")}>
								<FilterSelect
									value={filters.source}
									placeholder={t("catalog.advanced.any")}
									options={localizedSourceOptions}
									onChange={(v) => onPatch({ source: v })}
								/>
							</Field>
							<Field label={t("catalog.advanced.sortBy")}>
								<FilterSelect
									value={
										filters.sort === "POPULARITY_DESC"
											? undefined
											: filters.sort
									}
									placeholder={t("catalog.sort.popularity")}
									anyLabel={t("catalog.sort.popularity")}
									options={localizedSortOptions}
									onChange={(v) => onPatch({ sort: v })}
								/>
							</Field>
						</div>

						<div className="h-px bg-white/[0.05]" />

						<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
							<RangeField
								label={t("catalog.advanced.episodes")}
								min={EPISODES_RANGE.min}
								max={EPISODES_RANGE.max}
								valueMin={filters.epMin}
								valueMax={filters.epMax}
								onChange={({ min, max }) =>
									onPatch({ epMin: min, epMax: max })
								}
							/>
							<RangeField
								label={t("catalog.advanced.duration")}
								unit={t("catalog.advanced.durationUnit")}
								min={DURATION_RANGE.min}
								max={DURATION_RANGE.max}
								valueMin={filters.durMin}
								valueMax={filters.durMax}
								onChange={({ min, max }) =>
									onPatch({ durMin: min, durMax: max })
								}
							/>
						</div>
					</div>
				) : tab === "genres" ? (
					<div key="genres" className="waluna-settings-panel">
						<div className="flex flex-wrap gap-1.5">
							{genres.map((genre) => (
								<Chip
									key={`g-${genre}`}
									label={translateGenre(genre)}
									active={filters.genres.includes(genre)}
									onClick={() => onToggleGenre(genre)}
								/>
							))}
						</div>
					</div>
				) : (
					<div key="tags" className="waluna-settings-panel space-y-3">
						<div className="flex flex-col gap-2 sm:flex-row">
							<div className="relative flex-1">
								<Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-zinc-500" />
								<input
									type="text"
									value={tagQuery}
									onChange={(e) => setTagQuery(e.target.value)}
									placeholder={t("catalog.advanced.filterTagsPlaceholder")}
									className="h-9 w-full rounded-xl bg-white/[0.045] pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:bg-white/[0.08]"
								/>
							</div>
							<div className="sm:w-44">
								<FilterSelect
									value={
										activeTagCategory === "all" ? undefined : activeTagCategory
									}
									placeholder={t("catalog.advanced.allCategories")}
									anyLabel={t("catalog.advanced.allCategories")}
									options={tagCategories.map((c) => ({
										value: c,
										label: translateTagCategory(c),
									}))}
									onChange={(v) => setActiveTagCategory(v || "all")}
								/>
							</div>
						</div>

						{visibleTagGroups.length === 0 ? (
							<p className="py-8 text-center text-xs text-zinc-500">
								{t("catalog.advanced.noTagsFound")}
							</p>
						) : (
							<div className="space-y-3.5">
								{visibleTagGroups.map(([category, catTags]) => (
									<div key={category}>
										<p className="mb-1.5 text-[10.5px] font-medium text-zinc-500">
											{translateTagCategory(category)}
										</p>
										<div className="flex flex-wrap gap-1.5">
											{catTags.map((tag) => (
												<Chip
													key={`t-${tag.name}`}
													label={tag.name}
													description={tag.description}
													active={filters.tags.includes(tag.name)}
													onClick={() => onToggleTag(tag.name)}
												/>
											))}
										</div>
									</div>
								))}
							</div>
						)}
					</div>
				)}
			</div>
		</div>
	);
}

function groupTagsByCategory(tags: CatalogTag[]): [string, CatalogTag[]][] {
	const map = new Map<string, CatalogTag[]>();
	for (const tag of tags) {
		const cat = tag.category || "Other";
		const bucket = map.get(cat);
		if (bucket) bucket.push(tag);
		else map.set(cat, [tag]);
	}
	return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

function Chip({
	label,
	description,
	active,
	onClick,
}: {
	label: string;
	description?: string;
	active: boolean;
	onClick: () => void;
}) {
	return (
		<button
			type="button"
			title={description}
			onClick={onClick}
			className={cn(
				"rounded-lg px-2.5 py-1 text-xs font-medium transition-[background-color,color,transform] duration-150 active:scale-[0.96]",
				active
					? "bg-zinc-300 font-semibold text-zinc-950"
					: "bg-white/[0.045] text-zinc-400 hover:bg-white/[0.09] hover:text-zinc-100",
			)}
		>
			{label}
		</button>
	);
}

function Field({
	label,
	children,
}: {
	label: string;
	children: React.ReactNode;
}) {
	return (
		<div className="text-left">
			<p className="mb-1.5 text-[11px] font-medium text-zinc-500">{label}</p>
			{children}
		</div>
	);
}
