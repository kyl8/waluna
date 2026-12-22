import { useNavigate } from "@tanstack/react-router";
import {
	Award,
	Check,
	Edit3,
	HeartHandshake,
	ImageDown,
	LayoutGrid,
	X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useProfileAnilistSync, useProfileStats } from "@/hooks/useProfiles";
import { cn } from "@/lib/utils";
import type { ProfilePageTab } from "@/routes/profiles";
import type { UserProfile } from "@/server/profiles";
import {
	favoriteFromLibraryItem,
	useResolvedProfileFavorites,
} from "../hooks/use-profile-favorites";
import {
	isProfileBannerLoaded,
	markProfileBannerLoaded,
} from "../hooks/usePreloadProfile";
import {
	ProfileAvatarView,
	resolveProfileMediaUrl,
} from "./profile-avatar-view";
import {
	getProfileMediaImageStyle,
	parseProfileMediaFraming,
} from "../utils/profile-media-framing";
import { ProfileOverviewTab } from "./profile-overview-tab";
import {
	ProfileBadgesTab,
	ProfileCompareTab,
} from "./profile-secondary-tabs";
import {
	ProfileWrappedCardModal,
	type WrappedFavoriteItem,
} from "./profile-wrapped-card-modal";

interface ProfileDashboardProps {
	profile: UserProfile;
	profiles: UserProfile[];
	initialTab?: ProfilePageTab;
	onEdit: () => void;
	onSwitchProfile?: () => void;
}

const EMPTY_FAVORITES: string[] = [];

function AniListIcon({ className }: { className?: string }) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="currentColor"
			className={className}
			aria-hidden="true"
		>
			<path d="M6.361 2.943 0 21.056h4.942l1.077-3.133H11.4l1.052 3.133H22.9c.71 0 1.1-.392 1.1-1.101V17.53c0-.71-.39-1.101-1.1-1.101h-6.483V4.045c0-.71-.392-1.102-1.101-1.102h-2.422c-.71 0-1.101.392-1.101 1.102v1.064l-.758-2.166zm2.324 5.948 1.688 5.018H7.144z" />
		</svg>
	);
}

export function ProfileDashboard({
	profile,
	profiles,
	initialTab,
	onEdit,
}: ProfileDashboardProps) {
	const navigate = useNavigate();
	const [activeTab, setActiveTab] = useState<ProfilePageTab>(
		initialTab ?? "overview",
	);
	const [wrappedOpen, setWrappedOpen] = useState(false);

	useEffect(() => {
		if (initialTab) setActiveTab(initialTab);
	}, [initialTab]);

	const statsQuery = useProfileStats(profile.id);
	const anilistSyncQuery = useProfileAnilistSync(profile.id);
	const favoriteIds = profile.topFavorites ?? EMPTY_FAVORITES;
	const { items: resolvedFavorites, libraryItems } =
		useResolvedProfileFavorites(favoriteIds);

	const accent = profile.accentColor || "oklch(0.72 0.14 252)";
	const parsedBanner = useMemo(
		() => parseProfileMediaFraming(profile.banner),
		[profile.banner],
	);
	const bannerUrl = resolveProfileMediaUrl(parsedBanner.url);
	const bannerFramingStyle = useMemo(
		() => getProfileMediaImageStyle(parsedBanner.framing),
		[parsedBanner.framing],
	);
	const bannerImgRef = useRef<HTMLImageElement | null>(null);
	const [bannerLoaded, setBannerLoaded] = useState(() =>
		isProfileBannerLoaded(bannerUrl),
	);
	useEffect(() => {
		if (!bannerUrl) {
			setBannerLoaded(false);
			return;
		}
		if (isProfileBannerLoaded(bannerUrl)) {
			setBannerLoaded(true);
			return;
		}
		const node = bannerImgRef.current;
		if (node && node.complete && node.naturalWidth > 0) {
			markProfileBannerLoaded(bannerUrl);
			setBannerLoaded(true);
			return;
		}
		setBannerLoaded(false);
	}, [bannerUrl]);
	const anilistSync = anilistSyncQuery.data;

	const pinnedBadgeObjects = useMemo(() => {
		const pinned = new Set(profile.pinnedBadges ?? []);
		return (statsQuery.data?.badges ?? []).filter(
			(b) => b.unlocked && pinned.has(b.id),
		);
	}, [profile.pinnedBadges, statsQuery.data?.badges]);

	const wrappedFavorites: WrappedFavoriteItem[] = useMemo(() => {
		if (favoriteIds.length > 0) {
			return resolvedFavorites.map((item) => ({
				id: item.id,
				title: item.title,
				coverUrl: item.coverUrl,
				logo: item.logo,
			}));
		}
		return libraryItems.slice(0, 5).map(favoriteFromLibraryItem);
	}, [favoriteIds.length, libraryItems, resolvedFavorites]);

	const tabs = useMemo(
		() =>
			[
				{ id: "overview" as const, label: "Visão Geral", icon: LayoutGrid },
				{ id: "badges" as const, label: "Conquistas", icon: Award },
				...(profiles.length >= 2
					? [
							{
								id: "compare" as const,
								label: "Assistir juntos",
								icon: HeartHandshake,
							},
						]
					: []),
			] as const,
		[profiles.length],
	);

	return (
		<div className="waluna-profile-enter relative min-h-dvh bg-zinc-950 pb-28 text-zinc-100 [scrollbar-gutter:stable_both-edges]">
			{/* Ambient Banner (seamless CSS alpha mask, zero bottom-edge hairline) */}
			<div
				aria-hidden="true"
				className="pointer-events-none absolute inset-x-0 top-0 h-80 overflow-hidden bg-zinc-950 sm:h-96"
			>
				{bannerUrl ? (
					<img
						ref={bannerImgRef}
						src={bannerUrl}
						alt=""
						loading="eager"
						decoding="async"
						onLoad={() => {
							markProfileBannerLoaded(bannerUrl);
							setBannerLoaded(true);
						}}
						style={{
							...bannerFramingStyle,
							WebkitMaskImage:
								"linear-gradient(to bottom, rgba(0,0,0,1) 0%, rgba(0,0,0,0.8) 38%, rgba(0,0,0,0) 92%)",
							maskImage:
								"linear-gradient(to bottom, rgba(0,0,0,1) 0%, rgba(0,0,0,0.8) 38%, rgba(0,0,0,0) 92%)",
						}}
						className={cn(
							"block size-full transform-gpu object-cover transition-opacity duration-200",
							bannerLoaded ? "opacity-55" : "opacity-0",
						)}
					/>
				) : (
					<div
						className="size-full opacity-28"
						style={{
							background: `radial-gradient(ellipse 65% 85% at 50% 15%, ${accent}, transparent 70%), linear-gradient(180deg, #121215 0%, #09090b 100%)`,
						}}
					/>
				)}
			</div>

			<div className="relative z-10 mx-auto w-full max-w-5xl space-y-7 px-5 pt-28 sm:px-8 sm:pt-36">
				{/* Centered Waluna Identity Block */}
				<div className="flex flex-col items-center text-center">
					<ProfileAvatarView
						name={profile.name}
						avatar={profile.avatar}
						accentColor={profile.accentColor}
						size="xl"
						className="ring-4 ring-zinc-950 shadow-[0_18px_48px_rgba(0,0,0,0.7)]"
					/>

					<div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
						<h1 className="text-2xl font-bold leading-none tracking-tight text-zinc-50 sm:text-3xl">
							{profile.name}
						</h1>

						{/* AniList Sync Indicator (AL + direction/status + conflict alert -> /library?transfer=1) */}
						<button
							type="button"
							onClick={() =>
								void navigate({
									to: "/library",
									search: { transfer: true },
								})
							}
							title={
								anilistSync?.linked
									? anilistSync.lastStatus === "auth_expired"
										? "Token do AniList expirado — clique para reconectar"
										: (anilistSync.pendingConflictCount ?? 0) > 0
											? `${anilistSync.pendingConflictCount} conflitos pendentes no AniList`
											: `AniList (${anilistSync.anilistUsername})`
									: "Conectar AniList na Biblioteca"
							}
							className="relative inline-flex h-7 shrink-0 transform-gpu items-center justify-center gap-1.5 rounded-full bg-white/[0.05] px-2.5 text-[11px] font-medium text-zinc-200 transition-[background-color,transform] duration-150 hover:bg-white/[0.1] active:scale-[0.96]"
						>
							<AniListIcon className="size-3.5 text-zinc-200" />
							{anilistSync?.linked ? (
								anilistSync.syncDirection === "both" ? (
									<span className="font-mono text-[11px] font-semibold text-white">
										⇄
									</span>
								) : anilistSync.syncDirection === "push" ? (
									<span className="font-mono text-[11px] font-semibold text-white">
										↑
									</span>
								) : anilistSync.syncDirection === "pull" ? (
									<span className="font-mono text-[11px] font-semibold text-white">
										↓
									</span>
								) : (
									<Check className="size-3 text-zinc-400" strokeWidth={2.5} />
								)
							) : (
								<X className="size-3 text-zinc-500" strokeWidth={2.5} />
							)}
							{anilistSync?.linked &&
								((anilistSync.pendingConflictCount ?? 0) > 0 ||
									anilistSync.lastStatus === "auth_expired") && (
									<span
										aria-hidden="true"
										className="size-1.5 rounded-full bg-amber-400"
									/>
								)}
						</button>
					</div>

					{profile.bio && (
						<p className="mt-1.5 max-w-md text-xs text-zinc-400">
							{profile.bio}
						</p>
					)}

					{pinnedBadgeObjects.length > 0 && (
						<div className="mt-3 flex flex-wrap justify-center gap-1.5">
							{pinnedBadgeObjects.map((badge) => (
								<span
									key={badge.id}
									className="inline-flex items-center gap-1 rounded-full bg-white/[0.04] px-2.5 py-0.5 text-[11px] font-medium text-zinc-300"
								>
									<Award className="size-3" style={{ color: accent }} />
									{badge.name}
								</span>
							))}
						</div>
					)}

					{/* Clean Centered Actions */}
					<div className="mt-5 flex flex-wrap items-center justify-center gap-2">
						<button
							type="button"
							onClick={onEdit}
							className="inline-flex h-9 transform-gpu items-center gap-1.5 rounded-lg bg-zinc-300 px-4 text-xs font-semibold text-zinc-950 transition-[background-color,transform] duration-150 hover:bg-zinc-200 active:scale-[0.97]"
						>
							<Edit3 className="size-3.5" />
							<span>Editar perfil</span>
						</button>
						<button
							type="button"
							onClick={() => setWrappedOpen(true)}
							className="inline-flex h-9 transform-gpu items-center gap-1.5 rounded-lg bg-white/[0.05] px-3.5 text-xs font-medium text-zinc-200 transition-[background-color,transform] duration-150 hover:bg-white/[0.09] hover:text-white active:scale-[0.97]"
						>
							<ImageDown className="size-3.5" />
							<span>Exportar</span>
						</button>
					</div>
				</div>

				{/* Centered Waluna Tab Bar (matches SettingsTabs) */}
				<nav
					aria-label="Seções do perfil"
					className="mx-auto flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-xl bg-white/[0.03] p-1 [scrollbar-width:none]"
				>
					{tabs.map((tab) => {
						const Icon = tab.icon;
						const active = activeTab === tab.id;
						return (
							<button
								key={tab.id}
								type="button"
								onClick={() => setActiveTab(tab.id)}
								className={cn(
									"inline-flex h-8 shrink-0 transform-gpu items-center gap-1.5 rounded-lg px-3.5 text-xs transition-[background-color,color,transform] duration-150 active:scale-[0.97]",
									active
										? "bg-zinc-300 font-semibold text-zinc-950"
										: "font-medium text-zinc-400 hover:text-zinc-100",
								)}
							>
								<Icon className="size-3.5" />
								<span>{tab.label}</span>
							</button>
						);
					})}
				</nav>

				{/* Tab Content with GPU transition */}
				<div key={activeTab} className="waluna-profile-tab-panel">
					{activeTab === "overview" && <ProfileOverviewTab profile={profile} />}
					{activeTab === "badges" && <ProfileBadgesTab profile={profile} />}
					{activeTab === "compare" && (
						<ProfileCompareTab profile={profile} profiles={profiles} />
					)}
				</div>
			</div>

			<ProfileWrappedCardModal
				open={wrappedOpen}
				profile={profile}
				stats={statsQuery.data}
				favorites={wrappedFavorites}
				onClose={() => setWrappedOpen(false)}
			/>
		</div>
	);
}
