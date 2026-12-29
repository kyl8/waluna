import { describe, expect, it } from "vitest";
import { validateSafeRoomMediaUrl } from "./rooms";

describe("WatchTogether client-side media URL anti-RCE / anti-SSRF guard", () => {
	it("rejects dangerous schemes, SVGs, executables, traversal, and untrusted hosts", () => {
		expect(validateSafeRoomMediaUrl("javascript:alert(1)")).toBeNull();
		expect(validateSafeRoomMediaUrl("file:///C:/Windows/cmd.exe")).toBeNull();
		expect(
			validateSafeRoomMediaUrl(
				"data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
			),
		).toBeNull();
		expect(
			validateSafeRoomMediaUrl("http://media.tenor.com/abc/happy.gif"),
		).toBeNull();
		expect(
			validateSafeRoomMediaUrl("https://evil-ip-grabber.example/pixel.gif"),
		).toBeNull();
		expect(
			validateSafeRoomMediaUrl("https://127.0.0.1/local.gif"),
		).toBeNull();
		expect(
			validateSafeRoomMediaUrl("https://i.imgur.com/xss.svg"),
		).toBeNull();
		expect(
			validateSafeRoomMediaUrl("https://i.imgur.com/dropper.exe"),
		).toBeNull();
		expect(
			validateSafeRoomMediaUrl("https://i.imgur.com/../../etc/passwd.png"),
		).toBeNull();
		expect(
			validateSafeRoomMediaUrl("https://user:pass@i.imgur.com/a.png"),
		).toBeNull();
		expect(
			validateSafeRoomMediaUrl("https://i.imgur.com:8443/a.png"),
		).toBeNull();
	});

	it("accepts verified CDN raster images and GIFs", () => {
		expect(
			validateSafeRoomMediaUrl(
				"https://cdn.otakugifs.xyz/gifs/hug/d7e51440.gif",
			),
		).toBe("https://cdn.otakugifs.xyz/gifs/hug/d7e51440.gif");
		expect(
			validateSafeRoomMediaUrl("https://media.tenor.com/abc123/laugh.gif"),
		).toBe("https://media.tenor.com/abc123/laugh.gif");
		expect(
			validateSafeRoomMediaUrl("https://i.imgur.com/sample.png"),
		).toBe("https://i.imgur.com/sample.png");
		expect(
			validateSafeRoomMediaUrl(
				"https://cdn.discordapp.com/attachments/1/2/frame.webp?ex=1",
			),
		).toBe("https://cdn.discordapp.com/attachments/1/2/frame.webp?ex=1");
	});
});
