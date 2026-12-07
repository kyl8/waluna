import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./mpv/mpv-player", () => ({
	MpvPlayer: () => <div data-testid="mpv-player" />,
}));

import { AnimePlayer } from "./videoplayer";

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("AnimePlayer", () => {
	it("always renders the native desktop libmpv player", async () => {
		render(<AnimePlayer src="http://127.0.0.1:8080/stream" />);
		expect(await screen.findByTestId("mpv-player")).toBeTruthy();
	});
});
