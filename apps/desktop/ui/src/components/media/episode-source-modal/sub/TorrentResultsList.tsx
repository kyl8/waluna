import { Search } from "lucide-react";
import { t } from "@/lib/i18n";
import type { TorrentResult } from "../types/episode-source.types";
import { ResultRow } from "./ResultRow";

const LOADING_ROWS = Array.from({ length: 5 }, (_, index) => index);

export function TorrentResultsList({
	isLoading,
	results,
	startingTitle,
	disabled,
	onClearFilters,
	onSelect,
}: {
	isLoading: boolean;
	results: TorrentResult[];
	startingTitle: string | null;
	disabled: boolean;
	onClearFilters: () => void;
	onSelect: (result: TorrentResult) => void;
}) {
	if (isLoading) {
		return (
			<div className="space-y-1 px-2 py-1 sm:space-y-0 sm:px-0 sm:py-0">
				{LOADING_ROWS.map((slot) => (
					<ResultRow key={slot} loading />
				))}
			</div>
		);
	}

	if (results.length === 0) {
		return (
			<div className="flex min-h-[300px] flex-col items-center justify-center gap-2 text-center px-6">
				<Search className="size-10 text-zinc-700" />
				<p className="text-sm font-semibold text-zinc-300">
					{t("torrents.noneFound")}
				</p>
				<p className="text-xs text-zinc-600">{t("torrents.noneFoundHint")}</p>
				<button
					type="button"
					onClick={onClearFilters}
					className="mt-2 text-xs font-semibold text-zinc-100 hover:text-white transition-colors"
				>
					{t("common.clearFilters")}
				</button>
			</div>
		);
	}

	return (
		<div className="space-y-1 px-2 py-1 sm:space-y-0 sm:px-0 sm:py-0">
			{results.map((result, index) => (
				<ResultRow
					key={`${result.provider}-${result.id || result.infohash || index}`}
					result={result}
					active={startingTitle === result.title}
					disabled={disabled}
					onSelect={() => onSelect(result)}
					index={index}
				/>
			))}
		</div>
	);
}
