import { type CSSProperties, memo, useEffect, useMemo } from "react";
import { useProfileCosmeticsSettings } from "@/hooks/useProfileCustomizations";
import { cn } from "@/lib/utils";
import type { NameStyleConfig } from "@/server/cosmetics";
import {
	contrastAdjustForDarkBg,
	deriveDiscordNamePalette,
	ensureCustomFontLoaded,
	isNameStyleActive,
	NAME_STYLE_EFFECTS,
	resolveNameFontFamily,
} from "../utils/name-style";

export interface StyledUsernameProps {
	name: string;
	style?: NameStyleConfig | null;
	/** Optional visual size preset; inherits parent font-size if omitted. */
	size?: "xs" | "sm" | "md" | "lg" | "xl";
	/** Allow hover-only animation trigger when enabled in Settings. */
	interactive?: boolean;
	/** Force animations active (e.g. inside the live editor preview). */
	forceAnimate?: boolean;
	className?: string;
}

const SIZE_CLASSES: Record<NonNullable<StyledUsernameProps["size"]>, string> = {
	xs: "text-xs",
	sm: "text-sm",
	md: "text-base",
	lg: "text-xl",
	xl: "text-2xl",
};

const SPARKLE_POSITIONS = [
	{ top: "-22%", left: "-4%", delay: "0s", size: 9 },
	{ top: "55%", left: "42%", delay: "0.7s", size: 8 },
	{ top: "-18%", right: "-5%", delay: "1.35s", size: 10 },
];

export const StyledUsername = memo(function StyledUsername({
	name,
	style,
	size,
	interactive = true,
	forceAnimate = false,
	className,
}: StyledUsernameProps) {
	const { enableProfileCosmetics, animateCosmeticsOnHoverOnly } =
		useProfileCosmeticsSettings();

	const active = enableProfileCosmetics && isNameStyleActive(style);
	const fontId = active ? style?.font : undefined;

	useEffect(() => {
		if (fontId && fontId.startsWith("custom:")) {
			void ensureCustomFontLoaded(fontId);
		}
	}, [fontId]);

	const computed = useMemo(() => {
		if (!active || !style) return null;
		const effect = style.effect || "none";
		const meta = NAME_STYLE_EFFECTS.find((e) => e.id === effect);
		const rawColors =
			style.colors && style.colors.length > 0
				? style.colors
				: meta?.defaultColors ?? ["#ffffff"];
		const adjusted = rawColors.map((c) =>
			contrastAdjustForDarkBg(
				c,
				effect === "gradient" || effect === "prism" ? 2.5 : 3.0,
			),
		);
		const mainHex = adjusted[0] || "#ffffff";
		const palette = deriveDiscordNamePalette(mainHex);
		const speed = Math.max(0.5, Math.min(2.0, style.speed || 1.0));
		const glow = Math.max(0.5, Math.min(1.5, style.glowIntensity ?? 1.0));

		const gradientStops =
			adjusted.length <= 1
				? `${palette.light1} 10%, ${palette.main} 90%`
				: adjusted
						.map((c, i) => `${c} ${Math.round(10 + (80 * i) / (adjusted.length - 1))}%`)
						.join(", ");

		const prismLoop = [...adjusted, adjusted[0]];
		const prismStops = prismLoop
			.map((c, i) => `${c} ${((100 * i) / (prismLoop.length - 1)).toFixed(2)}%`)
			.join(", ");

		const auroraBase =
			adjusted.length >= 2
				? adjusted
				: [palette.main, palette.light2, palette.dark1];
		const auroraLoop = [...auroraBase, auroraBase[0]];
		const auroraStops = auroraLoop
			.map((c, i) => `${c} ${((100 * i) / (auroraLoop.length - 1)).toFixed(2)}%`)
			.join(", ");

		const outline = style.outline?.enabled
			? {
					color: style.outline.color || "#141418",
					width: Math.max(1.0, Math.min(4.0, style.outline.width || 2.0)),
				}
			: null;

		const cssVars: CSSProperties = {
			fontFamily: resolveNameFontFamily(style.font),
			"--wns-main": palette.main,
			"--wns-light1": palette.light1,
			"--wns-light2": palette.light2,
			"--wns-dark1": palette.dark1,
			"--wns-dark2": palette.dark2,
			"--wns-toon-stroke": outline?.color || palette.toonStroke,
			"--wns-neon-stroke": palette.neonStroke,
			"--wns-gradient-stops": gradientStops,
			"--wns-prism-stops": prismStops,
			"--wns-aurora-stops": auroraStops,
			"--wns-speed": String(speed),
			"--wns-glow": String(glow),
			...(outline
				? {
						"--wns-outline-color": outline.color,
						"--wns-outline-width": `${(outline.width * 2).toFixed(1)}px`,
					}
				: {}),
		} as CSSProperties;

		return {
			effect,
			colors: adjusted,
			palette,
			outline,
			cssVars,
		};
	}, [active, style]);

	if (!computed) {
		return (
			<span
				data-name-style="none"
				className={cn(
					"text-zinc-50",
					size && SIZE_CLASSES[size],
					className,
				)}
			>
				{name}
			</span>
		);
	}

	const hoverOnly = !forceAnimate && interactive && animateCosmeticsOnHoverOnly;
	const { effect, colors, outline, cssVars } = computed;
	const hasCustomOutline = Boolean(outline && effect !== "toon" && effect !== "pop");
	const effectClass =
		effect === "none" ? "text-zinc-50" : `waluna-ns-${effect}`;

	const renderGummyChars = () => {
		const chars = Array.from(name);
		const candy =
			colors.length >= 2
				? colors
				: ["#ff6b6b", "#facc15", "#4ade80", "#60a5fa"];
		return chars.map((ch, idx) => (
			<span
				// biome-ignore lint/suspicious/noArrayIndexKey: static glyph sequence
				key={idx}
				className="waluna-ns-gummy-letter"
				style={
					{
						color: candy[idx % candy.length],
						"--wns-char-i": String(idx),
					} as CSSProperties
				}
			>
				{ch}
			</span>
		));
	};

	return (
		<span
			data-name-style={effect}
			data-name-font={style?.font || "default"}
			data-hover-only={hoverOnly ? "true" : "false"}
			style={cssVars}
			className={cn(
				"waluna-ns-root",
				size && SIZE_CLASSES[size],
				className,
			)}
		>
			<span className="waluna-ns-stack">
				{/* Dual-layer crisp outer stroke for Toon, Pop shadow, or custom Outline */}
				{effect === "toon" && (
					<span aria-hidden="true" className="waluna-ns-toon-back">
						{name}
					</span>
				)}
				{effect === "pop" && (
					<span
						aria-hidden="true"
						className="waluna-ns-pop-shadow waluna-ns-anim-shadow"
					>
						{name}
					</span>
				)}
				{hasCustomOutline && (
					<span aria-hidden="true" className="waluna-ns-outline-back">
						{name}
					</span>
				)}

				<span className={cn("relative z-0 waluna-ns-anim", effectClass)}>
					{effect === "gummy" ? renderGummyChars() : name}
				</span>

				{/* Subtle vector SVG star sparkles (zero layout shift) */}
				{effect === "sparkles" &&
					SPARKLE_POSITIONS.map((sp, i) => (
						<svg
							key={i}
							aria-hidden="true"
							viewBox="0 0 24 24"
							width={sp.size}
							height={sp.size}
							className="waluna-ns-sparkle"
							style={{
								top: sp.top,
								left: sp.left,
								right: sp.right,
								animationDelay: sp.delay,
								color: colors[i % colors.length] || "#fde047",
							}}
						>
							<path
								fill="currentColor"
								d="M12 1.5l2.35 7.15L21.5 11l-7.15 2.35L12 20.5l-2.35-7.15L2.5 11l7.15-2.35z"
							/>
						</svg>
					))}
			</span>
		</span>
	);
});
