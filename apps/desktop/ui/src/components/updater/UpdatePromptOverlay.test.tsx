import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { clearAllNotifications } from "@/lib/notifications";
import {
	openPreviewUpdatePrompt,
	resetAppUpdaterForTests,
} from "@/lib/updater";
import { UpdatePromptOverlay } from "./UpdatePromptOverlay";

afterEach(() => {
	cleanup();
	resetAppUpdaterForTests();
	clearAllNotifications();
});

describe("UpdatePromptOverlay", () => {
	it("renders optional update with Atualizar, Ignorar and Não mostrar novamente", () => {
		openPreviewUpdatePrompt();
		render(<UpdatePromptOverlay />);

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
});
