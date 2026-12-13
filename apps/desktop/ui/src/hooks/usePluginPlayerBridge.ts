import { useCallback, useEffect, useMemo, useRef } from "react";
import { rustFetch as fetch, getApiUrl } from "@/server/utils";

interface PluginPlayerContext {
	anime?: {
		title?: string;
		romajiTitle?: string;
		englishTitle?: string;
		anilistId?: number | string;
		coverImage?: string;
		bannerImage?: string;
		format?: string;
		totalEpisodes?: number;
		trailerUrl?: string;
	} | null;
	episode?: {
		number?: number;
		title?: string;
		image?: string;
		source?: string;
	} | null;
	stream?: {
		type?: string;
		quality?: string;
	} | null;
}

interface PlaybackState {
	currentTime: number;
	duration: number;
	paused: boolean;
}

const TIMEUPDATE_THROTTLE_MS = 10000;

/**
 * Ponte frontend → backend para o sistema de plugins.
 * Envia eventos do player para `POST /plugins/context/update`.
 * Usa navigator.sendBeacon quando possível para zero memory leak.
 */
export function usePluginPlayerBridge(options: {
	context?: PluginPlayerContext;
}) {
	const { context } = options;
	const lastTimeupdateRef = useRef(0);
	const contextRef = useRef(context);

	useEffect(() => {
		contextRef.current = context;
	}, [context]);

	const sendEvent = useCallback((type: string, playback?: PlaybackState) => {
		const ctx = contextRef.current;
		const body: Record<string, unknown> = { type };
		if (playback) body.playback = playback;
		if (ctx?.anime) body.anime = ctx.anime;
		if (ctx?.episode) body.episode = ctx.episode;
		if (ctx?.stream) body.stream = ctx.stream;

		fetch(`${getApiUrl()}/plugins/context/update`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
			keepalive: true,
		})
			.then((r) => r.body?.cancel())
			.catch(() => {});
	}, []);

	const sendTimeupdate = useCallback(
		(currentTime: number, duration: number, paused: boolean) => {
			const now = Date.now();
			if (now - lastTimeupdateRef.current < TIMEUPDATE_THROTTLE_MS) return;
			lastTimeupdateRef.current = now;
			sendEvent("playback:timeupdate", { currentTime, duration, paused });
		},
		[sendEvent],
	);

	const sendPlay = useCallback(
		(currentTime: number, duration: number) => {
			sendEvent("playback:start", { currentTime, duration, paused: false });
		},
		[sendEvent],
	);

	const sendPause = useCallback(
		(currentTime: number, duration: number) => {
			sendEvent("playback:pause", { currentTime, duration, paused: true });
		},
		[sendEvent],
	);

	const sendResume = useCallback(
		(currentTime: number, duration: number) => {
			sendEvent("playback:resume", { currentTime, duration, paused: false });
		},
		[sendEvent],
	);

	const sendMetadataReady = useCallback(
		(currentTime: number, duration: number, paused: boolean) => {
			lastTimeupdateRef.current = Date.now();
			sendEvent("playback:timeupdate", { currentTime, duration, paused });
		},
		[sendEvent],
	);

	const sendSeek = useCallback(
		(currentTime: number, duration: number, paused = false) => {
			sendEvent("playback:seek", { currentTime, duration, paused });
		},
		[sendEvent],
	);

	const sendEnded = useCallback(() => {
		sendEvent("playback:ended");
	}, [sendEvent]);

	const sendEpisodeChanged = useCallback(() => {
		sendEvent("playback:episode_changed");
	}, [sendEvent]);

	return useMemo(
		() => ({
			sendTimeupdate,
			sendPlay,
			sendPause,
			sendResume,
			sendMetadataReady,
			sendSeek,
			sendEnded,
			sendEpisodeChanged,
			sendEvent,
		}),
		[
			sendTimeupdate,
			sendPlay,
			sendPause,
			sendResume,
			sendMetadataReady,
			sendSeek,
			sendEnded,
			sendEpisodeChanged,
			sendEvent,
		],
	);
}
