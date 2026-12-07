import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CalendarTabs } from "./CalendarTabs";

afterEach(cleanup);

describe("CalendarTabs", () => {
	it("switches independently between Releases and Episodes", () => {
		const onTabChange = vi.fn();
		render(
			<CalendarTabs
				activeTab="releases"
				viewMode="grid"
				onTabChange={onTabChange}
				onViewModeChange={vi.fn()}
			/>,
		);

		expect(
			screen
				.getByRole("button", { name: "Releases" })
				.getAttribute("aria-pressed"),
		).toBe("true");
		fireEvent.click(screen.getByRole("button", { name: "Episódios" }));
		expect(onTabChange).toHaveBeenCalledWith("episodes");
	});

	it("reuses the shared library grid/list control", () => {
		const onViewModeChange = vi.fn();
		render(
			<CalendarTabs
				activeTab="episodes"
				viewMode="grid"
				onTabChange={vi.fn()}
				onViewModeChange={onViewModeChange}
			/>,
		);

		fireEvent.click(screen.getByRole("button", { name: "Modo Lista" }));
		expect(onViewModeChange).toHaveBeenCalledWith("list");
	});
});
