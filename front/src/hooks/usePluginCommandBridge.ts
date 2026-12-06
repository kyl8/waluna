import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import type { WalunaSocketMessage } from "@/lib/waluna-socket";
import { walunaSocket } from "@/lib/waluna-socket";
import type { JsonValue } from "@/server/json";
import type { PluginCommandEntry } from "@/server/plugins";

export function usePluginCommandBridge(options: { enabled?: boolean } = {}) {
	const enabled = options.enabled ?? true;
	const navigate = useNavigate();
	const sinceRef = useRef(0);
	const seenIdsRef = useRef<Set<number>>(new Set());

	useEffect(() => {
		if (!enabled) return;

		const handleSocketMessage = (message: WalunaSocketMessage) => {
			if (message?.type !== "plugin.command") return;
			const command = pluginCommandFromSocketPayload(message.payload);
			if (!command) return;
			if (!rememberSeenId(seenIdsRef.current, command.id)) return;
			sinceRef.current = Math.max(sinceRef.current, command.id);
			handleCommand(command, navigate);
		};

		return walunaSocket.onType("plugin.command", handleSocketMessage);
	}, [enabled, navigate]);
}

function pluginCommandFromSocketPayload(
	payload: unknown,
): PluginCommandEntry | null {
	if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
		return null;
	}
	const value = payload as Record<string, unknown>;
	const id = Number(value.id);
	const pluginId =
		typeof value.pluginId === "string"
			? value.pluginId
			: typeof value.plugin_id === "string"
				? value.plugin_id
				: "";
	const command = typeof value.command === "string" ? value.command : "";
	if (!Number.isFinite(id) || !pluginId || !command) return null;
	return {
		id,
		pluginId,
		command,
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

function handleCommand(
	command: PluginCommandEntry,
	navigate: ReturnType<typeof useNavigate>,
) {
	const payload = normalizePayload(command.payload);

	switch (command.command) {
		case "navigation.go":
			navigateTo(payload, navigate);
			break;
		case "navigation.open_anime":
			if (payload.id !== undefined) {
				navigate({
					to: "/info/$id",
					params: { id: String(payload.id) },
				});
			}
			break;
		case "navigation.open_watch":
			navigateToWatch(payload, navigate);
			break;
		case "navigation.open_external":
			openExternal(payload);
			break;
		case "playback.play":
			getActiveVideo()
				?.play()
				.catch(() => {});
			break;
		case "playback.pause":
			getActiveVideo()?.pause();
			break;
		case "playback.seek":
			setVideoTime(Number(payload.seconds ?? payload.time ?? 0));
			break;
		case "playback.set_volume":
			setVideoVolume(Number(payload.volume));
			break;
		case "playback.set_speed":
			setVideoSpeed(Number(payload.speed));
			break;
		default:
			emitCommandEvent(command);
			break;
	}
}

function normalizePayload(payload: unknown): Record<string, unknown> {
	if (typeof payload === "string")
		return { path: payload, url: payload, id: payload };
	if (payload && typeof payload === "object" && !Array.isArray(payload)) {
		return payload as Record<string, unknown>;
	}
	return {};
}

function navigateTo(
	payload: Record<string, unknown>,
	navigate: ReturnType<typeof useNavigate>,
) {
	const path = String(payload.path ?? payload.to ?? payload.route ?? "");
	if (!path.startsWith("/")) return;
	navigate({
		to: path as never,
		search: (payload.search as never) ?? undefined,
	});
}

function navigateToWatch(
	payload: Record<string, unknown>,
	navigate: ReturnType<typeof useNavigate>,
) {
	const id = payload.id ?? payload.downloadId ?? payload.download_id;
	if (id === undefined) return;
	navigate({
		to: "/watch/$id",
		params: { id: String(id) },
		search: (payload.search as never) ?? undefined,
	});
}

function openExternal(payload: Record<string, unknown>) {
	const url = String(payload.url ?? payload.href ?? "");
	if (!/^https?:\/\//i.test(url)) return;
	window.open(url, "_blank", "noopener,noreferrer");
}

function getActiveVideo() {
	return document.querySelector("video") as HTMLVideoElement | null;
}

function setVideoTime(seconds: number) {
	const video = getActiveVideo();
	if (!video || !Number.isFinite(seconds)) return;
	video.currentTime = Math.max(0, seconds);
}

function setVideoVolume(volume: number) {
	const video = getActiveVideo();
	if (!video || !Number.isFinite(volume)) return;
	video.volume = Math.min(1, Math.max(0, volume));
}

function setVideoSpeed(speed: number) {
	const video = getActiveVideo();
	if (!video || !Number.isFinite(speed)) return;
	video.playbackRate = Math.min(4, Math.max(0.25, speed));
}

function emitCommandEvent(command: PluginCommandEntry) {
	window.dispatchEvent(
		new CustomEvent("waluna:plugin-command", {
			detail: command,
		}),
	);
}
