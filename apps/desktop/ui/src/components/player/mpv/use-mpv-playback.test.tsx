import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useMpvPlayback } from "./use-mpv-playback";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock("@tauri-apps/api/core", () => ({ invoke }));

afterEach(() => {
	cleanup();
	invoke.mockClear();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

it("reuses the shared frame and explicitly releases it on exit", async () => {
	const webview = Object.assign(new EventTarget(), { releaseBuffer: vi.fn() });
	vi.stubGlobal("chrome", { webview });
	vi.stubGlobal(
		"ImageData",
		class {
			constructor(readonly data: Uint8ClampedArray) {}
		},
	);
	const putImageData = vi.fn();
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
		() => ({ putImageData }) as unknown as CanvasRenderingContext2D,
	);
	invoke.mockImplementation(async (command: string, args) => {
		if (command === "waluna_mpv_state")
			return { loaded: true, paused: false, volume: 1, tracks: [] };
		if (command === "waluna_mpv_frame")
			return new ArrayBuffer(args.sharedReady ? 1 : 0);
	});
	function Player() {
		const canvas = useRef<HTMLCanvasElement>(null);
		useMpvPlayback(canvas, "http://127.0.0.1:8080/stream", { src: "" });
		return <canvas ref={canvas} />;
	}
	const mounted = render(<Player />);
	await waitFor(() =>
		expect(invoke).toHaveBeenCalledWith("waluna_mpv_open", expect.anything()),
	);
	const id = invoke.mock.calls.find(
		([command]) => command === "waluna_mpv_open",
	)?.[1].id;
	const frame = new ArrayBuffer(1280 * 720 * 4);
	act(() =>
		webview.dispatchEvent(
			Object.assign(new Event("sharedbufferreceived"), {
				additionalData: { walunaMpvSession: id },
				getBuffer: () => frame,
			}),
		),
	);
	await waitFor(() =>
		expect(putImageData).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({ buffer: frame }),
			}),
			0,
			0,
		),
	);
	mounted.unmount();
	expect(webview.releaseBuffer).toHaveBeenCalledWith(frame);
	await waitFor(() =>
		expect(invoke).toHaveBeenCalledWith("waluna_mpv_close", { id }),
	);
});

it("moves volume immediately and drops intermediate positions while IPC is busy", async () => {
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
		() => ({}) as CanvasRenderingContext2D,
	);
	let resolveFirst: () => void = () => {};
	const first = new Promise<void>((done) => {
		resolveFirst = done;
	});
	const sent: number[] = [];
	invoke.mockImplementation(async (command: string, args) => {
		if (command === "waluna_mpv_state")
			return { loaded: true, paused: true, volume: 1, tracks: [] };
		if (command === "waluna_mpv_frame") return new ArrayBuffer(0);
		if (command === "waluna_mpv_control" && args.control.type === "volume") {
			sent.push(args.control.value);
			if (sent.length === 1) await first;
		}
	});
	let change: (value: number) => void = () => {};
	function Player() {
		const canvas = useRef<HTMLCanvasElement>(null);
		const { state, control } = useMpvPlayback(
			canvas,
			"http://127.0.0.1:8080/stream",
			{ src: "" },
		);
		change = (value) => control({ type: "volume", value });
		return (
			<>
				<canvas ref={canvas} />
				<output>{state.volume}</output>
			</>
		);
	}
	render(<Player />);
	await waitFor(() =>
		expect(invoke).toHaveBeenCalledWith("waluna_mpv_state", expect.anything()),
	);
	act(() => {
		change(0.2);
		change(0.3);
		change(0.4);
		change(0.5);
	});
	expect(screen.getByText("0.5")).toBeTruthy();
	await waitFor(() => expect(sent).toEqual([0.2]));
	resolveFirst();
	await waitFor(() => expect(sent).toEqual([0.2, 0.5]));
});

it("pauses the native session when Waluna hides, then closes it on unmount", async () => {
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
		() => ({}) as CanvasRenderingContext2D,
	);
	invoke.mockImplementation(async (command: string) => {
		if (command === "waluna_mpv_frame") return new ArrayBuffer(0);
		if (command === "waluna_mpv_state")
			return { loaded: true, time: 4, duration: 120, tracks: [] };
	});

	function Player() {
		const canvas = useRef<HTMLCanvasElement>(null);
		useMpvPlayback(canvas, "http://127.0.0.1:8080/stream", { src: "" });
		return <canvas ref={canvas} />;
	}

	const mounted = render(<Player />);
	await waitFor(() =>
		expect(invoke).toHaveBeenCalledWith(
			"waluna_mpv_state",
			expect.objectContaining({ id: expect.any(Number) }),
		),
	);
	const id = invoke.mock.calls.find(
		([command]) => command === "waluna_mpv_open",
	)?.[1].id;
	expect(id).toBeDefined();

	act(() => window.dispatchEvent(new Event("waluna:desktop-hidden")));
	await waitFor(() =>
		expect(invoke).toHaveBeenCalledWith("waluna_mpv_control", {
			id,
			control: { type: "pause", value: true },
		}),
	);
	mounted.unmount();
	await waitFor(() =>
		expect(invoke).toHaveBeenCalledWith("waluna_mpv_close", { id }),
	);
});

it("collects detailed stats only while open without restarting the native session", async () => {
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
		() => ({}) as CanvasRenderingContext2D,
	);
	invoke.mockImplementation(async (command: string) => {
		if (command === "waluna_mpv_frame") return new ArrayBuffer(0);
		if (command === "waluna_mpv_state")
			return { loaded: true, paused: true, duration: 120, tracks: [] };
	});
	function Player({ showStats }: { showStats: boolean }) {
		const canvas = useRef<HTMLCanvasElement>(null);
		useMpvPlayback(
			canvas,
			"http://127.0.0.1:8080/stream",
			{ src: "" },
			showStats,
		);
		return <canvas ref={canvas} />;
	}
	const { rerender } = render(<Player showStats={false} />);
	const statsCalls = () =>
		invoke.mock.calls.filter(([command]) => command === "waluna_mpv_state");
	await waitFor(() => expect(statsCalls().at(-1)?.[1].stats).toBe(false));
	rerender(<Player showStats />);
	await waitFor(() => expect(statsCalls().at(-1)?.[1].stats).toBe(true));
	rerender(<Player showStats={false} />);
	await waitFor(() => expect(statsCalls().at(-1)?.[1].stats).toBe(false));
	expect(
		invoke.mock.calls.filter(([command]) => command === "waluna_mpv_open"),
	).toHaveLength(1);
});

it("runs in native wid mode without canvas frame polling and marks firstFrame when loaded", async () => {
	const webview = Object.assign(new EventTarget(), { releaseBuffer: vi.fn() });
	vi.stubGlobal("chrome", { webview });
	invoke.mockImplementation(async (command: string) => {
		if (command === "waluna_mpv_open") return { renderMode: "wid" };
		if (command === "waluna_mpv_state")
			return {
				loaded: true,
				paused: false,
				time: 1.5,
				duration: 120,
				volume: 1,
				speed: 1,
				tracks: [],
				renderMode: "wid",
				videoAspect: 16 / 9,
			};
	});
	function Player() {
		const canvas = useRef<HTMLCanvasElement>(null);
		const { state } = useMpvPlayback(
			canvas,
			"http://127.0.0.1:8080/stream",
			{ src: "" },
		);
		return (
			<output>
				{`${state.renderMode ?? "none"}:${String(state.firstFrame)}:${state.frameDelivery ?? "none"}`}
			</output>
		);
	}
	render(<Player />);
	await waitFor(() => expect(screen.getByText("wid:true:wid")).toBeTruthy());
	expect(
		invoke.mock.calls.filter(([command]) => command === "waluna_mpv_frame"),
	).toHaveLength(0);
});

it("coalesces rapid seeks and drops intermediate values while IPC is busy", async () => {
	let resolveFirst: () => void = () => {};
	const first = new Promise<void>((done) => {
		resolveFirst = done;
	});
	const sent: number[] = [];
	const progressEvents: number[] = [];
	invoke.mockImplementation(async (command: string, args) => {
		if (command === "waluna_mpv_open") return { renderMode: "wid" };
		if (command === "waluna_mpv_state")
			return {
				loaded: true,
				paused: false,
				time: 0,
				duration: 300,
				volume: 1,
				speed: 1,
				tracks: [],
				renderMode: "wid",
			};
		if (command === "waluna_mpv_control" && args.control.type === "seek") {
			sent.push(args.control.value);
			if (sent.length === 1) await first;
		}
	});
	let seekTo: (value: number) => void = () => {};
	function Player() {
		const canvas = useRef<HTMLCanvasElement>(null);
		const { state, control } = useMpvPlayback(
			canvas,
			"http://127.0.0.1:8080/stream",
			{
				src: "",
				onPlaybackProgress: (event) => {
					if (event.event === "seek") progressEvents.push(event.currentTime);
				},
			},
		);
		seekTo = (value) => control({ type: "seek", value });
		return <output>{state.time}</output>;
	}
	render(<Player />);
	await waitFor(() =>
		expect(invoke).toHaveBeenCalledWith("waluna_mpv_state", expect.anything()),
	);
	act(() => {
		seekTo(10);
		seekTo(25);
		seekTo(40);
		seekTo(55);
	});
	expect(screen.getByText("55")).toBeTruthy();
	await waitFor(() => expect(sent).toEqual([10]));
	resolveFirst();
	await waitFor(() => expect(sent).toEqual([10, 55]));
	expect(progressEvents).toEqual([10, 55]);
});
