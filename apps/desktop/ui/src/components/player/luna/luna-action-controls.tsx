import {
	Maximize,
	Minimize,
	MoreHorizontal,
	Settings,
	SkipForward,
	Subtitles,
} from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { cn } from "@/lib/utils";
import type { CaptionAppearance } from "../constants/captions";
import type { AudioTrack, QualityLevel, SubtitleTrack } from "../player-types";
import { LunaMoreMenu } from "./luna-more-menu";
import type { BottomPopup, SettingsPage } from "./luna-player.types";
import { LunaSettingsMenu } from "./luna-settings-menu";

interface LunaActionControlsProps {
	speed: number;
	hasNext: boolean;
	selectedSubtitle: string;
	bottomPopup: BottomPopup;
	settingsPage: SettingsPage;
	showStats: boolean;
	isFullscreen: boolean;
	selectedQuality: string;
	qualities: QualityLevel[];
	subtitles: SubtitleTrack[];
	selectedAudio: string;
	audioTracks: AudioTrack[];
	captionAppearance: CaptionAppearance;
	currentSubLabel: string;
	currentAudioLabel: string;
	currentQualityLabel: string;
	setSettingsPage: (page: SettingsPage) => void;
	setCaptionAppearance: Dispatch<SetStateAction<CaptionAppearance>>;
	onSubtitleSettings: () => void;
	onTogglePopup: (popup: Exclude<BottomPopup, null>) => void;
	onNextEpisode?: () => void;
	onSpeed: (value: number) => void;
	onQuality: (id: string) => void;
	onSubtitle: (id: string) => void;
	onAudio: (id: string) => void;
	onToggleStats: () => void;
	onScreenshot: () => void;
	onPictureInPicture?: () => void;
	onToggleFullscreen: () => void;
}

export function LunaActionControls(props: LunaActionControlsProps) {
	return (
		<div className="flex items-center gap-0.5">
			{props.speed !== 1 && (
				<span className="mr-1 rounded bg-white/10 px-2 py-0.5 text-[11px] font-bold tabular-nums text-zinc-400">
					{props.speed}x
				</span>
			)}
			<button
				type="button"
				data-popup-trigger
				onClick={props.onSubtitleSettings}
				className={cn(
					"rounded-full p-2 transition-[color,background-color,transform] active:scale-90",
					props.selectedSubtitle !== "off"
						? "bg-white/10 text-white"
						: "text-white/80 hover:bg-white/10 hover:text-white",
				)}
				title="Legendas"
			>
				<Subtitles size={20} />
			</button>
			{props.hasNext && (
				<button
					type="button"
					onClick={props.onNextEpisode}
					className="rounded-full p-2 text-white/80 transition-[color,background-color,transform] hover:bg-white/10 hover:text-white active:scale-90"
					title="Próximo episódio"
				>
					<SkipForward size={20} />
				</button>
			)}
			<div className="relative">
				<button
					type="button"
					data-popup-trigger
					onClick={() => props.onTogglePopup("settings")}
					className={cn(
						"rounded-full p-2 transition-[color,background-color,transform] active:scale-90",
						props.bottomPopup === "settings"
							? "bg-white/15 text-white"
							: "text-white/80 hover:bg-white/10 hover:text-white",
					)}
					title="Configurações"
				>
					<Settings
						size={20}
						className={cn(
							"transition-transform duration-300",
							props.bottomPopup === "settings" && "rotate-90",
						)}
					/>
				</button>
				{props.bottomPopup === "settings" && <LunaSettingsMenu {...props} />}
			</div>
			<div className="relative">
				<button
					type="button"
					data-popup-trigger
					onClick={() => props.onTogglePopup("more")}
					className={cn(
						"rounded-full p-2 transition-[color,background-color,transform] active:scale-90",
						props.bottomPopup === "more"
							? "bg-white/15 text-white"
							: "text-white/80 hover:bg-white/10 hover:text-white",
					)}
				>
					<MoreHorizontal size={20} />
				</button>
				{props.bottomPopup === "more" && (
					<LunaMoreMenu
						showStats={props.showStats}
						onToggleStats={props.onToggleStats}
						onScreenshot={props.onScreenshot}
						onPictureInPicture={props.onPictureInPicture}
					/>
				)}
			</div>
			<button
				type="button"
				aria-label={props.isFullscreen ? "Sair da tela cheia" : "Tela cheia"}
				className="rounded-full p-2 text-white/80 transition-[color,background-color,transform] hover:bg-white/10 hover:text-white active:scale-90"
				onClick={props.onToggleFullscreen}
			>
				{props.isFullscreen ? <Minimize size={20} /> : <Maximize size={20} />}
			</button>
		</div>
	);
}
