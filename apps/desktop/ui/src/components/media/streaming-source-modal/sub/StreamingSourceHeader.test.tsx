import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StreamingSourceHeader } from "./StreamingSourceHeader";

afterEach(cleanup);

describe("StreamingSourceHeader", () => {
	it("renders the anime clear logo in place of the plain title", () => {
		render(
			<StreamingSourceHeader
				animeTitle="O Tio de Outro Mundo"
				animeLogo="https://assets.fanart.tv/fanart/tv/1/clearlogo/tio.png"
				episodeNumber={1}
				onClose={vi.fn()}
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
			<StreamingSourceHeader
				animeTitle="O Tio de Outro Mundo"
				episodeNumber={1}
				onClose={vi.fn()}
			/>,
		);

		expect(
			screen.getByRole("heading", { name: "O Tio de Outro Mundo" }),
		).toBeTruthy();
	});
});
