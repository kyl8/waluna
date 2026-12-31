import { createServerFn } from "./client-fn";
import { getApiUrl, resolveClientApiUrl, rustFetch } from "./utils";

export type CosmeticItemType = "decoration" | "nameplate" | "profile_effect";

export interface CosmeticPackCredit {
	name: string;
	url?: string | null;
	note?: string | null;
}

export interface ResolvedProfileEffectLayer {
	url: string;
	zOrder: number;
	startMs: number;
	durationMs: number;
	loop: boolean;
	loopDelayMs: number;
	position?: string | null;
}

export interface ResolvedProfileEffect {
	id: string;
	name: string;
	packId?: string | null;
	staticUrl?: string | null;
	reducedMotionUrl?: string | null;
	layers: ResolvedProfileEffectLayer[];
	animated: boolean;
	isCustom: boolean;
}

export interface ResolvedAvatarDecoration {
	id: string;
	name: string;
	packId?: string | null;
	url: string;
	staticUrl?: string | null;
	scale: number;
	animated: boolean;
	isCustom: boolean;
	remoteUrl?: string | null;
}

export interface ResolvedNameplate {
	id: string;
	name: string;
	packId?: string | null;
	url: string;
	staticUrl?: string | null;
	paletteColor?: string | null;
	animated: boolean;
	isCustom: boolean;
	isVideo: boolean;
	remoteUrl?: string | null;
}

export type NameStyleEffect =
	| "none"
	| "solid"
	| "gradient"
	| "neon"
	| "toon"
	| "pop"
	| "gummy"
	| "prism"
	| "glow"
	| "rainbow"
	| "hue-cycle"
	| "aurora"
	| "shiny"
	| "sparkles"
	| "glitch";

export interface ProfileTheme {
	enabled: boolean;
	primaryColor: string;
	accentColor: string;
	intensity: number;
	presetId?: string | null;
}

export interface NameStyleOutline {
	enabled: boolean;
	color: string;
	width: number;
}

export interface NameStyleConfig {
	effect: NameStyleEffect;
	colors: string[];
	outline?: NameStyleOutline | null;
	font: string;
	glowIntensity?: number;
	speed: number;
	presetId?: string | null;
}

export interface CosmeticFontInfo {
	id: string;
	name: string;
	family: string;
	category: "discord" | "lain" | "custom" | string;
	isCustom: boolean;
	url?: string | null;
	format?: string | null;
}

export const MAX_CUSTOM_FONT_BYTES = 5 * 1024 * 1024;

export interface CosmeticPackSummary {
	id: string;
	name: string;
	version: string;
	sourceUrl: string;
	etag?: string | null;
	enabled: boolean;
	lastSyncedAt?: number | null;
	itemCount: number;
	credits?: CosmeticPackCredit[];
}

export interface ResolvedCosmeticItem {
	id: string;
	type: CosmeticItemType;
	packId: string;
	packName: string;
	name: string;
	category: string;
	source: string;
	animated: boolean;
	isVideo?: boolean;
	url: string;
	staticUrl?: string | null;
	reducedMotionUrl?: string | null;
	layers?: ResolvedProfileEffectLayer[];
	scale: number;
	paletteColor?: string | null;
	sha256?: string | null;
	cached: boolean;
}

export interface CosmeticsPacksResponse {
	ok: boolean;
	enabled: boolean;
	animateOnHoverOnly: boolean;
	packs: CosmeticPackSummary[];
	items: ResolvedCosmeticItem[];
	error?: string;
}

export interface ProfileCosmeticsResponse {
	ok: boolean;
	enabled: boolean;
	animateOnHoverOnly: boolean;
	data: {
		decoration: ResolvedAvatarDecoration | null;
		nameplate: ResolvedNameplate | null;
		profileEffect: ResolvedProfileEffect | null;
		nameStyle: NameStyleConfig | null;
		customDecorationPath?: string | null;
		customNameplatePath?: string | null;
		customProfileEffectPath?: string | null;
		animatedAvatarPath?: string | null;
		animatedBannerPath?: string | null;
	};
}

export const MAX_CUSTOM_DECORATION_BYTES = 8 * 1024 * 1024;
export const MAX_CUSTOM_PROFILE_EFFECT_BYTES = 12 * 1024 * 1024;

export function resolveCosmeticAssetUrl(url?: string | null): string | undefined {
	if (!url) return undefined;
	const clean = url.trim();
	if (!clean) return undefined;
	if (clean.startsWith("/api/v1/cosmetics/")) {
		return resolveClientApiUrl(clean);
	}
	if (/^https?:\/\//i.test(clean)) {
		return clean;
	}
	return resolveClientApiUrl(clean);
}

export const listCosmeticPacksFn = createServerFn({ method: "GET" })
	.inputValidator(
		(input?: { includeDisabled?: boolean; type?: CosmeticItemType }) =>
			input ?? { includeDisabled: false },
	)
	.handler(async ({ data }): Promise<CosmeticsPacksResponse> => {
		const params = new URLSearchParams();
		if (data.includeDisabled) params.set("include_disabled", "true");
		if (data.type) params.set("type", data.type);
		const qs = params.toString() ? `?${params.toString()}` : "";
		const res = await rustFetch(`${getApiUrl()}/api/v1/cosmetics/packs${qs}`);
		const payload = (await res
			.json()
			.catch(() => null)) as CosmeticsPacksResponse | null;
		if (!res.ok || !payload || payload.ok === false) {
			throw new Error(
				payload?.error || `Falha ao listar pacotes (HTTP ${res.status})`,
			);
		}
		return payload;
	});

export const addCosmeticPackFn = createServerFn({ method: "POST" })
	.inputValidator((input: { url: string }) => input)
	.handler(async ({ data }): Promise<CosmeticPackSummary> => {
		const res = await rustFetch(`${getApiUrl()}/api/v1/cosmetics/packs`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ url: data.url }),
		});
		const payload = (await res.json().catch(() => null)) as {
			ok?: boolean;
			data?: CosmeticPackSummary;
			error?: string;
		} | null;
		if (!res.ok || payload?.ok === false || !payload?.data) {
			throw new Error(
				payload?.error || `Não foi possível adicionar pacote (HTTP ${res.status})`,
			);
		}
		return payload.data;
	});

export const refreshCosmeticPackFn = createServerFn({ method: "POST" })
	.inputValidator((packId: string) => packId)
	.handler(
		async ({
			data: packId,
		}): Promise<{ notModified: boolean; pack: CosmeticPackSummary }> => {
			const res = await rustFetch(
				`${getApiUrl()}/api/v1/cosmetics/packs/${encodeURIComponent(packId)}/refresh`,
				{ method: "POST" },
			);
			const payload = (await res.json().catch(() => null)) as {
				ok?: boolean;
				notModified?: boolean;
				data?: CosmeticPackSummary;
				error?: string;
			} | null;
			if (!res.ok || payload?.ok === false || !payload?.data) {
				throw new Error(
					payload?.error ||
						`Não foi possível atualizar pacote (HTTP ${res.status})`,
				);
			}
			return {
				notModified: Boolean(payload.notModified),
				pack: payload.data,
			};
		},
	);

export const toggleCosmeticPackFn = createServerFn({ method: "POST" })
	.inputValidator((input: { packId: string; enabled: boolean }) => input)
	.handler(async ({ data }): Promise<boolean> => {
		const res = await rustFetch(
			`${getApiUrl()}/api/v1/cosmetics/packs/${encodeURIComponent(data.packId)}`,
			{
				method: "PATCH",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ enabled: data.enabled }),
			},
		);
		const payload = (await res.json().catch(() => null)) as {
			ok?: boolean;
			enabled?: boolean;
			error?: string;
		} | null;
		if (!res.ok || payload?.ok === false) {
			throw new Error(
				payload?.error || `Falha ao alternar pacote (HTTP ${res.status})`,
			);
		}
		return Boolean(payload?.enabled);
	});

export const deleteCosmeticPackFn = createServerFn({ method: "POST" })
	.inputValidator((packId: string) => packId)
	.handler(
		async ({
			data: packId,
		}): Promise<{ deleted: boolean; prunedAssets: number }> => {
			const res = await rustFetch(
				`${getApiUrl()}/api/v1/cosmetics/packs/${encodeURIComponent(packId)}`,
				{ method: "DELETE" },
			);
			const payload = (await res.json().catch(() => null)) as {
				ok?: boolean;
				deleted?: boolean;
				prunedAssets?: number;
				error?: string;
			} | null;
			if (!res.ok || payload?.ok === false) {
				throw new Error(
					payload?.error || `Falha ao remover pacote (HTTP ${res.status})`,
				);
			}
			return {
				deleted: Boolean(payload?.deleted),
				prunedAssets: Number(payload?.prunedAssets ?? 0),
			};
		},
	);

export const equipPackDecorationFn = createServerFn({ method: "POST" })
	.inputValidator(
		(input: { profileId: string; packId: string; itemId: string }) => input,
	)
	.handler(async ({ data }): Promise<ResolvedAvatarDecoration | null> => {
		const res = await rustFetch(
			`${getApiUrl()}/api/v1/cosmetics/profiles/${encodeURIComponent(data.profileId)}/decoration`,
			{
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({
					packId: data.packId,
					itemId: data.itemId,
				}),
			},
		);
		const payload = (await res.json().catch(() => null)) as {
			ok?: boolean;
			data?: ResolvedAvatarDecoration | null;
			error?: string;
		} | null;
		if (!res.ok || payload?.ok === false) {
			throw new Error(
				payload?.error || `Falha ao equipar decoração (HTTP ${res.status})`,
			);
		}
		return payload?.data ?? null;
	});

export const unequipDecorationFn = createServerFn({ method: "POST" })
	.inputValidator((profileId: string) => profileId)
	.handler(async ({ data: profileId }): Promise<null> => {
		const res = await rustFetch(
			`${getApiUrl()}/api/v1/cosmetics/profiles/${encodeURIComponent(profileId)}/decoration`,
			{
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ clear: true }),
			},
		);
		const payload = (await res.json().catch(() => null)) as {
			ok?: boolean;
			error?: string;
		} | null;
		if (!res.ok || payload?.ok === false) {
			throw new Error(
				payload?.error || `Falha ao remover decoração (HTTP ${res.status})`,
			);
		}
		return null;
	});

export async function uploadCustomDecorationFile(
	profileId: string,
	file: File,
): Promise<ResolvedAvatarDecoration> {
	if (file.size <= 0) {
		throw new Error("Arquivo de decoração vazio");
	}
	if (file.size > MAX_CUSTOM_DECORATION_BYTES) {
		throw new Error("Arquivo excede o limite máximo de 8 MB");
	}
	const bytes = await file.arrayBuffer();
	const contentType =
		file.type && file.type.startsWith("image/")
			? file.type
			: "application/octet-stream";
	// Use standard HTTP fetch directly for binary payload (up to 8 MB) so it bypasses JSON IPC encoding.
	const res = await fetch(
		`${getApiUrl()}/api/v1/cosmetics/profiles/${encodeURIComponent(profileId)}/decoration`,
		{
			method: "POST",
			headers: { "content-type": contentType },
			body: bytes,
		},
	);
	const payload = (await res.json().catch(() => null)) as {
		ok?: boolean;
		data?: ResolvedAvatarDecoration;
		error?: string;
	} | null;
	if (!res.ok || payload?.ok === false || !payload?.data) {
		throw new Error(
			payload?.error || `Falha ao enviar decoração (HTTP ${res.status})`,
		);
	}
	return payload.data;
}

export const equipPackNameplateFn = createServerFn({ method: "POST" })
	.inputValidator(
		(input: { profileId: string; packId: string; itemId: string }) => input,
	)
	.handler(async ({ data }): Promise<ResolvedNameplate | null> => {
		const res = await rustFetch(
			`${getApiUrl()}/api/v1/cosmetics/profiles/${encodeURIComponent(data.profileId)}/nameplate`,
			{
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({
					packId: data.packId,
					itemId: data.itemId,
				}),
			},
		);
		const payload = (await res.json().catch(() => null)) as {
			ok?: boolean;
			data?: ResolvedNameplate | null;
			error?: string;
		} | null;
		if (!res.ok || payload?.ok === false) {
			throw new Error(
				payload?.error || `Falha ao equipar nameplate (HTTP ${res.status})`,
			);
		}
		return payload?.data ?? null;
	});

export const unequipNameplateFn = createServerFn({ method: "POST" })
	.inputValidator((profileId: string) => profileId)
	.handler(async ({ data: profileId }): Promise<null> => {
		const res = await rustFetch(
			`${getApiUrl()}/api/v1/cosmetics/profiles/${encodeURIComponent(profileId)}/nameplate`,
			{
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ clear: true }),
			},
		);
		const payload = (await res.json().catch(() => null)) as {
			ok?: boolean;
			error?: string;
		} | null;
		if (!res.ok || payload?.ok === false) {
			throw new Error(
				payload?.error || `Falha ao remover nameplate (HTTP ${res.status})`,
			);
		}
		return null;
	});

export async function uploadCustomNameplateFile(
	profileId: string,
	file: File,
): Promise<ResolvedNameplate> {
	if (file.size <= 0) {
		throw new Error("Arquivo de nameplate vazio");
	}
	if (file.size > MAX_CUSTOM_DECORATION_BYTES) {
		throw new Error("Arquivo excede o limite máximo de 8 MB");
	}
	const bytes = await file.arrayBuffer();
	const contentType =
		file.type &&
		(file.type.startsWith("image/") || file.type.startsWith("video/"))
			? file.type
			: "application/octet-stream";
	const res = await fetch(
		`${getApiUrl()}/api/v1/cosmetics/profiles/${encodeURIComponent(profileId)}/nameplate`,
		{
			method: "POST",
			headers: { "content-type": contentType },
			body: bytes,
		},
	);
	const payload = (await res.json().catch(() => null)) as {
		ok?: boolean;
		data?: ResolvedNameplate;
		error?: string;
	} | null;
	if (!res.ok || payload?.ok === false || !payload?.data) {
		throw new Error(
			payload?.error || `Falha ao enviar nameplate (HTTP ${res.status})`,
		);
	}
	return payload.data;
}

export const equipPackProfileEffectFn = createServerFn({ method: "POST" })
	.inputValidator(
		(input: { profileId: string; packId: string; itemId: string }) => input,
	)
	.handler(async ({ data }): Promise<ResolvedProfileEffect | null> => {
		const res = await rustFetch(
			`${getApiUrl()}/api/v1/cosmetics/profiles/${encodeURIComponent(data.profileId)}/profile-effect`,
			{
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({
					packId: data.packId,
					itemId: data.itemId,
				}),
			},
		);
		const payload = (await res.json().catch(() => null)) as {
			ok?: boolean;
			data?: ResolvedProfileEffect | null;
			error?: string;
		} | null;
		if (!res.ok || payload?.ok === false) {
			throw new Error(
				payload?.error ||
					`Falha ao equipar efeito de perfil (HTTP ${res.status})`,
			);
		}
		return payload?.data ?? null;
	});

export const unequipProfileEffectFn = createServerFn({ method: "POST" })
	.inputValidator((profileId: string) => profileId)
	.handler(async ({ data: profileId }): Promise<null> => {
		const res = await rustFetch(
			`${getApiUrl()}/api/v1/cosmetics/profiles/${encodeURIComponent(profileId)}/profile-effect`,
			{
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ clear: true }),
			},
		);
		const payload = (await res.json().catch(() => null)) as {
			ok?: boolean;
			error?: string;
		} | null;
		if (!res.ok || payload?.ok === false) {
			throw new Error(
				payload?.error ||
					`Falha ao remover efeito de perfil (HTTP ${res.status})`,
			);
		}
		return null;
	});

export async function uploadCustomProfileEffectFile(
	profileId: string,
	file: File,
): Promise<ResolvedProfileEffect> {
	if (file.size <= 0) {
		throw new Error("Arquivo de efeito vazio");
	}
	if (file.size > MAX_CUSTOM_PROFILE_EFFECT_BYTES) {
		throw new Error("Arquivo excede o limite máximo de 12 MB");
	}
	const bytes = await file.arrayBuffer();
	const contentType =
		file.type && file.type.startsWith("image/")
			? file.type
			: "application/octet-stream";
	const res = await fetch(
		`${getApiUrl()}/api/v1/cosmetics/profiles/${encodeURIComponent(profileId)}/profile-effect`,
		{
			method: "POST",
			headers: { "content-type": contentType },
			body: bytes,
		},
	);
	const payload = (await res.json().catch(() => null)) as {
		ok?: boolean;
		data?: ResolvedProfileEffect;
		error?: string;
	} | null;
	if (!res.ok || payload?.ok === false || !payload?.data) {
		throw new Error(
			payload?.error ||
				`Falha ao enviar efeito de perfil (HTTP ${res.status})`,
		);
	}
	return payload.data;
}

export const updateProfileNameStyleFn = createServerFn({ method: "POST" })
	.inputValidator(
		(input: { profileId: string; nameStyle: NameStyleConfig | null }) => input,
	)
	.handler(async ({ data }): Promise<NameStyleConfig | null> => {
		const res = await rustFetch(
			`${getApiUrl()}/api/v1/profiles/${encodeURIComponent(data.profileId)}/name-style`,
			{
				method: "PATCH",
				headers: { "content-type": "application/json" },
				body: JSON.stringify(data.nameStyle),
			},
		);
		const payload = (await res.json().catch(() => null)) as {
			ok?: boolean;
			nameStyle?: NameStyleConfig | null;
			data?: { nameStyle?: NameStyleConfig | null };
			error?: string;
		} | null;
		if (!res.ok || payload?.ok === false) {
			throw new Error(
				payload?.error ||
					`Falha ao salvar estilo de nome (HTTP ${res.status})`,
			);
		}
		return payload?.nameStyle ?? payload?.data?.nameStyle ?? null;
	});

export const listCosmeticFontsFn = createServerFn({ method: "GET" }).handler(
	async (): Promise<CosmeticFontInfo[]> => {
		const res = await rustFetch(`${getApiUrl()}/api/v1/cosmetics/fonts`);
		const payload = (await res.json().catch(() => null)) as {
			ok?: boolean;
			data?: CosmeticFontInfo[];
		} | null;
		if (!res.ok || payload?.ok === false) return [];
		return payload?.data ?? [];
	},
);

export const deleteCustomFontFn = createServerFn({ method: "POST" })
	.inputValidator((fontId: string) => fontId)
	.handler(async ({ data: fontId }): Promise<boolean> => {
		const cleanId = fontId.replace(/^custom:/, "");
		const res = await rustFetch(
			`${getApiUrl()}/api/v1/cosmetics/fonts/${encodeURIComponent(cleanId)}`,
			{ method: "DELETE" },
		);
		const payload = (await res.json().catch(() => null)) as {
			ok?: boolean;
			deleted?: boolean;
			error?: string;
		} | null;
		if (!res.ok || payload?.ok === false) {
			throw new Error(
				payload?.error || `Falha ao remover fonte (HTTP ${res.status})`,
			);
		}
		return Boolean(payload?.deleted);
	});

export async function uploadCustomFontFile(
	file: File,
): Promise<CosmeticFontInfo> {
	if (file.size > MAX_CUSTOM_FONT_BYTES) {
		throw new Error("A fonte excede o limite de 5 MB.");
	}
	const buf = await file.arrayBuffer();
	const res = await fetch(
		resolveClientApiUrl(
			`/api/v1/cosmetics/fonts?name=${encodeURIComponent(file.name)}`,
		),
		{
			method: "POST",
			headers: {
				"content-type": "application/octet-stream",
				"x-font-name": file.name,
			},
			body: buf,
		},
	);
	const payload = (await res.json().catch(() => null)) as {
		ok?: boolean;
		data?: CosmeticFontInfo;
		error?: string;
	} | null;
	if (!res.ok || payload?.ok === false || !payload?.data) {
		throw new Error(
			payload?.error || `Falha ao enviar fonte (HTTP ${res.status})`,
		);
	}
	return payload.data;
}

export const updateProfileThemeFn = createServerFn({ method: "POST" })
	.inputValidator(
		(input: { profileId: string; theme: ProfileTheme | null }) => input,
	)
	.handler(async ({ data }): Promise<ProfileTheme | null> => {
		const res = await rustFetch(
			`${getApiUrl()}/api/v1/profiles/${encodeURIComponent(data.profileId)}/theme`,
			{
				method: "PATCH",
				headers: { "content-type": "application/json" },
				body: JSON.stringify(data.theme),
			},
		);
		const payload = (await res.json().catch(() => null)) as {
			ok?: boolean;
			profileTheme?: ProfileTheme | null;
			error?: string;
		} | null;
		if (!res.ok || payload?.ok === false) {
			throw new Error(
				payload?.error ||
					`Falha ao salvar tema do perfil (HTTP ${res.status})`,
			);
		}
		return payload?.profileTheme ?? null;
	});
