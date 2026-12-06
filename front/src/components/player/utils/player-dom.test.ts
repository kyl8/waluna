import { describe, expect, it } from "vitest";
import { isPlayerTypingTarget, shouldIgnorePlayerShortcut } from "./player-dom";

describe("player keyboard shortcut guards", () => {
	it("ignores typing targets and modifier combos like Ctrl+C / Ctrl+F", () => {
		const input = document.createElement("input");
		expect(isPlayerTypingTarget(input)).toBe(true);
		expect(
			shouldIgnorePlayerShortcut(
				new KeyboardEvent("keydown", { key: " ", bubbles: true }),
			),
		).toBe(false);

		const ctrlC = new KeyboardEvent("keydown", {
			key: "c",
			ctrlKey: true,
		});
		const ctrlF = new KeyboardEvent("keydown", {
			key: "f",
			ctrlKey: true,
		});
		const metaS = new KeyboardEvent("keydown", {
			key: "s",
			metaKey: true,
		});
		expect(shouldIgnorePlayerShortcut(ctrlC)).toBe(true);
		expect(shouldIgnorePlayerShortcut(ctrlF)).toBe(true);
		expect(shouldIgnorePlayerShortcut(metaS)).toBe(true);
	});

	it("ignores Space when focused on a control button to avoid double-activation", () => {
		const button = document.createElement("button");
		document.body.appendChild(button);
		const event = new KeyboardEvent("keydown", {
			key: " ",
			bubbles: true,
		});
		Object.defineProperty(event, "target", { value: button });
		expect(shouldIgnorePlayerShortcut(event)).toBe(true);
		button.remove();
	});
});
