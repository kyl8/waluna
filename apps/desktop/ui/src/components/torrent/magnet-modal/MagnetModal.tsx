import { AlertTriangle, Loader2, Magnet, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { useMagnetModal } from "./hooks/useMagnetModal";
import { MagnetInputForm } from "./sub/MagnetInputForm";
import { TorrentFileList } from "./sub/TorrentFileList";
import { TorrentInfoHeader } from "./sub/TorrentInfoHeader";
import type { MagnetModalProps } from "./types/magnet-modal.types";

export function MagnetModal({ open, onOpenChange }: MagnetModalProps) {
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
			<DialogContent className="flex max-h-[calc(100vh-1.5rem)] w-[calc(100vw-1.5rem)] max-w-[min(820px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-xl border border-zinc-800/70 bg-zinc-950 p-0 text-zinc-100 shadow-2xl">
				<DialogHeader className="shrink-0 border-b border-zinc-900 px-4 py-4 text-left sm:px-5">
					<div className="flex items-start gap-3">
						<div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-zinc-100">
							<Magnet className="h-5 w-5" />
						</div>
						<div className="min-w-0">
							<DialogTitle className="text-base font-semibold leading-6 text-zinc-100">
								Adicionar torrent
							</DialogTitle>
							<DialogDescription className="mt-0.5 text-xs text-zinc-500">
								Magnet link direto para baixar ou abrir no player.
							</DialogDescription>
						</div>
					</div>
				</DialogHeader>

				<div className="min-h-0 flex-1 overflow-hidden px-4 py-4 sm:px-5 sm:py-5">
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
								<div className="flex items-start gap-2 rounded-lg bg-red-950/25 px-3 py-3 text-sm text-red-200 ring-1 ring-red-400/20">
									<AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
									<span className="break-words">{modal.filesError}</span>
								</div>
							) : !modal.hasSelection ? (
								<div className="flex items-center gap-2 rounded-lg bg-zinc-900 px-3 py-3 text-sm text-zinc-400">
									<Loader2 className="h-4 w-4 animate-spin text-zinc-300" />
									Inspecionando arquivos...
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

							<div className="flex shrink-0 flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
								<Button
									type="button"
									variant="ghost"
									className="h-9 rounded-lg px-4 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
									onClick={modal.closeModal}
									disabled={modal.isPending || modal.isUpdatingFiles}
								>
									Cancelar
								</Button>
								<Button
									type="button"
									className="h-9 rounded-lg bg-zinc-100 px-5 font-semibold text-zinc-950 hover:bg-zinc-200"
									disabled={
										!modal.hasSelection ||
										(modal.isMultiFile && modal.selectedFiles.length === 0) ||
										modal.isPending ||
										modal.isUpdatingFiles
									}
									onClick={modal.handleMainAction}
								>
									{modal.isUpdatingFiles ? (
										<Loader2 className="h-4 w-4 animate-spin" />
									) : (
										<Play className="h-4 w-4 fill-current" />
									)}
									{!modal.isMultiFile ? "Assistir" : "Baixar selecionados"}
								</Button>
							</div>
						</div>
					)}
				</div>
			</DialogContent>
		</Dialog>
	);
}
