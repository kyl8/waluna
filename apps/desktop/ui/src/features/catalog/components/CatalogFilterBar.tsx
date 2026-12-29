import { SlidersHorizontal, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
	countryOptions,
	formatOptions,
	seasonOptions,
	sortOptions,
	sourceOptions,
	statusOptions,
} from "../constants/catalog.constants";
import type { CatalogFilters } from "../types/catalog.types";
import type { CatalogTag } from "../utils/catalog-utils";
import { AdvancedPanel } from "./AdvancedPanel";
import { CatalogSearchInput } from "./CatalogSearchInput";

interface LoadedCatalogFilterBarProps {
	filters: CatalogFilters;
	genres: string[];
	tags: CatalogTag[];
	isFetching: boolean;
	activeFilterCount: number;
	// biome-ignore lint/suspicious/noExplicitAny: heterogeneous patch keys
	onPatch: (patch: Record<string, any>) => void;
	onToggleGenre: (genre: string) => void;
	onToggleTag: (tag: string) => void;
	onClearAll: () => void;
}

type CatalogFilterBarProps = LoadedCatalogFilterBarProps | { loading: true };

interface ActivePill {
	key: string;
	label: string;
	onRemove: () => void;
}

export function CatalogFilterBar(props: CatalogFilterBarProps) {
	const { t, translateGenre } = useI18n();
	const [showAdvanced, setShowAdvanced] = useState(false);
	const advBtnRef = useRef<HTMLButtonElement>(null);

	const activePills = useMemo<ActivePill[]>(() => {
		if ("loading" in props) return [];
		const { filters, onPatch, onToggleGenre, onToggleTag } = props;
		const pills: ActivePill[] = [];

		if (filters.year) {
			pills.push({
				key: "year",
				label: String(filters.year),
				onRemove: () => onPatch({ year: undefined }),
			});
		}
		if (filters.season) {
			const opt = seasonOptions.find((o) => o.value === filters.season);
			pills.push({
				key: "season",
				label: opt ? t(opt.labelKey) : filters.season,
				onRemove: () => onPatch({ season: undefined }),
			});
		}
		if (filters.format) {
			const opt = formatOptions.find((o) => o.value === filters.format);
			pills.push({
				key: "format",
				label: opt ? t(opt.labelKey) : filters.format,
				onRemove: () => onPatch({ format: undefined }),
			});
		}
		if (filters.status) {
			const opt = statusOptions.find((o) => o.value === filters.status);
			pills.push({
				key: "status",
				label: opt ? t(opt.labelKey) : filters.status,
				onRemove: () => onPatch({ status: undefined }),
			});
		}
		if (filters.country) {
			const opt = countryOptions.find((o) => o.value === filters.country);
			pills.push({
				key: "country",
				label: opt ? t(opt.labelKey) : filters.country,
				onRemove: () => onPatch({ country: undefined }),
			});
		}
		if (filters.source) {
			const opt = sourceOptions.find((o) => o.value === filters.source);
			pills.push({
				key: "source",
				label: opt ? t(opt.labelKey) : filters.source,
				onRemove: () => onPatch({ source: undefined }),
			});
		}
		if (filters.sort && filters.sort !== "POPULARITY_DESC") {
			const opt = sortOptions.find((o) => o.value === filters.sort);
			pills.push({
				key: "sort",
				label: opt ? t(opt.labelKey) : filters.sort,
				onRemove: () => onPatch({ sort: undefined }),
			});
		}
		if (filters.epMin != null || filters.epMax != null) {
			pills.push({
				key: "ep",
				label: t("catalog.pill.episodes", {
					min: filters.epMin ?? "0",
					max: filters.epMax ?? "∞",
				}),
				onRemove: () => onPatch({ epMin: undefined, epMax: undefined }),
			});
		}
		if (filters.durMin != null || filters.durMax != null) {
			pills.push({
				key: "dur",
				label: t("catalog.pill.duration", {
					min: filters.durMin ?? "0",
					max: filters.durMax ?? "∞",
				}),
				onRemove: () => onPatch({ durMin: undefined, durMax: undefined }),
			});
		}
		for (const genre of filters.genres) {
			pills.push({
				key: `g:${genre}`,
				label: translateGenre(genre),
				onRemove: () => onToggleGenre(genre),
			});
		}
		for (const tag of filters.tags) {
			pills.push({
				key: `t:${tag}`,
				label: tag,
				onRemove: () => onToggleTag(tag),
			});
		}
		return pills;
	}, [props, t, translateGenre]);

	if ("loading" in props) {
		return (
			<div
				className="mx-auto flex w-full max-w-[540px] items-center gap-2"
				aria-busy="true"
			>
				<Skeleton
					containerClassName="flex-1 leading-none"
					height={44}
					borderRadius={12}
				/>
				<Skeleton width={44} height={44} borderRadius={12} />
			</div>
		);
	}

	const {
		filters,
		genres,
		tags,
		isFetching,
		activeFilterCount,
		onPatch,
		onToggleGenre,
		onToggleTag,
		onClearAll,
	} = props;
	const advancedCount = activePills.length;

	return (
		<div className="relative mx-auto w-full max-w-[540px]">
			<div className="flex items-center gap-2">
				<CatalogSearchInput
					value={filters.search}
					onChange={(search) => onPatch({ search: search || undefined })}
					isFetching={isFetching}
				/>

				<button
					type="button"
					ref={advBtnRef}
					aria-label={t("catalog.advancedSearch")}
					aria-expanded={showAdvanced}
					title={t("catalog.advancedSearch")}
					onClick={() => setShowAdvanced((s) => !s)}
					className={cn(
						"relative inline-flex size-11 shrink-0 items-center justify-center rounded-xl transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.95] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/20",
						showAdvanced || advancedCount > 0
							? "bg-zinc-300 text-zinc-950 hover:bg-zinc-200"
							: "bg-zinc-900/90 text-zinc-300 hover:bg-zinc-800/90 hover:text-white",
					)}
				>
					<SlidersHorizontal className="size-4" />
					{advancedCount > 0 && !showAdvanced && (
						<span className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-zinc-950 text-[10px] font-bold tabular-nums text-white ring-1 ring-white/25">
							{advancedCount}
						</span>
					)}
				</button>
			</div>

			{activePills.length > 0 && (
				<div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
					{activePills.map((pill) => (
						<button
							key={pill.key}
							type="button"
							onClick={pill.onRemove}
							className="inline-flex h-6 items-center gap-1 rounded-full bg-white/[0.06] px-2.5 text-[11px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.12] hover:text-white"
						>
							<span>{pill.label}</span>
							<X className="size-3 text-zinc-500" />
						</button>
					))}
					{activePills.length > 1 && (
						<button
							type="button"
							onClick={onClearAll}
							className="inline-flex h-6 items-center rounded-full px-2 text-[11px] font-medium text-zinc-500 transition-colors hover:text-zinc-200"
						>
							{t("common.clear")}
						</button>
					)}
				</div>
			)}

			{showAdvanced && (
				<AdvancedPanel
					filters={filters}
					genres={genres}
					tags={tags}
					activeFilterCount={activeFilterCount}
					onToggleGenre={onToggleGenre}
					onToggleTag={onToggleTag}
					onPatch={onPatch}
					onClearAll={onClearAll}
					onClose={() => setShowAdvanced(false)}
					triggerRef={advBtnRef}
				/>
			)}
		</div>
	);
}
