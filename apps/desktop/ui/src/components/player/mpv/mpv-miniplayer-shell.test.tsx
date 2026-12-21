import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	CompactSeekBar,
	CompactVolumeControl,
	MpvMiniplayerShell,
} from "./mpv-miniplayer-shell";

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

describe("MpvMiniplayerShell interactive controls", () => {
	it("seeks on pointer click and drag on CompactSeekBar", () => {
		const onSeek = vi.fn();
		render(
			<CompactSeekBar currentTime={30} duration={120} onSeek={onSeek} />,
		);

		const slider = screen.getByRole("slider", { name: "Buscar no vídeo" });
		vi.spyOn(slider, "getBoundingClientRect").mockReturnValue({
			left: 0,
			top: 0,
			right: 200,
			bottom: 14,
			width: 200,
			height: 14,
			x: 0,
			y: 0,
			toJSON: () => ({}),
		});

		fireEvent.pointerDown(slider, { button: 0, pointerId: 1, clientX: 100 });
		expect(onSeek).toHaveBeenCalledWith(60);

		fireEvent.pointerMove(slider, { pointerId: 1, clientX: 150 });
		expect(onSeek).toHaveBeenCalledWith(90);

		fireEvent.pointerUp(slider, { pointerId: 1, clientX: 150 });
		expect(onSeek).toHaveBeenLastCalledWith(90);
	});

	it("toggles mute and adjusts volume via CompactVolumeControl", () => {
		const onMutedChange = vi.fn();
		const onVolumeChange = vi.fn();
		render(
			<CompactVolumeControl
				muted={false}
				volume={0.8}
				onMutedChange={onMutedChange}
				onVolumeChange={onVolumeChange}
			/>,
		);

		fireEvent.click(screen.getByRole("button", { name: "Silenciar" }));
		expect(onMutedChange).toHaveBeenCalledWith(true);

		const slider = screen.getByRole("slider", { name: "Volume" });
		vi.spyOn(slider, "getBoundingClientRect").mockReturnValue({
			left: 0,
			top: 0,
			right: 100,
			bottom: 16,
			width: 100,
			height: 16,
			x: 0,
			y: 0,
			toJSON: () => ({}),
		});

		fireEvent.pointerDown(slider, { button: 0, pointerId: 2, clientX: 35 });
		expect(onVolumeChange).toHaveBeenCalledWith(0.35);
	});

	it("resizes the miniplayer from the bottom-right handle", () => {
		render(
			<MpvMiniplayerShell
				title="Goblin Slayer"
				episodeTitle="Episódio 1"
				paused={false}
				currentTime={120}
				duration={1400}
				muted={false}
				volume={0.75}
				hasNext
				isWidMode={false}
				isTauriDesktop={false}
				videoContent={<div />}
				onTogglePlay={vi.fn()}
				onSeek={vi.fn()}
				onMutedChange={vi.fn()}
				onVolumeChange={vi.fn()}
				onExpand={vi.fn()}
				onClose={vi.fn()}
			/>,
		);

		const mini = screen.getByRole("region", { name: "Miniplayer" });
		const beforeWidth = Number.parseFloat(mini.style.width);
		const handle = screen.getByRole("button", {
			name: "Redimensionar miniplayer",
		});

		fireEvent.pointerDown(handle, {
			button: 0,
			pointerId: 3,
			clientX: 400,
			clientY: 300,
		});
		fireEvent.pointerMove(window, {
			pointerId: 3,
			clientX: 520,
			clientY: 340,
		});
		fireEvent.pointerUp(window, {
			pointerId: 3,
			clientX: 520,
			clientY: 340,
		});

		const afterWidth = Number.parseFloat(mini.style.width);
		expect(afterWidth).toBeGreaterThan(beforeWidth);
	});
});
