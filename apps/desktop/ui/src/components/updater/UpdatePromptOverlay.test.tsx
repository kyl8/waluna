import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { clearAllNotifications } from "@/lib/notifications";
import {
	openPreviewUpdatePrompt,
	resetAppUpdaterForTests,
} from "@/lib/updater";
import { parseReleaseHighlights } from "./release-notes-parser";
import { UpdatePromptOverlay } from "./UpdatePromptOverlay";

afterEach(() => {
	cleanup();
	resetAppUpdaterForTests();
	clearAllNotifications();
});

describe("UpdatePromptOverlay", () => {
	it("renders optional update with logo, parsed highlights, Atualizar, Ignorar and Não mostrar novamente", () => {
		openPreviewUpdatePrompt();
		render(<UpdatePromptOverlay />);

		const logo = screen.getByAltText("Waluna") as HTMLImageElement;
		expect(logo.getAttribute("src")).toBeTruthy();

		expect(
			screen.getByRole("heading", { name: "Atualização Disponível" }),
		).toBeTruthy();
		expect(screen.getByRole("button", { name: "Atualizar" })).toBeTruthy();
		const ignoreBtn = screen.getByRole("button", { name: "Ignorar" });
		const checkbox = screen.getByRole("checkbox");

		fireEvent.click(checkbox);
		expect((checkbox as HTMLInputElement).checked).toBe(true);

		fireEvent.click(ignoreBtn);
		expect(
			screen.queryByRole("heading", { name: "Atualização Disponível" }),
		).toBeNull();
	});

	it("hides Ignorar and Não mostrar novamente when [mandatory] is present", () => {
		openPreviewUpdatePrompt({ mandatory: true });
		render(<UpdatePromptOverlay />);

		expect(
			screen.getByRole("heading", { name: "Atualização Obrigatória" }),
		).toBeTruthy();
		expect(screen.getByRole("button", { name: "Atualizar" })).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Ignorar" })).toBeNull();
		expect(screen.queryByRole("checkbox")).toBeNull();
	});

	it("shows the same overlay adapted for manual download in Portable mode", () => {
		openPreviewUpdatePrompt({ portable: true });
		render(<UpdatePromptOverlay />);

		expect(
			screen.getByRole("heading", { name: "Atualização Disponível" }),
		).toBeTruthy();
		expect(screen.getByText("Modo Portable")).toBeTruthy();
		expect(
			screen.getByRole("button", { name: "Baixar Portable" }),
		).toBeTruthy();
		expect(
			screen.getByRole("button", { name: "Ver página da release no GitHub" }),
		).toBeTruthy();
		expect(screen.getByRole("button", { name: "Ignorar" })).toBeTruthy();
	});

	it("strips emojis, caps highlights to 3 concise items and maps smart icons", () => {
		const raw = [
			"## ✨ Novidades do Waluna v0.1.16-beta",
			"📱 **Waluna Server**",
			"- **Waluna Server (`arm64-v8a` APK)**: novo ícone dedicado diferenciando do app principal e tela centralizada super limpa com logs coloridos.",
			"- **Poppins** como fonte padrão + painel de fontes customizadas.",
			"- Wiki completa em **Português e Inglês** (`/en/`).",
			"- Quarto item extra que não deve aparecer no resumo curto.",
			"---",
			"### 📦 Downloads",
			"- Windows x64 Instalador",
		].join("\n");

		const parsed = parseReleaseHighlights(raw, 3);
		expect(parsed.highlights).toHaveLength(3);
		expect(parsed.hasMore).toBe(true);
		expect(parsed.highlights[0].icon).toBe("mobile");
		expect(parsed.highlights[1].icon).toBe("font");
		expect(parsed.highlights[2].icon).toBe("docs");

		const flattened = parsed.highlights
			.flatMap((h) => h.tokens.map((t) => t.value))
			.join(" ");
		expect(flattened).not.toMatch(/[✨📱📦]/u);
		expect(flattened).not.toContain("**");
		expect(flattened).not.toContain("`");
		expect(flattened).not.toContain("Downloads");
	});
});
