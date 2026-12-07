import type { InfoAnime, InfoEpisode } from "../types/info.types";
import { EpisodeModals } from "./EpisodeModals";
import { SynopsisModal } from "./SynopsisModal";
import { TrailerModal } from "./TrailerModal";

interface InfoModalsProps {
	anime: InfoAnime;
	heroBackgroundImage: string;
	infoSource: string;
	selectedEpisode: InfoEpisode | null;
	streamingEpisode: InfoEpisode | null;
	synopsisModalOpen: boolean;
	trailerOpen?: boolean;
	youtubeId?: string | null;
	onSelectedEpisodeChange: (episode: InfoEpisode | null) => void;
	onStreamingEpisodeChange: (episode: InfoEpisode | null) => void;
	onSynopsisOpenChange: (open: boolean) => void;
	onTrailerOpenChange?: (open: boolean) => void;
}

export function InfoModals({
	anime,
	heroBackgroundImage,
	infoSource,
	selectedEpisode,
	streamingEpisode,
	synopsisModalOpen,
	trailerOpen,
	youtubeId,
	onSelectedEpisodeChange,
	onStreamingEpisodeChange,
	onSynopsisOpenChange,
	onTrailerOpenChange,
}: InfoModalsProps) {
	return (
		<>
			<SynopsisModal
				anime={anime}
				heroBackgroundImage={heroBackgroundImage}
				open={synopsisModalOpen}
				onOpenChange={onSynopsisOpenChange}
			/>
			{onTrailerOpenChange && (
				<TrailerModal
					open={Boolean(trailerOpen)}
					title={anime.titles?.display || anime.title}
					youtubeId={youtubeId ?? null}
					onOpenChange={onTrailerOpenChange}
				/>
			)}
			<EpisodeModals
				anime={anime}
				infoSource={infoSource}
				selectedEpisode={selectedEpisode}
				streamingEpisode={streamingEpisode}
				onSelectedEpisodeChange={onSelectedEpisodeChange}
				onStreamingEpisodeChange={onStreamingEpisodeChange}
			/>
		</>
	);
}
