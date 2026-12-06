import { useEffect, useRef } from "react";
import { toast } from "sonner";
import type { WalunaSocketMessage } from "@/lib/waluna-socket";
import { walunaSocket } from "@/lib/waluna-socket";
import type { JsonValue } from "@/server/json";
import type { PluginEventEntry } from "@/server/plugins";

interface ToastPayload {
	title?: string | null;
	message: string;
	kind?: "info" | "success" | "warning" | "error";
	durationMs?: number;
}

interface UsePluginEventsOptions {
	/**
	 * Quando definido, eventos `ui.event` sao entregues a esse callback alem
	 * de serem disparados como `CustomEvent` na window (`waluna:plugin-event`).
	 */
	onCustomEvent?: (event: PluginEventEntry) => void;
}

/**
 * Consome eventos realtime de plugin via WebSocket:
 * - mostra `ui.toast` via `sonner`
 * - emite `ui.event` como `CustomEvent` na window com nome
 *   `waluna:plugin-event` (cada listener deve filtrar por `event` se quiser).
 */
export function usePluginEvents(options: UsePluginEventsOptions = {}) {
	const sinceRef = useRef<number>(0);
	const seenIdsRef = useRef<Set<number>>(new Set());
	const onCustomRef = useRef(options.onCustomEvent);

	useEffect(() => {
		onCustomRef.current = options.onCustomEvent;
	}, [options.onCustomEvent]);

	useEffect(() => {
		const handleSocketMessage = (message: WalunaSocketMessage) => {
			if (message?.type !== "plugin.event") return;
			const pluginEvent = pluginEventFromSocketPayload(message.payload);
			if (!pluginEvent) return;
			if (!rememberSeenId(seenIdsRef.current, pluginEvent.id)) return;
			sinceRef.current = Math.max(sinceRef.current, pluginEvent.id);
			handleEvents([pluginEvent], onCustomRef.current);
		};

		return walunaSocket.onType("plugin.event", handleSocketMessage);
	}, []);
}

function pluginEventFromSocketPayload(
	payload: unknown,
): PluginEventEntry | null {
	if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
		return null;
	}
	const value = payload as Record<string, unknown>;
	const id = Number(value.id);
	const createdAt = Number(value.createdAt ?? value.created_at ?? 0);
	const type = typeof value.type === "string" ? value.type : "";
	const pluginId =
		typeof value.pluginId === "string"
			? value.pluginId
			: typeof value.plugin_id === "string"
				? value.plugin_id
				: "";
	if (!Number.isFinite(id) || !type || !pluginId) return null;

	return {
		id,
		createdAt: Number.isFinite(createdAt)
			? createdAt
			: Math.floor(Date.now() / 1000),
		type,
		pluginId,
		event: typeof value.event === "string" ? value.event : null,
		payload: (value.payload ?? null) as JsonValue,
	};
}

function rememberSeenId(seenIds: Set<number>, id: number) {
	if (!Number.isFinite(id) || id <= 0) return true;
	if (seenIds.has(id)) return false;
	seenIds.add(id);
	if (seenIds.size > 500) {
		const oldest = seenIds.values().next().value;
		if (oldest !== undefined) seenIds.delete(oldest);
	}
	return true;
}

function handleEvents(
	events: PluginEventEntry[],
	onCustomEvent: ((event: PluginEventEntry) => void) | undefined,
) {
	for (const event of events) {
		if (event.type === "ui.toast") {
			emitToast(event);
		} else if (event.type === "ui.event") {
			emitCustomEvent(event);
			onCustomEvent?.(event);
		} else {
			emitCustomEvent(event);
			onCustomEvent?.(event);
		}
	}
}

function emitToast(event: PluginEventEntry) {
	const payload = (event.payload ?? {}) as Partial<ToastPayload>;
	if (!payload.message) return;

	const duration =
		typeof payload.durationMs === "number" && payload.durationMs > 0
			? payload.durationMs
			: undefined;

	const messageWithSource = `${payload.message} - ${event.pluginId}`;

	switch (payload.kind) {
		case "success":
			toast.success(payload.title || payload.message, {
				description: payload.title
					? messageWithSource
					: `via ${event.pluginId}`,
				duration,
			});
			break;
		case "warning":
			toast.warning(payload.title || payload.message, {
				description: payload.title
					? messageWithSource
					: `via ${event.pluginId}`,
				duration,
			});
			break;
		case "error":
			toast.error(payload.title || payload.message, {
				description: payload.title
					? messageWithSource
					: `via ${event.pluginId}`,
				duration,
			});
			break;
		default:
			toast(payload.title || payload.message, {
				description: payload.title
					? messageWithSource
					: `via ${event.pluginId}`,
				duration,
			});
			break;
	}
}

function emitCustomEvent(event: PluginEventEntry) {
	if (typeof window === "undefined") return;
	const detail = {
		id: event.id,
		createdAt: event.createdAt,
		pluginId: event.pluginId,
		event: event.event,
		payload: event.payload,
	};
	window.dispatchEvent(new CustomEvent("waluna:plugin-event", { detail }));
}
