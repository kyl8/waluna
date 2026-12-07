import { Check, ChevronRight, Folder } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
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
	return (
		<button
			type="button"
			onClick={onSelect}
			disabled={loading}
			aria-busy={loading || undefined}
			aria-pressed={loading || isDirectory ? undefined : Boolean(selected)}
			title={fileName}
			className={cn(
				"group my-0.5 flex min-h-14 w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors",
				"focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-zinc-500",
				selected ? "bg-zinc-800/80" : "hover:bg-zinc-800/50",
			)}
		>
			<span
				className={cn(
					"flex size-9 shrink-0 items-center justify-center rounded-lg text-xs font-bold",
					selected
						? "bg-zinc-700 text-white"
						: "bg-zinc-900 text-zinc-500 group-hover:text-zinc-300",
				)}
			>
				{loading ? (
					<Skeleton width={36} height={36} borderRadius={8} />
				) : isDirectory ? (
					<Folder className="size-4" />
				) : (
					<span className="tabular-nums">{number || "—"}</span>
				)}
			</span>
			<span className="min-w-0 flex-1">
				<span className="line-clamp-1 text-sm font-semibold leading-tight text-white">
					{loading ? <Skeleton width="45%" /> : title || `Episódio ${number}`}
				</span>
				{(loading || detail) && (
					<span className="mt-0.5 block truncate text-xs text-zinc-400">
						{loading ? <Skeleton width="68%" /> : detail}
					</span>
				)}
			</span>
			{isDirectory && !loading && (
				<ChevronRight
					aria-hidden="true"
					className="size-4 shrink-0 text-zinc-400"
				/>
			)}
			{selected && !loading && !isDirectory && (
				<Check aria-hidden="true" className="size-4 shrink-0 text-zinc-200" />
			)}
		</button>
	);
}
