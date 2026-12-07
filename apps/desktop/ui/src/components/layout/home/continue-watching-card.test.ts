import { describe, expect, it } from "vitest";
import { getUsefulEpisodeTitle } from "./continue-watching-card";

describe("getUsefulEpisodeTitle", () => {
	it("hides torrent filenames and bare anime-title repeats", () => {
		expect(
			getUsefulEpisodeTitle(
				"Fullmetal Alchemist Brotherhood 01 [BD 1080p]",
				1,
				"Fullmetal Alchemist: Brotherhood",
			),
		).toBe("");
		expect(
			getUsefulEpisodeTitle(
				"God's Blessings on This Wonderful World! 01.mkv",
				1,
				"KONOSUBA",
			),
		).toBe("");
		expect(
			getUsefulEpisodeTitle(
				"Fullmetal Alchemist Brotherhood 01",
				1,
				"Fullmetal Alchemist: Brotherhood",
			),
		).toBe("");
	});

	it("preserves clean localized episode titles", () => {
		expect(getUsefulEpisodeTitle("Ryomen Sukuna", 1, "Jujutsu Kaisen")).toBe(
			"Ryomen Sukuna",
		);
		expect(
			getUsefulEpisodeTitle(
				"Ordem de espera: Fortaleza Mureed",
				4,
				"Sentenced to Be a Hero",
			),
		).toBe("Ordem de espera: Fortaleza Mureed");
	});
});
