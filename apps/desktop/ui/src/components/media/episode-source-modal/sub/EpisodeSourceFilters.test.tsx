import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { EpisodeSourceFilters } from "./EpisodeSourceFilters";

describe("EpisodeSourceFilters", () => {
	const originalLang = document.documentElement.lang;
	beforeAll(() => {
		HTMLElement.prototype.scrollIntoView = () => {};
	});
	afterEach(() => {
		document.documentElement.lang = originalLang;
	});

	it("opens and changes video type and codec filters", async () => {
		document.documentElement.lang = "en-US";
		const onVideoTypeChange = vi.fn();
		const onVideoCodecChange = vi.fn();
		render(
			<EpisodeSourceFilters
				episodeInput="1"
				videoTypeFilter="all"
				videoCodecFilter="all"
				isFetching={false}
				onEpisodeChange={vi.fn()}
				onVideoTypeChange={onVideoTypeChange}
				onVideoCodecChange={onVideoCodecChange}
			/>,
		);

		fireEvent.keyDown(screen.getByRole("combobox", { name: "Type" }), {
			key: "Enter",
		});
		fireEvent.click(await screen.findByRole("option", { name: "WEB-DL" }));
		expect(onVideoTypeChange).toHaveBeenCalledWith("9");

		fireEvent.keyDown(screen.getByRole("combobox", { name: "Video codec" }), {
			key: "Enter",
		});
		fireEvent.click(await screen.findByRole("option", { name: "H.265" }));
		expect(onVideoCodecChange).toHaveBeenCalledWith("2");
	});
});
