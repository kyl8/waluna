import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useWatchResume } from "./use-watch-resume";

vi.mock("@/hooks/useLibrary", () => ({
	useLibraryAnime: () => ({
		isFetched: true,
		data: {
			progress: {
				currentEpisode: 1,
				currentTime: 136,
				duration: 1382,
				completed: false,
			},
		},
	}),
	useSaveLibraryProgress: () => ({ mutate: vi.fn() }),
}));

const args = {
	canUseResumeLibrary: true,
	currentEpisodeNumber: 1,
	durationOverride: null,
	playerEpisodesCount: 12,
	sourceAnimeId: "20665",
};

afterEach(() => vi.unstubAllGlobals());

it("waits for a desktop resume choice before passing the saved time", () => {
	vi.stubGlobal("__WALUNA_DESKTOP", true);
	const { result, rerender } = renderHook(useWatchResume, {
		initialProps: args,
	});
	expect(result.current.resumePrompt?.timeLabel).toBe("2:16");
	expect(result.current.playbackBlockedByResume).toBe(true);
	expect(result.current.initialTimeSeconds).toBeNull();
	act(() => result.current.resumePrompt?.onResume());
	expect(result.current.initialTimeSeconds).toBe(136);
	expect(result.current.playbackBlockedByResume).toBe(false);
	expect(result.current.resumePrompt).toBeNull();
	rerender({ ...args, currentEpisodeNumber: 2 });
	expect(result.current.initialTimeSeconds).toBeNull();
	expect(result.current.resumePrompt).toBeNull();
	rerender(args);
	expect(result.current.resumePrompt?.timeLabel).toBe("2:16");
});

it("starts desktop playback from zero when the user chooses to restart", () => {
	vi.stubGlobal("__WALUNA_DESKTOP", true);
	const { result } = renderHook(useWatchResume, { initialProps: args });
	act(() => result.current.resumePrompt?.onStartOver());
	expect(result.current.initialTimeSeconds).toBeNull();
	expect(result.current.playbackBlockedByResume).toBe(false);
	expect(result.current.resumePrompt).toBeNull();
});

it("keeps the existing resume prompt outside the desktop", async () => {
	const { result } = renderHook(useWatchResume, { initialProps: args });
	await waitFor(() =>
		expect(result.current.resumePrompt?.timeLabel).toBe("2:16"),
	);
	expect(result.current.playbackBlockedByResume).toBe(true);
});
