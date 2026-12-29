import { AlertTriangle, Loader2, Magnet, Play } from "lucide-react";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";
import { useMagnetModal } from "./hooks/useMagnetModal";
import { MagnetInputForm } from "./sub/MagnetInputForm";
import { TorrentFileList } from "./sub/TorrentFileList";
import { TorrentInfoHeader } from "./sub/TorrentInfoHeader";
import type { MagnetModalProps } from "./types/magnet-modal.types";

export function MagnetModal({ open, onOpenChange }: MagnetModalProps) {
	const { t } = useI18n();
	const modal = useMagnetModal(open, onOpenChange);

	return (
		<Dialog
			open={open}
			onOpenChange={(nextOpen) => {
				if (!nextOpen) {
					modal.closeModal();
				} else {
					onOpenChange(true);
				}
			}}
		>
			<DialogContent className="flex max-h-[calc(100vh-2rem)] w-[calc(100vw-2rem)] max-w-[min(560px,calc(100vw-2rem))] flex-col gap-0 overflow-hidden rounded-2xl border-0 bg-[#0d0d10] p-0 text-zinc-100 shadow-[0_24px_80px_rgba(0,0,0,0.85)]">
				<DialogHeader className="shrink-0 px-6 pb-2 pt-6 text-left">
					<div className="flex items-center gap-3">
						<div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] text-zinc-200">
							<Magnet className="size-4" />
						</div>
						<div className="min-w-0">
							<DialogTitle className="text-sm font-semibold text-zinc-100">
								{t("torrentUi.magnet.title")}
							</DialogTitle>
							<DialogDescription className="text-[11px] text-zinc-500">
								{t("torrentUi.magnet.description")}
							</DialogDescription>
						</div>
					</div>
				</DialogHeader>

				<div className="min-h-0 flex-1 overflow-hidden px-6 pb-6 pt-4">
					{!modal.downloadId ? (
						<MagnetInputForm
							magnetLink={modal.magnetLink}
							inputError={modal.inputError}
							isPending={modal.isPending}
							isValidMagnet={modal.isValidMagnet}
							onMagnetChange={modal.setMagnetLink}
							onSubmit={modal.handleSubmit}
							onCancel={modal.closeModal}
						/>
					) : (
						<div className="flex min-h-0 flex-col gap-4">
							<TorrentInfoHeader
								name={modal.torrentDetails?.name || null}
								downloadId={modal.downloadId}
								isMultiFile={modal.isMultiFile}
								fileCount={modal.files.length}
								hasSelection={modal.hasSelection}
							/>

							{modal.filesError ? (
								<div className="flex items-start gap-2 rounded-xl bg-red-500/10 px-3.5 py-3 text-xs text-red-200">
									<AlertTriangle className="mt-0.5 size-4 shrink-0" />
									<span className="break-words">{modal.filesError}</span>
								</div>
							) : !modal.hasSelection ? (
								<div className="flex items-center gap-2 rounded-xl bg-white/[0.04] px-3.5 py-3 text-xs text-zinc-400">
									<Loader2 className="size-4 animate-spin text-zinc-300" />
									<span>{t("torrentUi.magnet.readingFiles")}</span>
								</div>
							) : (
								<TorrentFileList
									files={modal.files}
									selectedFileSet={modal.selectedFileSet}
									isMultiFile={modal.isMultiFile}
									startingFileIndex={modal.startingFileIndex}
									isUpdatingFiles={modal.isUpdatingFiles}
									onToggleFile={modal.handleToggleFile}
									onSelectAll={modal.handleSelectAll}
									onWatchFile={modal.handleWatchFile}
								/>
							)}

							<div className="flex shrink-0 items-center justify-end gap-2 pt-1">
								<button
									type="button"
									onClick={modal.closeModal}
									disabled={modal.isPending || modal.isUpdatingFiles}
									className="inline-flex h-9 items-center justify-center rounded-xl bg-white/[0.05] px-4 text-xs font-medium text-zinc-300 transition-[background-color,color,transform] duration-150 hover:bg-white/[0.1] hover:text-white active:scale-[0.96] disabled:opacity-50"
								>
									{t("common.cancel")}
								</button>
								<button
									type="button"
									disabled={
										!modal.hasSelection ||
										(modal.isMultiFile && modal.selectedFiles.length === 0) ||
										modal.isPending ||
										modal.isUpdatingFiles
									}
									onClick={modal.handleMainAction}
									className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-zinc-200 px-5 text-xs font-semibold text-zinc-950 transition-[background-color,transform] duration-150 hover:bg-zinc-100 active:scale-[0.96] disabled:opacity-45"
								>
									{modal.isUpdatingFiles ? (
										<Loader2 className="size-3.5 animate-spin" />
									) : (
										<Play className="size-3.5 fill-current" />
									)}
									<span>
										{!modal.isMultiFile
											? t("common.play")
											: t("torrentUi.magnet.downloadSelected")}
									</span>
								</button>
							</div>
						</div>
					)}
				</div>
			</DialogContent>
		</Dialog>
	);
}
