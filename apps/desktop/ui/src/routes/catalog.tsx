import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useMemo } from "react";
import { useCatalogNavigation } from "@/features/catalog/hooks/useCatalogNavigation";
import { useCatalogPage } from "@/features/catalog/hooks/useCatalogPage";
import {
	CatalogPending,
	catalogLoaderDeps,
	loadCatalogRoute,
	toCatalogFilters,
	validateCatalogSearch,
} from "@/features/catalog/route/catalog-route";

const DesktopCatalogScreen = lazy(() =>
	import("@/features/catalog/components/DesktopCatalogScreen").then((res) => ({
		default: res.DesktopCatalogScreen,
	})),
);

export const Route = createFileRoute("/catalog")({
	validateSearch: validateCatalogSearch,
	loaderDeps: catalogLoaderDeps,
	loader: loadCatalogRoute,
	staleTime: 1000 * 60 * 5,
	component: CatalogPage,
	pendingComponent: CatalogPending,
});

function CatalogPage() {
	// Drive filters straight from the URL so the controls react instantly,
	// independent of any loader round-trip.
	const search = Route.useSearch();
	const filters = useMemo(() => toCatalogFilters(search), [search]);
	const currentPage = search.page || 1;

	const catalog = useCatalogPage({ filters, currentPage });
	const { patchFilters, toggleGenre, toggleTag, clearAll, handlePageChange } =
		useCatalogNavigation({ from: Route.fullPath });

	return (
		<Suspense fallback={<CatalogPending />}>
			<DesktopCatalogScreen
				filters={filters}
				currentPage={currentPage}
				catalog={catalog}
				onPatch={patchFilters}
				onToggleGenre={(genre) => toggleGenre(genre, filters.genres)}
				onToggleTag={(tag) => toggleTag(tag, filters.tags)}
				onClear={clearAll}
				onPageChange={handlePageChange}
			/>
		</Suspense>
	);
}

export default CatalogPage;
