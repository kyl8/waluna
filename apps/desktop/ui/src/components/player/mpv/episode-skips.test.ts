import { afterEach, expect, it, vi } from "vitest";
import {
	chapterSkipIntervals,
	loadEpisodeSkips,
	sourceStreamSkipInterval,
} from "./episode-skips";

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
	expect(
		chapterSkipIntervals(
			[
				{ time: 0, title: "Prologue" },
				{ time: 92, title: "OP 1 - Idol" },
				{ time: 182, title: "Part A" },
				{ time: 1310, title: "Ending Theme" },
				{ time: 1400, title: "Preview" },
			],
			1440,
		),
	).toEqual([
		{ kind: "op", start: 92, end: 182 },
		{ kind: "ed", start: 1310, end: 1400 },
	]);
	expect(
		chapterSkipIntervals(
			[
				{ time: 60, title: "オープニング" },
				{ time: 150, title: "本編" },
				{ time: 1320, title: "エンディング" },
			],
			1410,
		),
	).toEqual([
		{ kind: "op", start: 60, end: 150 },
		{ kind: "ed", start: 1320, end: 1410 },
	]);
});

it("resolves AniList and MAL IDs by title when catalog metadata is from TMDB", async () => {
	const fetch = vi
		.fn()
		.mockResolvedValueOnce(
			Response.json({
				data: { Media: { id: 154587, idMal: 52991 } },
			}),
		)
		.mockResolvedValueOnce(
			Response.json({
				results: [
					{
						skipType: "op",
						episodeLength: 1420,
						interval: { startTime: 85, endTime: 175 },
					},
				],
			}),
		);
	vi.stubGlobal("fetch", fetch);
	await expect(
		loadEpisodeSkips(
			{
				anilistId: 209867,
				episode: 1,
				title: "Frieren: Beyond Journey's End",
				infoSource: "tmdb",
			},
			1420,
			new AbortController().signal,
		),
	).resolves.toEqual([{ kind: "op", start: 85, end: 175 }]);
	expect(fetch.mock.calls[0][0]).toBe("https://graphql.anilist.co");
	expect(fetch.mock.calls[1][0]).toContain("/52991/1?");
});

it("picks the closest-duration Anime Skip entry when multiple cuts match", async () => {
	const fetch = vi.fn().mockResolvedValueOnce(
		Response.json({
			data: {
				findShowsByExternalId: [
					{
						episodes: [
							{
								number: "1",
								baseDuration: 1410,
								timestamps: [
									{ at: 20, type: { name: "Intro" } },
									{ at: 110, type: { name: "Canon" } },
								],
							},
							{
								number: "1",
								baseDuration: 1421,
								timestamps: [
									{ at: 85, type: { name: "Intro" } },
									{ at: 175, type: { name: "Canon" } },
								],
							},
						],
					},
				],
			},
		}),
	);
	vi.stubGlobal("fetch", fetch);
	await expect(
		loadEpisodeSkips(
			{ anilistId: 212888, malId: undefined, episode: 1 },
			1420,
			new AbortController().signal,
		),
	).resolves.toEqual([]);
	// Now verify direct Anime Skip multi-match when MAL lookup resolves nothing and closest baseDuration (1421 vs 1420) wins:
	const fetch2 = vi
		.fn()
		.mockResolvedValueOnce(Response.json({ data: { Media: null } }))
		.mockResolvedValueOnce(
			Response.json({
				data: {
					findShowsByExternalId: [
						{
							episodes: [
								{
									number: "1",
									baseDuration: 1410,
									timestamps: [
										{ at: 20, type: { name: "Intro" } },
										{ at: 110, type: { name: "Canon" } },
									],
								},
								{
									number: "1",
									baseDuration: 1421,
									timestamps: [
										{ at: 85, type: { name: "Intro" } },
										{ at: 175, type: { name: "Canon" } },
									],
								},
							],
						},
					],
				},
			}),
		);
	vi.stubGlobal("fetch", fetch2);
	await expect(
		loadEpisodeSkips(
			{ anilistId: 999999, episode: 1 },
			1420,
			new AbortController().signal,
		),
	).resolves.toEqual([{ kind: "op", start: 85, end: 175 }]);
});

it("extracts opening skip intervals provided by source stream chapters", () => {
	expect(
		sourceStreamSkipInterval([
			{
				raw: {
					chapters: [
						{ start: 88, end: 178, title: "Opening" },
						{ start: 1320, end: 1410, title: "Ending" },
					],
				},
			},
		]),
	).toEqual({ start: 88, end: 178 });
});
