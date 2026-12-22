import { useSyncExternalStore } from "react";
import { getApiUrl, rustFetch as fetch } from "./utils";

export interface DiskSpaceInfo {
	path: string;
	availableBytes: number;
	totalBytes: number;
	meetsRecommendedMin: boolean;
}

export interface SetupBrowserConfig {
	enabled: boolean;
	executablePath: string;
	cdpUrl: string;
	flaresolverrUrl: string;
}

export interface SetupStatusData {
	setupCompleted: boolean;
	downloadDir: string;
	persistTorrentFiles: boolean;
	lanAccess: boolean;
	port: number;
	browser: SetupBrowserConfig;
	completedAt?: number | null;
}

export interface CompleteSetupInput {
	downloadDir?: string;
	persistTorrentFiles?: boolean;
	lanAccess?: boolean;
	port?: number;
	browser?: SetupBrowserConfig;
}

export async function getSetupStatus(): Promise<{
	ok: boolean;
	data?: SetupStatusData;
	error?: string;
}> {
	const res = await fetch(`${getApiUrl()}/setup/status`);
	if (!res.ok) {
		res.body?.cancel();
		throw new Error(`HTTP ${res.status} on /setup/status`);
	}
	return (await res.json()) as {
		ok: boolean;
		data?: SetupStatusData;
		error?: string;
	};
}

export async function completeSetup(input: CompleteSetupInput): Promise<{
	ok: boolean;
	data?: SetupStatusData;
	error?: string;
}> {
	const res = await fetch(`${getApiUrl()}/setup/complete`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(input),
	});
	if (!res.ok && res.status !== 400) {
		res.body?.cancel();
		throw new Error(`HTTP ${res.status} on /setup/complete`);
	}
	return (await res.json()) as {
		ok: boolean;
		data?: SetupStatusData;
		error?: string;
	};
}

export async function getDiskSpace(path?: string): Promise<{
	ok: boolean;
	data?: DiskSpaceInfo;
	error?: string;
}> {
	const query = path?.trim()
		? `?path=${encodeURIComponent(path.trim())}`
		: "";
	const res = await fetch(`${getApiUrl()}/system/disk-space${query}`);
	if (!res.ok && res.status !== 400) {
		res.body?.cancel();
		throw new Error(`HTTP ${res.status} on /system/disk-space`);
	}
	return (await res.json()) as {
		ok: boolean;
		data?: DiskSpaceInfo;
		error?: string;
	};
}

// Manual reopen store so Settings can launch the Setup Wizard on demand.
const setupOverlayListeners = new Set<() => void>();
let manualSetupWizardOpen = false;

export function openSetupWizard() {
	if (manualSetupWizardOpen) return;
	manualSetupWizardOpen = true;
	for (const listener of setupOverlayListeners) listener();
}

export function closeSetupWizard() {
	if (!manualSetupWizardOpen) return;
	manualSetupWizardOpen = false;
	for (const listener of setupOverlayListeners) listener();
}

export function useManualSetupWizardOpen(): boolean {
	return useSyncExternalStore(
		(listener) => {
			setupOverlayListeners.add(listener);
			return () => {
				setupOverlayListeners.delete(listener);
			};
		},
		() => manualSetupWizardOpen,
		() => false,
	);
}
