import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	hexToRgb,
	hsvToRgb,
	ProfileColorPicker,
	rgbToHex,
	rgbToHsv,
} from "./profile-color-picker";

afterEach(cleanup);

describe("ProfileColorPicker", () => {
	it("converts between hex, rgb, and hsv accurately", () => {
		expect(hexToRgb("#38bdf8")).toEqual({ r: 56, g: 189, b: 248 });
		expect(rgbToHex({ r: 56, g: 189, b: 248 })).toBe("#38bdf8");
		const hsv = rgbToHsv({ r: 255, g: 0, b: 128 });
		const roundTrip = hsvToRgb(hsv);
		expect(Math.abs(roundTrip.r - 255)).toBeLessThanOrEqual(2);
		expect(roundTrip.g).toBeLessThanOrEqual(2);
		expect(Math.abs(roundTrip.b - 128)).toBeLessThanOrEqual(2);
	});

	it("updates color via HEX and single RGB input without resetting mid-typing", async () => {
		const onChange = vi.fn();
		const { rerender } = render(
			<ProfileColorPicker
				value="#38bdf8"
				isCustomActive
				onChange={onChange}
			/>,
		);

		fireEvent.click(
			screen.getByRole("button", { name: "Escolher cor personalizada" }),
		);

		const hexInput = await screen.findByRole("textbox", {
			name: "Cor em HEX",
		});
		fireEvent.change(hexInput, { target: { value: "#f47" } });
		expect((hexInput as HTMLInputElement).value).toBe("#f47");
		expect(onChange).toHaveBeenLastCalledWith("#ff4477");

		fireEvent.change(hexInput, { target: { value: "#f472b6" } });
		expect(onChange).toHaveBeenLastCalledWith("#f472b6");

		// Simulate parent feeding updated color back while popover stays open
		rerender(
			<ProfileColorPicker
				value="#f472b6"
				isCustomActive
				onChange={onChange}
			/>,
		);

		fireEvent.click(
			screen.getByRole("button", { name: "Alternar entre HEX e RGB" }),
		);
		const rgbInput = screen.getByRole("textbox", { name: "Cor em RGB" });
		fireEvent.change(rgbInput, { target: { value: "rgb(16, 114, 182)" } });
		expect(onChange).toHaveBeenLastCalledWith("#1072b6");
		// Preserves raw typed string while focused
		expect((rgbInput as HTMLInputElement).value).toBe("rgb(16, 114, 182)");
	});
});
