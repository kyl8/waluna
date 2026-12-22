import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingsTabs } from "./SettingsTabs";

afterEach(cleanup);

describe("SettingsTabs", () => {
	it("shows only audited settings sections", () => {
		render(<SettingsTabs activeTab="appearance" onTabChange={vi.fn()} />);

		expect(screen.getAllByRole("button")).toHaveLength(7);
		for (const label of [
			"Aparência",
			"Conteúdo",
			"Playback",
			"Armazenamento",
			"Integrações",
			"Dados",
			"Registros",
		]) {
			expect(screen.getByRole("button", { name: label })).toBeTruthy();
		}
		expect(screen.queryByRole("button", { name: /plugins/i })).toBeNull();
		expect(screen.queryByRole("button", { name: /diagnóstico/i })).toBeNull();
	});

	it("changes section without keeping a second source of truth", () => {
		const onTabChange = vi.fn();
		render(<SettingsTabs activeTab="appearance" onTabChange={onTabChange} />);

		fireEvent.click(screen.getByRole("button", { name: "Conteúdo" }));
		expect(onTabChange).toHaveBeenCalledOnce();
		expect(onTabChange).toHaveBeenCalledWith("content");
	});
});
