import { createServerFn } from "./client-fn";
import type { JsonObject } from "./json";
import { rustFetch as fetch, getApiUrl } from "./utils";

export interface UserProfile {
	id: string;
	name: string;
	avatar?: string;
	accentColor?: string;
	createdAt: number;
	updatedAt: number;
	preferences: {
		language: string;
		subtitleLanguage?: string;
		audioLanguage?: string;
		autoplay: boolean;
		skipIntro: boolean;
		matureContent: boolean;
	};
	playback: {
		preferredQuality?: string;
		preferredPlayer?: string;
		subtitleStyle?: JsonObject;
	};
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

export interface CreateProfileInput {
	name: string;
	avatar?: string;
	accentColor?: string;
}

export interface UpdateProfileInput {
	id: string;
	name?: string;
	avatar?: string | null;
	accentColor?: string | null;
	preferences?: UserProfile["preferences"];
	playback?: UserProfile["playback"];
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
