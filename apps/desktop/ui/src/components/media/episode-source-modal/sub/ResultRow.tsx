import { Download, Folder, Loader2 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBytes } from "@/lib/format-utils";
import { t } from "@/lib/i18n";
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
	index = 0,
}: {
	result?: TorrentResult;
	active?: boolean;
	disabled?: boolean;
	onSelect?: () => void;
	index?: number;
	loading?: boolean;
}) {
	if (!result) {
		return (
			<div
				className="flex items-center gap-3 rounded-xl border-b border-transparent px-3 py-3.5 sm:gap-4 sm:rounded-none sm:px-4"
				aria-busy="true"
			>
				<Skeleton width={40} height={40} borderRadius={8} />
				<div className="min-w-0 flex-1 space-y-1 text-sm leading-5">
					<Skeleton width="35%" />
					<Skeleton width="82%" />
					<Skeleton width="55%" />
				</div>
				<div className="hidden gap-1.5 sm:flex">
					<Skeleton width={40} height={20} />
					<Skeleton width={56} height={20} />
				</div>
			</div>
		);
	}

	const metadata = torrentDisplayMetadata(result);
	const videoType = metadata.videoTypeId != null
		? videoTypeLabel(metadata.videoTypeId, metadata.videoType || undefined)
		: metadata.videoType;
	const videoCodec = metadata.videoCodecId != null
		? videoCodecLabel(metadata.videoCodecId, metadata.videoCodec || undefined)
		: metadata.videoCodec;
	const seeders = Number(result.seeders || 0);
	const recommended = index === 0;

	return (
		<button
			type="button"
			onClick={onSelect}
			disabled={disabled}
			className={cn(
				"group grid w-full grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 rounded-xl border-b border-transparent px-3 py-3 text-left transition-colors duration-150 last:border-b-0 sm:flex sm:gap-4 sm:rounded-none sm:px-4 sm:py-3.5",
				active ? "bg-zinc-800/80" : "hover:bg-zinc-800/50",
				disabled && !active && "cursor-not-allowed opacity-50",
			)}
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
				className="col-start-2 flex sm:hidden"
				result={result}
				videoType={videoType}
				videoCodec={videoCodec}
				resolution={metadata.resolution}
				dualAudio={metadata.dualAudio}
			/>
			<ResultTags
				className="hidden sm:flex"
				result={result}
				videoType={videoType}
				videoCodec={videoCodec}
				resolution={metadata.resolution}
				dualAudio={metadata.dualAudio}
			/>
		</button>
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
	return (
		<div
			className={cn(
				"max-w-full shrink-0 flex-wrap items-center justify-start gap-1.5 sm:max-w-[160px] sm:justify-end",
				className,
			)}
		>
			<Tag
				label={result.provider === "nekobt" ? "nekoBT" : "Nyaa"}
				colorClass={
					result.provider === "nekobt"
						? "bg-red-700 text-white"
						: "bg-zinc-700 text-zinc-200"
				}
			/>
			{videoType && (
				<Tag label={videoType} colorClass="bg-blue-700 text-white" />
			)}
			{videoCodec && (
				<Tag label={videoCodec} colorClass="bg-zinc-700 text-zinc-100" />
			)}
			{resolution && (
				<Tag
					label={resolution.toUpperCase()}
					colorClass="bg-emerald-800 text-white"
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
					colorClass="bg-purple-700 text-white"
				/>
			)}
			{result.upgradedTo && (
				<Tag
					label={t("torrents.updated")}
					colorClass="bg-emerald-700 text-white"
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
					"flex size-10 items-center justify-center rounded-lg",
					batch
						? "bg-amber-500/10 text-amber-400"
						: "bg-zinc-800 text-zinc-300",
				)}
			>
				{active ? (
					<Loader2 className="size-5 animate-spin text-zinc-100" />
				) : batch ? (
					<Folder className="size-5" />
				) : (
					<Download className="size-5" />
				)}
			</div>
			<span
				className={cn(
					"absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-zinc-900",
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
	return (
		<div className="min-w-0 flex-1 space-y-1.5">
			<div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
				<span className="truncate text-sm font-semibold leading-tight text-white sm:text-[15px]">
					{uploader}
				</span>
				{recommended && (
					<span className="inline-flex items-center rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
						{t("torrents.recommended")}
					</span>
				)}
				{!recommended && batch && (
					<span className="inline-flex items-center rounded bg-amber-600/80 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
						{t("torrents.batch")}
					</span>
				)}
			</div>
			<p
				className="line-clamp-2 text-[11px] leading-snug text-zinc-400 sm:truncate sm:text-xs sm:leading-tight"
				title={result.title}
			>
				{result.title}
			</p>
			<div className="grid grid-cols-3 gap-2 text-[11px] sm:flex sm:items-center sm:gap-1.5 sm:text-xs">
				<span
					className={cn(
						"truncate font-semibold",
						seeders > 0 ? "text-emerald-400" : "text-red-400",
					)}
				>
					{seeders} {t("torrents.seeders")}
				</span>
				<span className="truncate text-zinc-400">
					{result.sizeLabel ||
						(result.sizeBytes && result.sizeBytes > 0
							? formatBytes(result.sizeBytes)
							: "?")}
				</span>
				<span className="truncate text-zinc-500">
					{timeAgo(result.uploadedAt)}
				</span>
			</div>
		</div>
	);
}
