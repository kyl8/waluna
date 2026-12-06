import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { InfoAnime } from "../types/info.types";
import { AboutAnime } from "./AboutAnime";

afterEach(cleanup);

describe("AboutAnime", () => {
	it("shows Japanese, Romaji and English title variants", () => {
		const anime = {
			titles: {
				display: "Fullmetal Alchemist: Brotherhood",
				native: "鋼の錬金術師 FULLMETAL ALCHEMIST",
				romaji: "Hagane no Renkinjutsushi: Fullmetal Alchemist",
				english: "Fullmetal Alchemist: Brotherhood",
			},
			genres: [],
			studios: [],
			studioDetails: [],
			ids: { anilist: 0 },
			format: "TV",
			duration: "",
		} as InfoAnime;

		render(<AboutAnime anime={anime} />);

		expect(screen.getByText("Japonês")).toBeTruthy();
		expect(screen.getByText("鋼の錬金術師 FULLMETAL ALCHEMIST")).toBeTruthy();
		expect(screen.getByText("Romaji")).toBeTruthy();
		expect(
			screen.getByText("Hagane no Renkinjutsushi: Fullmetal Alchemist"),
		).toBeTruthy();
		expect(screen.getByText("Inglês")).toBeTruthy();
		expect(screen.getByText("Fullmetal Alchemist: Brotherhood")).toBeTruthy();
	});
});
