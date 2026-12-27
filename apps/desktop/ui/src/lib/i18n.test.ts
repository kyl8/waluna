import { describe, expect, it } from "vitest";
import {
	normalizeUiLocale,
	t,
	translateAnimeFormat,
	translateAnimeStatus,
	translateEmptyStateType,
	translateGenre,
	translateInfoTab,
	translatePersonRole,
	translateTagCategory,
} from "./i18n";

describe("i18n", () => {
	it("defaults to pt-BR and normalizes locale codes", () => {
		expect(normalizeUiLocale(undefined)).toBe("pt-BR");
		expect(normalizeUiLocale("pt_BR")).toBe("pt-BR");
		expect(normalizeUiLocale("en-US")).toBe("en-US");
	});

	it("translates info tabs, hero play CTA, and person roles into pt-BR", () => {
		expect(t("common.play")).toBe("Assistir");
		expect(translateInfoTab("Episodes")).toBe("Episódios");
		expect(translateInfoTab("Relations")).toBe("Detalhes");
		expect(translateInfoTab("Recommendations")).toBe("Semelhantes");
		expect(translatePersonRole("MAIN")).toBe("Principal");
		expect(translatePersonRole("SUPPORTING")).toBe("Coadjuvante");
		expect(translatePersonRole("Original Creator")).toBe("Criador original");
	});

	it("translates genres, statuses, formats, and tag categories in both locales", () => {
		expect(translateGenre("Adventure", "pt-BR")).toBe("Aventura");
		expect(translateGenre("Action", "pt-BR")).toBe("Ação");
		expect(translateGenre("Sci-Fi", "pt-BR")).toBe("Ficção Científica");
		expect(translateGenre("Slice of Life", "pt-BR")).toBe("Cotidiano");
		expect(translateGenre("Aventura", "en-US")).toBe("Adventure");
		expect(translateGenre("Ficção Científica", "en-US")).toBe("Sci-Fi");

		expect(translateAnimeStatus("NOT_YET_RELEASED", "pt-BR")).toBe("Em breve");
		expect(translateAnimeStatus("RELEASING", "pt-BR")).toBe("Em exibição");
		expect(translateAnimeStatus("FINISHED", "pt-BR")).toBe("Finalizado");
		expect(translateAnimeStatus("RELEASING", "en-US")).toBe("Airing");

		expect(translateAnimeFormat("TV", "pt-BR")).toBe("Série");
		expect(translateAnimeFormat("MOVIE", "pt-BR")).toBe("Filme");
		expect(translateAnimeFormat("MOVIE", "en-US")).toBe("Movie");

		expect(translateTagCategory("Theme-Sci-Fi", "pt-BR")).toBe(
			"Tema · Ficção Científica",
		);
		expect(translateTagCategory("Cast-Main Cast", "pt-BR")).toBe(
			"Elenco · Elenco principal",
		);
	});

	it("localizes torrent search controls in both supported locales", () => {
		expect(t("torrents.videoType", undefined, "pt-BR")).toBe("Tipo");
		expect(t("torrents.videoCodec.all", undefined, "pt-BR")).toBe(
			"Qualquer codec",
		);
		expect(t("torrents.autoSelect", undefined, "pt-BR")).toBe(
			"Selecionar torrent automaticamente",
		);
		expect(t("torrents.videoType", undefined, "en-US")).toBe("Type");
		expect(t("torrents.videoCodec.all", undefined, "en-US")).toBe(
			"Any codec",
		);
	});

	it("translates empty states cleanly in both locales", () => {
		expect(translateEmptyStateType("Episodes", "pt-BR")).toBe(
			"Nenhum episódio disponível.",
		);
		expect(translateEmptyStateType("Recommendations", "en-US")).toBe(
			"No Recommendations information available.",
		);
	});
});
