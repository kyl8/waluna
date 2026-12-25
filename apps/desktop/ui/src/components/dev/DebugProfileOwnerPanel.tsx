import { useQueryClient } from "@tanstack/react-query";
import { Crown, RotateCcw, Save, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { ProfileAvatarView } from "@/features/profiles/components/profile-avatar-view";
import {
	ProfileDisplayName,
	ProfileOwnerBadge,
	ProfileStyledTitle,
} from "@/features/profiles/components/profile-display-name";
import {
	getFontStyle,
	PROFILE_FONTS,
	resolveProfileAppearance,
} from "@/features/profiles/constants/profile-cosmetics";
import {
	profileKeys,
	useActiveProfile,
	useProfileStats,
	useUpdateProfile,
} from "@/hooks/useProfiles";
import { cn } from "@/lib/utils";
import type { ProfileCosmetics } from "@/server/profiles";

const CUSTOM_FRAME_STYLES = [
	{ id: "orbital", label: "Órbita" },
	{ id: "eclipse", label: "Eclipse" },
	{ id: "wired", label: "Wired" },
	{ id: "sakura", label: "Sakura" },
	{ id: "abyss", label: "Abismo" },
	{ id: "alchemy", label: "Alquimia" },
	{ id: "constellation", label: "Estelar" },
	{ id: "pulse", label: "Pulso" },
	{ id: "prism", label: "Prisma" },
] as const;

export function DebugProfileOwnerPanel() {
	const queryClient = useQueryClient();
	const { data: profile } = useActiveProfile();
	const statsQuery = useProfileStats(profile?.id);
	const updateProfile = useUpdateProfile();

	const [unlockedAll, setUnlockedAll] = useState(false);
	const [customLevel, setCustomLevel] = useState("");
	const [customLevelLabel, setCustomLevelLabel] = useState("");
	const [customTitle, setCustomTitle] = useState("");
	const [useCustomTitleColor, setUseCustomTitleColor] = useState(false);
	const [customTitleColor, setCustomTitleColor] = useState("#38bdf8");
	const [customTitleColorEnd, setCustomTitleColorEnd] = useState("#c084fc");
	const [customTitleAnimated, setCustomTitleAnimated] = useState(true);
	const [titleFont, setTitleFont] = useState("default");

	const [customBadgeLabel, setCustomBadgeLabel] = useState("");
	const [useCustomBadgeColor, setUseCustomBadgeColor] = useState(false);
	const [customBadgeColor, setCustomBadgeColor] = useState("#fbbf24");
	const [customBadgeColorEnd, setCustomBadgeColorEnd] = useState("#f472b6");
	const [customBadgeAnimated, setCustomBadgeAnimated] = useState(true);
	const [customBadgeFont, setCustomBadgeFont] = useState("default");

	const [nameFont, setNameFont] = useState("default");
	const [useCustomName, setUseCustomName] = useState(false);
	const [customNameColor, setCustomNameColor] = useState("#ffffff");
	const [customNameColorEnd, setCustomNameColorEnd] = useState("#a1a1aa");
	const [customNameAnimated, setCustomNameAnimated] = useState(true);

	const [useCustomFrame, setUseCustomFrame] = useState(false);
	const [customFrameColor, setCustomFrameColor] = useState("#ffffff");
	const [customFrameColorEnd, setCustomFrameColorEnd] = useState("#71717a");
	const [customFrameStyle, setCustomFrameStyle] = useState<string>("orbital");

	useEffect(() => {
		if (!profile) return;
		const c = profile.cosmetics ?? {};
		setUnlockedAll(Boolean(c.unlockedAll));
		setCustomLevel(c.customLevel ? String(c.customLevel) : "");
		setCustomLevelLabel(c.customLevelLabel ?? "");
		setCustomTitle(c.customTitle ?? "");
		setUseCustomTitleColor(Boolean(c.customTitleColor));
		setCustomTitleColor(c.customTitleColor || "#38bdf8");
		setCustomTitleColorEnd(c.customTitleColorEnd || "#c084fc");
		setCustomTitleAnimated(c.customTitleAnimated ?? true);
		setTitleFont(c.titleFont || "default");

		setCustomBadgeLabel(c.customBadgeLabel ?? "");
		setUseCustomBadgeColor(Boolean(c.customBadgeColor));
		setCustomBadgeColor(c.customBadgeColor || "#fbbf24");
		setCustomBadgeColorEnd(c.customBadgeColorEnd || "#f472b6");
		setCustomBadgeAnimated(c.customBadgeAnimated ?? true);
		setCustomBadgeFont(c.customBadgeFont || "default");

		setNameFont(c.nameFont || "default");
		setUseCustomName(c.nameStyle === "custom" && Boolean(c.customNameColor));
		setCustomNameColor(c.customNameColor || "#ffffff");
		setCustomNameColorEnd(c.customNameColorEnd || "#a1a1aa");
		setCustomNameAnimated(c.customNameAnimated ?? true);

		setUseCustomFrame(
			c.avatarFrame === "custom" && Boolean(c.customFrameColor),
		);
		setCustomFrameColor(c.customFrameColor || "#ffffff");
		setCustomFrameColorEnd(c.customFrameColorEnd || "#71717a");
		setCustomFrameStyle(c.customFrameStyle || "orbital");
	}, [profile]);

	if (!profile) {
		return (
			<p className="py-8 text-center text-xs text-zinc-500">
				Nenhum perfil ativo carregado.
			</p>
		);
	}

	const parsedLevel = customLevel.trim()
		? Math.max(1, Math.min(99999, Number.parseInt(customLevel.trim(), 10) || 1))
		: null;

	const draftCosmetics: ProfileCosmetics = {
		...(profile.cosmetics ?? {}),
		unlockedAll,
		nameFont,
		titleFont,
		customLevel: parsedLevel,
		customLevelLabel: customLevelLabel.trim() || null,
		customTitle: customTitle.trim() || null,
		customTitleColor: useCustomTitleColor ? customTitleColor : null,
		customTitleColorEnd: useCustomTitleColor ? customTitleColorEnd : null,
		customTitleAnimated: useCustomTitleColor ? customTitleAnimated : false,
		customBadgeLabel: customBadgeLabel.trim() || null,
		customBadgeColor: useCustomBadgeColor ? customBadgeColor : null,
		customBadgeColorEnd: useCustomBadgeColor ? customBadgeColorEnd : null,
		customBadgeFont: customBadgeFont === "default" ? null : customBadgeFont,
		customBadgeAnimated: useCustomBadgeColor ? customBadgeAnimated : false,
		nameStyle: useCustomName
			? "custom"
			: profile.cosmetics?.nameStyle === "custom"
				? "default"
				: profile.cosmetics?.nameStyle,
		customNameColor: useCustomName ? customNameColor : null,
		customNameColorEnd: useCustomName ? customNameColorEnd : null,
		customNameAnimated: useCustomName ? customNameAnimated : false,
		avatarFrame: useCustomFrame
			? "custom"
			: profile.cosmetics?.avatarFrame === "custom"
				? "none"
				: profile.cosmetics?.avatarFrame,
		customFrameColor: useCustomFrame ? customFrameColor : null,
		customFrameColorEnd: useCustomFrame ? customFrameColorEnd : null,
		customFrameStyle: useCustomFrame ? customFrameStyle : null,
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
						err instanceof Error ? err.message : "Erro ao salvar perfil",
					),
			},
		);
	};

	const handleToggleUnlockAll = (checked: boolean) => {
		setUnlockedAll(checked);
		saveCosmetics(
			{ ...draftCosmetics, unlockedAll: checked },
			checked
				? "Todos os cosméticos, fontes, títulos e conquistas liberados"
				: "Desbloqueio automático restaurado",
		);
	};

	const handleSave = () => {
		saveCosmetics(draftCosmetics, "Customização exclusiva salva no perfil");
	};

	const handleResetOwnerOverrides = () => {
		const reset: ProfileCosmetics = {
			...(profile.cosmetics ?? {}),
			unlockedAll: false,
			customLevel: null,
			customLevelLabel: null,
			customTitle: null,
			customTitleColor: null,
			customTitleColorEnd: null,
			customTitleAnimated: false,
			customBadgeLabel: null,
			customBadgeColor: null,
			customBadgeColorEnd: null,
			customBadgeFont: null,
			customBadgeAnimated: false,
			customNameColor: null,
			customNameColorEnd: null,
			customNameAnimated: false,
			customFrameColor: null,
			customFrameColorEnd: null,
			customFrameStyle: null,
			nameStyle:
				profile.cosmetics?.nameStyle === "custom"
					? "default"
					: profile.cosmetics?.nameStyle,
			avatarFrame:
				profile.cosmetics?.avatarFrame === "custom"
					? "none"
					: profile.cosmetics?.avatarFrame,
		};
		saveCosmetics(reset, "Overrides de dono removidos");
	};

	return (
		<div className="space-y-3.5">
			{/* Live Preview */}
			<div className="flex items-center gap-3.5 rounded-xl bg-black/50 p-3.5">
				<ProfileAvatarView
					name={profile.name}
					avatar={profile.avatar}
					accentColor={profile.accentColor}
					cosmetics={draftCosmetics}
					frameVariant="full"
					size="md"
				/>
				<div className="min-w-0 flex-1">
					<div className="flex flex-wrap items-center gap-1.5">
						<ProfileDisplayName
							name={profile.name}
							cosmetics={draftCosmetics}
							className="truncate text-base font-bold"
						/>
						{previewAppearance.ownerBadge && (
							<ProfileOwnerBadge
								label={previewAppearance.ownerBadge}
								cosmetics={draftCosmetics}
							/>
						)}
					</div>
					<p className="mt-0.5 flex items-center gap-1.5 truncate text-xs">
						<span className="font-mono text-[10.5px] text-zinc-400">
							{previewAppearance.levelLabel}
						</span>
						<span aria-hidden="true" className="text-zinc-600">
							·
						</span>
						<ProfileStyledTitle
							title={previewAppearance.title}
							cosmetics={draftCosmetics}
							className="font-medium"
						/>
					</p>
				</div>
			</div>

			{/* Unlock Everything Toggle */}
			<div className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.03] p-3">
				<div className="min-w-0">
					<p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
						<Sparkles className="size-3.5 text-amber-300" />
						Liberar tudo neste perfil
					</p>
					<p className="mt-0.5 text-[10.5px] text-zinc-500">
						Desbloqueia molduras, cores, fontes, títulos, partículas e
						conquistas.
					</p>
				</div>
				<Switch
					aria-label="Desbloquear todos os cosméticos e conquistas"
					checked={unlockedAll}
					onCheckedChange={handleToggleUnlockAll}
				/>
			</div>

			{/* Level & Title */}
			<div className="space-y-2.5 rounded-xl bg-white/[0.03] p-3">
				<p className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-300">
					<Crown className="size-3 text-amber-300" />
					Nível & Título (aceita minúsculas e fontes)
				</p>

				<div className="grid grid-cols-2 gap-2">
					<label className="space-y-1">
						<span className="text-[10.5px] text-zinc-500">Nível</span>
						<input
							type="number"
							min={1}
							max={99999}
							value={customLevel}
							onChange={(e) => setCustomLevel(e.target.value)}
							placeholder="Auto (ex: 999)"
							className="h-8 w-full rounded-lg bg-zinc-900 px-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:ring-1 focus:ring-white/15"
						/>
					</label>
					<label className="space-y-1">
						<span className="text-[10.5px] text-zinc-500">Texto do nível</span>
						<input
							type="text"
							maxLength={12}
							value={customLevelLabel}
							onChange={(e) => setCustomLevelLabel(e.target.value)}
							placeholder="ex: ∞ ou 00"
							className="h-8 w-full rounded-lg bg-zinc-900 px-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:ring-1 focus:ring-white/15"
						/>
					</label>
				</div>

				<label className="block space-y-1">
					<span className="text-[10.5px] text-zinc-500">Título customizado</span>
					<input
						type="text"
						maxLength={48}
						value={customTitle}
						onChange={(e) => setCustomTitle(e.target.value)}
						placeholder="ex: the god of wired"
						className="h-8 w-full rounded-lg bg-zinc-900 px-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:ring-1 focus:ring-white/15"
					/>
				</label>

				<div className="flex items-center justify-between text-xs text-zinc-400">
					<span>Gradiente custom no título</span>
					<Switch
						aria-label="Cor customizada no título"
						checked={useCustomTitleColor}
						onCheckedChange={setUseCustomTitleColor}
					/>
				</div>

				{useCustomTitleColor && (
					<div className="space-y-2">
						<ColorPairInputs
							color1={customTitleColor}
							color2={customTitleColorEnd}
							onColor1={setCustomTitleColor}
							onColor2={setCustomTitleColorEnd}
						/>
						<div className="flex items-center justify-between text-[11px] text-zinc-400">
							<span>Animar título</span>
							<Switch
								aria-label="Animar título"
								checked={customTitleAnimated}
								onCheckedChange={setCustomTitleAnimated}
							/>
						</div>
					</div>
				)}

				<FontPickerRow
					label="Fonte do título"
					value={titleFont}
					onChange={setTitleFont}
				/>
			</div>

			{/* Exclusive Owner Badge */}
			<div className="space-y-2.5 rounded-xl bg-white/[0.03] p-3">
				<label className="block space-y-1">
					<span className="text-[11px] font-medium text-zinc-300">
						Badge exclusiva (ex: owner, dev, criador)
					</span>
					<input
						type="text"
						maxLength={24}
						value={customBadgeLabel}
						onChange={(e) => setCustomBadgeLabel(e.target.value)}
						placeholder="ex: owner"
						className="h-8 w-full rounded-lg bg-zinc-900 px-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:ring-1 focus:ring-white/15"
					/>
				</label>

				<div className="flex items-center justify-between text-xs text-zinc-400">
					<span>Cor/Gradiente na badge</span>
					<Switch
						aria-label="Cor customizada na badge"
						checked={useCustomBadgeColor}
						onCheckedChange={setUseCustomBadgeColor}
					/>
				</div>

				{useCustomBadgeColor && (
					<div className="space-y-2">
						<ColorPairInputs
							color1={customBadgeColor}
							color2={customBadgeColorEnd}
							onColor1={setCustomBadgeColor}
							onColor2={setCustomBadgeColorEnd}
						/>
						<div className="flex items-center justify-between text-[11px] text-zinc-400">
							<span>Animar badge</span>
							<Switch
								aria-label="Animar badge"
								checked={customBadgeAnimated}
								onCheckedChange={setCustomBadgeAnimated}
							/>
						</div>
					</div>
				)}

				<FontPickerRow
					label="Fonte da badge"
					value={customBadgeFont}
					onChange={setCustomBadgeFont}
				/>
			</div>

			{/* Custom Name Color / Gradient & Font */}
			<div className="space-y-2.5 rounded-xl bg-white/[0.03] p-3">
				<div className="flex items-center justify-between">
					<span className="text-xs font-medium text-zinc-200">
						Cor/Gradiente exclusivo do nome
					</span>
					<Switch
						aria-label="Usar cor customizada no nome"
						checked={useCustomName}
						onCheckedChange={setUseCustomName}
					/>
				</div>

				{useCustomName && (
					<div className="space-y-2 pt-0.5">
						<ColorPairInputs
							color1={customNameColor}
							color2={customNameColorEnd}
							onColor1={setCustomNameColor}
							onColor2={setCustomNameColorEnd}
						/>
						<div className="flex items-center justify-between text-[11px] text-zinc-400">
							<span>Animar fluxo do gradiente</span>
							<Switch
								aria-label="Animar nome customizado"
								checked={customNameAnimated}
								onCheckedChange={setCustomNameAnimated}
							/>
						</div>
					</div>
				)}

				<FontPickerRow
					label="Fonte do nome"
					value={nameFont}
					onChange={setNameFont}
				/>
			</div>

			{/* Custom Avatar Frame */}
			<div className="space-y-2.5 rounded-xl bg-white/[0.03] p-3">
				<div className="flex items-center justify-between">
					<span className="text-xs font-medium text-zinc-200">
						Moldura exclusiva do avatar
					</span>
					<Switch
						aria-label="Usar moldura customizada"
						checked={useCustomFrame}
						onCheckedChange={setUseCustomFrame}
					/>
				</div>

				{useCustomFrame && (
					<div className="space-y-2 pt-0.5">
						<ColorPairInputs
							color1={customFrameColor}
							color2={customFrameColorEnd}
							onColor1={setCustomFrameColor}
							onColor2={setCustomFrameColorEnd}
						/>
						<div className="flex flex-wrap gap-1.5">
							{CUSTOM_FRAME_STYLES.map((opt) => (
								<button
									key={opt.id}
									type="button"
									onClick={() => setCustomFrameStyle(opt.id)}
									className={cn(
										"h-7 rounded-lg px-2.5 text-[11px] font-medium transition-colors",
										customFrameStyle === opt.id
											? "bg-zinc-200 text-zinc-950"
											: "bg-white/[0.05] text-zinc-400 hover:text-zinc-100",
									)}
								>
									{opt.label}
								</button>
							))}
						</div>
					</div>
				)}
			</div>

			{/* Save / Reset Actions */}
			<div className="flex items-center gap-2">
				<button
					type="button"
					disabled={updateProfile.isPending}
					onClick={handleSave}
					className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-zinc-200 px-3 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-100 disabled:opacity-50"
				>
					<Save className="size-3.5" />
					<span>Aplicar no perfil</span>
				</button>
				<button
					type="button"
					disabled={updateProfile.isPending}
					onClick={handleResetOwnerOverrides}
					title="Resetar customizações de dono"
					className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-white/[0.05] px-3 text-xs font-medium text-zinc-400 transition hover:bg-white/[0.1] hover:text-zinc-100 disabled:opacity-50"
				>
					<RotateCcw className="size-3.5" />
					<span>Resetar</span>
				</button>
			</div>
		</div>
	);
}

function ColorPairInputs({
	color1,
	color2,
	onColor1,
	onColor2,
}: {
	color1: string;
	color2: string;
	onColor1: (v: string) => void;
	onColor2: (v: string) => void;
}) {
	return (
		<div className="grid grid-cols-2 gap-2">
			<label className="flex items-center gap-2 rounded-lg bg-zinc-900 px-2.5 py-1.5">
				<input
					type="color"
					value={color1}
					onChange={(e) => onColor1(e.target.value)}
					className="size-5 cursor-pointer rounded bg-transparent"
				/>
				<input
					type="text"
					value={color1}
					onChange={(e) => onColor1(e.target.value)}
					className="w-full bg-transparent font-mono text-[11px] text-zinc-200 outline-none"
				/>
			</label>
			<label className="flex items-center gap-2 rounded-lg bg-zinc-900 px-2.5 py-1.5">
				<input
					type="color"
					value={color2}
					onChange={(e) => onColor2(e.target.value)}
					className="size-5 cursor-pointer rounded bg-transparent"
				/>
				<input
					type="text"
					value={color2}
					onChange={(e) => onColor2(e.target.value)}
					className="w-full bg-transparent font-mono text-[11px] text-zinc-200 outline-none"
				/>
			</label>
		</div>
	);
}

function FontPickerRow({
	label,
	value,
	onChange,
}: {
	label: string;
	value: string;
	onChange: (id: string) => void;
}) {
	return (
		<div className="space-y-1">
			<span className="text-[10.5px] text-zinc-500">{label}</span>
			<div className="flex flex-wrap gap-1">
				{PROFILE_FONTS.map((f) => (
					<button
						key={f.id}
						type="button"
						onClick={() => onChange(f.id)}
						style={getFontStyle(f.id)}
						className={cn(
							"h-6 rounded-md px-2 text-[10.5px] transition-colors",
							value === f.id
								? "bg-zinc-200 font-semibold text-zinc-950"
								: "bg-white/[0.04] text-zinc-400 hover:bg-white/[0.09] hover:text-zinc-100",
						)}
					>
						{f.name}
					</button>
				))}
			</div>
		</div>
	);
}
