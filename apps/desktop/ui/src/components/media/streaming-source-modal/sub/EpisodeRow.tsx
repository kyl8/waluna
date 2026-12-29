import { Check, ChevronRight, Folder } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function EpisodeRow({
	number = 0,
	title,
	detail,
	fileName,
	selected,
	loading = false,
	isDirectory = false,
	onSelect,
}: {
	number?: number;
	title?: string;
	detail?: string;
	fileName?: string;
	selected?: boolean;
	isDirectory?: boolean;
	onSelect?: () => void;
	loading?: boolean;
}) {
	const { t } = useI18n();
	return (
		<button
			type="button"
			onClick={onSelect}
			disabled={loading}
			aria-busy={loading || undefined}
			aria-pressed={loading || isDirectory ? undefined : Boolean(selected)}
			title={fileName}
			className={cn(
				"group my-0.5 flex min-h-11 w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-[color,background-color] duration-150",
				"focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-white/25",
				selected ? "bg-white/[0.09]" : "hover:bg-white/[0.045]",
			)}
		>
			<span
				className={cn(
					"flex size-7 shrink-0 items-center justify-center rounded-md text-xs font-semibold transition-colors",
					selected
						? "bg-white/[0.14] text-white"
						: "bg-white/[0.05] text-zinc-500 group-hover:text-zinc-200",
				)}
			>
				{loading ? (
					<Skeleton width={28} height={28} borderRadius={6} />
				) : isDirectory ? (
					<Folder className="size-3.5" />
				) : (
					<span className="tabular-nums">{number || "-"}</span>
				)}
			</span>
			<span className="min-w-0 flex-1">
				<span className="line-clamp-1 text-[13px] font-medium leading-tight text-zinc-100">
					{loading ? (
						<Skeleton width="45%" />
					) : (
						title || t("streamingModal.episodeNumber", { number })
					)}
				</span>
				{(loading || detail) && (
					<span className="mt-0.5 block truncate text-[11px] text-zinc-500">
						{loading ? <Skeleton width="68%" /> : detail}
					</span>
				)}
			</span>
			{isDirectory && !loading && (
				<ChevronRight
					aria-hidden="true"
					className="size-4 shrink-0 text-zinc-500"
				/>
			)}
			{selected && !loading && !isDirectory && (
				<Check aria-hidden="true" className="size-3.5 shrink-0 text-zinc-200" />
			)}
		</button>
	);
}
