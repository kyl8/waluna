import { Loader2, SlidersHorizontal, X } from "lucide-react";
import { useRef, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import {
	formatOptions,
	seasonOptions,
	statusOptions,
	yearOptions,
} from "../constants/catalog.constants";
import type { CatalogFilters } from "../types/catalog.types";
import type { CatalogTag } from "../utils/catalog-utils";
import { AdvancedPanel } from "./AdvancedPanel";
import { CatalogSearchInput } from "./CatalogSearchInput";
import { FilterSelect } from "./FilterSelect";
import { GenreTagPicker } from "./GenreTagPicker";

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

const yearSelectOptions = yearOptions.map((y) => ({
	value: String(y),
	label: String(y),
}));

export function CatalogFilterBar(props: CatalogFilterBarProps) {
	const [showAdvanced, setShowAdvanced] = useState(false);
	const advBtnRef = useRef<HTMLButtonElement>(null);

	// Equal-height (h-10) controls in a single wrapping row keep everything on
	// the same baseline at every width — no staggered rows.
	const cell = "w-[calc(50%-0.3125rem)] sm:w-[150px] lg:w-[160px]";

	if ("loading" in props) {
		return (
			<div className="relative" aria-busy="true">
				<div className="flex flex-wrap items-center gap-2.5">
					<Skeleton
						containerClassName="w-full leading-none sm:min-w-[220px] sm:flex-1"
						height={40}
						borderRadius={8}
					/>
					{["genres", "year", "season", "format", "status"].map((slot) => (
						<Skeleton
							key={slot}
							containerClassName={cell}
							height={40}
							borderRadius={8}
						/>
					))}
					<Skeleton width={40} height={40} borderRadius={8} />
				</div>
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
	const tagNames = tags.map((t) => t.name);

	return (
		<div className="relative">
			<div className="flex flex-wrap items-center gap-2.5">
				<div className="w-full sm:flex-1 sm:min-w-[220px]">
					<CatalogSearchInput
						value={filters.search}
						onChange={(search) => onPatch({ search: search || undefined })}
					/>
				</div>

				<div className={cell}>
					<GenreTagPicker
						genres={genres}
						tags={tagNames}
						selectedGenres={filters.genres}
						selectedTags={filters.tags}
						onToggleGenre={onToggleGenre}
						onToggleTag={onToggleTag}
						onClear={() => onPatch({ genres: undefined, tags: undefined })}
					/>
				</div>
				<div className={cell}>
					<FilterSelect
						value={filters.year ? String(filters.year) : undefined}
						placeholder="Ano"
						options={yearSelectOptions}
						onChange={(v) => onPatch({ year: v ? Number(v) : undefined })}
					/>
				</div>
				<div className={cell}>
					<FilterSelect
						value={filters.season}
						placeholder="Temporada"
						options={seasonOptions}
						onChange={(v) => onPatch({ season: v })}
					/>
				</div>
				<div className={cell}>
					<FilterSelect
						value={filters.format}
						placeholder="Formato"
						options={formatOptions}
						onChange={(v) => onPatch({ format: v })}
					/>
				</div>
				<div className={cell}>
					<FilterSelect
						value={filters.status}
						placeholder="Status"
						options={statusOptions}
						onChange={(v) => onPatch({ status: v })}
					/>
				</div>

				<button
					type="button"
					ref={advBtnRef}
					aria-label="Filtros avançados"
					title="Filtros avançados"
					onClick={() => setShowAdvanced((s) => !s)}
					data-active={
						showAdvanced || activeFilterCount > 0 ? "true" : undefined
					}
					className="grid size-10 shrink-0 place-items-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-600 data-[active=true]:border-zinc-100/30 data-[active=true]:text-zinc-100"
				>
					<SlidersHorizontal className="size-4" />
				</button>
			</div>

			{(activeFilterCount > 0 || isFetching) && (
				<div className="mt-2.5 flex items-center gap-2 text-xs text-zinc-500">
					{isFetching && <Loader2 className="size-3.5 animate-spin" />}
					{activeFilterCount > 0 && (
						<>
							<span>
								{activeFilterCount} filtro{activeFilterCount > 1 ? "s" : ""}
							</span>
							<button
								type="button"
								onClick={onClearAll}
								className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 font-medium text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
							>
								<X className="size-3.5" />
								Limpar
							</button>
						</>
					)}
				</div>
			)}

			{showAdvanced && (
				<AdvancedPanel
					filters={filters}
					genres={genres}
					tags={tags}
					onToggleGenre={onToggleGenre}
					onToggleTag={onToggleTag}
					onPatch={onPatch}
					onClose={() => setShowAdvanced(false)}
					triggerRef={advBtnRef}
				/>
			)}
		</div>
	);
}
