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
	onQuickSkip85s?: () => void;
	onToggleMiniplayer?: () => void;
	onAdjustSubtitleDelay?: (deltaSeconds: number) => void;
	onResetSubtitleDelay?: () => void;
	onToggleWatchTogetherChat?: () => void;
	disabled?: boolean;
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
	onQuickSkip85s,
	onToggleMiniplayer,
	onAdjustSubtitleDelay,
	onResetSubtitleDelay,
	onToggleWatchTogetherChat,
	disabled = false,
}: UseLunaKeyboardShortcutsOptions) {
	useEffect(() => {
		if (disabled) return;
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
						if (event.shiftKey || !onQuickSkip85s) {
							setShowStats((value) => !value);
						} else {
							onQuickSkip85s();
							onResetIdle();
						}
					}
					break;
				case "i":
					if (!event.ctrlKey && !event.metaKey && onToggleMiniplayer) {
						event.preventDefault();
						onToggleMiniplayer();
					}
					break;
				case "t":
					if (!event.ctrlKey && !event.metaKey && onToggleWatchTogetherChat) {
						event.preventDefault();
						onToggleWatchTogetherChat();
					}
					break;
				case "[":
					if (!event.ctrlKey && !event.metaKey && onAdjustSubtitleDelay) {
						event.preventDefault();
						onAdjustSubtitleDelay(-0.1);
					}
					break;
				case "]":
					if (!event.ctrlKey && !event.metaKey && onAdjustSubtitleDelay) {
						event.preventDefault();
						onAdjustSubtitleDelay(0.1);
					}
					break;
				case "\\":
					if (!event.ctrlKey && !event.metaKey && onResetSubtitleDelay) {
						event.preventDefault();
						onResetSubtitleDelay();
					}
					break;
				case "escape":
					setBottomPopup(null);
					setShowEpisodes(false);
					break;
			}
		};

		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [
		disabled,
		onAdjustSubtitleDelay,
		onFlashSeek,
		onQuickSkip85s,
		onResetIdle,
		onResetSubtitleDelay,
		onSeekBy,
		onToggleFullscreen,
		onToggleMiniplayer,
		onTogglePlay,
		onToggleWatchTogetherChat,
		setBottomPopup,
		setMuted,
		setSettingsPage,
		setShowEpisodes,
		setShowStats,
		setVolume,
	]);
}
