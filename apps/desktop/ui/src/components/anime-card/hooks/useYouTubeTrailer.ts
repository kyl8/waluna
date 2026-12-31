import { useCallback, useEffect, useRef, useState } from "react";
import { requestPauseOstPlayer } from "@/features/ost/context/ost-player-context";
import {
	getAppPerformanceLifecycleSnapshot,
	subscribeAppPerformanceLifecycle,
} from "@/lib/app-performance-lifecycle";
import { buildTrailerSrc, ytCommand } from "../utils/youtube-player";

interface YouTubeTrailerOptions {
	loop?: boolean;
}

type YouTubePlaybackState =
	| "idle"
	| "ready"
	| "playing"
	| "paused"
	| "buffering"
	| "ended";

interface YouTubeProgress {
	currentTime: number;
	duration: number;
}

const DEFAULT_TRAILER_VOLUME = 50;

export function useYouTubeTrailer(
	trailerId?: string,
	options: YouTubeTrailerOptions = {},
) {
	const iframeRef = useRef<HTMLIFrameElement | null>(null);
	const listenIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
	const failTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const [loaded, setLoaded] = useState(false);
	const [failed, setFailed] = useState(false);
	const [muted, setMuted] = useState(true);
	const [volume, setVolumeState] = useState(DEFAULT_TRAILER_VOLUME);
	const lastAudibleVolumeRef = useRef(DEFAULT_TRAILER_VOLUME);
	const [progress, setProgress] = useState<YouTubeProgress>({
		currentTime: 0,
		duration: 0,
	});
	const [playbackState, setPlaybackState] =
		useState<YouTubePlaybackState>("idle");

	const clearListenInterval = useCallback(() => {
		if (!listenIntervalRef.current) return;
		clearInterval(listenIntervalRef.current);
		listenIntervalRef.current = null;
	}, []);

	const clearFailTimer = useCallback(() => {
		if (!failTimerRef.current) return;
		clearTimeout(failTimerRef.current);
		failTimerRef.current = null;
	}, []);

	useEffect(() => {
		function applyPlayerState(playerState?: number) {
			switch (playerState) {
				case 0:
					setLoaded(false);
					setPlaybackState("ended");
					break;
				case 1:
					clearFailTimer();
					setLoaded(true);
					setFailed(false);
					setPlaybackState("playing");
					break;
				case 2:
					setPlaybackState("paused");
					break;
				case 3:
					setPlaybackState("buffering");
					break;
				default:
					break;
			}
		}

		function handleMessage(event: MessageEvent) {
			if (
				event.origin !== "https://www.youtube-nocookie.com" &&
				event.origin !== "https://www.youtube.com"
			) {
				return;
			}
			if (
				iframeRef.current?.contentWindow &&
				event.source !== iframeRef.current.contentWindow
			) {
				return;
			}
			clearListenInterval();

			try {
				const json = JSON.parse(event.data as string) as {
					event: string;
					info?: {
						currentTime?: number;
						duration?: number;
						videoData?: { isPlayable?: boolean };
						playerState?: number;
					};
				};
				if (json.event === "onError") {
					clearFailTimer();
					setFailed(true);
					setLoaded(false);
					setPlaybackState("idle");
					return;
				}
				if (json.event === "onReady") {
					setPlaybackState("ready");
					ytCommand(iframeRef.current, "setVolume", [
						lastAudibleVolumeRef.current,
					]);
					ytCommand(iframeRef.current, "mute");
					ytCommand(iframeRef.current, "playVideo");
				}
				if (json.event === "initialDelivery") {
					if (json.info?.videoData?.isPlayable === false) {
						clearFailTimer();
						setFailed(true);
						setLoaded(false);
						setPlaybackState("idle");
						return;
					}
					applyPlayerState(json.info?.playerState);
				}
				if (json.event === "infoDelivery") {
					if (
						typeof json.info?.currentTime === "number" ||
						typeof json.info?.duration === "number"
					) {
						setProgress((current) => ({
							currentTime:
								typeof json.info?.currentTime === "number"
									? json.info.currentTime
									: current.currentTime,
							duration:
								typeof json.info?.duration === "number"
									? json.info.duration
									: current.duration,
						}));
					}

					applyPlayerState(json.info?.playerState);
				}
			} catch {
				// YouTube can send non-JSON widget noise.
			}
		}

		window.addEventListener("message", handleMessage);
		return () => window.removeEventListener("message", handleMessage);
	}, [clearFailTimer, clearListenInterval]);

	useEffect(() => {
		setLoaded(false);
		setFailed(false);
		setMuted(true);
		setProgress({ currentTime: 0, duration: 0 });
		setPlaybackState("idle");
		clearListenInterval();
		clearFailTimer();

		if (!trailerId) return;
		failTimerRef.current = setTimeout(() => {
			setFailed(true);
			setLoaded(false);
		}, 8000);

		return () => {
			clearListenInterval();
			clearFailTimer();
		};
	}, [clearFailTimer, clearListenInterval, trailerId]);

	const handleIframeLoad = useCallback(() => {
		clearListenInterval();
		const pump = () => {
			iframeRef.current?.contentWindow?.postMessage(
				'{"event":"listening","id":1,"channel":"widget"}',
				"*",
			);
		};
		pump();
		// Re-send every 3 s in case the widget proxy resets (some YT embeds
		// drop the handshake on navigation).  100 ms was burning CPU for no
		// visual gain — the widget API processes the first "listening" frame
		// immediately.
		listenIntervalRef.current = setInterval(pump, 3000);
	}, [clearListenInterval]);

	useEffect(() => {
		const pauseWhenInactive = () => {
			if (getAppPerformanceLifecycleSnapshot().uiActive) return;
			clearListenInterval();
			ytCommand(iframeRef.current, "pauseVideo");
		};
		pauseWhenInactive();
		return subscribeAppPerformanceLifecycle(pauseWhenInactive);
	}, [clearListenInterval]);

	const toggleMute = useCallback(() => {
		if (muted) {
			requestPauseOstPlayer();
			const restoredVolume = volume > 0 ? volume : lastAudibleVolumeRef.current;
			ytCommand(iframeRef.current, "setVolume", [restoredVolume]);
			ytCommand(iframeRef.current, "unMute");
			ytCommand(iframeRef.current, "playVideo");
			setVolumeState(restoredVolume);
		} else {
			ytCommand(iframeRef.current, "mute");
		}
		setMuted((current) => !current);
	}, [muted, volume]);

	const setVolume = useCallback((nextVolume: number) => {
		const normalizedVolume = Math.max(0, Math.min(100, Math.round(nextVolume)));
		setVolumeState(normalizedVolume);
		ytCommand(iframeRef.current, "setVolume", [normalizedVolume]);

		if (normalizedVolume === 0) {
			ytCommand(iframeRef.current, "mute");
			setMuted(true);
			return;
		}

		requestPauseOstPlayer();
		lastAudibleVolumeRef.current = normalizedVolume;
		ytCommand(iframeRef.current, "unMute");
		ytCommand(iframeRef.current, "playVideo");
		setMuted(false);
	}, []);

	const replay = useCallback(() => {
		ytCommand(iframeRef.current, "seekTo", [0, true]);
		ytCommand(iframeRef.current, "setVolume", [volume]);
		ytCommand(iframeRef.current, muted ? "mute" : "unMute");
		ytCommand(iframeRef.current, "playVideo");
		setProgress((current) => ({ ...current, currentTime: 0 }));
		setPlaybackState("buffering");
	}, [muted, volume]);

	const hasTrailer = Boolean(trailerId) && !failed;
	return {
		iframeRef,
		loaded,
		muted,
		volume,
		progress,
		playbackState,
		hasTrailer,
		trailerSrc: buildTrailerSrc(trailerId, hasTrailer, options),
		handleIframeLoad,
		replay,
		setVolume,
		toggleMute,
	};
}
