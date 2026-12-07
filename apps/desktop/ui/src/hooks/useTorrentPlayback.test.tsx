import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TorrentResult } from "@/server/torrent-providers";
import { useTorrentPlayback } from "./useTorrentPlayback";

const mocks = vi.hoisted(() => ({
	navigate: vi.fn(),
	startDownload: vi.fn(),
	stopDownload: vi.fn(),
	updateOnlyFiles: vi.fn(),
	getFiles: vi.fn(),
	getDetails: vi.fn(),
	startPlayerOperation: vi.fn(),
	reportPlayerMilestone: vi.fn(),
	reportPlayerFailure: vi.fn(),
	cancelPlayerOperation: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => mocks.navigate,
}));
vi.mock("@/hooks/useTorrent", () => ({
	useStartDownload: () => ({
		mutateAsync: mocks.startDownload,
		isPending: false,
	}),
	useUpdateOnlyTorrentFiles: () => ({ mutateAsync: mocks.updateOnlyFiles }),
}));
vi.mock("@/lib/observability-store", () => ({
	startPlayerOperation: mocks.startPlayerOperation,
	reportPlayerMilestone: mocks.reportPlayerMilestone,
	reportPlayerFailure: mocks.reportPlayerFailure,
	cancelPlayerOperation: mocks.cancelPlayerOperation,
}));
vi.mock("@/server/torrent", () => ({
	getTorrentFilesFn: mocks.getFiles,
	stopDownloadFn: mocks.stopDownload,
}));
vi.mock("@/server/torrent-providers", () => ({
	getTorrentDetailsFn: mocks.getDetails,
}));
vi.mock("sonner", () => ({
	toast: { error: vi.fn(), info: vi.fn() },
}));

afterEach(cleanup);
beforeEach(() => {
	vi.clearAllMocks();
	mocks.startDownload.mockResolvedValue({
		ok: true,
		download_id: "download-1",
	});
	mocks.stopDownload.mockResolvedValue({ ok: true });
	mocks.updateOnlyFiles.mockResolvedValue({ ok: true });
});

describe("useTorrentPlayback", () => {
	it("loads nekoBT details only when Watch needs them and opens the batch picker", async () => {
		const release = torrent();
		const detailed = torrent({
			title: "Detailed release",
			magnet: "magnet:?xt=urn:btih:private",
			files: [apiVideo(0, "episode-01.mkv"), apiVideo(1, "episode-02.mkv")],
		});
		mocks.getDetails.mockResolvedValue(detailed);
		const { result } = renderHook(() => useTorrentPlayback());

		await act(async () => {
			await result.current.startPlayback(release, { episode: 1 });
		});

		const operationId = mocks.startPlayerOperation.mock.calls[0]?.[0];
		expect(operationId).toMatch(/^torrent_/);
		expect(mocks.getDetails).toHaveBeenCalledWith({
			data: { provider: "nekobt", id: "42", operationId },
		});
		expect(mocks.startDownload).toHaveBeenCalledWith({
			magnet: detailed.magnet,
			selectFiles: true,
			operationId,
		});
		expect(mocks.getFiles).not.toHaveBeenCalled();
		expect(result.current.filePickerState?.files).toHaveLength(2);
		expect(mocks.navigate).not.toHaveBeenCalled();

		act(() => {
			result.current.cancelFilePicker();
		});
		expect(mocks.stopDownload).toHaveBeenCalledWith({
			data: { id: "download-1", trash: false },
		});
	});

	it("selects a single video and enters the direct stream watch route", async () => {
		const release = torrent({ capabilities: nyaaCapabilities() });
		mocks.getFiles.mockResolvedValue({
			ok: true,
			files: [video(3, "episode-07.mkv")],
		});
		const { result } = renderHook(() => useTorrentPlayback());

		await act(async () => {
			await result.current.startPlayback(release, {
				animeTitle: "Anime",
				episode: 7,
			});
		});

		expect(mocks.getDetails).not.toHaveBeenCalled();
		const operationId = mocks.startPlayerOperation.mock.calls[0]?.[0];
		expect(operationId).toMatch(/^torrent_/);
		expect(mocks.updateOnlyFiles).toHaveBeenCalledWith({
			id: "download-1",
			onlyFiles: [3],
			operationId,
		});
		expect(mocks.navigate).toHaveBeenCalledWith(
			expect.objectContaining({
				to: "/watch/$id",
				params: { id: "download-1" },
				search: expect.objectContaining({
					type: "torrent",
					streamMode: "direct",
					fileIndex: 3,
					ep: 7,
					operationId,
				}),
			}),
		);
	});
});

function video(index: number, name: string) {
	return { index, name, path: name, size: 1_000 };
}

function apiVideo(index: number, name: string) {
	return { index, name, path: name, length: 1_000, offset: null };
}

function nyaaCapabilities() {
	return {
		torrentDetails: false,
		detailedMetadata: false,
		screenshots: false,
		mediainfo: false,
		structuredQuality: false,
		health: false,
	};
}

function torrent(overrides: Partial<TorrentResult> = {}): TorrentResult {
	return {
		provider: "nekobt",
		id: "42",
		title: "Release",
		autoTitle: null,
		magnet: "magnet:?xt=urn:btih:public",
		infohash: "hash",
		link: null,
		sizeBytes: null,
		sizeLabel: null,
		uploadedAt: null,
		seeders: 1,
		leechers: 0,
		completed: 0,
		category: null,
		mediaId: null,
		mediaEpisodeIds: [],
		quality: {
			videoType: null,
			videoCodec: null,
			audioLanguages: [],
			subtitleLanguages: [],
			fansubLanguages: [],
			forcedSubtitleLanguages: [],
			hardsub: null,
		},
		release: {
			batch: null,
			level: null,
			originalTranslation: null,
			machineTranslation: null,
			uploader: null,
			groups: [],
		},
		health: null,
		activity: null,
		description: null,
		files: null,
		mediainfo: null,
		hasMediainfo: null,
		screenshots: [],
		animetosho: null,
		upgradedTo: null,
		origin: { importedFromNyaa: null, nyaaUploadedAt: null },
		capabilities: {
			torrentDetails: true,
			detailedMetadata: true,
			screenshots: true,
			mediainfo: true,
			structuredQuality: true,
			health: true,
		},
		...overrides,
	};
}
