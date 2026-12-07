import type { useCatalogNavigation } from "../hooks/useCatalogNavigation";
import type { useCatalogPage } from "../hooks/useCatalogPage";
import type { CatalogFilters } from "../types/catalog.types";
import { CatalogEmptyState } from "./CatalogEmptyState";
import { CatalogFilterBar } from "./CatalogFilterBar";
import { CatalogGrid } from "./CatalogGrid";
import { Pagination } from "./Pagination";

interface DesktopCatalogScreenProps {
	filters: CatalogFilters;
	currentPage: number;
	catalog: ReturnType<typeof useCatalogPage>;
	onPatch: ReturnType<typeof useCatalogNavigation>["patchFilters"];
	onToggleGenre: (genre: string) => void;
	onToggleTag: (tag: string) => void;
	onClear: () => void;
	onPageChange: (page: number) => void;
}

export function DesktopCatalogScreen({
	filters,
	currentPage,
	catalog,
	onPatch,
	onToggleGenre,
	onToggleTag,
	onClear,
	onPageChange,
}: DesktopCatalogScreenProps) {
	return (
		<div className="min-h-screen bg-zinc-950 pb-12 text-zinc-100 animate-in fade-in duration-300">
			<div className="waluna-page-gutter mx-auto max-w-[1920px] py-6 sm:py-8">
				<header className="mb-5">
					<p className="text-xs font-semibold uppercase tracking-[0.18em] text-zinc-500">
						Explorar
					</p>
					<h1 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-100 sm:text-3xl">
						Catálogo
					</h1>
				</header>

				<CatalogFilterBar
					filters={filters}
					genres={catalog.sortedGenres}
					tags={catalog.availableTags}
					isFetching={catalog.isFetching}
					activeFilterCount={catalog.activeFilterCount}
					onPatch={onPatch}
					onToggleGenre={onToggleGenre}
					onToggleTag={onToggleTag}
					onClearAll={onClear}
				/>

				<section className="mt-6" style={{ contentVisibility: "auto" }}>
					{catalog.isInitialLoading ? (
						<CatalogGrid animes={[]} loading />
					) : catalog.animes.length === 0 ? (
						<CatalogEmptyState onClear={onClear} />
					) : (
						<>
							<CatalogGrid animes={catalog.animes} />
							<Pagination
								currentPage={currentPage}
								hasMore={catalog.hasMore}
								isFetching={catalog.isFetching}
								onPageChange={onPageChange}
							/>
						</>
					)}
				</section>
			</div>
		</div>
	);
}
