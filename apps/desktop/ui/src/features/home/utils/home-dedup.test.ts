import { describe, expect, it } from "vitest";
import {
	createExclusionSets,
	filterUniqueHomeItems,
	normalizeHomeTitleKey,
} from "./home-dedup";

describe("home-dedup", () => {
	it("normalizes diacritics and punctuation across title variants", () => {
		expect(normalizeHomeTitleKey("Doraemon (2005)")).toBe("doraemon 2005");
		expect(normalizeHomeTitleKey("Pokémon: A Série!")).toBe("pokemon a serie");
	});

	it("excludes duplicate ids and normalized titles across and within rows", () => {
		const existing = [
			{ id: "101", title: "Pokémon" },
			{ id: "102", title: "Doraemon", titles: { display: "Doraemon" } },
		];
		const { ids, titles } = createExclusionSets(existing);

		const candidates = [
			{ id: "101", title: "Pokémon" },
			{ id: "999", title: "Doraemon" },
			{ id: "201", title: "Frieren: Beyond Journey's End" },
			{ id: "201", title: "Frieren Duplicate Id" },
			{ id: "202", title: "Dungeon Meshi" },
			{ id: "203", title: "dùngeon meshi" },
		];

		expect(filterUniqueHomeItems(candidates, ids, titles, 10)).toEqual([
			{ id: "201", title: "Frieren: Beyond Journey's End" },
			{ id: "202", title: "Dungeon Meshi" },
		]);
	});
});
