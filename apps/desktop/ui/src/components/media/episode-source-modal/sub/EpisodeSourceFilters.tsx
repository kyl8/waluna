import { Loader2 } from "lucide-react";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { useI18n } from "@/lib/i18n";
import {
	VIDEO_CODEC_OPTIONS,
	VIDEO_TYPE_OPTIONS,
} from "../constants/episode-source.constants";
import type {
	VideoCodecFilter,
	VideoTypeFilter,
} from "../types/episode-source.types";

export function EpisodeSourceFilters({
	episodeInput,
	videoTypeFilter,
	videoCodecFilter,
	isFetching,
	onEpisodeChange,
	onVideoTypeChange,
	onVideoCodecChange,
}: {
	episodeInput: string;
	videoTypeFilter: VideoTypeFilter;
	videoCodecFilter: VideoCodecFilter;
	isFetching: boolean;
	onEpisodeChange: (episode: string) => void;
	onVideoTypeChange: (value: VideoTypeFilter) => void;
	onVideoCodecChange: (value: VideoCodecFilter) => void;
}) {
	const { t } = useI18n();
	return (
		<div className="grid grid-cols-3 gap-2">
			<div className="flex h-10 min-w-0 items-center gap-2 rounded-xl bg-zinc-900/65 px-3">
				<span className="shrink-0 text-xs font-medium text-zinc-500 max-sm:hidden">
					{t("torrents.episode")}
				</span>
				<input
					type="number"
					min={1}
					inputMode="numeric"
					value={episodeInput}
					onChange={(event) => onEpisodeChange(event.target.value)}
					placeholder={t("torrents.episodePlaceholder")}
					aria-label={t("torrents.episode")}
					className="min-w-0 flex-1 bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
				/>
			</div>
			<div className="relative flex h-10 min-w-0 items-center gap-2 rounded-xl bg-zinc-900/65 px-3">
				<span className="shrink-0 text-xs font-medium text-zinc-500 max-sm:hidden">
					{t("torrents.videoType")}
				</span>
				<Select
					value={videoTypeFilter}
					onValueChange={(value) => onVideoTypeChange(value as VideoTypeFilter)}
				>
					<SelectTrigger
						aria-label={t("torrents.videoType")}
						className="h-auto min-w-0 flex-1 border-0 bg-transparent p-0 text-sm text-zinc-100 shadow-none hover:bg-transparent focus:ring-0"
					>
						<SelectValue placeholder={t("torrents.videoType.all")} />
					</SelectTrigger>
					<SelectContent className="rounded-xl border-0 bg-zinc-900 text-zinc-100 shadow-2xl data-[state=closed]:zoom-out-100 data-[state=open]:zoom-in-100">
						{VIDEO_TYPE_OPTIONS.map((option) => (
							<SelectItem
								key={option.value}
								value={option.value}
								className="text-sm focus:bg-zinc-800"
							>
								{t(option.labelKey)}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</div>
			<div className="relative flex h-10 min-w-0 items-center gap-2 rounded-xl bg-zinc-900/65 px-3">
				<Select
					value={videoCodecFilter}
					onValueChange={(value) =>
						onVideoCodecChange(value as VideoCodecFilter)
					}
				>
					<SelectTrigger
						aria-label={t("torrents.videoCodec")}
						className="h-auto min-w-0 flex-1 border-0 bg-transparent p-0 text-sm text-zinc-100 shadow-none hover:bg-transparent focus:ring-0"
					>
						<SelectValue placeholder={t("torrents.videoCodec.all")} />
					</SelectTrigger>
					<SelectContent className="rounded-xl border-0 bg-zinc-900 text-zinc-100 shadow-2xl data-[state=closed]:zoom-out-100 data-[state=open]:zoom-in-100">
						{VIDEO_CODEC_OPTIONS.map((option) => (
							<SelectItem
								key={option.value}
								value={option.value}
								className="text-sm focus:bg-zinc-800"
							>
								{t(option.labelKey)}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
				{isFetching && (
					<Loader2 className="size-3.5 animate-spin text-zinc-500" />
				)}
			</div>
		</div>
	);
}
