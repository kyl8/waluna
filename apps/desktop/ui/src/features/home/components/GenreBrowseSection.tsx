import { useCallback, useEffect, useMemo, useState } from "react";
import { MediaRow } from "@/components/layout/home/media-row";
import type { CatalogFilters } from "@/features/catalog/types/catalog.types";
import { useDeferredVisibility } from "@/features/home/hooks/useDeferredVisibility";
import {
	createExclusionSets,
	fillGenreRow,
	filterUniqueHomeItems,
} from "@/features/home/utils/home-dedup";
import { useCatalogAnime, useCatalogGenres } from "@/hooks/useCatalog";
import { useI18n } from "@/lib/i18n";
import {
	normalizeAnimeList,
	type UnifiedAnimeItem,
} from "@/server/anime-adapter";

const CURATED_GENRES = [
	"Action",
	"Romance",
	"Fantasy",
	"Adventure",
	"Comedy",
	"Drama",
	"Mystery",
	"Sci-Fi",
] as const;
const EXCLUDED_HOME_GENRES = new Set(["ecchi", "hentai"]);
const GENRE_ROW_LIMIT = 18;
const MIN_UNIQUE_GENRE_ITEMS = 12;

export function GenreBrowseSection({
	excludedItems = [],
}: {
	excludedItems?: readonly UnifiedAnimeItem[];
}) {
	const visibility = useDeferredVisibility<HTMLDivElement>("700px");
	const { data: genresData } = useCatalogGenres(visibility.isVisible);
	const genres = useMemo(
		() => normalizeGenres(genresData?.data?.genres),
		[genresData?.data?.genres],
	);
	const [genreRowItems, setGenreRowItems] = useState<
		Record<string, UnifiedAnimeItem[]>
	>({});

	const handleRowItemsChange = useCallback(
		(genre: string, items: UnifiedAnimeItem[]) => {
			setGenreRowItems((previous) => {
				const existing = previous[genre];
				if (
					existing &&
					existing.length === items.length &&
					existing.every((entry, idx) => entry.id === items[idx]?.id)
				) {
					return previous;
				}
				return { ...previous, [genre]: items };
			});
		},
		[],
	);

	if (!visibility.isVisible) {
		return (
			<div
				ref={visibility.ref}
				className="waluna-offscreen-section min-h-[1680px]"
				aria-hidden="true"
			/>
		);
	}

	return (
		<div ref={visibility.ref} className="waluna-offscreen-section space-y-6 md:space-y-8">
			{genres.map((genre, index) => {
				const priorItems = [
					...excludedItems,
					...genres.slice(0, index).flatMap((g) => genreRowItems[g] ?? []),
				];
				return (
					<GenreMediaRow
						key={genre}
						genre={genre}
						excludedItems={priorItems}
						onItemsChange={handleRowItemsChange}
						parentVisible={visibility.isVisible}
					/>
				);
			})}
		</div>
	);
}

function GenreMediaRow({
	genre,
	excludedItems,
	onItemsChange,
	parentVisible,
}: {
	genre: string;
	excludedItems: readonly UnifiedAnimeItem[];
	onItemsChange: (genre: string, items: UnifiedAnimeItem[]) => void;
	parentVisible: boolean;
}) {
	const { translateGenre } = useI18n();
	const visibility = useDeferredVisibility<HTMLDivElement>();
	const isActive = parentVisible && visibility.isVisible;
	const filters = useMemo<CatalogFilters>(
		() => ({ search: "", genres: [genre], tags: [], sort: "POPULARITY_DESC" }),
		[genre],
	);
	const page1 = useCatalogAnime(filters, 1, isActive);
	const exclusions = useMemo(
		() => createExclusionSets(excludedItems),
		[excludedItems],
	);
	const page1Items = useMemo(
		() => normalizeAnimeList(page1.data ?? { data: [], ok: true }),
		[page1.data],
	);
	const uniquePage1 = useMemo(
		() =>
			filterUniqueHomeItems(
				page1Items,
				exclusions.ids,
				exclusions.titles,
				GENRE_ROW_LIMIT,
			),
		[page1Items, exclusions],
	);
	const needsPage2 =
		isActive &&
		page1.data?.ok === true &&
		uniquePage1.length < MIN_UNIQUE_GENRE_ITEMS;
	const page2 = useCatalogAnime(filters, 2, needsPage2);
	const page2Items = useMemo(
		() => normalizeAnimeList(page2.data ?? { data: [], ok: true }),
		[page2.data],
	);
	const items = useMemo(() => {
		const candidates = [...page1Items, ...page2Items];
		const preferred = filterUniqueHomeItems(
			candidates,
			exclusions.ids,
			exclusions.titles,
			GENRE_ROW_LIMIT,
		);
		return fillGenreRow(candidates, preferred, MIN_UNIQUE_GENRE_ITEMS);
	}, [page2Items, page1Items, exclusions]);

	useEffect(() => {
		if (!isActive || page1.isLoading) return;
		onItemsChange(genre, items);
	}, [genre, isActive, items, onItemsChange, page1.isLoading]);

	return (
		<div ref={visibility.ref} className="waluna-offscreen-section">
			<MediaRow
				title={translateGenre(genre)}
				items={items}
				isLoading={!isActive || page1.isPending || (needsPage2 && page2.isPending)}
			/>
		</div>
	);
}

function normalizeGenres(rawList: unknown) {
	if (!Array.isArray(rawList) || rawList.length === 0) {
		return CURATED_GENRES.slice(0, 6);
	}
	const available = new Map<string, string>();
	for (const entry of rawList) {
		const rawName =
			typeof entry === "string"
				? entry
				: entry && typeof entry === "object" && typeof entry.name === "string"
					? entry.name
					: null;
		if (!rawName) continue;
		const normalized = rawName.trim().toLowerCase();
		if (EXCLUDED_HOME_GENRES.has(normalized)) continue;
		available.set(normalized, rawName.trim());
	}

	const curated = CURATED_GENRES.map((genre) =>
		available.get(genre.toLowerCase()),
	).filter((genre): genre is string => Boolean(genre));
	if (curated.length >= 6) return curated.slice(0, 6);

	const fallback = Array.from(available.values()).filter(
		(genre) => !curated.includes(genre),
	);
	return [...curated, ...fallback].slice(0, 6);
}
