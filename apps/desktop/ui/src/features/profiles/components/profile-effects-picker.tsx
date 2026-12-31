import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Check, Loader2, Search, Sparkles, Upload } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useProfileCustomizationsEnabled } from "@/hooks/useProfileCustomizations";
import { type TranslationKey, useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
	equipPackProfileEffectFn,
	listCosmeticPacksFn,
	MAX_CUSTOM_PROFILE_EFFECT_BYTES,
	resolveCosmeticAssetUrl,
	type ResolvedCosmeticItem,
	type ResolvedProfileEffect,
	unequipProfileEffectFn,
	uploadCustomProfileEffectFile,
} from "@/server/cosmetics";
import type { UserProfile } from "@/server/profiles";
import { ProfileEffectOverlay } from "./profile-effect-overlay";

const PAGE_SIZE = 18;

const EFFECT_CATEGORY_LABEL_KEYS: Record<string, TranslationKey> = {
	all: "cosmetics.cat.allNameplates",
	anime: "cosmetics.cat.anime",
	jogos: "cosmetics.cat.jogos",
	games: "cosmetics.cat.jogos",
	fantasia: "cosmetics.cat.fantasia",
	fantasy: "cosmetics.cat.fantasia",
	fofo: "cosmetics.cat.fofo",
	cute: "cosmetics.cat.fofo",
	natureza: "cosmetics.cat.natureza",
	nature: "cosmetics.cat.natureza",
	outros: "cosmetics.cat.outros",
	other: "cosmetics.cat.outros",
};

function itemToEffectPreview(item: ResolvedCosmeticItem): ResolvedProfileEffect {
	return {
		id: item.id,
		name: item.name,
		packId: item.packId,
		staticUrl: item.staticUrl ?? item.url,
		reducedMotionUrl: item.reducedMotionUrl ?? item.staticUrl ?? item.url,
		layers: item.layers ?? [],
		animated: item.animated,
		isCustom: false,
	};
}

const EffectGridTile = memo(function EffectGridTile({
	item,
	isSelected,
	disabled,
	onEquip,
}: {
	item: ResolvedCosmeticItem;
	isSelected: boolean;
	disabled: boolean;
	onEquip: (item: ResolvedCosmeticItem) => void;
}) {
	const [hovered, setHovered] = useState(false);
	const preview = useMemo(() => itemToEffectPreview(item), [item]);
	const thumbUrl = useMemo(
		() =>
			resolveCosmeticAssetUrl(
				item.staticUrl || item.reducedMotionUrl || item.url,
			),
		[item.staticUrl, item.reducedMotionUrl, item.url],
	);

	return (
		<button
			type="button"
			disabled={disabled}
			onMouseEnter={() => setHovered(true)}
			onMouseLeave={() => setHovered(false)}
			onClick={() => onEquip(item)}
			className={cn(
				"group relative flex aspect-[4/5] transform-gpu flex-col justify-end overflow-hidden rounded-xl text-center transition-[transform,background-color] duration-150 ease-out [contain:layout_paint_style] [content-visibility:auto] [contain-intrinsic-size:210px] hover:-translate-y-0.5 active:scale-[0.97]",
				isSelected
					? "bg-white/[0.1]"
					: "bg-white/[0.025] hover:bg-white/[0.06]",
			)}
		>
			{thumbUrl ? (
				<img
					src={thumbUrl}
					alt=""
					loading="lazy"
					decoding="async"
					draggable={false}
					className="absolute inset-0 size-full transform-gpu object-cover object-top opacity-90 transition-transform duration-200 ease-out group-hover:scale-[1.03]"
				/>
			) : (
				<div className="absolute inset-0 flex items-center justify-center text-zinc-700">
					<Sparkles className="size-5" />
				</div>
			)}

			{hovered && (
				<ProfileEffectOverlay
					effect={preview}
					active
					alwaysAnimate
					className="z-10"
				/>
			)}

			<div className="relative z-20 bg-gradient-to-t from-black/88 via-black/45 to-transparent px-2.5 pb-2.5 pt-7">
				<p className="truncate text-[11.5px] font-medium text-zinc-100">
					{item.name}
				</p>
			</div>

			{isSelected && (
				<span className="absolute right-2 top-2 z-30 inline-flex size-5 items-center justify-center rounded-full bg-zinc-200 text-zinc-950 shadow">
					<Check className="size-3" strokeWidth={2.5} />
				</span>
			)}
		</button>
	);
});

export function ProfileEffectsPicker({
	profile,
}: {
	profile: UserProfile;
}) {
	const { t } = useI18n();
	const enabled = useProfileCustomizationsEnabled();
	const queryClient = useQueryClient();
	const fileInputRef = useRef<HTMLInputElement | null>(null);
	const sentinelRef = useRef<HTMLDivElement | null>(null);
	const [search, setSearch] = useState("");
	const [selectedCategory, setSelectedCategory] = useState<string>("all");
	const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

	const packsQuery = useQuery({
		queryKey: ["cosmetic-packs", "profile_effect"],
		queryFn: () =>
			listCosmeticPacksFn({
				data: { includeDisabled: false, type: "profile_effect" },
			}),
		enabled,
		staleTime: 60_000,
	});

	const invalidate = () => {
		void queryClient.invalidateQueries({ queryKey: ["profiles"] });
		void queryClient.invalidateQueries({ queryKey: ["cosmetic-packs"] });
	};

	const equipMutation = useMutation({
		mutationFn: (item: ResolvedCosmeticItem) =>
			equipPackProfileEffectFn({
				data: { profileId: profile.id, packId: item.packId, itemId: item.id },
			}),
		onSuccess: () => invalidate(),
		onError: (err) => {
			toast.error(
				err instanceof Error ? err.message : t("cosmetics.effects.equipError"),
			);
		},
	});

	const handleEquip = useCallback(
		(item: ResolvedCosmeticItem) => {
			equipMutation.mutate(item);
		},
		[equipMutation],
	);

	const unequipMutation = useMutation({
		mutationFn: () => unequipProfileEffectFn({ data: profile.id }),
		onSuccess: () => invalidate(),
		onError: (err) => {
			toast.error(
				err instanceof Error ? err.message : t("cosmetics.effects.removeError"),
			);
		},
	});

	const uploadMutation = useMutation({
		mutationFn: (file: File) => uploadCustomProfileEffectFile(profile.id, file),
		onSuccess: () => {
			toast.success(t("cosmetics.effects.uploaded"));
			invalidate();
		},
		onError: (err) => {
			toast.error(
				err instanceof Error ? err.message : t("cosmetics.uploadError"),
			);
		},
	});

	const items = packsQuery.data?.items ?? [];

	const categories = useMemo(() => {
		const set = new Set<string>();
		for (const item of items) {
			if (item.category) set.add(item.category);
		}
		return ["all", ...Array.from(set).sort((a, b) => a.localeCompare(b))];
	}, [items]);

	const filteredItems = useMemo(() => {
		const q = search.trim().toLowerCase();
		return items.filter((item) => {
			if (selectedCategory !== "all" && item.category !== selectedCategory) {
				return false;
			}
			if (!q) return true;
			return (
				item.name.toLowerCase().includes(q) ||
				item.category.toLowerCase().includes(q)
			);
		});
	}, [items, search, selectedCategory]);

	useEffect(() => {
		setVisibleCount(PAGE_SIZE);
	}, [search, selectedCategory]);

	useEffect(() => {
		const el = sentinelRef.current;
		if (!el || visibleCount >= filteredItems.length) return;
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((e) => e.isIntersecting)) {
					setVisibleCount((prev) =>
						Math.min(filteredItems.length, prev + PAGE_SIZE),
					);
				}
			},
			{ rootMargin: "180px" },
		);
		observer.observe(el);
		return () => observer.disconnect();
	}, [visibleCount, filteredItems.length]);

	const visibleItems = useMemo(
		() => filteredItems.slice(0, visibleCount),
		[filteredItems, visibleCount],
	);

	if (!enabled) return null;

	const currentEffect = profile.profileEffect ?? null;
	const busy =
		equipMutation.isPending ||
		unequipMutation.isPending ||
		uploadMutation.isPending;

	const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		e.target.value = "";
		if (!file) return;
		if (file.size > MAX_CUSTOM_PROFILE_EFFECT_BYTES) {
			toast.error(t("cosmetics.effects.uploadLimitError"));
			return;
		}
		uploadMutation.mutate(file);
	};

	return (
		<div className="space-y-3.5">
			<div className="flex items-center gap-2">
				<div className="relative flex-1">
					<Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-zinc-500" />
					<input
						type="search"
						value={search}
						onChange={(e) => setSearch(e.target.value)}
						placeholder={t("cosmetics.effects.search")}
						className="h-9 w-full rounded-lg bg-white/[0.04] pl-8 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none ring-1 ring-white/[0.06] transition focus:bg-white/[0.06] focus:ring-white/[0.14]"
					/>
				</div>

				<input
					ref={fileInputRef}
					type="file"
					accept="image/webp,image/png,image/gif"
					className="hidden"
					onChange={handleFileChange}
				/>
				<button
					type="button"
					disabled={busy}
					onClick={() => fileInputRef.current?.click()}
					className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-white/[0.06] px-3 text-xs font-medium text-zinc-200 ring-1 ring-white/[0.07] transition hover:bg-white/[0.11] hover:text-white disabled:opacity-50"
				>
					{uploadMutation.isPending ? (
						<Loader2 className="size-3.5 animate-spin" />
					) : (
						<Upload className="size-3.5" />
					)}
					<span>{t("cosmetics.effects.custom")}</span>
				</button>
			</div>

			{categories.length > 2 && (
				<div className="no-scrollbar flex flex-wrap items-center justify-center gap-1.5 pb-0.5">
					{categories.map((cat) => {
						const active = selectedCategory === cat;
						return (
							<button
								key={cat}
								type="button"
								onClick={() => setSelectedCategory(cat)}
								className={cn(
									"h-7 shrink-0 transform-gpu rounded-lg px-2.5 text-[11px] font-medium transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.95]",
									active
										? "bg-zinc-200 text-zinc-950"
										: "bg-white/[0.03] text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-100",
								)}
							>
								{EFFECT_CATEGORY_LABEL_KEYS[cat]
									? t(EFFECT_CATEGORY_LABEL_KEYS[cat])
									: cat}
							</button>
						);
					})}
				</div>
			)}

			{packsQuery.isLoading ? (
				<div className="flex items-center justify-center gap-2 py-10 text-xs text-zinc-500">
					<Loader2 className="size-4 animate-spin" />
					<span>{t("cosmetics.effects.loading")}</span>
				</div>
			) : (
				<div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
					{/* None option */}
					<button
						type="button"
						disabled={busy}
						onClick={() => unequipMutation.mutate()}
						className={cn(
							"group relative flex aspect-[4/5] transform-gpu flex-col items-center justify-center gap-2 overflow-hidden rounded-xl p-3 text-center transition-[transform,background-color] duration-150 ease-out hover:-translate-y-0.5 active:scale-[0.97]",
							!currentEffect
								? "bg-white/[0.09]"
								: "bg-white/[0.025] hover:bg-white/[0.06]",
						)}
					>
						<Ban className="size-5 text-zinc-500 transition group-hover:text-zinc-300" />
						<div className="space-y-0.5">
							<p className="text-xs font-medium text-zinc-200">
								{t("cosmetics.effects.none")}
							</p>
							<p className="text-[10.5px] text-zinc-500">
								{t("cosmetics.effects.noneHint")}
							</p>
						</div>
						{!currentEffect && (
							<span className="absolute right-2 top-2 inline-flex size-5 items-center justify-center rounded-full bg-zinc-200 text-zinc-950">
								<Check className="size-3" strokeWidth={2.5} />
							</span>
						)}
					</button>

					{visibleItems.map((item) => (
						<EffectGridTile
							key={`${item.packId}:${item.id}`}
							item={item}
							isSelected={
								currentEffect?.packId === item.packId &&
								currentEffect?.id === item.id
							}
							disabled={busy}
							onEquip={handleEquip}
						/>
					))}
				</div>
			)}

			{!packsQuery.isLoading && filteredItems.length === 0 && (
				<div className="flex flex-col items-center justify-center gap-1.5 rounded-xl bg-white/[0.02] px-4 py-8 text-center ring-1 ring-white/[0.05]">
					<Sparkles className="size-5 text-zinc-600" />
					<p className="text-xs font-medium text-zinc-300">
						{t("cosmetics.effects.empty")}
					</p>
					<p className="max-w-xs text-[11px] text-zinc-500">
						{t("cosmetics.effects.emptyHint")}
					</p>
				</div>
			)}

			{visibleCount < filteredItems.length && (
				<div ref={sentinelRef} className="h-4 w-full" aria-hidden="true" />
			)}
		</div>
	);
}
