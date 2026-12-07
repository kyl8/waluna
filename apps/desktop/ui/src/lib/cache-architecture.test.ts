import { describe, expect, it } from "vitest";
import {
	loadExternalResult,
	saveExternalResult,
} from "@/content-sources/navigation";
import type { SearchResult } from "@/content-sources/types";

describe("frontend cache architecture", () => {
	it("keeps external navigation payloads one-shot and in memory", () => {
		const result = {
			id: "episode-1",
			title: "Anime",
			sourceId: "source",
			sourceName: "Source",
			type: "anime",
			isExternal: true,
		} satisfies SearchResult;

		saveExternalResult(result);
		expect(loadExternalResult(result.sourceId, result.id)).toEqual(result);
		expect(loadExternalResult(result.sourceId, result.id)).toBeNull();
	});
});
