import { describe, expect, it } from "vitest";
import {
	normalizeUiLocale,
	t,
	translateEmptyStateType,
	translateInfoTab,
	translatePersonRole,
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
