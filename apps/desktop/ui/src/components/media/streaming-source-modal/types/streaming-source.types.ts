export interface StreamingSourceModalProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	animeTitle: string;
	animeLogo?: string;
	animeRomajiTitle?: string;
	aliases?: string[];
	sourceAnime?: Record<string, unknown>;
	episodeNumber: number;
	animeId: string;
	infoSource?: string;
}
