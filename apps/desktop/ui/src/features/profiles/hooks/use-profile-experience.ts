import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
	useActivateProfile,
	useActiveProfile,
	useClearProfilePin,
	useCreateProfile,
	useDeleteProfile,
	useProfileAvatars,
	useProfiles,
	useSetProfilePin,
	useUpdateProfile,
	useUploadProfileMedia,
	useVerifyProfilePin,
} from "@/hooks/useProfiles";
import { t as translate, useI18n } from "@/lib/i18n";
import type { ProfilePageTab } from "@/routes/profiles";
import type { UserProfile } from "@/server/profiles";
import {
	DEFAULT_PROFILE_AVATAR,
	getFallbackAvatarSelection,
	PROFILE_ACCENTS,
} from "../constants/profile-avatars";
import {
	getAskProfileOnStart,
	PROFILE_SELECTION_PERSIST_KEY,
	PROFILE_SELECTION_SESSION_KEY,
	setAskProfileOnStart,
} from "../constants/profile-session";

export type ProfileExperienceProps = {
	mode?: "startup" | "manage";
	initialTab?: ProfilePageTab;
	initialView?: "profile" | "switch";
	onEnter?: (profile: UserProfile) => void;
};

export type AvatarPickerSelection = {
	avatar: string;
	accentColor: string;
};

export type ProfileExperienceViewModel = {
	isStartup: boolean;
	isFirstEntry: boolean;
	isLoading: boolean;
	viewMode: "profile" | "switch";
	initialTab?: ProfilePageTab;
	profiles: UserProfile[];
	activeProfile?: UserProfile;
	activeProfileId?: string;
	editingId: string | null;
	editingProfile?: UserProfile;
	draftName: string;
	draftBio: string;
	draftBanner: string;
	draftAvatar: string;
	draftAccent: string;
	customAvatarUrl: string;
	sourcePanelOpen: boolean;
	avatarPickerSelection: AvatarPickerSelection | null;
	bannerPickerOpen: boolean;
	activatingProfileId: string | null;
	savingProfile: boolean;
	deletingProfile: boolean;
	uploadingMedia: boolean;
	pinTargetProfile: UserProfile | null;
	pinError: string | null;
	verifyingPin: boolean;
	updatingPin: boolean;
	askOnStart: boolean;
	setViewMode: (view: "profile" | "switch") => void;
	toggleAskOnStart: () => void;
	beginCreate: () => void;
	beginEdit: (profile: UserProfile) => void;
	enterProfile: (profile: UserProfile) => void;
	submitPin: (pin: string) => void;
	cancelPin: () => void;
	saveProfilePin: (pin: string, currentPin?: string) => Promise<boolean>;
	removeProfilePin: (currentPin?: string) => Promise<boolean>;
	uploadMediaFile: (kind: "avatar" | "banner", file: File) => void;
	removeProfile: (profile: UserProfile) => void;
	openAvatarPicker: () => void;
	selectAvatarPicker: (selection: AvatarPickerSelection) => void;
	cancelAvatarPicker: () => void;
	applyAvatarPicker: () => void;
	openBannerPicker: () => void;
	cancelBannerPicker: () => void;
	applyBannerPicker: (banner: string) => void;
	applyMediaFraming: (kind: "avatar" | "banner", nextValue: string) => void;
	applyCustomAvatar: () => void;
	saveDraft: () => void;
	cancelEditing: () => void;
	openSourcePanel: () => void;
	closeSourcePanel: () => void;
	setDraftName: (value: string) => void;
	setDraftBio: (value: string) => void;
	setDraftBanner: (value: string) => void;
	setDraftAccent: (value: string) => void;
	setCustomAvatarUrl: (value: string) => void;
};

function readFileAsDataUrl(file: File): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => {
			if (typeof reader.result === "string") resolve(reader.result);
			else reject(new Error(translate("profileEditor.readFileError")));
		};
		reader.onerror = () =>
			reject(reader.error ?? new Error(translate("profileEditor.readFileError")));
		reader.readAsDataURL(file);
	});
}

export function useProfileExperience({
	mode = "manage",
	initialTab,
	initialView,
	onEnter,
}: ProfileExperienceProps): ProfileExperienceViewModel {
	const { t } = useI18n();
	const { data: profilesData, isLoading } = useProfiles();
	const { data: activeProfile } = useActiveProfile();
	const { data: avatarGroupsData } = useProfileAvatars(true);
	const avatarGroups = avatarGroupsData?.data ?? [];
	const createProfile = useCreateProfile();
	const updateProfile = useUpdateProfile();
	const activateProfile = useActivateProfile();
	const deleteProfile = useDeleteProfile();
	const setPinMutation = useSetProfilePin();
	const clearPinMutation = useClearProfilePin();
	const verifyPinMutation = useVerifyProfilePin();
	const uploadMediaMutation = useUploadProfileMedia();

	const isStartup = mode === "startup";
	const [viewMode, setViewMode] = useState<"profile" | "switch">(() =>
		isStartup ? "switch" : (initialView ?? "profile"),
	);
	const [editingId, setEditingId] = useState<string | null>(null);
	const [draftName, setDraftName] = useState("");
	const [draftBio, setDraftBio] = useState("");
	const [draftBanner, setDraftBanner] = useState("");
	const [draftAvatar, setDraftAvatar] = useState(DEFAULT_PROFILE_AVATAR);
	const [draftAccent, setDraftAccent] = useState(PROFILE_ACCENTS[0]);
	const [customAvatarUrl, setCustomAvatarUrl] = useState("");
	const [sourcePanelOpen, setSourcePanelOpen] = useState(false);
	const [avatarPickerSelection, setAvatarPickerSelection] =
		useState<AvatarPickerSelection | null>(null);
	const [bannerPickerOpen, setBannerPickerOpen] = useState(false);
	const [activatingProfileId, setActivatingProfileId] = useState<string | null>(
		null,
	);
	const [pinTargetProfile, setPinTargetProfile] =
		useState<UserProfile | null>(null);
	const [pinError, setPinError] = useState<string | null>(null);
	const [askOnStart, setAskOnStartState] = useState<boolean>(() =>
		getAskProfileOnStart(),
	);

	useEffect(() => {
		if (isStartup) return;
		if (initialTab) {
			setViewMode("profile");
		} else if (initialView) {
			setViewMode(initialView);
		}
	}, [initialTab, initialView, isStartup]);

	useEffect(() => {
		if (isStartup || typeof window === "undefined") return;
		const onForceView = (event: Event) => {
			const next = (event as CustomEvent<"profile" | "switch">).detail;
			if (next === "profile" || next === "switch") {
				setViewMode(next);
			}
		};
		window.addEventListener("waluna:profiles-view", onForceView);
		return () =>
			window.removeEventListener("waluna:profiles-view", onForceView);
	}, [isStartup]);

	const profiles = profilesData?.data || [];
	const activeProfileId = profilesData?.activeProfileId || activeProfile?.id;
	const resolvedActiveProfile = useMemo(
		() =>
			activeProfile ??
			profiles.find((p) => p.id === activeProfileId) ??
			profiles[0],
		[activeProfile, activeProfileId, profiles],
	);
	const isFirstEntry = profilesData?.isFirstEntry ?? false;
	const editingProfile = useMemo(
		() => profiles.find((profile) => profile.id === editingId),
		[editingId, profiles],
	);

	const beginCreate = useCallback(() => {
		const preset = getFallbackAvatarSelection(profiles.length, avatarGroups);
		setEditingId("new");
		setDraftName("");
		setDraftBio("");
		setDraftBanner("");
		setDraftAvatar(preset.avatar);
		setDraftAccent(preset.accentColor);
		setCustomAvatarUrl("");
	}, [avatarGroups, profiles.length]);

	// Upgrade default placeholder to a real anime avatar as soon as avatar packs finish loading
	useEffect(() => {
		if (
			editingId === "new" &&
			draftAvatar === DEFAULT_PROFILE_AVATAR &&
			avatarGroups.length > 0
		) {
			const preset = getFallbackAvatarSelection(profiles.length, avatarGroups);
			if (preset.avatar !== DEFAULT_PROFILE_AVATAR) {
				setDraftAvatar(preset.avatar);
				setDraftAccent(preset.accentColor);
			}
		}
	}, [avatarGroups, draftAvatar, editingId, profiles.length]);

	useEffect(() => {
		if (isFirstEntry && isStartup && !editingId && !isLoading) {
			beginCreate();
		}
	}, [beginCreate, editingId, isFirstEntry, isStartup, isLoading]);

	useEffect(() => {
		if (activatingProfileId && activeProfileId === activatingProfileId) {
			setActivatingProfileId(null);
		}
	}, [activeProfileId, activatingProfileId]);

	function toggleAskOnStart() {
		setAskOnStartState((prev) => {
			const next = !prev;
			setAskProfileOnStart(next);
			if (!next && activeProfileId && typeof window !== "undefined") {
				window.localStorage.setItem(
					PROFILE_SELECTION_PERSIST_KEY,
					activeProfileId,
				);
			} else if (next && typeof window !== "undefined") {
				window.localStorage.removeItem(PROFILE_SELECTION_PERSIST_KEY);
			}
			return next;
		});
	}

	function beginEdit(profile: UserProfile) {
		setEditingId(profile.id);
		setDraftName(profile.name);
		setDraftBio(profile.bio || "");
		setDraftBanner(profile.banner || "");
		setDraftAvatar(profile.avatar || DEFAULT_PROFILE_AVATAR);
		setDraftAccent(profile.accentColor || PROFILE_ACCENTS[0]);
		setCustomAvatarUrl(
			profile.avatar && !profile.avatar.startsWith("waluna://avatar/")
				? profile.avatar
				: "",
		);
	}

	function openAvatarPicker() {
		setAvatarPickerSelection({
			avatar: draftAvatar,
			accentColor: draftAccent,
		});
	}

	function selectAvatarPicker(selection: AvatarPickerSelection) {
		setAvatarPickerSelection(selection);
	}

	function cancelAvatarPicker() {
		setAvatarPickerSelection(null);
	}

	function applyAvatarPicker() {
		if (!avatarPickerSelection) return;
		const nextAvatar = avatarPickerSelection.avatar;
		const nextAccent = avatarPickerSelection.accentColor;
		setDraftAvatar(nextAvatar);
		setDraftAccent(nextAccent);
		setCustomAvatarUrl("");
		setAvatarPickerSelection(null);
		if (editingProfile) {
			updateProfile.mutate(
				{
					id: editingProfile.id,
					avatar: nextAvatar,
					accentColor: nextAccent,
				},
				{
					onSuccess: () => toast.success(t("profileEditor.avatarUpdated")),
					onError: (err) => toast.error(String(err)),
				},
			);
		}
	}

	function openBannerPicker() {
		setBannerPickerOpen(true);
	}

	function cancelBannerPicker() {
		setBannerPickerOpen(false);
	}

	function applyBannerPicker(banner: string) {
		setDraftBanner(banner);
		setBannerPickerOpen(false);
		if (editingProfile) {
			updateProfile.mutate(
				{ id: editingProfile.id, banner },
				{
					onSuccess: () => toast.success(t("profileEditor.bannerUpdated")),
					onError: (err) => toast.error(String(err)),
				},
			);
		}
	}

	function applyMediaFraming(kind: "avatar" | "banner", nextValue: string) {
		if (kind === "avatar") {
			setDraftAvatar(nextValue);
		} else {
			setDraftBanner(nextValue);
		}
		if (editingProfile) {
			updateProfile.mutate(
				kind === "avatar"
					? { id: editingProfile.id, avatar: nextValue }
					: { id: editingProfile.id, banner: nextValue },
				{
					onSuccess: () =>
						toast.success(
							kind === "avatar"
								? t("profileEditor.avatarAdjusted")
								: t("profileEditor.bannerAdjusted"),
						),
					onError: (err) => toast.error(String(err)),
				},
			);
		}
	}

	function saveDraft() {
		const name = draftName.trim();
		if (!name) {
			toast.error(t("profileEditor.nameRequired"));
			return;
		}

		if (editingId === "new") {
			createProfile.mutate(
				{
					name,
					avatar: draftAvatar,
					accentColor: draftAccent,
					bio: draftBio.trim() || undefined,
					banner: draftBanner.trim() || undefined,
				},
				{
					onSuccess: (createdProfile) => {
						const profile = createdProfile as UserProfile;
						setEditingId(null);
						if (isFirstEntry && isStartup) {
							performActivateProfile(profile);
						} else {
							toast.success(t("profileEditor.profileCreated"));
						}
					},
					onError: (error) => toast.error(String(error)),
				},
			);
			return;
		}

		if (!editingId) return;
		updateProfile.mutate(
			{
				id: editingId,
				name,
				avatar: draftAvatar,
				accentColor: draftAccent,
				bio: draftBio.trim() || null,
				banner: draftBanner.trim() || null,
			},
			{
				onSuccess: () => {
					toast.success(t("profileEditor.profileUpdated"));
					setEditingId(null);
				},
				onError: (error) => toast.error(String(error)),
			},
		);
	}

	function performActivateProfile(profile: UserProfile) {
		setActivatingProfileId(profile.id);
		activateProfile.mutate(profile.id, {
			onSuccess: (activatedProfile) => {
				const nextProfile = activatedProfile as UserProfile;
				if (typeof window !== "undefined") {
					window.sessionStorage.setItem(
						PROFILE_SELECTION_SESSION_KEY,
						nextProfile.id,
					);
					if (!getAskProfileOnStart()) {
						window.localStorage.setItem(
							PROFILE_SELECTION_PERSIST_KEY,
							nextProfile.id,
						);
					} else {
						window.localStorage.removeItem(PROFILE_SELECTION_PERSIST_KEY);
					}
				}
				if (isStartup) {
					onEnter?.(nextProfile);
				} else {
					setViewMode("profile");
					toast.success(
						t("profilePage.activeProfileToast", { name: nextProfile.name }),
					);
				}
			},
			onError: (error) => {
				setActivatingProfileId(null);
				toast.error(String(error));
			},
		});
	}

	function enterProfile(profile: UserProfile) {
		if (profile.hasPin && (isStartup || profile.id !== activeProfileId)) {
			setPinError(null);
			setPinTargetProfile(profile);
			return;
		}
		performActivateProfile(profile);
	}

	function submitPin(pin: string) {
		if (!pinTargetProfile) return;
		const target = pinTargetProfile;
		setPinError(null);
		verifyPinMutation.mutate(
			{ id: target.id, pin },
			{
				onSuccess: (valid) => {
					if (!valid) {
						setPinError(t("profilePin.incorrect"));
						return;
					}
					setPinTargetProfile(null);
					setPinError(null);
					performActivateProfile(target);
				},
				onError: (err) => {
					setPinError(
						err instanceof Error ? err.message : t("profilePin.invalid"),
					);
				},
			},
		);
	}

	function cancelPin() {
		setPinTargetProfile(null);
		setPinError(null);
	}

	async function saveProfilePin(
		pin: string,
		currentPin?: string,
	): Promise<boolean> {
		if (!editingProfile) return false;
		try {
			await setPinMutation.mutateAsync({
				id: editingProfile.id,
				pin,
				currentPin,
			});
			toast.success(t("profilePin.updated"));
			return true;
		} catch (err) {
			toast.error(
				err instanceof Error ? err.message : t("profilePin.saveError"),
			);
			return false;
		}
	}

	async function removeProfilePin(currentPin?: string): Promise<boolean> {
		if (!editingProfile) return false;
		try {
			await clearPinMutation.mutateAsync({
				id: editingProfile.id,
				currentPin,
			});
			toast.success(t("profilePin.removed"));
			return true;
		} catch (err) {
			toast.error(
				err instanceof Error ? err.message : t("profilePin.removeError"),
			);
			return false;
		}
	}

	function uploadMediaFile(kind: "avatar" | "banner", file: File) {
		if (file.size > 5 * 1024 * 1024) {
			toast.error(t("profileEditor.imageLimitError"));
			return;
		}
		void readFileAsDataUrl(file)
			.then((dataUrl) => {
				if (!editingProfile) {
					if (kind === "avatar") setDraftAvatar(dataUrl);
					else setDraftBanner(dataUrl);
					toast.success(t("profileEditor.imageSelected"));
					return;
				}
				uploadMediaMutation.mutate(
					{ id: editingProfile.id, kind, dataBase64: dataUrl },
					{
						onSuccess: (updated) => {
							if (kind === "avatar" && updated.avatar) {
								setDraftAvatar(updated.avatar);
							}
							if (kind === "banner" && updated.banner) {
								setDraftBanner(updated.banner);
							}
							toast.success(
								kind === "avatar"
									? t("profileEditor.avatarUpdated")
									: t("profileEditor.bannerUpdated"),
							);
						},
						onError: (err) =>
							toast.error(
								err instanceof Error
									? err.message
									: t("profileEditor.uploadError"),
							),
					},
				);
			})
			.catch(() => toast.error(t("profileEditor.readImageError")));
	}

	function removeProfile(profile: UserProfile) {
		deleteProfile.mutate(profile.id, {
			onSuccess: () => {
				toast.success(t("profileEditor.profileDeleted"));
				setEditingId(null);
			},
			onError: (error) => toast.error(String(error)),
		});
	}

	function applyCustomAvatar() {
		const value = customAvatarUrl.trim();
		if (!value) {
			toast.error(t("profileEditor.imageUrlRequired"));
			return;
		}
		setDraftAvatar(value);
	}

	return {
		isStartup,
		isFirstEntry,
		isLoading,
		viewMode,
		initialTab,
		profiles,
		activeProfile: resolvedActiveProfile,
		activeProfileId,
		editingId,
		editingProfile,
		draftName,
		draftBio,
		draftBanner,
		draftAvatar,
		draftAccent,
		customAvatarUrl,
		sourcePanelOpen,
		avatarPickerSelection,
		bannerPickerOpen,
		activatingProfileId,
		savingProfile: createProfile.isPending || updateProfile.isPending,
		deletingProfile: deleteProfile.isPending,
		uploadingMedia: uploadMediaMutation.isPending,
		pinTargetProfile,
		pinError,
		verifyingPin: verifyPinMutation.isPending,
		updatingPin: setPinMutation.isPending || clearPinMutation.isPending,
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
		cancelEditing: () => {
			setAvatarPickerSelection(null);
			setBannerPickerOpen(false);
			setEditingId(null);
		},
		openSourcePanel: () => setSourcePanelOpen(true),
		closeSourcePanel: () => setSourcePanelOpen(false),
		setDraftName,
		setDraftBio,
		setDraftBanner,
		setDraftAccent,
		setCustomAvatarUrl,
	};
}
