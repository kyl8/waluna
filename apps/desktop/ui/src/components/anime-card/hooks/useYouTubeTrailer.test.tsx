import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useYouTubeTrailer } from "./useYouTubeTrailer";

afterEach(cleanup);

describe("useYouTubeTrailer volume", () => {
	it("controls YouTube volume and restores the last audible value", () => {
		const postMessage = vi.fn();
		const { result } = renderHook(() => useYouTubeTrailer("trailer-id"));
		result.current.iframeRef.current = {
			contentWindow: { postMessage },
		} as unknown as HTMLIFrameElement;

		act(() => result.current.setVolume(72));
		expect(result.current.volume).toBe(72);
		expect(result.current.muted).toBe(false);

		act(() => result.current.setVolume(0));
		expect(result.current.volume).toBe(0);
		expect(result.current.muted).toBe(true);

		act(() => result.current.toggleMute());
		expect(result.current.volume).toBe(72);
		expect(result.current.muted).toBe(false);

		const commands = postMessage.mock.calls.map(([message]) =>
			JSON.parse(message),
		);
		expect(commands).toContainEqual({
			event: "command",
			func: "setVolume",
			args: [72],
		});
		expect(commands).toContainEqual({
			event: "command",
			func: "mute",
			args: [],
		});
		expect(commands.at(-2)).toEqual({
			event: "command",
			func: "unMute",
			args: [],
		});
	});

	it("marks the trailer loaded when initialDelivery already reports playing state", () => {
		const { result } = renderHook(() => useYouTubeTrailer("trailer-id"));
		expect(result.current.loaded).toBe(false);

		act(() => {
			window.dispatchEvent(
				new MessageEvent("message", {
					origin: "https://www.youtube-nocookie.com",
					data: JSON.stringify({
						event: "initialDelivery",
						info: {
							playerState: 1,
							videoData: { isPlayable: true },
						},
					}),
				}),
			);
		});

		expect(result.current.loaded).toBe(true);
		expect(result.current.playbackState).toBe("playing");
	});
});
