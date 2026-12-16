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
import { t } from "@/lib/i18n";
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
	animeRomajiTitle,
	episodeNumber,
	animeId,
	infoSource,
}: EpisodeSourceModalProps) {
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

	const handleAutoSelect = useCallback(() => {
		const first = search.displayResults[0];
		if (!first) {
			toast.error(t("torrents.noneAutoSelect"));
			return;
		}
		selectResult(first);
	}, [search.displayResults, selectResult]);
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
				className="episode-source-modal flex h-[min(90dvh,800px)] w-[calc(100vw-1rem)] max-w-[640px] overflow-hidden rounded-xl border border-white/[0.04] bg-[#08080a] p-0 text-zinc-100 shadow-2xl max-sm:top-[calc(env(safe-area-inset-top)+0.5rem)] max-sm:max-h-none max-sm:translate-y-0 max-sm:rounded-2xl sm:max-w-[640px]"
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
					<div className="shrink-0 px-3 pb-3 pt-4 sm:px-5 sm:pb-4 sm:pt-5">
						<EpisodeSourceHeader
							animeTitle={animeTitle}
							manualQuery={search.manualQuery}
							isFetching={search.isFetching}
							onClose={() => handleOpenChange(false)}
							onQueryChange={search.setManualQuery}
						/>
						<EpisodeSourceFilters
							episodeInput={search.episodeInput}
							videoTypeFilter={search.videoTypeFilter}
							videoCodecFilter={search.videoCodecFilter}
							isFetching={search.isFetching}
							onEpisodeChange={search.setEpisodeInput}
							onVideoTypeChange={search.setVideoTypeFilter}
							onVideoCodecChange={search.setVideoCodecFilter}
						/>
						{search.fallback?.used && (
							<p className="mt-2 truncate text-[11px] text-amber-300/80">
								Fallback:{" "}
								{search.fallback.provider === "nyaa"
									? "Nyaa"
									: (search.fallback.provider ?? "Nyaa")}
								{search.fallback.reason ? ` (${search.fallback.reason})` : ""}
							</p>
						)}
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

					<div className="episode-source-scrollbar min-h-0 flex-1 overscroll-contain overflow-y-auto border-t border-white/[0.035] bg-[#08080a] pb-[env(safe-area-inset-bottom)]">
						{torrent.resolvingFiles ? (
							<ResolvingState />
						) : torrent.filePickerState ? (
							<FilePickerView
								title={torrent.filePickerState.title}
								files={torrent.filePickerState.files}
								startingTitle={torrent.startingTitle}
								onBack={torrent.cancelFilePicker}
								onSelect={torrent.selectFile}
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
							/>
						)}
					</div>
				</div>
			</DialogContent>
		</Dialog>
	);
}
