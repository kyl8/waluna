import {
	type Dispatch,
	type MutableRefObject,
	type RefObject,
	type SetStateAction,
	useEffect,
} from "react";
import type { BottomPopup, SettingsPage } from "../luna-player.types";

export function useLunaFullscreenState(
	containerRef: RefObject<HTMLElement | null>,
	setIsFullscreen: Dispatch<SetStateAction<boolean>>,
) {
	useEffect(() => {
		const onFullscreenChange = () =>
			setIsFullscreen(document.fullscreenElement === containerRef.current);
		document.addEventListener("fullscreenchange", onFullscreenChange);
		return () =>
			document.removeEventListener("fullscreenchange", onFullscreenChange);
	}, [containerRef, setIsFullscreen]);
}

export function useLunaPopupDismiss(
	bottomPopupRef: MutableRefObject<BottomPopup>,
	setBottomPopup: Dispatch<SetStateAction<BottomPopup>>,
	setSettingsPage: Dispatch<SetStateAction<SettingsPage>>,
) {
	useEffect(() => {
		const onPointer = (event: MouseEvent) => {
			const target = event.target as HTMLElement;
			if (
				bottomPopupRef.current &&
				!target.closest("[data-popup]") &&
				!target.closest("[data-popup-trigger]")
			) {
				// Keep the active subpage intact while the popup animates out;
				// it resets cleanly on the next open.
				setBottomPopup(null);
			}
		};

		window.addEventListener("pointerdown", onPointer);
		return () => window.removeEventListener("pointerdown", onPointer);
	}, [bottomPopupRef, setBottomPopup, setSettingsPage]);
}

export function useLunaKeepControlsVisible(
	bottomPopup: BottomPopup,
	showEpisodes: boolean,
	setVisible: Dispatch<SetStateAction<boolean>>,
	idleTimerRef: MutableRefObject<ReturnType<typeof setTimeout> | null>,
) {
	useEffect(() => {
		if (bottomPopup || showEpisodes) {
			setVisible(true);
			if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
		}
	}, [bottomPopup, showEpisodes, idleTimerRef, setVisible]);
}
