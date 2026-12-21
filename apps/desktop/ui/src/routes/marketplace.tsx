import { createFileRoute } from "@tanstack/react-router";
import { MarketplaceView } from "@/features/marketplace/MarketplaceView";

export const Route = createFileRoute("/marketplace")({
	component: MarketplacePage,
});

function MarketplacePage() {
	return <MarketplaceView defaultTab="catalog" />;
}
