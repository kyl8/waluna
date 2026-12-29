import type { ContentViewMode } from "@/components/ui/view-mode-toggle";
import type { TranslationKey } from "@/lib/i18n";
import type {
	LibraryAnime,
	LibraryHistoryEntry,
	LibrarySort,
} from "@/server/library";

export const libraryTabValues = [
	"continue",
	"watching",
	"planned",
	"completed",
	"paused",
	"dropped",
	"favorites",
	"history",
] as const;

export type LibraryTab = (typeof libraryTabValues)[number];
export type LibrarySortOption = LibrarySort;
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

export interface LibraryTabCopyKeys {
	badgeKey: TranslationKey;
	titleKey: TranslationKey;
	copyKey: TranslationKey;
	emptyTitleKey: TranslationKey;
	emptyCopyKey: TranslationKey;
	heroActionKey: TranslationKey;
}
