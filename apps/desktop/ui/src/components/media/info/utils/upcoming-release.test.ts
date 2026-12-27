import { describe, expect, it } from "vitest";
import { resolveUpcomingRelease } from "./upcoming-release";

const NOW = new Date(2026, 11, 27); // 27 Dec 2026

describe("resolveUpcomingRelease", () => {
	it("detects future season + year without repeating the date in description", () => {
		const res = resolveUpcomingRelease(
			{
				status: "NOT_YET_RELEASED",
				season: "SPRING",
				year: 2027,
			},
			NOW,
		);
		expect(res).toEqual({
			title: "Este anime ainda não lançou",
			description: "Estreia prevista",
			scheduleLabel: "Primavera de 2027",
			countdownLabel: null,
		});
	});

	it("formats exact release date and countdown when within 180 days without date redundancy", () => {
		const res = resolveUpcomingRelease(
			{
				status: "NOT_YET_RELEASED",
				startDateParts: { year: 2027, month: 1, day: 10 },
				year: 2027,
			},
			NOW,
		);
		expect(res).toEqual({
			title: "Este anime ainda não lançou",
			description: "Estreia prevista",
			scheduleLabel: "10 de janeiro de 2027",
			countdownLabel: "Em 14 dias",
		});
	});

	it("handles year-only upcoming schedule", () => {
		const res = resolveUpcomingRelease(
			{
				status: "Unknown",
				year: 2028,
			},
			NOW,
		);
		expect(res?.scheduleLabel).toBe("2028");
		expect(res?.description).toBe("Estreia prevista");
	});

	it("handles NOT_YET_RELEASED without announced date", () => {
		const res = resolveUpcomingRelease(
			{
				status: "NOT_YET_RELEASED",
				year: "?",
			},
			NOW,
		);
		expect(res?.scheduleLabel).toBeNull();
		expect(res?.description).toBe("A data de estreia ainda não foi anunciada.");
	});

	it("localizes upcoming notice for en-US", () => {
		const res = resolveUpcomingRelease(
			{
				status: "NOT_YET_RELEASED",
				startDateParts: { year: 2027, month: 4, day: 3 },
				year: 2027,
			},
			NOW,
			"en-US",
		);
		expect(res).toEqual({
			title: "This anime hasn't aired yet",
			description: "Expected premiere",
			scheduleLabel: "April 3, 2027",
			countdownLabel: "In 97 days",
		});
	});

	it("returns null for already released anime", () => {
		const res = resolveUpcomingRelease(
			{
				status: "FINISHED",
				startDateParts: { year: 2023, month: 9, day: 29 },
				season: "FALL",
				year: 2023,
			},
			NOW,
		);
		expect(res).toBeNull();
	});
});
