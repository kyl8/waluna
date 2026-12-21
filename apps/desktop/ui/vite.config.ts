import { existsSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import type { Plugin, ViteDevServer } from "vite";
import { defineConfig } from "vite";
import viteTsConfigPaths from "vite-tsconfig-paths";
import { brandAssetsPlugin } from "./scripts/brand-assets";

function isPrivateClientAddress(rawAddress?: string | null): boolean {
	const value = (rawAddress || "").trim().toLowerCase();
	if (!value) return true;
	const address = value.startsWith("::ffff:")
		? value.slice("::ffff:".length)
		: value;
	if (address === "::1" || address === "127.0.0.1" || address === "localhost") {
		return true;
	}
	if (address.startsWith("10.")) return true;
	if (address.startsWith("192.168.")) return true;
	const match = address.match(/^172\.(\d+)\./u);
	if (match) {
		const second = Number(match[1]);
		if (second >= 16 && second <= 31) return true;
	}
	if (
		address.startsWith("fc") ||
		address.startsWith("fd") ||
		address.startsWith("fe80:")
	) {
		return true;
	}
	return false;
}

function privateNetworkGuard(): Plugin {
	return {
		name: "waluna-private-network-guard",
		configureServer(server) {
			server.middlewares.use((req, res, next) => {
				if (isPrivateClientAddress(req.socket.remoteAddress)) {
					next();
					return;
				}
				res.statusCode = 403;
				res.setHeader("Content-Type", "text/plain; charset=utf-8");
				res.end(
					"Waluna local gateway only accepts loopback or private LAN clients.",
				);
			});
		},
	};
}

const config = defineConfig(async () => {
	const optionalDevtools =
		process.env.WALUNA_DEVTOOLS === "1"
			? [(await import("@tanstack/devtools-vite")).devtools()]
			: [];
	const apiTarget =
		process.env.WALUNA_DEV_API_TARGET ||
		process.env.WALUNA_API_URL ||
		"http://127.0.0.1:8080";

	return {
		// Don't clear the terminal so Tauri logs are visible in dev mode
		clearScreen: false,
		optimizeDeps: {
			include: ["use-sync-external-store/shim/with-selector"],
		},
		server: {
			host: "0.0.0.0",
			port: 3000,
			strictPort: true,
			watch: {
				ignored: [
					"**/native/target/**",
					"**/target/**",
					"**/dist/**",
					"**/.git/**",
				],
			},
			proxy: {
				"/api": {
					target: apiTarget,
					changeOrigin: true,
					rewrite: (path: string) => path.replace(/^\/api/u, ""),
				},
				"/sources": {
					target: apiTarget,
					changeOrigin: true,
					bypass: (req: IncomingMessage) =>
						req.method === "GET" &&
						req.url?.split("?")[0] === "/sources" &&
						req.headers.accept?.includes("text/html")
							? req.url
							: undefined,
				},
				"/ws": {
					target: apiTarget,
					ws: true,
					changeOrigin: false,
				},
				"/plugins": {
					target: apiTarget,
					changeOrigin: true,
					bypass: (req: IncomingMessage) =>
						req.method === "GET" &&
						req.url?.split("?")[0] === "/plugins" &&
						req.headers.accept?.includes("text/html")
							? req.url
							: undefined,
				},
				"/marketplace": {
					target: apiTarget,
					changeOrigin: true,
					bypass: (req: IncomingMessage) =>
						req.method === "GET" &&
						req.url?.split("?")[0] === "/marketplace" &&
						req.headers.accept?.includes("text/html")
							? req.url
							: undefined,
				},
				"/extensions": {
					target: apiTarget,
					changeOrigin: true,
				},
				"/playground": {
					target: apiTarget,
					changeOrigin: true,
				},
			},
		},
		resolve: {
			alias: {
				"@": fileURLToPath(new URL("./src", import.meta.url)),
				"use-sync-external-store/shim/with-selector": fileURLToPath(
					new URL(
						"./src/lib/use-sync-external-store-with-selector.ts",
						import.meta.url,
					),
				),
				"use-sync-external-store/shim/with-selector.js": fileURLToPath(
					new URL(
						"./src/lib/use-sync-external-store-with-selector.ts",
						import.meta.url,
					),
				),
			},
		},
		plugins: [
			...optionalDevtools,
			privateNetworkGuard(),
			brandAssetsPlugin(),

			// Serve root static HTML entrypoints directly from public/ before TanStack Start intercepts
			{
				name: "waluna-static-window-html",
				configureServer(server: ViteDevServer) {
					server.middlewares.use(
						(req: IncomingMessage, res: ServerResponse, next: () => void) => {
							const pathname = req.url?.split("?")[0];
							if (
								pathname === "/setup.html" ||
								pathname === "/splash.html" ||
								pathname === "/tray.html"
							) {
								const file = fileURLToPath(
									new URL(`./public${pathname}`, import.meta.url),
								);
								if (existsSync(file)) {
									res.setHeader("Content-Type", "text/html; charset=utf-8");
									res.end(readFileSync(file, "utf-8"));
									return;
								}
							}
							next();
						},
					);
				},
			},

			viteTsConfigPaths({
				projects: ["./tsconfig.json"],
			}),

			tailwindcss(),

			tanstackStart({
				spa: {
					enabled: true,
					prerender: {
						outputPath: "/index",
					},
				},
			}),

			viteReact(),
		],
	};
});

export default config;
