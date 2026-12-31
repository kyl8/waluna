import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
	ArrowLeftRight,
	Check,
	Loader2,
	Palette,
	RotateCcw,
	Wand2,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useProfileCustomizationsEnabled } from "@/hooks/useProfileCustomizations";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { type ProfileTheme, updateProfileThemeFn } from "@/server/cosmetics";
import type { UserProfile } from "@/server/profiles";
import {
	DEFAULT_PROFILE_THEME,
	extractThemeColorsFromImage,
	isValidHexColor,
	PROFILE_THEME_PRESETS,
} from "../utils/profile-theme";
import { parseProfileMediaFraming } from "../utils/profile-media-framing";

interface ProfileThemePickerProps {
	profile: UserProfile;
	draftBanner?: string;
	draftAvatar?: string;
	draftTheme: ProfileTheme;
	onDraftThemeChange: (next: ProfileTheme) => void;
}

export function ProfileThemePicker({
	profile,
	draftBanner,
	draftAvatar,
	draftTheme,
	onDraftThemeChange,
}: ProfileThemePickerProps) {
	const { t } = useI18n();
	const enabled = useProfileCustomizationsEnabled();
	const queryClient = useQueryClient();
	const [primaryText, setPrimaryText] = useState(draftTheme.primaryColor);
	const [accentText, setAccentText] = useState(draftTheme.accentColor);
	const [extracting, setExtracting] = useState(false);
	const saveTimerRef = useRef<number | null>(null);

	useEffect(() => {
		setPrimaryText(draftTheme.primaryColor);
		setAccentText(draftTheme.accentColor);
	}, [draftTheme.primaryColor, draftTheme.accentColor]);

	useEffect(
		() => () => {
			if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
		},
		[],
	);

	const saveMutation = useMutation({
		mutationFn: (nextTheme: ProfileTheme) =>
			updateProfileThemeFn({
				data: { profileId: profile.id, theme: nextTheme },
			}),
		onSuccess: () => {
			void queryClient.invalidateQueries({ queryKey: ["profiles"] });
		},
		onError: (err) => {
			toast.error(
				err instanceof Error ? err.message : t("cosmetics.theme.saveError"),
			);
		},
	});

	const commitTheme = useCallback(
		(next: ProfileTheme, immediate = false) => {
			onDraftThemeChange(next);
			if (saveTimerRef.current) {
				window.clearTimeout(saveTimerRef.current);
				saveTimerRef.current = null;
			}
			if (immediate) {
				saveMutation.mutate(next);
			} else {
				saveTimerRef.current = window.setTimeout(() => {
					saveMutation.mutate(next);
				}, 220);
			}
		},
		[onDraftThemeChange, saveMutation],
	);

	const handleColorChange = (
		slot: "primaryColor" | "accentColor",
		raw: string,
		immediate = false,
	) => {
		const trimmed = raw.trim();
		if (slot === "primaryColor") setPrimaryText(trimmed);
		else setAccentText(trimmed);
		if (!isValidHexColor(trimmed)) return;
		commitTheme(
			{
				...draftTheme,
				enabled: true,
				[slot]: trimmed.toLowerCase(),
				presetId: null,
			},
			immediate,
		);
	};

	const handleSwapColors = () => {
		commitTheme(
			{
				...draftTheme,
				enabled: true,
				primaryColor: draftTheme.accentColor,
				accentColor: draftTheme.primaryColor,
				presetId: null,
			},
			true,
		);
	};

	const handleIntensityChange = (val: number) => {
		const clamped = Math.max(0.2, Math.min(1.0, val));
		commitTheme(
			{
				...draftTheme,
				enabled: true,
				intensity: clamped,
			},
			false,
		);
	};

	const handleReset = () => {
		commitTheme(
			{
				...DEFAULT_PROFILE_THEME,
				primaryColor: draftTheme.primaryColor,
				accentColor: draftTheme.accentColor,
				enabled: false,
				presetId: "default-dark",
			},
			true,
		);
	};

	const handleMatchBanner = async () => {
		const bannerSource = parseProfileMediaFraming(
			draftBanner ?? profile.banner,
		).url;
		const avatarSource =
			draftAvatar && !draftAvatar.startsWith("waluna://avatar/")
				? parseProfileMediaFraming(draftAvatar).url
				: profile.avatar && !profile.avatar.startsWith("waluna://avatar/")
					? parseProfileMediaFraming(profile.avatar).url
					: undefined;
		const source = bannerSource || avatarSource;
		if (!source) {
			toast.error(t("cosmetics.theme.noBannerToMatch"));
			return;
		}
		setExtracting(true);
		try {
			const extracted = await extractThemeColorsFromImage(source);
			if (!extracted) {
				toast.error(t("cosmetics.theme.matchError"));
				return;
			}
			commitTheme(
				{
					enabled: true,
					primaryColor: extracted.primaryColor,
					accentColor: extracted.accentColor,
					intensity: draftTheme.intensity || 0.85,
					presetId: null,
				},
				true,
			);
			toast.success(t("cosmetics.theme.matchSuccess"));
		} finally {
			setExtracting(false);
		}
	};

	if (!enabled) return null;

	const intensityPct = Math.round((draftTheme.intensity ?? 0.85) * 100);

	return (
		<div className="space-y-4 font-sans">
			{/* Top Action Row: Match Banner Colors + Reset */}
			<div className="flex flex-wrap items-center gap-2">
				<button
					type="button"
					disabled={extracting || saveMutation.isPending}
					onClick={() => void handleMatchBanner()}
					className="inline-flex h-9 flex-1 transform-gpu items-center justify-center gap-2 rounded-xl bg-white/[0.06] px-3.5 text-xs font-medium text-zinc-100 transition-[background-color,transform] duration-150 ease-out hover:bg-white/[0.11] active:scale-[0.98] disabled:opacity-50"
				>
					{extracting ? (
						<Loader2 className="size-3.5 animate-spin" />
					) : (
						<Wand2 className="size-3.5" />
					)}
					<span>{t("cosmetics.theme.matchBanner")}</span>
				</button>
				<button
					type="button"
					disabled={saveMutation.isPending || !draftTheme.enabled}
					onClick={handleReset}
					className="inline-flex h-9 shrink-0 transform-gpu items-center gap-1.5 rounded-xl bg-white/[0.035] px-3 text-xs font-medium text-zinc-400 transition-[background-color,color,transform] duration-150 ease-out hover:bg-white/[0.08] hover:text-zinc-100 active:scale-[0.97] disabled:opacity-40"
				>
					<RotateCcw className="size-3.5" />
					<span>{t("cosmetics.theme.reset")}</span>
				</button>
			</div>

			{/* Primary & Accent Color Controls + Swap */}
			<div className="rounded-2xl bg-white/[0.025] p-3.5">
				<div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2.5">
					{/* Primary Color */}
					<div className="space-y-1.5">
						<label className="block text-[11px] font-medium text-zinc-400">
							{t("cosmetics.theme.primaryColor")}
						</label>
						<div className="flex h-9 items-center gap-2 rounded-xl bg-white/[0.04] px-2.5">
							<input
								type="color"
								aria-label={t("cosmetics.theme.primaryColor")}
								value={
									isValidHexColor(draftTheme.primaryColor)
										? draftTheme.primaryColor
										: "#7f1d1d"
								}
								onChange={(e) =>
									handleColorChange("primaryColor", e.target.value, false)
								}
								className="size-5 shrink-0 cursor-pointer rounded-md border-0 bg-transparent p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-md [&::-webkit-color-swatch]:border-0"
							/>
							<input
								type="text"
								value={primaryText}
								maxLength={7}
								onChange={(e) =>
									handleColorChange("primaryColor", e.target.value, false)
								}
								className="w-full bg-transparent font-sans text-xs font-medium tracking-wide text-zinc-100 uppercase outline-none"
							/>
						</div>
					</div>

					{/* Swap Top/Bottom */}
					<button
						type="button"
						onClick={handleSwapColors}
						title={t("cosmetics.theme.swap")}
						aria-label={t("cosmetics.theme.swap")}
						className="inline-flex size-9 shrink-0 transform-gpu items-center justify-center rounded-xl bg-white/[0.04] text-zinc-400 transition-[background-color,color,transform] duration-150 ease-out hover:bg-white/[0.09] hover:text-zinc-100 active:scale-[0.94]"
					>
						<ArrowLeftRight className="size-3.5" />
					</button>

					{/* Accent Color */}
					<div className="space-y-1.5">
						<label className="block text-[11px] font-medium text-zinc-400">
							{t("cosmetics.theme.accentColor")}
						</label>
						<div className="flex h-9 items-center gap-2 rounded-xl bg-white/[0.04] px-2.5">
							<input
								type="color"
								aria-label={t("cosmetics.theme.accentColor")}
								value={
									isValidHexColor(draftTheme.accentColor)
										? draftTheme.accentColor
										: "#1e3a8a"
								}
								onChange={(e) =>
									handleColorChange("accentColor", e.target.value, false)
								}
								className="size-5 shrink-0 cursor-pointer rounded-md border-0 bg-transparent p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-md [&::-webkit-color-swatch]:border-0"
							/>
							<input
								type="text"
								value={accentText}
								maxLength={7}
								onChange={(e) =>
									handleColorChange("accentColor", e.target.value, false)
								}
								className="w-full bg-transparent font-sans text-xs font-medium tracking-wide text-zinc-100 uppercase outline-none"
							/>
						</div>
					</div>
				</div>

				{/* Intensity Slider */}
				<div className="mt-4 space-y-1.5">
					<div className="flex items-center justify-between text-[11px]">
						<span className="font-medium text-zinc-400">
							{t("cosmetics.theme.intensity")}
						</span>
						<span className="font-sans text-[11px] font-medium tabular-nums text-zinc-300">{intensityPct}%</span>
					</div>
					<input
						type="range"
						min={20}
						max={100}
						step={1}
						value={intensityPct}
						onChange={(e) =>
							handleIntensityChange(Number(e.target.value) / 100)
						}
						aria-label={t("cosmetics.theme.intensity")}
						className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/[0.09] accent-zinc-200"
					/>
				</div>
			</div>

			{/* Curated Presets */}
			<div className="space-y-2">
				<div className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-zinc-400">
					<Palette className="size-3.5" />
					<span>{t("cosmetics.theme.presets")}</span>
				</div>
				<div className="grid grid-cols-2 gap-2">
					{PROFILE_THEME_PRESETS.map((preset) => {
						const isSelected = preset.enabled
							? draftTheme.enabled &&
								(draftTheme.presetId === preset.id ||
									(draftTheme.primaryColor.toLowerCase() ===
										preset.primaryColor.toLowerCase() &&
										draftTheme.accentColor.toLowerCase() ===
											preset.accentColor.toLowerCase()))
							: !draftTheme.enabled;

						return (
							<button
								key={preset.id}
								type="button"
								onClick={() =>
									commitTheme(
										{
											enabled: preset.enabled,
											primaryColor: preset.primaryColor,
											accentColor: preset.accentColor,
											intensity: preset.intensity,
											presetId: preset.id,
										},
										true,
									)
								}
								className={cn(
									"group relative flex transform-gpu items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-[transform,background-color] duration-150 ease-out hover:-translate-y-0.5 active:scale-[0.98]",
									isSelected
										? "bg-white/[0.1]"
										: "bg-white/[0.025] hover:bg-white/[0.06]",
								)}
							>
								<span
									className="size-7 shrink-0 rounded-lg shadow-inner"
									style={{
										backgroundImage: preset.enabled
											? `linear-gradient(160deg, ${preset.primaryColor} 0%, ${preset.accentColor} 100%)`
											: "linear-gradient(160deg, #18181b 0%, #09090b 100%)",
									}}
								/>
								<span className="min-w-0 flex-1 truncate text-xs font-medium text-zinc-100">
									{t(preset.nameKey)}
								</span>
								{isSelected && (
									<span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-zinc-200 text-zinc-950">
										<Check className="size-2.5" strokeWidth={2.75} />
									</span>
								)}
							</button>
						);
					})}
				</div>
			</div>
		</div>
	);
}
