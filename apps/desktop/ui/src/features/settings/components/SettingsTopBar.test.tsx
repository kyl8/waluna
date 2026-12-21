import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const backend = vi.hoisted(() => ({
	getSettings: vi.fn(),
	getCacheInfo: vi.fn(),
}));

vi.mock("@/server/settings", () => ({
	getWalunaSettingsFn: backend.getSettings,
	updateWalunaSettingsFn: vi.fn(),
	getCacheInfoFn: backend.getCacheInfo,
	clearCacheFn: vi.fn(),
	clearLocalDataFn: vi.fn(),
	openStoragePathFn: vi.fn(),
	resetWalunaSettingsFn: vi.fn(),
}));

import { Settings } from "@/routes/settings";

function renderSettings() {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	return render(
		<QueryClientProvider client={client}>
			<Settings />
		</QueryClientProvider>,
	);
}

describe("Settings top bar section", () => {
	beforeEach(() => {
		localStorage.clear();
		backend.getSettings.mockReset().mockResolvedValue({
			ok: true,
			data: {},
		});
		backend.getCacheInfo.mockReset().mockResolvedValue({
			ok: true,
			data: { baseDir: "/cache" },
		});
	});

	afterEach(() => {
		cleanup();
	});

	it("keeps only top bar toggles and reset, without layout or position controls", async () => {
		renderSettings();

		await waitFor(() => expect(backend.getSettings).toHaveBeenCalled());
		await waitFor(() => expect(backend.getCacheInfo).toHaveBeenCalled());

		expect(
			screen.getByRole("switch", {
				name: "Exibir notificações na barra superior",
			}),
		).toBeTruthy();
		expect(
			screen.getByRole("switch", { name: "Exibir endereço do servidor" }),
		).toBeTruthy();
		expect(
			screen.getByRole("switch", { name: "Exibir data e hora" }),
		).toBeTruthy();
		expect(
			screen.getByRole("switch", {
				name: "Exibir monitoramento do sistema",
			}),
		).toBeTruthy();
		expect(screen.getByRole("button", { name: /Resetar barra/ })).toBeTruthy();

		for (const removedLabel of [
			"Testar",
			"Inverter posições",
			"Endereço exibido",
			"Posição das notificações",
			"Posição do IP na rede",
			"Posição da data e hora",
			"Posição do monitoramento",
			"Arraste para organizar a barra",
		]) {
			expect(screen.queryByText(removedLabel)).toBeNull();
		}
	});
});
