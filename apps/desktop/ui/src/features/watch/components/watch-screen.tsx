import { useWatchScreen } from "../hooks/use-watch-screen";
import type { WatchSearch } from "../types/watch-types";
import { WatchActivePlayer } from "./watch-active-player";
import { WatchEpisodeSourceModal } from "./watch-episode-source-modal";

interface WatchScreenProps {
	routeId: string;
	search: WatchSearch;
}

export function WatchScreen({ routeId, search }: WatchScreenProps) {
	const watch = useWatchScreen({ routeId, search });

	return (
		<div className="waluna-watch-stage bg-black">
			<div className="waluna-watch-player-frame mx-auto flex w-full items-center justify-center">
				<WatchActivePlayer watch={watch} />

				<WatchEpisodeSourceModal
					target={watch.episodePickerTarget}
					canOpen={watch.canOpenTorrentPicker}
					animeTitle={watch.sourceAnimeTitle}
					animeRomajiTitle={watch.sourceAnimeRomajiTitle}
					animeId={watch.sourceAnimeId}
					infoSource={watch.search.infoSource}
					onClose={watch.closeEpisodePicker}
				/>
			</div>
		</div>
	);
}
