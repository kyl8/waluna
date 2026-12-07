import { type Dispatch, type SetStateAction, useEffect } from "react";
import { shouldIgnorePlayerShortcut } from "../../utils/player-dom";
import type { BottomPopup, SettingsPage } from "../luna-player.types";
import { clamp } from "../luna-player-utils";

interface UseLunaKeyboardShortcutsOptions {
	onTogglePlay: () => void;
	onToggleFullscreen: () => void;
	onSeekBy: (seconds: number) => void;
	onFlashSeek: (direction: "fwd" | "bwd") => void;
	onResetIdle: () => void;
	setMuted: Dispatch<SetStateAction<boolean>>;
	setVolume: Dispatch<SetStateAction<number>>;
	setShowStats: Dispatch<SetStateAction<boolean>>;
	setBottomPopup: Dispatch<SetStateAction<BottomPopup>>;
	setSettingsPage: Dispatch<SetStateAction<SettingsPage>>;
	setShowEpisodes: Dispatch<SetStateAction<boolean>>;
}

export function useLunaKeyboardShortcuts({
	onTogglePlay,
	onToggleFullscreen,
	onSeekBy,
	onFlashSeek,
	onResetIdle,
	setMuted,
	setVolume,
	setShowStats,
	setBottomPopup,
	setSettingsPage,
	setShowEpisodes,
}: UseLunaKeyboardShortcutsOptions) {
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (shouldIgnorePlayerShortcut(event)) return;

			switch (event.key.toLowerCase()) {
				case " ":
				case "c":
					event.preventDefault();
					onTogglePlay();
					break;
				case "f":
					event.preventDefault();
					onToggleFullscreen();
					break;
				case "x":
					event.preventDefault();
					setMuted((value) => !value);
					break;
				case "arrowleft":
				case "j":
					event.preventDefault();
					onSeekBy(event.key.toLowerCase() === "j" ? -10 : -5);
					onFlashSeek("bwd");
					onResetIdle();
					break;
				case "arrowright":
				case "l":
					event.preventDefault();
					onSeekBy(event.key.toLowerCase() === "l" ? 10 : 5);
					onFlashSeek("fwd");
					onResetIdle();
					break;
				case "arrowup":
					event.preventDefault();
					setVolume((value) => clamp(value + 0.05, 0, 1));
					break;
				case "arrowdown":
					event.preventDefault();
					setVolume((value) => clamp(value - 0.05, 0, 1));
					break;
				case "s":
					if (!event.ctrlKey && !event.metaKey) {
						event.preventDefault();
						setShowStats((value) => !value);
					}
					break;
				case "escape":
					setBottomPopup(null);
					setSettingsPage("main");
					setShowEpisodes(false);
					break;
			}
		};

		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [
		onFlashSeek,
		onResetIdle,
		onSeekBy,
		onToggleFullscreen,
		onTogglePlay,
		setBottomPopup,
		setMuted,
		setSettingsPage,
		setShowEpisodes,
		setShowStats,
		setVolume,
	]);
}
