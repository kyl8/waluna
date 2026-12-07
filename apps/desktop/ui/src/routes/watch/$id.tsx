import { createFileRoute } from "@tanstack/react-router";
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
});
