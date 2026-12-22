import type { WindowBlurAction } from "@/lib/settings";

export interface WindowFocusMachineState {
	pausedByBlur: boolean;
	pipByBlur: boolean;
	manuallyPaused: boolean;
}

export type WindowFocusEvent =
	| { type: "blur"; isPlaying: boolean; isPipActive: boolean }
	| {
			type: "focus";
			isPaused: boolean;
			isPipActive: boolean;
			viaClick?: boolean;
			intentional?: boolean;
	  }
	| { type: "manual-pause" }
	| { type: "manual-play" }
	| { type: "pip-exit" };

export interface WindowFocusTransition {
	state: WindowFocusMachineState;
	effect: "none" | "pause" | "resume" | "enter-pip" | "exit-pip";
}

export const INITIAL_WINDOW_FOCUS_STATE: WindowFocusMachineState = {
	pausedByBlur: false,
	pipByBlur: false,
	manuallyPaused: false,
};

export function reduceWindowFocus(
	state: WindowFocusMachineState,
	event: WindowFocusEvent,
	prefs: {
		onWindowBlurAction: WindowBlurAction;
		autoResumeOnFocus: boolean;
	},
): WindowFocusTransition {
	switch (event.type) {
		case "manual-pause":
			return {
				state: { ...state, pausedByBlur: false, manuallyPaused: true },
				effect: "none",
			};
		case "manual-play":
			return {
				state: { ...state, pausedByBlur: false, manuallyPaused: false },
				effect: "none",
			};
		case "pip-exit":
			return {
				state: { ...state, pipByBlur: false },
				effect: "none",
			};
		case "blur": {
			if (!event.isPlaying || state.manuallyPaused) {
				return { state, effect: "none" };
			}
			if (prefs.onWindowBlurAction === "pause") {
				return {
					state: { ...state, pausedByBlur: true, pipByBlur: false },
					effect: "pause",
				};
			}
			if (prefs.onWindowBlurAction === "pip" && !event.isPipActive) {
				return {
					state: { ...state, pipByBlur: true, pausedByBlur: false },
					effect: "enter-pip",
				};
			}
			return { state, effect: "none" };
		}
		case "focus": {
			if (state.pipByBlur && event.isPipActive) {
				// Clicking inside the PiP window (play/pause, seekbar, volume, drag, resize)
				// or receiving an OS Z-order fallback activation (e.g., minimizing another app)
				// must keep PiP active; only intentional switches (Alt+Tab / taskbar / expand) restore.
				if (event.viaClick || event.intentional === false) {
					return { state, effect: "none" };
				}
				return {
					state: { ...state, pipByBlur: false },
					effect: "exit-pip",
				};
			}
			if (
				state.pausedByBlur &&
				!state.manuallyPaused &&
				prefs.autoResumeOnFocus &&
				event.isPaused
			) {
				return {
					state: { ...state, pausedByBlur: false },
					effect: "resume",
				};
			}
			if (state.pausedByBlur || state.pipByBlur) {
				return {
					state: { ...state, pausedByBlur: false, pipByBlur: false },
					effect: "none",
				};
			}
			return { state, effect: "none" };
		}
	}
}
