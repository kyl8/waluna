import type { SearchResult } from "./types";

const pendingResults = new Map<string, SearchResult>();
const key = (sourceId: string, id: string) => `${sourceId}:${id}`;

export const saveExternalResult = (result: SearchResult) => {
	pendingResults.set(key(result.sourceId, result.id), result);
};

export function loadExternalResult(
	sourceId: string,
	id: string,
): SearchResult | null {
	const resultKey = key(sourceId, id);
	const value = pendingResults.get(resultKey) ?? null;
	pendingResults.delete(resultKey);
	return value;
}
