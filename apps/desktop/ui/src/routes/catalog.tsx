import { createFileRoute } from "@tanstack/react-router";
import {
	CatalogPending,
	catalogLoaderDeps,
	loadCatalogRoute,
	validateCatalogSearch,
} from "@/features/catalog/route/catalog-route";

// Rendered persistently by KeepAliveTabs in __root.tsx for zero-remount tab switching.
export const Route = createFileRoute("/catalog")({
	validateSearch: validateCatalogSearch,
	loaderDeps: catalogLoaderDeps,
	loader: loadCatalogRoute,
	staleTime: 1000 * 60 * 5,
	component: CatalogPage,
	pendingComponent: CatalogPending,
});

function CatalogPage() {
	return null;
}

export default CatalogPage;
