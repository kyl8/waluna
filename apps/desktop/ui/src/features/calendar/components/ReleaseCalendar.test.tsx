import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TorrentResult } from "@/server/torrent-providers";
import { ReleaseCalendar } from "./ReleaseCalendar";

const mocks = vi.hoisted(() => ({
	configHook: vi.fn(),
	releasesHook: vi.fn(),
	detailsHook: vi.fn(),
	libraryEntriesHook: vi.fn(),
	startDownload: vi.fn(),
	startPlayback: vi.fn(),
	startSelectiveDownload: vi.fn(),
	downloadFiles: vi.fn(),
	toastSuccess: vi.fn(),
	toastError: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
	Link: ({ children, ...props }: React.ComponentProps<"a">) => (
		<a {...props}>{children}</a>
	),
}));
vi.mock("@/hooks/useLibrary", () => ({
	useLibraryAllEntries: mocks.libraryEntriesHook,
}));
vi.mock("@/hooks/useTorrentProviderConfig", () => ({
	useTorrentProviderConfig: mocks.configHook,
}));
vi.mock("../hooks/useNekoBtReleases", () => ({
	useNekoBtReleases: mocks.releasesHook,
	useTorrentReleaseDetails: mocks.detailsHook,
}));
vi.mock("@/hooks/useTorrent", () => ({
	useStartDownload: () => ({ mutateAsync: mocks.startDownload }),
}));
vi.mock("@/hooks/useTorrentPlayback", () => ({
	useTorrentPlayback: () => ({
		filePickerState: null,
		startingTitle: null,
		startPlayback: mocks.startPlayback,
		startSelectiveDownload: mocks.startSelectiveDownload,
		selectFile: vi.fn(),
		downloadFiles: mocks.downloadFiles,
		cancelFilePicker: vi.fn(),
	}),
}));
vi.mock("sonner", () => ({
	toast: { success: mocks.toastSuccess, error: mocks.toastError },
}));

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});
beforeEach(() => {
	vi.clearAllMocks();
	mocks.configHook.mockReturnValue({
		data: { provider: "nekobt", nekobt: { apiKeyConfigured: true } },
		isLoading: false,
		isError: false,
		refetch: vi.fn(),
	});
	mocks.releasesHook.mockReturnValue(releasesState());
	mocks.detailsHook.mockReturnValue({
		data: undefined,
		isLoading: false,
		isError: false,
	});
	mocks.libraryEntriesHook.mockReturnValue({
		data: [],
		isLoading: false,
	});
	mocks.startDownload.mockResolvedValue({
		ok: true,
		download_id: "download-1",
	});
});

describe("ReleaseCalendar", () => {
	it("does not pretend Nyaa has nekoBT calendar capabilities", () => {
		mocks.configHook.mockReturnValue({
			data: { provider: "nyaa", nekobt: { apiKeyConfigured: false } },
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
		});
		render(<ReleaseCalendar viewMode="grid" />);
		expect(screen.getByText("Ative o nekoBT")).toBeTruthy();
	});

	it("renders loading, error and empty states independently", () => {
		mocks.releasesHook.mockReturnValue(releasesState({ isLoading: true }));
		const { rerender } = render(<ReleaseCalendar viewMode="grid" />);
		expect(
			document.querySelectorAll(".react-loading-skeleton").length,
		).toBeGreaterThan(0);
		expect(screen.getByText("Carregando releases")).toBeTruthy();
		expect(document.querySelector(".calendar-release-grid")).toBeTruthy();

		mocks.releasesHook.mockReturnValue(
			releasesState({ isError: true, isLoading: false }),
		);
		rerender(<ReleaseCalendar viewMode="grid" />);
		expect(screen.getByText("nekoBT indisponível")).toBeTruthy();

		mocks.releasesHook.mockReturnValue(
			releasesState({ isError: false, isLoading: false }),
		);
		rerender(<ReleaseCalendar viewMode="grid" />);
		expect(screen.getByText("Nenhum release")).toBeTruthy();
	});

	it("reuses the existing torrent start action for direct download", async () => {
		const release = torrent();
		mocks.releasesHook.mockReturnValue(
			releasesState({
				data: {
					pages: [
						{
							ok: true,
							provider: "nekobt",
							count: 1,
							data: [release],
							media: {},
							more: false,
							offset: 0,
						},
					],
				},
			}),
		);
		render(<ReleaseCalendar viewMode="list" />);

		fireEvent.click(screen.getByRole("button", { name: "Baixar" }));
		await waitFor(() =>
			expect(mocks.startDownload).toHaveBeenCalledWith({
				magnet: release.magnet,
				selectFiles: false,
			}),
		);
		expect(mocks.toastSuccess).toHaveBeenCalledWith("Download iniciado.");
	});

	it("uses a fluid release grid with constrained two-column actions", () => {
		mocks.releasesHook.mockReturnValue(
			releasesState({
				data: {
					pages: [
						{
							ok: true,
							provider: "nekobt",
							count: 1,
							data: [torrent()],
							media: {},
							more: false,
							offset: 0,
						},
					],
				},
			}),
		);
		render(<ReleaseCalendar viewMode="grid" />);

		expect(document.querySelector(".calendar-release-grid")).toBeTruthy();
		const watch = screen.getByRole("button", { name: "Assistir" });
		expect(watch.parentElement?.className).toContain("grid-cols-2");
		expect(watch.closest("article")?.className).toContain("min-w-0");
		expect(watch.closest("article")?.className).toContain("h-full");
	});

	it("opens grouped alternatives outside the grid row", async () => {
		const first = torrent({
			id: "42",
			mediaId: "media-1",
			mediaEpisodeIds: ["episode-7"],
		});
		const alternative = torrent({
			id: "43",
			title: "[Other] Anime - 07",
			mediaId: "media-1",
			mediaEpisodeIds: ["episode-7"],
			uploadedAt: (first.uploadedAt ?? 0) - 1,
		});
		mocks.releasesHook.mockReturnValue(
			releasesState({
				data: {
					pages: [
						{
							ok: true,
							provider: "nekobt",
							count: 2,
							data: [first, alternative],
							media: { "media-1": media() },
							more: false,
							offset: 0,
						},
					],
				},
			}),
		);
		render(<ReleaseCalendar viewMode="grid" />);

		const alternativesButton = screen.getByRole("button", {
			name: /1 outro release/i,
		});
		expect(alternativesButton.textContent).toBe("+1");
		fireEvent.click(alternativesButton);

		expect(await screen.findByRole("dialog")).toBeTruthy();
		expect(screen.getByText("[Other] Anime - 07")).toBeTruthy();
	});

	it("keeps grid actions aligned without an alternatives footer", async () => {
		const primary = torrent({
			id: "42",
			mediaId: "media-1",
			mediaEpisodeIds: ["episode-7"],
		});
		const alternative = torrent({
			id: "43",
			infohash: "hash-43",
			mediaId: "media-1",
			mediaEpisodeIds: ["episode-7"],
		});
		const standalone = torrent({
			id: "44",
			infohash: "hash-44",
			title: "Standalone release",
		});
		mocks.releasesHook.mockReturnValue(
			releasesState({
				data: {
					pages: [
						{
							ok: true,
							provider: "nekobt",
							count: 3,
							data: [primary, alternative, standalone],
							media: { "media-1": media() },
							more: false,
							offset: 0,
						},
					],
				},
			}),
		);

		render(<ReleaseCalendar viewMode="grid" />);

		await waitFor(() =>
			expect(
				document.querySelectorAll(".calendar-release-grid article"),
			).toHaveLength(2),
		);
		const cards = document.querySelectorAll(".calendar-release-grid article");
		const footerSlots = document.querySelectorAll(
			".calendar-release-grid .release-alternatives-slot",
		);
		expect(cards).toHaveLength(2);
		expect(footerSlots).toHaveLength(0);
		for (const actions of document.querySelectorAll(
			".calendar-release-grid .release-primary-actions",
		)) {
			expect(actions.className).toContain("mt-auto");
		}
	});

	it("does not stretch the list poster when alternatives expand", async () => {
		const primary = torrent({
			id: "42",
			mediaId: "media-1",
			mediaEpisodeIds: ["episode-7"],
		});
		const alternative = torrent({
			id: "43",
			infohash: "hash-43",
			mediaId: "media-1",
			mediaEpisodeIds: ["episode-7"],
		});
		mocks.releasesHook.mockReturnValue(
			releasesState({
				data: {
					pages: [
						{
							ok: true,
							provider: "nekobt",
							count: 2,
							data: [primary, alternative],
							media: { "media-1": media() },
							more: false,
							offset: 0,
						},
					],
				},
			}),
		);

		render(<ReleaseCalendar viewMode="list" />);
		fireEvent.click(
			await screen.findByRole("button", { name: /1 outro release/i }),
		);

		const poster = document.querySelector(".release-list-poster");
		expect(poster?.className).toContain("aspect-[2/3]");
		expect(poster?.className).toContain("self-start");
		expect(poster?.parentElement?.className).toContain("items-start");
		expect(
			document.querySelector(".release-primary-metadata")?.className,
		).toContain("self-start");
		expect(
			document.querySelector(".release-primary-actions")?.className,
		).toContain("md:justify-start");
	});

	it("keeps cards clean and opens full release details on demand", async () => {
		await import("./ReleaseMarkdown");
		const release = torrent({
			mediaId: "media-1",
			mediaEpisodeIds: ["episode-7"],
			description:
				"**Video Info**\n\n- **Japanese**: HEVC\n\n[Erai-raws](https://www.erai-raws.info/)",
		});
		mocks.releasesHook.mockReturnValue(
			releasesState({
				data: {
					pages: [
						{
							ok: true,
							provider: "nekobt",
							count: 1,
							data: [release],
							media: { "media-1": media() },
							more: false,
							offset: 0,
						},
					],
				},
			}),
		);

		render(<ReleaseCalendar viewMode="grid" />);

		expect(screen.queryByText(release.title)).toBeNull();
		const infoButton = screen.getByRole("button", {
			name: "Ver detalhes de Anime",
		});
		expect(infoButton.className).not.toContain("bg-zinc");
		expect(infoButton.className).not.toContain("border");
		fireEvent.click(infoButton);

		expect(await screen.findByRole("dialog")).toBeTruthy();
		expect(screen.getByText(release.title)).toBeTruthy();
		expect(
			(await screen.findByText("Video Info", undefined, { timeout: 5_000 }))
				.tagName,
		).toBe("STRONG");
		expect(screen.getByText("Japanese").tagName).toBe("STRONG");
		const descriptionLink = screen.getByRole("link", { name: "Erai-raws" });
		expect(descriptionLink.getAttribute("href")).toBe(
			"https://www.erai-raws.info/",
		);
		expect(descriptionLink.getAttribute("target")).toBe("_blank");
		expect(document.querySelector(".release-markdown")).toBeTruthy();
		expect(mocks.detailsHook).toHaveBeenLastCalledWith(release);
	});

	it("buffers grouped torrents until the first viewport is complete", async () => {
		const fetchNextPage = vi.fn();
		const repeatedReleases = Array.from({ length: 8 }, (_, index) => {
			const groupIndex = Math.floor(index / 2);
			return torrent({
				id: String(index),
				infohash: `hash-${index}`,
				mediaId: `media-${groupIndex}`,
				mediaEpisodeIds: [`episode-${groupIndex}`],
			});
		});
		mocks.releasesHook.mockReturnValue(
			releasesState({
				data: {
					pages: [
						{
							ok: true,
							provider: "nekobt",
							count: repeatedReleases.length,
							data: repeatedReleases,
							media: {},
							more: true,
							offset: 0,
						},
					],
				},
				hasNextPage: true,
				fetchNextPage,
			}),
		);

		render(<ReleaseCalendar viewMode="grid" />);

		await waitFor(() => expect(fetchNextPage).toHaveBeenCalledTimes(1));
		expect(
			document.querySelectorAll(
				'.calendar-release-grid article:not([aria-busy="true"])',
			),
		).toHaveLength(0);
		expect(
			document.querySelectorAll(".react-loading-skeleton").length,
		).toBeGreaterThan(0);
	});

	it("requests one additional row when the scroll sentinel becomes visible", async () => {
		let intersectionCallback: IntersectionObserverCallback | undefined;
		vi.stubGlobal(
			"IntersectionObserver",
			class {
				constructor(callback: IntersectionObserverCallback) {
					intersectionCallback = callback;
				}
				observe() {}
				disconnect() {}
				unobserve() {}
				takeRecords() {
					return [];
				}
				root = null;
				rootMargin = "";
				thresholds = [];
			},
		);
		const fetchNextPage = vi.fn();
		const firstViewport = Array.from({ length: 8 }, (_, index) =>
			torrent({
				id: String(index),
				infohash: `hash-${index}`,
				title: `[Group] Anime - ${index + 1}`,
			}),
		);
		mocks.releasesHook.mockReturnValue(
			releasesState({
				data: {
					pages: [
						{
							ok: true,
							provider: "nekobt",
							count: firstViewport.length,
							data: firstViewport,
							media: {},
							more: true,
							offset: 0,
						},
					],
				},
				hasNextPage: true,
				fetchNextPage,
			}),
		);
		render(<ReleaseCalendar viewMode="grid" />);
		await waitFor(() =>
			expect(
				document.querySelectorAll(".calendar-release-grid article"),
			).toHaveLength(8),
		);
		await waitFor(() => expect(intersectionCallback).toBeTypeOf("function"));

		act(() => {
			intersectionCallback?.(
				[{ isIntersecting: true } as IntersectionObserverEntry],
				{} as IntersectionObserver,
			);
		});

		expect(fetchNextPage).toHaveBeenCalledTimes(1);
		// Existing loaded cards must remain visible while fetching the next page
		expect(
			document.querySelectorAll(
				'.calendar-release-grid article:not([aria-busy="true"])',
			),
		).toHaveLength(8);
	});

	it("sends debounced search text and uses a larger first viewport page", async () => {
		render(<ReleaseCalendar viewMode="grid" />);

		expect(mocks.releasesHook).toHaveBeenLastCalledWith(
			expect.objectContaining({
				query: "",
				initialPageSize: 16,
				nextPageSize: 8,
			}),
		);

		fireEvent.change(
			screen.getByRole("searchbox", { name: "Buscar releases" }),
			{
				target: { value: "  Naruto  " },
			},
		);

		await waitFor(
			() =>
				expect(mocks.releasesHook).toHaveBeenLastCalledWith(
					expect.objectContaining({ query: "Naruto" }),
				),
			{ timeout: 800 },
		);
	});

	it("filters releases by My List and Watching connected to local library", async () => {
		mocks.libraryEntriesHook.mockReturnValue({
			data: [
				{
					anilistId: 1,
					title: "Dan Da Dan",
					poster: "",
					progress: { watchedEpisodes: [], completed: false, started: true },
					status: "watching",
					favorite: false,
					updatedAt: 1,
					createdAt: 1,
				},
				{
					anilistId: 2,
					title: "Planned Show",
					poster: "",
					progress: { watchedEpisodes: [], completed: false, started: false },
					status: "planned",
					favorite: false,
					updatedAt: 1,
					createdAt: 1,
				},
			],
			isLoading: false,
		});
		const watchingRelease = torrent({
			id: "1",
			infohash: "h1",
			title: "[Sub] Dan Da Dan - 04",
			mediaId: "m1",
			mediaEpisodeIds: ["e1"],
		});
		const plannedRelease = torrent({
			id: "2",
			infohash: "h2",
			title: "[Sub] Planned Show - 01",
			mediaId: "m2",
			mediaEpisodeIds: ["e2"],
		});
		const unrelatedRelease = torrent({
			id: "3",
			infohash: "h3",
			title: "[Sub] Random Other - 01",
		});
		mocks.releasesHook.mockReturnValue(
			releasesState({
				data: {
					pages: [
						{
							ok: true,
							provider: "nekobt",
							count: 3,
							data: [watchingRelease, plannedRelease, unrelatedRelease],
							media: {
								m1: { ...media(), id: "m1", title: "Dan Da Dan" },
								m2: { ...media(), id: "m2", title: "Planned Show" },
							},
							more: false,
							offset: 0,
						},
					],
				},
			}),
		);

		render(<ReleaseCalendar viewMode="grid" />);
		await waitFor(() =>
			expect(
				document.querySelectorAll(".calendar-release-grid article"),
			).toHaveLength(3),
		);

		fireEvent.click(screen.getByRole("button", { name: /Minha lista/i }));
		await waitFor(() =>
			expect(
				document.querySelectorAll(".calendar-release-grid article"),
			).toHaveLength(2),
		);

		fireEvent.click(screen.getByRole("button", { name: /Assistindo/i }));
		await waitFor(() =>
			expect(
				document.querySelectorAll(".calendar-release-grid article"),
			).toHaveLength(1),
		);
		expect(screen.getByText("Dan Da Dan")).toBeTruthy();
	});
});

function releasesState(overrides: Record<string, unknown> = {}) {
	return {
		data: undefined,
		isLoading: false,
		isError: false,
		isFetching: false,
		isFetchingNextPage: false,
		hasNextPage: false,
		refetch: vi.fn(),
		fetchNextPage: vi.fn(),
		...overrides,
	};
}

function torrent(overrides: Partial<TorrentResult> = {}): TorrentResult {
	return {
		provider: "nekobt",
		id: "42",
		title: "[Group] Anime - 07",
		autoTitle: null,
		magnet: "magnet:?xt=urn:btih:private",
		infohash: "hash",
		link: null,
		sizeBytes: 1_500_000_000,
		sizeLabel: null,
		uploadedAt: Date.now(),
		seeders: 52,
		leechers: 2,
		completed: 100,
		category: 0,
		mediaId: null,
		mediaEpisodeIds: [],
		quality: {
			videoType: { id: 9, name: "WEB-DL" },
			videoCodec: { id: 2, name: "H265" },
			audioLanguages: ["ja"],
			subtitleLanguages: ["pt-br"],
			fansubLanguages: [],
			forcedSubtitleLanguages: [],
			hardsub: false,
		},
		release: {
			batch: false,
			level: 2,
			originalTranslation: false,
			machineTranslation: false,
			uploader: null,
			groups: [],
		},
		health: 100,
		activity: null,
		description: null,
		files: null,
		mediainfo: null,
		hasMediainfo: false,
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

function media() {
	return {
		id: "media-1",
		title: "Anime",
		year: 2026,
		genres: [],
		overview: null,
		status: null,
		bannerUrl: null,
		runtime: null,
		tvdbId: null,
		tmdbId: null,
		imdbId: null,
		alternateTitles: [],
		notes: null,
		episodes: [
			{
				id: "episode-7",
				title: null,
				season: 1,
				episode: 7,
				absolute: 7,
				overview: null,
				runtime: null,
				airDateUtc: null,
				tvdbId: null,
			},
		],
	};
}
