import { Search, X } from "lucide-react";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { useI18n } from "@/lib/i18n";

export function EpisodeSourceHeader({
	animeTitle,
	animeLogo,
	episodeNumber,
	manualQuery,
	isFetching: _isFetching,
	resultCount,
	onClose,
	onQueryChange,
}: {
	animeTitle: string;
	animeLogo?: string;
	episodeNumber: number;
	manualQuery: string;
	isFetching: boolean;
	resultCount?: number;
	onClose: () => void;
	onQueryChange: (query: string) => void;
}) {
	const { t } = useI18n();
	return (
		<div className="space-y-3">
			<div className="relative flex justify-center">
				<div className="flex min-w-0 flex-col items-center px-12 text-center">
					{animeLogo ? (
						<OptimizedImage
							src={animeLogo}
							alt={animeTitle}
							variant="logo"
							priority
							placeholder="none"
							className="h-11 w-[min(260px,54vw)] bg-transparent sm:h-14"
							imgClassName="object-contain object-center drop-shadow"
							fallback={
								<h2 className="truncate text-lg font-semibold leading-tight tracking-tight text-zinc-100 sm:text-xl">
									{animeTitle}
								</h2>
							}
						/>
					) : (
						<h2 className="truncate text-lg font-semibold leading-tight tracking-tight text-zinc-100 sm:text-xl">
							{animeTitle}
						</h2>
					)}
					<p className="mt-1 text-[11px] font-medium text-zinc-500">
						<span>
							{t("episodeModal.episodeNumber", { number: episodeNumber })}
						</span>
						{typeof resultCount === "number" && resultCount > 0 && (
							<span>
								{" · "}
								{resultCount === 1
									? t("episodeModal.torrentCountOne", { count: resultCount })
									: t("episodeModal.torrentCountOther", { count: resultCount })}
							</span>
						)}
					</p>
				</div>
				<button
					type="button"
					onClick={onClose}
					className="absolute right-0 top-0 flex size-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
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
					aria-label={t("torrents.searchPlaceholder")}
					className="h-10 w-full rounded-xl border-0 bg-zinc-900/65 pl-10 pr-4 text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors hover:bg-zinc-900 focus:bg-zinc-900 focus:outline-none focus:ring-1 focus:ring-zinc-700"
				/>
			</div>
		</div>
	);
}
