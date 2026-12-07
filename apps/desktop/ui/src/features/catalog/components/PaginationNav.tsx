import { ChevronLeft, ChevronRight, ChevronsLeft } from "lucide-react";
import { NavBtn } from "./NavBtn";
import { PageBubble } from "./PageBubble";

interface PaginationNavProps {
	currentPage: number;
	hasMore: boolean;
	isFetching: boolean;
	pages: (number | "...")[];
	onPageChange: (page: number) => void;
}

export function PaginationNav({
	currentPage,
	hasMore,
	isFetching,
	pages,
	onPageChange,
}: PaginationNavProps) {
	return (
		<div className="flex flex-wrap items-center justify-center gap-1.5">
			<NavBtn
				onClick={() => onPageChange(1)}
				disabled={currentPage === 1 || isFetching}
				label="Primeira página"
			>
				<ChevronsLeft className="size-4" />
			</NavBtn>
			<NavBtn
				onClick={() => onPageChange(currentPage - 1)}
				disabled={currentPage === 1 || isFetching}
				label="Página anterior"
			>
				<ChevronLeft className="size-4" />
				<span className="hidden text-xs font-semibold sm:inline">Anterior</span>
			</NavBtn>
			<div className="flex items-center gap-1">
				{pages.map((page) =>
					page === "..." ? (
						<span
							key={`ellipsis-${currentPage}`}
							className="w-7 select-none text-center text-sm text-zinc-600"
						>
							...
						</span>
					) : (
						<PageBubble
							key={page}
							page={page}
							active={page === currentPage}
							disabled={isFetching}
							onPageChange={onPageChange}
						/>
					),
				)}
			</div>
			<NavBtn
				onClick={() => onPageChange(currentPage + 1)}
				disabled={!hasMore || isFetching}
				label="Próxima página"
			>
				<span className="hidden text-xs font-semibold sm:inline">Próxima</span>
				<ChevronRight className="size-4" />
			</NavBtn>
		</div>
	);
}
