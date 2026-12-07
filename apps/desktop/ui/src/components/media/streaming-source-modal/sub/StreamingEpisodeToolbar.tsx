import { ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SourceMatch } from "@/server/sources";
import { SavedSourceMatchBar } from "./SavedSourceMatchBar";

export function StreamingEpisodeToolbar({
	folderCount,
	episodeCount,
	savedMatch,
	onChangeMatch,
	onRemoveMatch,
}: {
	folderCount: number;
	episodeCount: number;
	savedMatch?: SourceMatch | null;
	onChangeMatch: () => void;
	onRemoveMatch: () => void;
}) {
	return (
		<div className="flex flex-col gap-2 px-1 pb-2">
			{(folderCount > 0 || episodeCount > 0) && (
				<p className="text-xs font-medium text-zinc-400">
					{[
						folderCount > 0
							? `${folderCount} ${folderCount === 1 ? "pasta" : "pastas"}`
							: null,
						episodeCount > 0
							? `${episodeCount} ${episodeCount === 1 ? "episódio" : "episódios"}`
							: null,
					]
						.filter(Boolean)
						.join(" · ")}
				</p>
			)}

			{savedMatch && (
				<SavedSourceMatchBar
					match={savedMatch}
					onChange={onChangeMatch}
					onRemove={onRemoveMatch}
				/>
			)}
		</div>
	);
}

export function DirectoryBackButton({
	title,
	onClick,
}: {
	title: string;
	onClick: () => void;
}) {
	return (
		<div className="mb-2 flex shrink-0 items-center gap-2 px-1">
			<Button
				type="button"
				variant="ghost"
				size="sm"
				onClick={onClick}
				className="h-8 shrink-0 gap-1.5 rounded-lg bg-zinc-900 px-2.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
			>
				<ChevronLeft aria-hidden="true" className="size-3.5" />
				Pastas
			</Button>
			<span className="min-w-0 truncate text-sm text-zinc-300" title={title}>
				{title}
			</span>
		</div>
	);
}
