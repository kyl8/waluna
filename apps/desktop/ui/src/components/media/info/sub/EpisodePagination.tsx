import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";

interface EpisodePaginationProps {
	currentPage: number;
	totalPages: number;
	onPageChange: (page: number | ((prev: number) => number)) => void;
}

function visiblePages(current: number, total: number): Array<number | "ellipsis"> {
	if (total <= 7) {
		return Array.from({ length: total }, (_, idx) => idx + 1);
	}
	const items: Array<number | "ellipsis"> = [1];
	const start = Math.max(2, current - 1);
	const end = Math.min(total - 1, current + 1);
	if (start > 2) items.push("ellipsis");
	for (let p = start; p <= end; p++) items.push(p);
	if (end < total - 1) items.push("ellipsis");
	items.push(total);
	return items;
}

export function EpisodePagination({
	currentPage,
	totalPages,
	onPageChange,
}: EpisodePaginationProps) {
	const { t } = useI18n();
	if (totalPages <= 1) return null;

	const pages = visiblePages(currentPage, totalPages);

	return (
		<nav
			aria-label={t("info.pageOf", { current: currentPage, total: totalPages })}
			className="waluna-overlay-font mt-6 flex flex-wrap items-center justify-center gap-2 pt-4"
		>
			<Button
				variant="ghost"
				size="icon"
				aria-label={t("common.previous")}
				title={t("common.previous")}
				onClick={() => onPageChange((page) => Math.max(1, page - 1))}
				disabled={currentPage === 1}
				className="rounded-xl text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
			>
				<ChevronLeft size={18} />
			</Button>

			<div className="flex flex-wrap items-center justify-center gap-1">
				{pages.map((entry, idx) =>
					entry === "ellipsis" ? (
						<span
							key={`ellipsis-${idx === 1 ? "start" : "end"}`}
							className="px-2 text-xs font-medium text-zinc-500"
						>
							...
						</span>
					) : (
						<Button
							key={entry}
							type="button"
							variant={entry === currentPage ? "default" : "ghost"}
							size="sm"
							onClick={() => onPageChange(entry)}
							aria-current={entry === currentPage ? "page" : undefined}
							className={`h-8 min-w-8 rounded-xl px-2.5 text-xs font-semibold tabular-nums ${
								entry === currentPage
									? "bg-zinc-200 text-zinc-950 hover:bg-zinc-100"
									: "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
							}`}
						>
							{entry}
						</Button>
					),
				)}
			</div>

			<Button
				variant="ghost"
				size="icon"
				aria-label={t("common.next")}
				title={t("common.next")}
				onClick={() => onPageChange((page) => Math.min(totalPages, page + 1))}
				disabled={currentPage === totalPages}
				className="rounded-xl text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
			>
				<ChevronRight size={18} />
			</Button>
		</nav>
	);
}
