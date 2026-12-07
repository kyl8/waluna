import { afterEach, expect, it, vi } from "vitest";
import { chapterSkipIntervals, loadEpisodeSkips } from "./episode-skips";

const ids = { malId: 23273, anilistId: 20665, episode: 1 };
const primary = {
	skipType: "op",
	episodeLength: 1377,
	interval: { startTime: 44, endTime: 135 },
};
const secondary = (duration: number) => ({
	data: {
		findShowsByExternalId: [
			{
				episodes: [
					{
						number: "1",
						baseDuration: duration,
						timestamps: [
							{ at: 46, type: { name: "Intro" } },
							{ at: 138, type: { name: "Canon" } },
							{ at: 1288, type: { name: "Credits" } },
						],
					},
				],
			},
		],
	},
});

afterEach(() => vi.unstubAllGlobals());

it("fills missing credits from Anime Skip without replacing a valid AniSkip intro", async () => {
	const fetch = vi
		.fn()
		.mockResolvedValueOnce(Response.json({ results: [primary] }))
		.mockResolvedValueOnce(Response.json(secondary(1382)));
	vi.stubGlobal("fetch", fetch);
	await expect(
		loadEpisodeSkips(ids, 1382, new AbortController().signal),
	).resolves.toEqual([
		{ kind: "op", start: 44, end: 135 },
		{ kind: "ed", start: 1288, end: 1382 },
	]);
	expect(fetch.mock.calls[0][0]).toContain("23273/1");
	expect(JSON.parse(fetch.mock.calls[1][1].body).variables).toEqual({
		id: "20665",
	});
});

it("falls back on provider failure and rejects timestamps for a different cut", async () => {
	const fetch = vi
		.fn()
		.mockRejectedValueOnce(new Error("offline"))
		.mockResolvedValueOnce(Response.json(secondary(1450)));
	vi.stubGlobal("fetch", fetch);
	await expect(
		loadEpisodeSkips(ids, 1382, new AbortController().signal),
	).resolves.toEqual([]);
	expect(fetch).toHaveBeenCalledTimes(2);
});

it("does not request Anime Skip when AniSkip covers both sections", async () => {
	const fetch = vi.fn().mockResolvedValueOnce(
		Response.json({
			results: [
				primary,
				{
					...primary,
					skipType: "ed",
					interval: { startTime: 1288, endTime: 1377 },
				},
			],
		}),
	);
	vi.stubGlobal("fetch", fetch);
	await expect(
		loadEpisodeSkips(ids, 1377, new AbortController().signal),
	).resolves.toHaveLength(2);
	expect(fetch).toHaveBeenCalledTimes(1);
});

it("retries an exact-duration miss without the provider's strict filter", async () => {
	const fetch = vi
		.fn()
		.mockResolvedValueOnce(new Response(null, { status: 404 }))
		.mockResolvedValueOnce(Response.json({ results: [primary] }));
	vi.stubGlobal("fetch", fetch);
	await expect(
		loadEpisodeSkips(
			{ malId: 457, episode: 1 },
			1384,
			new AbortController().signal,
		),
	).resolves.toEqual([{ kind: "op", start: 44, end: 135 }]);
	expect(fetch.mock.calls[0][0]).toContain("episodeLength=1384.000");
	expect(fetch.mock.calls[1][0]).toContain("episodeLength=0.000");
});

it("does not borrow Mushishi's timestamps for a substantially longer cut", async () => {
	const fetch = vi
		.fn()
		.mockResolvedValueOnce(new Response(null, { status: 404 }))
		.mockResolvedValueOnce(
			Response.json({
				results: [
					{
						skipType: "op",
						episodeLength: 1418.1666,
						interval: { startTime: 29.935, endTime: 94.017 },
					},
				],
			}),
		);
	vi.stubGlobal("fetch", fetch);
	await expect(
		loadEpisodeSkips(
			{ malId: 457, episode: 1 },
			1471,
			new AbortController().signal,
		),
	).resolves.toEqual([]);
});

it("uses explicitly labeled chapters without guessing an end for an unbounded opening", () => {
	expect(
		chapterSkipIntervals(
			[
				{ time: 100, title: "Part A" },
				{ time: 30, title: "Abertura" },
				{ time: 1390, title: "ED" },
			],
			1460,
		),
	).toEqual([
		{ kind: "op", start: 30, end: 100 },
		{ kind: "ed", start: 1390, end: 1460 },
	]);
	expect(chapterSkipIntervals([{ time: 30, title: "Opening" }], 1460)).toEqual(
		[],
	);
});
