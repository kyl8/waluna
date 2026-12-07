type ProfileAvatar = {
	id: string;
	name: string;
	accent: string;
	sourcePlugin?: string;
};

type ProfileAvatarGroup = {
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

export function getFallbackAvatar(
	index: number,
	groups: ProfileAvatarGroup[] = [],
) {
	const all = groups.flatMap((group) => group.avatars);
	return all[index % all.length]?.id || DEFAULT_PROFILE_AVATAR;
}
