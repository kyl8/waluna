import { Search } from "lucide-react";
import { useI18n } from "@/lib/i18n";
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
	onDownload,
}: {
	isLoading: boolean;
	results: TorrentResult[];
	startingTitle: string | null;
	disabled: boolean;
	onClearFilters: () => void;
	onSelect: (result: TorrentResult) => void;
	onDownload?: (result: TorrentResult) => void;
}) {
	const { t } = useI18n();
	if (isLoading) {
		return (
			<div className="divide-y divide-white/[0.04]">
				{LOADING_ROWS.map((slot) => (
					<ResultRow key={slot} loading />
				))}
			</div>
		);
	}

	if (results.length === 0) {
		return (
			<div className="flex min-h-[280px] flex-col items-center justify-center gap-2 px-6 text-center">
				<Search className="size-9 text-zinc-700" />
				<p className="text-sm font-semibold text-zinc-300">
					{t("torrents.noneFound")}
				</p>
				<p className="text-xs text-zinc-500">{t("torrents.noneFoundHint")}</p>
				<button
					type="button"
					onClick={onClearFilters}
					className="mt-2 rounded-lg px-3 py-1.5 text-xs font-semibold text-zinc-100 transition-colors hover:bg-zinc-900 hover:text-white"
				>
					{t("common.clearFilters")}
				</button>
			</div>
		);
	}

	return (
		<div className="divide-y divide-white/[0.04]">
			{results.map((result, index) => (
				<ResultRow
					key={`${result.provider}-${result.id || result.infohash || index}`}
					result={result}
					active={startingTitle === result.title}
					disabled={disabled}
					onSelect={() => onSelect(result)}
					onDownload={onDownload ? () => onDownload(result) : undefined}
					index={index}
				/>
			))}
		</div>
	);
}
