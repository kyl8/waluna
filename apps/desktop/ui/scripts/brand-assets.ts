import { readdir, readFile } from "node:fs/promises";
import type { Plugin } from "vite";

const assets = {
	"/brand/logo.svg": ["brand/logo.svg", "image/svg+xml"],
	"/brand/icon.svg": ["brand/app-icon.svg", "image/svg+xml"],
	"/brand/startup.webp": ["splash/poster.webp", "image/webp"],
	"/brand/startup.webm": ["splash/welcome.webm", "video/webm"],
	"/brand/loading.webp": ["loading/sleepy.webp", "image/webp"],
	"/brand/emotes/sad.webp": ["emotes/sad.webp", "image/webp"],
	"/brand/emotes/confused.webp": ["emotes/confused.webp", "image/webp"],
} as const;

const source = (file: string) =>
	new URL(`../../../assets/${file}`, import.meta.url);
const manifest = "/loading-assets.json";
const emotePrefix = "/brand/emotes/";
const emoteFile = /^\/brand\/emotes\/([a-z0-9-]+\.webp)$/;
const emotesDir = "loading/";

async function emotePaths() {
	const files = await readdir(source(emotesDir), { withFileTypes: true });
	return files
		.filter((file) => file.isFile() && emoteFile.test(emotePrefix + file.name))
		.map((file) => emotePrefix + file.name)
		.sort();
}

export function brandAssetsPlugin(): Plugin {
	return {
		name: "waluna-brand-assets",
		configureServer({ middlewares }) {
			middlewares.use((request, response, next) => {
				const path = request.url?.split("?")[0] ?? "";
				if (request.method !== "GET") return next();
				if (path === manifest) {
					response.setHeader("Content-Type", "application/json; charset=utf-8");
					response.setHeader("Cache-Control", "no-store");
					void emotePaths().then((files) => response.end(JSON.stringify(files)), next);
					return;
				}

				const asset = Object.hasOwn(assets, path)
					? assets[path as keyof typeof assets]
					: emoteFile.exec(path)?.[1]
						? [emotesDir + emoteFile.exec(path)?.[1], "image/webp"]
						: undefined;
				if (!asset) return next();
				const [file, type] = asset;
				void readFile(source(file)).then(
					(bytes) => {
						response.setHeader("Content-Type", type);
						response.end(bytes);
					},
					(error: NodeJS.ErrnoException) =>
						error.code === "ENOENT" ? next() : next(error),
				);
			});
		},
		async generateBundle() {
			if (this.environment.name !== "client") return;
			for (const [path, [file]] of Object.entries(assets)) {
				this.emitFile({
					type: "asset",
					fileName: path.slice(1),
					source: await readFile(source(file)),
				});
			}
			const emotes = await emotePaths();
			for (const path of emotes) {
				this.emitFile({
					type: "asset",
					fileName: path.slice(1),
					source: await readFile(source(emotesDir + path.slice(emotePrefix.length))),
				});
			}
			this.emitFile({
				type: "asset",
				fileName: manifest.slice(1),
				source: JSON.stringify(emotes),
			});
		},
	};
}
