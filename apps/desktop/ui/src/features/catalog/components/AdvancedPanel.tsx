import { useEffect, useRef } from "react";
import {
	countryOptions,
	DURATION_RANGE,
	EPISODES_RANGE,
	sortOptions,
	sourceOptions,
} from "../constants/catalog.constants";
import type { CatalogFilters } from "../types/catalog.types";
import type { CatalogTag } from "../utils/catalog-utils";
import { FilterSelect } from "./FilterSelect";
import { RangeField } from "./RangeField";

interface AdvancedPanelProps {
	filters: CatalogFilters;
	genres: string[];
	tags: CatalogTag[];
	onToggleGenre: (genre: string) => void;
	onToggleTag: (tag: string) => void;
	// biome-ignore lint/suspicious/noExplicitAny: heterogeneous patch keys
	onPatch: (patch: Record<string, any>) => void;
	onClose: () => void;
	triggerRef?: React.RefObject<HTMLElement | null>;
}

/** AniList-style floating advanced filter panel (no coming-soon items). */
export function AdvancedPanel({
	filters,
	genres,
	tags,
	onToggleGenre,
	onToggleTag,
	onPatch,
	onClose,
	triggerRef,
}: AdvancedPanelProps) {
	const ref = useRef<HTMLDivElement>(null);

	// Close on outside click / Escape. Ignore the trigger button and Radix
	// portal popovers (select content renders outside this subtree).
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

	return (
		<div
			ref={ref}
			className="absolute right-0 top-full z-40 mt-2 max-h-[72vh] w-full max-w-[640px] overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950/95 p-5 shadow-2xl backdrop-blur-xl animate-in fade-in slide-in-from-top-2 duration-200 ep-scrollbar"
		>
			<div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
				<Field label="País de origem">
					<FilterSelect
						value={filters.country}
						placeholder="Qualquer"
						options={countryOptions}
						onChange={(v) => onPatch({ country: v })}
					/>
				</Field>
				<Field label="Material de origem">
					<FilterSelect
						value={filters.source}
						placeholder="Qualquer"
						options={sourceOptions}
						onChange={(v) => onPatch({ source: v })}
					/>
				</Field>
				<Field label="Ordenar por">
					<FilterSelect
						value={
							filters.sort === "POPULARITY_DESC" ? undefined : filters.sort
						}
						placeholder="Popularidade"
						anyLabel="Popularidade"
						options={sortOptions}
						onChange={(v) => onPatch({ sort: v })}
					/>
				</Field>
			</div>

			<div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
				<RangeField
					label="Episódios"
					min={EPISODES_RANGE.min}
					max={EPISODES_RANGE.max}
					valueMin={filters.epMin}
					valueMax={filters.epMax}
					onChange={({ min, max }) => onPatch({ epMin: min, epMax: max })}
				/>
				<RangeField
					label="Duração"
					unit="min"
					min={DURATION_RANGE.min}
					max={DURATION_RANGE.max}
					valueMin={filters.durMin}
					valueMax={filters.durMax}
					onChange={({ min, max }) => onPatch({ durMin: min, durMax: max })}
				/>
			</div>

			<div className="my-4 h-px bg-zinc-800" />

			{/* Genres + tags as chips, grouped by category (AniList-style). */}
			<div className="space-y-3">
				<ChipGroup title="Gêneros">
					{genres.map((genre) => (
						<Chip
							key={`g-${genre}`}
							label={genre}
							active={filters.genres.includes(genre)}
							onClick={() => onToggleGenre(genre)}
						/>
					))}
				</ChipGroup>

				{groupTagsByCategory(tags).map(([category, catTags]) => (
					<ChipGroup key={category} title={category.replace(/-/g, " · ")}>
						{catTags.map((tag) => (
							<Chip
								key={`t-${tag.name}`}
								label={tag.name}
								description={tag.description}
								active={filters.tags.includes(tag.name)}
								onClick={() => onToggleTag(tag.name)}
							/>
						))}
					</ChipGroup>
				))}
			</div>
		</div>
	);
}

/** Group tags by their AniList category, categories sorted alphabetically. */
function groupTagsByCategory(tags: CatalogTag[]): [string, CatalogTag[]][] {
	const map = new Map<string, CatalogTag[]>();
	for (const tag of tags) {
		const cat = tag.category || "Outros";
		const bucket = map.get(cat);
		if (bucket) bucket.push(tag);
		else map.set(cat, [tag]);
	}
	return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

function ChipGroup({
	title,
	children,
}: {
	title: string;
	children: React.ReactNode;
}) {
	return (
		<div>
			<p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
				{title}
			</p>
			<div className="flex flex-wrap gap-1.5">{children}</div>
		</div>
	);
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
			onClick={onClick}
			className={[
				"group/chip relative rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
				active
					? "bg-zinc-100 text-zinc-950"
					: "bg-zinc-900 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100",
			].join(" ")}
		>
			{label}
			{description && (
				<span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1.5 hidden w-56 -translate-x-1/2 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-left text-[11px] font-normal normal-case leading-snug text-zinc-300 shadow-xl group-hover/chip:block">
					{description}
				</span>
			)}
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
		<div>
			<p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
				{label}
			</p>
			{children}
		</div>
	);
}
