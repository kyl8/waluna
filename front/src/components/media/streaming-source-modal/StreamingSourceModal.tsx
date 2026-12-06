import { useNavigate } from "@tanstack/react-router";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import type { SourceEpisodeItem } from "@/server/streams";
import { useStreamingSourceSelection } from "./hooks/useStreamingSourceSelection";
import { EmptySourceState } from "./sub/EmptySourceState";
import { SourceTabs } from "./sub/SourceTabs";
import { StreamingEpisodeList } from "./sub/StreamingEpisodeList";
import { StreamingSourceHeader } from "./sub/StreamingSourceHeader";
import type { StreamingSourceModalProps } from "./types/streaming-source.types";

export function StreamingSourceModal({
	open,
	onOpenChange,
	animeTitle,
	animeRomajiTitle,
	aliases,
	sourceAnime,
	episodeNumber,
	animeId,
	infoSource,
}: StreamingSourceModalProps) {
	const navigate = useNavigate();
	const sources = useStreamingSourceSelection(infoSource);

	const handleStreamPlay = (
		streamSource: string,
		targetEpisode: number,
		sourceEpisode?: SourceEpisodeItem,
	) => {
		navigate({
			to: "/watch/$id",
			params: { id: animeId },
			search: {
				type: "anime",
				source: streamSource,
				infoSource,
				ep: targetEpisode,
				name: animeTitle,
				animeId,
				animeTitle,
				animeRomajiTitle,
				aliases: aliases?.length ? JSON.stringify(aliases) : undefined,
				sourceEpisode: sourceEpisode
					? JSON.stringify(sourceEpisode)
					: undefined,
			},
		});
		onOpenChange(false);
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent
				showCloseButton={false}
				className="flex h-[min(42rem,calc(100dvh-2rem))] overflow-hidden rounded-xl border border-transparent bg-zinc-950 p-0 text-zinc-100 shadow-2xl sm:max-w-[640px]"
			>
				<DialogHeader className="sr-only">
					<DialogTitle>Selecionar source de streaming</DialogTitle>
					<DialogDescription>
						Escolha uma source externa e um episódio para abrir o player.
					</DialogDescription>
				</DialogHeader>

				<div className="flex min-h-0 w-full flex-col">
					<div className="shrink-0 px-5 pt-5 pb-4">
						<StreamingSourceHeader
							animeTitle={animeTitle}
							episodeNumber={episodeNumber}
							onClose={() => onOpenChange(false)}
						/>
						<SourceTabs
							loading={sources.sourcesLoading}
							sources={sources.streamingSources}
							selectedId={sources.selectedSource?.id}
							onSelect={sources.setSelectedSourceId}
							onRefresh={sources.refreshSources}
							refreshing={sources.sourcesRefreshing}
						/>
					</div>

					<div className="min-h-0 flex-1 overflow-hidden border-t border-transparent bg-zinc-950 px-5 py-2">
						{!sources.selectedSource ? (
							<EmptySourceState loading={sources.sourcesLoading} />
						) : (
							<StreamingEpisodeList
								key={`${sources.selectedSource.id}:${episodeNumber}`}
								source={sources.selectedSource}
								animeTitle={animeTitle}
								animeRomajiTitle={animeRomajiTitle}
								aliases={aliases}
								sourceAnime={sourceAnime}
								infoSource={infoSource}
								animeId={animeId}
								selectedEpisodeNumber={episodeNumber}
								onPlayEpisode={(episode, sourceEpisode) =>
									handleStreamPlay(
										sources.selectedSource?.id || "",
										episode,
										sourceEpisode,
									)
								}
							/>
						)}
					</div>
				</div>
			</DialogContent>
		</Dialog>
	);
}
