import { describe, expect, it } from "vitest";
import { resolveUpcomingRelease } from "./upcoming-release";

const NOW = new Date(2026, 11, 27); // 27 Dec 2026

describe("resolveUpcomingRelease", () => {
	it("detects future season + year (e.g. Kagurabachi Primavera 2027)", () => {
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
			description: "Programado para Primavera de 2027.",
			scheduleLabel: "Primavera de 2027",
			countdownLabel: null,
		});
	});

	it("formats exact release date and countdown when within 180 days", () => {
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
			description: "Estreia prevista para 10 de janeiro de 2027.",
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
		expect(res?.description).toBe("Programado para 2028.");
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
