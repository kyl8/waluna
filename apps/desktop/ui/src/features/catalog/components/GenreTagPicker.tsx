import { Check, ChevronDown, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useI18n } from "@/lib/i18n";

function normalizeSearch(value: string) {
	return value
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toLowerCase();
}

interface GenreTagPickerProps {
	genres: string[];
	tags: string[];
	selectedGenres: string[];
	selectedTags: string[];
	onToggleGenre: (genre: string) => void;
	onToggleTag: (tag: string) => void;
	onClear: () => void;
}

/**
 * AniList-style combined Genres + Tags picker. Both live in one dropdown with a
 * shared search; selections route to their own filters (genre_in / tag_in).
 */
export function GenreTagPicker({
	genres,
	tags,
	selectedGenres,
	selectedTags,
	onToggleGenre,
	onToggleTag,
	onClear,
}: GenreTagPickerProps) {
	const { t, translateGenre } = useI18n();
	const [query, setQuery] = useState("");

	const q = normalizeSearch(query.trim());
	const filteredGenres = useMemo(
		() =>
			q
				? genres.filter(
						(g) =>
							normalizeSearch(g).includes(q) ||
							normalizeSearch(translateGenre(g)).includes(q),
					)
				: genres,
		[genres, q, translateGenre],
	);
	const filteredTags = useMemo(
		() =>
			q ? tags.filter((t) => normalizeSearch(t).includes(q)) : tags,
		[tags, q],
	);

	const totalSelected = selectedGenres.length + selectedTags.length;
	const triggerLabel =
		totalSelected === 0
			? t("catalog.advanced.tabGenres")
			: totalSelected === 1
				? selectedGenres.length === 1
					? translateGenre(selectedGenres[0])
					: selectedTags[0]
				: t("catalog.picker.selectedCount", { count: totalSelected });

	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<button
					type="button"
					data-active={totalSelected ? "true" : undefined}
					className="flex h-10 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-3 text-sm font-medium text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-600 data-[active=true]:border-zinc-100/30 data-[active=true]:text-zinc-100"
				>
					<span className="truncate">{triggerLabel}</span>
					<ChevronDown className="size-4 shrink-0 opacity-50" />
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent
				align="start"
				className="w-[--radix-dropdown-menu-trigger-width] min-w-[260px] rounded-lg border-zinc-800 bg-zinc-950 p-2 text-zinc-100 shadow-2xl"
			>
				<div className="relative mb-2">
					<Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-zinc-500" />
					<input
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						onKeyDown={(e) => e.stopPropagation()}
						placeholder={t("catalog.picker.searchPlaceholder")}
						className="h-9 w-full rounded-md border border-zinc-800 bg-zinc-900 pl-8 pr-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-700 focus:outline-none"
					/>
				</div>

				{totalSelected > 0 && (
					<button
						type="button"
						onClick={onClear}
						className="mb-1 flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
					>
						<X className="size-3.5" />
						{t("catalog.picker.clearSelection", { count: totalSelected })}
					</button>
				)}

				<div className="ep-scrollbar max-h-72 overflow-y-auto pr-1">
					{filteredGenres.length > 0 && (
						<Section title={t("catalog.advanced.tabGenres")}>
							{filteredGenres.map((genre) => (
								<Row
									key={`g-${genre}`}
									label={translateGenre(genre)}
									active={selectedGenres.includes(genre)}
									onClick={() => onToggleGenre(genre)}
								/>
							))}
						</Section>
					)}
					{filteredTags.length > 0 && (
						<Section title={t("catalog.advanced.tabTags")}>
							{filteredTags.map((tag) => (
								<Row
									key={`t-${tag}`}
									label={tag}
									active={selectedTags.includes(tag)}
									onClick={() => onToggleTag(tag)}
								/>
							))}
						</Section>
					)}
					{filteredGenres.length === 0 && filteredTags.length === 0 && (
						<p className="px-2 py-3 text-center text-xs text-zinc-500">
							{t("catalog.nothingFound")}
						</p>
					)}
				</div>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

function Section({
	title,
	children,
}: {
	title: string;
	children: React.ReactNode;
}) {
	return (
		<div className="mb-1">
			<p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-600">
				{title}
			</p>
			{children}
		</div>
	);
}

function Row({
	label,
	active,
	onClick,
}: {
	label: string;
	active: boolean;
	onClick: () => void;
}) {
	return (
		<button
			type="button"
			onClick={onClick}
			className={[
				"flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm transition-colors",
				active
					? "bg-zinc-300 text-zinc-950"
					: "text-zinc-300 hover:bg-zinc-800",
			].join(" ")}
		>
			<span className="truncate">{label}</span>
			{active && <Check className="size-4 shrink-0" />}
		</button>
	);
}
