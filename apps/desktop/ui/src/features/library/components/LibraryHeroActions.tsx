import { Link } from "@tanstack/react-router";
import { Play } from "lucide-react";
import { useI18n } from "@/lib/i18n";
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
	const { t } = useI18n();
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
					className="inline-flex h-10 max-w-full transform-gpu items-center justify-center rounded-md bg-zinc-300 px-4 text-sm font-semibold text-zinc-950 transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-zinc-200 active:scale-[0.98]"
				>
					{t("library.action.exploreCatalog")}
				</Link>
			)}
			{heroItem && heroGoesToWatch && (
				<Link
					to="/info/$id"
					params={{ id: String(heroItem.anilistId) }}
					className="inline-flex h-10 transform-gpu items-center justify-center rounded-md bg-zinc-900/85 px-4 text-sm font-semibold text-zinc-300 transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-zinc-800 hover:text-zinc-100 active:scale-[0.98]"
				>
					{t("library.action.viewDetails")}
				</Link>
			)}
			<span className="inline-flex h-8 items-center rounded-full bg-zinc-900/85 px-3 text-xs font-semibold tabular-nums text-zinc-300">
				{t(activeCount === 1 ? "library.count.one" : "library.count.many", {
					count: activeCount,
				})}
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
				className="inline-flex h-10 max-w-full transform-gpu items-center justify-center rounded-md bg-zinc-300 px-4 text-sm font-semibold text-zinc-950 transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-zinc-200 active:scale-[0.98]"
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
			className="inline-flex h-10 max-w-full transform-gpu items-center justify-center rounded-md bg-zinc-300 px-4 text-sm font-semibold text-zinc-950 transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-zinc-200 active:scale-[0.98]"
		>
			<Play className="mr-2 size-4 fill-current" />
			{heroPrimaryLabel}
		</Link>
	);
}
