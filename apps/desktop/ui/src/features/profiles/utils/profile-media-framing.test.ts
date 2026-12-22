import { describe, expect, it } from "vitest";
import {
	DEFAULT_MEDIA_FRAMING,
	getProfileMediaImageStyle,
	parseProfileMediaFraming,
	serializeProfileMediaFraming,
} from "./profile-media-framing";

describe("profile-media-framing", () => {
	it("round-trips framing metadata without altering the base URL", () => {
		const base = "https://image.tmdb.org/t/p/original/mashle-banner.jpg";
		const encoded = serializeProfileMediaFraming(base, {
			x: 32.5,
			y: 78.25,
			zoom: 1.45,
			flipX: true,
			flipY: false,
		});
		expect(encoded).toBe(`${base}#wf=32.5,78.25,1.45,1,0`);

		const parsed = parseProfileMediaFraming(encoded);
		expect(parsed.url).toBe(base);
		expect(parsed.hasFraming).toBe(true);
		expect(parsed.framing).toEqual({
			x: 32.5,
			y: 78.25,
			zoom: 1.45,
			flipX: true,
			flipY: false,
		});
	});

	it("omits the hash when framing is reset to default", () => {
		const base = "/profiles/default/media/banner-123.webp";
		const withHash = `${base}#wf=50,80,1.2,0,0`;
		expect(serializeProfileMediaFraming(withHash, DEFAULT_MEDIA_FRAMING)).toBe(
			base,
		);
	});

	it("computes cover-safe objectPosition and GPU transform styles", () => {
		const style = getProfileMediaImageStyle({
			x: 20,
			y: 80,
			zoom: 2,
			flipX: false,
			flipY: false,
		});
		expect(style.objectPosition).toBe("20% 80%");
		expect(style.transform).toBe("translate3d(30%, -30%, 0) scale(2, 2)");
	});
});
