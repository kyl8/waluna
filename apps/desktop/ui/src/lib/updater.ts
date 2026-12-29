import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { t } from "@/lib/i18n";
import {
	dismissNotificationsWhere,
	pushNotification,
} from "@/lib/notifications";
import { isDesktopRuntime } from "@/server/utils";

export const APP_UPDATE_NOTIFICATION_DEDUPE_KEY = "waluna-app-update";
export const APP_UPDATE_ACTION_ROUTE = "/__waluna-update";
const HIDE_STARTUP_UPDATE_PROMPT_KEY = "waluna:updater:hide-startup-prompt";
const FALLBACK_APP_VERSION = "0.1.17";
const GITHUB_RELEASES_API =
	"https://api.github.com/repos/kyl8/waluna/releases?per_page=6";
const GITHUB_RELEASES_PAGE = "https://github.com/kyl8/waluna/releases";

export type AppUpdaterStatus =
	| "idle"
	| "checking"
	| "available"
	| "downloading"
	| "installing"
	| "up_to_date"
	| "error";

export interface AvailableAppUpdate {
	version: string;
	currentVersion: string;
	body: string;
	date?: string;
	mandatory: boolean;
	isPreview?: boolean;
	isPortable?: boolean;
	manualDownloadOnly?: boolean;
	portableUrl?: string;
	releaseUrl?: string;
}

export interface UpdateDownloadProgress {
	downloaded: number;
	total: number | null;
	percent: number | null;
}

export interface AppUpdaterSnapshot {
	currentVersion: string;
	isPortable: boolean;
	status: AppUpdaterStatus;
	availableUpdate: AvailableAppUpdate | null;
	promptOpen: boolean;
	hideStartupUpdatePrompt: boolean;
	downloadProgress: UpdateDownloadProgress;
	error: string | null;
	lastCheckedAt: number | null;
}

interface TauriUpdateLike {
	version: string;
	currentVersion?: string;
	body?: string | null;
	date?: string | null;
	downloadAndInstall: (
		onEvent?: (event: {
			event: "Started" | "Progress" | "Finished";
			data?: { contentLength?: number; chunkLength?: number };
		}) => void,
	) => Promise<void>;
}

const listeners = new Set<() => void>();
let activeTauriUpdate: TauriUpdateLike | null = null;
let previewDownloadTimer: number | null = null;
let portableOverrideForTests: boolean | null = null;
let resolvedPortableState: boolean | null = null;

export function isPortableRuntime(): boolean {
	if (portableOverrideForTests !== null) return portableOverrideForTests;
	if (resolvedPortableState !== null) return resolvedPortableState;
	if (typeof window === "undefined") return false;
	const desktopWindow = window as Window & {
		__WALUNA_PORTABLE__?: boolean;
	};
	return Boolean(desktopWindow.__WALUNA_PORTABLE__);
}

export async function resolvePortableRuntime(): Promise<boolean> {
	if (portableOverrideForTests !== null) {
		if (snapshot.isPortable !== portableOverrideForTests) {
			emit({ isPortable: portableOverrideForTests });
		}
		return portableOverrideForTests;
	}
	if (typeof window !== "undefined") {
		const desktopWindow = window as Window & {
			__WALUNA_PORTABLE__?: boolean;
		};
		if (typeof desktopWindow.__WALUNA_PORTABLE__ === "boolean") {
			resolvedPortableState = desktopWindow.__WALUNA_PORTABLE__;
			if (snapshot.isPortable !== resolvedPortableState) {
				emit({ isPortable: resolvedPortableState });
			}
			return resolvedPortableState;
		}
	}
	if (!isDesktopRuntime()) return false;
	try {
		const { invoke } = await import("@tauri-apps/api/core");
		const portable = Boolean(await invoke<boolean>("waluna_is_portable"));
		resolvedPortableState = portable;
		if (snapshot.isPortable !== portable) {
			emit({ isPortable: portable });
		}
		return portable;
	} catch {
		return isPortableRuntime();
	}
}

function readHideStartupPrompt(): boolean {
	if (typeof window === "undefined") return false;
	try {
		return window.localStorage.getItem(HIDE_STARTUP_UPDATE_PROMPT_KEY) === "1";
	} catch {
		return false;
	}
}

function writeHideStartupPrompt(value: boolean) {
	if (typeof window === "undefined") return;
	try {
		if (value) {
			window.localStorage.setItem(HIDE_STARTUP_UPDATE_PROMPT_KEY, "1");
		} else {
			window.localStorage.removeItem(HIDE_STARTUP_UPDATE_PROMPT_KEY);
		}
	} catch {
		// Ignore localStorage quota/private-mode errors
	}
}

let snapshot: AppUpdaterSnapshot = {
	currentVersion: FALLBACK_APP_VERSION,
	isPortable: isPortableRuntime(),
	status: "idle",
	availableUpdate: null,
	promptOpen: false,
	hideStartupUpdatePrompt: readHideStartupPrompt(),
	downloadProgress: { downloaded: 0, total: null, percent: null },
	error: null,
	lastCheckedAt: null,
};

function emit(next: Partial<AppUpdaterSnapshot>) {
	snapshot = { ...snapshot, ...next };
	for (const listener of listeners) {
		listener();
	}
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

function getSnapshot(): AppUpdaterSnapshot {
	return snapshot;
}

export function useAppUpdater(): AppUpdaterSnapshot {
	return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function isMandatoryReleaseNotes(body?: string | null): boolean {
	return /\[mandatory\]/i.test(body ?? "");
}

export function normalizeSemver(raw?: string | null): [number, number, number] | null {
	const cleaned = (raw ?? "").trim().replace(/^v/i, "").split("-")[0];
	const parts = cleaned.split(".").map((n) => Number.parseInt(n, 10));
	if (parts.length < 2 || parts.some((n) => !Number.isFinite(n) || n < 0)) {
		return null;
	}
	return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

export function isNewerVersion(candidate: string, current: string): boolean {
	const a = normalizeSemver(candidate);
	const b = normalizeSemver(current);
	if (!a || !b) return false;
	for (let i = 0; i < 3; i += 1) {
		if (a[i] > b[i]) return true;
		if (a[i] < b[i]) return false;
	}
	return false;
}

function extractErrorMessage(error: unknown): string {
	if (typeof error === "string" && error.trim()) return error.trim();
	if (error instanceof Error && error.message.trim()) return error.message.trim();
	return t("updater.toast.checkFailed");
}

interface GithubReleaseAssetRecord {
	name?: string;
	browser_download_url?: string;
}

interface GithubReleaseRecord {
	tag_name?: string;
	html_url?: string;
	body?: string | null;
	published_at?: string | null;
	draft?: boolean;
	assets?: GithubReleaseAssetRecord[];
}

function pickPortableAssetUrl(
	assets?: GithubReleaseAssetRecord[],
): string | undefined {
	if (!Array.isArray(assets)) return undefined;
	const valid = assets.filter(
		(asset): asset is { name: string; browser_download_url: string } =>
			Boolean(asset.name && asset.browser_download_url),
	);
	const portableZip =
		valid.find((asset) => {
			const lower = asset.name.toLowerCase();
			return lower.includes("portable") && lower.endsWith(".zip");
		}) ??
		valid.find((asset) => {
			const lower = asset.name.toLowerCase();
			return lower.includes("windows") && lower.endsWith(".zip");
		}) ??
		valid.find((asset) => asset.name.toLowerCase().endsWith(".zip"));
	return portableZip?.browser_download_url;
}

async function checkGithubReleasesFallback(
	currentVersion: string,
	isPortable: boolean,
): Promise<AvailableAppUpdate | null> {
	const response = await fetch(GITHUB_RELEASES_API, {
		headers: { Accept: "application/vnd.github+json" },
		signal: AbortSignal.timeout(8000),
	});
	if (!response.ok) {
		throw new Error(`GitHub respondeu HTTP ${response.status}`);
	}
	const releases = (await response.json()) as GithubReleaseRecord[];
	if (!Array.isArray(releases)) return null;

	let best: {
		version: string;
		release: GithubReleaseRecord;
	} | null = null;

	for (const release of releases) {
		if (release.draft || !release.tag_name) continue;
		const parsed = normalizeSemver(release.tag_name);
		if (!parsed) continue;
		const version = `${parsed[0]}.${parsed[1]}.${parsed[2]}`;
		if (!isNewerVersion(version, currentVersion)) continue;
		if (!best || isNewerVersion(version, best.version)) {
			best = { version, release };
		}
	}

	if (!best) return null;
	const body = best.release.body ?? "";
	const releaseUrl =
		best.release.html_url ||
		`https://github.com/kyl8/waluna/releases/tag/${best.release.tag_name}`;
	return {
		version: best.version,
		currentVersion,
		body,
		date: best.release.published_at ?? undefined,
		mandatory: isMandatoryReleaseNotes(body),
		isPreview: false,
		isPortable,
		manualDownloadOnly: true,
		portableUrl: pickPortableAssetUrl(best.release.assets),
		releaseUrl,
	};
}

export function formatReleaseNotesSummary(body?: string | null): string {
	const cleaned = (body ?? "")
		.replace(/\[mandatory\]/gi, "")
		.replace(/^#+\s*/gm, "")
		.replace(/\*\*/g, "")
		.trim();
	if (!cleaned) return "";
	const lines = cleaned
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(Boolean);
	return lines.slice(0, 4).join("\n");
}

export function setHideStartupUpdatePrompt(hidden: boolean) {
	writeHideStartupPrompt(hidden);
	emit({ hideStartupUpdatePrompt: hidden });
}

export function openUpdatePrompt() {
	if (!snapshot.availableUpdate) return;
	emit({ promptOpen: true, error: null });
}

export function dismissUpdatePrompt() {
	if (snapshot.availableUpdate?.mandatory) return;
	if (snapshot.status === "downloading" || snapshot.status === "installing") {
		return;
	}
	emit({ promptOpen: false });
}

function syncAppUpdateBellNotification(update: AvailableAppUpdate | null) {
	if (!update) {
		dismissNotificationsWhere(
			(item) => item.dedupeKey === APP_UPDATE_NOTIFICATION_DEDUPE_KEY,
		);
		return;
	}
	const manualMode = Boolean(update.isPortable || update.manualDownloadOnly);
	pushNotification({
		title: update.mandatory
			? t("updater.toast.mandatoryTitle")
			: t("runtime.updateAvailableTitle"),
		message: manualMode
			? t("updater.toast.manualMessage", { version: update.version })
			: t("updater.toast.readyMessage", { version: update.version }),
		kind: "release",
		priority: update.mandatory ? "critical" : "high",
		route: APP_UPDATE_ACTION_ROUTE,
		actionLabel: manualMode
			? t("updater.toast.downloadAction")
			: t("updater.toast.updateNowAction"),
		persist: true,
		silentToast: true,
		dedupeKey: APP_UPDATE_NOTIFICATION_DEDUPE_KEY,
	});
}

async function openExternalUrl(url: string): Promise<void> {
	if (isDesktopRuntime()) {
		const { invoke } = await import("@tauri-apps/api/core");
		await invoke("waluna_open_external_url", { url });
		return;
	}
	window.open(url, "_blank", "noopener,noreferrer");
}

export async function openUpdateReleasePage(): Promise<void> {
	const update = snapshot.availableUpdate;
	const targetUrl = update?.releaseUrl || GITHUB_RELEASES_PAGE;
	try {
		await openExternalUrl(targetUrl);
	} catch (error) {
		const message = extractErrorMessage(error);
		emit({ status: "error", error: message });
		toast.error(message);
	}
}

export async function resolveCurrentAppVersion(): Promise<string> {
	void resolvePortableRuntime();
	if (!isDesktopRuntime()) return snapshot.currentVersion;
	try {
		const { getVersion } = await import("@tauri-apps/api/app");
		const version = await getVersion();
		if (version) {
			emit({ currentVersion: version });
			return version;
		}
	} catch {
		// Fall back to default version when running outside Tauri
	}
	return snapshot.currentVersion;
}

export async function checkForAppUpdate(options?: {
	manual?: boolean;
}): Promise<AvailableAppUpdate | null> {
	const manual = Boolean(options?.manual);
	const [currentVersion, portable] = await Promise.all([
		resolveCurrentAppVersion(),
		resolvePortableRuntime(),
	]);

	emit({ status: "checking", isPortable: portable, error: null });

	// 1) Try native signed Tauri updater ONLY for installed desktop builds (never in Portable mode).
	if (isDesktopRuntime() && !portable) {
		try {
			const { check } = await import("@tauri-apps/plugin-updater");
			const result = (await check()) as TauriUpdateLike | null;
			const checkedAt = Date.now();
			if (result) {
				activeTauriUpdate = result;
				const mandatory = isMandatoryReleaseNotes(result.body);
				const update: AvailableAppUpdate = {
					version: result.version,
					currentVersion: result.currentVersion || currentVersion,
					body: result.body ?? "",
					date: result.date ?? undefined,
					mandatory,
					isPreview: false,
					isPortable: false,
					manualDownloadOnly: false,
				};
				syncAppUpdateBellNotification(update);

				const shouldOpenPrompt =
					manual || mandatory || !snapshot.hideStartupUpdatePrompt;
				emit({
					status: "available",
					availableUpdate: update,
					promptOpen: shouldOpenPrompt,
					lastCheckedAt: checkedAt,
					error: null,
				});
				return update;
			}
			activeTauriUpdate = null;
			syncAppUpdateBellNotification(null);
			emit({
				status: "up_to_date",
				availableUpdate: null,
				promptOpen: false,
				lastCheckedAt: checkedAt,
				error: null,
			});
			if (manual) {
				toast.success(
					t("updater.toast.upToDate", { version: currentVersion }),
				);
			}
			return null;
		} catch {
			// Fall back to GitHub Releases API (e.g. prerelease channel or unsigned dev/placeholder pubkey).
		}
	}

	// 2) Portable mode or fallback: check GitHub Releases API directly.
	try {
		const fallbackUpdate = await checkGithubReleasesFallback(
			currentVersion,
			portable,
		);
		const checkedAt = Date.now();
		activeTauriUpdate = null;

		if (!fallbackUpdate) {
			syncAppUpdateBellNotification(null);
			emit({
				status: "up_to_date",
				availableUpdate: null,
				promptOpen: false,
				lastCheckedAt: checkedAt,
				error: null,
			});
			if (manual) {
				toast.success(
					t("updater.toast.upToDate", { version: currentVersion }),
				);
			}
			return null;
		}

		syncAppUpdateBellNotification(fallbackUpdate);
		const shouldOpenPrompt =
			manual || fallbackUpdate.mandatory || !snapshot.hideStartupUpdatePrompt;
		emit({
			status: "available",
			availableUpdate: fallbackUpdate,
			promptOpen: shouldOpenPrompt,
			lastCheckedAt: checkedAt,
			error: null,
		});
		return fallbackUpdate;
	} catch (error) {
		const message = extractErrorMessage(error);
		emit({
			status: "error",
			error: message,
			lastCheckedAt: Date.now(),
		});
		if (manual) {
			toast.error(t("updater.toast.checkError", { message }));
		}
		return null;
	}
}

export async function installAvailableUpdate(): Promise<void> {
	const update = snapshot.availableUpdate;
	if (!update) return;
	if (snapshot.status === "downloading" || snapshot.status === "installing") {
		return;
	}

	const manualDownload = Boolean(
		update.isPortable || update.manualDownloadOnly,
	);

	if (update.isPreview) {
		if (manualDownload) {
			toast.success(
				`Preview Portable: abriria o download de v${update.version} no navegador.`,
			);
			if (!update.mandatory) {
				emit({ promptOpen: false });
			}
			return;
		}
		emit({
			promptOpen: true,
			status: "downloading",
			error: null,
			downloadProgress: { downloaded: 0, total: null, percent: 0 },
		});
		await runPreviewInstallSimulation(update.version);
		return;
	}

	if (manualDownload || !activeTauriUpdate) {
		const targetUrl =
			(update.isPortable ? update.portableUrl : undefined) ||
			update.releaseUrl ||
			GITHUB_RELEASES_PAGE;
		try {
			await openExternalUrl(targetUrl);
			if (update.isPortable) {
				toast.info(
					"Download aberto no navegador. Extraia o novo .zip para atualizar seu Waluna Portable.",
				);
			}
			emit({
				status: "available",
				promptOpen: update.mandatory ? true : false,
				downloadProgress: { downloaded: 0, total: null, percent: null },
				error: null,
			});
			return;
		} catch (error) {
			emit({
				status: "error",
				error: extractErrorMessage(error),
			});
			return;
		}
	}

	emit({
		promptOpen: true,
		status: "downloading",
		error: null,
		downloadProgress: { downloaded: 0, total: null, percent: 0 },
	});

	try {
		let totalBytes: number | null = null;
		let downloadedBytes = 0;

		await activeTauriUpdate.downloadAndInstall((event) => {
			if (event.event === "Started") {
				totalBytes = event.data?.contentLength ?? null;
				downloadedBytes = 0;
				emit({
					status: "downloading",
					downloadProgress: {
						downloaded: 0,
						total: totalBytes,
						percent: totalBytes ? 0 : null,
					},
				});
			} else if (event.event === "Progress") {
				downloadedBytes += event.data?.chunkLength ?? 0;
				const percent =
					totalBytes && totalBytes > 0
						? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
						: null;
				emit({
					status: "downloading",
					downloadProgress: {
						downloaded: downloadedBytes,
						total: totalBytes,
						percent,
					},
				});
			} else if (event.event === "Finished") {
				emit({
					status: "installing",
					downloadProgress: {
						downloaded: totalBytes ?? downloadedBytes,
						total: totalBytes,
						percent: 100,
					},
				});
			}
		});

		const { relaunch } = await import("@tauri-apps/plugin-process");
		await relaunch();
	} catch (error) {
		const message =
			error instanceof Error ? error.message : t("updater.toast.installFailed");
		emit({
			status: "error",
			error: message,
		});
		toast.error(message);
	}
}

function runPreviewInstallSimulation(version: string): Promise<void> {
	return new Promise((resolve) => {
		if (previewDownloadTimer != null) {
			window.clearInterval(previewDownloadTimer);
		}
		const total = 48 * 1024 * 1024;
		let step = 0;
		previewDownloadTimer = window.setInterval(() => {
			step += 1;
			const percent = Math.min(100, step * 10);
			const downloaded = Math.round((total * percent) / 100);
			if (percent < 100) {
				emit({
					status: "downloading",
					downloadProgress: { downloaded, total, percent },
				});
				return;
			}
			if (previewDownloadTimer != null) {
				window.clearInterval(previewDownloadTimer);
				previewDownloadTimer = null;
			}
			emit({
				status: "installing",
				downloadProgress: { downloaded: total, total, percent: 100 },
			});
			window.setTimeout(() => {
				emit({
					status: "available",
					promptOpen: false,
					downloadProgress: { downloaded: 0, total: null, percent: null },
				});
				toast.success(t("updater.toast.previewDone", { version }));
				resolve();
			}, 450);
		}, 120);
	});
}

export function openPreviewUpdatePrompt(options?: {
	mandatory?: boolean;
	portable?: boolean;
}) {
	const mandatory = Boolean(options?.mandatory);
	const portable = options?.portable ?? isPortableRuntime();
	const currentVersion = snapshot.currentVersion || FALLBACK_APP_VERSION;
	const nextVersion = bumpPatchVersion(currentVersion);
	const body = [
		mandatory ? "[mandatory]" : "",
		"## ✨ Novidades do Waluna",
		"- **Player e miniplayer**: melhorias de fluidez e skip automático.",
		"- **Waluna Server (`arm64-v8a`)**: novo ícone e tela centralizada clean.",
		"- **Wiki bilíngue**: documentação completa em PT e EN.",
	]
		.filter(Boolean)
		.join("\n");

	const previewUpdate: AvailableAppUpdate = {
		version: nextVersion,
		currentVersion,
		body,
		date: new Date().toISOString(),
		mandatory,
		isPreview: true,
		isPortable: portable,
		manualDownloadOnly: portable,
		portableUrl: portable
			? `https://github.com/kyl8/waluna/releases/download/v${nextVersion}/Waluna-${nextVersion}-Windows-x64-Portable.zip`
			: undefined,
		releaseUrl: `https://github.com/kyl8/waluna/releases/tag/v${nextVersion}`,
	};
	activeTauriUpdate = null;
	syncAppUpdateBellNotification(previewUpdate);
	emit({
		status: "available",
		availableUpdate: previewUpdate,
		promptOpen: true,
		error: null,
		downloadProgress: { downloaded: 0, total: null, percent: null },
	});
}

export function clearPreviewUpdate() {
	if (!snapshot.availableUpdate?.isPreview) return;
	if (previewDownloadTimer != null) {
		window.clearInterval(previewDownloadTimer);
		previewDownloadTimer = null;
	}
	syncAppUpdateBellNotification(null);
	emit({
		status: "idle",
		availableUpdate: null,
		promptOpen: false,
		error: null,
		downloadProgress: { downloaded: 0, total: null, percent: null },
	});
}

export function setPortableRuntimeForTests(portable: boolean | null) {
	portableOverrideForTests = portable;
	resolvedPortableState = portable;
	emit({ isPortable: isPortableRuntime() });
}

export function resetAppUpdaterForTests() {
	activeTauriUpdate = null;
	portableOverrideForTests = null;
	resolvedPortableState = null;
	if (previewDownloadTimer != null) {
		window.clearInterval(previewDownloadTimer);
		previewDownloadTimer = null;
	}
	writeHideStartupPrompt(false);
	snapshot = {
		currentVersion: FALLBACK_APP_VERSION,
		isPortable: isPortableRuntime(),
		status: "idle",
		availableUpdate: null,
		promptOpen: false,
		hideStartupUpdatePrompt: false,
		downloadProgress: { downloaded: 0, total: null, percent: null },
		error: null,
		lastCheckedAt: null,
	};
	for (const listener of listeners) {
		listener();
	}
}

function bumpPatchVersion(version: string): string {
	const parts = version.split(".").map((n) => Number.parseInt(n, 10));
	if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
		return `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
	}
	return "0.1.17";
}
