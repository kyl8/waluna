import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

const setupHtml = readFileSync(
	resolve(process.cwd(), "public/setup.html"),
	"utf8",
);
const scriptStart = setupHtml.lastIndexOf("<script>");
const scriptEnd = setupHtml.lastIndexOf("</script>");
const setupMarkup = `${setupHtml.slice(0, scriptStart)}${setupHtml.slice(scriptEnd + 9)}`;
const setupScript = setupHtml.slice(scriptStart + 8, scriptEnd);

function renderSetup() {
	const minimize = vi.fn();
	const toggleMaximize = vi.fn();
	const close = vi.fn();
	const invoke = vi.fn(async (command: string) => {
		if (command === "setup_run_diagnostics") {
			return { checks: [], blockingErrors: 0 };
		}
		if (command === "waluna_test_nekobt_api_key") {
			return { ok: true, code: "connected", message: "Connection successful." };
		}
		return undefined;
	});

	document.open();
	document.write(setupMarkup);
	document.close();
	Object.defineProperty(window, "__WALUNA_CACHE_SETUP__", {
		configurable: true,
		value: { candidates: [], defaultStorageDir: "D:\\Waluna" },
	});
	Object.defineProperty(window, "__TAURI__", {
		configurable: true,
		value: {
			core: { invoke },
			window: {
				getCurrentWindow: () => ({ minimize, toggleMaximize, close }),
			},
		},
	});
	window.Function(setupScript)();

	return { minimize, toggleMaximize, close, invoke };
}

describe("desktop setup interactions", () => {
	it("advances when Começar is clicked without inline handlers", () => {
		expect(setupHtml).not.toContain("onclick=");
		renderSetup();

		document.querySelector<HTMLButtonElement>('[data-go-to="1"]')?.click();

		expect(document.querySelector('[data-step="0"]')?.classList).not.toContain(
			"visible",
		);
		expect(document.querySelector('[data-step="1"]')?.classList).toContain(
			"visible",
		);
	});

	it("runs all setup window controls", () => {
		const { minimize, toggleMaximize, close } = renderSetup();

		for (const action of ["minimize", "maximize", "close"]) {
			document
				.querySelector<HTMLButtonElement>(`[data-window-action="${action}"]`)
				?.click();
		}

		expect(minimize).toHaveBeenCalledOnce();
		expect(toggleMaximize).toHaveBeenCalledOnce();
		expect(close).toHaveBeenCalledOnce();
	});

	it("selects Nyaa without requiring a nekoBT key", async () => {
		const { invoke } = renderSetup();
		document
			.querySelector<HTMLButtonElement>('[data-torrent-provider="nyaa"]')
			?.click();
		expect(document.querySelector("#nekobt-config")?.classList).toContain(
			"hidden",
		);
		expect(
			document.querySelector<HTMLInputElement>("#nekobt-api-key")?.disabled,
		).toBe(true);
		document
			.querySelector<HTMLButtonElement>('[data-action="save-torrent"]')
			?.click();
		await vi.waitFor(() =>
			expect(invoke).toHaveBeenCalledWith("waluna_save_torrent_config", {
				config: { provider: "nyaa", apiKey: null, fallbackEnabled: false },
			}),
		);
	});

	it("tests the nekoBT key through the Tauri command", async () => {
		const { invoke } = renderSetup();
		const input = document.querySelector<HTMLInputElement>("#nekobt-api-key");
		if (input) input.value = "private-key";
		document
			.querySelector<HTMLButtonElement>('[data-action="test-nekobt"]')
			?.click();
		await vi.waitFor(() =>
			expect(invoke).toHaveBeenCalledWith("waluna_test_nekobt_api_key", {
				apiKey: "private-key",
			}),
		);
		expect(document.querySelector("#nekobt-status")?.textContent).toContain(
			"successful",
		);
	});
});
