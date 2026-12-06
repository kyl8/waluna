import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import {
	activateProfileFn,
	type CreateProfileInput,
	createProfileFn,
	deleteProfileFn,
	getActiveProfileFn,
	listProfileAvatarsFn,
	listProfilesFn,
	type UpdateProfileInput,
	type UserProfile,
	updateProfileFn,
} from "@/server/profiles";

const profileKeys = {
	all: ["profiles"] as const,
	active: ["profiles", "active"] as const,
	avatars: ["profiles", "avatars"] as const,
};

let lastActiveProfile: UserProfile | undefined;

function invalidateProfileScopedData(
	queryClient: ReturnType<typeof useQueryClient>,
) {
	queryClient.invalidateQueries({ queryKey: profileKeys.all });
	queryClient.invalidateQueries({ queryKey: profileKeys.active });
	queryClient.removeQueries({ queryKey: ["library"] });
	queryClient.invalidateQueries({ queryKey: ["sources"] });
}

export const profilesQueryOptions = () => ({
	queryKey: profileKeys.all,
	queryFn: () => listProfilesFn(),
	staleTime: 1000 * 20,
});

export function useProfiles() {
	return useQuery(profilesQueryOptions());
}

export function useActiveProfile() {
	const queryClient = useQueryClient();
	const query = useQuery({
		queryKey: profileKeys.active,
		queryFn: () => getActiveProfileFn(),
		initialData: () =>
			queryClient.getQueryData<UserProfile>(profileKeys.active) ??
			lastActiveProfile,
		placeholderData: (previousData) => previousData ?? lastActiveProfile,
		staleTime: 1000 * 60 * 10,
		gcTime: 1000 * 60 * 60,
	});

	useEffect(() => {
		if (query.data) lastActiveProfile = query.data;
	}, [query.data]);

	return query;
}

export function useProfileAvatars(enabled = true) {
	return useQuery({
		queryKey: profileKeys.avatars,
		queryFn: () => listProfileAvatarsFn(),
		enabled,
		staleTime: 1000 * 60 * 5,
	});
}

export function useCreateProfile() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: CreateProfileInput) =>
			createProfileFn({ data: payload }),
		onSuccess: () => invalidateProfileScopedData(queryClient),
	});
}

export function useUpdateProfile() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: UpdateProfileInput) =>
			updateProfileFn({ data: payload }),
		onSuccess: () => invalidateProfileScopedData(queryClient),
	});
}

export function useActivateProfile() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (id: string) => activateProfileFn({ data: id }),
		onSuccess: () => invalidateProfileScopedData(queryClient),
	});
}

export function useDeleteProfile() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (id: string) => deleteProfileFn({ data: id }),
		onSuccess: () => invalidateProfileScopedData(queryClient),
	});
}
