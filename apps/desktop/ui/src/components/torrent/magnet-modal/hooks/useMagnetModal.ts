import { useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
	useStartDownload,
	useTorrentDetails,
	useTorrentFiles,
	useUpdateOnlyTorrentFiles,
} from "@/hooks/useTorrent";
import { useI18n } from "@/lib/i18n";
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
	const { t } = useI18n();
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
			? String(torrentFiles?.error || t("torrentUi.magnet.inspectError"))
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
				toast.error(
					t("torrentUi.magnet.applySelectionError", { error: String(error) }),
				);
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
				name:
					torrentDetails?.name || fileName || t("torrentUi.magnet.defaultName"),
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
			setInputError(t("torrentUi.magnet.invalidLink"));
			return;
		}

		setInputError(null);
		committedRef.current = false;
		startDownload(
			{ magnet: normalizedMagnet, selectFiles: true },
			{
				onSuccess: (payload: StartDownloadResponse) => {
					if (payload?.ok === false) {
						const message = payload?.error || t("torrentUi.magnet.startError");
						setInputError(message);
						toast.error(message);
						return;
					}

					const nextDownloadId = payload?.download_id || payload?.id;
					if (!nextDownloadId) {
						const message = t("torrentUi.magnet.missingIdError");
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
					toast.error(
						t("torrentUi.magnet.startErrorDetail", { error: String(error) }),
					);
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
			toast.error(t("torrentUi.magnet.selectAtLeastOne"));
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
				toast.error(
					t("torrentUi.magnet.applySelectionError", { error: String(error) }),
				);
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
				? t("torrentUi.magnet.filesSelected")
				: t("torrentUi.magnet.torrentConfigured"),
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
