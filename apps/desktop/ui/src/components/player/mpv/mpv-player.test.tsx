import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LUNA_IDLE_MS } from "../luna/luna-player-utils";
import { MpvPlayer } from "./mpv-player";
import type { MpvState } from "./use-mpv-playback";

const { control, takeScreenshot, requestThumbnail, playback } = vi.hoisted(() => ({
	control: vi.fn(),
	takeScreenshot: vi.fn(async () => "C:/Pictures/Waluna/shot.png"),
	requestThumbnail: vi.fn(async () => null),
	playback: {
		paused: true,
		loaded: true,
		ended: false,
		chapters: undefined,
		stats: undefined,
		tracks: [],
		renderMode: undefined,
		videoAspect: undefined,
	} as Pick<
		MpvState,
		| "paused"
		| "loaded"
		| "ended"
		| "chapters"
		| "stats"
		| "tracks"
		| "renderMode"
		| "videoAspect"
	>,
}));

vi.mock("./use-mpv-playback", () => ({
	FRAME_WIDTH: 1280,
	FRAME_HEIGHT: 720,
	useMpvPlayback: () => ({
		state: {
			...playback,
			buffering: false,
			time: 42,
			duration: 120,
			volume: 1,
			speed: 1,
		},
		control,
		takeScreenshot,
		requestThumbnail,
		getCachedThumbnail: () => null,
	}),
}));

afterEach(() => {
	cleanup();
	playback.paused = true;
	playback.loaded = true;
	playback.ended = false;
	playback.chapters = undefined;
	playback.stats = undefined;
	playback.tracks = [];
	playback.renderMode = undefined;
	playback.videoAspect = undefined;
	control.mockClear();
	takeScreenshot.mockClear();
	document.documentElement.removeAttribute("data-waluna-mpv-wid");
	vi.useRealTimers();
	vi.restoreAllMocks();
});

it("seeks to the opening end during playback and hides clicked controls after inactivity", () => {
	vi.useFakeTimers();
	playback.paused = false;
	const client = new QueryClient();
	render(
		<QueryClientProvider client={client}>
			<MpvPlayer
				src="http://127.0.0.1:8080/stream"
				skipIntro={{ start: 30, end: 90 }}
			/>
		</QueryClientProvider>,
	);
	const skip = screen.getByRole("button", { name: "Pular abertura" });
	fireEvent.click(skip);
	expect(control).toHaveBeenCalledWith({ type: "seek", value: 90 });
	act(() => screen.getByRole("button", { name: "Silenciar" }).focus());
	act(() => vi.advanceTimersByTime(LUNA_IDLE_MS + 10));
	const chrome = document.querySelector("[data-controls][data-visible]");
	expect(chrome?.getAttribute("data-visible")).toBe("false");
	expect(chrome?.classList.contains("pointer-events-none")).toBe(true);
	expect(chrome?.className).not.toContain("focus-within:opacity-100");
	fireEvent.pointerMove(skip);
	expect(chrome?.getAttribute("data-visible")).toBe("true");
});

it("renders the chosen loading artwork without cropping or adding a background", () => {
	playback.loaded = false;
	const imageSrc = "/loading/qualquer-arte.gif";
	render(
		<QueryClientProvider client={new QueryClient()}>
			<MpvPlayer
				src="http://127.0.0.1:8080/stream"
				loadingImageSrc={imageSrc}
			/>
		</QueryClientProvider>,
	);
	expect(screen.getByText("Carregando vídeo…")).toBeTruthy();
	const image = document.querySelector(`img[src="${imageSrc}"]`);
	expect(image?.classList.contains("object-contain")).toBe(true);
	expect(image?.parentElement?.parentElement?.className).not.toContain("bg-");
});

it("covers the app viewport without entering OS fullscreen on mount", () => {
	const onBack = vi.fn();
	const client = new QueryClient();
	const { container } = render(
		<QueryClientProvider client={client}>
			<MpvPlayer
				src="http://127.0.0.1:8080/stream"
				title="Mushishi"
				onBack={onBack}
			/>
		</QueryClientProvider>,
	);
	const player = document.querySelector("[data-desktop-mpv-player]");
	expect(player?.parentElement).toBe(document.body);
	expect(container.contains(player)).toBe(false);
	expect(player?.classList.contains("fixed")).toBe(true);
	expect(player?.classList.contains("inset-0")).toBe(true);
	expect(document.fullscreenElement).toBeFalsy();
	fireEvent.click(screen.getByRole("button", { name: "Avançar 10 segundos" }));
	expect(control).toHaveBeenCalledWith({ type: "seek", value: 52 });
	fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
	expect(onBack).toHaveBeenCalledOnce();
});

it("can skip a native chapter even when the stream has no catalog IDs", () => {
	playback.chapters = [
		{ time: 30, title: "Opening" },
		{ time: 90, title: "Episode" },
	];
	render(
		<QueryClientProvider client={new QueryClient()}>
			<MpvPlayer src="http://127.0.0.1:8080/stream" />
		</QueryClientProvider>,
	);
	fireEvent.click(screen.getByRole("button", { name: "Pular abertura" }));
	expect(control).toHaveBeenCalledWith({ type: "seek", value: 90 });
});

it("shows language and selection without a badge on ready subtitle tracks", () => {
	playback.tracks = [
		{
			id: "1",
			kind: "sub",
			label: "107room",
			language: "por",
			codec: "ass",
			selected: true,
		},
	];
	render(
		<QueryClientProvider client={new QueryClient()}>
			<MpvPlayer src="http://127.0.0.1:8080/stream" />
		</QueryClientProvider>,
	);
	fireEvent.click(screen.getByTitle("Legendas"));
	const track = screen.getByRole("button", { name: "107room, português" });
	expect(track.getAttribute("aria-pressed")).toBe("true");
	expect(screen.queryByText("Disponível")).toBeNull();
	expect(screen.queryByText("Faixas encontradas")).toBeNull();
});

it("shows grouped diagnostics with real snapshot data and no engine header", () => {
	playback.stats = {
		sharedFrames: false,
		resolution: "1920×1080",
		sourceFps: 23.976,
		details: { "video-params/pixelformat": "yuv420p10", avsync: "-0.02" },
	};
	render(
		<QueryClientProvider client={new QueryClient()}>
			<MpvPlayer src="http://127.0.0.1:8080/stream" />
		</QueryClientProvider>,
	);
	fireEvent.keyDown(window, { key: "S", shiftKey: true });
	const panel = screen.getByRole("dialog", { name: "Estatísticas de vídeo" });
	expect(panel.classList.contains("bg-black/80")).toBe(true);
	expect(panel.classList.contains("@container")).toBe(true);
	const dialog = within(panel);
	expect(dialog.getByText("1920×1080")).toBeTruthy();
	expect(dialog.getByText("23.98 fps")).toBeTruthy();
	expect(dialog.getByText("yuv420p10")).toBeTruthy();
	expect(dialog.getByText("-20.0 ms")).toBeTruthy();
	expect(dialog.queryByText("libmpv")).toBeNull();
	fireEvent.click(dialog.getByRole("button", { name: "Fechar estatísticas" }));
	expect(
		screen.queryByRole("dialog", { name: "Estatísticas de vídeo" }),
	).toBeNull();
});

it("lets users switch source quality in settings while preserving current timestamp", () => {
	const onQualityChange = vi.fn();
	render(
		<QueryClientProvider client={new QueryClient()}>
			<MpvPlayer
				src="http://127.0.0.1:8080/sources/onlinecc/proxy/1/stream.mp4"
				selectedQuality="720p"
				qualities={[
					{ id: "720p", label: "720p", height: 720 },
					{ id: "360p", label: "360p", height: 360 },
				]}
				onQualityChange={onQualityChange}
			/>
		</QueryClientProvider>,
	);
	fireEvent.click(screen.getByTitle("Configurações"));
	fireEvent.click(screen.getByText("Qualidade"));
	fireEvent.click(screen.getByText("360p"));
	expect(onQualityChange).toHaveBeenCalledWith("360p", 42);
});

it("enables transparent wid mode without canvas and uses native screenshot", () => {
	playback.renderMode = "wid";
	playback.videoAspect = 16 / 9;
	const mounted = render(
		<QueryClientProvider client={new QueryClient()}>
			<MpvPlayer
				src="http://127.0.0.1:8080/stream"
				title="Mushishi"
			/>
		</QueryClientProvider>,
	);
	const player = document.querySelector("[data-desktop-mpv-player]");
	expect(document.documentElement.getAttribute("data-waluna-mpv-wid")).toBe(
		"true",
	);
	expect(player?.classList.contains("bg-transparent")).toBe(true);
	expect(player?.querySelector("canvas")).toBeNull();

	const moreButton =
		screen
			.getByTitle("Configurações")
			.parentElement?.nextElementSibling?.querySelector("button");
	expect(moreButton).toBeTruthy();
	fireEvent.click(moreButton as HTMLButtonElement);
	fireEvent.click(screen.getByText("Screenshot"));
	expect(takeScreenshot).toHaveBeenCalledWith("Mushishi", 42);

	mounted.unmount();
	expect(document.documentElement.hasAttribute("data-waluna-mpv-wid")).toBe(
		false,
	);
});

it("exposes multi-track HLS video resolutions (240p..4K) and switches video track via mpv", () => {
	playback.tracks = [
		{ id: "1", kind: "video", label: "480p", language: "", codec: "h264", selected: false },
		{ id: "2", kind: "video", label: "1080p", language: "", codec: "h264", selected: true },
		{ id: "3", kind: "video", label: "2160p", language: "", codec: "hevc", selected: false },
		{ id: "4", kind: "video", label: "1440p", language: "", codec: "h264", selected: false },
		{ id: "5", kind: "video", label: "240p", language: "", codec: "h264", selected: false },
	];
	render(
		<QueryClientProvider client={new QueryClient()}>
			<MpvPlayer
				src="http://127.0.0.1:8080/sources/animefire/proxy/1/playlist.m3u8"
				qualities={[{ id: "MKV", label: "MKV", height: 0 }]}
			/>
		</QueryClientProvider>,
	);
	fireEvent.click(screen.getByTitle("Configurações"));
	fireEvent.click(screen.getByText("Qualidade"));
	expect(screen.getByText("4K (2160p)")).toBeTruthy();
	expect(screen.getByText("2K (1440p)")).toBeTruthy();
	expect(screen.getByText("1080p")).toBeTruthy();
	expect(screen.getByText("480p")).toBeTruthy();
	expect(screen.getByText("240p")).toBeTruthy();
	expect(screen.queryByText("MKV")).toBeNull();
	fireEvent.click(screen.getByText("4K (2160p)"));
	expect(control).toHaveBeenCalledWith({ type: "video", value: 3 });
});

it("shows the anime clear logo before the first video frame loads", () => {
	playback.loaded = false;
	const logo = "https://assets.fanart.tv/fanart/tv/1/clearlogo/mushishi.png";
	render(
		<QueryClientProvider client={new QueryClient()}>
			<MpvPlayer
				src="http://127.0.0.1:8080/stream"
				title="Mushishi"
				logo={logo}
				episodeTitle="Episódio 1 • O Assento Verde"
			/>
		</QueryClientProvider>,
	);

	const overlay = document.querySelector(".waluna-paused-title");
	expect(overlay?.getAttribute("data-visible")).toBe("true");
	expect(screen.getByText("Carregando vídeo…")).toBeTruthy();
	expect(screen.getByRole("img", { name: "Mushishi" })).toBeTruthy();
});

it("keeps the paused title visible while settings/more popups are open and hides it for stats", () => {
	const logo = "https://assets.fanart.tv/fanart/tv/1/clearlogo/mushishi.png";
	render(
		<QueryClientProvider client={new QueryClient()}>
			<MpvPlayer
				src="http://127.0.0.1:8080/stream"
				title="Mushishi"
				logo={logo}
				episodeTitle="Episódio 1 • O Assento Verde"
				episodes={[{ id: "ep-1", number: 1, title: "O Assento Verde" }]}
			/>
		</QueryClientProvider>,
	);

	const overlay = () => document.querySelector(".waluna-paused-title");
	expect(overlay()?.getAttribute("data-visible")).toBe("true");

	fireEvent.click(screen.getByTitle("Configurações"));
	expect(overlay()?.getAttribute("data-visible")).toBe("true");

	fireEvent.click(screen.getByTitle("Configurações"));
	expect(overlay()?.getAttribute("data-visible")).toBe("true");

	fireEvent.click(screen.getByRole("button", { name: "Mais opções" }));
	expect(overlay()?.getAttribute("data-visible")).toBe("true");

	fireEvent.click(screen.getByText("Video Stats"));
	expect(
		screen.getByRole("dialog", { name: "Estatísticas de vídeo" }),
	).toBeTruthy();
	expect(overlay()).toBeNull();

	fireEvent.click(
		screen.getByRole("button", { name: "Fechar estatísticas" }),
	);
	expect(overlay()?.getAttribute("data-visible")).toBe("true");

	fireEvent.click(screen.getByRole("button", { name: "Episódios" }));
	expect(overlay()?.getAttribute("data-visible")).toBe("true");
});

it("supports +85s quick skip via s key, subtitle delay shortcuts, and next-episode countdown overlay", () => {
	const onEpisodeSelect = vi.fn();
	render(
		<QueryClientProvider client={new QueryClient()}>
			<MpvPlayer
				src="http://127.0.0.1:8080/stream"
				episodes={[
					{ id: "ep-1", number: 1, title: "Primeiro" },
					{ id: "ep-2", number: 2, title: "Segundo" },
				]}
				currentEpisodeIndex={0}
				onEpisodeSelect={onEpisodeSelect}
			/>
		</QueryClientProvider>,
	);

	fireEvent.keyDown(window, { key: "s" });
	expect(control).toHaveBeenCalledWith({ type: "seek", value: 120 });

	fireEvent.keyDown(window, { key: "]" });
	expect(control).toHaveBeenCalledWith({ type: "subtitleDelay", value: 0.1 });

	fireEvent.keyDown(window, { key: "\\" });
	expect(control).toHaveBeenCalledWith({ type: "subtitleDelay", value: 0 });
});

it("renders the monochrome next-episode countdown overlay when playback ends", () => {
	playback.ended = true;
	const onEpisodeSelect = vi.fn();
	render(
		<QueryClientProvider client={new QueryClient()}>
			<MpvPlayer
				src="http://127.0.0.1:8080/stream"
				episodes={[
					{ id: "ep-1", number: 1, title: "Primeiro" },
					{ id: "ep-2", number: 2, title: "O Retorno" },
				]}
				currentEpisodeIndex={0}
				onEpisodeSelect={onEpisodeSelect}
			/>
		</QueryClientProvider>,
	);

	const dialog = screen.getByRole("dialog", { name: "Próximo episódio" });
	expect(within(dialog).getByText(/Ep\. 2 · O Retorno/)).toBeTruthy();
	fireEvent.click(within(dialog).getByRole("button", { name: "Assistir agora" }));
	expect(onEpisodeSelect).toHaveBeenCalledWith(
		expect.objectContaining({ id: "ep-2", number: 2 }),
		1,
	);
});

it("lets users enter exact decimal volume values inline without showing a volume HUD pill", () => {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<MpvPlayer src="http://127.0.0.1:8080/stream" />
		</QueryClientProvider>,
	);

	const input = screen.getByRole("textbox", { name: "Percentual do volume" });
	expect((input as HTMLInputElement).value).toBe("100");

	fireEvent.focus(input);
	fireEvent.change(input, { target: { value: "12.5" } });
	fireEvent.blur(input);

	expect(control).toHaveBeenCalledWith({ type: "volume", value: 0.125 });
	expect(screen.queryByText(/Volume 13%/)).toBeNull();
	expect(screen.queryByRole("button", { name: "+85s" })).toBeNull();
});

it("shows the full-screen ended stage with next episode and back button when autoplay is cancelled", () => {
	playback.ended = true;
	const onEpisodeSelect = vi.fn();
	const onBack = vi.fn();
	render(
		<QueryClientProvider client={new QueryClient()}>
			<MpvPlayer
				src="http://127.0.0.1:8080/stream"
				title="Overgeared"
				episodes={[
					{ id: "ep-1", number: 1, title: "Classe Lendária" },
					{ id: "ep-2", number: 2, title: "O Retorno" },
				]}
				currentEpisodeIndex={0}
				onEpisodeSelect={onEpisodeSelect}
				onBack={onBack}
			/>
		</QueryClientProvider>,
	);

	// Cancelling the Up Next card transitions cleanly to the Waluna Ended Screen.
	const card = screen.getByRole("dialog", { name: "Próximo episódio" });
	fireEvent.click(within(card).getByRole("button", { name: "Cancelar" }));

	const endedStage = screen.getByRole("dialog", { name: "Overgeared" });
	expect(within(endedStage).getByText("Episódio 2 · O Retorno")).toBeTruthy();
	expect(within(endedStage).queryByText("Ep. 2")).toBeNull();
	fireEvent.click(within(endedStage).getByRole("button", { name: "Voltar" }));
	expect(onBack).toHaveBeenCalledOnce();
	fireEvent.click(
		within(endedStage).getByRole("button", { name: "Próximo episódio" }),
	);
	expect(onEpisodeSelect).toHaveBeenCalledWith(
		expect.objectContaining({ id: "ep-2", number: 2 }),
		1,
	);
});
