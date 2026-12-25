import { createFileRoute } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { usePlayerSession } from "@/features/watch/context/player-session-store";
import {
	parseEnum,
	parseOptionalNumber,
	parseOptionalString,
	stringifySearchValue,
} from "@/lib/search-params";

const WATCH_TYPES = ["anime", "torrent"] as const;
const STREAM_MODES = ["hls", "direct"] as const;

type WatchSearch = {
	type?: (typeof WATCH_TYPES)[number];
	name?: string;
	fileName?: string;
	streamMode?: (typeof STREAM_MODES)[number];
	animeId?: string;
	animeTitle?: string;
	animeRomajiTitle?: string;
	aliases?: string;
	source?: string;
	infoSource?: string;
	sourceEpisode?: string;
	ep?: number;
	fileIndex?: number;
	operationId?: string;
};

function validateWatchSearch(search: Record<string, unknown>): WatchSearch {
	return {
		type: parseEnum(search.type, WATCH_TYPES),
		name: parseOptionalString(search.name),
		fileName: parseOptionalString(search.fileName),
		streamMode: parseEnum(search.streamMode, STREAM_MODES),
		// Some desktop callers use typed `navigate` and pass these values before
		// TanStack serializes the URL. Normalize them here instead of letting the
		// whole watch route fall into ErrorView on an otherwise valid episode.
		animeId: stringifySearchValue(search.animeId),
		animeTitle: parseOptionalString(search.animeTitle),
		animeRomajiTitle: parseOptionalString(search.animeRomajiTitle),
		aliases: parseOptionalString(search.aliases),
		source: parseOptionalString(search.source),
		infoSource: parseOptionalString(search.infoSource),
		sourceEpisode: stringifySearchValue(search.sourceEpisode),
		ep: parseOptionalNumber(search.ep),
		fileIndex: parseOptionalNumber(search.fileIndex),
		operationId: parseOptionalString(search.operationId, 128),
	};
}

export const Route = createFileRoute("/watch/$id")({
	validateSearch: validateWatchSearch,
	component: WatchPage,
});

function WatchPage() {
	const { id } = Route.useParams();
	const search = Route.useSearch();
	const session = usePlayerSession();
	const activateWatchRoute = session?.activateWatchRoute;
	const hasSession = Boolean(session?.session);
	const isClosing = Boolean(session?.isClosing);
	const searchKey = JSON.stringify(search);
	const lastActivatedKeyRef = useRef<string | null>(null);

	useEffect(() => {
		if (!activateWatchRoute || isClosing) return;
		const key = `${id}:${searchKey}`;
		if (lastActivatedKeyRef.current === key) return;
		lastActivatedKeyRef.current = key;
		activateWatchRoute(id, search);
	}, [activateWatchRoute, id, isClosing, search, searchKey]);

	if (hasSession || isClosing) {
		return null;
	}

	return (
		<div className="fixed inset-0 z-[190] flex items-center justify-center bg-zinc-950">
			<Loader2 className="size-6 animate-spin text-zinc-400" />
		</div>
	);
}
