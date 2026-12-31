import { useQuery } from "@tanstack/react-query";
import {
	ArrowLeft,
	Check,
	Crop,
	Edit3,
	Frame,
	Image as ImageIcon,
	Layers,
	Link2,
	Loader2,
	Lock,
	Palette,
	Plus,
	RefreshCw,
	RotateCcw,
	Search,
	Sparkles,
	Type,
	Upload,
	UserRound,
	X,
} from "lucide-react";
import {
	type CSSProperties,
	memo,
	useCallback,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toWalunaImageUrl } from "@/components/ui/optimized-image";
import { Skeleton } from "@/components/ui/skeleton";
import {
	useProfileAvatars,
	useProfilePackSyncStatus,
	useProfileStats,
	useTriggerProfilePackSync,
} from "@/hooks/useProfiles";
import { useProfileCustomizationsEnabled } from "@/hooks/useProfileCustomizations";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
	searchProfileBannersFn,
	type UserProfile,
} from "@/server/profiles";
import type { NameStyleConfig, ProfileTheme } from "@/server/cosmetics";
import { searchAnimeFn } from "@/server/search";
import { PROFILE_ACCENTS } from "../constants/profile-avatars";
import {
	getLocalizedBadgeName,
	normalizeBadgeRarity,
} from "../constants/profile-cosmetics";
import { useResolvedProfileFavorites } from "../hooks/use-profile-favorites";
import type {
	AvatarPickerSelection,
	ProfileExperienceViewModel,
} from "../hooks/use-profile-experience";
import {
	ProfileAvatarView,
	resolveProfileMediaUrl,
} from "./profile-avatar-view";
import { AnimeBadgeEmblem } from "./profile-badge-emblems";
import { ProfileBannerPickerOverlay } from "./profile-banner-picker-overlay";
import { ProfileColorPicker } from "./profile-color-picker";
import { ProfileDashboard } from "./profile-dashboard";
import { ProfileDecorationsPicker } from "./profile-decorations-picker";
import { ProfileDisplayName } from "./profile-display-name";
import { NameStylePicker } from "./name-style-picker";
import { StyledUsername } from "./styled-username";
import { isNameStyleActive } from "../utils/name-style";
import { ProfileEffectOverlay } from "./profile-effect-overlay";
import { ProfileEffectsPicker } from "./profile-effects-picker";
import {
	type ProfileImageEditorKind,
	ProfileImageEditorModal,
} from "./profile-image-editor-modal";
import { ProfileNameplate } from "./profile-nameplate";
import { ProfileNameplatesPicker } from "./profile-nameplates-picker";
import { ProfileThemePicker } from "./profile-theme-picker";
import { ThemedProfileCard } from "./themed-profile-card";
import {
	DEFAULT_PROFILE_THEME,
	computeProfileThemeTokens,
} from "../utils/profile-theme";
import {
	getProfileMediaImageStyle,
	parseProfileMediaFraming,
} from "../utils/profile-media-framing";
import { ProfilePackProgressBar } from "./profile-pack-progress-bar";
import { useProfilePickerKeyboard } from "./profile-picker-dialog";
import {
	ProfileRailArrowButton,
	useRailScrollState,
} from "./profile-picker-rail";
import { ProfilePinModal } from "./profile-pin-modal";

const PROFILE_SKELETONS = [
	"profile-skeleton-1",
	"profile-skeleton-2",
	"profile-skeleton-3",
];

export function ProfileExperienceView(props: ProfileExperienceViewModel) {
	const { t } = useI18n();
	const {
		isStartup,
		isFirstEntry,
		viewMode,
		initialTab,
		profiles,
		activeProfile,
		activeProfileId,
		isLoading,
		editingId,
		editingProfile,
		draftName,
		draftBio,
		draftBanner,
		draftAvatar,
		draftAccent,
		customAvatarUrl,
		avatarPickerSelection,
		bannerPickerOpen,
		activatingProfileId,
		savingProfile,
		deletingProfile,
		uploadingMedia,
		pinTargetProfile,
		pinError,
		verifyingPin,
		updatingPin,
		askOnStart,
		setViewMode,
		toggleAskOnStart,
		beginCreate,
		beginEdit,
		enterProfile,
		submitPin,
		cancelPin,
		saveProfilePin,
		removeProfilePin,
		uploadMediaFile,
		removeProfile,
		openAvatarPicker,
		selectAvatarPicker,
		cancelAvatarPicker,
		applyAvatarPicker,
		openBannerPicker,
		cancelBannerPicker,
		applyBannerPicker,
		applyMediaFraming,
		applyCustomAvatar,
		saveDraft,
		cancelEditing,
		setDraftName,
		setDraftBio,
		setDraftBanner,
		setDraftAccent,
		setCustomAvatarUrl,
	} = props;

	const showDashboard =
		!isStartup && Boolean(activeProfile) && viewMode === "profile";

	return (
		<>
			{showDashboard && activeProfile ? (
				<ProfileDashboard
					profile={activeProfile}
					profiles={profiles}
					initialTab={initialTab}
					suspended={Boolean(editingId)}
					onEdit={() => beginEdit(activeProfile)}
					onSwitchProfile={() => setViewMode("switch")}
				/>
			) : (
				<div
					className={cn(
						"profile-screen-enter relative flex items-center justify-center bg-zinc-950 px-5 text-zinc-100 sm:px-8",
						isStartup
							? "min-h-dvh py-12"
							: "min-h-[calc(100dvh-var(--waluna-nav-space,5rem))] py-12",
					)}
				>
					{activatingProfileId && (
						<div className="profile-selection-dim pointer-events-none fixed inset-0 z-20 bg-black/75" />
					)}

					{activeProfile && !isStartup && (
						<button
							type="button"
							onClick={() => setViewMode("profile")}
							className="fixed left-6 top-14 z-30 inline-flex h-9 transform-gpu items-center gap-1.5 rounded-lg bg-white/[0.05] px-3.5 text-xs font-medium text-zinc-300 transition-[background-color,color,transform] duration-150 hover:bg-white/[0.1] hover:text-zinc-100 active:scale-[0.97]"
						>
							<ArrowLeft className="size-3.5" />
							<span>{t("nav.myProfile")}</span>
						</button>
					)}

					<div className="relative z-20 mx-auto flex w-full max-w-5xl flex-col items-center">
						<header className="profile-title-enter w-full text-center">
							<h1 className="text-3xl font-semibold tracking-tight text-zinc-50 md:text-4xl">
								{isFirstEntry ? t("profile.createFirst") : t("profile.whosWatching")}
							</h1>
						</header>

						<div className="mt-10 flex w-full flex-wrap justify-center gap-x-8 gap-y-9 sm:gap-10 md:mt-12 md:gap-12">
							{isLoading ? (
								PROFILE_SKELETONS.map((id) => (
									<ProfileChoice key={id} placeholder />
								))
							) : (
								<>
									{profiles.map((profile, index) => (
										<ProfileChoice
											key={profile.id}
											profile={profile}
											index={index}
											active={profile.id === activeProfileId}
											busy={Boolean(activatingProfileId)}
											loading={activatingProfileId === profile.id}
											onEnter={() => enterProfile(profile)}
											onEdit={() => beginEdit(profile)}
										/>
									))}
									<AddProfileChoice
										index={profiles.length}
										onClick={beginCreate}
									/>
								</>
							)}
						</div>

						{profiles.length >= 2 && (
							<div className="mt-12 flex items-center gap-3 rounded-xl bg-white/[0.03] px-4 py-2.5">
								<span className="text-xs text-zinc-400">
									{t("profile.askOnStart")}
								</span>
								<button
									type="button"
									role="switch"
									aria-checked={askOnStart}
									onClick={toggleAskOnStart}
									className={cn(
										"relative inline-flex h-5 w-9 items-center rounded-full transition-colors",
										askOnStart ? "bg-zinc-300" : "bg-zinc-800",
									)}
								>
									<span
										className={cn(
											"inline-block size-3.5 rounded-full transition-transform",
											askOnStart
												? "translate-x-[18px] bg-zinc-950"
												: "translate-x-1 bg-zinc-400",
										)}
									/>
								</button>
							</div>
						)}
					</div>
				</div>
			)}

			{editingId && (
				<ProfileEditorModal
					draftName={draftName}
					draftBio={draftBio}
					draftBanner={draftBanner}
					draftAvatar={draftAvatar}
					draftAccent={draftAccent}
					customAvatarUrl={customAvatarUrl}
					editingProfile={editingProfile}
					uploadingMedia={uploadingMedia}
					updatingPin={updatingPin}
					onNameChange={setDraftName}
					onBioChange={setDraftBio}
					onBannerChange={setDraftBanner}
					onAccentChange={setDraftAccent}
					onCustomAvatarChange={setCustomAvatarUrl}
					onApplyCustomAvatar={applyCustomAvatar}
					onUploadMedia={uploadMediaFile}
					onApplyFraming={applyMediaFraming}
					onSavePin={saveProfilePin}
					onRemovePin={removeProfilePin}
					onOpenAvatarPicker={openAvatarPicker}
					onOpenBannerPicker={openBannerPicker}
					pickerOpen={Boolean(avatarPickerSelection) || bannerPickerOpen}
					onCancel={cancelEditing}
					onSave={saveDraft}
					onDelete={
						editingProfile && editingProfile.id !== "default"
							? () => removeProfile(editingProfile)
							: undefined
					}
					saving={savingProfile}
					deleting={deletingProfile}
				/>
			)}

			{pinTargetProfile && (
				<ProfilePinModal
					profile={pinTargetProfile}
					verifying={verifyingPin}
					error={pinError}
					onSubmit={submitPin}
					onCancel={cancelPin}
				/>
			)}

			{avatarPickerSelection && (
				<AvatarPickerOverlay
					profileName={
						draftName || editingProfile?.name || t("profile.newProfile")
					}
					selection={avatarPickerSelection}
					onSelect={selectAvatarPicker}
					onCancel={cancelAvatarPicker}
					onSave={applyAvatarPicker}
					onApplyFramedUrl={(nextValue) => {
						applyMediaFraming("avatar", nextValue);
						cancelAvatarPicker();
					}}
				/>
			)}

			{bannerPickerOpen && editingId && (
				<ProfileBannerPickerOverlay
					profileName={
						draftName || editingProfile?.name || t("profile.newProfile")
					}
					avatar={draftAvatar}
					accentColor={draftAccent}
					currentBanner={draftBanner}
					onCancel={cancelBannerPicker}
					onSelect={applyBannerPicker}
				/>
			)}
		</>
	);
}

const EMPTY_PROFILE_FAVORITES: string[] = [];

function ProfileCardFooterShowcase({
	profile,
}: {
	profile: UserProfile;
}) {
	const { locale } = useI18n();
	const statsQuery = useProfileStats(profile.id);
	const favoriteIds = profile.topFavorites ?? EMPTY_PROFILE_FAVORITES;
	const { items: resolvedFavorites } = useResolvedProfileFavorites(favoriteIds);

	const visibleBadges = useMemo(() => {
		const allUnlocked = (statsQuery.data?.badges ?? []).filter(
			(b) => b.unlocked,
		);
		const pinnedSet = new Set(profile.pinnedBadges ?? []);
		const pinned = allUnlocked.filter((b) => pinnedSet.has(b.id));
		return (pinned.length > 0 ? pinned : allUnlocked).slice(0, 2);
	}, [profile.pinnedBadges, statsQuery.data?.badges]);

	const visibleFavorites = useMemo(
		() => resolvedFavorites.slice(0, 5),
		[resolvedFavorites],
	);

	if (visibleBadges.length === 0 && visibleFavorites.length === 0) {
		return null;
	}

	return (
		<>
			{visibleBadges.length > 0 && (
				<div className="mt-2.5 flex max-w-full flex-wrap items-center justify-center gap-1">
					{visibleBadges.map((badge) => {
						const name = getLocalizedBadgeName(badge, locale);
						return (
							<span
								key={badge.id}
								title={name}
								style={{
									backgroundColor:
										"var(--profile-pill-bg, rgba(255, 255, 255, 0.05))",
									borderColor: "var(--profile-pill-border, transparent)",
								}}
								className="inline-flex h-5 max-w-full items-center gap-1 rounded-full border px-2.5 text-[10px] font-medium text-zinc-200"
							>
								<AnimeBadgeEmblem
									badgeId={badge.id}
									rarity={normalizeBadgeRarity(badge.rarity)}
									size="sm"
								/>
								<span className="truncate">{name}</span>
							</span>
						);
					})}
				</div>
			)}

			{visibleFavorites.length > 0 && (
				<div className="mt-auto grid w-full grid-cols-5 gap-1.5 pt-3">
					{visibleFavorites.map((fav) => {
						const cover = fav.coverUrl
							? toWalunaImageUrl(fav.coverUrl)
							: undefined;
						return (
							<div
								key={fav.id}
								title={fav.title}
								className="aspect-[2/3] overflow-hidden rounded-md bg-white/[0.04] transition-transform duration-150 ease-out group-hover:scale-[1.02]"
							>
								{cover && (
									<img
										src={cover}
										alt=""
										loading="lazy"
										decoding="async"
										draggable={false}
										className="size-full object-cover"
									/>
								)}
							</div>
						);
					})}
				</div>
			)}
		</>
	);
}

function ProfileChoice({
	profile,
	index = 0,
	active = false,
	busy = false,
	loading = false,
	placeholder = false,
	onEnter,
	onEdit,
}: {
	profile?: UserProfile;
	index?: number;
	active?: boolean;
	busy?: boolean;
	loading?: boolean;
	placeholder?: boolean;
	onEnter?: () => void;
	onEdit?: () => void;
}) {
	const { t } = useI18n();
	const customizationsEnabled = useProfileCustomizationsEnabled();
	const themeTokens = useMemo(
		() => computeProfileThemeTokens(profile?.profileTheme, customizationsEnabled),
		[profile?.profileTheme, customizationsEnabled],
	);

	if (placeholder || !profile) {
		return (
			<div
				className="profile-choice-enter flex h-[348px] w-[224px] flex-col items-center justify-center rounded-2xl bg-white/[0.02] p-5 sm:h-[372px] sm:w-[248px]"
				aria-busy="true"
			>
				<Skeleton
					circle
					width={96}
					height={96}
					containerClassName="leading-none"
				/>
				<p className="mt-4 w-full text-center text-base font-semibold">
					<Skeleton width="60%" />
				</p>
			</div>
		);
	}

	const parsedBanner = parseProfileMediaFraming(profile.banner);
	const resolvedBanner = resolveProfileMediaUrl(parsedBanner.url);
	const bannerStyle = getProfileMediaImageStyle(parsedBanner.framing);
	const accent = themeTokens.isThemed
		? themeTokens.primaryColor
		: profile.accentColor || "#a1a1aa";
	const hasProfileEffect =
		customizationsEnabled && Boolean(profile.profileEffect);

	return (
		<div
			className={cn(
				"profile-choice-enter group relative h-[348px] w-[224px] transform-gpu transition-[transform,opacity] duration-200 ease-out [contain:layout_paint_style] hover:-translate-y-1.5 active:scale-[0.985] sm:h-[372px] sm:w-[248px]",
				busy && !loading && "scale-95 opacity-20",
				loading && "z-40 scale-[1.04]",
			)}
			style={
				{
					"--profile-choice-delay": `${index * 55}ms`,
				} as CSSProperties
			}
		>
			<ThemedProfileCard
				theme={profile.profileTheme}
				rimWidth={1.5}
				className="size-full text-center"
				innerClassName={cn(
					!themeTokens.isThemed &&
						((active || loading)
							? "bg-[#15151b] hover:bg-[#18181f]"
							: "bg-[#111115] hover:bg-[#16161c]"),
				)}
			>
				{/* Main clickable card surface */}
				<button
					type="button"
					disabled={busy}
					onClick={onEnter}
					aria-label={t("profilePage.enterProfileAria", { name: profile.name })}
					aria-busy={loading}
					className="flex w-full flex-1 flex-col items-center text-center outline-none disabled:cursor-wait disabled:opacity-70"
				>
					{/* Clean Ambient Banner Top (true alpha mask fade into card surface — zero 1px seam) */}
					<div
						className="relative h-24 w-full shrink-0 overflow-hidden sm:h-28"
						style={{
							maskImage:
								"linear-gradient(to bottom, #000 30%, rgba(0, 0, 0, 0.72) 62%, transparent 98%)",
							WebkitMaskImage:
								"linear-gradient(to bottom, #000 30%, rgba(0, 0, 0, 0.72) 62%, transparent 98%)",
						}}
					>
						{resolvedBanner ? (
							<img
								src={resolvedBanner}
								alt=""
								loading="eager"
								decoding="async"
								style={bannerStyle}
								className="size-full transform-gpu object-cover opacity-80 transition-transform duration-300 ease-out group-hover:scale-[1.03]"
							/>
						) : (
							<div
								className="size-full"
								style={{
									background: themeTokens.isThemed
										? `linear-gradient(180deg, ${themeTokens.primaryColor} 0%, transparent 100%)`
										: `radial-gradient(ellipse 80% 90% at 50% 10%, ${accent}, transparent 75%)`,
									opacity: themeTokens.isThemed ? 0.75 : 0.35,
								}}
							/>
						)}
					</div>

					{/* Centered Waluna Identity + Achievements + Top Favorites */}
					<div className="relative z-10 -mt-12 flex w-full flex-1 flex-col items-center px-4 pb-4">
						<div className="transform-gpu transition-transform duration-200 ease-out group-hover:scale-[1.04]">
							<ProfileAvatarView
								name={profile.name}
								avatar={profile.avatar}
								accentColor={profile.accentColor}
								cosmetics={profile.cosmetics}
								decoration={profile.avatarDecoration}
								frameVariant="compact"
								size="lg"
								className="border-0 shadow-[0_10px_28px_rgba(0,0,0,0.55)]"
							/>
						</div>

						<ProfileNameplate
							nameplate={profile.nameplate}
							alwaysAnimate
							className={cn(
								"mt-3.5 max-w-full",
								customizationsEnabled && profile.nameplate
									? "w-full rounded-xl px-3 py-1.5"
									: "",
							)}
						>
							<p className="max-w-full truncate text-base font-semibold text-white">
								<ProfileDisplayName
									name={profile.name}
									nameStyle={profile.nameStyle}
								/>
							</p>
						</ProfileNameplate>

						{profile.bio && (
							<p
								style={{
									color: "var(--profile-text-muted, rgb(161 161 170))",
								}}
								className="mt-1.5 line-clamp-2 max-w-full text-[11px] leading-relaxed"
							>
								{profile.bio}
							</p>
						)}

						<ProfileCardFooterShowcase profile={profile} />
					</div>
				</button>

				{/* Auto-playing Discord-timed Profile Effect overlay */}
				{hasProfileEffect && (
					<ProfileEffectOverlay
						effect={profile.profileEffect}
						active
						alwaysAnimate
						className="z-20"
					/>
				)}

				{profile.hasPin && (
					<span
						title={t("profilePage.pinProtectedTitle")}
						className="pointer-events-none absolute left-2.5 top-2.5 z-30 flex size-7 items-center justify-center rounded-full bg-black/60 text-zinc-300"
					>
						<Lock className="size-3.5" />
					</span>
				)}

				<button
					type="button"
					onClick={onEdit}
					aria-label={t("profilePage.editProfileAria", { name: profile.name })}
					className="absolute right-2.5 top-2.5 z-30 flex size-8 transform-gpu items-center justify-center rounded-full bg-black/60 text-zinc-300 opacity-100 transition-[opacity,transform,color] duration-150 hover:bg-black/80 hover:text-white active:scale-95 sm:opacity-0 sm:group-hover:opacity-100"
				>
					<Edit3 className="size-3.5" />
				</button>
			</ThemedProfileCard>
		</div>
	);
}

function AddProfileChoice({
	index,
	onClick,
}: {
	index: number;
	onClick: () => void;
}) {
	const { t } = useI18n();
	return (
		<button
			type="button"
			onClick={onClick}
			aria-label={t("profile.newProfile")}
			className="profile-choice-enter group flex h-[348px] w-[224px] flex-col items-center justify-center gap-3 rounded-2xl bg-white/[0.018] text-center text-zinc-500 transition-[transform,background-color,color] duration-200 hover:-translate-y-1.5 hover:bg-white/[0.04] hover:text-zinc-100 active:scale-[0.98] sm:h-[372px] sm:w-[248px]"
			style={
				{
					"--profile-choice-delay": `${index * 55}ms`,
				} as CSSProperties
			}
		>
			<span className="flex size-14 items-center justify-center rounded-full bg-white/[0.04] transition-colors group-hover:bg-white/[0.08]">
				<Plus className="size-6" />
			</span>
			<span className="text-sm font-semibold">{t("profile.newProfile")}</span>
		</button>
	);
}

function ProfileEditorModal({
	draftName,
	draftBio,
	draftBanner,
	draftAvatar,
	draftAccent,
	customAvatarUrl,
	editingProfile,
	uploadingMedia,
	updatingPin,
	onNameChange,
	onBioChange,
	onBannerChange,
	onAccentChange,
	onCustomAvatarChange,
	onApplyCustomAvatar,
	onUploadMedia,
	onApplyFraming,
	onSavePin,
	onRemovePin,
	onOpenAvatarPicker,
	onOpenBannerPicker,
	pickerOpen,
	onCancel,
	onSave,
	onDelete,
	saving,
	deleting,
}: {
	draftName: string;
	draftBio: string;
	draftBanner: string;
	draftAvatar: string;
	draftAccent: string;
	customAvatarUrl: string;
	editingProfile?: UserProfile;
	uploadingMedia: boolean;
	updatingPin: boolean;
	onNameChange: (value: string) => void;
	onBioChange: (value: string) => void;
	onBannerChange: (value: string) => void;
	onAccentChange: (value: string) => void;
	onCustomAvatarChange: (value: string) => void;
	onApplyCustomAvatar: () => void;
	onUploadMedia: (kind: "avatar" | "banner", file: File) => void;
	onApplyFraming: (kind: "avatar" | "banner", nextValue: string) => void;
	onSavePin: (pin: string, currentPin?: string) => Promise<boolean>;
	onRemovePin: (currentPin?: string) => Promise<boolean>;
	onOpenAvatarPicker: () => void;
	onOpenBannerPicker: () => void;
	pickerOpen: boolean;
	onCancel: () => void;
	onSave: () => void;
	onDelete?: () => void;
	saving: boolean;
	deleting: boolean;
}) {
	const { t } = useI18n();
	const cosmeticsEnabled = useProfileCustomizationsEnabled();
	const [editorTab, setEditorTab] = useState<
		"profile" | "decoration" | "nameplate" | "effect" | "theme"
	>("profile");
	const [effectReplayKey, setEffectReplayKey] = useState(0);
	const [nameStylePanelOpen, setNameStylePanelOpen] = useState(false);
	const [draftTheme, setDraftTheme] = useState<ProfileTheme>(
		() => editingProfile?.profileTheme ?? DEFAULT_PROFILE_THEME,
	);
	const [draftNameStyle, setDraftNameStyle] = useState<NameStyleConfig | null>(
		() => editingProfile?.nameStyle ?? null,
	);
	useEffect(() => {
		setDraftTheme(editingProfile?.profileTheme ?? DEFAULT_PROFILE_THEME);
	}, [editingProfile?.id, editingProfile?.profileTheme]);
	useEffect(() => {
		setDraftNameStyle(editingProfile?.nameStyle ?? null);
	}, [editingProfile?.id, editingProfile?.nameStyle]);
	useEffect(() => {
		if (editorTab !== "profile") setNameStylePanelOpen(false);
	}, [editorTab]);
	const [customAvatarModalOpen, setCustomAvatarModalOpen] = useState(false);
	const [imageEditorKind, setImageEditorKind] =
		useState<ProfileImageEditorKind | null>(null);
	const [pinValue, setPinValue] = useState("");
	const [currentPinValue, setCurrentPinValue] = useState("");
	const avatarFileRef = useRef<HTMLInputElement>(null);
	const bannerFileRef = useRef<HTMLInputElement>(null);
	const isNew = !editingProfile;
	const showCosmeticsTabs = !isNew && cosmeticsEnabled;
	const activeEditorTab = showCosmeticsTabs ? editorTab : "profile";
	const parsedBanner = parseProfileMediaFraming(draftBanner);
	const resolvedBanner = resolveProfileMediaUrl(parsedBanner.url);
	const bannerPreviewStyle = getProfileMediaImageStyle(parsedBanner.framing);

	useEffect(() => {
		const prevBody = document.body.style.overflow;
		const prevHtml = document.documentElement.style.overflow;
		document.body.style.overflow = "hidden";
		document.documentElement.style.overflow = "hidden";
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === "Escape" && !pickerOpen) onCancel();
		};
		window.addEventListener("keydown", onKeyDown);
		return () => {
			window.removeEventListener("keydown", onKeyDown);
			document.body.style.overflow = prevBody;
			document.documentElement.style.overflow = prevHtml;
		};
	}, [onCancel, pickerOpen]);

	if (typeof document === "undefined") return null;

	const editorTabs: Array<{
		id: "profile" | "decoration" | "nameplate" | "effect" | "theme";
		label: string;
		icon: typeof UserRound;
	}> = [
		{ id: "profile", label: t("profile.editor.tabProfile"), icon: UserRound },
		{ id: "decoration", label: t("profile.editor.tabDecoration"), icon: Frame },
		{ id: "nameplate", label: t("profile.editor.tabNameplate"), icon: Layers },
		{ id: "effect", label: t("profile.editor.tabEffect"), icon: Sparkles },
		{ id: "theme", label: t("profile.editor.tabTheme"), icon: Palette },
	];

	const previewThemeTokens = useMemo(
		() => computeProfileThemeTokens(draftTheme, cosmeticsEnabled),
		[draftTheme, cosmeticsEnabled],
	);

	return createPortal(
		<div
			className="fixed inset-0 z-[220] flex items-center justify-center bg-black/82 px-4 pt-12 pb-6"
			onClick={onCancel}
			inert={pickerOpen ? true : undefined}
			role="dialog"
			aria-modal="true"
			aria-label={isNew ? t("profile.create") : t("profile.edit")}
		>
			<section
				onClick={(e) => e.stopPropagation()}
				style={
					previewThemeTokens.isThemed
						? {
								...previewThemeTokens.cssVars,
								padding: "1.5px",
								backgroundImage: previewThemeTokens.rimGradient,
							}
						: undefined
				}
				className={cn(
					"relative flex max-h-[calc(100dvh-5rem)] w-full transform-gpu flex-col overflow-hidden rounded-2xl text-zinc-100 shadow-[0_24px_64px_rgba(0,0,0,0.88)] [contain:layout_style]",
					!previewThemeTokens.isThemed && "bg-[#0d0d10]",
					activeEditorTab === "profile" && !nameStylePanelOpen
						? "max-w-[490px]"
						: activeEditorTab === "effect" || activeEditorTab === "theme"
							? "max-w-4xl"
							: "max-w-2xl",
				)}
			>
				<div
					style={
						previewThemeTokens.isThemed
							? {
									backgroundImage: previewThemeTokens.bodyGradient,
									borderRadius: "calc(1rem - 1.5px)",
								}
							: undefined
					}
					className="relative flex max-h-[calc(100dvh-5rem-3px)] w-full flex-col overflow-hidden"
				>
				{/* Profile Effect overlay directly on the Editar Perfil card (auto-playing Discord timing) */}
				{activeEditorTab === "profile" &&
					!nameStylePanelOpen &&
					editingProfile?.profileEffect && (
						<ProfileEffectOverlay
							effect={editingProfile.profileEffect}
							active
							alwaysAnimate
							className="z-30"
						/>
					)}
				{/* Clean Floating Waluna Modal Header */}
				<div className="relative flex shrink-0 flex-col items-center gap-3 border-b border-white/[0.06] px-6 pt-5 pb-3.5">
					<h2 className="text-sm font-semibold tracking-tight text-zinc-100">
						{isNew ? t("profile.create") : t("profile.edit")}
					</h2>
					<button
						type="button"
						onClick={onCancel}
						aria-label={t("common.close")}
						className="absolute right-4 top-4 inline-flex size-8 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-white"
					>
						<X className="size-4" />
					</button>

					{showCosmeticsTabs && (
						<div className="inline-flex items-center gap-1 rounded-xl bg-white/[0.035] p-1">
							{editorTabs.map((tab) => {
								const Icon = tab.icon;
								const active = activeEditorTab === tab.id;
								return (
									<button
										key={tab.id}
										type="button"
										onClick={() => {
											setEditorTab(tab.id);
											if (tab.id === "profile") setNameStylePanelOpen(false);
										}}
										className={cn(
											"inline-flex h-8 shrink-0 transform-gpu items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-medium transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.96]",
											active
												? "bg-zinc-200 text-zinc-950"
												: "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100",
										)}
									>
										<Icon className="size-3.5 shrink-0" />
										<span>{tab.label}</span>
									</button>
								);
							})}
						</div>
					)}
				</div>

				{/* Scrollable Body (Profile tab fits cleanly without scrollbar; cosmetics tabs use sleek scrollbar) */}
				<div
					key={`${activeEditorTab}-${nameStylePanelOpen ? "ns" : "base"}`}
					className={cn(
						"waluna-profile-tab-panel flex-1 overflow-y-auto px-6",
						activeEditorTab === "profile" && !nameStylePanelOpen
							? "space-y-3 py-4 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
							: "profile-scrollbar space-y-4 py-5",
					)}
				>
					{activeEditorTab === "decoration" && editingProfile && (
						<div className="space-y-4">
							{/* Compact Live Preview (extra padding so 1.2x decoration never clips) */}
							<div className="flex items-center gap-4 overflow-visible rounded-xl bg-white/[0.03] px-5 py-4">
								<ProfileAvatarView
									name={draftName || editingProfile.name}
									avatar={draftAvatar}
									accentColor={draftAccent}
									decoration={editingProfile.avatarDecoration}
									size="md"
								/>
								<div className="min-w-0 flex-1">
									<p className="truncate text-sm font-semibold text-zinc-100">
										<StyledUsername
											name={draftName || editingProfile.name}
											style={draftNameStyle}
											forceAnimate
										/>
									</p>
									<p className="mt-0.5 text-xs text-zinc-500">
										{editingProfile.avatarDecoration
											? editingProfile.avatarDecoration.name
											: t("profile.editor.noDecoration")}
									</p>
								</div>
							</div>
							<ProfileDecorationsPicker profile={editingProfile} />
						</div>
					)}

					{activeEditorTab === "nameplate" && editingProfile && (
						<div className="space-y-4">
							{/* Live Borderless Nameplate Strip Preview */}
							<ProfileNameplate
								nameplate={editingProfile.nameplate}
								alwaysAnimate
								className="rounded-xl bg-white/[0.03] px-4 py-3"
							>
								<div className="flex items-center gap-3">
									<ProfileAvatarView
										name={draftName || editingProfile.name}
										avatar={draftAvatar}
										accentColor={draftAccent}
										decoration={editingProfile.avatarDecoration}
										size="sm"
									/>
									<div className="min-w-0 flex-1">
										<p className="truncate text-sm font-semibold text-zinc-50 [text-shadow:0_1px_2px_rgba(0,0,0,0.8)]">
											<StyledUsername
												name={draftName || editingProfile.name}
												style={draftNameStyle}
												forceAnimate
											/>
										</p>
										<p className="truncate text-[11px] text-zinc-300/80">
											{editingProfile.nameplate
												? editingProfile.nameplate.name
												: t("profile.editor.noNameplate")}
										</p>
									</div>
								</div>
							</ProfileNameplate>
							<ProfileNameplatesPicker profile={editingProfile} />
						</div>
					)}

					{(activeEditorTab === "effect" || activeEditorTab === "theme") &&
						editingProfile && (
							<div className="flex flex-col gap-5 md:flex-row md:items-start">
								{/* Left: Minimalist Themed Waluna Profile Card live preview */}
								<div className="mx-auto w-full max-w-[264px] shrink-0 md:sticky md:top-0">
									<ThemedProfileCard
										theme={draftTheme}
										rimWidth={1.5}
										className="w-full"
									>
										<div
											className="relative h-28 w-full shrink-0 overflow-hidden"
											style={{
												maskImage:
													"linear-gradient(to bottom, #000 30%, rgba(0, 0, 0, 0.72) 62%, transparent 98%)",
												WebkitMaskImage:
													"linear-gradient(to bottom, #000 30%, rgba(0, 0, 0, 0.72) 62%, transparent 98%)",
											}}
										>
											{resolvedBanner ? (
												<img
													src={resolvedBanner}
													alt=""
													style={bannerPreviewStyle}
													className="size-full transform-gpu object-cover opacity-80"
												/>
											) : (
												<div
													className="size-full"
													style={{
														background: previewThemeTokens.isThemed
															? `linear-gradient(180deg, ${previewThemeTokens.primaryColor} 0%, transparent 100%)`
															: `radial-gradient(ellipse 80% 90% at 50% 10%, ${draftAccent}, transparent 75%)`,
														opacity: previewThemeTokens.isThemed ? 0.75 : 0.35,
													}}
												/>
											)}
										</div>

										<div className="relative z-10 -mt-12 flex flex-col items-center px-4 pb-5 text-center">
											<ProfileAvatarView
												name={draftName || editingProfile.name}
												avatar={draftAvatar}
												accentColor={draftAccent}
												decoration={editingProfile.avatarDecoration}
												size="lg"
												className="border-0 shadow-[0_10px_28px_rgba(0,0,0,0.55)]"
											/>

											<ProfileNameplate
												nameplate={editingProfile.nameplate}
												alwaysAnimate
												className={cn(
													"mt-3.5 max-w-full",
													editingProfile.nameplate
														? "w-full rounded-xl px-3 py-1.5"
														: "",
												)}
											>
												<p className="truncate text-base font-semibold text-white">
													<StyledUsername
														name={draftName || editingProfile.name}
														style={draftNameStyle}
														forceAnimate
													/>
												</p>
											</ProfileNameplate>

											{(draftBio || editingProfile.bio) && (
												<p
													style={{
														color:
															"var(--profile-text-muted, rgb(161 161 170))",
													}}
													className="mt-1.5 line-clamp-2 text-xs leading-relaxed"
												>
													{draftBio || editingProfile.bio}
												</p>
											)}

											<ProfileCardFooterShowcase profile={editingProfile} />

											{activeEditorTab === "effect" && (
												<div className="mt-3 w-full">
													<div className="flex items-center justify-between gap-2 rounded-xl bg-black/35 px-3 py-2">
														<span className="truncate text-[11px] text-zinc-300">
															{editingProfile.profileEffect
																? editingProfile.profileEffect.name
																: t("profile.editor.noEffect")}
														</span>
														{editingProfile.profileEffect && (
															<button
																type="button"
																onClick={() =>
																	setEffectReplayKey((k) => k + 1)
																}
																title={t("cosmetics.effects.replayIntro")}
																className="relative z-30 inline-flex h-7 shrink-0 transform-gpu items-center gap-1 rounded-lg bg-white/[0.08] px-2 text-[10.5px] font-medium text-zinc-200 transition-[background-color,color,transform] duration-150 hover:bg-white/[0.15] hover:text-white active:scale-[0.95]"
															>
																<RotateCcw className="size-3" />
																<span>
																	{t("cosmetics.effects.replayIntro")}
																</span>
															</button>
														)}
													</div>
												</div>
											)}
										</div>

										<ProfileEffectOverlay
											effect={editingProfile.profileEffect}
											active
											alwaysAnimate
											replayKey={effectReplayKey}
											className="z-20"
										/>
									</ThemedProfileCard>
								</div>

								{/* Right: Effects or Theme Picker */}
								<div className="min-w-0 flex-1">
									{activeEditorTab === "effect" ? (
										<ProfileEffectsPicker profile={editingProfile} />
									) : (
										<ProfileThemePicker
											profile={editingProfile}
											draftBanner={draftBanner}
											draftAvatar={draftAvatar}
											draftTheme={draftTheme}
											onDraftThemeChange={setDraftTheme}
										/>
									)}
								</div>
							</div>
						)}

					{activeEditorTab === "profile" &&
						nameStylePanelOpen &&
						editingProfile && (
							<div className="space-y-4">
								<div className="flex items-center justify-between">
									<button
										type="button"
										onClick={() => setNameStylePanelOpen(false)}
										className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/[0.06] px-3 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.12] hover:text-white"
									>
										<ArrowLeft className="size-3.5" />
										<span>{t("cosmetics.nameStyle.backToProfile")}</span>
									</button>
									<span className="text-xs font-medium text-zinc-400">
										{t("cosmetics.nameStyle.title")}
									</span>
								</div>
								<NameStylePicker
									profile={editingProfile}
									previewName={draftName || editingProfile.name}
									draftStyle={draftNameStyle}
									onDraftStyleChange={setDraftNameStyle}
								/>
							</div>
						)}

					{activeEditorTab === "profile" && !nameStylePanelOpen && (
						<>
					{/* Banner + Avatar Preview */}
					<div>
						<div className="group/banner relative overflow-hidden rounded-xl bg-zinc-900">
							<div className="h-20 w-full overflow-hidden">
								{resolvedBanner ? (
									<img
										src={resolvedBanner}
										alt=""
										style={bannerPreviewStyle}
										className="size-full transform-gpu object-cover opacity-70"
									/>
								) : (
									<div
										className="size-full opacity-40"
										style={{
											background: `radial-gradient(circle at 50% 25%, ${draftAccent}, transparent 70%), linear-gradient(135deg, #18181b, #09090b)`,
										}}
									/>
								)}
							</div>
							<div className="absolute right-2 top-2 flex gap-1.5 opacity-0 transition-opacity duration-150 focus-within:opacity-100 group-hover/banner:opacity-100 [@media(hover:none)]:opacity-100">
								<input
									ref={bannerFileRef}
									type="file"
									accept="image/png,image/jpeg,image/webp"
									className="hidden"
									onChange={(e) => {
										const file = e.target.files?.[0];
										e.target.value = "";
										if (file) onUploadMedia("banner", file);
									}}
								/>
								<button
									type="button"
									disabled={uploadingMedia}
									title={t("profileEditor.uploadBanner")}
									aria-label={t("profileEditor.uploadBanner")}
									onClick={() => bannerFileRef.current?.click()}
									className="inline-flex size-7 items-center justify-center rounded-md bg-black/75 text-zinc-200 transition hover:bg-black hover:text-white disabled:opacity-50"
								>
									<Upload className="size-3.5" />
								</button>
								<button
									type="button"
									title={t("profileEditor.searchBanner")}
									aria-label={t("profileEditor.searchBanner")}
									onClick={onOpenBannerPicker}
									className="inline-flex size-7 items-center justify-center rounded-md bg-black/75 text-zinc-200 transition hover:bg-black hover:text-white"
								>
									<ImageIcon className="size-3.5" />
								</button>
								{resolvedBanner && (
									<button
										type="button"
										title={t("profileEditor.adjustBanner")}
										aria-label={t("profileEditor.adjustBanner")}
										onClick={() => setImageEditorKind("banner")}
										className="inline-flex size-7 items-center justify-center rounded-md bg-black/75 text-zinc-200 transition hover:bg-black hover:text-white"
									>
										<Crop className="size-3.5" />
									</button>
								)}
								{draftBanner && (
									<button
										type="button"
										onClick={() => onBannerChange("")}
										title={t("profileEditor.removeBanner")}
										aria-label={t("profileEditor.removeBanner")}
										className="inline-flex size-7 items-center justify-center rounded-md bg-black/75 text-zinc-300 transition hover:bg-black hover:text-white"
									>
										<X className="size-3.5" />
									</button>
								)}
							</div>
						</div>

						<div className="group/avatar relative -mt-9 flex flex-col items-center">
							<div className="relative z-10 rounded-full">
								<button
									type="button"
									onClick={onOpenAvatarPicker}
									title={t("profileEditor.chooseAvatar")}
									aria-label={t("profileEditor.chooseAvatar")}
									className="relative block rounded-full outline-none focus-visible:ring-2 focus-visible:ring-zinc-100"
								>
									<ProfileAvatarView
										name={
											draftName ||
											editingProfile?.name ||
											t("profile.newProfile")
										}
										avatar={draftAvatar}
										accentColor={draftAccent}
										decoration={editingProfile?.avatarDecoration}
										size="md"
										className="border-0 ring-4 ring-[#0d0d10]"
									/>
								</button>
								<input
									ref={avatarFileRef}
									type="file"
									accept="image/png,image/jpeg,image/webp"
									className="hidden"
									onChange={(e) => {
										const file = e.target.files?.[0];
										e.target.value = "";
										if (file) onUploadMedia("avatar", file);
									}}
								/>
							</div>

							<div className="profile-avatar-dock absolute left-1/2 top-full z-20 pt-2">
								<div className="flex items-center justify-center gap-1 rounded-xl bg-[#141417] p-1 shadow-[0_14px_34px_rgba(0,0,0,0.82)] ring-1 ring-white/[0.08]">
									<button
										type="button"
										title={t("profileEditor.avatarsTitle")}
										aria-label={t("profileEditor.chooseAvatar")}
										onClick={onOpenAvatarPicker}
										className="flex size-8 items-center justify-center rounded-lg text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
									>
										<Search className="size-3.5" />
									</button>
									<button
										type="button"
										title={t("profileEditor.uploadPhoto")}
										aria-label={t("profileEditor.uploadPhoto")}
										onClick={() => avatarFileRef.current?.click()}
										className="flex size-8 items-center justify-center rounded-lg text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
									>
										<Upload className="size-3.5" />
									</button>
									<button
										type="button"
										title={t("profileEditor.imageUrl")}
										aria-label={t("profileEditor.imageUrl")}
										onClick={() => setCustomAvatarModalOpen(true)}
										className="flex size-8 items-center justify-center rounded-lg text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
									>
										<Link2 className="size-3.5" />
									</button>
									{draftAvatar && !draftAvatar.startsWith("waluna://avatar/") && (
										<button
											type="button"
											title={t("profileEditor.adjustPhoto")}
											aria-label={t("profileEditor.adjustAvatarAria")}
											onClick={() => setImageEditorKind("avatar")}
											className="flex size-8 items-center justify-center rounded-lg text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
										>
											<Crop className="size-3.5" />
										</button>
									)}
								</div>
							</div>
						</div>
					</div>

					<div className="space-y-2.5">
						<div className="relative flex items-center gap-1.5">
							<input
								value={draftName}
								onChange={(e) => onNameChange(e.target.value)}
								maxLength={32}
								placeholder={t("profile.editor.namePlaceholder")}
								aria-label={t("profile.editor.namePlaceholder")}
								className={cn(
									"h-10 w-full rounded-lg bg-black/35 px-3 text-center text-sm font-semibold text-zinc-100 placeholder:text-zinc-500 outline-none transition-colors focus:bg-black/50",
									showCosmeticsTabs && "pl-11 pr-11",
								)}
							/>
							{showCosmeticsTabs && (
								<button
									type="button"
									onClick={() => setNameStylePanelOpen(true)}
									title={t("cosmetics.nameStyle.title")}
									aria-label={t("cosmetics.nameStyle.title")}
									className={cn(
										"absolute right-1.5 inline-flex h-7 transform-gpu items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-[background-color,color,transform] duration-150 active:scale-95",
										isNameStyleActive(draftNameStyle)
											? "bg-white/[0.14] text-white"
											: "bg-white/[0.05] text-zinc-400 hover:bg-white/[0.11] hover:text-zinc-100",
									)}
								>
									<Type className="size-3.5" />
									{isNameStyleActive(draftNameStyle) && (
										<span
											className="size-1.5 rounded-full"
											style={{
												backgroundColor:
													draftNameStyle?.colors?.[0] || "#ffffff",
											}}
										/>
									)}
								</button>
							)}
						</div>
						{showCosmeticsTabs && isNameStyleActive(draftNameStyle) && (
							<button
								type="button"
								onClick={() => setNameStylePanelOpen(true)}
								className="flex w-full items-center justify-center gap-2 rounded-lg bg-black/25 px-3 py-1.5 transition-colors hover:bg-black/40"
							>
								<StyledUsername
									name={draftName || editingProfile?.name || ""}
									style={draftNameStyle}
									forceAnimate
									className="text-sm font-semibold"
								/>
							</button>
						)}
						<input
							value={draftBio}
							onChange={(e) => onBioChange(e.target.value)}
							maxLength={180}
							placeholder={t("profile.editor.bioPlaceholder")}
							aria-label={t("profileEditor.bioAria")}
							className="h-9 w-full rounded-lg bg-black/30 px-3 text-center text-xs text-zinc-200 placeholder:text-zinc-500 outline-none transition-colors focus:bg-black/45"
						/>
					</div>

					{/* Centered Accent Swatches + Custom Waluna Color Picker */}
					<div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
						{PROFILE_ACCENTS.map((color) => {
							const selected = draftAccent === color;
							return (
								<button
									key={color}
									type="button"
									onClick={() => onAccentChange(color)}
									className={cn(
										"size-6 transform-gpu rounded-full transition-transform duration-150 hover:scale-110",
										selected &&
											"scale-110 ring-2 ring-zinc-200 ring-offset-2 ring-offset-zinc-950",
									)}
									style={{ backgroundColor: color }}
									aria-label={t("profileEditor.accentColorAria", { color })}
								/>
							);
						})}
						<ProfileColorPicker
							value={draftAccent}
							isCustomActive={!PROFILE_ACCENTS.includes(draftAccent)}
							onChange={onAccentChange}
						/>
					</div>

					{/* Compact Optional PIN */}
					{editingProfile && (
						<div className="rounded-xl bg-zinc-900/55 p-2.5">
							<div className="mb-1.5 flex items-center justify-between">
								<span className="flex items-center gap-1.5 text-xs font-medium text-zinc-300">
									<Lock className="size-3.5 text-zinc-500" />
									{t("profile.editor.pin")}
								</span>
								<span className="text-[11px] text-zinc-500">
									{editingProfile.hasPin
										? t("common.enabled")
										: t("common.disabled")}
								</span>
							</div>
							<div className="flex flex-wrap items-center gap-1.5">
								{editingProfile.hasPin && (
									<input
										type="password"
										inputMode="numeric"
										maxLength={4}
										value={currentPinValue}
										onChange={(e) =>
											setCurrentPinValue(e.target.value.replace(/\D/g, ""))
										}
										placeholder={t("profile.editor.pinCurrent")}
										className="h-8 w-20 rounded-lg bg-zinc-950 px-2.5 text-center text-xs text-zinc-100 placeholder:text-zinc-500 outline-none"
									/>
								)}
								<input
									type="password"
									inputMode="numeric"
									maxLength={4}
									value={pinValue}
									onChange={(e) =>
										setPinValue(e.target.value.replace(/\D/g, ""))
									}
									placeholder={t("profile.editor.pinDigits")}
									className="h-8 flex-1 rounded-lg bg-zinc-950 px-2.5 text-center text-xs text-zinc-100 placeholder:text-zinc-500 outline-none"
								/>
								<button
									type="button"
									disabled={updatingPin || pinValue.length !== 4}
									onClick={async () => {
										const ok = await onSavePin(
											pinValue,
											editingProfile.hasPin ? currentPinValue : undefined,
										);
										if (ok) {
											setPinValue("");
											setCurrentPinValue("");
										}
									}}
									className="h-8 rounded-lg bg-zinc-300 px-3 text-[11px] font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-40"
								>
									{editingProfile.hasPin
										? t("profile.editor.pinChange")
										: t("profile.editor.pinSet")}
								</button>
								{editingProfile.hasPin && (
									<button
										type="button"
										disabled={updatingPin}
										onClick={async () => {
											const ok = await onRemovePin(
												currentPinValue || undefined,
											);
											if (ok) {
												setPinValue("");
												setCurrentPinValue("");
											}
										}}
										className="h-8 rounded-lg bg-zinc-800 px-2.5 text-[11px] text-zinc-300 hover:bg-zinc-700"
									>
										{t("common.remove")}
									</button>
								)}
							</div>
						</div>
					)}
						</>
					)}
				</div>

				{/* Modal Footer */}
				<div className="flex shrink-0 items-center justify-end gap-2 border-t border-white/[0.06] px-6 py-3.5">
					{activeEditorTab === "profile" ? (
						<>
							{onDelete && (
								<button
									type="button"
									disabled={deleting}
									onClick={onDelete}
									className="mr-auto h-9 rounded-lg px-3 text-xs font-medium text-zinc-500 transition hover:bg-zinc-900 hover:text-zinc-200 disabled:opacity-40"
								>
									{deleting ? t("common.deleting") : t("common.delete")}
								</button>
							)}
							<button
								type="button"
								onClick={onCancel}
								className="h-9 rounded-lg px-3.5 text-xs font-medium text-zinc-400 transition hover:bg-zinc-900 hover:text-zinc-100"
							>
								{t("common.cancel")}
							</button>
							<button
								type="button"
								disabled={saving}
								onClick={onSave}
								className="inline-flex h-9 transform-gpu items-center gap-1.5 rounded-lg bg-zinc-300 px-4 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200 active:scale-[0.97] disabled:opacity-50"
							>
								<Check className="size-3.5" />
								<span>{t("common.save")}</span>
							</button>
						</>
					) : (
						<button
							type="button"
							onClick={onCancel}
							className="inline-flex h-9 transform-gpu items-center gap-1.5 rounded-lg bg-zinc-300 px-4 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200 active:scale-[0.97]"
						>
							<Check className="size-3.5" />
							<span>{t("common.done")}</span>
						</button>
					)}
				</div>
				</div>
			</section>

			{customAvatarModalOpen && (
				<CustomAvatarUrlModal
					value={customAvatarUrl}
					onChange={onCustomAvatarChange}
					onCancel={() => setCustomAvatarModalOpen(false)}
					onApply={() => {
						if (!customAvatarUrl.trim()) return;
						onApplyCustomAvatar();
						setCustomAvatarModalOpen(false);
					}}
				/>
			)}

			{imageEditorKind && (
				<ProfileImageEditorModal
					kind={imageEditorKind}
					rawValue={imageEditorKind === "banner" ? draftBanner : draftAvatar}
					displaySrc={
						imageEditorKind === "banner"
							? resolvedBanner || ""
							: resolveProfileMediaUrl(draftAvatar) || draftAvatar
					}
					onCancel={() => setImageEditorKind(null)}
					onApply={(nextValue) => {
						const targetKind = imageEditorKind;
						setImageEditorKind(null);
						onApplyFraming(targetKind, nextValue);
					}}
				/>
			)}
		</div>,
		document.body,
	);
}

function CustomAvatarUrlModal({
	value,
	onChange,
	onCancel,
	onApply,
}: {
	value: string;
	onChange: (value: string) => void;
	onCancel: () => void;
	onApply: () => void;
}) {
	const { t } = useI18n();
	const customAvatarInputId = useId();
	const canApply = value.trim().length > 0;

	return (
		<div
			className="fixed inset-0 z-[240] grid place-items-center bg-black/80 px-5 py-8 backdrop-blur-sm"
			onClick={(event) => {
				event.stopPropagation();
				onCancel();
			}}
		>
			<section
				onClick={(e) => e.stopPropagation()}
				className="w-full max-w-sm rounded-2xl bg-zinc-950 p-5 shadow-2xl"
			>
				<div className="space-y-3">
					<h3 className="text-center text-sm font-semibold text-zinc-100">
						{t("profileEditor.imageUrl")}
					</h3>
					<Input
						id={customAvatarInputId}
						value={value}
						onChange={(event) => onChange(event.target.value)}
						className="h-10 border-0 bg-zinc-900 text-xs text-zinc-100"
						placeholder="https://..."
						autoFocus
					/>
				</div>

				<div className="mt-4 flex justify-end gap-2">
					<Button
						type="button"
						variant="ghost"
						className="h-9 rounded-lg px-3.5 text-xs text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
						onClick={onCancel}
					>
						{t("common.cancel")}
					</Button>
					<Button
						type="button"
						disabled={!canApply}
						className="h-9 gap-1.5 rounded-lg bg-zinc-300 px-4 text-xs font-semibold text-zinc-950 hover:bg-zinc-200 disabled:opacity-40"
						onClick={onApply}
					>
						<Check className="size-3.5" />
						{t("profileEditor.useUrl")}
					</Button>
				</div>
			</section>
		</div>
	);
}

function AvatarPickerOverlay({
	profileName,
	selection,
	onSelect,
	onCancel,
	onSave,
	onApplyFramedUrl,
}: {
	profileName: string;
	selection: AvatarPickerSelection;
	onSelect: (selection: AvatarPickerSelection) => void;
	onCancel: () => void;
	onSave: () => void;
	onApplyFramedUrl: (nextValue: string) => void;
}) {
	const { t, locale } = useI18n();
	const [tab, setTab] = useState<"packs" | "search">("packs");
	const [search, setSearch] = useState("");
	const [submittedQuery, setSubmittedQuery] = useState("");
	const [editingUrl, setEditingUrl] = useState<string | null>(null);
	const rootRef = useRef<HTMLDivElement>(null);
	const searchInputRef = useRef<HTMLInputElement>(null);
	const { data, isLoading, error } = useProfileAvatars(tab === "packs");
	const packsStatusQuery = useProfilePackSyncStatus(true);
	const triggerSync = useTriggerProfilePackSync();
	const avatarSyncProgress = packsStatusQuery.data?.data?.find(
		(item) => item.pluginId === "cr_avatars",
	);
	const avatarGroups = data?.data || [];
	const normalizedSearch = search.trim().toLowerCase();
	const filteredGroups = normalizedSearch
		? avatarGroups
				.map((group) => {
					const titleMatches = group.title
						.toLowerCase()
						.includes(normalizedSearch);
					return {
						...group,
						avatars: titleMatches
							? group.avatars
							: group.avatars.filter((avatar) =>
									avatar.name.toLowerCase().includes(normalizedSearch),
								),
					};
				})
				.filter((group) => group.avatars.length > 0)
		: avatarGroups;

	useEffect(() => {
		if (tab !== "search") return;
		const trimmed = search.trim();
		if (trimmed.length < 2) {
			setSubmittedQuery("");
			return;
		}
		const timer = window.setTimeout(() => setSubmittedQuery(trimmed), 420);
		return () => window.clearTimeout(timer);
	}, [search, tab]);

	const animeCoversQuery = useQuery({
		queryKey: [
			"profile",
			"icon-search-covers",
			locale,
			submittedQuery.toLowerCase(),
		],
		queryFn: () =>
			searchAnimeFn({
				data: { name: submittedQuery, source: "anilist", locale },
			}),
		enabled: tab === "search" && submittedQuery.length >= 2,
		staleTime: 1000 * 60 * 10,
	});

	const backdropsQuery = useQuery({
		queryKey: ["profile", "banner-search", submittedQuery.toLowerCase()],
		queryFn: () => searchProfileBannersFn({ data: submittedQuery }),
		enabled: tab === "search" && submittedQuery.length >= 2,
		staleTime: 1000 * 60 * 10,
	});

	const searchImages: string[] = [];
	const seenSearch = new Set<string>();
	for (const anime of animeCoversQuery.data?.data ?? []) {
		if (anime.isAdult) continue;
		const url =
			anime.artwork?.coverLarge ||
			anime.artwork?.coverMedium ||
			anime.coverImage?.extraLarge ||
			anime.coverImage?.large;
		if (url && !seenSearch.has(url)) {
			seenSearch.add(url);
			searchImages.push(url);
		}
	}
	for (const item of backdropsQuery.data?.data ?? []) {
		if (item.url && !seenSearch.has(item.url)) {
			seenSearch.add(item.url);
			searchImages.push(item.url);
		}
	}

	const isSearchingRemote =
		animeCoversQuery.isFetching || backdropsQuery.isFetching;
	const searchCentered = tab === "search" && search.trim().length === 0;

	const handleTabChange = (nextTab: "packs" | "search") => {
		setTab(nextTab);
		if (nextTab === "search") {
			window.requestAnimationFrame(() => searchInputRef.current?.focus());
		}
	};

	useProfilePickerKeyboard(rootRef, () => {
		if (editingUrl) return;
		onCancel();
	});

	// Lock background scroll so wheel/pointer events never bleed to the screen behind
	useEffect(() => {
		const prevBody = document.body.style.overflow;
		const prevHtml = document.documentElement.style.overflow;
		document.body.style.overflow = "hidden";
		document.documentElement.style.overflow = "hidden";
		return () => {
			document.body.style.overflow = prevBody;
			document.documentElement.style.overflow = prevHtml;
		};
	}, []);

	if (typeof document === "undefined") return null;

	return createPortal(
		<div
			ref={rootRef}
			role="dialog"
			aria-modal="true"
			aria-label={t("profilePicker.chooseAvatarAria")}
			tabIndex={-1}
			onPointerDown={(e) => e.stopPropagation()}
			onWheel={(e) => e.stopPropagation()}
			className="profile-picker-screen fixed inset-0 z-[260] flex flex-col bg-zinc-950 text-zinc-100 outline-none"
		>
			<header className="profile-picker-header relative z-20 grid shrink-0 grid-cols-1 items-center gap-3 px-5 pb-4 pt-[calc(var(--waluna-titlebar-height,0px)+1rem)] md:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,26rem)_minmax(0,1fr)]">
				<div className="flex min-w-0 items-center gap-3 lg:justify-self-start">
					<div className="flex min-w-0 items-center gap-2">
						<span className="max-w-36 truncate text-sm font-semibold text-zinc-300">
							{profileName}
						</span>
						<ProfileAvatarView
							name={profileName}
							avatar={selection.avatar}
							accentColor={selection.accentColor}
							size="xs"
						/>
					</div>

					<div className="flex items-center gap-1 rounded-lg bg-zinc-900/90 p-0.5">
						<button
							type="button"
							onClick={() => handleTabChange("packs")}
							className={cn(
								"rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors",
								tab === "packs"
									? "bg-zinc-200 text-zinc-950"
									: "text-zinc-400 hover:text-zinc-100",
							)}
						>
							{t("profilePicker.tabPacks")}
						</button>
						<button
							type="button"
							onClick={() => handleTabChange("search")}
							className={cn(
								"rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors",
								tab === "search"
									? "bg-zinc-200 text-zinc-950"
									: "text-zinc-400 hover:text-zinc-100",
							)}
						>
							{t("profilePicker.tabSearch")}
						</button>
					</div>
				</div>

				{/* GPU-animated floating search bar: centers on empty "Buscar", glides up on input */}
				<form
					onSubmit={(e) => {
						e.preventDefault();
						const trimmed = search.trim();
						if (tab === "search" && trimmed.length >= 2) {
							setSubmittedQuery(trimmed);
						}
					}}
					style={{
						transform: searchCentered
							? "translate3d(0, calc(42dvh - 50%), 0) scale3d(1.06, 1.06, 1)"
							: "translate3d(0, 0, 0) scale3d(1, 1, 1)",
					}}
					className="relative z-30 w-full max-w-md transform-gpu transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] lg:max-w-none"
				>
					<Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
					<input
						ref={searchInputRef}
						type="text"
						value={search}
						onChange={(e) => setSearch(e.target.value)}
						placeholder={t("profilePicker.searchAnimePlaceholder")}
						aria-label={t("profilePicker.searchAvatarAria")}
						autoFocus
						className={cn(
							"h-10 w-full rounded-xl bg-zinc-900 pl-10 pr-9 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none transition-shadow duration-200",
							searchCentered
								? "shadow-[0_18px_48px_rgba(0,0,0,0.65)] ring-1 ring-white/[0.08]"
								: "focus:bg-zinc-900/90",
						)}
					/>
					{search && (
						<button
							type="button"
							onClick={() => {
								setSearch("");
								setSubmittedQuery("");
								searchInputRef.current?.focus();
							}}
							aria-label={t("profilePicker.clearSearchAria")}
							className="absolute right-2 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-200"
						>
							<X className="size-3.5" />
						</button>
					)}
				</form>

				<div className="flex shrink-0 items-center gap-2 sm:gap-3 lg:justify-self-end">
					{tab === "packs" && avatarSyncProgress?.status !== "running" && (
						<button
							type="button"
							onClick={() =>
								triggerSync.mutate({
									pluginId: "cr_avatars",
									retryFailed: true,
								})
							}
							disabled={triggerSync.isPending}
							title={t("profilePicker.syncAvatarsPack")}
							aria-label={t("profilePicker.syncAvatarsPack")}
							className="flex size-9 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-zinc-900 hover:text-zinc-100 disabled:opacity-40"
						>
							<RefreshCw
								className={cn(
									"size-3.5",
									triggerSync.isPending && "animate-spin",
								)}
							/>
						</button>
					)}
					{selection.avatar && !selection.avatar.startsWith("waluna://avatar/") && (
						<button
							type="button"
							onClick={() => setEditingUrl(selection.avatar)}
							title={t("profileEditor.adjustPhoto")}
							aria-label={t("profileEditor.adjustPhoto")}
							className="flex size-9 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-zinc-900 hover:text-zinc-100"
						>
							<Crop className="size-3.5" />
						</button>
					)}
					<Button
						type="button"
						variant="ghost"
						className="h-9 rounded-lg px-3 text-xs font-semibold text-zinc-400 transition hover:bg-zinc-900 hover:text-zinc-100"
						onClick={onCancel}
					>
						{t("common.cancel")}
					</Button>
					<Button
						type="button"
						className="h-9 gap-1.5 rounded-lg bg-zinc-300 px-4 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200"
						onClick={onSave}
					>
						<Check className="size-3.5" />
						{t("profilePicker.select")}
					</Button>
				</div>
			</header>

			<main className="profile-scrollbar min-h-0 flex-1 overflow-y-auto">
				{tab === "packs" ? (
					<div className="space-y-12 pb-14 pl-5 pt-4 md:pl-8">
						<div className="pr-5 md:pr-8">
							<ProfilePackProgressBar
								progress={avatarSyncProgress}
								isTriggering={triggerSync.isPending}
								onRetry={() =>
									triggerSync.mutate({
										pluginId: "cr_avatars",
										retryFailed: true,
									})
								}
							/>
						</div>

						{isLoading && avatarGroups.length === 0 && (
							<div className="flex min-h-[40vh] items-center justify-center gap-3 pr-5 text-sm font-medium text-zinc-500">
								<Loader2 className="h-4 w-4 animate-spin" />
								{t("profilePicker.loadingAvatars")}
							</div>
						)}

						{error && (
							<div className="pr-5 text-sm text-zinc-400">
								{t("profilePicker.loadAvatarsError", { error: String(error) })}
							</div>
						)}

						{!isLoading && !error && filteredGroups.length === 0 && (
							<div className="flex min-h-[40vh] items-center justify-center pr-5 text-sm text-zinc-500">
								{avatarSyncProgress?.status === "running"
									? t("profilePicker.downloading")
									: t("profilePicker.noResults")}
							</div>
						)}

						{!isLoading &&
							!error &&
							filteredGroups.map((group, groupIndex) => (
								<section key={group.title} className="space-y-5">
									<h3 className="text-xl font-semibold text-zinc-100 md:text-2xl">
										{group.title}
									</h3>
									<AvatarRailRow
										groupIndex={groupIndex}
										avatars={group.avatars}
										selection={selection}
										onSelect={onSelect}
									/>
								</section>
							))}
					</div>
				) : (
					<div className="px-5 pb-14 pt-4 md:px-8">
						{submittedQuery && isSearchingRemote && searchImages.length === 0 && (
							<div className="flex min-h-[45vh] items-center justify-center gap-2.5 text-sm font-medium text-zinc-500">
								<Loader2 className="h-4 w-4 animate-spin" />
								{t("profilePicker.searching")}
							</div>
						)}

						{submittedQuery && !isSearchingRemote && searchImages.length === 0 && (
							<div className="flex min-h-[45vh] items-center justify-center text-sm text-zinc-500">
								{t("profilePicker.noResults")}
							</div>
						)}

						{submittedQuery && searchImages.length > 0 && (
							<div className="waluna-profile-tab-panel mx-auto max-w-6xl">
								<div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
									{searchImages.map((url) => (
										<button
											key={url}
											type="button"
											aria-label={t("profilePicker.createIconFromPhotoAria")}
											onClick={() => setEditingUrl(url)}
											className="group relative aspect-square w-full transform-gpu overflow-hidden rounded-2xl bg-zinc-900 ring-1 ring-white/[0.06] transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:ring-white/30 focus-visible:ring-2 focus-visible:ring-zinc-100"
										>
											<img
												src={url}
												alt=""
												loading="lazy"
												decoding="async"
												className="size-full transform-gpu object-cover transition-transform duration-300 group-hover:scale-[1.04]"
											/>
											<span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
												<Crop className="size-5 text-white" />
											</span>
										</button>
									))}
								</div>
							</div>
						)}
					</div>
				)}
			</main>

			{editingUrl && (
				<ProfileImageEditorModal
					kind="avatar"
					rawValue={editingUrl}
					displaySrc={resolveProfileMediaUrl(editingUrl) || editingUrl}
					onCancel={() => setEditingUrl(null)}
					onApply={(nextValue) => {
						setEditingUrl(null);
						onApplyFramedUrl(nextValue);
					}}
				/>
			)}
		</div>,
		document.body,
	);
}

const AvatarRailRow = memo(function AvatarRailRow({
	groupIndex,
	avatars,
	selection,
	onSelect,
}: {
	groupIndex: number;
	avatars: { id: string; name: string; accent: string }[];
	selection: AvatarPickerSelection;
	onSelect: (selection: AvatarPickerSelection) => void;
}) {
	const { t } = useI18n();
	const [visible, setVisible] = useState(groupIndex < 3);
	const sentinelRef = useRef<HTMLDivElement>(null);
	const scrollRef = useRef<HTMLDivElement>(null);
	const { canScrollLeft, canScrollRight, update } =
		useRailScrollState(scrollRef);

	const scrollRow = useCallback(
		(direction: -1 | 1) => {
			const node = scrollRef.current;
			if (!node) return;
			node.scrollBy({
				left: direction * Math.max(420, node.clientWidth * 0.72),
				behavior: "smooth",
			});
			window.setTimeout(update, 260);
		},
		[update],
	);

	useEffect(() => {
		if (visible) return;
		const el = sentinelRef.current;
		if (!el) return;
		const observer = new IntersectionObserver(
			([entry]) => {
				if (entry.isIntersecting) {
					setVisible(true);
					observer.disconnect();
				}
			},
			{ rootMargin: "200px" },
		);
		observer.observe(el);
		return () => observer.disconnect();
	}, [visible]);

	if (!visible) {
		return <div ref={sentinelRef} className="h-44 md:h-52" />;
	}

	return (
		<div className="relative">
			<ProfileRailArrowButton
				direction="left"
				visible={canScrollLeft}
				ariaLabel={t("profilePicker.prevAvatarsAria")}
				onClick={() => scrollRow(-1)}
			/>
			<div
				ref={scrollRef}
				className="home-row-scroll flex gap-8 overflow-x-auto scroll-smooth pb-3 pl-0.5 pr-8 pt-2 md:gap-12"
			>
				{avatars.map((avatar) => (
					<button
						key={avatar.id}
						type="button"
						onClick={() =>
							onSelect({ avatar: avatar.id, accentColor: avatar.accent })
						}
						className={cn(
							"profile-avatar-choice group relative shrink-0 transform-gpu rounded-full p-1 outline-none transition-transform duration-200 focus-visible:ring-2 focus-visible:ring-zinc-100/80",
							selection.avatar === avatar.id
								? "ring-2 ring-zinc-100"
								: "hover:-translate-y-1",
						)}
					>
						<ProfileAvatarView
							name={avatar.name}
							avatar={avatar.id}
							accentColor={avatar.accent}
							size="picker"
							className={cn(
								selection.avatar === avatar.id
									? "border-zinc-100"
									: "border-zinc-800/80 group-hover:border-zinc-300",
							)}
						/>
					</button>
				))}
			</div>
			<ProfileRailArrowButton
				direction="right"
				visible={canScrollRight}
				ariaLabel={t("profilePicker.nextAvatarsAria")}
				onClick={() => scrollRow(1)}
			/>
		</div>
	);
});
