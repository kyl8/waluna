import { useEffect, useRef } from "react";
import {
	clearAllNotifications,
	navigateToAppRoute,
	pushNotification,
} from "@/lib/notifications";
import type { WalunaSocketMessage } from "@/lib/waluna-socket";
import { walunaSocket } from "@/lib/waluna-socket";
import type { JsonValue } from "@/server/json";
import type { PluginEventEntry } from "@/server/plugins";

interface ToastPayload {
	title?: string | null;
	message: string;
	kind?: string;
	priority?: string;
	durationMs?: number;
	route?: string | null;
	actionLabel?: string | null;
	persist?: boolean;
	dedupeKey?: string | null;
}

interface UsePluginEventsOptions {
	onCustomEvent?: (event: PluginEventEntry) => void;
}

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
		} else if (event.type === "ui.navigate") {
			const payload = (event.payload ?? {}) as { route?: string };
			if (typeof payload.route === "string") {
				navigateToAppRoute(payload.route);
			}
		} else if (event.type === "ui.notifications.clear") {
			clearAllNotifications();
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

	pushNotification({
		title: payload.title,
		message: payload.message,
		kind: payload.kind,
		priority: payload.priority,
		durationMs: payload.durationMs,
		route: payload.route,
		actionLabel: payload.actionLabel,
		persist: payload.persist,
		dedupeKey: payload.dedupeKey,
		source: event.pluginId,
	});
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
