import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StreamingEpisodeToolbar } from "./StreamingEpisodeToolbar";

describe("StreamingEpisodeToolbar", () => {
	afterEach(() => {
		cleanup();
	});

	it("renders season tabs when multiple seasons are present and selects one", () => {
		const onSelectSeason = vi.fn();
		render(
			<StreamingEpisodeToolbar
				folderCount={0}
				episodeCount={12}
				seasons={[1, 2]}
				selectedSeason={1}
				onSelectSeason={onSelectSeason}
				onChangeMatch={vi.fn()}
				onRemoveMatch={vi.fn()}
			/>,
		);

		const tabs = screen.getAllByRole("tab");
		expect(tabs).toHaveLength(2);
		expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
		expect(tabs[1]?.getAttribute("aria-selected")).toBe("false");

		fireEvent.click(screen.getByRole("tab", { name: "Temporada 2" }));
		expect(onSelectSeason).toHaveBeenCalledWith(2);
	});
});
