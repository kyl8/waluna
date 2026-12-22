import { Link } from "@tanstack/react-router";
import { Award, Check, ChevronDown, Heart, HeartHandshake, Pin } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { type CSSProperties, useState } from "react";
import { toast } from "sonner";
import { DropdownMenuContent } from "@/components/ui/dropdown-menu";
import {
	useCompareProfiles,
	useProfileStats,
	useUpdateProfile,
} from "@/hooks/useProfiles";
import { cn } from "@/lib/utils";
import type { UserProfile } from "@/server/profiles";
import { ProfileAvatarView } from "./profile-avatar-view";

// ============================================================================
// Badges / Milestones Tab
// ============================================================================

export function ProfileBadgesTab({ profile }: { profile: UserProfile }) {
	const statsQuery = useProfileStats(profile.id);
	const updateProfile = useUpdateProfile();
	const badges = statsQuery.data?.badges ?? [];
	const pinned = profile.pinnedBadges ?? [];
	const accent = profile.accentColor || "oklch(0.72 0.14 252)";

	const togglePin = (badgeId: string) => {
		const isPinned = pinned.includes(badgeId);
		let next: string[];
		if (isPinned) {
			next = pinned.filter((id) => id !== badgeId);
		} else {
			if (pinned.length >= 3) {
				toast.message("Máximo de 3 conquistas fixadas");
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
				return (
					<div
						key={badge.id}
						style={{ "--profile-stagger": `${idx * 35}ms` } as CSSProperties}
						className={cn(
							"waluna-profile-card transform-gpu rounded-2xl bg-white/[0.025] p-4 transition-transform duration-150 hover:-translate-y-0.5",
							!badge.unlocked && "opacity-60",
						)}
					>
						<div className="flex items-start justify-between gap-2">
							<div className="flex items-center gap-2.5">
								<span
									className="flex size-9 items-center justify-center rounded-xl bg-zinc-950 text-zinc-200"
									style={
										badge.unlocked
											? { borderBottom: `2px solid ${accent}` }
											: undefined
									}
								>
									<Award className="size-4" />
								</span>
								<div>
									<p className="text-sm font-semibold text-zinc-100">
										{badge.name}
									</p>
									<p className="text-[11px] tabular-nums text-zinc-500">
										{badge.unlocked
											? "Desbloqueada"
											: `${badge.progress}/${badge.target}`}
									</p>
								</div>
							</div>

							{badge.unlocked && (
								<button
									type="button"
									onClick={() => togglePin(badge.id)}
									className={cn(
										"inline-flex h-7 transform-gpu items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium transition active:scale-[0.96]",
										isPinned
											? "bg-zinc-300 text-zinc-950"
											: "bg-white/[0.05] text-zinc-400 hover:text-zinc-100",
									)}
								>
									<Pin className="size-3" />
									<span>{isPinned ? "Fixada" : "Fixar"}</span>
								</button>
							)}
						</div>

						<p className="mt-2.5 text-xs text-zinc-400">{badge.description}</p>

						<div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
							<div
								className="h-full w-full origin-left transform-gpu rounded-full"
								style={{
									transform: `scaleX(${pct / 100})`,
									backgroundColor: badge.unlocked ? accent : "#52525b",
								}}
							/>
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
						size="md"
						className="border-0 ring-2 ring-zinc-900"
					/>
					<HeartHandshake className="size-4 text-zinc-500" aria-hidden="true" />
					{otherProfile && (
						<ProfileAvatarView
							name={otherProfile.name}
							avatar={otherProfile.avatar}
							accentColor={otherProfile.accentColor}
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
						title="Afinidade"
						aria-label="Afinidade"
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
								{g}
							</span>
						))}
					</div>
				)}
			</section>

			{!hasAnyShared && !compareQuery.isLoading && (
				<p className="py-4 text-center text-xs text-zinc-500">
					Nenhum anime em comum.
				</p>
			)}

			{hasPlanned && (
				<section className="waluna-profile-card rounded-2xl bg-white/[0.025] p-5">
					<h4 className="mb-4 text-center text-xs font-semibold uppercase tracking-wider text-zinc-400">
						Planejados em comum ({data?.sharedPlanned.length ?? 0})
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
						Concluídos em comum ({data?.sharedCompleted.length ?? 0})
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
