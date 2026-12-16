import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { WatchSearch } from "@/features/watch/types/watch-types";
import {
	useStartDownload,
	useUpdateOnlyTorrentFiles,
} from "@/hooks/useTorrent";
import {
	cancelPlayerOperation,
	reportPlayerFailure,
	reportPlayerMilestone,
	startPlayerOperation,
} from "@/lib/observability-store";
import {
	getTorrentFilesFn,
	type StartDownloadResponse,
	stopDownloadFn,
} from "@/server/torrent";
import {
	getTorrentDetailsFn,
	type TorrentResult,
} from "@/server/torrent-providers";

const METADATA_POLL_MAX_ATTEMPTS = 45;
const METADATA_POLL_INTERVAL_MS = 1000;

const VIDEO_EXTENSIONS = new Set([
	"mkv",
	"mp4",
	"avi",
	"mov",
	"flv",
	"wmv",
	"webm",
	"m4v",
]);

export interface TorrentPlaybackContext {
	animeId?: string;
	animeTitle?: string;
	animeRomajiTitle?: string;
	infoSource?: string;
	episode?: number;
}

export interface TorrentPlaybackFile {
	name: string;
	path: string;
	size: number;
	index: number;
}

interface TorrentFilePickerState {
	downloadId: string;
	operationId: string;
	title: string;
	context: TorrentPlaybackContext;
	files: TorrentPlaybackFile[];
}

export function useTorrentPlayback({
	onPlaybackStarted,
}: {
	onPlaybackStarted?: () => void;
} = {}) {
	const navigate = useNavigate();
	const { mutateAsync: startDownload, isPending: isStarting } =
		useStartDownload();
	const { mutateAsync: updateOnlyFiles } = useUpdateOnlyTorrentFiles();
	const [startingTitle, setStartingTitle] = useState<string | null>(null);
	const [resolvingFiles, setResolvingFiles] = useState(false);
	const [filePickerState, setFilePickerState] =
		useState<TorrentFilePickerState | null>(null);
	const activeRequestRef = useRef<{
		operationId: string;
		downloadId: string | null;
		cancelled: boolean;
	} | null>(null);

	const reset = useCallback(() => {
		setStartingTitle(null);
		setResolvingFiles(false);
		setFilePickerState(null);
	}, []);

	const cleanupUncommittedTorrent = useCallback((downloadId: string | null) => {
		if (!downloadId) return;
		void stopDownloadFn({ data: { id: downloadId, trash: false } }).catch(
			() => {},
		);
	}, []);

	const waitForMetadataFiles = useCallback(
		async (
			downloadId: string,
			operationId: string,
		): Promise<TorrentPlaybackFile[]> => {
			for (
				let attempt = 0;
				attempt < METADATA_POLL_MAX_ATTEMPTS;
				attempt += 1
			) {
				if (
					activeRequestRef.current?.operationId !== operationId ||
					activeRequestRef.current.cancelled
				) {
					return [];
				}
				const response = await getTorrentFilesFn({
					data: { id: downloadId, operationId },
				});
				if (response?.ok === false) {
					throw new Error(
						response.error || "Não foi possível inspecionar o torrent.",
					);
				}
				const files = response?.files ?? [];
				if (files.length > 0) return files;
				await new Promise((resolve) =>
					window.setTimeout(resolve, METADATA_POLL_INTERVAL_MS),
				);
			}
			return [];
		},
		[],
	);

	const proceedWithFile = useCallback(
		async (
			downloadId: string,
			operationId: string,
			title: string,
			file: TorrentPlaybackFile,
			context: TorrentPlaybackContext,
		) => {
			reportPlayerMilestone(operationId, "stream_prepare_started");
			try {
				await updateOnlyFiles({
					id: downloadId,
					onlyFiles: [file.index],
					operationId,
				});
			} catch (error) {
				cleanupUncommittedTorrent(downloadId);
				reportPlayerFailure(operationId, error);
				if (activeRequestRef.current?.operationId === operationId) {
					toast.error(`Falha ao selecionar arquivo: ${String(error)}`);
					activeRequestRef.current = null;
					reset();
				}
				return;
			}

			if (
				activeRequestRef.current?.operationId !== operationId ||
				activeRequestRef.current.cancelled
			) {
				cleanupUncommittedTorrent(downloadId);
				return;
			}

			reportPlayerMilestone(operationId, "stream_ready");

			const search: WatchSearch = {
				type: "torrent",
				name: title,
				fileName: file.name,
				streamMode: "direct",
				animeId: context.animeId,
				animeTitle: context.animeTitle,
				animeRomajiTitle: context.animeRomajiTitle,
				fileIndex: file.index,
				ep: context.episode,
				infoSource: context.infoSource,
				operationId,
			};
			activeRequestRef.current = null;
			navigate({ to: "/watch/$id", params: { id: downloadId }, search });
			onPlaybackStarted?.();
			reset();
		},
		[cleanupUncommittedTorrent, navigate, onPlaybackStarted, reset, updateOnlyFiles],
	);

	const startPlayback = useCallback(
		async (result: TorrentResult, context: TorrentPlaybackContext = {}) => {
			const operationId = createPlayerOperationId();
			activeRequestRef.current = {
				operationId,
				downloadId: null,
				cancelled: false,
			};
			startPlayerOperation(operationId);
			reportPlayerMilestone(operationId, "media_resolve_started");
			setStartingTitle(result.title);
			setResolvingFiles(true);
			let startedDownloadId: string | null = null;
			try {
				const selected =
					result.capabilities.torrentDetails && result.id
						? await getTorrentDetailsFn({
								data: {
									provider: result.provider,
									id: result.id,
									operationId,
								},
							})
						: result;
				if (
					activeRequestRef.current?.operationId !== operationId ||
					activeRequestRef.current.cancelled
				) {
					return;
				}
				const response: StartDownloadResponse = await startDownload({
					magnet: selected.magnet,
					selectFiles: true,
					operationId,
				});
				const downloadId = String(response?.download_id || response?.id || "");
				if (!response?.ok || !downloadId) {
					throw new Error(response?.error || "Torrent sem identificador.");
				}
				startedDownloadId = downloadId;
				if (
					activeRequestRef.current?.operationId !== operationId ||
					activeRequestRef.current.cancelled
				) {
					cleanupUncommittedTorrent(downloadId);
					return;
				}
				activeRequestRef.current.downloadId = downloadId;

				const structuredFiles = torrentVideoFiles(selected);
				const files =
					structuredFiles.length > 0
						? structuredFiles
						: await waitForMetadataFiles(downloadId, operationId);
				if (
					activeRequestRef.current?.operationId !== operationId ||
					activeRequestRef.current.cancelled
				) {
					cleanupUncommittedTorrent(downloadId);
					return;
				}
				setResolvingFiles(false);
				if (files.length === 0) {
					cleanupUncommittedTorrent(downloadId);
					throw new Error(
						"A metadata do torrent não ficou disponível a tempo. Tente novamente em instantes.",
					);
				}
				reportPlayerMilestone(operationId, "media_resolved");
				if (files.length === 1) {
					await proceedWithFile(
						downloadId,
						operationId,
						selected.title,
						files[0],
						context,
					);
					return;
				}
				setFilePickerState({
					downloadId,
					operationId,
					title: selected.title,
					context,
					files,
				});
			} catch (error) {
				if (startedDownloadId) {
					cleanupUncommittedTorrent(startedDownloadId);
				}
				reportPlayerFailure(operationId, error);
				if (activeRequestRef.current?.operationId === operationId) {
					toast.error(
						error instanceof Error ? error.message : "Falha ao abrir torrent.",
					);
					activeRequestRef.current = null;
					reset();
				}
			}
		},
		[
			cleanupUncommittedTorrent,
			proceedWithFile,
			reset,
			startDownload,
			waitForMetadataFiles,
		],
	);

	const selectFile = useCallback(
		async (fileIndex: number) => {
			if (!filePickerState) return;
			const file = filePickerState.files.find(
				(candidate) => candidate.index === fileIndex,
			);
			if (!file) return;
			setStartingTitle(filePickerState.title);
			await proceedWithFile(
				filePickerState.downloadId,
				filePickerState.operationId,
				filePickerState.title,
				file,
				filePickerState.context,
			);
		},
		[filePickerState, proceedWithFile],
	);

	const cancelFilePicker = useCallback(() => {
		const activeDownloadId = activeRequestRef.current?.downloadId ?? null;
		if (activeRequestRef.current) {
			activeRequestRef.current.cancelled = true;
			cleanupUncommittedTorrent(activeDownloadId);
		}
		if (filePickerState) {
			cancelPlayerOperation(filePickerState.operationId);
			if (filePickerState.downloadId !== activeDownloadId) {
				cleanupUncommittedTorrent(filePickerState.downloadId);
			}
		}
		activeRequestRef.current = null;
		reset();
	}, [cleanupUncommittedTorrent, filePickerState, reset]);

	useEffect(() => {
		return () => {
			if (activeRequestRef.current) {
				activeRequestRef.current.cancelled = true;
				cleanupUncommittedTorrent(activeRequestRef.current.downloadId);
				activeRequestRef.current = null;
			}
		};
	}, [cleanupUncommittedTorrent]);

	return {
		filePickerState,
		isStarting,
		resolvingFiles,
		startingTitle,
		startPlayback,
		selectFile,
		cancelFilePicker,
	};
}

function createPlayerOperationId() {
	if (globalThis.crypto?.randomUUID) {
		return `torrent_${globalThis.crypto.randomUUID()}`;
	}
	return `torrent_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function isVideoFile(name?: string) {
	const extension = name?.split(".").pop()?.toLowerCase();
	return Boolean(extension && VIDEO_EXTENSIONS.has(extension));
}

function torrentVideoFiles(result: TorrentResult): TorrentPlaybackFile[] {
	return (result.files ?? [])
		.filter((file) => isVideoFile(file.name || file.path))
		.map((file) => ({
			name: file.name || file.path.split(/[\\/]/).pop() || file.path,
			path: file.path,
			size: file.length,
			index: file.index,
		}));
}
