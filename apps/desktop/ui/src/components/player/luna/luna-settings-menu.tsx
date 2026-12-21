import type { Dispatch, SetStateAction } from "react";
import type { PlaybackSettings } from "@/hooks/usePlaybackSettings";
import { type CaptionAppearance, SPEEDS } from "../constants/captions";
import type { AudioTrack, QualityLevel, SubtitleTrack } from "../player-types";
import { PopupShell } from "../ui/player-primitives";
import { PlayerSettingsContent } from "../ui/player-settings-content";
import type { SettingsPage } from "./luna-player.types";

interface LunaSettingsMenuProps {
	open: boolean;
	settingsPage: SettingsPage;
	setSettingsPage: (page: SettingsPage) => void;
	speed: number;
	selectedQuality: string;
	qualities: QualityLevel[];
	selectedSubtitle: string;
	subtitles: SubtitleTrack[];
	selectedAudio: string;
	audioTracks: AudioTrack[];
	captionAppearance: CaptionAppearance;
	setCaptionAppearance: Dispatch<SetStateAction<CaptionAppearance>>;
	currentSubLabel: string;
	currentAudioLabel: string;
	currentQualityLabel: string;
	subtitleDelay?: number;
	onSubtitleDelayChange?: (nextSeconds: number) => void;
	playbackSettings?: PlaybackSettings;
	onPatchPlayback?: (partial: Partial<PlaybackSettings>) => void;
	onSpeed: (value: number) => void;
	onQuality: (id: string) => void;
	onSubtitle: (id: string) => void;
	onAudio: (id: string) => void;
}

export function LunaSettingsMenu(props: LunaSettingsMenuProps) {
	return (
		<PopupShell
			open={props.open}
			className="w-[310px] max-h-[min(70vh,520px)] max-w-[calc(100vw-32px)] overflow-y-auto player-settings-scrollbar"
		>
			<PlayerSettingsContent
				settingsPage={props.settingsPage}
				setSettingsPage={props.setSettingsPage}
				speed={props.speed}
				speeds={SPEEDS}
				handleSpeed={props.onSpeed}
				selectedQuality={props.selectedQuality}
				qualities={props.qualities}
				handleQuality={props.onQuality}
				selectedSubtitle={props.selectedSubtitle}
				subtitles={props.subtitles}
				handleSubtitle={props.onSubtitle}
				selectedAudio={props.selectedAudio}
				audioTracks={props.audioTracks}
				handleAudio={props.onAudio}
				captionAppearance={props.captionAppearance}
				setCaptionAppearance={props.setCaptionAppearance}
				currentSubLabel={props.currentSubLabel}
				currentAudioLabel={props.currentAudioLabel}
				currentQualityLabel={props.currentQualityLabel}
				subtitleDelay={props.subtitleDelay}
				onSubtitleDelayChange={props.onSubtitleDelayChange}
				playbackSettings={props.playbackSettings}
				onPatchPlayback={props.onPatchPlayback}
			/>
		</PopupShell>
	);
}
