import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import tauri from "@tauri-apps/cli";

const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));
process.env.TAURI_APP_PATH = repoRoot;
process.env.TAURI_FRONTEND_PATH = fileURLToPath(new URL("../", import.meta.url));

if (process.platform === "win32") {
	// Route temporary build/linker files to the workspace drive so a tight C: drive never fails builds
	const localTmp = path.join(repoRoot, ".tmp");
	try {
		mkdirSync(localTmp, { recursive: true });
		process.env.TEMP = localTmp;
		process.env.TMP = localTmp;
	} catch {
		// Keep system TEMP if directory creation fails
	}

	// Auto-restore libmpv runtime into target/bundle-runtime if `cargo clean` wiped target/
	const bundleRuntime = path.join(repoRoot, "target", "bundle-runtime");
	const cachedRuntime = path.join(repoRoot, ".cache", "bundle-runtime");
	for (const file of ["libmpv-2.dll", "LICENSE.LGPL"]) {
		const dest = path.join(bundleRuntime, file);
		const src = path.join(cachedRuntime, file);
		if (!existsSync(dest) && existsSync(src)) {
			try {
				mkdirSync(bundleRuntime, { recursive: true });
				copyFileSync(src, dest);
			} catch {
				// Best-effort restore
			}
		}
	}

	// Prevent parallel rustc instances from exhausting Windows commit charge (os error 1455)
	if (!process.env.CARGO_BUILD_JOBS) {
		const freeGb = os.freemem() / (1024 ** 3);
		process.env.CARGO_BUILD_JOBS = freeGb < 3 ? "1" : freeGb < 8 ? "2" : "4";
	}
}

await tauri.run(process.argv.slice(2));
