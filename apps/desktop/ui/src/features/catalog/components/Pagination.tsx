import { useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { buildKnownPages } from "../utils/catalog-utils";
import { PaginationJump } from "./PaginationJump";
import { PaginationNav } from "./PaginationNav";

interface PaginationProps {
	currentPage: number;
	hasMore: boolean;
	isFetching: boolean;
	onPageChange: (page: number) => void;
}

export function Pagination({
	currentPage,
	hasMore,
	isFetching,
	onPageChange,
}: PaginationProps) {
	const { t } = useI18n();
	const [jumpValue, setJumpValue] = useState("");
	const jumpRef = useRef<HTMLInputElement>(null);
	const pages = buildKnownPages(currentPage, hasMore);

	const commit = () => {
		const nextPage = Number.parseInt(jumpValue, 10);
		if (Number.isNaN(nextPage) || nextPage < 1 || nextPage === currentPage)
			return;
		onPageChange(nextPage);
		setJumpValue("");
		jumpRef.current?.blur();
	};

	return (
		<nav
			aria-label={t("catalog.pagination.aria")}
			className="mt-12 flex flex-col items-center gap-4 pt-4"
		>
			<PaginationNav
				currentPage={currentPage}
				hasMore={hasMore}
				isFetching={isFetching}
				pages={pages}
				onPageChange={onPageChange}
			/>
			<PaginationJump
				disabled={isFetching}
				jumpRef={jumpRef}
				jumpValue={jumpValue}
				onChange={setJumpValue}
				onCommit={commit}
			/>
		</nav>
	);
}
