import {
	Maximize,
	Minimize,
	MoreHorizontal,
	PictureInPicture,
	PictureInPicture2,
	Settings,
	SkipForward,
	Subtitles,
} from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import type { PlaybackSettings } from "@/hooks/usePlaybackSettings";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { CaptionAppearance } from "../constants/captions";
import type { AudioTrack, QualityLevel, SubtitleTrack } from "../player-types";
import { PopupShell } from "../ui/player-primitives";
import { SubtitleListContent } from "../ui/player-settings-content";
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
	showScrobble?: boolean;
	scrobbleState?: "monitoring" | "scrobbled" | "saving" | "unavailable" | "error";
	screenShareMode?: boolean;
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
	subtitleDelay?: number;
	onSubtitleDelayChange?: (nextSeconds: number) => void;
	playbackSettings?: PlaybackSettings;
	onPatchPlayback?: (partial: Partial<PlaybackSettings>) => void;
	setSettingsPage: (page: SettingsPage) => void;
	setCaptionAppearance: Dispatch<SetStateAction<CaptionAppearance>>;
	onSubtitleSettings: () => void;
	onTogglePopup: (popup: Exclude<BottomPopup, null>) => void;
	onNextEpisode?: () => void;
	onMiniplayer?: () => void;
	onSpeed: (value: number) => void;
	onQuality: (id: string) => void;
	onSubtitle: (id: string) => void;
	onAudio: (id: string) => void;
	onToggleStats: () => void;
	onToggleScrobble?: () => void;
	onToggleScreenShare?: () => void;
	onScreenshot: () => void;
	onPictureInPicture?: () => void;
	onToggleFullscreen: () => void;
}

export function LunaActionControls(props: LunaActionControlsProps) {
	const { t } = useI18n();
	return (
		<div className="flex items-center gap-0.5">
			{props.speed !== 1 && (
				<span className="mr-1 rounded bg-white/10 px-2 py-0.5 text-[11px] font-bold tabular-nums text-zinc-300">
					{props.speed}x
				</span>
			)}
			{props.onMiniplayer && (
				<button
					type="button"
					aria-label={t("player.controls.miniplayer")}
					title={t("player.controls.miniplayerShortcut")}
					onClick={props.onMiniplayer}
					className="rounded-full p-2 text-white/80 transition-[color,background-color,transform] duration-200 hover:bg-white/10 hover:text-white active:scale-90"
				>
					<PictureInPicture size={19} />
				</button>
			)}
			{props.onPictureInPicture && (
				<button
					type="button"
					aria-label={t("player.more.pip")}
					title={t("player.more.pip")}
					onClick={props.onPictureInPicture}
					className="rounded-full p-2 text-white/80 transition-[color,background-color,transform] duration-200 hover:bg-white/10 hover:text-white active:scale-90"
				>
					<PictureInPicture2 size={19} />
				</button>
			)}
			<div className="relative">
				<button
					type="button"
					data-popup-trigger
					onClick={props.onSubtitleSettings}
					className={cn(
						"rounded-full p-2 transition-[color,background-color,transform] duration-200 active:scale-90",
						props.bottomPopup === "subtitles" || props.selectedSubtitle !== "off"
							? "bg-white/15 text-white"
							: "text-white/80 hover:bg-white/10 hover:text-white",
					)}
					title={t("player.settings.subtitles")}
				>
					<Subtitles size={20} />
				</button>
				<PopupShell
					open={props.bottomPopup === "subtitles"}
					align="center"
					className="w-[310px] max-w-[calc(100vw-32px)] overflow-hidden"
				>
					<div className="flex items-center justify-between px-3.5 py-2.5">
						<span className="text-[13px] font-medium text-zinc-200">
							{t("player.settings.subtitles")}
						</span>
					</div>
					<div className="mx-2 border-t border-zinc-900" />
					<SubtitleListContent
						selectedSubtitle={props.selectedSubtitle}
						subtitles={props.subtitles}
						onSelect={props.onSubtitle}
						subtitleDelay={props.subtitleDelay}
						subtitleDelayEnabled={Boolean(
							props.playbackSettings?.subtitleDelayEnabled,
						)}
						onSubtitleDelayChange={props.onSubtitleDelayChange}
					/>
				</PopupShell>
			</div>
			{props.hasNext && (
				<button
					type="button"
					onClick={props.onNextEpisode}
					className="rounded-full p-2 text-white/80 transition-[color,background-color,transform] duration-200 hover:bg-white/10 hover:text-white active:scale-90"
					title={t("player.controls.nextEpisode")}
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
						"rounded-full p-2 transition-[color,background-color,transform] duration-200 active:scale-90",
						props.bottomPopup === "settings"
							? "bg-white/15 text-white"
							: "text-white/80 hover:bg-white/10 hover:text-white",
					)}
					title={t("player.controls.settings")}
				>
					<Settings
						size={20}
						className={cn(
							"transition-[rotate] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
							props.bottomPopup === "settings" && "rotate-90",
						)}
					/>
				</button>
				<LunaSettingsMenu
					{...props}
					open={props.bottomPopup === "settings"}
				/>
			</div>
			<div className="relative">
				<button
					type="button"
					data-popup-trigger
					aria-label={t("player.controls.moreOptions")}
					onClick={() => props.onTogglePopup("more")}
					className={cn(
						"relative rounded-full p-2 transition-[color,background-color,transform] duration-200 active:scale-90",
						props.bottomPopup === "more"
							? "bg-white/15 text-white"
							: "text-white/80 hover:bg-white/10 hover:text-white",
					)}
				>
					<MoreHorizontal
						size={20}
						className={cn(
							"transition-[rotate] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
							props.bottomPopup === "more" && "rotate-90",
						)}
					/>
					{props.screenShareMode && (
						<span
							aria-hidden="true"
							className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-white"
						/>
					)}
				</button>
				<LunaMoreMenu
					open={props.bottomPopup === "more"}
					showStats={props.showStats}
					showScrobble={props.showScrobble}
					scrobbleState={props.scrobbleState}
					screenShareMode={props.screenShareMode}
					onToggleStats={props.onToggleStats}
					onToggleScrobble={props.onToggleScrobble}
					onToggleScreenShare={props.onToggleScreenShare}
					onScreenshot={props.onScreenshot}
					onPictureInPicture={props.onPictureInPicture}
				/>
			</div>
			<button
				type="button"
				aria-label={
					props.isFullscreen
						? t("player.controls.exitFullscreen")
						: t("player.controls.fullscreen")
				}
				className="rounded-full p-2 text-white/80 transition-[color,background-color,transform] hover:bg-white/10 hover:text-white active:scale-90"
				onClick={props.onToggleFullscreen}
			>
				{props.isFullscreen ? <Minimize size={20} /> : <Maximize size={20} />}
			</button>
		</div>
	);
}
