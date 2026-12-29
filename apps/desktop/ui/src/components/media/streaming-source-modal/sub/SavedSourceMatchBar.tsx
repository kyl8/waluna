import { useI18n } from "@/lib/i18n";
import type { SourceMatch } from "@/server/sources";

export function SavedSourceMatchBar({
	match,
	summary,
	onChange,
	onRemove,
}: {
	match: SourceMatch;
	summary?: string;
	onChange: () => void;
	onRemove: () => void;
}) {
	const { t } = useI18n();
	return (
		<div className="flex h-9 items-center justify-between gap-2 rounded-lg bg-white/[0.04] px-3">
			<div className="flex min-w-0 items-center gap-2">
				<p className="truncate text-xs font-medium text-zinc-200">
					{match.sourceTitle || match.sourceAnimeId}
				</p>
				{summary && (
					<span className="shrink-0 text-[11px] tabular-nums text-zinc-500">
						{summary}
					</span>
				)}
			</div>

			<div className="flex shrink-0 items-center gap-1">
				<button
					type="button"
					className="rounded-md px-2 py-1 text-[11px] font-medium text-zinc-300 transition-[color,background-color] duration-150 hover:bg-white/[0.08] hover:text-white"
					onClick={onChange}
				>
					{t("streamingModal.match.change")}
				</button>

				<button
					type="button"
					className="rounded-md px-2 py-1 text-[11px] font-medium text-zinc-500 transition-[color,background-color] duration-150 hover:bg-red-500/15 hover:text-red-300"
					onClick={onRemove}
				>
					{t("common.remove")}
				</button>
			</div>
		</div>
	);
}
