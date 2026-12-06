import {
	type SourceAuthStatus,
	startSourceBrowserAuthFn,
} from "@/server/sources";
import { isDesktopRuntime } from "@/server/utils";

export interface SourceAuthCompleteEvent {
	sourceId: string;
	requestedSourceId?: string;
	ok: boolean;
	cancelled?: boolean;
	cookieCount?: number;
	error?: string | null;
}

export interface SourceAuthGroup {
	primary: SourceAuthStatus;
	sharedSources: SourceAuthStatus[];
}

export interface StartSourceConnectResult {
	mode: "desktop-window" | "external-browser";
	message: string;
	loginUrl?: string;
}

/**
 * Groups sources sharing a session via `authSessionSource` under their primary
 * source so users connect Discord once instead of seeing duplicate login cards.
 */
export function groupAuthSources(
	statuses: SourceAuthStatus[],
): SourceAuthGroup[] {
	const authOnly = statuses.filter((status) => status.hasAuth);
	const byId = new Map(authOnly.map((status) => [status.sourceId, status]));
	const sharedMap = new Map<string, SourceAuthStatus[]>();
	const primaries: SourceAuthStatus[] = [];

	for (const status of authOnly) {
		const parentId = status.authSessionSource;
		if (parentId && parentId !== status.sourceId && byId.has(parentId)) {
			const children = sharedMap.get(parentId) || [];
			children.push(status);
			sharedMap.set(parentId, children);
			continue;
		}
		primaries.push(status);
	}

	return primaries.map((primary) => ({
		primary,
		sharedSources: sharedMap.get(primary.sourceId) || [],
	}));
}

export function isSourceAuthRequiredError(error?: string | null): boolean {
	if (!error) return false;
	const normalized = error.toLowerCase();
	return (
		normalized.includes("auth_required") ||
		normalized.includes("precisa de login") ||
		normalized.includes("requires login") ||
		normalized.includes("login again") ||
		normalized.includes("log in again") ||
		normalized.includes("auth missing") ||
		normalized.includes("connect the source") ||
		normalized.includes("sessão expirada") ||
		normalized.includes("sessao expirada") ||
		normalized.includes("session expired") ||
		normalized.includes("expired session") ||
		normalized.includes("please log in again") ||
		normalized.includes("unauthorized") ||
		normalized.includes("http 401") ||
		normalized.includes("http 403") ||
		normalized.includes(" 401") ||
		normalized.includes(" 403")
	);
}

export function sourceAuthErrorMessage(
	error: unknown,
	sourceName: string,
): string {
	const raw = error instanceof Error ? error.message : String(error ?? "");
	const firstLine = raw
		.replace(/^Error:\s*/i, "")
		.split("\n")[0]
		.trim();

	if (isSourceAuthRequiredError(raw)) {
		return `${sourceName} precisa de login neste perfil.`;
	}

	if (firstLine) return firstLine;
	return `Não foi possível abrir login de ${sourceName}.`;
}

export function isDiscordSourceAuth(status: SourceAuthStatus): boolean {
	const target =
		`${status.sourceId} ${status.loginUrl || ""} ${status.renewUrl || ""}`.toLowerCase();
	return /anitsu|twicestans|discord/.test(target);
}

export function formatAuthProviderLabel(status: SourceAuthStatus): string {
	if (isDiscordSourceAuth(status)) return "Discord OAuth";
	switch (status.authType) {
		case "browser":
			return "Browser / OAuth";
		case "oauth":
			return "OAuth";
		case "cookie":
			return "Cookie";
		case "jwt":
			return "Token JWT";
		case "custom":
			return "Sessão";
		default:
			return "Login";
	}
}

export function formatRelativeTimePt(timestampMs?: number): string | null {
	if (!timestampMs || !Number.isFinite(timestampMs)) return null;
	const diffMs = Date.now() - timestampMs;
	const absMin = Math.round(Math.abs(diffMs) / 60_000);
	if (absMin < 1) return diffMs >= 0 ? "agora" : "em instantes";
	if (absMin < 60) return diffMs >= 0 ? `há ${absMin} min` : `em ${absMin} min`;
	const absHours = Math.round(absMin / 60);
	if (absHours < 24) {
		return diffMs >= 0 ? `há ${absHours}h` : `em ${absHours}h`;
	}
	const absDays = Math.round(absHours / 24);
	return diffMs >= 0 ? `há ${absDays}d` : `em ${absDays}d`;
}

export async function startSourceConnect({
	sourceId,
	sourceName,
	switchAccount = false,
	forceExternalBrowser = false,
}: {
	sourceId: string;
	sourceName: string;
	loginUrl?: string | null;
	switchAccount?: boolean;
	forceExternalBrowser?: boolean;
}): Promise<StartSourceConnectResult> {
	if (isDesktopRuntime() && !forceExternalBrowser) {
		const { invoke } = await import("@tauri-apps/api/core");
		const started = await invoke<{
			sourceId: string;
			sessionSourceId: string;
			loginUrl: string;
		}>("waluna_open_source_auth_window", {
			sourceId,
			switchAccount,
		});
		return {
			mode: "desktop-window",
			loginUrl: started.loginUrl,
			message: isDiscordSourceAuth({
				sourceId,
				sourceName,
				profileId: "",
				hasAuth: true,
				authType: "browser",
				status: "disconnected",
				connected: false,
				renewFailures: 0,
				loginUrl: started.loginUrl,
			})
				? "Autorize o acesso no Discord dentro da janela aberta. A sessão será salva automaticamente."
				: `Conclua o login de ${sourceName} na janela integrada.`,
		};
	}

	const result = await startSourceBrowserAuthFn({ data: sourceId });
	return {
		mode: "external-browser",
		loginUrl: result.data.loginUrl,
		message: result.data.message,
	};
}

export async function focusDesktopSourceAuthWindow(): Promise<boolean> {
	if (!isDesktopRuntime()) return false;
	const { invoke } = await import("@tauri-apps/api/core");
	return invoke<boolean>("waluna_focus_source_auth_window");
}

export async function closeDesktopSourceAuthWindow(): Promise<boolean> {
	if (!isDesktopRuntime()) return false;
	const { invoke } = await import("@tauri-apps/api/core");
	return invoke<boolean>("waluna_close_source_auth_window");
}

export async function clearDesktopSourceAuthCookies(
	includeDiscord = false,
): Promise<void> {
	if (!isDesktopRuntime()) return;
	const { invoke } = await import("@tauri-apps/api/core");
	await invoke("waluna_clear_source_auth_cookies", { includeDiscord });
}

export function subscribeSourceAuthEvents(
	onComplete: (event: SourceAuthCompleteEvent) => void,
): () => void {
	let active = true;
	let unlistenTauri: (() => void) | null = null;

	const onWindowMessage = (messageEvent: MessageEvent) => {
		const payload = messageEvent.data as
			| (SourceAuthCompleteEvent & { type?: string })
			| null;
		if (!payload || payload.type !== "waluna:source-auth-complete") return;
		onComplete({
			sourceId: String(payload.sourceId || ""),
			requestedSourceId: payload.requestedSourceId
				? String(payload.requestedSourceId)
				: undefined,
			ok: Boolean(payload.ok),
			cancelled: Boolean(payload.cancelled),
			cookieCount: Number(payload.cookieCount || 0),
			error: payload.error ?? null,
		});
	};

	if (typeof window !== "undefined") {
		window.addEventListener("message", onWindowMessage);
	}

	if (isDesktopRuntime()) {
		import("@tauri-apps/api/event")
			.then(({ listen }) =>
				listen<SourceAuthCompleteEvent>("waluna:source-auth-complete", (ev) => {
					if (!active) return;
					onComplete(ev.payload);
				}),
			)
			.then((unlisten) => {
				if (active) unlistenTauri = unlisten;
				else unlisten();
			})
			.catch(() => {});
	}

	return () => {
		active = false;
		if (unlistenTauri) {
			unlistenTauri();
			unlistenTauri = null;
		}
		if (typeof window !== "undefined") {
			window.removeEventListener("message", onWindowMessage);
		}
	};
}
