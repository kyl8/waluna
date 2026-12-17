import { Search, X } from "lucide-react";
import { t } from "@/lib/i18n";

export function EpisodeSourceHeader({
	animeTitle,
	manualQuery,
	isFetching: _isFetching,
	resultCount,
	onClose,
	onQueryChange,
}: {
	animeTitle: string;
	manualQuery: string;
	isFetching: boolean;
	resultCount?: number;
	onClose: () => void;
	onQueryChange: (query: string) => void;
}) {
	return (
		<div className="space-y-3">
			<div className="flex min-h-9 items-center justify-between gap-3">
				<div className="flex min-w-0 items-baseline gap-2.5">
					<h2 className="truncate text-lg font-semibold leading-tight tracking-tight text-zinc-100 sm:text-xl">
						{animeTitle}
					</h2>
					{typeof resultCount === "number" && resultCount > 0 && (
						<span className="shrink-0 text-xs tabular-nums text-zinc-500">
							{resultCount} {resultCount === 1 ? "torrent" : "torrents"}
						</span>
					)}
				</div>
				<button
					type="button"
					onClick={onClose}
					className="flex size-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
					aria-label={t("common.close")}
				>
					<X className="size-4" />
				</button>
			</div>

			<div className="relative">
				<Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-zinc-500" />
				<input
					value={manualQuery}
					onChange={(event) => onQueryChange(event.target.value)}
					placeholder={t("torrents.searchPlaceholder")}
					className="h-10 w-full rounded-xl border-0 bg-zinc-900/65 pl-10 pr-4 text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors hover:bg-zinc-900 focus:bg-zinc-900 focus:outline-none focus:ring-1 focus:ring-zinc-700"
				/>
			</div>
		</div>
	);
}
