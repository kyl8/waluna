import { describe, expect, it } from "vitest";
import {
	getLibraryColumnCount,
	LIBRARY_VIRTUALIZATION_THRESHOLD,
	shouldVirtualizeLibraryItems,
} from "./VirtualizedCardRows";

describe("library row virtualization", () => {
	it("keeps small collections on the simple render path", () => {
		expect(shouldVirtualizeLibraryItems(LIBRARY_VIRTUALIZATION_THRESHOLD)).toBe(
			false,
		);
		expect(
			shouldVirtualizeLibraryItems(LIBRARY_VIRTUALIZATION_THRESHOLD + 1),
		).toBe(true);
	});

	it("virtualizes grids by responsive rows and lists by item", () => {
		expect(getLibraryColumnCount(1920, "grid")).toBeGreaterThan(8);
		expect(getLibraryColumnCount(1200, "grid")).toBe(7);
		expect(getLibraryColumnCount(620, "grid")).toBeGreaterThan(1);
		expect(getLibraryColumnCount(1920, "list")).toBe(1);
	});
});
