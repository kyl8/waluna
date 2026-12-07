import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
	afterAll,
	afterEach,
	beforeAll,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { TrailerVolumeControl } from "./TrailerVolumeControl";

beforeAll(() => {
	vi.stubGlobal(
		"ResizeObserver",
		class ResizeObserver {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
	);
});

afterAll(() => vi.unstubAllGlobals());
afterEach(cleanup);

describe("TrailerVolumeControl", () => {
	it("changes volume and preserves the mute action", () => {
		const onToggleMute = vi.fn();
		const onVolumeChange = vi.fn();
		render(
			<TrailerVolumeControl
				muted={false}
				volume={50}
				title="Anime localizado"
				onToggleMute={onToggleMute}
				onVolumeChange={onVolumeChange}
			/>,
		);

		fireEvent.keyDown(
			screen.getByRole("slider", {
				name: "Volume do trailer de Anime localizado",
			}),
			{ key: "ArrowRight" },
		);
		fireEvent.click(
			screen.getByRole("button", { name: "Mutar trailer de Anime localizado" }),
		);

		expect(onVolumeChange).toHaveBeenCalledWith(51);
		expect(onToggleMute).toHaveBeenCalledOnce();
	});

	it("shows zero on the slider while muted", () => {
		render(
			<TrailerVolumeControl
				muted
				volume={65}
				title="Anime localizado"
				onToggleMute={vi.fn()}
				onVolumeChange={vi.fn()}
			/>,
		);

		expect(
			screen
				.getByRole("slider", {
					name: "Volume do trailer de Anime localizado",
				})
				.getAttribute("aria-valuenow"),
		).toBe("0");
	});
});
