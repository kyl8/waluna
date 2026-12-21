import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { isStartupUpdateNotifyEnabled } from "@/components/settings/MarketplaceSecuritySettings";
import { usePreloadLibraryHero } from "@/features/library/hooks/usePreloadLibraryHero";
import { usePluginCommandBridge } from "@/hooks/usePluginCommandBridge";
import { usePluginEvents } from "@/hooks/usePluginEvents";
import { usePluginPageBridge } from "@/hooks/usePluginPageBridge";
import { usePluginStyleBridge } from "@/hooks/usePluginStyleBridge";
import { useWalunaRealtimeQueries } from "@/hooks/useWalunaRealtimeQueries";
import {
	useWalunaSocket,
	WalunaSocketStatusBanner,
} from "@/hooks/useWalunaSocket";
import {
	clearMarketplacePendingNotifications,
	dismissNotificationsWhere,
	isMarketplacePendingNotification,
	pushNotification,
	registerNotificationNavigator,
} from "@/lib/notifications";
import {
	type WalunaSocketMessage,
	walunaSocket,
} from "@/lib/waluna-socket";
import {
	listMarketplaceUpdates,
	type PendingUpdateSummary,
} from "@/server/marketplace";
import { PluginRuntimeOverlays } from "./PluginRuntimeOverlays";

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
					title: "Extensões atualizadas",
					message: `**${autoUpdated}** ${autoUpdated === 1 ? "extensão atualizada" : "extensões atualizadas"}`,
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
						? "Atualização disponível"
						: `${pending.length} atualizações`,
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

export function AppRuntimeBridges() {
	useNotificationNavigatorBridge();
	usePluginEvents();
	usePluginCommandBridge();
	usePluginPageBridge();
	usePluginStyleBridge();
	useWalunaRealtimeQueries();
	usePreloadLibraryHero();
	useMarketplaceUpdateNotifications();
	const walunaSocket = useWalunaSocket();

	return (
		<>
			<WalunaSocketStatusBanner status={walunaSocket.status} />
			<PluginRuntimeOverlays />
		</>
	);
}
