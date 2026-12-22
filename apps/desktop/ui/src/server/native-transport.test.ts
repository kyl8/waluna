import { describe, expect, it } from "vitest";
import { isNativeControlRequest } from "./utils";

describe("native desktop transport policy", () => {
	it("routes JSON/control APIs through Tauri IPC", () => {
		expect(isNativeControlRequest("/anime/trending")).toBe(true);
		expect(isNativeControlRequest("/library/progress", "POST")).toBe(true);
		expect(isNativeControlRequest("/library/page?kind=history")).toBe(true);
		expect(isNativeControlRequest("/library/calendar-state", "POST")).toBe(
			true,
		);
		expect(isNativeControlRequest("/torrent/search")).toBe(true);
		expect(isNativeControlRequest("/torrents/download-id/files")).toBe(true);
		expect(isNativeControlRequest("/setup/status")).toBe(true);
		expect(isNativeControlRequest("/setup/complete", "POST")).toBe(true);
		expect(isNativeControlRequest("/system/disk-space?path=C:/")).toBe(true);
	});

	it("keeps binary and streaming responses outside JSON IPC", () => {
		expect(isNativeControlRequest("/stream")).toBe(false);
		expect(isNativeControlRequest("/torrents/id/stream/0")).toBe(false);
		expect(isNativeControlRequest("/sources/anime/proxy/token")).toBe(false);
		expect(isNativeControlRequest("/images/proxy")).toBe(false);
	});
});
