import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

const ProfileExperience = lazy(() =>
	import("@/features/profiles/components/profile-experience").then(
		(module) => ({
			default: module.ProfileExperience,
		}),
	),
);

export type ProfilePageTab = "overview" | "badges" | "compare";

const VALID_TABS: readonly ProfilePageTab[] = [
	"overview",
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

export const Route = createFileRoute("/profiles")({
	validateSearch: validateProfilesSearch,
	component: ProfilesPage,
});

function ProfilesPage() {
	const { tab, view } = Route.useSearch();
	return (
		<Suspense fallback={<div className="min-h-dvh bg-background" />}>
			<ProfileExperience
				mode="manage"
				initialTab={tab}
				initialView={view}
			/>
		</Suspense>
	);
}
