import { Link } from "@tanstack/react-router";
import { Play } from "lucide-react";
import { cn } from "@/lib/utils";
import type { HistoryCardItem } from "../types/library.types";

interface LibraryHeroActionsProps {
	activeCount: number;
	heroGoesToWatch: boolean;
	heroItem: HistoryCardItem | null;
	heroPrimaryLabel: string;
	heroWatchSearch?: Record<string, unknown>;
	hasCopy: boolean;
}

export function LibraryHeroActions({
	activeCount,
	heroGoesToWatch,
	heroItem,
	heroPrimaryLabel,
	heroWatchSearch,
	hasCopy,
}: LibraryHeroActionsProps) {
	return (
		<div
			className={cn(
				"flex min-h-10 flex-wrap items-center gap-2.5",
				hasCopy ? "mt-3.5 sm:mt-4" : "mt-5",
			)}
		>
			{heroItem ? (
				<HeroPrimaryLink
					heroGoesToWatch={heroGoesToWatch}
					heroItem={heroItem}
					heroPrimaryLabel={heroPrimaryLabel}
					heroWatchSearch={heroWatchSearch}
				/>
			) : (
				<Link
					to="/catalog"
					className="inline-flex h-10 max-w-full items-center justify-center rounded-md bg-zinc-100 px-4 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-200"
				>
					Explorar catálogo
				</Link>
			)}
			{heroItem && heroGoesToWatch && (
				<Link
					to="/info/$id"
					params={{ id: String(heroItem.anilistId) }}
					className="inline-flex h-10 items-center justify-center rounded-md border border-transparent bg-zinc-950 px-4 text-sm font-semibold text-zinc-500 transition hover:bg-zinc-800/50 hover:text-zinc-100"
				>
					Ver detalhes
				</Link>
			)}
			<span className="inline-flex h-8 items-center rounded-full bg-zinc-900/90 px-3 text-xs font-semibold text-zinc-300 shadow-2xl">
				{activeCount} {activeCount === 1 ? "item" : "itens"}
			</span>
		</div>
	);
}

function HeroPrimaryLink({
	heroGoesToWatch,
	heroItem,
	heroPrimaryLabel,
	heroWatchSearch,
}: Pick<
	LibraryHeroActionsProps,
	"heroGoesToWatch" | "heroItem" | "heroPrimaryLabel" | "heroWatchSearch"
> & { heroItem: HistoryCardItem }) {
	if (!heroGoesToWatch) {
		return (
			<Link
				to="/info/$id"
				params={{ id: String(heroItem.anilistId) }}
				className="inline-flex h-10 max-w-full items-center justify-center rounded-md bg-zinc-100 px-4 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-200"
			>
				{heroPrimaryLabel}
			</Link>
		);
	}

	return (
		<Link
			to="/watch/$id"
			params={{ id: String(heroItem.anilistId) }}
			search={heroWatchSearch}
			className="inline-flex h-10 max-w-full items-center justify-center rounded-md bg-zinc-100 px-4 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-200"
		>
			<Play className="mr-2 size-4 fill-current" />
			{heroPrimaryLabel}
		</Link>
	);
}
