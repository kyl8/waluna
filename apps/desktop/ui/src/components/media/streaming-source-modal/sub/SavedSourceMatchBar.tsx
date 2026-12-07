import { Button } from "@/components/ui/button";
import type { SourceMatch } from "@/server/sources";

export function SavedSourceMatchBar({
	match,
	onChange,
	onRemove,
}: {
	match: SourceMatch;
	onChange: () => void;
	onRemove: () => void;
}) {
	return (
		<div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-900 bg-zinc-950 px-3 py-2">
			<div className="min-w-0">
				<p className="truncate text-xs text-zinc-300">
					{match.sourceTitle || match.sourceAnimeId}
				</p>
			</div>

			<div className="flex gap-1.5">
				<Button
					size="xs"
					variant="ghost"
					className="rounded-md bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white"
					onClick={onChange}
				>
					Trocar
				</Button>

				<Button
					size="xs"
					variant="ghost"
					className="rounded-md text-red-200 hover:bg-red-950/40"
					onClick={onRemove}
				>
					Remover
				</Button>
			</div>
		</div>
	);
}
