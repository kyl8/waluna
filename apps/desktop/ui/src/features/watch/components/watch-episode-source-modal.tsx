import { EpisodeSourceModal } from "@/components/media/episode-source-modal";
import type { Episode } from "@/components/player/player-types";

interface WatchEpisodeSourceModalProps {
	animeId: string;
	animeRomajiTitle?: string;
	animeTitle?: string;
	canOpen: boolean;
	infoSource?: string;
	onClose: () => void;
	target: Episode | null;
}

export function WatchEpisodeSourceModal({
	animeId,
	animeRomajiTitle,
	animeTitle,
	canOpen,
	infoSource,
	onClose,
	target,
}: WatchEpisodeSourceModalProps) {
	if (!target || !canOpen) return null;

	return (
		<EpisodeSourceModal
			open={true}
			onOpenChange={(open) => {
				if (!open) onClose();
			}}
			animeTitle={animeTitle ?? animeRomajiTitle ?? animeId}
			animeRomajiTitle={animeRomajiTitle}
			episodeNumber={target.number}
			animeId={animeId}
			infoSource={infoSource}
		/>
	);
}
