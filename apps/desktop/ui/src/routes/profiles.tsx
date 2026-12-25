import { createFileRoute } from "@tanstack/react-router";

export type ProfilePageTab = "overview" | "customize" | "badges" | "compare";

const VALID_TABS: readonly ProfilePageTab[] = [
	"overview",
	"customize",
	"badges",
	"compare",
];

function validateProfilesSearch(search: Record<string, unknown>): {
	tab?: ProfilePageTab;
	view?: "profile" | "switch";
} {
	const tab =
		typeof search.tab === "string" &&
		(VALID_TABS as readonly string[]).includes(search.tab)
			? (search.tab as ProfilePageTab)
			: undefined;
	const view =
		search.view === "switch" || search.view === "profile"
			? search.view
			: undefined;
	return { tab, view };
}

// Rendered persistently by KeepAliveTabs in __root.tsx for zero-remount tab switching.
export const Route = createFileRoute("/profiles")({
	validateSearch: validateProfilesSearch,
	component: ProfilesPage,
});

function ProfilesPage() {
	return null;
}
