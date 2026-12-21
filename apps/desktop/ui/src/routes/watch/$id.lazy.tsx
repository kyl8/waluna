import { createLazyFileRoute } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useEffect } from "react";
import { usePlayerSession } from "@/features/watch/context/player-session-store";

export const Route = createLazyFileRoute("/watch/$id")({
	component: WatchPage,
});

function WatchPage() {
	const { id } = Route.useParams();
	const search = Route.useSearch();
	const session = usePlayerSession();
	const activateWatchRoute = session?.activateWatchRoute;
	const hasSession = Boolean(session?.session);
	const isClosing = Boolean(session?.isClosing);

	useEffect(() => {
		if (!activateWatchRoute || isClosing) return;
		activateWatchRoute(id, search);
	}, [activateWatchRoute, hasSession, id, isClosing, search]);

	if (hasSession || isClosing) {
		return null;
	}

	return (
		<div className="fixed inset-0 z-[190] flex items-center justify-center bg-zinc-950">
			<Loader2 className="size-6 animate-spin text-zinc-400" />
		</div>
	);
}
