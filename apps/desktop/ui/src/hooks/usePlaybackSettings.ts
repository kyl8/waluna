import { useCallback, useEffect, useState } from "react";
import {
	getSettings,
	updateSettings,
	type WalunaSettings,
} from "@/lib/settings";

export type PlaybackSettings = WalunaSettings["playback"];

export function usePlaybackSettings() {
	const [playback, setPlayback] = useState<PlaybackSettings>(
		() => getSettings().playback,
	);

	useEffect(() => {
		const sync = () => setPlayback(getSettings().playback);
		window.addEventListener("waluna-settings-changed", sync);
		return () => window.removeEventListener("waluna-settings-changed", sync);
	}, []);

	const patchPlayback = useCallback(
		(partial: Partial<PlaybackSettings>) => {
			setPlayback((prev) => ({ ...prev, ...partial }));
			void updateSettings({ playback: partial }).catch(() => {
				setPlayback(getSettings().playback);
			});
		},
		[],
	);

	return { playback, patchPlayback };
}
