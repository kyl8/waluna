import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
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
	const { t } = useI18n();
	const isOpen = showEpisodes && visible;
	const [mountedList, setMountedList] = useState(isOpen);

	useEffect(() => {
		if (isOpen) {
			setMountedList(true);
			return;
		}
		const timer = window.setTimeout(() => {
			setMountedList(false);
		}, 320);
		return () => window.clearTimeout(timer);
	}, [isOpen]);

	if (episodes.length === 0) return null;

	return (
		<>
			<button
				type="button"
				aria-label={t("player.episodes.closePanel")}
				onClick={onClose}
				className={cn(
					"absolute inset-0 z-[38] bg-transparent transition-opacity duration-300",
					isOpen
						? "pointer-events-auto opacity-100"
						: "pointer-events-none opacity-0",
				)}
			/>

			<div
				data-state={isOpen ? "open" : "closed"}
				aria-hidden={!isOpen}
				inert={!isOpen ? true : undefined}
				className="waluna-player-drawer absolute bottom-[clamp(4.75rem,12vh,6rem)] right-[clamp(0.75rem,5vw,4rem)] top-[calc(var(--waluna-titlebar-height,0px)+clamp(0.75rem,3vh,1.25rem))] z-[45] min-h-0 w-[min(310px,calc(100%-1.5rem))]"
			>
				{mountedList && (
					<PlayerEpisodeList
						episodes={episodes}
						currentEpisodeIndex={currentEpisodeIndex}
						focusEpisodeIndex={currentEpisodeIndex}
						title={season || t("player.episodes.title")}
						visible={isOpen}
						onSelect={onSelect}
					/>
				)}
			</div>
		</>
	);
}
