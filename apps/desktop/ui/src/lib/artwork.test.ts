import { describe, expect, it } from "vitest";
import { isPlausibleClearLogoUrl, resolveClearLogo } from "./artwork";

describe("clear logo validation", () => {
	it("rejects TVDB series icons mislabeled as clear logos", () => {
		expect(
			isPlausibleClearLogoUrl(
				"https://artworks.thetvdb.com/banners/series/343913/icons/5ff9823eb7a4f.jpg",
			),
		).toBe(false);
	});

	it("keeps transparent title artwork", () => {
		const logo =
			"https://assets.fanart.tv/fanart/tv/343913/clearlogo/grand-blue.png";
		expect(resolveClearLogo(undefined, logo)).toBe(logo);
	});
});
