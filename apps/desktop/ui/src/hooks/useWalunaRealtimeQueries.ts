import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { walunaSocket } from "@/lib/waluna-socket";

interface DownloadState {
	download_id: string;
	status?: string;
	progress?: number;
	[key: string]: unknown;
}

interface DownloadEnvelope {
	ok: boolean;
	download: DownloadState;
}

interface DownloadListEnvelope {
	ok?: boolean;
	downloads?: DownloadState[];
	count?: number;
	[key: string]: unknown;
}

export function useWalunaRealtimeQueries() {
	const queryClient = useQueryClient();

	useEffect(() => {
		const applyDownload = (download: DownloadState) => {
			if (!download.download_id) return;
			const envelope: DownloadEnvelope = { ok: true, download };
			queryClient.setQueryData(
				["torrent", "progress", download.download_id],
				envelope,
			);
			queryClient.setQueryData<DownloadListEnvelope>(
				["torrent", "downloads"],
				(current) => {
					if (!current) return current;
					const downloads = [...(current.downloads ?? [])];
					const index = downloads.findIndex(
						(item) => item.download_id === download.download_id,
					);
					if (index >= 0) downloads[index] = download;
					else downloads.push(download);
					return { ...current, ok: true, downloads, count: downloads.length };
				},
			);
		};

		const stopProgress = walunaSocket.onType("download.progress", (message) => {
			const payload = readObject(message.payload);
			const download = readObject(payload?.download) as DownloadState | null;
			if (download) applyDownload(download);
		});
		const stopRemoved = walunaSocket.onType("download.removed", (message) => {
			const payload = readObject(message.payload);
			const id = payload?.download_id;
			if (typeof id !== "string" || !id) return;
			queryClient.setQueryData<DownloadListEnvelope>(
				["torrent", "downloads"],
				(current) => {
					if (!current) return current;
					const downloads = (current.downloads ?? []).filter(
						(item) => item.download_id !== id,
					);
					return { ...current, downloads, count: downloads.length };
				},
			);
			queryClient.removeQueries({ queryKey: ["torrent", "progress", id] });
		});
		const stopSnapshot = walunaSocket.onType("state.snapshot", (message) => {
			const payload = readObject(message.payload);
			if (!Array.isArray(payload?.downloads)) return;
			for (const value of payload.downloads) {
				const download = readObject(value) as DownloadState | null;
				if (download) applyDownload(download);
			}
		});
		const stopStatus = walunaSocket.onStatus((status) => {
			if (status !== "connected" && status !== "reconnecting") return;
			void queryClient.refetchQueries({
				queryKey: ["torrent", "progress"],
				type: "active",
			});
			void queryClient.refetchQueries({
				queryKey: ["torrent", "downloads"],
				type: "active",
			});
		});

		return () => {
			stopProgress();
			stopRemoved();
			stopSnapshot();
			stopStatus();
		};
	}, [queryClient]);
}

function readObject(value: unknown): Record<string, unknown> | null {
	return value && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null;
}
