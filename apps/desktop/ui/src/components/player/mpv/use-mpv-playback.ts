import { invoke } from "@tauri-apps/api/core";
import {
	type RefObject,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import {
	reportPlayerFailure,
	reportPlayerMilestone,
} from "@/lib/observability-store";
import type { PlayerProps } from "../player-contract";
import type { MediaChapter } from "./episode-skips";

type Track = {
	id: string;
	kind: "audio" | "sub" | "video";
	label: string;
	language: string;
	codec: string;
	selected: boolean;
};
export type MpvState = {
	loaded: boolean;
	ended: boolean;
	paused: boolean;
	buffering: boolean;
	muted: boolean;
	time: number;
	duration: number;
	volume: number;
	speed: number;
	tracks: Track[];
	chapters?: MediaChapter[];
	firstFrame?: boolean;
	presentedFps?: number;
	presentedFrames?: number;
	frameDelivery?: "shared" | "ipc";
	stats?: MpvStats | null;
	error?: string | null;
};

type MpvStats = {
	videoCodec?: string | null;
	audioCodec?: string | null;
	resolution?: string | null;
	sourceFps?: number | null;
	voDrops?: number | null;
	decoderDrops?: number | null;
	bufferSeconds?: number | null;
	bufferBytes?: number | null;
	inputBytesPerSecond?: number | null;
	hardwareDecoder?: string | null;
	sharedFrames: boolean;
	details?: Record<string, string>;
};

type MpvControl =
	| { type: "pause" | "mute"; value: boolean }
	| {
			type:
				| "volume"
				| "speed"
				| "seek"
				| "audio"
				| "subtitleScale"
				| "subtitlePosition";
			value: number;
	  }
	| { type: "subtitle" | "video"; value: number | null };

const initialState: MpvState = {
	loaded: false,
	ended: false,
	paused: true,
	buffering: false,
	muted: false,
	time: 0,
	duration: 0,
	volume: 1,
	speed: 1,
	tracks: [],
};

export const FRAME_WIDTH = 1280;
export const FRAME_HEIGHT = 720;
const FRAME_BYTES = FRAME_WIDTH * FRAME_HEIGHT * 4;

type SharedBufferEvent = Event & {
	additionalData?: { walunaMpvSession?: number };
	getBuffer(): ArrayBuffer;
};
type SharedBufferWebview = EventTarget & {
	releaseBuffer(buffer: ArrayBuffer): void;
};

let nextId = Math.floor(Math.random() * 1_000_000_000);
let lifecycle = Promise.resolve();

export function useMpvPlayback(
	canvasRef: RefObject<HTMLCanvasElement | null>,
	url: string,
	{
		autoPlay,
		operationId,
		initialTimeSeconds,
		onPlaybackProgress,
		onPlaybackError,
		durationSecondsOverride,
	}: PlayerProps,
	showStats = false,
) {
	const [state, setState] = useState(initialState);
	const stateRef = useRef(state);
	stateRef.current = state;
	const active = useRef(0);
	const statsVisible = useRef(showStats);
	statsVisible.current = showStats;
	const controls = useRef(Promise.resolve());
	const [volumeOverride, setVolumeOverride] = useState<number | null>(null);
	const pendingVolume = useRef<{ id: number; value: number } | null>(null);
	const volumeBusy = useRef(false);
	const options = useRef({
		initialTimeSeconds,
		autoPlay,
		onPlaybackProgress,
		onPlaybackError,
		durationSecondsOverride,
	});
	options.current = {
		initialTimeSeconds,
		autoPlay,
		onPlaybackProgress,
		onPlaybackError,
		durationSecondsOverride,
	};

	const control = useCallback((message: MpvControl) => {
		const id = active.current;
		if (!id) return;
		if (message.type === "volume") {
			setVolumeOverride(message.value);
			pendingVolume.current = { id, value: message.value };
			if (volumeBusy.current) return;
			volumeBusy.current = true;
			void (async () => {
				try {
					while (pendingVolume.current) {
						const next = pendingVolume.current;
						pendingVolume.current = null;
						if (active.current === next.id) {
							controls.current = controls.current.then(async () => {
								if (active.current !== next.id) return;
								try {
									await invoke("waluna_mpv_control", {
										id: next.id,
										control: { type: "volume", value: next.value },
									});
								} catch {
									if (active.current === next.id && !pendingVolume.current)
										setVolumeOverride(null);
								}
							});
							await controls.current;
							await new Promise((resolve) => window.setTimeout(resolve, 32));
						}
					}
				} finally {
					volumeBusy.current = false;
				}
			})();
			return;
		}
		if (message.type === "mute" && message.value) {
			pendingVolume.current = null;
			setVolumeOverride(null);
		}
		controls.current = controls.current.then(async () => {
			if (active.current !== id) return;
			try {
				await invoke("waluna_mpv_control", { id, control: message });
				if (active.current === id && message.type === "seek") {
					options.current.onPlaybackProgress?.({
						event: "seek",
						currentTime: message.value,
						duration:
							stateRef.current.duration ||
							options.current.durationSecondsOverride ||
							0,
					});
					setState((previous) => ({
						...previous,
						time: message.value,
					}));
				}
			} catch (error) {
				if (active.current === id)
					setState((previous) => ({ ...previous, error: String(error) }));
			}
		});
	}, []);

	useEffect(() => {
		const pause = () => control({ type: "pause", value: true });
		window.addEventListener("waluna:desktop-hidden", pause);
		return () => window.removeEventListener("waluna:desktop-hidden", pause);
	}, [control]);

	useEffect(() => {
		const id = ++nextId;
		let cancelled = false;
		let frameRequest = 0;
		let stateTimer = 0;
		let drawTimer = 0;
		let previous = initialState;
		let tracksAt = 0;
		let statsAt = 0;
		let hasFrame = false;
		let playbackStarted = false;
		let sampledFrames = 0;
		let presentedFrames = 0;
		let frameDelivery: MpvState["frameDelivery"];
		let sampledAt = performance.now();
		let presentedFps: number | undefined;
		let lastReporter: PlayerProps["onPlaybackProgress"];
		let sharedData: ImageData | undefined;
		const webview = (
			window as Window & { chrome?: { webview?: SharedBufferWebview } }
		).chrome?.webview;
		const releaseShared = () => {
			if (sharedData)
				webview?.releaseBuffer(sharedData.data.buffer as ArrayBuffer);
			sharedData = undefined;
		};
		const receiveShared = (rawEvent: Event) => {
			const event = rawEvent as SharedBufferEvent;
			if (event.additionalData?.walunaMpvSession !== id) return;
			const buffer = event.getBuffer();
			if (cancelled || buffer.byteLength !== FRAME_BYTES) {
				webview?.releaseBuffer(buffer);
				return;
			}
			releaseShared();
			sharedData = new ImageData(
				new Uint8ClampedArray(buffer),
				FRAME_WIDTH,
				FRAME_HEIGHT,
			);
		};
		webview?.addEventListener("sharedbufferreceived", receiveShared);
		setState(initialState);
		setVolumeOverride(null);
		const canvas = canvasRef.current;
		const ctx = canvas?.getContext("2d", { alpha: false });
		ctx?.clearRect?.(0, 0, FRAME_WIDTH, FRAME_HEIGHT);
		const fail = (error: unknown) => {
			if (cancelled || active.current !== id) return;
			active.current = 0;
			reportPlayerFailure(operationId, error);
			const message = String(error);
			setState((old) => ({ ...old, error: message }));
			options.current.onPlaybackError?.(message);
			releaseShared();
			void invoke("waluna_mpv_close", { id }).catch(() => {});
		};

		const draw = async () => {
			if (cancelled || active.current !== id || !ctx) return;
			try {
				const buffer = await invoke<ArrayBuffer>("waluna_mpv_frame", {
					id,
					sharedReady: Boolean(sharedData),
				});
				if (cancelled || active.current !== id) return;
				const frame =
					buffer.byteLength === 1
						? sharedData
						: buffer.byteLength === FRAME_BYTES
							? new ImageData(
									new Uint8ClampedArray(buffer),
									FRAME_WIDTH,
									FRAME_HEIGHT,
								)
							: undefined;
				if (frame) {
					ctx.putImageData(frame, 0, 0);
					sampledFrames += 1;
					presentedFrames += 1;
					frameDelivery = buffer.byteLength === 1 ? "shared" : "ipc";
					if (!hasFrame) {
						hasFrame = true;
						setState((old) => ({ ...old, firstFrame: true }));
						if (previous.loaded)
							reportPlayerMilestone(operationId, "first_frame");
					}
				}
				const schedule = () => {
					frameRequest = window.requestAnimationFrame(() => {
						void draw();
					});
				};
				if (
					previous.loaded &&
					(previous.paused || previous.buffering || previous.ended)
				) {
					drawTimer = window.setTimeout(schedule, 100);
				} else {
					schedule();
				}
			} catch (error) {
				fail(error);
			}
		};
		const poll = async () => {
			if (cancelled || active.current !== id) return;
			const tracks = performance.now() >= tracksAt;
			if (!statsVisible.current) statsAt = 0;
			const stats = statsVisible.current && performance.now() >= statsAt;
			try {
				const snapshot = await invoke<MpvState>("waluna_mpv_state", {
					id,
					tracks,
					stats,
				});
				if (cancelled || active.current !== id) return;
				if (tracks)
					tracksAt = performance.now() + (snapshot.loaded ? 1500 : 500);
				if (stats) statsAt = performance.now() + (snapshot.loaded ? 1500 : 500);
				const now = performance.now();
				if (now - sampledAt >= 1000) {
					presentedFps =
						snapshot.paused || snapshot.buffering
							? undefined
							: (sampledFrames * 1000) / (now - sampledAt);
					sampledAt = now;
					sampledFrames = 0;
				}
				const next = {
					...snapshot,
					tracks: snapshot.tracks ?? previous.tracks,
					chapters: snapshot.chapters ?? previous.chapters,
					firstFrame: hasFrame,
					presentedFps,
					presentedFrames: stats ? presentedFrames : previous.presentedFrames,
					frameDelivery,
					stats: snapshot.stats ?? previous.stats,
				};
				const report = options.current.onPlaybackProgress;
				lastReporter = report;
				const duration =
					next.duration || options.current.durationSecondsOverride || 0;
				if (next.loaded && !previous.loaded) {
					if (hasFrame) reportPlayerMilestone(operationId, "first_frame");
					report?.({
						event: "loadedmetadata",
						currentTime: next.time,
						duration,
					});
				}
				if (
					next.loaded &&
					(next.paused !== previous.paused ||
						(!previous.loaded && !next.paused))
				) {
					if (!next.paused && !playbackStarted) {
						playbackStarted = true;
						reportPlayerMilestone(operationId, "playback_started");
					}
					report?.({
						event: next.paused ? "pause" : "play",
						currentTime: next.time,
						duration,
					});
				}
				if (next.ended && !previous.ended)
					report?.({
						event: "ended",
						currentTime: duration || next.time,
						duration,
					});
				else if (
					next.loaded &&
					Math.floor(next.time) !== Math.floor(previous.time)
				)
					report?.({ event: "timeupdate", currentTime: next.time, duration });
				previous = next;
				setState((old) =>
					Object.keys(next).every(
						(key) => old[key as keyof MpvState] === next[key as keyof MpvState],
					)
						? old
						: next,
				);
				if (!volumeBusy.current && !pendingVolume.current)
					setVolumeOverride((volume) =>
						volume !== null && Math.abs(volume - next.volume) < 0.005
							? null
							: volume,
					);
				if (next.error) {
					fail(next.error);
					return;
				}
				stateTimer = window.setTimeout(() => {
					void poll();
				}, 200);
			} catch (error) {
				fail(error);
			}
		};

		lifecycle = lifecycle.then(async () => {
			if (cancelled) return;
			if (!url || !ctx) {
				const message = "Não foi possível abrir a mídia no player.";
				setState({
					...initialState,
					error: message,
				});
				options.current.onPlaybackError?.(message);
				return;
			}
			try {
				await invoke("waluna_mpv_open", {
					id,
					url,
					start: options.current.initialTimeSeconds ?? 0,
					autoplay:
						options.current.autoPlay !== false &&
						!document.documentElement.hasAttribute("data-waluna-window-hidden"),
				});
				if (cancelled) {
					void invoke("waluna_mpv_close", { id }).catch(() => {});
					return;
				}
				active.current = id;
				if (document.documentElement.hasAttribute("data-waluna-window-hidden")) {
					control({ type: "pause", value: true });
				}
				reportPlayerMilestone(operationId, "player_created");
				void draw();
				void poll();
			} catch (error) {
				if (cancelled) {
					releaseShared();
					return;
				}
				active.current = id;
				fail(error);
			}
		});

		return () => {
			cancelled = true;
			if (active.current === id) active.current = 0;
			window.cancelAnimationFrame(frameRequest);
			window.clearTimeout(stateTimer);
			window.clearTimeout(drawTimer);
			releaseShared();
			if (pendingVolume.current?.id === id) pendingVolume.current = null;
			if (
				previous.loaded &&
				!previous.paused &&
				!previous.ended &&
				previous.time > 0
			)
				lastReporter?.({
					event: "pause",
					currentTime: previous.time,
					duration: previous.duration,
				});
			lifecycle = lifecycle.then(async () => {
				try {
					await invoke<void>("waluna_mpv_close", { id });
				} catch {
					// The native webview navigation handler also tears down the old document.
				} finally {
					webview?.removeEventListener("sharedbufferreceived", receiveShared);
				}
			});
		};
	}, [canvasRef, url, operationId]);

	return {
		state:
			volumeOverride === null
				? state
				: {
						...state,
						volume: volumeOverride,
						muted: volumeOverride > 0 ? false : state.muted,
					},
		control,
	};
}
