import { useCallback } from "react";
import { toast } from "sonner";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { useTorrentPlayback } from "@/hooks/useTorrentPlayback";
import { useI18n } from "@/lib/i18n";
import { useEpisodeSourceSearch } from "./hooks/useEpisodeSourceSearch";
import { AutoSelectButton } from "./sub/AutoSelectButton";
import { EpisodeSourceFilters } from "./sub/EpisodeSourceFilters";
import { EpisodeSourceHeader } from "./sub/EpisodeSourceHeader";
import { FilePickerView } from "./sub/FilePickerView";
import { ResolvingState } from "./sub/ResolvingState";
import { TorrentResultsList } from "./sub/TorrentResultsList";
import type {
	EpisodeSourceModalProps,
	TorrentResult,
} from "./types/episode-source.types";
import { episodeLabel } from "./utils/torrent-result-utils";

export function EpisodeSourceModal({
	open,
	onOpenChange,
	animeTitle,
	animeLogo,
	animeRomajiTitle,
	episodeNumber,
	animeId,
	infoSource,
}: EpisodeSourceModalProps) {
	const { t } = useI18n();
	const search = useEpisodeSourceSearch({
		animeTitle,
		animeRomajiTitle,
		episodeNumber,
	});
	const torrent = useTorrentPlayback({
		onPlaybackStarted: () => onOpenChange(false),
	});
	const selectResult = useCallback(
		(result: TorrentResult) => {
			void torrent.startPlayback(result, {
				animeId,
				animeTitle,
				animeRomajiTitle,
				infoSource,
				episode: search.selectedEpisode,
			});
		},
		[
			animeId,
			animeRomajiTitle,
			animeTitle,
			infoSource,
			search.selectedEpisode,
			torrent,
		],
	);

	const downloadResult = useCallback(
		(result: TorrentResult) => {
			void torrent.startSelectiveDownload(result, {
				animeId,
				animeTitle,
				animeRomajiTitle,
				infoSource,
				episode: search.selectedEpisode,
			});
		},
		[
			animeId,
			animeRomajiTitle,
			animeTitle,
			infoSource,
			search.selectedEpisode,
			torrent,
		],
	);

	const handleAutoSelect = useCallback(() => {
		const first = search.displayResults[0];
		if (!first) {
			toast.error(t("torrents.noneAutoSelect"));
			return;
		}
		selectResult(first);
	}, [search.displayResults, selectResult, t]);

	const handleOpenChange = useCallback(
		(nextOpen: boolean) => {
			if (!nextOpen) {
				torrent.cancelFilePicker();
			}
			onOpenChange(nextOpen);
		},
		[onOpenChange, torrent],
	);

	return (
		<Dialog open={open} onOpenChange={handleOpenChange}>
			<DialogContent
				showCloseButton={false}
				className="episode-source-modal flex h-[min(86dvh,760px)] w-[min(94vw,60rem)] overflow-hidden rounded-2xl border-0 bg-zinc-950 p-0 text-zinc-100 shadow-2xl data-[state=closed]:zoom-out-100 data-[state=open]:zoom-in-100 max-sm:top-[calc(env(safe-area-inset-top)+0.5rem)] max-sm:max-h-none max-sm:translate-y-0 sm:max-w-[60rem]"
			>
				<DialogHeader className="sr-only">
					<DialogTitle>
						{t("torrents.selectTitle", {
							episode: episodeLabel(search.selectedEpisode),
						})}
					</DialogTitle>
					<DialogDescription>
						{t("torrents.selectDescription")}
					</DialogDescription>
				</DialogHeader>

				<div className="flex min-h-0 w-full flex-col">
					<div className="shrink-0 space-y-3 px-4 pb-4 pt-5 sm:px-6">
						<EpisodeSourceHeader
							animeTitle={animeTitle}
							animeLogo={animeLogo}
							episodeNumber={episodeNumber}
							manualQuery={search.manualQuery}
							isFetching={search.isFetching}
							resultCount={search.displayResults.length}
							onClose={() => handleOpenChange(false)}
							onQueryChange={search.setManualQuery}
						/>

						<div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
							<div className="min-w-0 flex-1">
								<EpisodeSourceFilters
									episodeInput={search.episodeInput}
									videoTypeFilter={search.videoTypeFilter}
									videoCodecFilter={search.videoCodecFilter}
									isFetching={search.isFetching}
									onEpisodeChange={search.setEpisodeInput}
									onVideoTypeChange={search.setVideoTypeFilter}
									onVideoCodecChange={search.setVideoCodecFilter}
								/>
							</div>
							<div className="shrink-0 lg:w-64">
								<AutoSelectButton
									onClick={handleAutoSelect}
									loading={torrent.isStarting || torrent.resolvingFiles}
									disabled={
										search.displayResults.length === 0 ||
										torrent.isStarting ||
										torrent.resolvingFiles
									}
								/>
							</div>
						</div>

						{search.fallback?.used && (
							<p className="truncate text-[11px] text-amber-300/80">
								{t("episodeModal.fallbackNotice", {
									provider:
										search.fallback.provider === "nyaa"
											? "Nyaa"
											: (search.fallback.provider ?? "Nyaa"),
									reason: search.fallback.reason
										? ` (${search.fallback.reason})`
										: "",
								})}
							</p>
						)}
					</div>

					<div className="episode-source-scrollbar min-h-0 flex-1 overscroll-contain overflow-y-auto border-t border-white/[0.05] bg-zinc-950 pb-[env(safe-area-inset-bottom)]">
						{torrent.resolvingFiles ? (
							<ResolvingState />
						) : torrent.filePickerState ? (
							<FilePickerView
								title={torrent.filePickerState.title}
								files={torrent.filePickerState.files}
								preferredEpisode={torrent.filePickerState.context.episode}
								mode={torrent.filePickerState.mode}
								startingTitle={torrent.startingTitle}
								onBack={torrent.cancelFilePicker}
								onSelect={torrent.selectFile}
								onDownloadFiles={torrent.downloadFiles}
							/>
						) : (
							<TorrentResultsList
								isLoading={search.isLoading}
								results={search.displayResults}
								startingTitle={torrent.startingTitle}
								disabled={torrent.isStarting || torrent.resolvingFiles}
								onClearFilters={() => {
									search.setVideoTypeFilter("all");
									search.setVideoCodecFilter("all");
								}}
								onSelect={selectResult}
								onDownload={downloadResult}
							/>
						)}
					</div>
				</div>
			</DialogContent>
		</Dialog>
	);
}
