import { fileURLToPath } from "node:url";
import tauri from "@tauri-apps/cli";

process.env.TAURI_APP_PATH = fileURLToPath(new URL("../../../../", import.meta.url));
process.env.TAURI_FRONTEND_PATH = fileURLToPath(new URL("../", import.meta.url));

await tauri.run(process.argv.slice(2));
