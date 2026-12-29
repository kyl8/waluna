import { useQueryClient } from "@tanstack/react-query";
import { Crown, RotateCcw, Save, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { ProfileAvatarView } from "@/features/profiles/components/profile-avatar-view";
import {
	ProfileDisplayName,
	ProfileOwnerBadge,
} from "@/features/profiles/components/profile-display-name";
import { resolveProfileAppearance } from "@/features/profiles/constants/profile-cosmetics";
import {
	profileKeys,
	useActiveProfile,
	useProfileStats,
	useUpdateProfile,
} from "@/hooks/useProfiles";
import { useI18n } from "@/lib/i18n";
import type { ProfileCosmetics } from "@/server/profiles";

export function DebugProfileOwnerPanel() {
	const { t } = useI18n();
	const queryClient = useQueryClient();
	const { data: profile } = useActiveProfile();
	const statsQuery = useProfileStats(profile?.id);
	const updateProfile = useUpdateProfile();

	const [unlockedAll, setUnlockedAll] = useState(false);
	const [customLevel, setCustomLevel] = useState("");
	const [customLevelLabel, setCustomLevelLabel] = useState("");
	const [customBadgeLabel, setCustomBadgeLabel] = useState("");
	const [customBadgeColor, setCustomBadgeColor] = useState("#fbbf24");

	useEffect(() => {
		if (!profile) return;
		const c = profile.cosmetics ?? {};
		setUnlockedAll(Boolean(c.unlockedAll));
		setCustomLevel(c.customLevel ? String(c.customLevel) : "");
		setCustomLevelLabel(c.customLevelLabel ?? "");
		setCustomBadgeLabel(c.customBadgeLabel ?? "");
		setCustomBadgeColor(c.customBadgeColor || "#fbbf24");
	}, [profile]);

	if (!profile) {
		return (
			<p className="py-8 text-center text-xs text-zinc-500">
				{t("dev.profile.noneLoaded")}
			</p>
		);
	}

	const parsedLevel = customLevel.trim()
		? Math.max(1, Math.min(99999, Number.parseInt(customLevel.trim(), 10) || 1))
		: null;

	const draftCosmetics: ProfileCosmetics = {
		...(profile.cosmetics ?? {}),
		unlockedAll,
		customLevel: parsedLevel,
		customLevelLabel: customLevelLabel.trim() || null,
		customBadgeLabel: customBadgeLabel.trim() || null,
		customBadgeColor: customBadgeLabel.trim() ? customBadgeColor : null,
	};

	const previewProfile = { ...profile, cosmetics: draftCosmetics };
	const previewAppearance = resolveProfileAppearance(
		previewProfile,
		statsQuery.data,
	);

	const saveCosmetics = (next: ProfileCosmetics, successMsg: string) => {
		updateProfile.mutate(
			{ id: profile.id, cosmetics: next },
			{
				onSuccess: () => {
					void queryClient.invalidateQueries({
						queryKey: profileKeys.stats(profile.id),
					});
					toast.success(successMsg);
				},
				onError: (err) =>
					toast.error(
						err instanceof Error ? err.message : t("dev.profile.saveError"),
					),
			},
		);
	};

	const handleToggleUnlockAll = (checked: boolean) => {
		setUnlockedAll(checked);
		saveCosmetics(
			{ ...draftCosmetics, unlockedAll: checked },
			checked
				? t("dev.profile.unlockedToast")
				: t("dev.profile.autoUnlockRestored"),
		);
	};

	const handleResetOwnerOverrides = () => {
		const reset: ProfileCosmetics = {
			...(profile.cosmetics ?? {}),
			unlockedAll: false,
			customLevel: null,
			customLevelLabel: null,
			customBadgeLabel: null,
			customBadgeColor: null,
		};
		saveCosmetics(reset, t("dev.profile.overridesRemoved"));
	};

	return (
		<div className="space-y-3.5">
			<div className="flex items-center gap-3.5 rounded-xl bg-black/50 p-3.5">
				<ProfileAvatarView
					name={profile.name}
					avatar={profile.avatar}
					accentColor={profile.accentColor}
					cosmetics={draftCosmetics}
					decoration={profile.avatarDecoration}
					frameVariant="full"
					size="md"
				/>
				<div className="min-w-0 flex-1">
					<div className="flex flex-wrap items-center gap-1.5">
						<ProfileDisplayName
							name={profile.name}
							className="truncate text-base font-bold"
						/>
						{previewAppearance.ownerBadge && (
							<ProfileOwnerBadge
								label={previewAppearance.ownerBadge}
								cosmetics={draftCosmetics}
							/>
						)}
					</div>
					<p className="mt-0.5 font-mono text-[10.5px] text-zinc-400">
						{previewAppearance.levelLabel}
					</p>
				</div>
			</div>

			<div className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.03] p-3">
				<div className="min-w-0">
					<p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
						<Sparkles className="size-3.5 text-amber-300" />
						{t("dev.profile.unlockTitle")}
					</p>
					<p className="mt-0.5 text-[10.5px] text-zinc-500">
						{t("dev.profile.unlockDesc")}
					</p>
				</div>
				<Switch
					aria-label={t("dev.profile.unlockAria")}
					checked={unlockedAll}
					onCheckedChange={handleToggleUnlockAll}
				/>
			</div>

			<div className="space-y-2.5 rounded-xl bg-white/[0.03] p-3">
				<p className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-300">
					<Crown className="size-3 text-amber-300" />
					{t("dev.profile.levelAndBadge")}
				</p>

				<div className="grid grid-cols-2 gap-2">
					<label className="space-y-1">
						<span className="text-[10.5px] text-zinc-500">
							{t("dev.profile.level")}
						</span>
						<input
							type="number"
							min={1}
							max={99999}
							value={customLevel}
							onChange={(e) => setCustomLevel(e.target.value)}
							placeholder={t("dev.profile.levelPlaceholder")}
							className="h-8 w-full rounded-lg bg-zinc-900 px-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:ring-1 focus:ring-white/15"
						/>
					</label>
					<label className="space-y-1">
						<span className="text-[10.5px] text-zinc-500">
							{t("dev.profile.levelText")}
						</span>
						<input
							type="text"
							maxLength={12}
							value={customLevelLabel}
							onChange={(e) => setCustomLevelLabel(e.target.value)}
							placeholder={t("dev.profile.levelTextPlaceholder")}
							className="h-8 w-full rounded-lg bg-zinc-900 px-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:ring-1 focus:ring-white/15"
						/>
					</label>
				</div>

				<div className="grid grid-cols-[1fr_auto] gap-2">
					<label className="space-y-1">
						<span className="text-[10.5px] text-zinc-500">
							{t("dev.profile.badge")}
						</span>
						<input
							type="text"
							maxLength={24}
							value={customBadgeLabel}
							onChange={(e) => setCustomBadgeLabel(e.target.value)}
							placeholder={t("dev.profile.badgePlaceholder")}
							className="h-8 w-full rounded-lg bg-zinc-900 px-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:ring-1 focus:ring-white/15"
						/>
					</label>
					<label className="space-y-1">
						<span className="text-[10.5px] text-zinc-500">
							{t("dev.profile.color")}
						</span>
						<div className="flex h-8 items-center rounded-lg bg-zinc-900 px-2">
							<input
								type="color"
								value={customBadgeColor}
								onChange={(e) => setCustomBadgeColor(e.target.value)}
								className="size-5 cursor-pointer rounded bg-transparent"
							/>
						</div>
					</label>
				</div>
			</div>

			<div className="flex items-center gap-2">
				<button
					type="button"
					disabled={updateProfile.isPending}
					onClick={() =>
						saveCosmetics(draftCosmetics, t("dev.profile.overridesSaved"))
					}
					className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-zinc-200 px-3 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-100 disabled:opacity-50"
				>
					<Save className="size-3.5" />
					<span>{t("dev.profile.apply")}</span>
				</button>
				<button
					type="button"
					disabled={updateProfile.isPending}
					onClick={handleResetOwnerOverrides}
					title={t("dev.profile.resetTitle")}
					className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-white/[0.05] px-3 text-xs font-medium text-zinc-400 transition hover:bg-white/[0.1] hover:text-zinc-100 disabled:opacity-50"
				>
					<RotateCcw className="size-3.5" />
					<span>{t("dev.reset")}</span>
				</button>
			</div>
		</div>
	);
}
