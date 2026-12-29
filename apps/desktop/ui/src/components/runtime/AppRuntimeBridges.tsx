import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { isStartupUpdateNotifyEnabled } from "@/components/settings/MarketplaceSecuritySettings";
import { usePreloadLibraryHero } from "@/features/library/hooks/usePreloadLibraryHero";
import { usePreloadProfile } from "@/features/profiles/hooks/usePreloadProfile";
import { usePluginCommandBridge } from "@/hooks/usePluginCommandBridge";
import { usePluginEvents } from "@/hooks/usePluginEvents";
import { usePluginPageBridge } from "@/hooks/usePluginPageBridge";
import { usePluginStyleBridge } from "@/hooks/usePluginStyleBridge";
import { useWalunaRealtimeQueries } from "@/hooks/useWalunaRealtimeQueries";
import {
	useWalunaSocket,
	WalunaSocketStatusBanner,
} from "@/hooks/useWalunaSocket";
import { t } from "@/lib/i18n";
import {
	clearMarketplacePendingNotifications,
	dismissNotificationsWhere,
	isMarketplacePendingNotification,
	pushNotification,
	registerNotificationActionHandler,
	registerNotificationNavigator,
} from "@/lib/notifications";
import {
	APP_UPDATE_ACTION_ROUTE,
	checkForAppUpdate,
	openUpdatePrompt,
} from "@/lib/updater";
import {
	type WalunaSocketMessage,
	walunaSocket,
} from "@/lib/waluna-socket";
import {
	listMarketplaceUpdates,
	type PendingUpdateSummary,
} from "@/server/marketplace";
import { useActiveProfile } from "@/hooks/useProfiles";
import {
	getSettings,
	type WalunaSettings,
	updateSettings,
} from "@/lib/settings";
import { updateProfileFn } from "@/server/profiles";

function useNotificationNavigatorBridge() {
	const navigate = useNavigate();

	useEffect(() => {
		registerNotificationNavigator((rawRoute) => {
			try {
				const parsed = new URL(rawRoute, "http://waluna.local");
				const search: Record<string, string> = {};
				parsed.searchParams.forEach((value, key) => {
					search[key] = value;
				});
				void navigate({
					to: parsed.pathname as never,
					search: (Object.keys(search).length > 0 ? search : undefined) as never,
				});
			} catch {
				void navigate({ to: rawRoute as never });
			}
		});
		return () => registerNotificationNavigator(null);
	}, [navigate]);
}

function useMarketplaceUpdateNotifications() {
	const queryClient = useQueryClient();
	const notifiedKeyRef = useRef<string>("");

	useEffect(() => {
		const notify = (autoUpdated: number, pending: PendingUpdateSummary[]) => {
			if (autoUpdated > 0) {
				void queryClient.invalidateQueries({ queryKey: ["plugins"] });
			}

			if (pending.length === 0) {
				clearMarketplacePendingNotifications();
				if (autoUpdated <= 0) {
					notifiedKeyRef.current = "";
					return;
				}
			}

			const key = `${autoUpdated}:${pending.map((p) => `${p.kind}:${p.id}@${p.nextVersion}`).join(",")}`;
			if (notifiedKeyRef.current === key) return;
			notifiedKeyRef.current = key;

			const silentToast = !isStartupUpdateNotifyEnabled();

			if (autoUpdated > 0 && pending.length === 0) {
				pushNotification({
					title: t("runtime.extensionsUpdatedTitle"),
					message:
						autoUpdated === 1
							? t("runtime.extensionsUpdatedSingular", { count: autoUpdated })
							: t("runtime.extensionsUpdatedPlural", { count: autoUpdated }),
					kind: "success",
					priority: "normal",
					route: "/marketplace",
					persist: true,
					silentToast,
					dedupeKey: `marketplace-auto:${key}`,
				});
				return;
			}

			// Drop any legacy per-version pending notification before replacing with the canonical one.
			dismissNotificationsWhere(
				(item) =>
					isMarketplacePendingNotification(item) &&
					item.dedupeKey !== "marketplace-pending",
			);

			const summaryList = pending
				.slice(0, 3)
				.map((p) => `**${p.id}** v${p.nextVersion}`)
				.join(", ");
			const extra = pending.length > 3 ? ` +${pending.length - 3}` : "";

			pushNotification({
				title:
					pending.length === 1
						? t("runtime.updateAvailableTitle")
						: t("runtime.updatesAvailableTitle", { count: pending.length }),
				message: `${summaryList}${extra}`,
				kind: "update",
				priority: "high",
				route: "/marketplace",
				persist: true,
				silentToast,
				dedupeKey: "marketplace-pending",
			});
		};

		const reconcile = () => {
			void listMarketplaceUpdates()
				.then((res) => {
					if (res.ok) notify(0, res.data ?? []);
				})
				.catch(() => {});
		};

		const off = walunaSocket.onType(
			"marketplace.updates",
			(msg: WalunaSocketMessage) => {
				const payload = (msg.payload ?? {}) as {
					autoUpdated?: number;
					pending?: PendingUpdateSummary[];
				};
				notify(
					Number(payload.autoUpdated ?? 0),
					Array.isArray(payload.pending) ? payload.pending : [],
				);
			},
		);

		window.addEventListener("waluna:extensions-changed", reconcile);
		const timer = window.setTimeout(reconcile, 1200);

		return () => {
			off();
			window.removeEventListener("waluna:extensions-changed", reconcile);
			window.clearTimeout(timer);
		};
	}, [queryClient]);
}

function useAppUpdateStartupCheck() {
	useEffect(() => {
		registerNotificationActionHandler(APP_UPDATE_ACTION_ROUTE, () => {
			openUpdatePrompt();
		});
		const timer = window.setTimeout(() => {
			void checkForAppUpdate({ manual: false });
		}, 1800);
		return () => {
			window.clearTimeout(timer);
			registerNotificationActionHandler(APP_UPDATE_ACTION_ROUTE, null);
		};
	}, []);
}

import { PluginRuntimeOverlays } from "./PluginRuntimeOverlays";

function useProfilePlaybackSync() {
	const { data: activeProfile } = useActiveProfile();
	const lastSyncedProfileIdRef = useRef<string | null>(null);
	const applyingFromProfileRef = useRef(false);

	// Load profile playback prefs into local settings when switching profiles
	useEffect(() => {
		if (!activeProfile) return;
		if (lastSyncedProfileIdRef.current === activeProfile.id) return;
		lastSyncedProfileIdRef.current = activeProfile.id;

		const prefs = activeProfile.preferences;
		const pb = activeProfile.playback;
		const current = getSettings().playback;
		const nextSkipFillers = pb.skipFillers ?? prefs.skipFillers ?? current.skipFillers;
		const nextExpVol =
			pb.exponentialVolume ?? prefs.exponentialVolume ?? current.exponentialVolume;
		const nextBlur =
			pb.onWindowBlurAction ??
			prefs.onWindowBlurAction ??
			current.onWindowBlurAction;
		const nextResume =
			pb.autoResumeOnFocus ?? prefs.autoResumeOnFocus ?? current.autoResumeOnFocus;

		if (
			nextSkipFillers !== current.skipFillers ||
			nextExpVol !== current.exponentialVolume ||
			nextBlur !== current.onWindowBlurAction ||
			nextResume !== current.autoResumeOnFocus
		) {
			applyingFromProfileRef.current = true;
			void updateSettings({
				playback: {
					skipFillers: nextSkipFillers,
					exponentialVolume: nextExpVol,
					onWindowBlurAction: nextBlur,
					autoResumeOnFocus: nextResume,
				},
			})
				.catch(() => {})
				.finally(() => {
					applyingFromProfileRef.current = false;
				});
		}
	}, [activeProfile]);

	// Mirror playback setting changes back to the active profile on the server
	useEffect(() => {
		if (!activeProfile) return;
		const onSettingsChanged = (event: Event) => {
			if (applyingFromProfileRef.current) return;
			const next = (event as CustomEvent<WalunaSettings>).detail;
			if (!next?.playback) return;
			const prefs = activeProfile.preferences;
			const pb = activeProfile.playback;
			const changed =
				next.playback.skipFillers !== (pb.skipFillers ?? prefs.skipFillers ?? false) ||
				next.playback.exponentialVolume !==
					(pb.exponentialVolume ?? prefs.exponentialVolume ?? false) ||
				next.playback.onWindowBlurAction !==
					(pb.onWindowBlurAction ?? prefs.onWindowBlurAction ?? "pip") ||
				next.playback.autoResumeOnFocus !==
					(pb.autoResumeOnFocus ?? prefs.autoResumeOnFocus ?? false);
			if (!changed) return;

			void updateProfileFn({
				data: {
					id: activeProfile.id,
					preferences: {
						...prefs,
						skipFillers: next.playback.skipFillers,
						exponentialVolume: next.playback.exponentialVolume,
						onWindowBlurAction: next.playback.onWindowBlurAction,
						autoResumeOnFocus: next.playback.autoResumeOnFocus,
					},
					playback: {
						...pb,
						skipFillers: next.playback.skipFillers,
						exponentialVolume: next.playback.exponentialVolume,
						onWindowBlurAction: next.playback.onWindowBlurAction,
						autoResumeOnFocus: next.playback.autoResumeOnFocus,
					},
				},
			}).catch(() => {});
		};

		window.addEventListener("waluna-settings-changed", onSettingsChanged);
		return () =>
			window.removeEventListener("waluna-settings-changed", onSettingsChanged);
	}, [activeProfile]);
}

export function AppRuntimeBridges() {
	useNotificationNavigatorBridge();
	useAppUpdateStartupCheck();
	useProfilePlaybackSync();
	usePluginEvents();
	usePluginCommandBridge();
	usePluginPageBridge();
	usePluginStyleBridge();
	useWalunaRealtimeQueries();
	usePreloadLibraryHero();
	usePreloadProfile();
	useMarketplaceUpdateNotifications();
	const walunaSocket = useWalunaSocket();

	return (
		<>
			<WalunaSocketStatusBanner status={walunaSocket.status} />
			<PluginRuntimeOverlays />
		</>
	);
}
