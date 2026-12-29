import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getPrimarySrc } from "@/components/player/utils/source-utils";
import { useWatchMediaData } from "./use-watch-media-data";

const mocks = vi.hoisted(() => ({
	resolveStream: vi.fn(),
	sourceEpisodes: vi.fn(),
	details: vi.fn(),
}));

vi.mock("@/hooks/useAnimeDetails", () => ({
	animeDetailsOptions: (id: string, source: string) => ({
		queryKey: ["anime", "details", id, source],
		queryFn: () => mocks.details(id, source),
	}),
}));

vi.mock("@/hooks/useStreams", () => ({
	useResolveAnimeStream: (source?: string) => {
		if (!source) {
			return {
				data: undefined,
				isLoading: false,
				isError: false,
				error: null,
				correlationId: "corr-none",
			};
		}
		return mocks.resolveStream();
	},
	useSourceEpisodes: (...args: unknown[]) => mocks.sourceEpisodes(...args),
}));

vi.mock("@/hooks/useTorrent", () => ({
	useTorrentFiles: () => ({ data: undefined }),
}));

function createWrapper() {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	return ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={client}>{children}</QueryClientProvider>
	);
}

describe("useWatchMediaData", () => {
	afterEach(() => {
		cleanup();
		vi.unstubAllGlobals();
	});
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.details.mockResolvedValue(null);
		mocks.resolveStream.mockReturnValue({
			data: undefined,
			isLoading: false,
			isError: false,
			error: null,
			correlationId: "corr-default",
		});
		mocks.sourceEpisodes.mockReturnValue({
			data: { ok: true, episodes: [{ number: 1, title: "EP 1" }] },
			isLoading: false,
			isError: false,
			error: null,
		});
	});

	it("fetches canonical IDs for desktop skip markers even when opened from TMDB", async () => {
		vi.stubGlobal("__WALUNA_DESKTOP", true);
		mocks.details.mockResolvedValue({
			data: {
				id: 457,
				ids: { anilist: 457, mal: 457 },
				title: "MUSHI-SHI",
			},
		});
		mocks.resolveStream.mockReturnValue({
			data: {
				ok: true,
				url: "http://127.0.0.1:8080/sources/anitsu/proxy/token",
				streamType: "direct",
			},
			isLoading: false,
		});
		const { result } = renderHook(
			() =>
				useWatchMediaData({
					routeId: "457",
					infoSource: "tmdb",
					source: "anitsu",
					animeTitle: "Mushishi",
					ep: 1,
				}),
			{ wrapper: createWrapper() },
		);
		expect(result.current.resolvingStream).toBe(false);
		await waitFor(() => expect(result.current.anime?.ids?.mal).toBe(457));
		expect(mocks.details).toHaveBeenCalledWith("457", "tmdb");
	});

	it("surfaces auth failure when stream resolution returns AuthRequired", () => {
		mocks.resolveStream.mockReturnValue({
			data: {
				ok: false,
				code: "AuthRequired",
				error: "AUTH_REQUIRED: Server returned 401 Unauthorized",
			},
			isLoading: false,
			isError: false,
			error: null,
			correlationId: "corr-1",
		});

		const { result } = renderHook(
			() =>
				useWatchMediaData({
					routeId: "457",
					animeId: "457",
					animeTitle: "Mushishi",
					source: "anitsu",
					infoSource: "anilist",
					ep: 1,
				}),
			{ wrapper: createWrapper() },
		);

		expect(result.current.resolvingStream).toBe(false);
		expect(result.current.externalStreamFailed).toBe(true);
		expect(result.current.externalStreamAuthRequired).toBe(true);
	});

	it("resolves external stream URL directly without probing", () => {
		mocks.resolveStream.mockReturnValue({
			data: {
				ok: true,
				url: "https://cdn.example.com/episode-1.mp4",
				streamType: "direct",
			},
			isLoading: false,
			isError: false,
			error: null,
			correlationId: "corr-2",
		});

		const { result } = renderHook(
			() =>
				useWatchMediaData({
					routeId: "457",
					animeId: "457",
					animeTitle: "Mushishi",
					source: "animefire",
					infoSource: "anilist",
					ep: 1,
				}),
			{ wrapper: createWrapper() },
		);

		expect(result.current.resolvingStream).toBe(false);
		expect(result.current.externalStreamFailed).toBe(false);
		expect(getPrimarySrc(result.current.resolvedSrc)).toBe(
			"https://cdn.example.com/episode-1.mp4",
		);
	});

	it("keeps the original proxy URL on desktop", () => {
		vi.stubGlobal("__WALUNA_DESKTOP", true);
		const url = "http://127.0.0.1:8080/sources/anitsu/proxy/tok-mpv";
		mocks.resolveStream.mockReturnValue({
			data: { ok: true, url, streamType: "direct" },
			isLoading: false,
			correlationId: "corr-mpv",
		});
		const { result } = renderHook(
			() =>
				useWatchMediaData({
					routeId: "457",
					animeTitle: "Mushishi",
					source: "anitsu",
					ep: 1,
				}),
			{ wrapper: createWrapper() },
		);
		expect(result.current.resolvingStream).toBe(false);
		expect(getPrimarySrc(result.current.resolvedSrc)).toBe(url);
	});

	it("always opens torrent streams directly via /torrents/:id/stream/:file_id", () => {
		vi.stubGlobal("__WALUNA_DESKTOP", true);
		vi.stubGlobal("__WALUNA_DESKTOP_API_URL__", "http://127.0.0.1:8080");
		const { result } = renderHook(
			() =>
				useWatchMediaData({
					routeId: "example",
					type: "torrent",
					streamMode: "hls",
					fileIndex: 3,
				}),
			{ wrapper: createWrapper() },
		);
		expect(getPrimarySrc(result.current.resolvedSrc)).toBe(
			"http://127.0.0.1:8080/torrents/example/stream/3",
		);
	});

	it("never exposes a single container extension like MKV as a quality switcher", () => {
		mocks.resolveStream.mockReturnValue({
			data: {
				ok: true,
				url: "http://127.0.0.1:8080/sources/anitsu/proxy/tok-1",
				streamType: "proxy",
				streams: [
					{
						url: "http://127.0.0.1:8080/sources/anitsu/proxy/tok-1",
						quality: "MKV",
						resolution: "MKV",
						title: "Episode 01.mkv",
					},
				],
			},
			isLoading: false,
		});
		const { result } = renderHook(
			() =>
				useWatchMediaData({
					routeId: "457",
					animeTitle: "Mushishi",
					source: "anitsu",
					ep: 1,
				}),
			{ wrapper: createWrapper() },
		);
		expect(result.current.playerQualities).toEqual([]);
	});

	it("formats multi-resolution streams with standard 240p..4K labels sorted descending", () => {
		mocks.resolveStream.mockReturnValue({
			data: {
				ok: true,
				url: "http://127.0.0.1:8080/sources/otakulogia/proxy/1080",
				streamType: "direct",
				streams: [
					{
						url: "http://127.0.0.1:8080/sources/otakulogia/proxy/480",
						quality: "480p",
					},
					{
						url: "http://127.0.0.1:8080/sources/otakulogia/proxy/2160",
						quality: "4K",
					},
					{
						url: "http://127.0.0.1:8080/sources/otakulogia/proxy/1440",
						quality: "1440p",
					},
					{
						url: "http://127.0.0.1:8080/sources/otakulogia/proxy/1080",
						quality: "1080p",
					},
				],
			},
			isLoading: false,
		});
		const { result } = renderHook(
			() =>
				useWatchMediaData({
					routeId: "457",
					animeTitle: "Mushishi",
					source: "otakulogia",
					ep: 1,
				}),
			{ wrapper: createWrapper() },
		);
		expect(result.current.playerQualities.map((q) => q.label)).toEqual([
			"4K (2160p)",
			"2K (1440p)",
			"1080p",
			"480p",
		]);
	});

	it("parses plain path sourceEpisode from Continue Watching and resolves sibling episodes via parent directory", () => {
		mocks.sourceEpisodes.mockReturnValue({
			data: {
				ok: true,
				episodes: [
					{
						id: "Animes/Letra S/Sousou no Frieren/Season 1/[Anitsu] Sousou no Frieren - S01E28.mkv",
						path: "Animes/Letra S/Sousou no Frieren/Season 1/[Anitsu] Sousou no Frieren - S01E28.mkv",
						number: 28,
						title: "Episódio 28",
					},
				],
			},
			isLoading: false,
			isError: false,
			error: null,
		});
		mocks.resolveStream.mockReturnValue({
			data: {
				ok: true,
				url: "http://127.0.0.1:8080/sources/anitsu/proxy/ep28",
				streamType: "direct",
			},
			isLoading: false,
			isError: false,
			error: null,
		});

		const { result } = renderHook(
			() =>
				useWatchMediaData({
					routeId: "154587",
					animeId: "154587",
					animeTitle: "Frieren e a Jornada para o Além",
					source: "anitsu",
					sourceEpisode:
						"Animes/Letra S/Sousou no Frieren/Season 1/[Anitsu] Sousou no Frieren - S01E01 [BD 1080p x265 Opus].mkv",
					ep: 28,
				}),
			{ wrapper: createWrapper() },
		);

		expect(mocks.sourceEpisodes).toHaveBeenCalledWith(
			"anitsu",
			expect.any(String),
			expect.any(Array),
			true,
			expect.any(String),
			expect.objectContaining({
				path: "Animes/Letra S/Sousou no Frieren/Season 1",
				isDirectory: true,
			}),
			154587,
		);
		expect(result.current.externalStreamFailed).toBe(false);
		expect(result.current.resolvedSourceEpisodeId).toContain("S01E28.mkv");
	});
});
