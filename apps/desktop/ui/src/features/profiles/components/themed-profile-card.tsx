import { memo, type ReactNode, useMemo } from "react";
import { useProfileCosmeticsSettings } from "@/hooks/useProfileCustomizations";
import { cn } from "@/lib/utils";
import type { ProfileTheme } from "@/server/cosmetics";
import { computeProfileThemeTokens } from "../utils/profile-theme";

interface ThemedProfileCardProps {
	theme?: ProfileTheme | null;
	/** Gradient rim border thickness in pixels (default 1.5px, matches Discord Nitro cards). */
	rimWidth?: number;
	roundedClassName?: string;
	className?: string;
	innerClassName?: string;
	children: ReactNode;
}

/**
 * Discord Nitro-style themed profile container:
 * - Renders a subtle gradient rim border (`primaryColor` -> `accentColor`) + vertical gradient body
 *   underneath a luminance-adapted dark glass scrim.
 * - Exposes `--profile-primary`, `--profile-accent`, `--profile-surface`, `--profile-pill-bg`,
 *   `--profile-pill-border`, `--profile-border`, `--profile-text`, `--profile-text-muted`.
 * - Immediately reverts to Waluna's default dark monochromatic card when `enable_profile_cosmetics` is OFF.
 */
export const ThemedProfileCard = memo(function ThemedProfileCard({
	theme,
	rimWidth = 1.5,
	roundedClassName = "rounded-2xl",
	className,
	innerClassName,
	children,
}: ThemedProfileCardProps) {
	const { enableProfileCosmetics } = useProfileCosmeticsSettings();
	const tokens = useMemo(
		() => computeProfileThemeTokens(theme, enableProfileCosmetics),
		[theme, enableProfileCosmetics],
	);

	if (!tokens.isThemed) {
		return (
			<div
				data-profile-themed="false"
				className={cn(
					"relative flex flex-col overflow-hidden bg-[#111115]",
					roundedClassName,
					className,
					innerClassName,
				)}
			>
				{children}
			</div>
		);
	}

	return (
		<div
			data-profile-themed="true"
			style={{
				...tokens.cssVars,
				padding: `${rimWidth}px`,
				backgroundImage: tokens.rimGradient,
			}}
			className={cn("relative overflow-hidden", roundedClassName, className)}
		>
			<div
				style={{
					backgroundImage: tokens.bodyGradient,
					borderRadius: `calc(1rem - ${rimWidth}px)`,
				}}
				className={cn(
					"relative flex size-full flex-col overflow-hidden",
					innerClassName,
				)}
			>
				{children}
			</div>
		</div>
	);
});

/**
 * Seamless banner-to-body fade overlay that melts the banner bottom into the card's
 * themed primary surface color (or `#111115` when unthemed).
 */
export const ThemedBannerFade = memo(function ThemedBannerFade({
	theme,
	className,
}: {
	theme?: ProfileTheme | null;
	className?: string;
}) {
	const { enableProfileCosmetics } = useProfileCosmeticsSettings();
	const tokens = useMemo(
		() => computeProfileThemeTokens(theme, enableProfileCosmetics),
		[theme, enableProfileCosmetics],
	);
	return (
		<div
			aria-hidden="true"
			style={{ backgroundImage: tokens.bannerFadeGradient }}
			className={cn("pointer-events-none absolute inset-x-0 bottom-0 h-16", className)}
		/>
	);
});
