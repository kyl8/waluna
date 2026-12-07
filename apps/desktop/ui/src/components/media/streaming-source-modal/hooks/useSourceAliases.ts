import { useMemo } from "react";

export function useSourceAliases(
	animeTitle: string,
	animeRomajiTitle?: string,
	providedAliases: string[] = [],
) {
	return useMemo(() => {
		const candidates = [animeRomajiTitle, animeTitle, ...providedAliases]
			.filter(Boolean)
			.map((title) => String(title).trim())
			.flatMap((title) => {
				const base = [title];

				if (title.includes(":")) base.push(title.split(":")[0].trim());
				if (title.includes("-")) base.push(title.split("-")[0].trim());

				return base;
			});

		return [...new Set(candidates)].filter(Boolean);
	}, [animeRomajiTitle, animeTitle, providedAliases]);
}
