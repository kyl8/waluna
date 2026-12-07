import type { ContentViewMode } from "@/components/ui/view-mode-toggle";
import type { LibraryAnime, LibraryHistoryEntry } from "@/server/library";

export const libraryTabValues = ["favorites", "planned", "history"] as const;
export type LibraryTab = (typeof libraryTabValues)[number];
export { contentViewModeValues as libraryViewModeValues } from "@/components/ui/view-mode-toggle";
export type ViewMode = ContentViewMode;
export type HistoryCardItem = LibraryAnime | LibraryHistoryEntry;

export interface LibraryTabCopy {
	badge: string;
	title: string;
	copy: string;
	emptyTitle: string;
	emptyCopy: string;
	heroAction: string;
}
