import { useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
	useStartDownload,
	useTorrentDetails,
	useTorrentFiles,
	useUpdateOnlyTorrentFiles,
} from "@/hooks/useTorrent";
import { type StartDownloadResponse, stopDownloadFn } from "@/server/torrent";

const MAGNET_PATTERN = /^magnet:\?/i;

function normalizeMagnetInput(value: string) {
	const trimmed = value.trim();
	return trimmed.match(/magnet:\?[^\s"'<>]+/i)?.[0] ?? trimmed;
}

export function useMagnetModal(
	open: boolean,
	onOpenChange: (open: boolean) => void,
) {
	const [magnetLink, setMagnetLink] = useState("");
	const [downloadId, setDownloadId] = useState<string | null>(null);
	const [inputError, setInputError] = useState<string | null>(null);
	const [selectedFiles, setSelectedFiles] = useState<number[]>([]);
	const committedRef = useRef(false);
	const pendingDownloadIdRef = useRef<string | null>(null);
	const isOpenRef = useRef(open);
	isOpenRef.current = open;
	const { mutate: startDownload, isPending } = useStartDownload();
	const { mutateAsync: updateOnlyFiles, isPending: isUpdatingFiles } =
		useUpdateOnlyTorrentFiles();
	const { data: torrentDetails } = useTorrentDetails(downloadId);
	const { data: torrentFiles } = useTorrentFiles(downloadId);
	const navigate = useNavigate();
	const [startingFileIndex, setStartingFileIndex] = useState<number | null>(
		null,
	);

	const files = useMemo(() => torrentFiles?.files ?? [], [torrentFiles?.files]);
	const filesError =
		torrentFiles?.ok === false
			? String(
					torrentFiles?.error || "Falha ao inspecionar arquivos do torrent",
				)
			: null;
	const hasSelection = files.length > 0;
	const isMultiFile = files.length > 1;
	const normalizedMagnet = useMemo(
		() => normalizeMagnetInput(magnetLink),
		[magnetLink],
	);
	const isValidMagnet =
		normalizedMagnet.length > 0 && MAGNET_PATTERN.test(normalizedMagnet);

	const selectedFileSet = useMemo(
		() => new Set(selectedFiles),
		[selectedFiles],
	);

	pendingDownloadIdRef.current = downloadId;

	useEffect(() => {
		if (!downloadId) {
			setSelectedFiles((prev) => (prev.length === 0 ? prev : []));
		}
	}, [downloadId]);

	useEffect(() => {
		if (!open) {
			const uncommittedId = !committedRef.current
				? pendingDownloadIdRef.current
				: null;
			if (uncommittedId) {
				pendingDownloadIdRef.current = null;
				void stopDownloadFn({
					data: { id: uncommittedId, trash: false },
				}).catch(() => {});
			}
			committedRef.current = false;
			setMagnetLink("");
			setDownloadId(null);
			setSelectedFiles([]);
			setStartingFileIndex(null);
			setInputError(null);
		}
	}, [open]);

	useEffect(() => {
		return () => {
			const uncommittedId = !committedRef.current
				? pendingDownloadIdRef.current
				: null;
			if (uncommittedId) {
				pendingDownloadIdRef.current = null;
				void stopDownloadFn({
					data: { id: uncommittedId, trash: false },
				}).catch(() => {});
			}
		};
	}, []);

	const closeModal = () => {
		const uncommittedId = !committedRef.current
			? (pendingDownloadIdRef.current ?? downloadId)
			: null;
		if (uncommittedId) {
			pendingDownloadIdRef.current = null;
			void stopDownloadFn({
				data: { id: uncommittedId, trash: false },
			}).catch(() => {});
		}
		committedRef.current = false;
		setMagnetLink("");
		setDownloadId(null);
		setSelectedFiles([]);
		setStartingFileIndex(null);
		setInputError(null);
		onOpenChange(false);
	};

	const handleWatchFile = async (fileIndex: number) => {
		if (!downloadId) return;

		setStartingFileIndex(fileIndex);

		const finalSelectedFiles = selectedFileSet.has(fileIndex)
			? selectedFiles
			: [...selectedFiles, fileIndex];
		const file = files.find(
			(candidate: { index: number }) => candidate.index === fileIndex,
		);

		const targetDownloadId = downloadId;
		try {
			await updateOnlyFiles({
				id: targetDownloadId,
				onlyFiles: finalSelectedFiles,
			});
		} catch (error) {
			if (isOpenRef.current) {
				toast.error(`Falha ao aplicar seleção: ${String(error)}`);
				setStartingFileIndex(null);
			}
			return;
		}

		if (!isOpenRef.current || pendingDownloadIdRef.current !== targetDownloadId) {
			void stopDownloadFn({
				data: { id: targetDownloadId, trash: false },
			}).catch(() => {});
			return;
		}

		committedRef.current = true;
		const fileName = file?.name || file?.path?.split(/[\\/]/).pop();
		navigate({
			to: "/watch/$id",
			params: { id: targetDownloadId },
			search: {
				type: "torrent",
				name: torrentDetails?.name || fileName || "Torrent",
				fileName,
				streamMode: "direct",
				fileIndex,
			},
		});
		closeModal();
	};

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault();
		if (!normalizedMagnet) return;

		if (!isValidMagnet) {
			setInputError("Cole um link magnet valido comecando por magnet:?");
			return;
		}

		setInputError(null);
		committedRef.current = false;
		startDownload(
			{ magnet: normalizedMagnet, selectFiles: true },
			{
				onSuccess: (payload: StartDownloadResponse) => {
					if (payload?.ok === false) {
						const message = payload?.error || "Falha ao iniciar torrent";
						setInputError(message);
						toast.error(message);
						return;
					}

					const nextDownloadId = payload?.download_id || payload?.id;
					if (!nextDownloadId) {
						const message = "Download iniciado sem identificador retornado";
						setInputError(message);
						toast.error(message);
						return;
					}

					const normalizedId = String(nextDownloadId);
					if (!isOpenRef.current) {
						void stopDownloadFn({
							data: { id: normalizedId, trash: false },
						}).catch(() => {});
						return;
					}

					setDownloadId(normalizedId);
					setSelectedFiles([]);
				},
				onError: (error) => {
					toast.error(`Falha ao iniciar torrent: ${String(error)}`);
				},
			},
		);
	};

	const handleToggleFile = (index: number) => {
		setSelectedFiles((current) => {
			if (current.includes(index)) {
				return current.filter((value) => value !== index);
			}
			return [...current, index];
		});
	};

	const handleSelectAll = () => {
		setSelectedFiles(files.map((file: { index: number }) => file.index));
	};

	const handleConfirmSelection = async () => {
		if (!downloadId || selectedFiles.length === 0) {
			toast.error("Selecione pelo menos um arquivo");
			return;
		}

		const targetDownloadId = downloadId;
		try {
			await updateOnlyFiles({
				id: targetDownloadId,
				onlyFiles: selectedFiles,
			});
		} catch (error) {
			if (
				isOpenRef.current &&
				pendingDownloadIdRef.current === targetDownloadId
			) {
				toast.error(`Falha ao aplicar seleção: ${String(error)}`);
			}
			return;
		}

		if (
			!isOpenRef.current ||
			pendingDownloadIdRef.current !== targetDownloadId
		) {
			void stopDownloadFn({
				data: { id: targetDownloadId, trash: false },
			}).catch(() => {});
			return;
		}

		committedRef.current = true;
		toast.success(
			isMultiFile
				? "Arquivos selecionados para download"
				: "Torrent configurado",
		);
		closeModal();
	};

	const handleMainAction = () => {
		if (!isMultiFile && files.length > 0) {
			void handleWatchFile(files[0].index);
		} else {
			void handleConfirmSelection();
		}
	};

	return {
		magnetLink,
		setMagnetLink,
		inputError,
		isValidMagnet,
		downloadId,
		files,
		filesError,
		hasSelection,
		isMultiFile,
		selectedFileSet,
		selectedFiles,
		startingFileIndex,
		isPending,
		isUpdatingFiles,
		torrentDetails,
		closeModal,
		handleSubmit,
		handleToggleFile,
		handleSelectAll,
		handleWatchFile,
		handleMainAction,
	};
}
