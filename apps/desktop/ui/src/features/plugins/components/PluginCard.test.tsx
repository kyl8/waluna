import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PluginInfo } from "@/server/plugins";
import { PluginCard } from "./PluginCard";

vi.mock("@/hooks/usePlugins", () => ({
	useApprovePlugin: () => ({ mutate: vi.fn(), isPending: false }),
	useEnablePlugin: () => ({ mutate: vi.fn(), isPending: false }),
	useDisablePlugin: () => ({ mutate: vi.fn(), isPending: false }),
	useRunPluginSchedule: () => ({ mutate: vi.fn(), isPending: false }),
	usePluginLogs: () => ({ data: { data: [] }, isLoading: false }),
	useClearPluginLogs: () => ({ mutate: vi.fn(), isPending: false }),
	usePluginStorage: () => ({ data: { data: [] }, isLoading: false }),
	useDeletePluginStorage: () => ({ mutate: vi.fn(), isPending: false }),
	useTestPluginHook: () => ({ mutate: vi.fn(), isPending: false }),
	usePluginSettings: () => ({
		data: { ok: true, pluginId: "discord-rpc", schema: null, values: {} },
		isLoading: false,
	}),
	useSavePluginSettings: () => ({ mutate: vi.fn(), isPending: false }),
}));

let mockSettingsSchemas: Array<{ pluginId: string; title: string; fields: unknown[] }> =
	[];

vi.mock("@/hooks/usePluginUiSlots", () => ({
	usePluginUiSlots: () => ({
		data: {
			ok: true,
			count: 0,
			data: [],
			settings: mockSettingsSchemas,
			styles: [],
		},
	}),
}));

function makePlugin(overrides: Partial<PluginInfo> = {}): PluginInfo {
	return {
		id: "discord-rpc",
		name: "Discord RPC",
		version: "1.2.0",
		description: "Mostra no Discord o anime em reprodução.",
		author: "Waluna",
		enabled: true,
		runtimeStatus: "loaded",
		lastError: null,
		permissions: ["log:write", "discord:rpc", "http:request"],
		hooks: ["on_app_start", "on_stream_started"],
		entry: "plugin.lua",
		pluginDir: "/plugins/discord-rpc",
		entryPath: "/plugins/discord-rpc/plugin.lua",
		storagePath: "/storage/discord-rpc",
		logPath: "/logs/discord-rpc.log",
		schedules: [],
		...overrides,
	};
}

function renderCard(ui: ReactNode) {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	return render(
		<QueryClientProvider client={client}>{ui}</QueryClientProvider>,
	);
}

afterEach(cleanup);

describe("PluginCard overhaul", () => {
	it("shows localized status and collapses permission/hook walls behind disclosure", () => {
		renderCard(<PluginCard plugin={makePlugin()} />);

		expect(screen.getByText("Discord RPC")).toBeTruthy();
		expect(screen.getByText("Ativo")).toBeTruthy();
		expect(screen.getByText("Armazenamento")).toBeTruthy();
		expect(screen.getByText("Testar hook")).toBeTruthy();

		// Technical metadata, permission chips, and hooks stay hidden until expanded.
		expect(screen.queryByText("discord:rpc")).toBeNull();
		expect(screen.queryByText("discord-rpc")).toBeNull();

		fireEvent.click(screen.getByRole("button", { name: /Ver detalhes/i }));
		expect(screen.getByText("discord-rpc")).toBeTruthy();
		expect(screen.getByText("discord:rpc")).toBeTruthy();
		expect(screen.getByText("on_stream_started")).toBeTruthy();
	});

	it("localizes disabled plugin badges cleanly", () => {
		mockSettingsSchemas = [];
		renderCard(
			<PluginCard
				plugin={makePlugin({ enabled: false, runtimeStatus: "disabled" })}
			/>,
		);
		expect(screen.getByText("Desativado")).toBeTruthy();
		expect(screen.queryByText("Configurar")).toBeNull();
	});

	it("shows Configurar button when plugin registers settings schema", () => {
		mockSettingsSchemas = [
			{ pluginId: "discord-rpc", title: "Config", fields: [] },
		];
		renderCard(<PluginCard plugin={makePlugin()} />);
		expect(screen.getByText("Configurar")).toBeTruthy();
		expect(screen.queryByText("Erros/Logs")).toBeNull();
		mockSettingsSchemas = [];
	});

	it("shows Erros/Logs only when plugin has logs or errors", () => {
		renderCard(<PluginCard plugin={makePlugin({ hasLogs: true })} />);
		expect(screen.getByText("Erros/Logs")).toBeTruthy();
	});

	it("shows minimal Editar button next to toggle and invokes onEdit", () => {
		const onEdit = vi.fn();
		const plugin = makePlugin();
		renderCard(<PluginCard plugin={plugin} onEdit={onEdit} />);

		const editBtn = screen.getByRole("button", { name: "Editar Discord RPC" });
		fireEvent.click(editBtn);
		expect(onEdit).toHaveBeenCalledWith(plugin);
	});
});
