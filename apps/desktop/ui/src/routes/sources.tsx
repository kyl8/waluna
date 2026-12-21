import { createFileRoute } from "@tanstack/react-router";
import { MarketplaceView } from "@/features/marketplace/MarketplaceView";

type SourcePageTab = "manager" | "search" | "auth";

export const Route = createFileRoute("/sources")({
	validateSearch: (
		search: Record<string, unknown>,
	): { tab?: SourcePageTab } => {
		const tab = search.tab;
		if (tab === "manager" || tab === "search" || tab === "auth") {
			return { tab };
		}
		return {};
	},
	component: SourcesPage,
});

function SourcesPage() {
	const search = Route.useSearch();
	return (
		<MarketplaceView
			defaultTab={search.tab === "auth" ? "auth" : "installed"}
			defaultInstalledKind="sources"
			defaultSourcesView={search.tab === "search" ? "search" : "list"}
		/>
	);
}
