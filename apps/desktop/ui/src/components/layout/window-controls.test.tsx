import { describe, expect, it } from "vitest";
import { formatServerAddress } from "./window-controls";

describe("server address in the title bar", () => {
	it("shows the real host and assigned port without URL metadata", () => {
		expect(formatServerAddress("http://127.0.0.1:49221/api")).toBe("127.0.0.1:49221");
		expect(formatServerAddress("http://[::1]:8081/")).toBe("[::1]:8081");
	});

	it("does not invent an address when the desktop hasn't started", () => {
		expect(formatServerAddress(undefined)).toBeNull();
		expect(formatServerAddress("file:///index.html")).toBeNull();
		expect(formatServerAddress("invalid")).toBeNull();
	});
});
