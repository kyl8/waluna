import {
	Compass,
	Crosshair,
	Crown,
	Eye,
	Feather,
	Flame,
	Hexagon,
	Moon,
	Scale,
	Sparkles,
	Star,
	Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { ProfileBadgeRarity } from "@/server/profiles";

interface AnimeBadgeEmblemProps {
	badgeId: string;
	rarity?: ProfileBadgeRarity;
	unlocked?: boolean;
	size?: "sm" | "md";
	className?: string;
}

const BADGE_ICON_MAP = {
	first_dive: Compass,
	night_owl: Eye,
	marathon: Zap,
	genre_explorer: Sparkles,
	critic: Feather,
	completionist: Hexagon,
	century: Star,
	tempest: Crown,
	spiral_power: Flame,
	ergastulum: Crosshair,
	quindecim: Scale,
	frieren_journey: Moon,
} as const;

const RARITY_ICON_TONE: Record<ProfileBadgeRarity, string> = {
	common: "text-zinc-200",
	rare: "text-sky-200/90",
	epic: "text-violet-200/90",
	mythic: "text-amber-200/95",
};

const RARITY_SURFACE_TONE: Record<ProfileBadgeRarity, string> = {
	common: "bg-white/[0.045] ring-white/[0.07]",
	rare: "bg-sky-400/[0.06] ring-sky-300/[0.14]",
	epic: "bg-violet-400/[0.06] ring-violet-300/[0.14]",
	mythic: "bg-amber-400/[0.07] ring-amber-300/[0.16]",
};

/**
 * Clean, minimalist Waluna badge icon inside a frosted monochrome/rarity-tinted medallion.
 */
export function AnimeBadgeEmblem({
	badgeId,
	rarity = "common",
	unlocked = true,
	size = "md",
	className,
}: AnimeBadgeEmblemProps) {
	const Icon =
		BADGE_ICON_MAP[badgeId as keyof typeof BADGE_ICON_MAP] ?? Sparkles;

	if (size === "sm") {
		return (
			<Icon
				strokeWidth={1.75}
				aria-hidden="true"
				className={cn(
					"size-3 shrink-0",
					unlocked ? RARITY_ICON_TONE[rarity] : "text-zinc-600",
					className,
				)}
			/>
		);
	}

	return (
		<span
			aria-hidden="true"
			className={cn(
				"flex size-9 shrink-0 items-center justify-center rounded-xl ring-1 transition-colors duration-150",
				unlocked
					? RARITY_SURFACE_TONE[rarity]
					: "bg-white/[0.025] ring-white/[0.05]",
				className,
			)}
		>
			<Icon
				strokeWidth={1.65}
				className={cn(
					"size-4",
					unlocked ? RARITY_ICON_TONE[rarity] : "text-zinc-600",
				)}
			/>
		</span>
	);
}
