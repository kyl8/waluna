import { Download, Folder, Loader2, Play } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBytes } from "@/lib/format-utils";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
	videoCodecLabel,
	videoTypeLabel,
} from "../constants/episode-source.constants";
import type { TorrentResult } from "../types/episode-source.types";
import { timeAgo, torrentDisplayMetadata } from "../utils/torrent-result-utils";
import { Tag } from "./Tag";

export function ResultRow({
	result,
	active = false,
	disabled = false,
	onSelect,
	onDownload,
	index = 0,
}: {
	result?: TorrentResult;
	active?: boolean;
	disabled?: boolean;
	onSelect?: () => void;
	onDownload?: () => void;
	index?: number;
	loading?: boolean;
}) {
	const { t, locale } = useI18n();
	if (!result) {
		return (
			<div
				className="flex items-center gap-4 px-5 py-3.5"
				aria-busy="true"
			>
				<Skeleton width={40} height={40} borderRadius={10} />
				<div className="min-w-0 flex-1 space-y-1.5 text-sm leading-5">
					<Skeleton width="28%" />
					<Skeleton width="76%" />
					<Skeleton width="42%" />
				</div>
				<div className="hidden gap-1.5 sm:flex">
					<Skeleton width={52} height={22} borderRadius={6} />
					<Skeleton width={64} height={22} borderRadius={6} />
				</div>
			</div>
		);
	}

	const metadata = torrentDisplayMetadata(result);
	const videoType =
		metadata.videoTypeId != null
			? videoTypeLabel(
					metadata.videoTypeId,
					metadata.videoType || undefined,
					locale,
				)
			: metadata.videoType;
	const videoCodec =
		metadata.videoCodecId != null
			? videoCodecLabel(
					metadata.videoCodecId,
					metadata.videoCodec || undefined,
					locale,
				)
			: metadata.videoCodec;
	const seeders = Number(result.seeders || 0);
	const recommended = index === 0;

	return (
		<div
			className={cn(
				"group flex items-center gap-3 px-4 py-3 transition-colors duration-150 sm:gap-4 sm:px-6 sm:py-3.5",
				active ? "bg-zinc-900/90" : "hover:bg-zinc-900/55",
				disabled && !active && "opacity-55",
			)}
		>
			<button
				type="button"
				onClick={onSelect}
				disabled={disabled}
				className="flex min-w-0 flex-1 items-center gap-3.5 text-left focus-visible:outline-none disabled:cursor-not-allowed sm:gap-4"
			>
				<ResultIcon
					active={active}
					batch={metadata.batch}
					hasSeeders={seeders > 0}
				/>
				<ResultBody
					result={result}
					uploader={metadata.uploader}
					seeders={seeders}
					recommended={recommended}
					batch={metadata.batch}
				/>
				<ResultTags
					className="hidden md:flex"
					result={result}
					videoType={videoType}
					videoCodec={videoCodec}
					resolution={metadata.resolution}
					dualAudio={metadata.dualAudio}
				/>
			</button>

			{onDownload && (
				<button
					type="button"
					disabled={disabled}
					onClick={(event) => {
						event.stopPropagation();
						onDownload();
					}}
					title={
						metadata.batch
							? t("episodeModal.result.chooseFilesToDownload")
							: t("episodeModal.result.downloadTorrent")
					}
					aria-label={t("episodeModal.result.downloadAria", {
						title: result.title,
					})}
					className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-zinc-900/80 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-50"
				>
					<Download className="size-3.5" aria-hidden="true" />
				</button>
			)}
		</div>
	);
}

function ResultTags({
	className,
	result,
	videoType,
	videoCodec,
	resolution,
	dualAudio,
}: {
	className?: string;
	result: TorrentResult;
	videoType: string | null;
	videoCodec: string | null;
	resolution: string | null;
	dualAudio: boolean;
}) {
	const { t } = useI18n();
	return (
		<div
			className={cn(
				"shrink-0 flex-wrap items-center justify-end gap-1.5 lg:max-w-[270px]",
				className,
			)}
		>
			<Tag
				label={result.provider === "nekobt" ? "nekoBT" : "Nyaa"}
				colorClass={
					result.provider === "nekobt"
						? "bg-red-700/90 text-white"
						: "bg-zinc-800 text-zinc-200"
				}
			/>
			{videoType && (
				<Tag label={videoType} colorClass="bg-blue-700/90 text-white" />
			)}
			{videoCodec && (
				<Tag label={videoCodec} colorClass="bg-zinc-800 text-zinc-200" />
			)}
			{resolution && (
				<Tag
					label={resolution.toUpperCase()}
					colorClass="bg-emerald-800/90 text-white"
				/>
			)}
			{dualAudio && (
				<Tag
					label={t("torrents.dualAudio")}
					colorClass="bg-amber-500 text-black"
				/>
			)}
			{result.quality.hardsub === true && (
				<Tag
					label={t("torrents.hardSub")}
					colorClass="bg-purple-700/90 text-white"
				/>
			)}
			{result.upgradedTo && (
				<Tag
					label={t("torrents.updated")}
					colorClass="bg-emerald-700/90 text-white"
				/>
			)}
		</div>
	);
}

function ResultIcon({
	active,
	batch,
	hasSeeders,
}: {
	active: boolean;
	batch: boolean;
	hasSeeders: boolean;
}) {
	return (
		<div className="relative shrink-0">
			<div
				className={cn(
					"flex size-10 items-center justify-center rounded-xl transition-colors",
					batch
						? "bg-amber-500/10 text-amber-400"
						: "bg-zinc-900 text-zinc-300 group-hover:bg-zinc-800 group-hover:text-zinc-100",
				)}
			>
				{active ? (
					<Loader2 className="size-4 animate-spin text-zinc-100" />
				) : batch ? (
					<Folder className="size-4" />
				) : (
					<Play className="size-4" />
				)}
			</div>
			<span
				className={cn(
					"absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-zinc-950",
					hasSeeders ? "bg-emerald-500" : "bg-zinc-600",
				)}
			/>
		</div>
	);
}

function ResultBody({
	result,
	uploader,
	seeders,
	recommended,
	batch,
}: {
	result: TorrentResult;
	uploader: string;
	seeders: number;
	recommended: boolean;
	batch: boolean;
}) {
	const { t, locale } = useI18n();
	return (
		<div className="min-w-0 flex-1 space-y-1">
			<div className="flex min-w-0 flex-wrap items-center gap-2">
				<span className="truncate text-sm font-semibold leading-tight text-zinc-100">
					{uploader}
				</span>
				{recommended && (
					<span className="inline-flex items-center rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-emerald-300">
						{t("torrents.recommended")}
					</span>
				)}
				{batch && (
					<span className="inline-flex items-center rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-amber-300">
						{t("torrents.batch")}
					</span>
				)}
			</div>
			<p
				className="truncate text-xs leading-snug text-zinc-400"
				title={result.title}
			>
				{result.title}
			</p>
			<div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] tabular-nums sm:text-xs">
				<span
					className={cn(
						"font-semibold",
						seeders > 0 ? "text-emerald-400" : "text-zinc-500",
					)}
				>
					{seeders} {t("torrents.seeders")}
				</span>
				<span className="text-zinc-600">·</span>
				<span className="text-zinc-400">
					{result.sizeLabel ||
						(result.sizeBytes && result.sizeBytes > 0
							? formatBytes(result.sizeBytes)
							: "?")}
				</span>
				<span className="text-zinc-600">·</span>
				<span className="text-zinc-500">
					{timeAgo(result.uploadedAt, locale)}
				</span>
			</div>
		</div>
	);
}
