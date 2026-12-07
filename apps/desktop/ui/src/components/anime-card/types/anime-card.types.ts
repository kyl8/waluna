export type AnimeCardData = {
	id: string | number;
	title?: string;
	titles?: {
		display: string;
		romaji?: string;
		english?: string;
		native?: string;
		portuguese?: string;
	};
	ids?: {
		anilist: number;
		mal?: number;
		tvdb?: number;
		tmdb?: string;
		anidb?: number;
		kitsu?: number;
		animePlanet?: string;
	};
	titleRomaji?: string;
	titleEnglish?: string;
	coverImage?: string;
	image?: string;
	bannerImage?: string;
	banner?: string;
	artwork?: {
		cover?: string;
		coverSmall?: string;
		coverMedium?: string;
		coverLarge?: string;
		banner?: string;
		poster?: string;
		fanart?: string;
		fanartNoLogo?: string;
		fanartNoLogo2?: string;
		logo?: string;
		color?: string;
	};
	year?: number | string;
	season?: string;
	seasonLabel?: string;
	format?: string;
	formatLabel?: string;
	type?: string;
	episodes?: number;
	score?: number;
	description?: string;
	synopsis?: string;
	genres?: string[];
	trailer?: { id?: string; site?: string; thumbnail?: string };
	trailerNormalized?: { site: "youtube"; id: string; thumbnail?: string };
	trailerId?: string;
	sourceType?: string;
	status?: string;
	statusLabel?: string;
	rank?: number;
};

export type NormalizedAnimeCardData = {
	id: string;
	title: string;
	logo?: string;
	cover: string;
	banner: string;
	yearLabel: string;
	formatLabel: string;
	episodesLabel: string;
	seasonYearLabel: string;
	scoreLabel: string;
	description: string;
	genres: string[];
	trailerId?: string;
};

export interface AnimeCardProps {
	anime: AnimeCardData;
	rank?: number;
	sourceOverride?: string;
	className?: string;
	trailerPreviewsEnabled?: boolean;
	eagerPoster?: boolean;
	onWatch?: (anime: AnimeCardData) => void;
}
