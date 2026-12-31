import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { type WalunaSocketMessage, walunaSocket } from "@/lib/waluna-socket";
import {
	activateProfileFn,
	addProfileCollectionItemFn,
	type AnilistSyncStatus,
	type ConnectAnilistAuthInput,
	clearProfilePinFn,
	compareProfilesFn,
	connectProfileAnilistAuthFn,
	type CreateProfileInput,
	createProfileCollectionFn,
	createProfileFn,
	deleteProfileAnilistSyncFn,
	deleteProfileCollectionFn,
	deleteProfileFn,
	deleteProfileReviewFn,
	disconnectProfileAnilistAuthFn,
	getActiveProfileFn,
	getProfileAnilistSyncFn,
	getProfilePacksStatusFn,
	getProfileStatsFn,
	getProfileTimelineFn,
	listProfileAnilistConflictsFn,
	listProfileAvatarsFn,
	listProfileBannersFn,
	listProfileCollectionsFn,
	listProfileReviewsFn,
	listProfilesFn,
	type PackSyncProgress,
	type ProfilePacksStatusResponse,
	removeProfileCollectionItemFn,
	reorderProfileCollectionItemsFn,
	type ResolveConflictsInput,
	resolveProfileAnilistConflictsFn,
	runProfileAnilistSyncFn,
	saveAnilistClientIdFn,
	setProfilePinFn,
	triggerProfilePacksSyncFn,
	type UpdateProfileInput,
	type UpsertAnilistSyncInput,
	type UserProfile,
	updateProfileCollectionFn,
	updateProfileFn,
	uploadProfileMediaFn,
	upsertProfileAnilistSyncFn,
	upsertProfileReviewFn,
	verifyProfilePinFn,
} from "@/server/profiles";

export const profileKeys = {
	all: ["profiles"] as const,
	active: ["profiles", "active"] as const,
	avatars: ["profiles", "avatars"] as const,
	banners: ["profiles", "banners"] as const,
	packsStatus: ["profiles", "packs-status"] as const,
	stats: (id: string) => ["profiles", id, "stats"] as const,
	timeline: (id: string, date?: string) =>
		["profiles", id, "timeline", date ?? "all"] as const,
	reviews: (id: string) => ["profiles", id, "reviews"] as const,
	collections: (id: string) => ["profiles", id, "collections"] as const,
	compare: (a: string, b: string) => ["profiles", "compare", a, b] as const,
	anilistSync: (id: string) => ["profiles", id, "anilist-sync"] as const,
};

type GlobalWithActiveProfile = typeof globalThis & {
	__WALUNA_LAST_ACTIVE_PROFILE__?: UserProfile;
};

const globalProfileStore = globalThis as GlobalWithActiveProfile;

function getLastActiveProfile(): UserProfile | undefined {
	return globalProfileStore.__WALUNA_LAST_ACTIVE_PROFILE__;
}

function setLastActiveProfile(profile: UserProfile | undefined) {
	globalProfileStore.__WALUNA_LAST_ACTIVE_PROFILE__ = profile;
}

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
	return useQuery({
		...profilesQueryOptions(),
		placeholderData: (previousData) => previousData,
	});
}

export function useActiveProfile() {
	const queryClient = useQueryClient();
	const query = useQuery({
		queryKey: profileKeys.active,
		queryFn: () => getActiveProfileFn(),
		initialData: () =>
			queryClient.getQueryData<UserProfile>(profileKeys.active) ??
			getLastActiveProfile(),
		placeholderData: (previousData) => previousData ?? getLastActiveProfile(),
		staleTime: 1000 * 60 * 10,
		gcTime: 1000 * 60 * 60,
	});

	useEffect(() => {
		if (query.data) setLastActiveProfile(query.data);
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

export function useProfileBanners(enabled = true) {
	return useQuery({
		queryKey: profileKeys.banners,
		queryFn: () => listProfileBannersFn(),
		enabled,
		staleTime: 1000 * 60 * 5,
	});
}

export function useProfilePackSyncStatus(enabled = true) {
	const queryClient = useQueryClient();

	useEffect(() => {
		if (!enabled) return;
		let lastInvalidateAt = 0;
		return walunaSocket.onType(
			"profile.pack_sync",
			(msg: WalunaSocketMessage) => {
				const incoming = (msg.payload ?? null) as PackSyncProgress | null;
				if (!incoming?.pluginId) return;

				queryClient.setQueryData<ProfilePacksStatusResponse>(
					profileKeys.packsStatus,
					(prev) => {
						const existing = prev?.data ?? [];
						const idx = existing.findIndex(
							(item) => item.pluginId === incoming.pluginId,
						);
						const next =
							idx >= 0
								? existing.map((item, i) => (i === idx ? incoming : item))
								: [...existing, incoming];
						return { ok: true, data: next };
					},
				);

				const now = Date.now();
				const shouldRefresh =
					incoming.status === "done" ||
					(incoming.status === "running" && now - lastInvalidateAt > 1400);
				if (shouldRefresh) {
					lastInvalidateAt = now;
					if (incoming.pluginId === "cr_avatars") {
						queryClient.invalidateQueries({ queryKey: profileKeys.avatars });
					} else if (incoming.pluginId === "cr_banners") {
						queryClient.invalidateQueries({ queryKey: profileKeys.banners });
					}
				}
			},
		);
	}, [enabled, queryClient]);

	return useQuery({
		queryKey: profileKeys.packsStatus,
		queryFn: () => getProfilePacksStatusFn(),
		enabled,
		staleTime: 1000 * 10,
	});
}

export function useTriggerProfilePackSync() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: { pluginId?: string; retryFailed?: boolean }) =>
			triggerProfilePacksSyncFn({ data: payload }),
		onSuccess: (res) => {
			queryClient.setQueryData(profileKeys.packsStatus, res);
		},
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
		onSuccess: (updated) => {
			queryClient.setQueryData(profileKeys.active, (prev?: UserProfile) =>
				prev && prev.id === updated.id ? updated : prev,
			);
			queryClient.invalidateQueries({ queryKey: profileKeys.all });
		},
	});
}

export function useActivateProfile() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (id: string) => activateProfileFn({ data: id }),
		onSuccess: (activated) => {
			setLastActiveProfile(activated);
			queryClient.setQueryData(profileKeys.active, activated);
			invalidateProfileScopedData(queryClient);
		},
	});
}

export function useDeleteProfile() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (id: string) => deleteProfileFn({ data: id }),
		onSuccess: () => invalidateProfileScopedData(queryClient),
	});
}

// --- PIN & Media Upload ---

export function useSetProfilePin() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: { id: string; pin: string; currentPin?: string }) =>
			setProfilePinFn({ data: payload }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: profileKeys.all });
			queryClient.invalidateQueries({ queryKey: profileKeys.active });
		},
	});
}

export function useClearProfilePin() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: { id: string; currentPin?: string }) =>
			clearProfilePinFn({ data: payload }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: profileKeys.all });
			queryClient.invalidateQueries({ queryKey: profileKeys.active });
		},
	});
}

export function useVerifyProfilePin() {
	return useMutation({
		mutationFn: (payload: { id: string; pin: string }) =>
			verifyProfilePinFn({ data: payload }),
	});
}

export function useUploadProfileMedia() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: {
			id: string;
			kind: "avatar" | "banner";
			dataBase64?: string;
			url?: string;
		}) => uploadProfileMediaFn({ data: payload }),
		onSuccess: (updated) => {
			queryClient.setQueryData(profileKeys.active, (prev?: UserProfile) =>
				prev && prev.id === updated.id ? updated : prev,
			);
			queryClient.invalidateQueries({ queryKey: profileKeys.all });
		},
	});
}

// --- Stats, Timeline, Reviews, Collections, Compare ---

export function useProfileStats(profileId?: string) {
	return useQuery({
		queryKey: profileKeys.stats(profileId || ""),
		queryFn: () => getProfileStatsFn({ data: profileId || "" }),
		enabled: Boolean(profileId),
		staleTime: 1000 * 15,
		gcTime: 1000 * 60 * 30,
	});
}

export function useProfileTimeline(
	profileId?: string,
	date?: string,
	limit = 80,
) {
	return useQuery({
		queryKey: profileKeys.timeline(profileId || "", date),
		queryFn: () =>
			getProfileTimelineFn({ data: { id: profileId || "", date, limit } }),
		enabled: Boolean(profileId),
		staleTime: 1000 * 15,
		gcTime: 1000 * 60 * 30,
	});
}

export function useProfileReviews(profileId?: string) {
	return useQuery({
		queryKey: profileKeys.reviews(profileId || ""),
		queryFn: () => listProfileReviewsFn({ data: profileId || "" }),
		enabled: Boolean(profileId),
		staleTime: 1000 * 30,
	});
}

export function useUpsertProfileReview(profileId?: string) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: {
			animeId: string;
			score: number;
			note: string;
			title?: string;
			coverUrl?: string;
		}) =>
			upsertProfileReviewFn({
				data: { profileId: profileId || "", ...payload },
			}),
		onSuccess: () => {
			if (!profileId) return;
			queryClient.invalidateQueries({
				queryKey: profileKeys.reviews(profileId),
			});
			queryClient.invalidateQueries({ queryKey: profileKeys.stats(profileId) });
			queryClient.invalidateQueries({
				queryKey: ["profiles", profileId, "timeline"],
			});
			queryClient.invalidateQueries({ queryKey: ["library"] });
		},
	});
}

export function useDeleteProfileReview(profileId?: string) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (animeId: string) =>
			deleteProfileReviewFn({
				data: { profileId: profileId || "", animeId },
			}),
		onSuccess: () => {
			if (!profileId) return;
			queryClient.invalidateQueries({
				queryKey: profileKeys.reviews(profileId),
			});
			queryClient.invalidateQueries({ queryKey: profileKeys.stats(profileId) });
			queryClient.invalidateQueries({
				queryKey: ["profiles", profileId, "timeline"],
			});
		},
	});
}

export function useProfileCollections(profileId?: string) {
	return useQuery({
		queryKey: profileKeys.collections(profileId || ""),
		queryFn: () => listProfileCollectionsFn({ data: profileId || "" }),
		enabled: Boolean(profileId),
		staleTime: 1000 * 30,
	});
}

export function useCreateProfileCollection(profileId?: string) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: { name: string; description?: string }) =>
			createProfileCollectionFn({
				data: { profileId: profileId || "", ...payload },
			}),
		onSuccess: () => {
			if (profileId) {
				queryClient.invalidateQueries({
					queryKey: profileKeys.collections(profileId),
				});
			}
		},
	});
}

export function useUpdateProfileCollection(profileId?: string) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: {
			collectionId: string;
			name?: string;
			description?: string | null;
		}) =>
			updateProfileCollectionFn({
				data: { profileId: profileId || "", ...payload },
			}),
		onSuccess: () => {
			if (profileId) {
				queryClient.invalidateQueries({
					queryKey: profileKeys.collections(profileId),
				});
			}
		},
	});
}

export function useDeleteProfileCollection(profileId?: string) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (collectionId: string) =>
			deleteProfileCollectionFn({
				data: { profileId: profileId || "", collectionId },
			}),
		onSuccess: () => {
			if (profileId) {
				queryClient.invalidateQueries({
					queryKey: profileKeys.collections(profileId),
				});
			}
		},
	});
}

export function useAddProfileCollectionItem(profileId?: string) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: {
			collectionId: string;
			animeId: string;
			title?: string;
			coverUrl?: string;
		}) =>
			addProfileCollectionItemFn({
				data: { profileId: profileId || "", ...payload },
			}),
		onSuccess: () => {
			if (profileId) {
				queryClient.invalidateQueries({
					queryKey: profileKeys.collections(profileId),
				});
			}
		},
	});
}

export function useRemoveProfileCollectionItem(profileId?: string) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: { collectionId: string; animeId: string }) =>
			removeProfileCollectionItemFn({
				data: { profileId: profileId || "", ...payload },
			}),
		onSuccess: () => {
			if (profileId) {
				queryClient.invalidateQueries({
					queryKey: profileKeys.collections(profileId),
				});
			}
		},
	});
}

export function useReorderProfileCollectionItems(profileId?: string) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: { collectionId: string; animeIds: string[] }) =>
			reorderProfileCollectionItemsFn({
				data: { profileId: profileId || "", ...payload },
			}),
		onSuccess: () => {
			if (profileId) {
				queryClient.invalidateQueries({
					queryKey: profileKeys.collections(profileId),
				});
			}
		},
	});
}

export function useCompareProfiles(idA?: string, idB?: string) {
	return useQuery({
		queryKey: profileKeys.compare(idA || "", idB || ""),
		queryFn: () => compareProfilesFn({ data: { a: idA || "", b: idB || "" } }),
		enabled: Boolean(idA && idB && idA !== idB),
		staleTime: 1000 * 30,
	});
}

// --- Periodic AniList Sync ---

export function useProfileAnilistSync(profileId?: string, enabled = true) {
	const queryClient = useQueryClient();

	useEffect(() => {
		if (!profileId) return;
		return walunaSocket.onType(
			"anilist_sync_updated",
			(msg: WalunaSocketMessage) => {
				const payload = (msg.payload ?? {}) as {
					profileId?: string;
					sync?: AnilistSyncStatus;
				};
				if (payload.profileId && payload.profileId !== profileId) return;
				if (payload.sync) {
					queryClient.setQueryData(
						profileKeys.anilistSync(profileId),
						payload.sync,
					);
				} else {
					queryClient.invalidateQueries({
						queryKey: profileKeys.anilistSync(profileId),
					});
				}
				queryClient.invalidateQueries({ queryKey: ["library"] });
				queryClient.invalidateQueries({
					queryKey: profileKeys.stats(profileId),
				});
				queryClient.invalidateQueries({
					queryKey: ["profiles", profileId, "anilist-conflicts"],
				});
			},
		);
	}, [profileId, queryClient]);

	return useQuery({
		queryKey: profileKeys.anilistSync(profileId || ""),
		queryFn: () => getProfileAnilistSyncFn({ data: profileId || "" }),
		enabled: Boolean(profileId) && enabled,
		staleTime: 1000 * 60 * 5,
		gcTime: 1000 * 60 * 30,
	});
}

export function useUpsertProfileAnilistSync() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: UpsertAnilistSyncInput) =>
			upsertProfileAnilistSyncFn({ data: payload }),
		onSuccess: (status) => {
			queryClient.setQueryData(
				profileKeys.anilistSync(status.profileId),
				status,
			);
		},
	});
}

export function useRunProfileAnilistSync() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (profileId: string) =>
			runProfileAnilistSyncFn({ data: profileId }),
		onSuccess: (res) => {
			queryClient.setQueryData(
				profileKeys.anilistSync(res.status.profileId),
				res.status,
			);
			if (res.ran) {
				queryClient.invalidateQueries({ queryKey: ["library"] });
				queryClient.invalidateQueries({
					queryKey: profileKeys.stats(res.status.profileId),
				});
			}
		},
	});
}

export function useDeleteProfileAnilistSync() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (profileId: string) =>
			deleteProfileAnilistSyncFn({ data: profileId }),
		onSuccess: (_deleted, profileId) => {
			queryClient.invalidateQueries({
				queryKey: profileKeys.anilistSync(profileId),
			});
			queryClient.invalidateQueries({
				queryKey: ["profiles", profileId, "anilist-conflicts"],
			});
		},
	});
}

export function useConnectProfileAnilistAuth() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: ConnectAnilistAuthInput) =>
			connectProfileAnilistAuthFn({ data: payload }),
		onSuccess: (status) => {
			queryClient.setQueryData(
				profileKeys.anilistSync(status.profileId),
				status,
			);
		},
	});
}

export function useDisconnectProfileAnilistAuth() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (profileId: string) =>
			disconnectProfileAnilistAuthFn({ data: profileId }),
		onSuccess: (status) => {
			queryClient.setQueryData(
				profileKeys.anilistSync(status.profileId),
				status,
			);
		},
	});
}

export function useSaveAnilistClientId() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: { profileId: string; clientId: string }) =>
			saveAnilistClientIdFn({ data: payload }),
		onSuccess: (status) => {
			queryClient.setQueryData(
				profileKeys.anilistSync(status.profileId),
				status,
			);
		},
	});
}

export function useProfileAnilistConflicts(
	profileId?: string,
	enabled = true,
) {
	return useQuery({
		queryKey: ["profiles", profileId || "", "anilist-conflicts"] as const,
		queryFn: () => listProfileAnilistConflictsFn({ data: profileId || "" }),
		enabled: Boolean(profileId) && enabled,
		staleTime: 1000 * 15,
	});
}

export function useResolveProfileAnilistConflicts() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: ResolveConflictsInput) =>
			resolveProfileAnilistConflictsFn({ data: payload }),
		onSuccess: (res) => {
			queryClient.setQueryData(
				profileKeys.anilistSync(res.status.profileId),
				res.status,
			);
			queryClient.invalidateQueries({
				queryKey: ["profiles", res.status.profileId, "anilist-conflicts"],
			});
			queryClient.invalidateQueries({ queryKey: ["library"] });
			queryClient.invalidateQueries({
				queryKey: profileKeys.stats(res.status.profileId),
			});
		},
	});
}
