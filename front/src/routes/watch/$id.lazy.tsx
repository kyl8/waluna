import { createLazyFileRoute } from "@tanstack/react-router";
import { WatchScreen } from "@/features/watch/components/watch-screen";

export const Route = createLazyFileRoute("/watch/$id")({
	component: WatchPage,
});

function WatchPage() {
	const { id } = Route.useParams();
	const search = Route.useSearch();
	return <WatchScreen routeId={id} search={search} />;
}
