/** Defaults mirror `server/src/plugins/config.rs` and remain overridable for diagnostics. */

const SECOND_MS = 1_000;

function readNumber(envKey: string, fallback: number): number {
	const raw = (import.meta.env as Record<string, string | undefined>)[envKey];
	if (!raw) return fallback;
	const parsed = Number(raw);
	return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const PLUGIN_LIST_STALE_MS = readNumber(
	"VITE_WALUNA_PLUGIN_LIST_STALE_MS",
	30 * SECOND_MS,
);

export const PLUGIN_LIST_REFETCH_MS = readNumber(
	"VITE_WALUNA_PLUGIN_LIST_REFETCH_MS",
	60 * SECOND_MS,
);

export const PLUGIN_INSPECT_STALE_MS = readNumber(
	"VITE_WALUNA_PLUGIN_INSPECT_STALE_MS",
	5 * SECOND_MS,
);

export const PLUGIN_INSPECT_REFETCH_MS = readNumber(
	"VITE_WALUNA_PLUGIN_INSPECT_REFETCH_MS",
	5 * SECOND_MS,
);

export const PLUGIN_LOG_LINES_DEFAULT = readNumber(
	"VITE_WALUNA_PLUGIN_LOG_LINES",
	120,
);

export const PLUGIN_SENSITIVE_PERMISSIONS = new Set<string>([
	"discord:rpc",
	"downloads:control",
	"http:request",
	"library:write",
	"navigation:control",
	"player:control",
	"profiles:write",
	"profiles:avatars",
	"assets:write",
	"schedule:write",
	"settings:write",
	"sources:read",
	"sources:write",
	"torrent:read",
	"ui:modal",
	"ui:slot",
]);
