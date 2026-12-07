import { useEffect, useRef } from "react";
import type { PlaybackProgressSnapshot } from "@/components/player/player-contract";

interface UseEmbedPlaybackProgressArgs {
	enabled: boolean;
	initialTimeSeconds?: number | null;
	durationSeconds?: number | null;
	onPlaybackProgress?: (snapshot: PlaybackProgressSnapshot) => void;
}

export function useEmbedPlaybackProgress({
	enabled,
	initialTimeSeconds,
	durationSeconds,
	onPlaybackProgress,
}: UseEmbedPlaybackProgressArgs) {
	const startedAtRef = useRef(0);
	const initialRef = useRef(0);
	const onProgressRef = useRef(onPlaybackProgress);

	useEffect(() => {
		onProgressRef.current = onPlaybackProgress;
	}, [onPlaybackProgress]);

	useEffect(() => {
		if (!enabled || !onProgressRef.current) return;

		let cancelled = false;
		startedAtRef.current = Date.now();
		initialRef.current = Math.max(0, Number(initialTimeSeconds || 0));
		const duration = Math.max(0, Number(durationSeconds || 0));

		const snapshot = (event: PlaybackProgressSnapshot["event"]) => {
			const elapsed = (Date.now() - startedAtRef.current) / 1000;
			onProgressRef.current?.({
				event,
				currentTime: initialRef.current + Math.max(0, elapsed),
				duration,
			});
		};

		queueMicrotask(() => {
			if (cancelled) return;
			snapshot("loadedmetadata");
			snapshot("play");
		});

		const interval = window.setInterval(() => snapshot("timeupdate"), 5000);

		return () => {
			cancelled = true;
			window.clearInterval(interval);
			snapshot("pause");
		};
	}, [durationSeconds, enabled, initialTimeSeconds]);
}
