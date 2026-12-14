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

export function AppRuntimeBridges() {
	usePluginEvents();
	usePluginCommandBridge();
	usePluginPageBridge();
	usePluginStyleBridge();
	useWalunaRealtimeQueries();
	usePreloadLibraryHero();
	const walunaSocket = useWalunaSocket();

	return <WalunaSocketStatusBanner status={walunaSocket.status} />;
}
