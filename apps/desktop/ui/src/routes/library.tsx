import { createFileRoute } from "@tanstack/react-router";
import type {
	LibraryTab,
	ViewMode,
} from "@/features/library/types/library.types";
import {
	libraryTabValues,
	libraryViewModeValues,
} from "@/features/library/types/library.types";
import { parseEnumWithFallback } from "@/lib/search-params";

function validateLibrarySearch(search: Record<string, unknown>): {
	tab?: LibraryTab;
	view?: ViewMode;
	transfer?: boolean;
} {
	const rawTransfer = search.transfer;
	const transfer =
		rawTransfer === true || rawTransfer === "1" || rawTransfer === 1
			? true
			: undefined;
	return {
		tab: parseEnumWithFallback(search.tab, libraryTabValues, "continue"),
		view: parseEnumWithFallback(search.view, libraryViewModeValues, "grid"),
		transfer,
	};
}

// Rendered persistently by KeepAliveTabs in __root.tsx for zero-remount tab switching.
export const Route = createFileRoute("/library")({
	validateSearch: validateLibrarySearch,
	component: Library,
});

function Library() {
	return null;
}
