import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EpisodeSourceHeader } from "./EpisodeSourceHeader";

afterEach(cleanup);

describe("EpisodeSourceHeader", () => {
	it("renders the anime clear logo in place of the plain title", () => {
		render(
			<EpisodeSourceHeader
				animeTitle="O Tio de Outro Mundo"
				animeLogo="https://assets.fanart.tv/fanart/tv/1/clearlogo/tio.png"
				episodeNumber={1}
				manualQuery=""
				isFetching={false}
				resultCount={4}
				onClose={vi.fn()}
				onQueryChange={vi.fn()}
			/>,
		);

		const logo = screen.getByRole("img", { name: "O Tio de Outro Mundo" });
		expect(logo.getAttribute("src")).toBeTruthy();
		expect(screen.getByText("Episódio 1")).toBeTruthy();
		expect(
			screen.queryByRole("heading", { name: "O Tio de Outro Mundo" }),
		).toBeNull();
	});

	it("keeps the title when there is no anime logo", () => {
		render(
			<EpisodeSourceHeader
				animeTitle="O Tio de Outro Mundo"
				episodeNumber={1}
				manualQuery=""
				isFetching={false}
				onClose={vi.fn()}
				onQueryChange={vi.fn()}
			/>,
		);

		expect(
			screen.getByRole("heading", { name: "O Tio de Outro Mundo" }),
		).toBeTruthy();
	});
});
