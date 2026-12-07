import { QueryClient } from "@tanstack/react-query";
import { createRouter as createTanStackRouter } from "@tanstack/react-router";
import { RouteLoadingFallback } from "@/components/layout/RouteLoadingFallback";
import { routeTree } from "./routeTree.gen";

function RoutePendingScreen() {
	return <RouteLoadingFallback />;
}

export function getRouter() {
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: {
				staleTime: 1000 * 60,
				gcTime: 1000 * 60 * 10,
				refetchOnMount: true,
				refetchOnWindowFocus: false,
				refetchOnReconnect: true,
				retry: 1,
			},
		},
	});

	const router = createTanStackRouter({
		routeTree,
		context: {
			queryClient,
		},
		defaultPreload: "intent",
		defaultPreloadDelay: 300,
		defaultPendingMs: 0,
		defaultPendingMinMs: 0,
		defaultPendingComponent: RoutePendingScreen,
		scrollRestoration: true,
	});

	return router;
}

declare module "@tanstack/react-router" {
	interface Register {
		router: ReturnType<typeof getRouter>;
	}
}
