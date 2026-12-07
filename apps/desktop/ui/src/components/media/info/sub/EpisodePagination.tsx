import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

interface EpisodePaginationProps {
	currentPage: number;
	totalPages: number;
	onPageChange: (page: number | ((prev: number) => number)) => void;
}

export function EpisodePagination({
	currentPage,
	totalPages,
	onPageChange,
}: EpisodePaginationProps) {
	if (totalPages <= 1) return null;

	return (
		<div className="flex justify-center items-center gap-4 mt-6 pt-4 border-t border-border">
			<Button
				variant="ghost"
				size="icon"
				onClick={() => onPageChange((page) => Math.max(1, page - 1))}
				disabled={currentPage === 1}
			>
				<ChevronLeft size={18} />
			</Button>
			<span className="text-xs font-bold text-muted-foreground uppercase">
				Page <span className="text-foreground">{currentPage}</span> of{" "}
				{totalPages}
			</span>
			<Button
				variant="ghost"
				size="icon"
				onClick={() => onPageChange((page) => Math.min(totalPages, page + 1))}
				disabled={currentPage === totalPages}
			>
				<ChevronRight size={18} />
			</Button>
		</div>
	);
}
