import { useEffect, useSyncExternalStore } from "react";
import { useI18n } from "@/lib/i18n";
import { type WalunaSocketStatus, walunaSocket } from "@/lib/waluna-socket";

export function useWalunaSocket(
	options: { enabled?: boolean; topics?: string[] } = {},
) {
	const enabled = options.enabled ?? true;
	const status = useSyncExternalStore<WalunaSocketStatus>(
		(listener) => walunaSocket.onStatus(() => listener()),
		() => walunaSocket.getStatus(),
		() => "idle",
	);

	useEffect(() => {
		if (!enabled) return;
		walunaSocket.connect(options.topics);
		// Socket is service lifecycle, not visual lifecycle. It remains connected
		// while hidden so semantic download/player events are not discarded.
	}, [enabled, options.topics]);

	return { status, socket: walunaSocket };
}

export function WalunaSocketStatusBanner({
	status,
}: {
	status: WalunaSocketStatus;
}) {
	const { t } = useI18n();
	if (status !== "reconnecting" && status !== "unavailable") return null;

	return (
		<div className="fixed bottom-4 left-1/2 z-[9999] -translate-x-1/2 rounded-md border border-white/10 bg-zinc-950/95 px-3 py-2 text-xs font-medium text-zinc-200 shadow-xl backdrop-blur">
			{status === "reconnecting"
				? t("runtime.socket.reconnecting")
				: t("runtime.socket.unavailable")}
		</div>
	);
}
