import { useNavigate } from "@tanstack/react-router";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";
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
	animeLogo,
	animeRomajiTitle,
	aliases,
	sourceAnime,
	episodeNumber,
	animeId,
	infoSource,
}: StreamingSourceModalProps) {
	const { t } = useI18n();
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
				className="flex h-[min(42rem,calc(100dvh-2rem))] overflow-hidden rounded-2xl border-0 bg-zinc-950 p-0 text-zinc-100 shadow-2xl sm:max-w-[780px]"
			>
				<DialogHeader className="sr-only">
					<DialogTitle>{t("streamingModal.title")}</DialogTitle>
					<DialogDescription>
						{t("streamingModal.description")}
					</DialogDescription>
				</DialogHeader>

				<div className="flex min-h-0 w-full flex-col">
					<div className="shrink-0 px-5 pt-5 pb-3">
						<StreamingSourceHeader
							animeTitle={animeTitle}
							animeLogo={animeLogo}
							episodeNumber={episodeNumber}
							onClose={() => onOpenChange(false)}
							onRefresh={sources.refreshSources}
							loading={sources.sourcesLoading}
							refreshing={sources.sourcesRefreshing}
						/>
					</div>

					<div className="flex min-h-0 flex-1 flex-col gap-4 px-5 pt-1 pb-4 sm:flex-row">
						<SourceTabs
							loading={sources.sourcesLoading}
							sources={sources.streamingSources}
							selectedId={sources.selectedSource?.id}
							onSelect={sources.setSelectedSourceId}
						/>

						<div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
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
				</div>
			</DialogContent>
		</Dialog>
	);
}
