import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Episode } from "@/components/player/player-types";
import {
	selectEpisodeImagePreloadTargets,
	useWatchArtworkPreload,
} from "./use-watch-artwork-preload";

const { preloadOptimizedImage } = vi.hoisted(() => ({
	preloadOptimizedImage: vi.fn(),
}));

vi.mock("@/components/ui/optimized-image", () => ({
	preloadOptimizedImage,
	shouldLimitImagePreload: () => false,
}));

function makeEpisodes(count: number): Episode[] {
	return Array.from({ length: count }, (_, index) => ({
		id: `ep-${index}`,
		number: index + 1,
		title: `Episódio ${index + 1}`,
		image: `https://img.example/ep-${index}.jpg`,
	}));
}

beforeEach(() => {
	preloadOptimizedImage.mockReset();
});

afterEach(() => {
	cleanup();
});

it("prioritizes the current episode thumbnails, nearest first and deduplicated", () => {
	const episodes = makeEpisodes(7);
	episodes[2].image = "https://img.example/ep-1.jpg";

	expect(selectEpisodeImagePreloadTargets(episodes, 2, 4)).toEqual([
		"https://img.example/ep-1.jpg",
		"https://img.example/ep-3.jpg",
		"https://img.example/ep-4.jpg",
		"https://img.example/ep-0.jpg",
	]);
});

it("clamps the current index and skips episodes without images", () => {
	const episodes = makeEpisodes(3);
	episodes[1].image = "";

	expect(selectEpisodeImagePreloadTargets(episodes, 99, 10)).toEqual([
		"https://img.example/ep-2.jpg",
		"https://img.example/ep-0.jpg",
	]);
});

it("preloads the clear logo and nearby episode list thumbnails", async () => {
	const episodes = makeEpisodes(4);
	renderHook(() =>
		useWatchArtworkPreload({
			logo: "https://assets.example/logo.png",
			episodes,
			currentEpisodeIndex: 1,
		}),
	);

	await waitFor(() => {
		expect(preloadOptimizedImage).toHaveBeenCalledWith(
			"https://assets.example/logo.png",
			"logo",
		);
		expect(preloadOptimizedImage).toHaveBeenCalledWith(
			"https://img.example/ep-1.jpg",
			"episode",
		);
		expect(preloadOptimizedImage).toHaveBeenCalledWith(
			"https://img.example/ep-2.jpg",
			"episode",
		);
	});
});
