import { describe, expect, it } from "vitest";
import {
	INITIAL_WINDOW_FOCUS_STATE,
	reduceWindowFocus,
} from "./window-focus-machine";

describe("window-focus-machine", () => {
	it("pauses on blur and resumes on focus only when autoResumeOnFocus is enabled", () => {
		const prefs = {
			onWindowBlurAction: "pause" as const,
			autoResumeOnFocus: true,
		};
		const blurred = reduceWindowFocus(
			INITIAL_WINDOW_FOCUS_STATE,
			{ type: "blur", isPlaying: true, isPipActive: false },
			prefs,
		);
		expect(blurred.effect).toBe("pause");
		expect(blurred.state.pausedByBlur).toBe(true);

		const focused = reduceWindowFocus(
			blurred.state,
			{ type: "focus", isPaused: true, isPipActive: false },
			prefs,
		);
		expect(focused.effect).toBe("resume");
		expect(focused.state.pausedByBlur).toBe(false);
	});

	it("never resumes on focus when the user paused manually", () => {
		const prefs = {
			onWindowBlurAction: "pause" as const,
			autoResumeOnFocus: true,
		};
		const paused = reduceWindowFocus(
			INITIAL_WINDOW_FOCUS_STATE,
			{ type: "manual-pause" },
			prefs,
		);
		const blurred = reduceWindowFocus(
			paused.state,
			{ type: "blur", isPlaying: false, isPipActive: false },
			prefs,
		);
		expect(blurred.effect).toBe("none");

		const focused = reduceWindowFocus(
			blurred.state,
			{ type: "focus", isPaused: true, isPipActive: false },
			prefs,
		);
		expect(focused.effect).toBe("none");
	});

	it("enters PiP on blur while playing, stays in PiP on click, and exits on Alt+Tab focus", () => {
		const prefs = {
			onWindowBlurAction: "pip" as const,
			autoResumeOnFocus: false,
		};
		const blurred = reduceWindowFocus(
			INITIAL_WINDOW_FOCUS_STATE,
			{ type: "blur", isPlaying: true, isPipActive: false },
			prefs,
		);
		expect(blurred.effect).toBe("enter-pip");
		expect(blurred.state.pipByBlur).toBe(true);

		const clicked = reduceWindowFocus(
			blurred.state,
			{ type: "focus", isPaused: false, isPipActive: true, viaClick: true },
			prefs,
		);
		expect(clicked.effect).toBe("none");
		expect(clicked.state.pipByBlur).toBe(true);

		const focused = reduceWindowFocus(
			clicked.state,
			{ type: "focus", isPaused: false, isPipActive: true, viaClick: false },
			prefs,
		);
		expect(focused.effect).toBe("exit-pip");
		expect(focused.state.pipByBlur).toBe(false);
	});

	it("stays in PiP when focus is an accidental OS fallback (intentional: false)", () => {
		const prefs = {
			onWindowBlurAction: "pip" as const,
			autoResumeOnFocus: false,
		};
		const blurred = reduceWindowFocus(
			INITIAL_WINDOW_FOCUS_STATE,
			{ type: "blur", isPlaying: true, isPipActive: false },
			prefs,
		);
		expect(blurred.effect).toBe("enter-pip");

		const fallbackFocus = reduceWindowFocus(
			blurred.state,
			{
				type: "focus",
				isPaused: false,
				isPipActive: true,
				viaClick: false,
				intentional: false,
			},
			prefs,
		);
		expect(fallbackFocus.effect).toBe("none");
		expect(fallbackFocus.state.pipByBlur).toBe(true);
	});

	it("does not exit PiP on focus if the user entered PiP manually", () => {
		const prefs = {
			onWindowBlurAction: "pip" as const,
			autoResumeOnFocus: false,
		};
		const focused = reduceWindowFocus(
			INITIAL_WINDOW_FOCUS_STATE,
			{ type: "focus", isPaused: false, isPipActive: true },
			prefs,
		);
		expect(focused.effect).toBe("none");
	});
});
