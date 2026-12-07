import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

const ProfileExperience = lazy(() =>
	import("@/features/profiles/components/profile-experience").then(
		(module) => ({
			default: module.ProfileExperience,
		}),
	),
);

export const Route = createFileRoute("/profiles")({ component: ProfilesPage });

function ProfilesPage() {
	return (
		<Suspense fallback={<div className="min-h-dvh bg-background" />}>
			<ProfileExperience mode="manage" />
		</Suspense>
	);
}
