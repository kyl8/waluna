import { Link } from "@tanstack/react-router";
import { Check, ChevronDown, Heart, HeartHandshake, Pin } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { type CSSProperties, useState } from "react";
import { toast } from "sonner";
import { DropdownMenuContent } from "@/components/ui/dropdown-menu";
import {
	useCompareProfiles,
	useProfileStats,
	useUpdateProfile,
} from "@/hooks/useProfiles";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { UserProfile } from "@/server/profiles";
import {
	getBadgeRarityLabel,
	getLocalizedBadgeDescription,
	getLocalizedBadgeName,
	normalizeBadgeRarity,
	RARITY_META,
} from "../constants/profile-cosmetics";
import { ProfileAvatarView } from "./profile-avatar-view";
import { AnimeBadgeEmblem } from "./profile-badge-emblems";

// ============================================================================
// Badges / Milestones Tab
// ============================================================================

export function ProfileBadgesTab({ profile }: { profile: UserProfile }) {
	const { t, locale } = useI18n();
	const statsQuery = useProfileStats(profile.id);
	const updateProfile = useUpdateProfile();
	const badges = statsQuery.data?.badges ?? [];
	const pinned = profile.pinnedBadges ?? [];

	const togglePin = (badgeId: string) => {
		const isPinned = pinned.includes(badgeId);
		let next: string[];
		if (isPinned) {
			next = pinned.filter((id) => id !== badgeId);
		} else {
			if (pinned.length >= 3) {
				toast.message(t("profileBadges.maxPinned"));
				return;
			}
			next = [...pinned, badgeId];
		}
		updateProfile.mutate({ id: profile.id, pinnedBadges: next });
	};

	return (
		<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
			{badges.map((badge, idx) => {
				const isPinned = pinned.includes(badge.id);
				const pct = Math.min(
					100,
					Math.round((badge.progress / Math.max(1, badge.target)) * 100),
				);
				const rarity = normalizeBadgeRarity(badge.rarity);
				const rarityMeta = RARITY_META[rarity];
				const rarityLabel = getBadgeRarityLabel(rarity, locale);
				const badgeName = getLocalizedBadgeName(badge, locale);
				const badgeDescription = getLocalizedBadgeDescription(badge, locale);
				return (
					<div
						key={badge.id}
						data-unlocked={badge.unlocked ? "true" : "false"}
						style={{ "--profile-stagger": `${idx * 25}ms` } as CSSProperties}
						className={cn(
							"waluna-profile-card waluna-badge-card group/badge flex flex-col justify-between rounded-2xl bg-white/[0.025] p-4 ring-1 ring-white/[0.05] transition-[transform,background-color] duration-150 hover:-translate-y-0.5 hover:bg-white/[0.04]",
							!badge.unlocked && "opacity-50",
						)}
					>
						<div>
							<div className="flex items-start justify-between gap-2.5">
								<div className="flex min-w-0 items-center gap-3">
									<AnimeBadgeEmblem
										badgeId={badge.id}
										rarity={rarity}
										unlocked={badge.unlocked}
									/>
									<div className="min-w-0">
										<p className="text-[13px] font-semibold leading-snug tracking-tight text-zinc-100">
											{badgeName}
										</p>
										<div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-zinc-500">
											<span
												aria-hidden="true"
												className="size-1.5 shrink-0 rounded-full"
												style={{
													backgroundColor: badge.unlocked
														? rarityMeta.color
														: "#52525b",
												}}
											/>
											<span className="truncate">
												{badge.animeRef
													? `${badge.animeRef} · ${rarityLabel}`
													: rarityLabel}
											</span>
										</div>
									</div>
								</div>

								{badge.unlocked && (
									<button
										type="button"
										onClick={() => togglePin(badge.id)}
										title={
											isPinned
												? t("profileBadges.unpinTitle")
												: t("profileBadges.pinTitle")
										}
										aria-label={
											isPinned
												? t("profileBadges.unpinTitle")
												: t("profileBadges.pinTitle")
										}
										className={cn(
											"flex size-7 shrink-0 transform-gpu items-center justify-center rounded-lg transition active:scale-[0.94]",
											isPinned
												? "bg-zinc-200 text-zinc-950"
												: "bg-white/[0.04] text-zinc-500 hover:bg-white/[0.08] hover:text-zinc-200",
										)}
									>
										<Pin className="size-3.5" />
									</button>
								)}
							</div>

							<p className="mt-3 text-xs leading-relaxed text-zinc-400">
								{badgeDescription}
							</p>
						</div>

						<div className="mt-3.5 flex items-center gap-2.5">
							<div className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/[0.06]">
								<div
									className="h-full w-full origin-left transform-gpu rounded-full transition-transform duration-300"
									style={{
										transform: `scaleX(${pct / 100})`,
										backgroundColor: badge.unlocked
											? "rgba(228, 228, 231, 0.75)"
											: "#52525b",
									}}
								/>
							</div>
							<span className="shrink-0 text-[10px] font-medium tabular-nums text-zinc-500">
								{badge.unlocked
									? t("profileBadges.unlocked")
									: `${badge.progress}/${badge.target}`}
							</span>
						</div>
					</div>
				);
			})}
		</div>
	);
}

// ============================================================================
// Compare ("Assistir juntos") Tab
// ============================================================================

export function ProfileCompareTab({
	profile,
	profiles,
}: {
	profile: UserProfile;
	profiles: UserProfile[];
}) {
	const { t, translateGenre } = useI18n();
	const others = profiles.filter((p) => p.id !== profile.id);
	const [otherId, setOtherId] = useState(others[0]?.id ?? "");
	const compareQuery = useCompareProfiles(profile.id, otherId);
	const otherProfile = others.find((p) => p.id === otherId) ?? others[0];
	const accent = profile.accentColor || "oklch(0.72 0.14 252)";

	if (others.length === 0) return null;

	const data = compareQuery.data;
	const hasPlanned = (data?.sharedPlanned.length ?? 0) > 0;
	const hasCompleted = (data?.sharedCompleted.length ?? 0) > 0;
	const hasAnyShared = hasPlanned || hasCompleted;

	return (
		<div className="mx-auto max-w-3xl space-y-5">
			{/* Centered Minimalist Affinity Header */}
			<section className="waluna-profile-card flex flex-col items-center rounded-2xl bg-white/[0.025] px-6 py-7 text-center">
				<div className="flex items-center justify-center gap-4">
					<ProfileAvatarView
						name={profile.name}
						avatar={profile.avatar}
						accentColor={profile.accentColor}
						cosmetics={profile.cosmetics}
						decoration={profile.avatarDecoration}
						frameVariant="compact"
						size="md"
						className="border-0 ring-2 ring-zinc-900"
					/>
					<HeartHandshake className="size-4 text-zinc-500" aria-hidden="true" />
					{otherProfile && (
						<ProfileAvatarView
							name={otherProfile.name}
							avatar={otherProfile.avatar}
							accentColor={otherProfile.accentColor}
							cosmetics={otherProfile.cosmetics}
							decoration={otherProfile.avatarDecoration}
							frameVariant="compact"
							size="md"
							className="border-0 ring-2 ring-zinc-900"
						/>
					)}
				</div>

				{/* Custom Waluna Profile Dropdown */}
				<div className="mt-4 flex justify-center">
					<DropdownMenu.Root modal={false}>
						<DropdownMenu.Trigger asChild>
							<button
								type="button"
								className="inline-flex h-8 transform-gpu items-center justify-center gap-1.5 rounded-full bg-white/[0.06] px-3.5 text-xs font-medium text-zinc-100 outline-none transition-[background-color,transform] duration-150 hover:bg-white/[0.1] active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-zinc-300/60"
							>
								<span>{otherProfile?.name}</span>
								<ChevronDown className="size-3.5 text-zinc-400" />
							</button>
						</DropdownMenu.Trigger>
						<DropdownMenuContent
							side="bottom"
							align="center"
							sideOffset={8}
							className="min-w-44 rounded-xl border-0 bg-[#141417] p-1.5 text-zinc-100 shadow-[0_18px_42px_rgba(0,0,0,0.86)] ring-1 ring-white/[0.08]"
						>
							{others.map((p) => {
								const isCurrent = p.id === otherProfile?.id;
								return (
									<DropdownMenu.Item
										key={p.id}
										onSelect={() => setOtherId(p.id)}
										className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-200 outline-none transition-colors data-[highlighted]:bg-white/[0.07] data-[highlighted]:text-white"
									>
										<ProfileAvatarView
											name={p.name}
											avatar={p.avatar}
											accentColor={p.accentColor}
											decoration={p.avatarDecoration}
											size="xs"
											className="size-6 border-0"
										/>
										<span className="min-w-0 flex-1 truncate">{p.name}</span>
										{isCurrent && (
											<Check className="size-3.5 shrink-0 text-zinc-200" />
										)}
									</DropdownMenu.Item>
								);
							})}
						</DropdownMenuContent>
					</DropdownMenu.Root>
				</div>

				{/* Centered Affinity Percent */}
				<div className="mt-5 flex flex-col items-center gap-1.5">
					<p
						className="text-4xl font-bold leading-none tabular-nums tracking-tight sm:text-5xl"
						style={{ color: accent }}
					>
						{data?.affinityPercent ?? 0}%
					</p>
					<span
						title={t("profileCompare.affinity")}
						aria-label={t("profileCompare.affinity")}
						className="inline-flex items-center justify-center text-zinc-500"
					>
						<Heart
							className="size-4"
							style={
								(data?.affinityPercent ?? 0) >= 50
									? { color: accent, fill: accent }
									: undefined
							}
						/>
					</span>
				</div>

				{data && data.sharedGenres.length > 0 && (
					<div className="mt-5 flex flex-wrap items-center justify-center gap-1.5">
						{data.sharedGenres.map((g) => (
							<span
								key={g}
								className="rounded-full bg-white/[0.05] px-2.5 py-0.5 text-[11px] font-medium text-zinc-300"
							>
								{translateGenre(g)}
							</span>
						))}
					</div>
				)}
			</section>

			{!hasAnyShared && !compareQuery.isLoading && (
				<p className="py-4 text-center text-xs text-zinc-500">
					{t("profileCompare.noneShared")}
				</p>
			)}

			{hasPlanned && (
				<section className="waluna-profile-card rounded-2xl bg-white/[0.025] p-5">
					<h4 className="mb-4 text-center text-xs font-semibold uppercase tracking-wider text-zinc-400">
						{t("profileCompare.sharedPlanned", {
							count: data?.sharedPlanned.length ?? 0,
						})}
					</h4>
					<div className="grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-5">
						{(data?.sharedPlanned ?? []).map((anime) => (
							<Link
								key={anime.animeId}
								to="/info/$id"
								params={{ id: anime.animeId }}
								search={{ source: "anilist" as const }}
								className="group relative transform-gpu overflow-hidden rounded-xl bg-zinc-950 transition-transform duration-200 hover:-translate-y-1"
							>
								<div className="aspect-[2/3] bg-zinc-900">
									{anime.coverUrl ? (
										<img
											src={anime.coverUrl}
											alt={anime.title}
											loading="lazy"
											decoding="async"
											className="size-full transform-gpu object-cover transition-transform duration-300 group-hover:scale-[1.04]"
										/>
									) : null}
								</div>
								<div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent p-2 pt-6">
									<p className="line-clamp-2 text-[11px] font-medium text-zinc-100">
										{anime.title}
									</p>
								</div>
							</Link>
						))}
					</div>
				</section>
			)}

			{hasCompleted && (
				<section className="waluna-profile-card rounded-2xl bg-white/[0.025] p-5">
					<h4 className="mb-4 text-center text-xs font-semibold uppercase tracking-wider text-zinc-400">
						{t("profileCompare.sharedCompleted", {
							count: data?.sharedCompleted.length ?? 0,
						})}
					</h4>
					<div className="grid gap-2 sm:grid-cols-2">
						{(data?.sharedCompleted ?? []).map((anime) => (
							<Link
								key={anime.animeId}
								to="/info/$id"
								params={{ id: anime.animeId }}
								search={{ source: "anilist" as const }}
								className="flex items-center gap-3 rounded-xl bg-zinc-950/60 p-2.5 transition-colors hover:bg-white/[0.05]"
							>
								{anime.coverUrl ? (
									<img
										src={anime.coverUrl}
										alt=""
										loading="lazy"
										decoding="async"
										className="h-12 w-9 shrink-0 rounded-md object-cover"
									/>
								) : (
									<div className="h-12 w-9 shrink-0 rounded-md bg-zinc-900" />
								)}
								<div className="min-w-0 flex-1">
									<p className="truncate text-xs font-semibold text-zinc-100">
										{anime.title}
									</p>
									<p className="mt-0.5 text-[11px] tabular-nums text-zinc-500">
										{profile.name}: {anime.scoreA ?? "—"} ·{" "}
										{otherProfile?.name}: {anime.scoreB ?? "—"}
									</p>
								</div>
							</Link>
						))}
					</div>
				</section>
			)}
		</div>
	);
}
