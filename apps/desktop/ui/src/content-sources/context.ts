import type {
	EpisodePayload,
	InfoPayload,
	SearchResult,
	SourceContext,
} from "./types";

const required = (value: string | undefined, field: string) => {
	if (!value?.trim())
		throw new Error(`Content source did not provide ${field}`);
	return value;
};

/** Renderer-only formatting helpers. Networking and source caches live in Rust. */
export const contentSourceContext: SourceContext = {
	logger: console,
	normalize: {
		searchResult(data): SearchResult {
			return {
				type: "anime",
				isExternal: true,
				...data,
				id: required(data.id, "id"),
				title: required(data.title, "title"),
				sourceId: required(data.sourceId, "sourceId"),
				sourceName: required(data.sourceName, "sourceName"),
			};
		},
		info(data): InfoPayload {
			return {
				type: "anime",
				isExternal: true,
				...data,
				id: required(data.id, "id"),
				title: required(data.title, "title"),
				sourceId: required(data.sourceId, "sourceId"),
				sourceName: required(data.sourceName, "sourceName"),
			};
		},
		episode(data): EpisodePayload {
			return {
				...data,
				id: required(data.id, "episode id"),
				number: Number(data.number || 0),
				sourceId: required(data.sourceId, "sourceId"),
			};
		},
	},
};
