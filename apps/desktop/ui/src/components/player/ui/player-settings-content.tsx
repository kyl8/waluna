import {
	AudioLines,
	Check,
	ChevronLeft,
	Gauge,
	Layers,
	Minus,
	Plus,
	RotateCcw,
	SlidersHorizontal,
	Subtitles,
	Type,
} from "lucide-react";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import type { PlaybackSettings } from "@/hooks/usePlaybackSettings";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { CAPTION_SIZES, type CaptionAppearance } from "../constants/captions";
import type { SettingsPage } from "../luna/luna-player.types";
import type { AudioTrack, QualityLevel, SubtitleTrack } from "../player-types";
import { SettingsItem } from "./player-primitives";

interface PlayerSettingsContentProps {
	settingsPage: SettingsPage;
	setSettingsPage: (page: SettingsPage) => void;
	speed: number;
	speeds: readonly number[];
	handleSpeed: (value: number) => void;
	selectedQuality: string;
	qualities: QualityLevel[];
	handleQuality: (id: string) => void;
	selectedSubtitle: string;
	subtitles: SubtitleTrack[];
	handleSubtitle: (id: string) => void;
	selectedAudio: string;
	audioTracks: AudioTrack[];
	handleAudio: (id: string) => void;
	captionAppearance: CaptionAppearance;
	setCaptionAppearance: Dispatch<SetStateAction<CaptionAppearance>>;
	currentSubLabel: string;
	currentAudioLabel: string;
	currentQualityLabel: string;
	subtitleDelay?: number;
	onSubtitleDelayChange?: (nextSeconds: number) => void;
	playbackSettings?: PlaybackSettings;
	onPatchPlayback?: (partial: Partial<PlaybackSettings>) => void;
}

const optionClass =
	"waluna-popup-item flex w-full items-center justify-between rounded-lg px-3 py-2 text-[13px] transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-zinc-400";
const inactiveOptionClass =
	"text-zinc-300 hover:bg-zinc-800/50 hover:text-white";
const activeOptionClass = "bg-zinc-800/80 text-white";

const previewSizeClass: Record<CaptionAppearance["size"], string> = {
	sm: "text-[12px]",
	md: "text-[14px]",
	lg: "text-[16px]",
	xl: "text-[18px]",
};

function PageHeader({ title, onBack }: { title: string; onBack: () => void }) {
	return (
		<button
			type="button"
			onClick={onBack}
			className="flex w-full items-center gap-2 px-3 py-2.5 text-[13px] text-zinc-400 transition-colors hover:text-white"
		>
			<ChevronLeft size={14} />
			<span className="truncate font-medium">{title}</span>
		</button>
	);
}

function Divider() {
	return <div className="mx-2 my-1 border-t border-zinc-900" />;
}

function OptionButton({
	selected,
	onClick,
	children,
	showSelectedIcon = true,
	selectedClassName = activeOptionClass,
}: {
	selected: boolean;
	onClick: () => void;
	children: ReactNode;
	showSelectedIcon?: boolean;
	selectedClassName?: string;
}) {
	return (
		<button
			type="button"
			onClick={onClick}
			aria-pressed={selected}
			className={cn(
				optionClass,
				selected ? selectedClassName : inactiveOptionClass,
			)}
		>
			{children}
			{selected && showSelectedIcon && (
				<Check size={14} className="ml-3 shrink-0 text-zinc-100" />
			)}
		</button>
	);
}

function SectionLabel({ children }: { children: ReactNode }) {
	return (
		<p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
			{children}
		</p>
	);
}

function SubtitleOptionButton({
	item,
	selected,
	onClick,
}: {
	item: SubtitleTrack;
	selected: boolean;
	onClick: () => void;
}) {
	const { t } = useI18n();
	const language =
		item.language &&
		item.language !== "und" &&
		item.language.toLowerCase() !== item.label.toLowerCase()
			? item.language
			: null;

	return (
		<button
			type="button"
			onClick={onClick}
			aria-pressed={selected}
			aria-label={[
				item.label,
				language,
				item.isDefault && t("player.settings.defaultBadge"),
			]
				.filter(Boolean)
				.join(", ")}
			className={cn(
				optionClass,
				"relative min-h-11 items-center gap-3 overflow-hidden px-3 py-2 text-left",
				selected ? activeOptionClass : inactiveOptionClass,
			)}
		>
			<span className="min-w-0 flex-1">
				<span className="flex items-start gap-2">
					<span className="block min-w-0 flex-1 truncate font-medium leading-5">
						{item.label}
					</span>
					{item.isDefault && (
						<span className="mt-0.5 shrink-0 rounded bg-cyan-400/15 px-1.5 py-0.5 text-[8px] font-semibold uppercase tracking-wider text-cyan-300">
							{t("player.settings.defaultBadge")}
						</span>
					)}
				</span>
				{language && (
					<span className="block truncate text-xs text-zinc-400">
						{language}
					</span>
				)}
			</span>
			{selected && (
				<Check
					aria-hidden="true"
					size={14}
					className="shrink-0 text-zinc-100"
				/>
			)}
		</button>
	);
}

function formatDelayLabel(seconds: number): string {
	const rounded = Math.round(seconds * 10) / 10;
	if (Math.abs(rounded) < 0.05) return "0.0s";
	return `${rounded > 0 ? "+" : ""}${rounded.toFixed(1)}s`;
}

export function SubtitleListContent({
	selectedSubtitle,
	subtitles,
	onSelect,
	subtitleDelay = 0,
	subtitleDelayEnabled = false,
	onSubtitleDelayChange,
}: {
	selectedSubtitle: string;
	subtitles: SubtitleTrack[];
	onSelect: (id: string) => void;
	subtitleDelay?: number;
	subtitleDelayEnabled?: boolean;
	onSubtitleDelayChange?: (nextSeconds: number) => void;
}) {
	const { t } = useI18n();
	return (
		<div>
			{subtitleDelayEnabled && onSubtitleDelayChange && (
				<div className="flex items-center justify-between gap-2 px-3 py-2">
					<span className="text-[11px] font-medium text-zinc-400">
						{t("player.settings.delay")}
					</span>
					<div className="flex items-center gap-1">
						<button
							type="button"
							aria-label={t("player.settings.delayDecreaseAria")}
							onClick={() =>
								onSubtitleDelayChange(
									Math.round((subtitleDelay - 0.1) * 10) / 10,
								)
							}
							className="inline-flex size-6 items-center justify-center rounded-md bg-white/[0.06] text-zinc-200 transition-colors hover:bg-white/[0.12] hover:text-white"
						>
							<Minus size={12} />
						</button>
						<button
							type="button"
							aria-label={t("player.settings.delayResetAria")}
							title={t("player.settings.delayResetTitle")}
							onClick={() => onSubtitleDelayChange(0)}
							className="inline-flex h-6 min-w-12 items-center justify-center gap-1 rounded-md bg-white/[0.04] px-1.5 text-[11px] font-medium tabular-nums text-zinc-100 transition-colors hover:bg-white/[0.1]"
						>
							{formatDelayLabel(subtitleDelay)}
							{Math.abs(subtitleDelay) >= 0.05 && (
								<RotateCcw size={10} className="text-zinc-400" />
							)}
						</button>
						<button
							type="button"
							aria-label={t("player.settings.delayIncreaseAria")}
							onClick={() =>
								onSubtitleDelayChange(
									Math.round((subtitleDelay + 0.1) * 10) / 10,
								)
							}
							className="inline-flex size-6 items-center justify-center rounded-md bg-white/[0.06] text-zinc-200 transition-colors hover:bg-white/[0.12] hover:text-white"
						>
							<Plus size={12} />
						</button>
					</div>
				</div>
			)}
			<div className="player-settings-scrollbar max-h-[19rem] space-y-1 overflow-y-auto p-2">
				<OptionButton
					selected={selectedSubtitle === "off"}
					onClick={() => onSelect("off")}
				>
					<span className="font-medium">{t("player.settings.off")}</span>
				</OptionButton>
				{subtitles.map((item) => (
					<SubtitleOptionButton
						key={item.id}
						item={item}
						selected={selectedSubtitle === item.id}
						onClick={() => onSelect(item.id)}
					/>
				))}
			</div>
		</div>
	);
}

function PlayerToggleRow({
	label,
	checked,
	onToggle,
}: {
	label: string;
	checked: boolean;
	onToggle: () => void;
}) {
	return (
		<button
			type="button"
			role="switch"
			aria-checked={checked}
			onClick={onToggle}
			className="waluna-popup-item flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-[12px] text-zinc-300 transition-colors hover:bg-zinc-800/50 hover:text-white"
		>
			<span className="truncate font-medium">{label}</span>
			<span
				aria-hidden="true"
				className={cn(
					"relative ml-3 inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors",
					checked ? "bg-zinc-300" : "bg-zinc-700",
				)}
			>
				<span
					className={cn(
						"size-3 rounded-full transition-transform",
						checked
							? "translate-x-3.5 bg-zinc-950"
							: "translate-x-0.5 bg-zinc-300",
					)}
				/>
			</span>
		</button>
	);
}

export function PlayerSettingsContent({
	settingsPage,
	setSettingsPage,
	speed,
	speeds,
	handleSpeed,
	selectedQuality,
	qualities,
	handleQuality,
	selectedSubtitle,
	subtitles,
	handleSubtitle,
	selectedAudio,
	audioTracks,
	handleAudio,
	captionAppearance,
	setCaptionAppearance,
	currentSubLabel,
	currentAudioLabel,
	currentQualityLabel,
	subtitleDelay = 0,
	onSubtitleDelayChange,
	playbackSettings,
	onPatchPlayback,
}: PlayerSettingsContentProps) {
	const { t } = useI18n();
	const content = (() => {
		switch (settingsPage) {
		case "speed":
			return (
				<>
					<PageHeader
						title={t("player.settings.speed")}
						onBack={() => setSettingsPage("main")}
					/>
					<Divider />
					<div className="space-y-1 px-1.5 py-1">
						{speeds.map((item) => (
							<OptionButton
								key={item}
								selected={item === speed}
								onClick={() => handleSpeed(item)}
							>
								<span className="font-medium">
									{item === 1 ? t("player.settings.speedNormal") : `${item}x`}
								</span>
							</OptionButton>
						))}
					</div>
				</>
			);

		case "quality":
			return (
				<>
					<PageHeader
						title={t("player.settings.quality")}
						onBack={() => setSettingsPage("main")}
					/>
					<Divider />
					<div className="space-y-1 px-1.5 py-1">
						<OptionButton
							selected={selectedQuality === "auto"}
							onClick={() => handleQuality("auto")}
						>
							<span className="font-medium">{t("player.settings.auto")}</span>
						</OptionButton>
						{qualities.map((item) => (
							<OptionButton
								key={item.id}
								selected={selectedQuality === item.id}
								onClick={() => handleQuality(item.id)}
							>
								<span className="font-medium">{item.label}</span>
							</OptionButton>
						))}
					</div>
				</>
			);

		case "subtitles":
			return (
				<>
					<PageHeader
						title={t("player.settings.subtitles")}
						onBack={() => setSettingsPage("main")}
					/>
					<Divider />
					<SubtitleListContent
						selectedSubtitle={selectedSubtitle}
						subtitles={subtitles}
						onSelect={handleSubtitle}
						subtitleDelay={subtitleDelay}
						subtitleDelayEnabled={Boolean(playbackSettings?.subtitleDelayEnabled)}
						onSubtitleDelayChange={onSubtitleDelayChange}
					/>
				</>
			);

		case "audio":
			return (
				<>
					<PageHeader
						title={t("player.settings.audio")}
						onBack={() => setSettingsPage("main")}
					/>
					<Divider />
					<div className="space-y-1 px-1.5 py-1">
						{audioTracks.map((item) => (
							<OptionButton
								key={item.id}
								selected={selectedAudio === item.id}
								onClick={() => handleAudio(item.id)}
							>
								<span className="min-w-0 flex-1">
									<span
										className="block truncate font-medium"
										title={item.label}
									>
										{item.label}
									</span>
									{item.language &&
										item.language.toLowerCase() !==
											item.label.toLowerCase() && (
										<span className="block truncate text-[11px] text-zinc-400">
											{item.language}
										</span>
									)}
								</span>
							</OptionButton>
						))}
					</div>
				</>
			);

		case "captions-appearance": {
			return (
				<>
					<PageHeader
						title={t("player.settings.captionSize")}
						onBack={() => setSettingsPage("main")}
					/>
					<Divider />

					<div className="px-2 py-2">
						<div className="overflow-hidden rounded-lg bg-zinc-900">
							<div className="flex h-14 items-end justify-center bg-gradient-to-b from-zinc-900 to-zinc-950 px-3 pb-2">
								<span
									data-part="cue"
									className={cn(
										previewSizeClass[captionAppearance.size],
										"font-semibold text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)]",
									)}
								>
									{t("player.settings.captionPreview")}
								</span>
							</div>
						</div>
					</div>

					<div className="px-3 pb-3 pt-1">
						<section>
							<SectionLabel>{t("player.settings.sizeLabel")}</SectionLabel>
							<div className="grid grid-cols-2 gap-1.5">
								{CAPTION_SIZES.map((item) => (
									<button
										key={item.id}
										type="button"
										onClick={() =>
											setCaptionAppearance((prev) => ({
												...prev,
												size: item.id,
											}))
										}
										className={cn(
											"min-h-9 rounded-lg px-2 text-[12px] font-medium leading-tight transition-colors",
											captionAppearance.size === item.id
												? activeOptionClass
												: inactiveOptionClass,
										)}
									>
										{t(item.labelKey)}
									</button>
								))}
							</div>
							<p className="mt-2 text-[10px] leading-relaxed text-zinc-500">
								{t("player.settings.captionSizeHint")}
							</p>
						</section>
					</div>
				</>
			);
		}

		case "playback": {
			if (!playbackSettings || !onPatchPlayback) return null;
			return (
				<>
					<PageHeader
						title={t("player.settings.playback")}
						onBack={() => setSettingsPage("main")}
					/>
					<Divider />
					<div className="space-y-0.5 px-1.5 py-1.5">
						<PlayerToggleRow
							label={t("player.playback.exponentialVolume")}
							checked={playbackSettings.exponentialVolume}
							onToggle={() =>
								onPatchPlayback({
									exponentialVolume: !playbackSettings.exponentialVolume,
								})
							}
						/>
						<PlayerToggleRow
							label={t("player.playback.autoplayNext")}
							checked={playbackSettings.autoplayNext}
							onToggle={() =>
								onPatchPlayback({
									autoplayNext: !playbackSettings.autoplayNext,
								})
							}
						/>
						<PlayerToggleRow
							label={t("player.playback.skipFillers")}
							checked={playbackSettings.skipFillers}
							onToggle={() =>
								onPatchPlayback({
									skipFillers: !playbackSettings.skipFillers,
								})
							}
						/>
						<PlayerToggleRow
							label={t("player.controls.miniplayerShortcut")}
							checked={playbackSettings.miniplayerEnabled}
							onToggle={() =>
								onPatchPlayback({
									miniplayerEnabled: !playbackSettings.miniplayerEnabled,
								})
							}
						/>
						{playbackSettings.miniplayerEnabled && (
							<PlayerToggleRow
								label={t("player.playback.backToMiniplayer")}
								checked={playbackSettings.backToMiniplayer}
								onToggle={() =>
									onPatchPlayback({
										backToMiniplayer: !playbackSettings.backToMiniplayer,
									})
								}
							/>
						)}
						<PlayerToggleRow
							label={t("player.playback.pipOnBlur")}
							checked={playbackSettings.onWindowBlurAction === "pip"}
							onToggle={() =>
								onPatchPlayback({
									onWindowBlurAction:
										playbackSettings.onWindowBlurAction === "pip"
											? "none"
											: "pip",
								})
							}
						/>
						<PlayerToggleRow
							label={t("player.playback.quickSkip85s")}
							checked={playbackSettings.quickSkip85sEnabled}
							onToggle={() =>
								onPatchPlayback({
									quickSkip85sEnabled: !playbackSettings.quickSkip85sEnabled,
								})
							}
						/>
						<PlayerToggleRow
							label={t("player.playback.wheelVolume")}
							checked={playbackSettings.wheelVolumeEnabled}
							onToggle={() =>
								onPatchPlayback({
									wheelVolumeEnabled: !playbackSettings.wheelVolumeEnabled,
								})
							}
						/>
						<PlayerToggleRow
							label={t("player.playback.doubleClickFullscreen")}
							checked={playbackSettings.doubleClickFullscreenEnabled}
							onToggle={() =>
								onPatchPlayback({
									doubleClickFullscreenEnabled:
										!playbackSettings.doubleClickFullscreenEnabled,
								})
							}
						/>
						<PlayerToggleRow
							label={t("player.playback.rememberTrackLanguages")}
							checked={playbackSettings.rememberTrackLanguages}
							onToggle={() =>
								onPatchPlayback({
									rememberTrackLanguages:
										!playbackSettings.rememberTrackLanguages,
								})
							}
						/>
						<PlayerToggleRow
							label={t("player.playback.subtitleDelay")}
							checked={playbackSettings.subtitleDelayEnabled}
							onToggle={() =>
								onPatchPlayback({
									subtitleDelayEnabled: !playbackSettings.subtitleDelayEnabled,
								})
							}
						/>
					</div>
				</>
			);
		}

		default:
			return (
				<div className="space-y-1 p-1.5">
					<SettingsItem
						icon={Subtitles}
						label={t("player.settings.subtitles")}
						value={currentSubLabel}
						onClick={() => setSettingsPage("subtitles")}
					/>
					<SettingsItem
						icon={Gauge}
						label={t("player.settings.speed")}
						value={speed === 1 ? "1x" : `${speed}x`}
						onClick={() => setSettingsPage("speed")}
					/>
					{qualities.length > 0 && (
						<SettingsItem
							icon={Layers}
							label={t("player.settings.quality")}
							value={currentQualityLabel}
							onClick={() => setSettingsPage("quality")}
						/>
					)}
					{audioTracks.length > 0 && (
						<SettingsItem
							icon={AudioLines}
							label={t("player.settings.audio")}
							value={currentAudioLabel}
							onClick={() => setSettingsPage("audio")}
						/>
					)}
					<SettingsItem
						icon={Type}
						label={t("player.settings.captionSize")}
						value=""
						onClick={() => setSettingsPage("captions-appearance")}
					/>
					{playbackSettings && onPatchPlayback && (
						<SettingsItem
							icon={SlidersHorizontal}
							label={t("player.settings.playback")}
							value=""
							onClick={() => setSettingsPage("playback")}
						/>
					)}
				</div>
			);
		}
	})();

	return <div key={settingsPage}>{content}</div>;
}
