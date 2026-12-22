export type ProfileAvatar = {
	id: string;
	name: string;
	accent: string;
	sourcePlugin?: string;
};

export type ProfileAvatarGroup = {
	title: string;
	avatars: ProfileAvatar[];
	sourcePlugin?: string;
};

export const PROFILE_ACCENTS = [
	"oklch(0.74 0.13 32)",
	"oklch(0.75 0.11 145)",
	"oklch(0.72 0.13 255)",
	"oklch(0.78 0.1 82)",
	"oklch(0.71 0.14 330)",
	"oklch(0.75 0.1 205)",
	"oklch(0.72 0.12 18)",
	"oklch(0.73 0.1 285)",
];

export const DEFAULT_PROFILE_AVATAR = "waluna://avatar/default";

function isBrandLogoGroup(title: string) {
	return title.trim().toLowerCase() === "crunchyroll";
}

export function getFallbackAvatarSelection(
	index: number,
	groups: ProfileAvatarGroup[] = [],
): { avatar: string; accentColor: string } {
	const animeGroups = groups.filter(
		(group) => !isBrandLogoGroup(group.title) && group.avatars.length > 0,
	);
	const pool = (animeGroups.length > 0 ? animeGroups : groups).flatMap(
		(group) => group.avatars,
	);
	if (pool.length === 0) {
		return {
			avatar: DEFAULT_PROFILE_AVATAR,
			accentColor: PROFILE_ACCENTS[index % PROFILE_ACCENTS.length],
		};
	}
	const picked = pool[Math.abs(index) % pool.length];
	return {
		avatar: picked.id,
		accentColor: picked.accent || PROFILE_ACCENTS[index % PROFILE_ACCENTS.length],
	};
}

export function getFallbackAvatar(
	index: number,
	groups: ProfileAvatarGroup[] = [],
) {
	return getFallbackAvatarSelection(index, groups).avatar;
}
