import type { TranslationKey } from "@/lib/i18n";

export interface CaptionAppearance {
	color: "white" | "yellow" | "cyan" | "green" | "pink";
	size: "sm" | "md" | "lg" | "xl";
	bg: "none" | "semi" | "solid";
	position: "bottom" | "top";
	bold: boolean;
}

export const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

export const CAPTION_SIZES: {
	id: CaptionAppearance["size"];
	labelKey: TranslationKey;
	cls: string;
}[] = [
	{
		id: "sm",
		labelKey: "player.captions.size.sm",
		cls: "text-[13px] md:text-[15px]",
	},
	{
		id: "md",
		labelKey: "player.captions.size.md",
		cls: "text-[16px] md:text-[18px]",
	},
	{
		id: "lg",
		labelKey: "player.captions.size.lg",
		cls: "text-[20px] md:text-[24px]",
	},
	{
		id: "xl",
		labelKey: "player.captions.size.xl",
		cls: "text-[26px] md:text-[32px]",
	},
];

export const ASS_SIZE_SCALE: Record<CaptionAppearance["size"], number> = {
	sm: 0.82,
	md: 1,
	lg: 1.2,
	xl: 1.38,
};
