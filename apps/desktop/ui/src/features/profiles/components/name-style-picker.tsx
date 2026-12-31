import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	Check,
	Loader2,
	RotateCcw,
	Shuffle,
	Sparkles,
	Trash2,
	Type,
	Upload,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useProfileCustomizationsEnabled } from "@/hooks/useProfileCustomizations";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
	type CosmeticFontInfo,
	deleteCustomFontFn,
	listCosmeticFontsFn,
	MAX_CUSTOM_FONT_BYTES,
	type NameStyleConfig,
	type NameStyleEffect,
	updateProfileNameStyleFn,
	uploadCustomFontFile,
} from "@/server/cosmetics";
import type { UserProfile } from "@/server/profiles";
import {
	BUILTIN_NAME_FONTS,
	ensureCustomFontLoaded,
	generateSurpriseNameStyle,
	LAIN_COLOR_PALETTES,
	NAME_STYLE_EFFECTS,
	NAME_STYLE_PRESETS,
	resolveNameFontFamily,
} from "../utils/name-style";
import { isValidHexColor } from "../utils/profile-theme";
import { ProfileAvatarView } from "./profile-avatar-view";
import { StyledUsername } from "./styled-username";

interface NameStylePickerProps {
	profile: UserProfile;
	previewName: string;
	draftStyle: NameStyleConfig | null;
	onDraftStyleChange: (next: NameStyleConfig | null) => void;
}

const DEFAULT_ACTIVE_STYLE: NameStyleConfig = {
	effect: "solid",
	colors: ["#ffffff"],
	font: "default",
	glowIntensity: 1.0,
	speed: 1.0,
	presetId: null,
};

export function NameStylePicker({
	profile,
	previewName,
	draftStyle,
	onDraftStyleChange,
}: NameStylePickerProps) {
	const { t } = useI18n();
	const enabled = useProfileCustomizationsEnabled();
	const queryClient = useQueryClient();
	const fontInputRef = useRef<HTMLInputElement | null>(null);
	const saveTimerRef = useRef<number | null>(null);
	const [fontFilter, setFontFilter] = useState<"all" | "discord" | "lain" | "custom">("all");

	const fontsQuery = useQuery({
		queryKey: ["cosmetic-fonts"],
		queryFn: () => listCosmeticFontsFn(),
		enabled,
		staleTime: 60_000,
	});

	const customFonts = useMemo(
		() => (fontsQuery.data ?? []).filter((f) => f.isCustom),
		[fontsQuery.data],
	);

	useEffect(() => {
		for (const f of customFonts) {
			void ensureCustomFontLoaded(f.id, f.url);
		}
	}, [customFonts]);

	useEffect(
		() => () => {
			if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
		},
		[],
	);

	const saveMutation = useMutation({
		mutationFn: (nextStyle: NameStyleConfig | null) =>
			updateProfileNameStyleFn({
				data: { profileId: profile.id, nameStyle: nextStyle },
			}),
		onSuccess: () => {
			void queryClient.invalidateQueries({ queryKey: ["profiles"] });
		},
		onError: (err) => {
			toast.error(
				err instanceof Error ? err.message : t("cosmetics.nameStyle.saveError"),
			);
		},
	});

	const uploadFontMutation = useMutation({
		mutationFn: (file: File) => uploadCustomFontFile(file),
		onSuccess: async (font: CosmeticFontInfo) => {
			await ensureCustomFontLoaded(font.id, font.url);
			void queryClient.invalidateQueries({ queryKey: ["cosmetic-fonts"] });
			const base = draftStyle ?? { ...DEFAULT_ACTIVE_STYLE };
			commitStyle({ ...base, font: font.id, presetId: null }, true);
			toast.success(t("cosmetics.nameStyle.fontUploaded", { name: font.name }));
		},
		onError: (err) => {
			toast.error(
				err instanceof Error ? err.message : t("cosmetics.nameStyle.fontUploadError"),
			);
		},
	});

	const deleteFontMutation = useMutation({
		mutationFn: (fontId: string) => deleteCustomFontFn({ data: fontId }),
		onSuccess: (_ok, removedId) => {
			void queryClient.invalidateQueries({ queryKey: ["cosmetic-fonts"] });
			if (draftStyle?.font === removedId) {
				commitStyle({ ...draftStyle, font: "default", presetId: null }, true);
			}
		},
	});

	const commitStyle = useCallback(
		(next: NameStyleConfig | null, immediate = false) => {
			onDraftStyleChange(next);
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
		[onDraftStyleChange, saveMutation],
	);

	if (!enabled) return null;

	const current = draftStyle ?? {
		effect: "none" as NameStyleEffect,
		colors: ["#ffffff"],
		font: "default",
		glowIntensity: 1.0,
		speed: 1.0,
		presetId: null,
	};

	const activeEffectMeta = NAME_STYLE_EFFECTS.find(
		(e) => e.id === current.effect,
	);
	const colorSlotCount = activeEffectMeta?.colorSlots ?? 1;
	const activeColors =
		colorSlotCount > 0
			? Array.from(
					{ length: colorSlotCount },
					(_, i) =>
						current.colors[i] ??
						activeEffectMeta?.defaultColors[i] ??
						activeEffectMeta?.defaultColors[0] ??
						"#ffffff",
				)
			: [];

	const handleSelectEffect = (effectId: NameStyleEffect) => {
		const meta = NAME_STYLE_EFFECTS.find((e) => e.id === effectId);
		const slots = Math.max(1, meta?.colorSlots ?? 1);
		const nextColors = Array.from(
			{ length: slots },
			(_, i) =>
				current.colors[i] ??
				meta?.defaultColors[i] ??
				meta?.defaultColors[0] ??
				"#ffffff",
		);
		commitStyle(
			{
				...current,
				effect: effectId,
				colors: nextColors,
				presetId: null,
			},
			true,
		);
	};

	const handleSelectFont = (fontId: string) => {
		const next: NameStyleConfig = {
			...current,
			effect: current.effect === "none" ? "solid" : current.effect,
			colors: current.colors.length > 0 ? current.colors : ["#ffffff"],
			font: fontId,
			presetId: null,
		};
		commitStyle(next, true);
	};

	const handleColorSlot = (idx: number, raw: string) => {
		if (!isValidHexColor(raw)) return;
		const nextColors = [...activeColors];
		nextColors[idx] = raw.toLowerCase();
		commitStyle(
			{
				...current,
				effect: current.effect === "none" ? "solid" : current.effect,
				colors: nextColors,
				presetId: null,
			},
			false,
		);
	};

	const handleApplyPalette = (paletteColors: string[]) => {
		const slots = Math.max(1, colorSlotCount);
		const nextColors = Array.from(
			{ length: slots },
			(_, i) => paletteColors[i % paletteColors.length],
		);
		commitStyle(
			{
				...current,
				effect: current.effect === "none" ? "gradient" : current.effect,
				colors: nextColors,
				presetId: null,
			},
			true,
		);
	};

	const handleSurprise = () => {
		const allFontIds = [
			...BUILTIN_NAME_FONTS.map((f) => f.id),
			...customFonts.map((f) => f.id),
		];
		commitStyle(generateSurpriseNameStyle(allFontIds), true);
	};

	const handleFontFile = (e: React.ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		e.target.value = "";
		if (!file) return;
		if (file.size > MAX_CUSTOM_FONT_BYTES) {
			toast.error(t("cosmetics.nameStyle.fontSizeLimit"));
			return;
		}
		uploadFontMutation.mutate(file);
	};

	const displayName = previewName.trim() || profile.name;
	const glowPct = Math.round((current.glowIntensity ?? 1.0) * 100);
	const speedVal = Number((current.speed ?? 1.0).toFixed(2));
	const outlineEnabled = Boolean(current.outline?.enabled);
	const outlineColor = current.outline?.color || "#141418";
	const outlineWidth = current.outline?.width ?? 2.0;

	const visibleFonts = useMemo(() => {
		const list: Array<{
			id: string;
			label: string;
			family: string;
			category: "discord" | "lain" | "custom";
			isCustom?: boolean;
		}> = [
			...BUILTIN_NAME_FONTS.map((f) => ({
				id: f.id,
				label: f.label,
				family: f.fontFamily,
				category: f.category,
			})),
			...customFonts.map((f) => ({
				id: f.id,
				label: f.name,
				family: resolveNameFontFamily(f.id),
				category: "custom" as const,
				isCustom: true,
			})),
		];
		if (fontFilter === "all") return list;
		return list.filter((f) => f.category === fontFilter);
	}, [customFonts, fontFilter]);

	return (
		<div className="space-y-4 font-sans">
			{/* Dual Live Preview: Profile Header (22px) + WatchTogether Chat Row (14px) */}
			<div className="rounded-2xl bg-black/35 p-4 text-center">
				<div className="flex min-h-[44px] items-center justify-center">
					<StyledUsername
						name={displayName}
						style={draftStyle}
						forceAnimate
						className="text-[22px] font-bold leading-tight"
					/>
				</div>
				<div className="mt-3 flex items-center justify-center gap-2 rounded-xl bg-white/[0.035] px-3 py-2 text-left">
					<ProfileAvatarView
						name={displayName}
						avatar={profile.avatar}
						accentColor={profile.accentColor}
						decoration={profile.avatarDecoration}
						size="xs"
					/>
					<div className="min-w-0 flex-1 text-xs leading-snug">
						<StyledUsername
							name={displayName}
							style={draftStyle}
							forceAnimate
							className="text-[13px] font-semibold"
						/>
						<span className="ml-2 text-zinc-400">
							{t("cosmetics.nameStyle.chatPreviewSample")}
						</span>
					</div>
				</div>
			</div>

			{/* Top Actions: Surprise Me + Upload Font + Reset */}
			<div className="flex flex-wrap items-center justify-center gap-2">
				<button
					type="button"
					onClick={handleSurprise}
					className="inline-flex h-9 flex-1 transform-gpu items-center justify-center gap-1.5 rounded-xl bg-white/[0.07] px-3 text-xs font-medium text-zinc-100 transition-[background-color,transform] duration-150 ease-out hover:bg-white/[0.12] active:scale-[0.98]"
				>
					<Shuffle className="size-3.5" />
					<span>{t("cosmetics.nameStyle.surpriseMe")}</span>
				</button>
				<button
					type="button"
					disabled={uploadFontMutation.isPending}
					onClick={() => fontInputRef.current?.click()}
					className="inline-flex h-9 shrink-0 transform-gpu items-center gap-1.5 rounded-xl bg-white/[0.05] px-3 text-xs font-medium text-zinc-200 transition-[background-color,transform] duration-150 ease-out hover:bg-white/[0.1] active:scale-[0.97] disabled:opacity-50"
				>
					{uploadFontMutation.isPending ? (
						<Loader2 className="size-3.5 animate-spin" />
					) : (
						<Upload className="size-3.5" />
					)}
					<span>{t("cosmetics.nameStyle.uploadFont")}</span>
				</button>
				<input
					ref={fontInputRef}
					type="file"
					accept=".ttf,.otf,.woff2,font/ttf,font/otf,font/woff2"
					onChange={handleFontFile}
					className="hidden"
				/>
				<button
					type="button"
					disabled={!draftStyle}
					onClick={() => commitStyle(null, true)}
					className="inline-flex h-9 shrink-0 transform-gpu items-center gap-1.5 rounded-xl bg-white/[0.035] px-3 text-xs font-medium text-zinc-400 transition-[background-color,color,transform] duration-150 ease-out hover:bg-white/[0.08] hover:text-zinc-100 active:scale-[0.97] disabled:opacity-40"
				>
					<RotateCcw className="size-3.5" />
					<span>{t("cosmetics.theme.reset")}</span>
				</button>
			</div>

			{/* Quick Presets */}
			<div className="space-y-2">
				<div className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-zinc-400">
					<Sparkles className="size-3.5" />
					<span>{t("cosmetics.nameStyle.presets")}</span>
				</div>
				<div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
					{NAME_STYLE_PRESETS.map((preset) => {
						const selected = preset.config
							? draftStyle?.presetId === preset.id
							: !draftStyle;
						return (
							<button
								key={preset.id}
								type="button"
								onClick={() => commitStyle(preset.config, true)}
								className={cn(
									"relative flex flex-col items-center justify-center gap-0.5 rounded-xl px-2.5 py-2 text-center transition-[transform,background-color] duration-150 ease-out hover:-translate-y-0.5 active:scale-[0.97]",
									selected
										? "bg-white/[0.12]"
										: "bg-white/[0.03] hover:bg-white/[0.065]",
								)}
							>
								<StyledUsername
									name={displayName.slice(0, 12)}
									style={preset.config}
									interactive={false}
									className="max-w-full truncate text-[13px] font-semibold"
								/>
								<span className="truncate text-[10px] text-zinc-400">
									{preset.label}
								</span>
							</button>
						);
					})}
				</div>
			</div>

			{/* Effects Selector (Discord Styles + Custom Animated) */}
			<div className="space-y-2">
				<p className="text-center text-[11px] font-medium text-zinc-400">
					{t("cosmetics.nameStyle.effectsDiscord")}
				</p>
				<div className="flex flex-wrap items-center justify-center gap-1.5">
					{NAME_STYLE_EFFECTS.filter((e) => e.group === "discord").map(
						(eff) => {
							const selected = current.effect === eff.id;
							return (
								<button
									key={eff.id}
									type="button"
									onClick={() => handleSelectEffect(eff.id)}
									className={cn(
										"h-8 rounded-lg px-2.5 text-[11.5px] font-medium transition-colors",
										selected
											? "bg-zinc-100 text-zinc-950"
											: "bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09] hover:text-white",
									)}
								>
									{eff.label}
								</button>
							);
						},
					)}
				</div>
				<p className="pt-1 text-center text-[11px] font-medium text-zinc-400">
					{t("cosmetics.nameStyle.effectsCustom")}
				</p>
				<div className="flex flex-wrap items-center justify-center gap-1.5">
					{NAME_STYLE_EFFECTS.filter((e) => e.group === "custom").map((eff) => {
						const selected = current.effect === eff.id;
						return (
							<button
								key={eff.id}
								type="button"
								onClick={() => handleSelectEffect(eff.id)}
								className={cn(
									"h-8 rounded-lg px-2.5 text-[11.5px] font-medium transition-colors",
									selected
										? "bg-zinc-100 text-zinc-950"
										: "bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09] hover:text-white",
								)}
							>
								{eff.label}
							</button>
						);
					})}
				</div>
			</div>

			{/* Dynamic Color Pickers + Serial Experiments Lain Palettes */}
			{activeColors.length > 0 && (
				<div className="space-y-3 rounded-2xl bg-white/[0.025] p-3.5">
					<div className="flex flex-wrap items-center justify-center gap-2">
						{activeColors.map((hex, i) => (
							<label
								key={i}
								className="flex h-9 cursor-pointer items-center gap-2 rounded-xl bg-white/[0.045] px-2.5"
							>
								<input
									type="color"
									value={isValidHexColor(hex) ? hex : "#ffffff"}
									onChange={(e) => handleColorSlot(i, e.target.value)}
									className="size-5 shrink-0 cursor-pointer rounded-md border-0 bg-transparent p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-md [&::-webkit-color-swatch]:border-0"
								/>
								<span className="text-[11px] font-medium uppercase text-zinc-200">
									{hex}
								</span>
							</label>
						))}
					</div>

					{/* Lain Palettes quick swatches */}
					<div className="space-y-1.5">
						<p className="text-center text-[10.5px] font-medium text-zinc-400">
							{t("cosmetics.nameStyle.lainPalettes")}
						</p>
						<div className="flex flex-wrap items-center justify-center gap-1.5">
							{LAIN_COLOR_PALETTES.map((pal) => (
								<button
									key={pal.id}
									type="button"
									onClick={() => handleApplyPalette(pal.colors)}
									className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.04] px-2.5 py-1.5 text-[10.5px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.09] hover:text-white"
								>
									<span className="flex -space-x-1">
										{pal.colors.slice(0, 3).map((c, idx) => (
											<span
												key={idx}
												className="size-3 rounded-full ring-1 ring-black/60"
												style={{ backgroundColor: c }}
											/>
										))}
									</span>
									<span>{pal.name}</span>
								</button>
							))}
						</div>
					</div>
				</div>
			)}

			{/* Fonts Picker (Discord + Lain + Custom) */}
			<div className="space-y-2.5">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-400">
						<Type className="size-3.5" />
						<span>{t("cosmetics.nameStyle.fonts")}</span>
					</div>
					<div className="flex items-center gap-1">
						{(["all", "discord", "lain", "custom"] as const).map((tab) => (
							<button
								key={tab}
								type="button"
								onClick={() => setFontFilter(tab)}
								className={cn(
									"rounded-lg px-2 py-1 text-[10.5px] font-medium transition-colors",
									fontFilter === tab
										? "bg-zinc-200 text-zinc-950"
										: "bg-white/[0.035] text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-200",
								)}
							>
								{tab === "all"
									? t("cosmetics.cat.allNameplates")
									: tab === "discord"
										? "Discord"
										: tab === "lain"
											? "Lain"
											: t("cosmetics.nameStyle.customFonts")}
							</button>
						))}
					</div>
				</div>

				<div className="grid max-h-[196px] grid-cols-2 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-3">
					{visibleFonts.map((f) => {
						const selected = (current.font || "default") === f.id;
						return (
							<div
								key={f.id}
								className={cn(
									"group relative flex items-center justify-between rounded-xl transition-colors",
									selected
										? "bg-white/[0.12]"
										: "bg-white/[0.03] hover:bg-white/[0.07]",
								)}
							>
								<button
									type="button"
									onClick={() => handleSelectFont(f.id)}
									className="flex min-w-0 flex-1 flex-col items-center justify-center px-2.5 py-2 text-center"
								>
									<span
										style={{ fontFamily: f.family }}
										className="max-w-full truncate text-[14px] font-semibold text-zinc-100"
									>
										{displayName.slice(0, 12)}
									</span>
									<span className="mt-0.5 max-w-full truncate text-[10px] text-zinc-400">
										{f.label}
									</span>
								</button>
								{selected && !f.isCustom && (
									<span className="pointer-events-none absolute right-1.5 top-1.5 flex size-4 items-center justify-center rounded-full bg-zinc-200 text-zinc-950">
										<Check className="size-2.5" strokeWidth={2.75} />
									</span>
								)}
								{f.isCustom && (
									<button
										type="button"
										onClick={() => deleteFontMutation.mutate(f.id)}
										title={t("common.delete")}
										className="mr-1.5 flex size-6 shrink-0 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-red-500/15 hover:text-red-300"
									>
										<Trash2 className="size-3" />
									</button>
								)}
							</div>
						);
					})}
				</div>
			</div>

			{/* Outline + Glow Intensity + Animation Speed */}
			<div className="space-y-3 rounded-2xl bg-white/[0.025] p-3.5">
				<div className="flex items-center justify-between gap-2">
					<span className="text-[11px] font-medium text-zinc-300">
						{t("cosmetics.nameStyle.outline")}
					</span>
					<div className="flex items-center gap-2">
						{outlineEnabled && (
							<input
								type="color"
								value={isValidHexColor(outlineColor) ? outlineColor : "#141418"}
								onChange={(e) =>
									commitStyle(
										{
											...current,
											outline: {
												enabled: true,
												color: e.target.value.toLowerCase(),
												width: outlineWidth,
											},
											presetId: null,
										},
										false,
									)
								}
								className="size-6 cursor-pointer rounded-md border-0 bg-transparent p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-md [&::-webkit-color-swatch]:border-0"
							/>
						)}
						<button
							type="button"
							role="switch"
							aria-checked={outlineEnabled}
							onClick={() =>
								commitStyle(
									{
										...current,
										outline: {
											enabled: !outlineEnabled,
											color: outlineColor,
											width: outlineWidth,
										},
										presetId: null,
									},
									true,
								)
							}
							className={cn(
								"relative inline-flex h-5 w-9 items-center rounded-full transition-colors",
								outlineEnabled ? "bg-zinc-200" : "bg-white/[0.12]",
							)}
						>
							<span
								className={cn(
									"inline-block size-3.5 rounded-full transition-transform",
									outlineEnabled
										? "translate-x-4 bg-zinc-950"
										: "translate-x-1 bg-zinc-400",
								)}
							/>
						</button>
					</div>
				</div>

				{outlineEnabled && (
					<div className="space-y-1">
						<div className="flex justify-between text-[10.5px] text-zinc-400">
							<span>{t("cosmetics.nameStyle.outlineWidth")}</span>
							<span className="tabular-nums text-zinc-300">
								{outlineWidth.toFixed(1)}px
							</span>
						</div>
						<input
							type="range"
							min={10}
							max={40}
							step={1}
							value={Math.round(outlineWidth * 10)}
							onChange={(e) =>
								commitStyle(
									{
										...current,
										outline: {
											enabled: true,
											color: outlineColor,
											width: Number(e.target.value) / 10,
										},
										presetId: null,
									},
									false,
								)
							}
							className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/[0.09] accent-zinc-200"
						/>
					</div>
				)}

				<div className="grid grid-cols-2 gap-3">
					<div className="space-y-1">
						<div className="flex justify-between text-[10.5px] text-zinc-400">
							<span>{t("cosmetics.nameStyle.glowIntensity")}</span>
							<span className="tabular-nums text-zinc-300">{glowPct}%</span>
						</div>
						<input
							type="range"
							min={50}
							max={150}
							step={5}
							value={glowPct}
							onChange={(e) =>
								commitStyle(
									{
										...current,
										glowIntensity: Number(e.target.value) / 100,
										presetId: null,
									},
									false,
								)
							}
							className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/[0.09] accent-zinc-200"
						/>
					</div>
					<div className="space-y-1">
						<div className="flex justify-between text-[10.5px] text-zinc-400">
							<span>{t("cosmetics.nameStyle.speed")}</span>
							<span className="tabular-nums text-zinc-300">{speedVal}x</span>
						</div>
						<input
							type="range"
							min={50}
							max={200}
							step={10}
							value={Math.round(speedVal * 100)}
							onChange={(e) =>
								commitStyle(
									{
										...current,
										speed: Number(e.target.value) / 100,
										presetId: null,
									},
									false,
								)
							}
							className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/[0.09] accent-zinc-200"
						/>
					</div>
				</div>
			</div>
		</div>
	);
}
