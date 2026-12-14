import { Search, X } from "lucide-react";
import { t } from "@/lib/i18n";

export function EpisodeSourceHeader({
	animeTitle,
	manualQuery,
	isFetching: _isFetching,
	onClose,
	onQueryChange,
}: {
	animeTitle: string;
	manualQuery: string;
	isFetching: boolean;
	onClose: () => void;
	onQueryChange: (query: string) => void;
}) {
	return (
		<>
			<div className="flex min-h-10 items-center justify-between gap-3">
				<div className="min-w-0">
					<h2 className="truncate text-lg font-semibold leading-tight text-white sm:text-xl">
						{animeTitle}
					</h2>
				</div>
				<button
					type="button"
					onClick={onClose}
					className="flex size-10 shrink-0 items-center justify-center rounded-full text-zinc-500 transition-colors hover:text-zinc-200 sm:size-8"
					aria-label={t("common.close")}
				>
					<X className="size-4" />
				</button>
			</div>

			<div className="relative mt-3 sm:mt-4">
				<Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-500" />
				<input
					value={manualQuery}
					onChange={(event) => onQueryChange(event.target.value)}
					placeholder="Buscar por titulo ou colar magnet"
					className="h-11 w-full rounded-xl border border-white/[0.035] bg-zinc-900/80 pl-9 pr-4 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-700 focus:outline-none"
				/>
			</div>
		</>
	);
}
