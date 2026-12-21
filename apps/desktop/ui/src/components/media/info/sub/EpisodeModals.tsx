import { lazy, Suspense } from "react";
import { resolveClearLogo } from "@/lib/artwork";
import type { InfoAnime, InfoEpisode } from "../types/info.types";

const EpisodeSourceModal = lazy(() =>
	import("../../episode-source-modal/EpisodeSourceModal").then((module) => ({
		default: module.EpisodeSourceModal,
	})),
);
const StreamingSourceModal = lazy(() =>
	import("../../streaming-source-modal/StreamingSourceModal").then(
		(module) => ({
			default: module.StreamingSourceModal,
		}),
	),
);

interface EpisodeModalsProps {
	anime: InfoAnime;
	infoSource: string;
	selectedEpisode: InfoEpisode | null;
	streamingEpisode: InfoEpisode | null;
	onSelectedEpisodeChange: (episode: InfoEpisode | null) => void;
	onStreamingEpisodeChange: (episode: InfoEpisode | null) => void;
}

export function EpisodeModals({
	anime,
	infoSource,
	selectedEpisode,
	streamingEpisode,
	onSelectedEpisodeChange,
	onStreamingEpisodeChange,
}: EpisodeModalsProps) {
	const animeLogo = resolveClearLogo(anime.artwork?.logo, anime.logo);

	return (
		<Suspense fallback={null}>
			{selectedEpisode && (
				<EpisodeSourceModal
					open={Boolean(selectedEpisode)}
					onOpenChange={(open) => {
						if (!open) onSelectedEpisodeChange(null);
					}}
					animeTitle={anime.titles?.display || anime.title}
					animeLogo={animeLogo}
					animeRomajiTitle={anime.titles?.romaji || anime.romajiTitle}
					episodeNumber={selectedEpisode.number}
					animeId={anime.id.toString()}
					infoSource={infoSource}
				/>
			)}
			{streamingEpisode && (
				<StreamingSourceModal
					open={Boolean(streamingEpisode)}
					onOpenChange={(open) => {
						if (!open) onStreamingEpisodeChange(null);
					}}
					animeTitle={anime.titles?.display || anime.title}
					animeLogo={animeLogo}
					animeRomajiTitle={anime.titles?.romaji || anime.romajiTitle}
					aliases={anime.synonyms}
					sourceAnime={anime.externalSourcePayload}
					episodeNumber={streamingEpisode.number}
					animeId={anime.id.toString()}
					infoSource={infoSource}
				/>
			)}
		</Suspense>
	);
}
