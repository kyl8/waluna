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

export type TorrentFilePickerMode = "watch" | "download";

interface TorrentFilePickerState {
	downloadId: string;
	operationId: string;
	title: string;
	context: TorrentPlaybackContext;
	files: TorrentPlaybackFile[];
	mode: TorrentFilePickerMode;
	alreadyActive: boolean;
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
		alreadyActive: boolean;
		cancelled: boolean;
	} | null>(null);

	const reset = useCallback(() => {
		setStartingTitle(null);
		setResolvingFiles(false);
		setFilePickerState(null);
	}, []);

	const cleanupUncommittedTorrent = useCallback(
		(downloadId: string | null, alreadyActive = false) => {
			if (!downloadId || alreadyActive) return;
			void stopDownloadFn({ data: { id: downloadId, trash: false } }).catch(
				() => {},
			);
		},
		[],
	);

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
			alreadyActive = false,
		) => {
			reportPlayerMilestone(operationId, "stream_prepare_started");
			try {
				await updateOnlyFiles({
					id: downloadId,
					onlyFiles: [file.index],
					operationId,
				});
			} catch (error) {
				cleanupUncommittedTorrent(downloadId, alreadyActive);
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
				cleanupUncommittedTorrent(downloadId, alreadyActive);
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
		[
			cleanupUncommittedTorrent,
			navigate,
			onPlaybackStarted,
			reset,
			updateOnlyFiles,
		],
	);

	const startSelectionFlow = useCallback(
		async (
			result: TorrentResult,
			context: TorrentPlaybackContext = {},
			mode: TorrentFilePickerMode = "watch",
		) => {
			const operationId = createPlayerOperationId();
			activeRequestRef.current = {
				operationId,
				downloadId: null,
				alreadyActive: false,
				cancelled: false,
			};
			startPlayerOperation(operationId);
			reportPlayerMilestone(operationId, "media_resolve_started");
			setStartingTitle(result.title);
			setResolvingFiles(true);
			let startedDownloadId: string | null = null;
			let alreadyActive = false;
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
				alreadyActive = Boolean(response.already_active);
				if (
					activeRequestRef.current?.operationId !== operationId ||
					activeRequestRef.current.cancelled
				) {
					cleanupUncommittedTorrent(downloadId, alreadyActive);
					return;
				}
				activeRequestRef.current.downloadId = downloadId;
				activeRequestRef.current.alreadyActive = alreadyActive;

				const structuredFiles = torrentVideoFiles(selected);
				const files =
					structuredFiles.length > 0
						? structuredFiles
						: await waitForMetadataFiles(downloadId, operationId);
				if (
					activeRequestRef.current?.operationId !== operationId ||
					activeRequestRef.current.cancelled
				) {
					cleanupUncommittedTorrent(downloadId, alreadyActive);
					return;
				}
				setResolvingFiles(false);
				if (files.length === 0) {
					cleanupUncommittedTorrent(downloadId, alreadyActive);
					throw new Error(
						"A metadata do torrent não ficou disponível a tempo. Tente novamente em instantes.",
					);
				}
				reportPlayerMilestone(operationId, "media_resolved");
				if (files.length === 1) {
					if (mode === "download") {
						await updateOnlyFiles({
							id: downloadId,
							onlyFiles: [files[0].index],
							operationId,
						});
						activeRequestRef.current = null;
						toast.success(`Download iniciado: ${files[0].name}`);
						reset();
						return;
					}
					await proceedWithFile(
						downloadId,
						operationId,
						selected.title,
						files[0],
						context,
						alreadyActive,
					);
					return;
				}
				setStartingTitle(null);
				setFilePickerState({
					downloadId,
					operationId,
					title: selected.title,
					context,
					files,
					mode,
					alreadyActive,
				});
			} catch (error) {
				if (startedDownloadId) {
					cleanupUncommittedTorrent(startedDownloadId, alreadyActive);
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
			updateOnlyFiles,
			waitForMetadataFiles,
		],
	);

	const startPlayback = useCallback(
		(result: TorrentResult, context: TorrentPlaybackContext = {}) =>
			startSelectionFlow(result, context, "watch"),
		[startSelectionFlow],
	);

	const startSelectiveDownload = useCallback(
		(result: TorrentResult, context: TorrentPlaybackContext = {}) =>
			startSelectionFlow(result, context, "download"),
		[startSelectionFlow],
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
				filePickerState.alreadyActive,
			);
		},
		[filePickerState, proceedWithFile],
	);

	const downloadFiles = useCallback(
		async (fileIndices: number[]) => {
			if (!filePickerState || fileIndices.length === 0) return;
			const unique = Array.from(new Set(fileIndices)).sort((a, b) => a - b);
			setStartingTitle(filePickerState.title);
			try {
				await updateOnlyFiles({
					id: filePickerState.downloadId,
					onlyFiles: unique,
					operationId: filePickerState.operationId,
				});
				activeRequestRef.current = null;
				const label =
					unique.length === 1
						? (filePickerState.files.find((f) => f.index === unique[0])?.name ??
							"1 arquivo")
						: `${unique.length} arquivos`;
				toast.success(`Baixando apenas: ${label}`);
				reset();
			} catch (error) {
				toast.error(`Falha ao selecionar arquivos: ${String(error)}`);
				setStartingTitle(null);
			}
		},
		[filePickerState, reset, updateOnlyFiles],
	);

	const cancelFilePicker = useCallback(() => {
		const activeDownloadId = activeRequestRef.current?.downloadId ?? null;
		const activeAlready = activeRequestRef.current?.alreadyActive ?? false;
		if (activeRequestRef.current) {
			activeRequestRef.current.cancelled = true;
			cleanupUncommittedTorrent(activeDownloadId, activeAlready);
		}
		if (filePickerState) {
			cancelPlayerOperation(filePickerState.operationId);
			if (filePickerState.downloadId !== activeDownloadId) {
				cleanupUncommittedTorrent(
					filePickerState.downloadId,
					filePickerState.alreadyActive,
				);
			}
		}
		activeRequestRef.current = null;
		reset();
	}, [cleanupUncommittedTorrent, filePickerState, reset]);

	useEffect(() => {
		return () => {
			if (activeRequestRef.current) {
				activeRequestRef.current.cancelled = true;
				cleanupUncommittedTorrent(
					activeRequestRef.current.downloadId,
					activeRequestRef.current.alreadyActive,
				);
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
		startSelectiveDownload,
		selectFile,
		downloadFiles,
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
