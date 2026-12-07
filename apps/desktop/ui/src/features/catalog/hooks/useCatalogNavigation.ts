import { useNavigate } from "@tanstack/react-router";
import type { CatalogSearch } from "../types/catalog.types";

interface UseCatalogNavigationArgs {
	from: "/catalog";
}

/** Keys that, when changed, reset pagination back to page 1. */
type FilterPatch = Partial<Omit<CatalogSearch, "page">>;

export function useCatalogNavigation({ from }: UseCatalogNavigationArgs) {
	const navigate = useNavigate({ from });

	/** Merge a partial filter patch; empty values are removed from the URL. */
	const patchFilters = (patch: FilterPatch) => {
		navigate({
			search: (prev: CatalogSearch) => {
				const next: CatalogSearch = { ...prev, ...patch, page: 1 };
				for (const key of Object.keys(patch) as (keyof FilterPatch)[]) {
					const value = next[key];
					if (value === undefined || value === "" || value === null) {
						delete next[key];
					}
				}
				return next;
			},
			replace: true,
		});
	};

	const setGenres = (genres: string[]) =>
		patchFilters({ genres: genres.length ? genres.join(",") : undefined });

	const toggleGenre = (genre: string, current: string[]) => {
		const next = current.includes(genre)
			? current.filter((g) => g !== genre)
			: [...current, genre];
		setGenres(next);
	};

	const setTags = (tags: string[]) =>
		patchFilters({ tags: tags.length ? tags.join(",") : undefined });

	const toggleTag = (tag: string, current: string[]) => {
		const next = current.includes(tag)
			? current.filter((t) => t !== tag)
			: [...current, tag];
		setTags(next);
	};

	const clearAll = () => {
		navigate({ search: {} as CatalogSearch, replace: true });
	};

	const handlePageChange = (newPage: number) => {
		if (newPage < 1) return;
		navigate({
			search: (prev: CatalogSearch) => ({ ...prev, page: newPage }),
			replace: true,
		});
		window.scrollTo({ top: 0, behavior: "smooth" });
	};

	return {
		patchFilters,
		setGenres,
		toggleGenre,
		setTags,
		toggleTag,
		clearAll,
		handlePageChange,
	};
}
