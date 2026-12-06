import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { Plugin } from "vite";

const manifest = "loading-assets.json";

export async function readLoadingAssets(publicDir: string) {
	if (!publicDir) return [];
	const files = await readdir(join(publicDir, "loading"), { withFileTypes: true })
		.catch((error: NodeJS.ErrnoException) => {
			if (error.code === "ENOENT" || error.code === "ENOTDIR") return [];
			throw error;
		});
	return files
		.filter((file) => file.isFile() && /\.(gif|webp|png|jpe?g|apng|avif)$/i.test(file.name))
		.map((file) => `/loading/${encodeURIComponent(file.name)}`)
		.sort();
}

export function loadingAssetsPlugin(): Plugin {
	return {
		name: "waluna-loading-assets",
		configureServer({ config, middlewares }) {
			middlewares.use(`/${manifest}`, (request, response, next) => {
				if (request.method !== "GET") return next();
				response.setHeader("Content-Type", "application/json; charset=utf-8");
				response.setHeader("Cache-Control", "no-store");
				void readLoadingAssets(config.publicDir).then(
					(files) => response.end(JSON.stringify(files)),
					next,
				);
			});
		},
		async generateBundle() {
			if (this.environment.name !== "client") return;
			this.emitFile({
				type: "asset",
				fileName: manifest,
				source: JSON.stringify(await readLoadingAssets(this.environment.config.publicDir)),
			});
		},
	};
}
