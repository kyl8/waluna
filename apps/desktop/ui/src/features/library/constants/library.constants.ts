import { getUiLocale, t, type UiLocale } from "@/lib/i18n";
import type {
	LibraryTab,
	LibraryTabCopy,
	LibraryTabCopyKeys,
} from "../types/library.types";

export const tabCopyKeys: Record<LibraryTab, LibraryTabCopyKeys> = {
	continue: {
		badgeKey: "library.tab.continue.badge",
		titleKey: "library.tab.continue.title",
		copyKey: "library.tab.continue.copy",
		emptyTitleKey: "library.tab.continue.emptyTitle",
		emptyCopyKey: "library.tab.continue.emptyCopy",
		heroActionKey: "library.tab.continue.heroAction",
	},
	watching: {
		badgeKey: "library.tab.watching.badge",
		titleKey: "library.tab.watching.title",
		copyKey: "library.tab.watching.copy",
		emptyTitleKey: "library.tab.watching.emptyTitle",
		emptyCopyKey: "library.tab.watching.emptyCopy",
		heroActionKey: "library.tab.watching.heroAction",
	},
	planned: {
		badgeKey: "library.tab.planned.badge",
		titleKey: "library.tab.planned.title",
		copyKey: "library.tab.planned.copy",
		emptyTitleKey: "library.tab.planned.emptyTitle",
		emptyCopyKey: "library.tab.planned.emptyCopy",
		heroActionKey: "library.tab.planned.heroAction",
	},
	completed: {
		badgeKey: "library.tab.completed.badge",
		titleKey: "library.tab.completed.title",
		copyKey: "library.tab.completed.copy",
		emptyTitleKey: "library.tab.completed.emptyTitle",
		emptyCopyKey: "library.tab.completed.emptyCopy",
		heroActionKey: "library.tab.completed.heroAction",
	},
	paused: {
		badgeKey: "library.tab.paused.badge",
		titleKey: "library.tab.paused.title",
		copyKey: "library.tab.paused.copy",
		emptyTitleKey: "library.tab.paused.emptyTitle",
		emptyCopyKey: "library.tab.paused.emptyCopy",
		heroActionKey: "library.tab.paused.heroAction",
	},
	dropped: {
		badgeKey: "library.tab.dropped.badge",
		titleKey: "library.tab.dropped.title",
		copyKey: "library.tab.dropped.copy",
		emptyTitleKey: "library.tab.dropped.emptyTitle",
		emptyCopyKey: "library.tab.dropped.emptyCopy",
		heroActionKey: "library.tab.dropped.heroAction",
	},
	favorites: {
		badgeKey: "library.tab.favorites.badge",
		titleKey: "library.tab.favorites.title",
		copyKey: "library.tab.favorites.copy",
		emptyTitleKey: "library.tab.favorites.emptyTitle",
		emptyCopyKey: "library.tab.favorites.emptyCopy",
		heroActionKey: "library.tab.favorites.heroAction",
	},
	history: {
		badgeKey: "library.tab.history.badge",
		titleKey: "library.tab.history.title",
		copyKey: "library.tab.history.copy",
		emptyTitleKey: "library.tab.history.emptyTitle",
		emptyCopyKey: "library.tab.history.emptyCopy",
		heroActionKey: "library.tab.history.heroAction",
	},
};

export function getLibraryTabCopy(
	tab: LibraryTab,
	locale: UiLocale = getUiLocale(),
): LibraryTabCopy {
	const keys = tabCopyKeys[tab];
	return {
		badge: t(keys.badgeKey, undefined, locale),
		title: t(keys.titleKey, undefined, locale),
		copy: t(keys.copyKey, undefined, locale),
		emptyTitle: t(keys.emptyTitleKey, undefined, locale),
		emptyCopy: t(keys.emptyCopyKey, undefined, locale),
		heroAction: t(keys.heroActionKey, undefined, locale),
	};
}
