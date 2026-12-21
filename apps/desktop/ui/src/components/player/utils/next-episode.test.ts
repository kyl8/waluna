import { describe, expect, it } from "vitest";
import type { Episode } from "../player-types";
import {
	formatUpNextRemaining,
	resolveNextEpisode,
	shouldShowUpNextCard,
} from "./next-episode";

const ep = (number: number, filler = false): Episode => ({
	id: `ep-${number}`,
	number,
	title: `Episódio ${number}`,
	filler,
});

describe("resolveNextEpisode", () => {
	it("returns the immediate next episode by default", () => {
		const list = [ep(1), ep(2, true), ep(3)];
		expect(resolveNextEpisode(list, list[0])).toEqual({
			episode: list[1],
			index: 1,
			skippedFillers: 0,
		});
	});

	it("skips a single filler episode when skipFillers is enabled", () => {
		const list = [ep(1), ep(2, true), ep(3)];
		expect(resolveNextEpisode(list, list[0], { skipFillers: true })).toEqual({
			episode: list[2],
			index: 2,
			skippedFillers: 1,
		});
	});

	it("skips multiple consecutive fillers when skipFillers is enabled", () => {
		const list = [ep(1), ep(2, true), ep(3, true), ep(4, true), ep(5)];
		expect(resolveNextEpisode(list, 0, { skipFillers: true })).toEqual({
			episode: list[4],
			index: 4,
			skippedFillers: 3,
		});
	});

	it("returns null at the end of the list", () => {
		const list = [ep(1), ep(2)];
		expect(resolveNextEpisode(list, list[1], { skipFillers: true })).toBeNull();
	});

	it("returns null when only fillers remain and skipFillers is enabled", () => {
		const list = [ep(1), ep(2, true), ep(3, true)];
		expect(resolveNextEpisode(list, list[0], { skipFillers: true })).toBeNull();
	});

	it("shows the up-next card during the outro window or ED start before ending", () => {
		expect(
			shouldShowUpNextCard({ time: 600, duration: 1420, ended: false }),
		).toBe(false);
		expect(
			shouldShowUpNextCard({ time: 1335, duration: 1420, ended: false }),
		).toBe(true);
		expect(
			shouldShowUpNextCard({
				time: 1290,
				duration: 1420,
				ended: false,
				endingStart: 1280,
			}),
		).toBe(true);
		expect(
			shouldShowUpNextCard({ time: 0, duration: 1420, ended: true }),
		).toBe(true);
		expect(formatUpNextRemaining(85)).toBe("1:25");
		expect(formatUpNextRemaining(9.2)).toBe("10s");
	});
});
