import { useRef, useState } from "react";
import type { PlaybackProgressSnapshot } from "@/components/player/player-contract";
import type { Episode } from "@/components/player/player-types";
import { PlayerEpisodeList } from "@/components/player/ui/player-episode-list";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { useEmbedPlaybackProgress } from "../hooks/use-embed-playback-progress";
import { EmbedPlayerControls } from "./embed-player-controls";

interface EmbedPlayerShellProps {
	embedUrl: string;
	title: string;
	logo?: string;
	episodeTitle: string;
	season?: string;
	episodes: Episode[];
	currentEpisodeIndex: number;
	sourceLabel?: string;
	initialTimeSeconds?: number | null;
	durationSeconds?: number | null;
	onBack?: () => void;
	onEpisodeSelect?: (episode: Episode, index: number) => void;
	onNextEpisode?: () => void;
	onPlaybackProgress?: (snapshot: PlaybackProgressSnapshot) => void;
}

export function EmbedPlayerShell({
	embedUrl,
	title,
	logo,
	episodeTitle,
	season,
	episodes,
	currentEpisodeIndex,
	sourceLabel,
	initialTimeSeconds,
	durationSeconds,
	onBack,
	onEpisodeSelect,
	onNextEpisode,
	onPlaybackProgress,
}: EmbedPlayerShellProps) {
	const { t } = useI18n();
	const shellRef = useRef<HTMLDivElement>(null);
	const [showEpisodes, setShowEpisodes] = useState(false);
	const hasEpisodes = episodes.length > 0;
	const hasNext =
		currentEpisodeIndex >= 0 && currentEpisodeIndex < episodes.length - 1;
	const requestFullscreen = () => void shellRef.current?.requestFullscreen?.();

	useEmbedPlaybackProgress({
		enabled: Boolean(embedUrl),
		initialTimeSeconds,
		durationSeconds,
		onPlaybackProgress,
	});

	return (
		<div
			ref={shellRef}
			data-player-engine="embed"
			className="group/embed relative aspect-video w-full overflow-hidden bg-black font-sans text-white"
		>
			<iframe
				src={embedUrl}
				title={episodeTitle || title}
				allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
				allowFullScreen
				referrerPolicy="strict-origin-when-cross-origin"
				className="h-full w-full border-0 bg-black"
			/>

			<EmbedPlayerControls
				title={title}
				logo={logo}
				episodeTitle={episodeTitle}
				sourceLabel={sourceLabel || t("watch.embed.defaultSource")}
				hasEpisodes={hasEpisodes}
				showEpisodes={showEpisodes}
				hasNext={hasNext}
				onBack={onBack}
				onToggleEpisodes={() => setShowEpisodes((value) => !value)}
				onNextEpisode={onNextEpisode}
				onFullscreen={requestFullscreen}
			/>

			{hasEpisodes && (
				<div
					className={cn(
						"absolute bottom-5 right-5 top-20 z-50 w-[310px] max-w-[calc(100%-40px)] transition duration-300",
						showEpisodes
							? "translate-x-0 opacity-100"
							: "pointer-events-none translate-x-4 opacity-0",
					)}
				>
					<PlayerEpisodeList
						episodes={episodes}
						currentEpisodeIndex={currentEpisodeIndex}
						focusEpisodeIndex={currentEpisodeIndex}
						title={season || t("player.episodes.seasonDefault")}
						visible={showEpisodes}
						onSelect={(episode, index) => {
							onEpisodeSelect?.(episode, index);
							setShowEpisodes(false);
						}}
					/>
				</div>
			)}
		</div>
	);
}
