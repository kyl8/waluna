import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useState } from "react";

const TorrentWorkspace = lazy(() =>
	import("@/components/torrent/torrent-workspace").then((module) => ({
		default: module.TorrentWorkspace,
	})),
);

const MagnetModal = lazy(() =>
	import("@/components/torrent/magnet-modal").then((module) => ({
		default: module.MagnetModal,
	})),
);

export const Route = createFileRoute("/torrents")({ component: TorrentsPage });

function TorrentsPage() {
	const [magnetOpen, setMagnetOpen] = useState(false);

	return (
		<div className="flex min-h-[calc(100dvh-var(--waluna-nav-space,5rem))] flex-col justify-center bg-zinc-950 pb-6 pt-12 text-zinc-100">
			<div className="waluna-page-gutter mx-auto flex w-full max-w-[920px] flex-col gap-6">
				<Suspense fallback={<div className="min-h-40" aria-busy="true" />}>
					<TorrentWorkspace onOpenMagnet={() => setMagnetOpen(true)} />
				</Suspense>
			</div>

			{magnetOpen && (
				<Suspense fallback={null}>
					<MagnetModal open onOpenChange={setMagnetOpen} />
				</Suspense>
			)}
		</div>
	);
}
