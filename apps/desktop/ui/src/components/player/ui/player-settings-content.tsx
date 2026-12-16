import {
	AudioLines,
	Check,
	ChevronLeft,
	Gauge,
	Layers,
	Subtitles,
	Type,
} from "lucide-react";
import type { Dispatch, ReactNode, SetStateAction } from "react";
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
			aria-label={[item.label, language, item.isDefault && "Padrão"]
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
							Padrão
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

export function SubtitleListContent({
	selectedSubtitle,
	subtitles,
	onSelect,
}: {
	selectedSubtitle: string;
	subtitles: SubtitleTrack[];
	onSelect: (id: string) => void;
}) {
	return (
		<div className="player-settings-scrollbar max-h-[19rem] space-y-1 overflow-y-auto p-2">
			<OptionButton
				selected={selectedSubtitle === "off"}
				onClick={() => onSelect("off")}
			>
				<span className="font-medium">Desligado</span>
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
}: PlayerSettingsContentProps) {
	const content = (() => {
		switch (settingsPage) {
		case "speed":
			return (
				<>
					<PageHeader
						title="Velocidade"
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
									{item === 1 ? "Normal" : `${item}x`}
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
						title="Qualidade"
						onBack={() => setSettingsPage("main")}
					/>
					<Divider />
					<div className="space-y-1 px-1.5 py-1">
						<OptionButton
							selected={selectedQuality === "auto"}
							onClick={() => handleQuality("auto")}
						>
							<span className="font-medium">Auto</span>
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
					<PageHeader title="Legendas" onBack={() => setSettingsPage("main")} />
					<Divider />
					<SubtitleListContent
						selectedSubtitle={selectedSubtitle}
						subtitles={subtitles}
						onSelect={handleSubtitle}
					/>
				</>
			);

		case "audio":
			return (
				<>
					<PageHeader title="Áudio" onBack={() => setSettingsPage("main")} />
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
									{item.language && item.language !== item.label && (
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
						title="Tamanho da legenda"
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
									Prévia de legenda
								</span>
							</div>
						</div>
					</div>

					<div className="px-3 pb-3 pt-1">
						<section>
							<SectionLabel>Tamanho</SectionLabel>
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
										{item.label}
									</button>
								))}
							</div>
							<p className="mt-2 text-[10px] leading-relaxed text-zinc-500">
								Apenas o tamanho muda. Cor, fonte e estilo originais da legenda
								são preservados.
							</p>
						</section>
					</div>
				</>
			);
		}

		default:
			return (
				<div className="space-y-1 p-1.5">
					<SettingsItem
						icon={Subtitles}
						label="Legendas"
						value={currentSubLabel}
						onClick={() => setSettingsPage("subtitles")}
					/>
					<SettingsItem
						icon={Gauge}
						label="Velocidade"
						value={speed === 1 ? "1x" : `${speed}x`}
						onClick={() => setSettingsPage("speed")}
					/>
					{qualities.length > 0 && (
						<SettingsItem
							icon={Layers}
							label="Qualidade"
							value={currentQualityLabel}
							onClick={() => setSettingsPage("quality")}
						/>
					)}
					{audioTracks.length > 0 && (
						<SettingsItem
							icon={AudioLines}
							label="Áudio"
							value={currentAudioLabel}
							onClick={() => setSettingsPage("audio")}
						/>
					)}
					<SettingsItem
						icon={Type}
						label="Tamanho da legenda"
						value=""
						onClick={() => setSettingsPage("captions-appearance")}
					/>
				</div>
			);
		}
	})();

	return <div key={settingsPage}>{content}</div>;
}
