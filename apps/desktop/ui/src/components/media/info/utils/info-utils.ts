export function extractYouTubeId(url: string): string | null {
	try {
		const parsed = new URL(url);
		if (parsed.hostname.includes("youtube.com")) {
			if (parsed.pathname.includes("/embed/")) {
				return parsed.pathname.split("/").pop() || null;
			}
			return parsed.searchParams.get("v");
		}
		if (parsed.hostname.includes("youtu.be")) return parsed.pathname.slice(1);
	} catch {
		// Ignore malformed trailer URLs from upstream metadata.
	}
	return null;
}

export function heroImageOf(anime: {
	artwork?: {
		poster?: string;
		banner?: string;
		fanart?: string;
		fanartNoLogo?: string;
		fanartNoLogo2?: string;
	};
	fanartLogoless?: string;
	bannerImage?: string;
	coverImage?: string;
}) {
	return (
		anime.artwork?.fanartNoLogo ||
		anime.artwork?.fanartNoLogo2 ||
		anime.artwork?.fanart ||
		anime.fanartLogoless ||
		anime.bannerImage ||
		anime.artwork?.banner ||
		anime.coverImage ||
		""
	);
}

export function tabLabel(tab: string) {
	if (tab === "Relations") return "Details";
	if (tab === "Recommendations") return "More Like This";
	return tab;
}
