import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
	useActivateProfile,
	useActiveProfile,
	useCreateProfile,
	useDeleteProfile,
	useProfiles,
	useUpdateProfile,
} from "@/hooks/useProfiles";
import type { UserProfile } from "@/server/profiles";
import {
	DEFAULT_PROFILE_AVATAR,
	getFallbackAvatar,
	PROFILE_ACCENTS,
} from "../constants/profile-avatars";
import {
	PROFILE_SELECTION_PERSIST_KEY,
	PROFILE_SELECTION_SESSION_KEY,
} from "../constants/profile-session";

export type ProfileExperienceProps = {
	mode?: "startup" | "manage";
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
	profiles: UserProfile[];
	activeProfile?: UserProfile;
	activeProfileId?: string;
	editingId: string | null;
	editingProfile?: UserProfile;
	draftName: string;
	draftAvatar: string;
	draftAccent: string;
	customAvatarUrl: string;
	sourcePanelOpen: boolean;
	avatarPickerSelection: AvatarPickerSelection | null;
	activatingProfileId: string | null;
	savingProfile: boolean;
	deletingProfile: boolean;
	beginCreate: () => void;
	beginEdit: (profile: UserProfile) => void;
	enterProfile: (profile: UserProfile) => void;
	removeProfile: (profile: UserProfile) => void;
	openAvatarPicker: () => void;
	selectAvatarPicker: (selection: AvatarPickerSelection) => void;
	cancelAvatarPicker: () => void;
	applyAvatarPicker: () => void;
	applyCustomAvatar: () => void;
	saveDraft: () => void;
	cancelEditing: () => void;
	openSourcePanel: () => void;
	closeSourcePanel: () => void;
	setDraftName: (value: string) => void;
	setDraftAccent: (value: string) => void;
	setCustomAvatarUrl: (value: string) => void;
};

export function useProfileExperience({
	mode = "manage",
	onEnter,
}: ProfileExperienceProps): ProfileExperienceViewModel {
	const { data: profilesData, isLoading } = useProfiles();
	const { data: activeProfile } = useActiveProfile();
	const createProfile = useCreateProfile();
	const updateProfile = useUpdateProfile();
	const activateProfile = useActivateProfile();
	const deleteProfile = useDeleteProfile();
	const [editingId, setEditingId] = useState<string | null>(null);
	const [draftName, setDraftName] = useState("");
	const [draftAvatar, setDraftAvatar] = useState(DEFAULT_PROFILE_AVATAR);
	const [draftAccent, setDraftAccent] = useState(PROFILE_ACCENTS[0]);
	const [customAvatarUrl, setCustomAvatarUrl] = useState("");
	const [sourcePanelOpen, setSourcePanelOpen] = useState(false);
	const [avatarPickerSelection, setAvatarPickerSelection] =
		useState<AvatarPickerSelection | null>(null);
	const [activatingProfileId, setActivatingProfileId] = useState<string | null>(
		null,
	);

	const profiles = profilesData?.data || [];
	const activeProfileId = profilesData?.activeProfileId || activeProfile?.id;
	const isFirstEntry = profilesData?.isFirstEntry ?? false;
	const editingProfile = useMemo(
		() => profiles.find((profile) => profile.id === editingId),
		[editingId, profiles],
	);
	const isStartup = mode === "startup";

	const beginCreate = useCallback(() => {
		const avatar = getFallbackAvatar(profiles.length);
		setEditingId("new");
		setDraftName("");
		setDraftAvatar(avatar);
		setDraftAccent(PROFILE_ACCENTS[profiles.length % PROFILE_ACCENTS.length]);
		setCustomAvatarUrl("");
	}, [profiles.length]);

	// Auto-open create form on first entry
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

	function beginEdit(profile: UserProfile) {
		setEditingId(profile.id);
		setDraftName(profile.name);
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
		setDraftAvatar(avatarPickerSelection.avatar);
		setDraftAccent(avatarPickerSelection.accentColor);
		setCustomAvatarUrl("");
		setAvatarPickerSelection(null);
	}

	function saveDraft() {
		const name = draftName.trim();
		if (!name) {
			toast.error("Nome do perfil obrigatorio");
			return;
		}

		if (editingId === "new") {
			createProfile.mutate(
				{ name, avatar: draftAvatar, accentColor: draftAccent },
				{
					onSuccess: (createdProfile) => {
						const profile = createdProfile as UserProfile;
						setEditingId(null);
						if (isFirstEntry && isStartup) {
							enterProfile(profile);
						} else {
							toast.success("Perfil criado");
						}
					},
					onError: (error) => toast.error(String(error)),
				},
			);
			return;
		}

		if (!editingId) return;
		updateProfile.mutate(
			{ id: editingId, name, avatar: draftAvatar, accentColor: draftAccent },
			{
				onSuccess: () => {
					toast.success("Perfil atualizado");
					setEditingId(null);
				},
				onError: (error) => toast.error(String(error)),
			},
		);
	}

	function enterProfile(profile: UserProfile) {
		setActivatingProfileId(profile.id);
		activateProfile.mutate(profile.id, {
			onSuccess: (activatedProfile) => {
				const nextProfile = activatedProfile as UserProfile;
				if (typeof window !== "undefined") {
					window.sessionStorage.setItem(
						PROFILE_SELECTION_SESSION_KEY,
						nextProfile.id,
					);
					window.localStorage.removeItem(PROFILE_SELECTION_PERSIST_KEY);
				}
				if (isStartup) {
					onEnter?.(nextProfile);
				} else {
					toast.success(`Perfil ativo: ${nextProfile.name}`);
				}
			},
			onError: (error) => {
				setActivatingProfileId(null);
				toast.error(String(error));
			},
		});
	}

	function removeProfile(profile: UserProfile) {
		deleteProfile.mutate(profile.id, {
			onSuccess: () => {
				toast.success("Perfil removido");
				setEditingId(null);
			},
			onError: (error) => toast.error(String(error)),
		});
	}

	function applyCustomAvatar() {
		const value = customAvatarUrl.trim();
		if (!value) {
			toast.error("Informe uma URL ou caminho de imagem");
			return;
		}
		setDraftAvatar(value);
	}

	function cancelEditing() {
		setEditingId(null);
	}

	function openSourcePanel() {
		setSourcePanelOpen(true);
	}

	function closeSourcePanel() {
		setSourcePanelOpen(false);
	}

	return {
		isStartup,
		isFirstEntry,
		isLoading,
		profiles,
		activeProfile,
		activeProfileId,
		editingId,
		editingProfile,
		draftName,
		draftAvatar,
		draftAccent,
		customAvatarUrl,
		sourcePanelOpen,
		avatarPickerSelection,
		activatingProfileId,
		savingProfile: createProfile.isPending || updateProfile.isPending,
		deletingProfile: deleteProfile.isPending,
		beginCreate,
		beginEdit,
		enterProfile,
		removeProfile,
		openAvatarPicker,
		selectAvatarPicker,
		cancelAvatarPicker,
		applyAvatarPicker,
		applyCustomAvatar,
		saveDraft,
		cancelEditing,
		openSourcePanel,
		closeSourcePanel,
		setDraftName,
		setDraftAccent,
		setCustomAvatarUrl,
	};
}
