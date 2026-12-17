import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CalendarTabs } from "./CalendarTabs";

afterEach(cleanup);

describe("CalendarTabs", () => {
	it("places Episodes before Releases and switches cleanly", () => {
		const onTabChange = vi.fn();
		render(
			<CalendarTabs
				activeTab="episodes"
				viewMode="grid"
				onTabChange={onTabChange}
				onViewModeChange={vi.fn()}
			/>,
		);

		const episodesBtn = screen.getByRole("button", { name: "Episódios" });
		const releasesBtn = screen.getByRole("button", { name: "Releases" });
		expect(
			episodesBtn.compareDocumentPosition(releasesBtn) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
		expect(episodesBtn.getAttribute("aria-pressed")).toBe("true");

		fireEvent.click(releasesBtn);
		expect(onTabChange).toHaveBeenCalledWith("releases");
	});

	it("switches between grid, list, and monthly calendar view modes", () => {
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

		fireEvent.click(screen.getByRole("button", { name: "Modo Calendário" }));
		expect(onViewModeChange).toHaveBeenCalledWith("calendar");
	});
});
