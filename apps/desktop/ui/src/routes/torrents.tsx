import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

const TorrentWorkspace = lazy(() =>
	import("@/components/torrent/torrent-workspace").then((module) => ({
		default: module.TorrentWorkspace,
	})),
);

export const Route = createFileRoute("/torrents")({ component: TorrentsPage });

function TorrentsPage() {
	return (
		<div className="min-h-dvh bg-zinc-950 pb-[calc(6rem+env(safe-area-inset-bottom))] text-zinc-100 sm:pb-8">
			<div className="waluna-page-gutter mx-auto flex w-full max-w-[1920px] flex-1 flex-col gap-4 pt-4 sm:gap-6 sm:pt-8">
				<header>
					<h1 className="text-[22px] font-bold tracking-tight sm:text-2xl">
						Torrents
					</h1>
				</header>

				<Suspense fallback={<div className="min-h-40" aria-busy="true" />}>
					<TorrentWorkspace />
				</Suspense>
			</div>
		</div>
	);
}
