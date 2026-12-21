import { createFileRoute } from "@tanstack/react-router";
import { MarketplaceView } from "@/features/marketplace/MarketplaceView";

export const Route = createFileRoute("/plugins")({
	component: PluginsPage,
});

function PluginsPage() {
	return <MarketplaceView defaultTab="installed" />;
}
