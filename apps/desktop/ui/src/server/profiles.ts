import { createServerFn } from "./client-fn";
import type { JsonObject } from "./json";
import { rustFetch as fetch, getApiUrl } from "./utils";

export type ProfileBlurAction = "none" | "pause" | "pip";

export interface ProfilePreferences {
	language: string;
	subtitleLanguage?: string;
	audioLanguage?: string;
	autoplay: boolean;
	skipIntro: boolean;
	skipOutro?: boolean;
	skipFillers?: boolean;
	exponentialVolume?: boolean;
	onWindowBlurAction?: ProfileBlurAction;
	autoResumeOnFocus?: boolean;
	subtitleDelay?: number;
	matureContent: boolean;
}

export interface ProfilePlayback {
	preferredQuality?: string;
	preferredPlayer?: string;
	subtitleStyle?: JsonObject;
	skipFillers?: boolean;
	skipOutro?: boolean;
	exponentialVolume?: boolean;
	onWindowBlurAction?: ProfileBlurAction;
	autoResumeOnFocus?: boolean;
	subtitleDelay?: number;
}

export interface ProfileCosmetics {
	avatarFrame?: string;
	nameStyle?: string;
	nameFont?: string;
	titleStyle?: string;
	titleFont?: string;
	bannerEffect?: string;
	selectedTitle?: string;
	unlockedAll?: boolean;
	customLevel?: number | null;
	customLevelLabel?: string | null;
	customTitle?: string | null;
	customTitleColor?: string | null;
	customTitleColorEnd?: string | null;
	customTitleAnimated?: boolean;
	customBadgeLabel?: string | null;
	customBadgeColor?: string | null;
	customBadgeColorEnd?: string | null;
	customBadgeFont?: string | null;
	customBadgeAnimated?: boolean;
	customNameColor?: string | null;
	customNameColorEnd?: string | null;
	customNameAnimated?: boolean;
	customFrameColor?: string | null;
	customFrameColorEnd?: string | null;
	customFrameStyle?: string | null;
}

export interface UserProfile {
	id: string;
	name: string;
	avatar?: string;
	accentColor?: string;
	bio?: string;
	banner?: string;
	hasPin?: boolean;
	topFavorites?: string[];
	pinnedBadges?: string[];
	cosmetics?: ProfileCosmetics;
	createdAt: number;
	updatedAt: number;
	preferences: ProfilePreferences;
	playback: ProfilePlayback;
}

export interface ProfilesResponse {
	ok: boolean;
	activeProfileId: string;
	isFirstEntry: boolean;
	data: UserProfile[];
}

interface ProfileAvatar {
	id: string;
	name: string;
	accent: string;
	sourcePlugin?: string;
}

interface ProfileAvatarGroup {
	title: string;
	avatars: ProfileAvatar[];
	sourcePlugin?: string;
}

export interface ProfileAvatarsResponse {
	ok: boolean;
	count: number;
	data: ProfileAvatarGroup[];
}

export interface ProfileBanner {
	id: string;
	name: string;
}

export interface ProfileBannerGroup {
	title: string;
	banners: ProfileBanner[];
	sourcePlugin?: string;
}

export interface ProfileBannersResponse {
	ok: boolean;
	count: number;
	data: ProfileBannerGroup[];
}

export interface PackSyncProgress {
	pluginId: string;
	label: string;
	status: "idle" | "running" | "done" | "error" | string;
	downloaded: number;
	skipped: number;
	failed: number;
	total: number;
	completed: number;
	currentFile?: string | null;
	currentGroup?: string | null;
	percent: number;
	error?: string | null;
	updatedAt: number;
}

export interface ProfilePacksStatusResponse {
	ok: boolean;
	data: PackSyncProgress[];
}

export interface CreateProfileInput {
	name: string;
	avatar?: string;
	accentColor?: string;
	bio?: string;
	banner?: string;
}

export interface UpdateProfileInput {
	id: string;
	name?: string;
	avatar?: string | null;
	accentColor?: string | null;
	bio?: string | null;
	banner?: string | null;
	topFavorites?: string[];
	pinnedBadges?: string[];
	cosmetics?: ProfileCosmetics;
	preferences?: ProfilePreferences;
	playback?: ProfilePlayback;
}

export interface ProfileAnimeHighlight {
	animeId: string;
	title: string;
	coverUrl?: string;
}

export interface ProfileScoreBucket {
	score: number;
	count: number;
	highlights?: ProfileAnimeHighlight[];
}

export interface ProfileGenreCount {
	genre: string;
	count: number;
	highlights?: ProfileAnimeHighlight[];
}

export interface ProfileTimeOfDayHighlights {
	dawn: ProfileAnimeHighlight[];
	morning: ProfileAnimeHighlight[];
	afternoon: ProfileAnimeHighlight[];
	night: ProfileAnimeHighlight[];
}

export interface ProfileTimeOfDayDistribution {
	dawn: number;
	morning: number;
	afternoon: number;
	night: number;
	favoritePeriod: "dawn" | "morning" | "afternoon" | "night" | string;
	highlights?: ProfileTimeOfDayHighlights;
}

export interface ProfileHeatmapDay {
	date: string;
	count: number;
}

export type ProfileBadgeRarity = "common" | "rare" | "epic" | "mythic";

export interface ProfileBadge {
	id: string;
	name: string;
	description: string;
	rarity?: ProfileBadgeRarity | string;
	animeRef?: string;
	icon?: string;
	unlocked: boolean;
	progress: number;
	target: number;
}

export interface ProfileLevelTitle {
	id: string;
	layerCode: string;
	name: string;
	requiredLevel: number;
	unlocked: boolean;
}

export interface ProfileLevelInfo {
	level: number;
	xp: number;
	currentLevelXp: number;
	nextLevelXp: number;
	progressPercent: number;
	titleId: string;
	title: string;
	layerCode: string;
	titles: ProfileLevelTitle[];
}

export interface ProfileStats {
	profileId: string;
	totalWatchMinutes: number;
	episodesWatched: number;
	completedAnimeCount: number;
	totalAnimeCount: number;
	meanScore: number;
	currentStreakDays: number;
	longestStreakDays: number;
	scoreDistribution: ProfileScoreBucket[];
	topGenres: ProfileGenreCount[];
	timeOfDayDistribution: ProfileTimeOfDayDistribution;
	heatmap: ProfileHeatmapDay[];
	badges: ProfileBadge[];
	level?: ProfileLevelInfo;
	watchedAnimeIds?: number[];
}

export interface ProfileTimelineEvent {
	id: string;
	kind: "episode" | "review" | "completed" | string;
	animeId: string;
	title: string;
	coverUrl?: string;
	episode?: number;
	episodeTitle?: string;
	score?: number;
	note?: string;
	timestamp: number;
	date: string;
}

export interface ProfileReview {
	profileId: string;
	animeId: string;
	title?: string;
	coverUrl?: string;
	score: number;
	note: string;
	updatedAt: number;
}

export interface ProfileCollectionItem {
	animeId: string;
	title?: string;
	coverUrl?: string;
	position: number;
	addedAt: number;
}

export interface ProfileCollection {
	id: string;
	profileId: string;
	name: string;
	description?: string;
	createdAt: number;
	updatedAt: number;
	items: ProfileCollectionItem[];
	coverMosaic: string[];
}

export interface SharedAnimeSummary {
	animeId: string;
	title: string;
	coverUrl?: string;
	scoreA?: number;
	scoreB?: number;
}

export interface ProfileComparison {
	profileA: string;
	profileB: string;
	affinityPercent: number;
	sharedCompleted: SharedAnimeSummary[];
	sharedPlanned: SharedAnimeSummary[];
	sharedGenres: string[];
}

export type AnilistSyncDirection = "none" | "pull" | "push" | "both";

export type AnilistConflictPolicy =
	| "ask"
	| "newest_wins"
	| "waluna_wins"
	| "anilist_wins"
	| "highest_progress";

export interface AnilistSyncSummary {
	added: number;
	updated: number;
	total: number;
	pulled?: number;
	pushed?: number;
	conflicts?: number;
}

export interface AnilistSyncLogEntry {
	id: number;
	syncedAt: number;
	status: string;
	added: number;
	updated: number;
	total: number;
	pulled?: number;
	pushed?: number;
	error?: string | null;
}

export interface AnilistSyncStatus {
	linked: boolean;
	profileId: string;
	anilistUsername?: string | null;
	anilistUserId?: number | null;
	anilistAvatarUrl?: string | null;
	anilistSiteUrl?: string | null;
	hasAuthToken: boolean;
	tokenExpiresAt?: number | null;
	oauthAuthorizeUrl?: string | null;
	oauthCallbackUrl?: string | null;
	syncDirection: AnilistSyncDirection | string;
	conflictPolicy: AnilistConflictPolicy | string;
	enabled: boolean;
	intervalHours: number;
	intervalMinutes?: number;
	mergeMode: "merge" | "overwrite" | string;
	lastSyncedAt?: number | null;
	nextSyncAt?: number | null;
	lastStatus:
		| "idle"
		| "syncing"
		| "ok"
		| "error"
		| "rate_limited"
		| "auth_expired"
		| string;
	lastError?: string | null;
	lastSummary?: AnilistSyncSummary | null;
	pendingPushCount: number;
	pendingConflictCount: number;
	cooldownRemainingSecs: number;
	logs: AnilistSyncLogEntry[];
}

export interface UpsertAnilistSyncInput {
	profileId: string;
	username: string;
	enabled?: boolean;
	intervalHours?: number;
	intervalMinutes?: number;
	mergeMode?: "merge" | "overwrite";
	syncDirection?: AnilistSyncDirection;
	conflictPolicy?: AnilistConflictPolicy;
	anilistUserId?: number | null;
	anilistAvatarUrl?: string | null;
	anilistSiteUrl?: string | null;
}

export interface ConnectAnilistAuthInput {
	profileId: string;
	accessToken: string;
	tokenExpiresAt?: number | null;
	syncDirection?: AnilistSyncDirection;
	conflictPolicy?: AnilistConflictPolicy;
}

export interface ConflictSideSnapshot {
	status: string;
	progress: number;
	score: number;
	updatedAt: number;
}

export interface AnilistConflictItem {
	id: number;
	profileId: string;
	anilistId: number;
	animeTitle: string;
	coverUrl?: string | null;
	local: ConflictSideSnapshot;
	remote: ConflictSideSnapshot;
	diffFields: string[];
	detectedAt: number;
}

export type ConflictResolutionKind =
	| "keep_waluna"
	| "keep_anilist"
	| "merge_highest"
	| "custom";

export interface ResolveConflictsInput {
	profileId: string;
	conflictIds: number[];
	resolution: ConflictResolutionKind;
	customPayload?: {
		status?: string;
		progress?: number;
		score?: number;
	};
}

export interface ResolveConflictsResponse {
	resolved: number;
	status: AnilistSyncStatus;
}

export interface RunAnilistSyncResponse {
	ran: boolean;
	rateLimited: boolean;
	cooldownRemainingSecs: number;
	summary?: AnilistSyncSummary | null;
	status: AnilistSyncStatus;
}

interface ApiResponse<T> {
	ok: boolean;
	data: T;
	error?: string;
}

async function requestJson<T>(
	endpoint: string,
	init?: RequestInit,
): Promise<T> {
	const res = await fetch(`${getApiUrl()}${endpoint}`, {
		...init,
		headers: {
			"content-type": "application/json",
			...(init?.headers || {}),
		},
	});
	const payload = (await res.json().catch(() => null)) as ApiResponse<T> | null;
	if (!res.ok || payload?.ok === false) {
		throw new Error(
			payload?.error || `Profiles API failed with HTTP ${res.status}`,
		);
	}
	return payload?.data as T;
}

export const listProfilesFn = createServerFn({ method: "GET" }).handler(
	async (): Promise<ProfilesResponse> => {
		const res = await fetch(`${getApiUrl()}/profiles`);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		return res.json();
	},
);

export const getActiveProfileFn = createServerFn({ method: "GET" }).handler(
	async (): Promise<UserProfile> =>
		requestJson<UserProfile>("/profiles/active"),
);

export const listProfileAvatarsFn = createServerFn({ method: "GET" }).handler(
	async (): Promise<ProfileAvatarsResponse> => {
		const res = await fetch(`${getApiUrl()}/profiles/avatars`);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		return res.json();
	},
);

export const listProfileBannersFn = createServerFn({ method: "GET" }).handler(
	async (): Promise<ProfileBannersResponse> => {
		const res = await fetch(`${getApiUrl()}/profiles/banners`);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		return res.json();
	},
);

export const getProfilePacksStatusFn = createServerFn({
	method: "GET",
}).handler(async (): Promise<ProfilePacksStatusResponse> => {
	const res = await fetch(`${getApiUrl()}/profiles/packs/status`);
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	return res.json();
});

export const triggerProfilePacksSyncFn = createServerFn({ method: "POST" })
	.inputValidator(
		(payload?: { pluginId?: string; retryFailed?: boolean }) => payload ?? {},
	)
	.handler(async ({ data }): Promise<ProfilePacksStatusResponse> => {
		const res = await fetch(`${getApiUrl()}/profiles/packs/sync`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(data),
		});
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		return res.json();
	});

export const createProfileFn = createServerFn({ method: "POST" })
	.inputValidator((payload: CreateProfileInput) => payload)
	.handler(
		async ({ data }): Promise<UserProfile> =>
			requestJson<UserProfile>("/profiles", {
				method: "POST",
				body: JSON.stringify(data),
			}),
	);

export const updateProfileFn = createServerFn({ method: "POST" })
	.inputValidator((payload: UpdateProfileInput) => payload)
	.handler(async ({ data }): Promise<UserProfile> => {
		const { id, ...patch } = data;
		return requestJson<UserProfile>(`/profiles/${encodeURIComponent(id)}`, {
			method: "PATCH",
			body: JSON.stringify(patch),
		});
	});

export const activateProfileFn = createServerFn({ method: "POST" })
	.inputValidator((id: string) => id)
	.handler(
		async ({ data }): Promise<UserProfile> =>
			requestJson<UserProfile>(
				`/profiles/${encodeURIComponent(data)}/activate`,
				{
					method: "POST",
				},
			),
	);

export const deleteProfileFn = createServerFn({ method: "POST" })
	.inputValidator((id: string) => id)
	.handler(async ({ data }): Promise<boolean> => {
		const res = await fetch(
			`${getApiUrl()}/profiles/${encodeURIComponent(data)}`,
			{
				method: "DELETE",
			},
		);
		const payload = (await res.json().catch(() => null)) as {
			ok?: boolean;
			deleted?: boolean;
			error?: string;
		} | null;
		if (!res.ok || payload?.ok === false) {
			throw new Error(payload?.error || "Failed to delete profile");
		}
		return Boolean(payload?.deleted);
	});

// --- PIN ---

export const setProfilePinFn = createServerFn({ method: "POST" })
	.inputValidator(
		(payload: { id: string; pin: string; currentPin?: string }) => payload,
	)
	.handler(async ({ data }): Promise<UserProfile> =>
		requestJson<UserProfile>(
			`/profiles/${encodeURIComponent(data.id)}/pin`,
			{
				method: "POST",
				body: JSON.stringify({
					pin: data.pin,
					currentPin: data.currentPin,
				}),
			},
		),
	);

export const clearProfilePinFn = createServerFn({ method: "POST" })
	.inputValidator((payload: { id: string; currentPin?: string }) => payload)
	.handler(async ({ data }): Promise<UserProfile> => {
		const qs = data.currentPin
			? `?currentPin=${encodeURIComponent(data.currentPin)}`
			: "";
		return requestJson<UserProfile>(
			`/profiles/${encodeURIComponent(data.id)}/pin${qs}`,
			{ method: "DELETE" },
		);
	});

export const verifyProfilePinFn = createServerFn({ method: "POST" })
	.inputValidator((payload: { id: string; pin: string }) => payload)
	.handler(async ({ data }): Promise<boolean> => {
		const res = await fetch(
			`${getApiUrl()}/profiles/${encodeURIComponent(data.id)}/verify-pin`,
			{
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ pin: data.pin }),
			},
		);
		const payload = (await res.json().catch(() => null)) as {
			ok?: boolean;
			valid?: boolean;
			error?: string;
		} | null;
		if (!res.ok || payload?.ok === false) {
			throw new Error(payload?.error || "Falha ao verificar PIN");
		}
		return Boolean(payload?.valid);
	});

// --- Local Media Upload (Avatar / Banner) ---

export const uploadProfileMediaFn = createServerFn({ method: "POST" })
	.inputValidator(
		(payload: {
			id: string;
			kind: "avatar" | "banner";
			dataBase64?: string;
			url?: string;
		}) => payload,
	)
	.handler(async ({ data }): Promise<UserProfile> =>
		requestJson<UserProfile>(
			`/profiles/${encodeURIComponent(data.id)}/${data.kind}`,
			{
				method: "POST",
				body: JSON.stringify({
					dataBase64: data.dataBase64,
					url: data.url,
				}),
			},
		),
	);

// --- Stats, Timeline, Reviews, Collections & Compare ---

export const getProfileStatsFn = createServerFn({ method: "GET" })
	.inputValidator((id: string) => id)
	.handler(async ({ data }): Promise<ProfileStats> =>
		requestJson<ProfileStats>(`/profiles/${encodeURIComponent(data)}/stats`),
	);

export const getProfileTimelineFn = createServerFn({ method: "GET" })
	.inputValidator(
		(payload: { id: string; date?: string; limit?: number }) => payload,
	)
	.handler(async ({ data }): Promise<ProfileTimelineEvent[]> => {
		const params = new URLSearchParams();
		if (data.date) params.set("date", data.date);
		if (data.limit) params.set("limit", String(data.limit));
		const qs = params.toString();
		return requestJson<ProfileTimelineEvent[]>(
			`/profiles/${encodeURIComponent(data.id)}/timeline${qs ? `?${qs}` : ""}`,
		);
	});

export const listProfileReviewsFn = createServerFn({ method: "GET" })
	.inputValidator((id: string) => id)
	.handler(async ({ data }): Promise<ProfileReview[]> =>
		requestJson<ProfileReview[]>(
			`/profiles/${encodeURIComponent(data)}/reviews`,
		),
	);

export const upsertProfileReviewFn = createServerFn({ method: "POST" })
	.inputValidator(
		(payload: {
			profileId: string;
			animeId: string;
			score: number;
			note: string;
			title?: string;
			coverUrl?: string;
		}) => payload,
	)
	.handler(async ({ data }): Promise<ProfileReview> =>
		requestJson<ProfileReview>(
			`/profiles/${encodeURIComponent(data.profileId)}/reviews/${encodeURIComponent(data.animeId)}`,
			{
				method: "PUT",
				body: JSON.stringify({
					score: data.score,
					note: data.note,
					title: data.title,
					coverUrl: data.coverUrl,
				}),
			},
		),
	);

export const deleteProfileReviewFn = createServerFn({ method: "POST" })
	.inputValidator((payload: { profileId: string; animeId: string }) => payload)
	.handler(async ({ data }): Promise<boolean> => {
		const res = await fetch(
			`${getApiUrl()}/profiles/${encodeURIComponent(data.profileId)}/reviews/${encodeURIComponent(data.animeId)}`,
			{ method: "DELETE" },
		);
		const payload = (await res.json().catch(() => null)) as {
			ok?: boolean;
			deleted?: boolean;
			error?: string;
		} | null;
		if (!res.ok || payload?.ok === false) {
			throw new Error(payload?.error || "Falha ao remover avaliação");
		}
		return Boolean(payload?.deleted);
	});

export const listProfileCollectionsFn = createServerFn({ method: "GET" })
	.inputValidator((id: string) => id)
	.handler(async ({ data }): Promise<ProfileCollection[]> =>
		requestJson<ProfileCollection[]>(
			`/profiles/${encodeURIComponent(data)}/collections`,
		),
	);

export const createProfileCollectionFn = createServerFn({ method: "POST" })
	.inputValidator(
		(payload: { profileId: string; name: string; description?: string }) =>
			payload,
	)
	.handler(async ({ data }): Promise<ProfileCollection> =>
		requestJson<ProfileCollection>(
			`/profiles/${encodeURIComponent(data.profileId)}/collections`,
			{
				method: "POST",
				body: JSON.stringify({
					name: data.name,
					description: data.description,
				}),
			},
		),
	);

export const updateProfileCollectionFn = createServerFn({ method: "POST" })
	.inputValidator(
		(payload: {
			profileId: string;
			collectionId: string;
			name?: string;
			description?: string | null;
		}) => payload,
	)
	.handler(async ({ data }): Promise<ProfileCollection> =>
		requestJson<ProfileCollection>(
			`/profiles/${encodeURIComponent(data.profileId)}/collections/${encodeURIComponent(data.collectionId)}`,
			{
				method: "PUT",
				body: JSON.stringify({
					name: data.name,
					description: data.description,
				}),
			},
		),
	);

export const deleteProfileCollectionFn = createServerFn({ method: "POST" })
	.inputValidator(
		(payload: { profileId: string; collectionId: string }) => payload,
	)
	.handler(async ({ data }): Promise<boolean> => {
		const res = await fetch(
			`${getApiUrl()}/profiles/${encodeURIComponent(data.profileId)}/collections/${encodeURIComponent(data.collectionId)}`,
			{ method: "DELETE" },
		);
		const payload = (await res.json().catch(() => null)) as {
			ok?: boolean;
			deleted?: boolean;
			error?: string;
		} | null;
		if (!res.ok || payload?.ok === false) {
			throw new Error(payload?.error || "Falha ao remover coleção");
		}
		return Boolean(payload?.deleted);
	});

export const addProfileCollectionItemFn = createServerFn({ method: "POST" })
	.inputValidator(
		(payload: {
			profileId: string;
			collectionId: string;
			animeId: string;
			title?: string;
			coverUrl?: string;
		}) => payload,
	)
	.handler(async ({ data }): Promise<ProfileCollection> =>
		requestJson<ProfileCollection>(
			`/profiles/${encodeURIComponent(data.profileId)}/collections/${encodeURIComponent(data.collectionId)}/items`,
			{
				method: "POST",
				body: JSON.stringify({
					animeId: data.animeId,
					title: data.title,
					coverUrl: data.coverUrl,
				}),
			},
		),
	);

export const removeProfileCollectionItemFn = createServerFn({ method: "POST" })
	.inputValidator(
		(payload: { profileId: string; collectionId: string; animeId: string }) =>
			payload,
	)
	.handler(async ({ data }): Promise<ProfileCollection> =>
		requestJson<ProfileCollection>(
			`/profiles/${encodeURIComponent(data.profileId)}/collections/${encodeURIComponent(data.collectionId)}/items/${encodeURIComponent(data.animeId)}`,
			{ method: "DELETE" },
		),
	);

export const reorderProfileCollectionItemsFn = createServerFn({
	method: "POST",
})
	.inputValidator(
		(payload: {
			profileId: string;
			collectionId: string;
			animeIds: string[];
		}) => payload,
	)
	.handler(async ({ data }): Promise<ProfileCollection> =>
		requestJson<ProfileCollection>(
			`/profiles/${encodeURIComponent(data.profileId)}/collections/${encodeURIComponent(data.collectionId)}/reorder`,
			{
				method: "PUT",
				body: JSON.stringify({ animeIds: data.animeIds }),
			},
		),
	);

export const compareProfilesFn = createServerFn({ method: "GET" })
	.inputValidator((payload: { a: string; b: string }) => payload)
	.handler(async ({ data }): Promise<ProfileComparison> =>
		requestJson<ProfileComparison>(
			`/profiles/compare?a=${encodeURIComponent(data.a)}&b=${encodeURIComponent(data.b)}`,
		),
	);

// --- Periodic AniList Sync ---

export const getProfileAnilistSyncFn = createServerFn({ method: "GET" })
	.inputValidator((id: string) => id)
	.handler(async ({ data }): Promise<AnilistSyncStatus> =>
		requestJson<AnilistSyncStatus>(
			`/profiles/${encodeURIComponent(data)}/anilist-sync`,
		),
	);

export const upsertProfileAnilistSyncFn = createServerFn({ method: "POST" })
	.inputValidator((payload: UpsertAnilistSyncInput) => payload)
	.handler(async ({ data }): Promise<AnilistSyncStatus> => {
		const { profileId, ...body } = data;
		return requestJson<AnilistSyncStatus>(
			`/profiles/${encodeURIComponent(profileId)}/anilist-sync`,
			{
				method: "PUT",
				body: JSON.stringify(body),
			},
		);
	});

export const runProfileAnilistSyncFn = createServerFn({ method: "POST" })
	.inputValidator((profileId: string) => profileId)
	.handler(async ({ data }): Promise<RunAnilistSyncResponse> =>
		requestJson<RunAnilistSyncResponse>(
			`/profiles/${encodeURIComponent(data)}/anilist-sync/run`,
			{ method: "POST" },
		),
	);

export interface ProfileBannerSearchResult {
	url: string;
	source: "fanarttv" | "tmdb" | string;
}

export interface ProfileBannerSearchResponse {
	ok: boolean;
	query: string;
	providers: {
		tmdb: boolean;
		fanartTv: boolean;
	};
	data: ProfileBannerSearchResult[];
}

export const searchProfileBannersFn = createServerFn({ method: "GET" })
	.inputValidator((q: string) => q)
	.handler(async ({ data }): Promise<ProfileBannerSearchResponse> => {
		const res = await fetch(
			`${getApiUrl()}/profiles/banners/search?q=${encodeURIComponent(data)}`,
		);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		return res.json();
	});

export const deleteProfileAnilistSyncFn = createServerFn({ method: "POST" })
	.inputValidator((profileId: string) => profileId)
	.handler(async ({ data }): Promise<boolean> => {
		const res = await fetch(
			`${getApiUrl()}/profiles/${encodeURIComponent(data)}/anilist-sync`,
			{ method: "DELETE" },
		);
		const payload = (await res.json().catch(() => null)) as {
			ok?: boolean;
			deleted?: boolean;
			error?: string;
		} | null;
		if (!res.ok || payload?.ok === false) {
			throw new Error(payload?.error || "Falha ao desvincular AniList");
		}
		return Boolean(payload?.deleted);
	});

export const connectProfileAnilistAuthFn = createServerFn({ method: "POST" })
	.inputValidator((payload: ConnectAnilistAuthInput) => payload)
	.handler(async ({ data }): Promise<AnilistSyncStatus> => {
		const { profileId, ...body } = data;
		return requestJson<AnilistSyncStatus>(
			`/profiles/${encodeURIComponent(profileId)}/anilist-sync/auth`,
			{
				method: "POST",
				body: JSON.stringify(body),
			},
		);
	});

export const disconnectProfileAnilistAuthFn = createServerFn({ method: "POST" })
	.inputValidator((profileId: string) => profileId)
	.handler(async ({ data }): Promise<AnilistSyncStatus> =>
		requestJson<AnilistSyncStatus>(
			`/profiles/${encodeURIComponent(data)}/anilist-sync/auth`,
			{ method: "DELETE" },
		),
	);

export const saveAnilistClientIdFn = createServerFn({ method: "POST" })
	.inputValidator((payload: { profileId: string; clientId: string }) => payload)
	.handler(async ({ data }): Promise<AnilistSyncStatus> =>
		requestJson<AnilistSyncStatus>(
			`/profiles/${encodeURIComponent(data.profileId)}/anilist-sync/client-id`,
			{
				method: "PUT",
				body: JSON.stringify({ clientId: data.clientId }),
			},
		),
	);

export const listProfileAnilistConflictsFn = createServerFn({ method: "GET" })
	.inputValidator((profileId: string) => profileId)
	.handler(async ({ data }): Promise<AnilistConflictItem[]> =>
		requestJson<AnilistConflictItem[]>(
			`/profiles/${encodeURIComponent(data)}/anilist-sync/conflicts`,
		),
	);

export const resolveProfileAnilistConflictsFn = createServerFn({
	method: "POST",
})
	.inputValidator((payload: ResolveConflictsInput) => payload)
	.handler(async ({ data }): Promise<ResolveConflictsResponse> => {
		const { profileId, ...body } = data;
		return requestJson<ResolveConflictsResponse>(
			`/profiles/${encodeURIComponent(profileId)}/anilist-sync/conflicts/resolve`,
			{
				method: "POST",
				body: JSON.stringify(body),
			},
		);
	});
