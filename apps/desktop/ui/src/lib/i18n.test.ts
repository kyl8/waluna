import { afterEach, describe, expect, it } from "vitest";
import enUSJson from "@/locales/en-US.json";
import ptBRJson from "@/locales/pt-BR.json";
import {
	getAvailableLocales,
	getUiLocale,
	normalizeUiLocale,
	setUiLocale,
	t,
	translateAnimeFormat,
	translateAnimeStatus,
	translateEmptyStateType,
	translateGenre,
	translateInfoTab,
	translatePersonRole,
	translateTagCategory,
} from "./i18n";

afterEach(() => {
	if (typeof window !== "undefined") {
		window.localStorage.clear();
	}
	setUiLocale("pt-BR");
});

describe("i18n", () => {
	it("defaults to pt-BR and normalizes locale codes", () => {
		expect(normalizeUiLocale(undefined)).toBe("pt-BR");
		expect(normalizeUiLocale("pt_BR")).toBe("pt-BR");
		expect(normalizeUiLocale("en-US")).toBe("en-US");
		expect(normalizeUiLocale("en")).toBe("en-US");
	});

	it("auto-discovers locale JSON packs with flags, translator credits, and 100% parity", () => {
		const locales = getAvailableLocales();
		const br = locales.find((l) => l.code === "pt-BR");
		const us = locales.find((l) => l.code === "en-US");

		expect(br).toBeDefined();
		expect(br?.flagCode).toBe("BR");
		expect(br?.completionPercent).toBe(100);
		expect(br?.translators.length).toBeGreaterThan(0);

		expect(us).toBeDefined();
		expect(us?.flagCode).toBe("US");
		expect(us?.completionPercent).toBe(100);
		expect(us?.translators.length).toBeGreaterThan(0);

		expect(Object.keys(enUSJson.strings).sort()).toEqual(
			Object.keys(ptBRJson.strings).sort(),
		);
	});

	it("switches active UI locale reactively and updates documentElement.lang", () => {
		setUiLocale("en-US");
		expect(getUiLocale()).toBe("en-US");
		expect(document.documentElement.lang).toBe("en-US");
		expect(t("settings.cosmetics.title")).toBe("Profile Cosmetics");
		expect(t("cosmetics.cat.jogos")).toBe("Games");
		expect(t("wt.createRoom")).toBe("Create room");

		setUiLocale("pt-BR");
		expect(getUiLocale()).toBe("pt-BR");
		expect(t("settings.cosmetics.title")).toBe("Cosméticos de Perfil");
		expect(t("cosmetics.cat.jogos")).toBe("Jogos");
		expect(t("wt.createRoom")).toBe("Criar sala");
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
