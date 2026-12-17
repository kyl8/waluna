import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiringRelease } from "@/server/anime";
import { EpisodeCalendar } from "./EpisodeCalendar";

const NOW = new Date(2026, 7, 12, 12, 0, 0).getTime();
const mocks = vi.hoisted(() => ({
	calendarHook: vi.fn(),
	libraryHook: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
	Link: ({
		children,
		to,
		params,
		...props
	}: React.ComponentProps<"a"> & {
		to?: string;
		params?: Record<string, string>;
		search?: Record<string, unknown>;
	}) => {
		const href =
			to && params
				? Object.entries(params).reduce(
						(acc, [key, value]) => acc.replace(`$${key}`, value),
						to,
					)
				: to;
		return (
			<a href={href} {...props}>
				{children}
			</a>
		);
	},
}));
vi.mock("@/hooks/useAiringCalendar", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/hooks/useAiringCalendar")>()),
	useAiringCalendar: mocks.calendarHook,
}));
vi.mock("@/hooks/useLibrary", () => ({
	useLibraryCalendarState: mocks.libraryHook,
}));
vi.mock("../hooks/useCalendarClock", () => ({
	useCalendarClock: () => NOW,
}));

afterEach(cleanup);
beforeEach(() => {
	vi.clearAllMocks();
	mocks.calendarHook.mockReturnValue(calendarState());
	mocks.libraryHook.mockReturnValue({ data: { anime: [], history: [] } });
});

describe("EpisodeCalendar", () => {
	it("renders AniList loading, error and empty states independently", () => {
		mocks.calendarHook.mockReturnValue(calendarState({ isLoading: true }));
		const { rerender } = render(
			<EpisodeCalendar
				season="SUMMER"
				year={2026}
				viewMode="grid"
				onSeasonChange={vi.fn()}
			/>,
		);
		expect(
			document.querySelectorAll(".react-loading-skeleton").length,
		).toBeGreaterThan(0);
		expect(screen.getByText("Carregando episódios")).toBeTruthy();
		expect(document.querySelector(".waluna-content-card-grid")).toBeTruthy();

		mocks.calendarHook.mockReturnValue(
			calendarState({ isError: true, isLoading: false }),
		);
		rerender(
			<EpisodeCalendar
				season="SUMMER"
				year={2026}
				viewMode="grid"
				onSeasonChange={vi.fn()}
			/>,
		);
		expect(screen.getByText("AniList indisponível")).toBeTruthy();

		mocks.calendarHook.mockReturnValue(calendarState());
		rerender(
			<EpisodeCalendar
				season="SUMMER"
				year={2026}
				viewMode="grid"
				onSeasonChange={vi.fn()}
			/>,
		);
		expect(screen.getByText("Nenhum episódio")).toBeTruthy();
	});

	it("shows temporal states and navigates to the previous season", () => {
		mocks.calendarHook.mockReturnValue(
			calendarState({
				data: {
					ok: true,
					season: "SUMMER",
					year: 2026,
					timezone: "UTC",
					data: [
						airing("future", (NOW + 42 * 60_000) / 1000),
						airing("later", (NOW + 2 * 24 * 60 * 60_000) / 1000),
						airing("aired", (NOW - 20 * 60_000) / 1000),
					],
				},
			}),
		);
		const onSeasonChange = vi.fn();
		render(
			<EpisodeCalendar
				season="SUMMER"
				year={2026}
				viewMode="list"
				onSeasonChange={onSeasonChange}
			/>,
		);

		expect(screen.getByText("em 42 min")).toBeTruthy();
		expect(screen.queryByText("Em breve")).toBeNull();
		expect(screen.getByText("lançado há 20 min")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Season anterior" }));
		expect(onSeasonChange).toHaveBeenCalledWith({
			season: "SPRING",
			year: 2026,
		});
	});

	it("renders monthly visual calendar view and opens day modal with anime links", () => {
		const day28 = new Date(2026, 7, 28, 15, 30, 0).getTime() / 1000;
		mocks.calendarHook.mockReturnValue(
			calendarState({
				data: {
					ok: true,
					season: "SUMMER",
					year: 2026,
					timezone: "UTC",
					data: [
						{
							...airing("frieren", day28),
							animeId: 154587,
							displayTitle: "Frieren",
							episode: 12,
						},
					],
				},
			}),
		);
		const onSeasonChange = vi.fn();
		render(
			<EpisodeCalendar
				season="SUMMER"
				year={2026}
				viewMode="calendar"
				onSeasonChange={onSeasonChange}
			/>,
		);

		const day28Button = screen.getByRole("button", {
			name: "Dia 28, 1 episódio",
		});
		fireEvent.click(day28Button);

		const dialog = screen.getByRole("dialog");
		expect(dialog).toBeTruthy();
		const link = screen.getByRole("link", { name: /Frieren/i });
		expect(link).toBeTruthy();

		// Stepping from August -> September stays in SUMMER, then -> October switches to FALL
		fireEvent.click(screen.getByRole("button", { name: "Próximo mês" }));
		expect(onSeasonChange).not.toHaveBeenCalled();
		fireEvent.click(screen.getByRole("button", { name: "Próximo mês" }));
		expect(onSeasonChange).toHaveBeenCalledWith({
			season: "FALL",
			year: 2026,
		});
	});
});

function calendarState(overrides: Record<string, unknown> = {}) {
	return {
		data: undefined,
		isLoading: false,
		isError: false,
		refetch: vi.fn(),
		...overrides,
	};
}

function airing(id: string, airingAt: number): AiringRelease {
	return {
		id,
		animeId: Number(id === "future" ? 1 : 2),
		title: { romaji: id },
		displayTitle: id,
		episode: 7,
		airingAt,
		timeUntilAiring: 0,
	};
}
