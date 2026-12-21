import { describe, expect, it } from "vitest";
import { getChildRouteParent, updateNavigationTrail } from "./PageBackButton";

describe("PageBackButton navigation hierarchy", () => {
	it("only matches child detail routes, never root tabs or player", () => {
		expect(getChildRouteParent("/info/12345")).toBe("/");
		expect(getChildRouteParent("/")).toBeNull();
		expect(getChildRouteParent("/library")).toBeNull();
		expect(getChildRouteParent("/catalog")).toBeNull();
		expect(getChildRouteParent("/marketplace")).toBeNull();
		expect(getChildRouteParent("/settings")).toBeNull();
		expect(getChildRouteParent("/watch/12345")).toBeNull();
	});

	it("tracks root -> detail -> detail and ignores /watch redirects without looping", () => {
		let trail: string[] = [];
		trail = updateNavigationTrail(trail, "/library", "/library?tab=watching");
		expect(trail).toEqual(["/library?tab=watching"]);

		trail = updateNavigationTrail(trail, "/info/10", "/info/10?source=anilist");
		expect(trail).toEqual(["/library?tab=watching", "/info/10?source=anilist"]);

		// Entering watch and returning to /info/10 keeps /library right behind it
		trail = updateNavigationTrail(trail, "/watch/10", "/watch/10?ep=1");
		expect(trail).toEqual(["/library?tab=watching", "/info/10?source=anilist"]);

		trail = updateNavigationTrail(trail, "/info/10", "/info/10?source=anilist");
		expect(trail).toEqual(["/library?tab=watching", "/info/10?source=anilist"]);

		// Chaining to another anime detail pushes cleanly
		trail = updateNavigationTrail(trail, "/info/20", "/info/20?source=anilist");
		expect(trail).toEqual([
			"/library?tab=watching",
			"/info/10?source=anilist",
			"/info/20?source=anilist",
		]);

		// Visiting a root tab resets the trail
		trail = updateNavigationTrail(trail, "/", "/");
		expect(trail).toEqual(["/"]);
	});

	it("falls back to parent root when landing directly on a detail route", () => {
		const trail = updateNavigationTrail([], "/info/99", "/info/99");
		expect(trail).toEqual(["/", "/info/99"]);
	});
});
