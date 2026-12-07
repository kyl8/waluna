import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { RouteLoadingFallback } from "@/components/layout/RouteLoadingFallback";

const DesktopHomeScreen = lazy(() =>
	import("@/features/home/components/DesktopHomeScreen").then((module) => ({
		default: module.DesktopHomeScreen,
	})),
);

export const Route = createFileRoute("/")({ component: Index });

function Index() {
	return (
		<Suspense fallback={<RouteLoadingFallback />}>
			<DesktopHomeScreen />
		</Suspense>
	);
}

export default Index;
