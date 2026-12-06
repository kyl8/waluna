export interface CaptionAppearance {
	color: "white" | "yellow" | "cyan" | "green" | "pink";
	size: "sm" | "md" | "lg" | "xl";
	bg: "none" | "semi" | "solid";
	position: "bottom" | "top";
	bold: boolean;
}

export const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

export const CAPTION_COLORS: {
	id: CaptionAppearance["color"];
	label: string;
	hex: string;
}[] = [
	{ id: "white", label: "Branco", hex: "#ffffff" },
	{ id: "yellow", label: "Amarelo", hex: "#fcd34d" },
	{ id: "cyan", label: "Ciano", hex: "#67e8f9" },
	{ id: "green", label: "Verde", hex: "#86efac" },
	{ id: "pink", label: "Rosa", hex: "#f9a8d4" },
];

export const CAPTION_SIZES: {
	id: CaptionAppearance["size"];
	label: string;
	cls: string;
}[] = [
	{ id: "sm", label: "Pequeno", cls: "text-[13px] md:text-[15px]" },
	{ id: "md", label: "Médio", cls: "text-[16px] md:text-[18px]" },
	{ id: "lg", label: "Grande", cls: "text-[20px] md:text-[24px]" },
	{ id: "xl", label: "Extra Grande", cls: "text-[26px] md:text-[32px]" },
];

export const CAPTION_BGS: {
	id: CaptionAppearance["bg"];
	label: string;
	cls: string;
}[] = [
	{ id: "none", label: "Sem fundo", cls: "" },
	{ id: "semi", label: "Semi-transparente", cls: "caption-bg-semi" },
	{ id: "solid", label: "Sólido", cls: "caption-bg-solid" },
];

export const ASS_SIZE_SCALE: Record<CaptionAppearance["size"], number> = {
	sm: 0.82,
	md: 1,
	lg: 1.2,
	xl: 1.38,
};
