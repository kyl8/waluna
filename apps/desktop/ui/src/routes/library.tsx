import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { useLibraryPage } from "@/features/library/hooks/useLibraryPage";
import type {
	LibraryTab,
	ViewMode,
} from "@/features/library/types/library.types";
import {
	libraryTabValues,
	libraryViewModeValues,
} from "@/features/library/types/library.types";
import { parseEnumWithFallback } from "@/lib/search-params";

const DesktopLibraryScreen = lazy(() =>
	import("@/features/library/components/DesktopLibraryScreen").then((res) => ({
		default: res.DesktopLibraryScreen,
	})),
);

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

export const Route = createFileRoute("/library")({
	validateSearch: validateLibrarySearch,
	component: Library,
});

function Library() {
	const navigate = useNavigate({ from: Route.fullPath });
	const { tab: searchTab, view: searchViewMode, transfer } = Route.useSearch();
	const activeTab: LibraryTab = searchTab ?? "continue";
	const viewMode: ViewMode = searchViewMode ?? "grid";
	const library = useLibraryPage(activeTab);

	const handleTabChange = (tab: LibraryTab) => {
		navigate({
			search: (prev) => ({ ...prev, tab }),
			replace: true,
		});
	};

	const handleViewModeChange = (view: ViewMode) => {
		navigate({
			search: (prev) => ({ ...prev, view }),
			replace: true,
		});
	};

	const handleClearTransferParam = () => {
		if (!transfer) return;
		navigate({
			search: (prev) => ({ tab: prev.tab, view: prev.view }),
			replace: true,
		});
	};

	return (
		<Suspense fallback={<div className="min-h-dvh bg-zinc-950" />}>
			<DesktopLibraryScreen
				activeTab={activeTab}
				viewMode={viewMode}
				library={library}
				initialTransferOpen={Boolean(transfer)}
				onTransferClose={handleClearTransferParam}
				onTabChange={handleTabChange}
				onViewModeChange={handleViewModeChange}
			/>
		</Suspense>
	);
}
