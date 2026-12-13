import { cn } from "@/lib/utils";
import type { Episode } from "../player-types";
import { PlayerEpisodeList } from "../ui/player-episode-list";

interface LunaEpisodePanelProps {
	episodes: Episode[];
	currentEpisodeIndex: number;
	season?: string;
	visible: boolean;
	showEpisodes: boolean;
	onClose: () => void;
	onSelect?: (episode: Episode, index: number) => void;
}

export function LunaEpisodePanel({
	episodes,
	currentEpisodeIndex,
	season,
	visible,
	showEpisodes,
	onClose,
	onSelect,
}: LunaEpisodePanelProps) {
	if (episodes.length === 0) return null;

	return (
		<>
			<button
				type="button"
				aria-label="Fechar painel de episódios"
				onClick={onClose}
				className={cn(
					"absolute inset-0 z-[38] bg-transparent transition-opacity duration-300",
					showEpisodes && visible
						? "pointer-events-auto opacity-100"
						: "pointer-events-none opacity-0",
				)}
			/>

			<div
				className={cn(
					"absolute bottom-[clamp(4.75rem,12vh,6rem)] right-[clamp(0.75rem,5vw,4rem)] top-[calc(var(--waluna-titlebar-height,0px)+clamp(0.75rem,3vh,1.25rem))] z-[45] min-h-0 w-[min(310px,calc(100%-1.5rem))] pointer-events-auto transition-[opacity,transform] duration-300 ease-out",
					showEpisodes && visible
						? "translate-x-0 opacity-100"
						: "pointer-events-none translate-x-4 opacity-0",
				)}
			>
				<PlayerEpisodeList
					episodes={episodes}
					currentEpisodeIndex={currentEpisodeIndex}
					focusEpisodeIndex={currentEpisodeIndex}
					title={season || "Episódios"}
					visible={showEpisodes && visible}
					onSelect={onSelect}
				/>
			</div>
		</>
	);
}
