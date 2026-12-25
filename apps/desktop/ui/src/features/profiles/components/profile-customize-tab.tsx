import {
	CaseSensitive,
	Check,
	CircleDot,
	Crown,
	Lock,
	Palette,
	Sparkles,
	Tag,
	Type,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useProfileStats, useUpdateProfile } from "@/hooks/useProfiles";
import { cn } from "@/lib/utils";
import type { ProfileCosmetics, UserProfile } from "@/server/profiles";
import {
	AVATAR_FRAMES,
	type AvatarFrameId,
	BANNER_EFFECTS,
	type BannerEffectId,
	formatUnlockRequirement,
	getFontStyle,
	isCosmeticUnlocked,
	LAIN_LEVEL_TITLES,
	NAME_STYLES,
	type NameStyleId,
	PROFILE_FONTS,
	type ProfileFontId,
	resolveProfileAppearance,
} from "../constants/profile-cosmetics";
import {
	getProfileMediaImageStyle,
	parseProfileMediaFraming,
} from "../utils/profile-media-framing";
import {
	ProfileAvatarView,
	resolveProfileMediaUrl,
} from "./profile-avatar-view";
import { ProfileBannerParticles } from "./profile-banner-particles";
import {
	ProfileDisplayName,
	ProfileOwnerBadge,
	ProfileStyledTitle,
} from "./profile-display-name";

type CustomizeCategory = "frames" | "names" | "fonts" | "titles" | "particles";

export function ProfileCustomizeTab({ profile }: { profile: UserProfile }) {
	const [category, setCategory] = useState<CustomizeCategory>("frames");
	const statsQuery = useProfileStats(profile.id);
	const updateProfile = useUpdateProfile();
	const stats = statsQuery.data;

	const currentCosmetics: ProfileCosmetics = profile.cosmetics ?? {};
	const appearance = useMemo(
		() => resolveProfileAppearance(profile, stats),
		[profile, stats],
	);

	const effectiveLevel = appearance.level;
	const badges = stats?.badges;
	const watchedAnimeIds = stats?.watchedAnimeIds;
	const unlockedAll = appearance.unlockedAll;

	const parsedBanner = useMemo(
		() => parseProfileMediaFraming(profile.banner),
		[profile.banner],
	);
	const bannerUrl = resolveProfileMediaUrl(parsedBanner.url);
	const bannerStyle = useMemo(
		() => getProfileMediaImageStyle(parsedBanner.framing),
		[parsedBanner.framing],
	);

	const applyCosmetics = (patch: Partial<ProfileCosmetics>) => {
		const next: ProfileCosmetics = {
			...currentCosmetics,
			...patch,
		};
		updateProfile.mutate(
			{ id: profile.id, cosmetics: next },
			{
				onError: (err) =>
					toast.error(
						err instanceof Error
							? err.message
							: "Não foi possível salvar personalização",
					),
			},
		);
	};

	const categories: Array<{
		id: CustomizeCategory;
		label: string;
		icon: typeof Sparkles;
	}> = [
		{ id: "frames", label: "Molduras", icon: CircleDot },
		{ id: "names", label: "Cores", icon: Type },
		{ id: "fonts", label: "Fontes", icon: CaseSensitive },
		{ id: "titles", label: "Títulos", icon: Tag },
		{ id: "particles", label: "Partículas", icon: Sparkles },
	];

	const hasCustomFrame = Boolean(currentCosmetics.customFrameColor);
	const hasCustomName = Boolean(currentCosmetics.customNameColor);
	const hasCustomTitle = Boolean(currentCosmetics.customTitle?.trim());

	return (
		<div className="mx-auto max-w-4xl space-y-5">
			{/* Clean Live Preview Card */}
			<section className="waluna-profile-card relative overflow-hidden rounded-2xl bg-[#101013]">
				<div className="relative h-48 overflow-hidden bg-zinc-950">
					{bannerUrl ? (
						<img
							src={bannerUrl}
							alt=""
							style={{
								...bannerStyle,
								WebkitMaskImage:
									"linear-gradient(to bottom, rgba(0,0,0,0.9) 0%, rgba(0,0,0,0.48) 55%, rgba(0,0,0,0) 100%)",
								maskImage:
									"linear-gradient(to bottom, rgba(0,0,0,0.9) 0%, rgba(0,0,0,0.48) 55%, rgba(0,0,0,0) 100%)",
							}}
							className="size-full object-cover opacity-55"
						/>
					) : (
						<div className="size-full bg-gradient-to-b from-zinc-900/70 to-zinc-950" />
					)}
					<ProfileBannerParticles
						effect={appearance.bannerEffect}
						accentColor={profile.accentColor}
					/>
					<div className="absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
						<ProfileAvatarView
							name={profile.name}
							avatar={profile.avatar}
							accentColor={profile.accentColor}
							cosmetics={currentCosmetics}
							frameVariant="full"
							size="lg"
						/>
						<div className="mt-3 flex flex-wrap items-center justify-center gap-2">
							<ProfileDisplayName
								name={profile.name}
								cosmetics={currentCosmetics}
								className="text-xl font-bold tracking-tight"
							/>
							{appearance.ownerBadge && (
								<ProfileOwnerBadge
									label={appearance.ownerBadge}
									cosmetics={currentCosmetics}
								/>
							)}
						</div>
						<p className="mt-1 flex items-center gap-1.5 text-xs">
							<span className="font-mono text-[10.5px] font-medium text-zinc-400">
								{appearance.levelLabel}
							</span>
							<span aria-hidden="true" className="text-zinc-600">
								·
							</span>
							<ProfileStyledTitle
								title={appearance.title}
								cosmetics={currentCosmetics}
								className="font-medium"
							/>
						</p>
					</div>
				</div>

				{/* Compact XP strip */}
				{stats?.level && (
					<div className="flex items-center justify-between gap-4 border-t border-white/[0.05] px-5 py-2.5 text-[11px] text-zinc-500">
						<span className="tabular-nums">
							{stats.level.xp.toLocaleString("pt-BR")} XP
						</span>
						<div className="flex max-w-xs flex-1 items-center gap-2">
							<div className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
								<div
									className="h-full origin-left transform-gpu rounded-full bg-zinc-200 transition-transform duration-300"
									style={{
										transform: `scaleX(${Math.max(0.02, stats.level.progressPercent / 100)})`,
									}}
								/>
							</div>
							<span className="tabular-nums text-[10px] text-zinc-400">
								{stats.level.currentLevelXp}/{stats.level.nextLevelXp}
							</span>
						</div>
						{unlockedAll && (
							<span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-300/90">
								<Palette className="size-3" />
								Tudo liberado
							</span>
						)}
					</div>
				)}
			</section>

			{/* Category Switcher */}
			<div className="flex justify-center">
				<div className="inline-flex flex-wrap items-center justify-center gap-1 rounded-xl bg-white/[0.03] p-1">
					{categories.map((cat) => {
						const Icon = cat.icon;
						const active = category === cat.id;
						return (
							<button
								key={cat.id}
								type="button"
								onClick={() => setCategory(cat.id)}
								className={cn(
									"inline-flex h-8 transform-gpu items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-[background-color,color,transform] duration-150 active:scale-[0.97]",
									active
										? "bg-zinc-200 text-zinc-950"
										: "text-zinc-400 hover:text-zinc-100",
								)}
							>
								<Icon className="size-3.5" />
								<span>{cat.label}</span>
							</button>
						);
					})}
				</div>
			</div>

			{/* Frames Grid */}
			{category === "frames" && (
				<div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
					{hasCustomFrame && (
						<button
							type="button"
							onClick={() => applyCosmetics({ avatarFrame: "custom" })}
							className={cn(
								"flex flex-col items-center gap-3 rounded-2xl p-4 text-center transition-[background-color,transform] duration-150 hover:-translate-y-0.5 active:scale-[0.98]",
								appearance.avatarFrame === "custom"
									? "bg-white/[0.08] ring-1 ring-zinc-200/40"
									: "bg-white/[0.025] hover:bg-white/[0.05]",
							)}
						>
							<ProfileAvatarView
								name={profile.name}
								avatar={profile.avatar}
								accentColor={profile.accentColor}
								cosmetics={{ ...currentCosmetics, avatarFrame: "custom" }}
								frameVariant="compact"
								size="md"
							/>
							<div>
								<p className="text-xs font-semibold text-zinc-100">
									Exclusiva (Custom)
								</p>
								<p className="mt-0.5 text-[10.5px] text-amber-300/80">
									Criada no Debug
								</p>
							</div>
						</button>
					)}

					{AVATAR_FRAMES.map((frame) => {
						const unlocked = isCosmeticUnlocked(
							frame,
							effectiveLevel,
							badges,
							unlockedAll,
							watchedAnimeIds,
						);
						const selected = appearance.avatarFrame === frame.id;
						return (
							<button
								key={frame.id}
								type="button"
								disabled={!unlocked || updateProfile.isPending}
								onClick={() =>
									applyCosmetics({ avatarFrame: frame.id as AvatarFrameId })
								}
								className={cn(
									"relative flex flex-col items-center gap-3 rounded-2xl p-4 text-center transition-[background-color,transform,opacity] duration-150",
									selected
										? "bg-white/[0.08] ring-1 ring-zinc-200/40"
										: unlocked
											? "bg-white/[0.025] hover:-translate-y-0.5 hover:bg-white/[0.05] active:scale-[0.98]"
											: "cursor-not-allowed bg-white/[0.015] opacity-45",
								)}
							>
								{selected && (
									<span className="absolute right-2.5 top-2.5 flex size-5 items-center justify-center rounded-full bg-zinc-200 text-zinc-950">
										<Check className="size-3 stroke-[2.5]" />
									</span>
								)}
								{!unlocked && (
									<span className="absolute right-2 top-2 inline-flex max-w-[90%] items-center gap-1 truncate rounded-full bg-white/[0.06] px-2 py-0.5 text-[9.5px] text-zinc-400">
										<Lock className="size-2.5 shrink-0" />
										<span className="truncate">
											{formatUnlockRequirement(frame, badges)}
										</span>
									</span>
								)}
								<ProfileAvatarView
									name={profile.name}
									avatar={profile.avatar}
									accentColor={profile.accentColor}
									cosmetics={{ ...currentCosmetics, avatarFrame: frame.id }}
									frameVariant={frame.id === "none" ? "none" : "compact"}
									size="md"
								/>
								<div>
									<p className="text-xs font-semibold text-zinc-100">
										{frame.name}
									</p>
									<p className="mt-0.5 text-[10.5px] text-zinc-500">
										{frame.description}
									</p>
								</div>
							</button>
						);
					})}
				</div>
			)}

			{/* Name Color / Gradient Styles Grid */}
			{category === "names" && (
				<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
					{hasCustomName && (
						<button
							type="button"
							onClick={() => applyCosmetics({ nameStyle: "custom" })}
							className={cn(
								"relative flex flex-col items-center justify-center gap-1.5 rounded-2xl px-4 py-5 text-center transition-[background-color,transform] duration-150 hover:-translate-y-0.5",
								appearance.nameStyle === "custom"
									? "bg-white/[0.08] ring-1 ring-zinc-200/40"
									: "bg-white/[0.025] hover:bg-white/[0.05]",
							)}
						>
							<ProfileDisplayName
								name={profile.name}
								cosmetics={{ ...currentCosmetics, nameStyle: "custom" }}
								className="text-lg font-bold tracking-tight"
							/>
							<span className="text-[10.5px] text-amber-300/80">
								Estilo exclusivo (Debug)
							</span>
						</button>
					)}

					{NAME_STYLES.map((style) => {
						const unlocked = isCosmeticUnlocked(
							style,
							effectiveLevel,
							badges,
							unlockedAll,
							watchedAnimeIds,
						);
						const selected = appearance.nameStyle === style.id;
						return (
							<button
								key={style.id}
								type="button"
								disabled={!unlocked || updateProfile.isPending}
								onClick={() =>
									applyCosmetics({ nameStyle: style.id as NameStyleId })
								}
								className={cn(
									"relative flex flex-col items-center justify-center gap-1.5 rounded-2xl px-4 py-5 text-center transition-[background-color,transform,opacity] duration-150",
									selected
										? "bg-white/[0.08] ring-1 ring-zinc-200/40"
										: unlocked
											? "bg-white/[0.025] hover:-translate-y-0.5 hover:bg-white/[0.05] active:scale-[0.98]"
											: "cursor-not-allowed bg-white/[0.015] opacity-45",
								)}
							>
								{selected && (
									<span className="absolute right-2.5 top-2.5 flex size-5 items-center justify-center rounded-full bg-zinc-200 text-zinc-950">
										<Check className="size-3 stroke-[2.5]" />
									</span>
								)}
								{!unlocked && (
									<span className="absolute right-2 top-2 inline-flex max-w-[85%] items-center gap-1 truncate rounded-full bg-white/[0.06] px-2 py-0.5 text-[9.5px] text-zinc-400">
										<Lock className="size-2.5 shrink-0" />
										<span className="truncate">
											{formatUnlockRequirement(style, badges)}
										</span>
									</span>
								)}
								<ProfileDisplayName
									name={profile.name}
									cosmetics={{ ...currentCosmetics, nameStyle: style.id }}
									className="text-lg font-bold tracking-tight"
								/>
								<span className="text-[11px] font-medium text-zinc-300">
									{style.name}
								</span>
								<span className="text-[10.5px] text-zinc-500">
									{style.description}
								</span>
							</button>
						);
					})}
				</div>
			)}

			{/* Anime / Aesthetic Display Fonts Grid (Discord Display Name Fonts!) */}
			{category === "fonts" && (
				<div className="space-y-4">
					<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
						{PROFILE_FONTS.map((font) => {
							const unlocked = isCosmeticUnlocked(
								font,
								effectiveLevel,
								badges,
								unlockedAll,
								watchedAnimeIds,
							);
							const selected = appearance.nameFont === font.id;
							return (
								<button
									key={font.id}
									type="button"
									disabled={!unlocked || updateProfile.isPending}
									onClick={() =>
										applyCosmetics({ nameFont: font.id as ProfileFontId })
									}
									className={cn(
										"relative flex flex-col items-center justify-center gap-1.5 rounded-2xl px-4 py-5 text-center transition-[background-color,transform,opacity] duration-150",
										selected
											? "bg-white/[0.08] ring-1 ring-zinc-200/40"
											: unlocked
												? "bg-white/[0.025] hover:-translate-y-0.5 hover:bg-white/[0.05] active:scale-[0.98]"
												: "cursor-not-allowed bg-white/[0.015] opacity-45",
									)}
								>
									{selected && (
										<span className="absolute right-2.5 top-2.5 flex size-5 items-center justify-center rounded-full bg-zinc-200 text-zinc-950">
											<Check className="size-3 stroke-[2.5]" />
										</span>
									)}
									{!unlocked && (
										<span className="absolute right-2 top-2 inline-flex max-w-[85%] items-center gap-1 truncate rounded-full bg-white/[0.06] px-2 py-0.5 text-[9.5px] text-zinc-400">
											<Lock className="size-2.5 shrink-0" />
											<span className="truncate">
												{formatUnlockRequirement(font, badges)}
											</span>
										</span>
									)}
									<ProfileDisplayName
										name={profile.name}
										cosmetics={{ ...currentCosmetics, nameFont: font.id }}
										className="text-xl font-bold"
									/>
									<span className="text-[11px] font-medium text-zinc-300">
										{font.name}
									</span>
									<span className="text-[10px] text-zinc-500">
										{font.animeTag}
									</span>
								</button>
							);
						})}
					</div>
				</div>
			)}

			{/* Serial Experiments Lain Level Titles + Title Style & Font */}
			{category === "titles" && (
				<div className="space-y-4">
					{hasCustomTitle && (
						<div className="flex items-center justify-between rounded-2xl bg-white/[0.05] px-4 py-3 text-xs">
							<div className="flex items-center gap-2">
								<Crown className="size-3.5 text-amber-300" />
								<ProfileStyledTitle
									title={currentCosmetics.customTitle || ""}
									cosmetics={currentCosmetics}
									className="font-semibold"
								/>
								<span className="text-[10.5px] text-amber-300/80">
									Título exclusivo ativo
								</span>
							</div>
							<button
								type="button"
								onClick={() => applyCosmetics({ customTitle: null })}
								className="rounded-lg bg-white/[0.06] px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-white/[0.12]"
							>
								Usar título de nível
							</button>
						</div>
					)}

					{/* Title Color & Font quick pickers */}
					<div className="grid gap-3 sm:grid-cols-2">
						<div className="space-y-2 rounded-2xl bg-white/[0.025] p-3.5">
							<span className="text-[11px] font-medium text-zinc-400">
								Cor do título
							</span>
							<div className="flex flex-wrap gap-1.5">
								{NAME_STYLES.map((style) => {
									const unlocked = isCosmeticUnlocked(
										style,
										effectiveLevel,
										badges,
										unlockedAll,
										watchedAnimeIds,
									);
									const active =
										!currentCosmetics.customTitleColor &&
										appearance.titleStyle === style.id;
									return (
										<button
											key={style.id}
											type="button"
											disabled={!unlocked || updateProfile.isPending}
											onClick={() =>
												applyCosmetics({
													titleStyle: style.id,
													customTitleColor: null,
													customTitleColorEnd: null,
												})
											}
											className={cn(
												"h-7 rounded-lg px-2.5 text-[11px] font-medium transition-colors",
												active
													? "bg-white/[0.12] ring-1 ring-white/25"
													: unlocked
														? "bg-white/[0.03] hover:bg-white/[0.07]"
														: "cursor-not-allowed bg-white/[0.015] opacity-35",
											)}
										>
											<span className={style.className}>{style.name}</span>
										</button>
									);
								})}
							</div>
						</div>

						<div className="space-y-2 rounded-2xl bg-white/[0.025] p-3.5">
							<span className="text-[11px] font-medium text-zinc-400">
								Fonte do título
							</span>
							<div className="flex flex-wrap gap-1.5">
								{PROFILE_FONTS.map((font) => {
									const unlocked = isCosmeticUnlocked(
										font,
										effectiveLevel,
										badges,
										unlockedAll,
										watchedAnimeIds,
									);
									const active = appearance.titleFont === font.id;
									return (
										<button
											key={font.id}
											type="button"
											disabled={!unlocked || updateProfile.isPending}
											onClick={() =>
												applyCosmetics({
													titleFont: font.id as ProfileFontId,
												})
											}
											style={getFontStyle(font.id)}
											className={cn(
												"h-7 rounded-lg px-2.5 text-[11px] transition-colors",
												active
													? "bg-zinc-200 font-semibold text-zinc-950"
													: unlocked
														? "bg-white/[0.04] text-zinc-300 hover:bg-white/[0.08]"
														: "cursor-not-allowed bg-white/[0.015] text-zinc-500 opacity-35",
											)}
										>
											{font.name}
										</button>
									);
								})}
							</div>
						</div>
					</div>

					{/* Lain Level Titles Grid */}
					<div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
						{LAIN_LEVEL_TITLES.map((item) => {
							const unlocked =
								unlockedAll || effectiveLevel >= item.requiredLevel;
							const isSelected =
								!hasCustomTitle &&
								(currentCosmetics.selectedTitle === item.id ||
									(!currentCosmetics.selectedTitle &&
										stats?.level?.titleId === item.id));
							return (
								<button
									key={item.id}
									type="button"
									disabled={!unlocked || updateProfile.isPending}
									onClick={() =>
										applyCosmetics({
											selectedTitle: item.id,
											customTitle: null,
										})
									}
									className={cn(
										"relative flex items-center justify-between gap-2 rounded-2xl px-4 py-3.5 text-left transition-[background-color,transform,opacity] duration-150",
										isSelected
											? "bg-white/[0.08] ring-1 ring-zinc-200/40"
											: unlocked
												? "bg-white/[0.025] hover:-translate-y-0.5 hover:bg-white/[0.05] active:scale-[0.98]"
												: "cursor-not-allowed bg-white/[0.015] opacity-45",
									)}
								>
									<div className="min-w-0">
										<p className="font-mono text-[10px] text-zinc-500">
											{item.layerCode}
										</p>
										<p className="mt-0.5 truncate text-xs font-semibold">
											<ProfileStyledTitle
												title={item.name}
												cosmetics={currentCosmetics}
											/>
										</p>
									</div>
									{isSelected ? (
										<span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-zinc-200 text-zinc-950">
											<Check className="size-3 stroke-[2.5]" />
										</span>
									) : !unlocked ? (
										<span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] tabular-nums text-zinc-400">
											<Lock className="size-2.5" />
											Nv. {item.requiredLevel}
										</span>
									) : (
										<span className="shrink-0 font-mono text-[10px] text-zinc-500">
											Nv. {item.requiredLevel}
										</span>
									)}
								</button>
							);
						})}
					</div>
				</div>
			)}

			{/* Banner Particles Grid */}
			{category === "particles" && (
				<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
					{BANNER_EFFECTS.map((effect) => {
						const unlocked = isCosmeticUnlocked(
							effect,
							effectiveLevel,
							badges,
							unlockedAll,
							watchedAnimeIds,
						);
						const selected = appearance.bannerEffect === effect.id;
						return (
							<button
								key={effect.id}
								type="button"
								disabled={!unlocked || updateProfile.isPending}
								onClick={() =>
									applyCosmetics({
										bannerEffect: effect.id as BannerEffectId,
									})
								}
								className={cn(
									"relative flex items-center justify-between gap-3 rounded-2xl px-4 py-4 text-left transition-[background-color,transform,opacity] duration-150",
									selected
										? "bg-white/[0.08] ring-1 ring-zinc-200/40"
										: unlocked
											? "bg-white/[0.025] hover:-translate-y-0.5 hover:bg-white/[0.05] active:scale-[0.98]"
											: "cursor-not-allowed bg-white/[0.015] opacity-45",
								)}
							>
								<div className="flex min-w-0 items-center gap-3">
									<span
										className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-zinc-950"
										style={{ color: effect.previewColor }}
									>
										<Sparkles className="size-3.5" />
									</span>
									<div className="min-w-0">
										<p className="text-xs font-semibold text-zinc-100">
											{effect.name}
										</p>
										<p className="mt-0.5 truncate text-[10.5px] text-zinc-500">
											{effect.description}
										</p>
									</div>
								</div>
								{selected ? (
									<span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-zinc-200 text-zinc-950">
										<Check className="size-3 stroke-[2.5]" />
									</span>
								) : !unlocked ? (
									<span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/[0.06] px-2 py-0.5 text-[9.5px] text-zinc-400">
										<Lock className="size-2.5" />
										{formatUnlockRequirement(effect, badges)}
									</span>
								) : null}
							</button>
						);
					})}
				</div>
			)}
		</div>
	);
}
