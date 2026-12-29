import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { PlayerProps } from "@/components/player/player-contract";
import type { WatchPlayerPanelProps } from "../types/watch-player-panel.types";
import { WatchPlayerPanel } from "./watch-player-panel";

vi.mock("@/components/player/mpv/mpv-player", () => ({
	MpvPlayer: ({ initialTimeSeconds, logo }: PlayerProps) => (
		<div data-testid="mpv-start" data-logo={logo ?? ""}>
			{initialTimeSeconds ?? 0}
		</div>
	),
}));

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const panelProps: WatchPlayerPanelProps = {
	resolvingStream: false,
	playerSrc: "/stream.mp4",
	title: "Mushishi",
	episodeTitle: "O Assento Verde",
	episodes: [],
	currentEpisodeIndex: 0,
	subtitles: [],
	audioTracks: [],
	qualities: [],
	durationSecondsOverride: null,
	autoPlay: true,
	onBack: vi.fn(),
	onEpisodeSelect: vi.fn(),
	onNextEpisode: vi.fn(),
	onPlaybackError: vi.fn(),
};

it.each([
	["Continuar de onde parei", 136],
	["Do começo", 0],
] as const)("opens libmpv only after choosing %s", async (action, start) => {
	vi.stubGlobal("__WALUNA_DESKTOP", true);
	const onResume = vi.fn();
	const onStartOver = vi.fn();
	const { rerender } = render(
		<WatchPlayerPanel
			{...panelProps}
			resumePrompt={{ timeLabel: "2:16", onResume, onStartOver }}
		/>,
	);
	const stage = screen.getByRole("region", { name: "Player de vídeo" });
	expect(stage.parentElement).toBe(document.body);
	expect(screen.getByText("2:16")).toBeTruthy();
	expect(screen.queryByText("Carregando vídeo…")).toBeNull();
	expect(screen.queryByTestId("mpv-start")).toBeNull();
	expect(document.activeElement).toBe(
		screen.getByRole("button", { name: "Continuar de onde parei" }),
	);

	fireEvent.click(screen.getByRole("button", { name: action }));
	expect(onResume).toHaveBeenCalledTimes(start ? 1 : 0);
	expect(onStartOver).toHaveBeenCalledTimes(start ? 0 : 1);
	rerender(
		<WatchPlayerPanel {...panelProps} initialTimeSeconds={start || null} />,
	);
	expect((await screen.findByTestId("mpv-start")).textContent).toBe(
		String(start),
	);
});

it("picks once per playback and reads a new list when the episode changes", async () => {
	vi.stubGlobal("__WALUNA_DESKTOP", true);
	vi.spyOn(Math, "random").mockReturnValue(0.99);
	const first = "/brand/emotes/uneasy.webp";
	const second = "/brand/emotes/closed-eyes.webp";
	const fetch = vi
		.fn()
		.mockResolvedValueOnce(
			Response.json([
				"/brand/emotes/distant.webp",
				first,
				"/loading/intro.gif",
			]),
		)
		.mockResolvedValueOnce(Response.json([second]));
	vi.stubGlobal("fetch", fetch);
	const opening = { ...panelProps, resolvingStream: true };
	const { rerender } = render(<WatchPlayerPanel {...opening} />);
	const artwork = () => screen.getByRole("status").querySelector("img");
	await waitFor(() => expect(artwork()?.getAttribute("src")).toBe(first));
	rerender(<WatchPlayerPanel {...opening} episodeTitle="Título corrigido" />);
	expect(fetch).toHaveBeenCalledTimes(1);
	expect(artwork()?.getAttribute("src")).toBe(first);

	rerender(<WatchPlayerPanel {...opening} currentEpisodeIndex={1} />);
	await waitFor(() => expect(artwork()?.getAttribute("src")).toBe(second));
	expect(fetch).toHaveBeenCalledTimes(2);
	const image = artwork();
	if (!image) throw new Error("Expected selected loading artwork");
	fireEvent.error(image);
	expect(artwork()?.getAttribute("src")).toBe("/brand/loading.webp");
	expect(screen.getByText("Carregando vídeo…")).toBeTruthy();
});

it("passes the anime logo to the desktop player and embed controls", async () => {
	vi.stubGlobal("__WALUNA_DESKTOP", true);
	const logo = "https://assets.fanart.tv/fanart/tv/1/clearlogo/mushishi.png";
	const { rerender } = render(<WatchPlayerPanel {...panelProps} logo={logo} />);

	const player = await screen.findByTestId("mpv-start");
	expect(player.getAttribute("data-logo")).toBe(logo);

	rerender(
		<WatchPlayerPanel
			{...panelProps}
			embedUrl="https://example.com/embed"
			logo={logo}
		/>,
	);
	expect(screen.getByRole("img", { name: "Mushishi" })).toBeTruthy();
});

it("keeps showing the loading stage instead of a blank black screen when playerSrc is empty", () => {
	vi.stubGlobal("__WALUNA_DESKTOP", true);
	render(
		<WatchPlayerPanel
			{...panelProps}
			resolvingStream={false}
			playerSrc={{ src: "", type: "video/mp4" }}
		/>,
	);
	expect(screen.getByRole("region", { name: "Player de vídeo" })).toBeTruthy();
	expect(screen.getByText("Carregando vídeo…")).toBeTruthy();
	expect(screen.queryByTestId("mpv-start")).toBeNull();
});

it("renders the modern fullscreen Waluna error stage with back and retry actions on desktop", () => {
	vi.stubGlobal("__WALUNA_DESKTOP", true);
	const onBack = vi.fn();
	const onRetry = vi.fn();
	render(
		<WatchPlayerPanel
			{...panelProps}
			resolvingStream={false}
			externalStreamFailed
			externalStreamError="Nenhum stream válido foi encontrado"
			onBack={onBack}
			onRetryExternalStream={onRetry}
		/>,
	);
	const stage = screen.getByRole("region", { name: "Erro de reprodução" });
	expect(stage.parentElement).toBe(document.body);
	fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
	expect(onRetry).toHaveBeenCalledTimes(1);
	fireEvent.click(screen.getAllByRole("button", { name: "Voltar" })[0]);
	expect(onBack).toHaveBeenCalledTimes(1);
});
