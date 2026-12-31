import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Check, Loader2, Search, Upload } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useProfileCustomizationsEnabled } from "@/hooks/useProfileCustomizations";
import { type TranslationKey, useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
	equipPackNameplateFn,
	listCosmeticPacksFn,
	MAX_CUSTOM_DECORATION_BYTES,
	type ResolvedCosmeticItem,
	type ResolvedNameplate,
	unequipNameplateFn,
	uploadCustomNameplateFile,
} from "@/server/cosmetics";
import type { UserProfile } from "@/server/profiles";
import { ProfileAvatarView } from "./profile-avatar-view";
import { ProfileNameplate } from "./profile-nameplate";

const NAMEPLATE_CATEGORY_ORDER: Record<string, number> = {
	fantasia: 0,
	natureza: 1,
	jogos: 2,
	fofo: 3,
	outros: 4,
	bandeiras: 99,
};

const NAMEPLATE_CATEGORY_LABEL_KEYS: Record<string, TranslationKey> = {
	all: "cosmetics.cat.allNameplates",
	fantasia: "cosmetics.cat.fantasia",
	fantasy: "cosmetics.cat.fantasia",
	natureza: "cosmetics.cat.natureza",
	nature: "cosmetics.cat.natureza",
	jogos: "cosmetics.cat.jogos",
	games: "cosmetics.cat.jogos",
	fofo: "cosmetics.cat.fofo",
	cute: "cosmetics.cat.fofo",
	bandeiras: "cosmetics.cat.bandeiras",
	flags: "cosmetics.cat.bandeiras",
	outros: "cosmetics.cat.outros",
	other: "cosmetics.cat.outros",
};

const PAGE_SIZE = 16;

export function ProfileNameplatesPicker({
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
		queryKey: ["cosmetic-packs", "nameplate"],
		queryFn: () =>
			listCosmeticPacksFn({
				data: { includeDisabled: false, type: "nameplate" },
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
			equipPackNameplateFn({
				data: { profileId: profile.id, packId: item.packId, itemId: item.id },
			}),
		onSuccess: () => invalidate(),
		onError: (err) => {
			toast.error(
				err instanceof Error ? err.message : t("cosmetics.nameplates.equipError"),
			);
		},
	});

	const unequipMutation = useMutation({
		mutationFn: () => unequipNameplateFn({ data: profile.id }),
		onSuccess: () => invalidate(),
		onError: (err) => {
			toast.error(
				err instanceof Error ? err.message : t("cosmetics.nameplates.removeError"),
			);
		},
	});

	const uploadMutation = useMutation({
		mutationFn: (file: File) => uploadCustomNameplateFile(profile.id, file),
		onSuccess: () => {
			toast.success(t("cosmetics.nameplates.uploaded"));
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
		const sorted = Array.from(set).sort((a, b) => {
			const oa = NAMEPLATE_CATEGORY_ORDER[a] ?? 50;
			const ob = NAMEPLATE_CATEGORY_ORDER[b] ?? 50;
			if (oa !== ob) return oa - ob;
			return a.localeCompare(b);
		});
		return ["all", ...sorted];
	}, [items]);

	const filteredItems = useMemo(() => {
		const q = search.trim().toLowerCase();
		return items
			.filter((item) => {
				if (selectedCategory !== "all" && item.category !== selectedCategory) {
					return false;
				}
				if (!q) return true;
				return item.name.toLowerCase().includes(q);
			})
			.sort((a, b) => {
				// Push country flags to the end of "Todos" so themed Discord nameplates show first
				if (selectedCategory === "all" && !q) {
					const aFlag = a.category === "bandeiras" ? 1 : 0;
					const bFlag = b.category === "bandeiras" ? 1 : 0;
					if (aFlag !== bFlag) return aFlag - bFlag;
				}
				return a.name.localeCompare(b.name);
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

	const currentNameplate = profile.nameplate ?? null;
	const busy =
		equipMutation.isPending ||
		unequipMutation.isPending ||
		uploadMutation.isPending;

	const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		e.target.value = "";
		if (!file) return;
		if (file.size > MAX_CUSTOM_DECORATION_BYTES) {
			toast.error(t("cosmetics.uploadLimitError"));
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
						placeholder={t("cosmetics.nameplates.search")}
						aria-label={t("cosmetics.nameplates.search")}
						className="h-9 w-full rounded-xl bg-white/[0.04] pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:ring-1 focus:ring-white/20"
					/>
				</div>
				<button
					type="button"
					disabled={busy}
					onClick={() => fileInputRef.current?.click()}
					className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-white/[0.06] px-3 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.11] hover:text-white disabled:opacity-50"
				>
					{uploadMutation.isPending ? (
						<Loader2 className="size-3.5 animate-spin" />
					) : (
						<Upload className="size-3.5" />
					)}
					<span>{t("common.upload")}</span>
				</button>
				<input
					ref={fileInputRef}
					type="file"
					accept="image/png,image/webp,image/gif,video/webm"
					onChange={handleFileChange}
					className="hidden"
				/>
			</div>

			{categories.length > 2 && (
				<div className="flex flex-wrap items-center justify-center gap-1.5">
					{categories.map((cat) => {
						const active = selectedCategory === cat;
						return (
							<button
								key={cat}
								type="button"
								onClick={() => setSelectedCategory(cat)}
								className={cn(
									"h-7 transform-gpu rounded-lg px-2.5 text-[11px] font-medium transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.95]",
									active
										? "bg-zinc-200 text-zinc-950"
										: "bg-white/[0.03] text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-200",
								)}
							>
								{NAMEPLATE_CATEGORY_LABEL_KEYS[cat.toLowerCase()]
									? t(NAMEPLATE_CATEGORY_LABEL_KEYS[cat.toLowerCase()])
									: cat}
							</button>
						);
					})}
				</div>
			)}

			<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
				{/* None option */}
				<button
					type="button"
					disabled={busy}
					onClick={() => unequipMutation.mutate()}
					className={cn(
						"relative flex h-16 transform-gpu items-center gap-3 rounded-xl px-3 text-left transition-[transform,background-color] duration-150 ease-out hover:-translate-y-0.5 active:scale-[0.98]",
						!currentNameplate
							? "bg-white/[0.09]"
							: "bg-white/[0.025] hover:bg-white/[0.06]",
					)}
				>
					<span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white/[0.05] text-zinc-500">
						<Ban className="size-4" />
					</span>
					<div className="min-w-0 flex-1">
						<p className="text-xs font-semibold text-zinc-100">
							{t("cosmetics.nameplates.none")}
						</p>
						<p className="text-[10.5px] text-zinc-500">
							{t("cosmetics.nameplates.noneHint")}
						</p>
					</div>
					{!currentNameplate && (
						<span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-zinc-200 text-zinc-950">
							<Check className="size-3 stroke-[2.5]" />
						</span>
					)}
				</button>

				{/* Custom active indicator */}
				{currentNameplate?.isCustom && (
					<button
						type="button"
						disabled={busy}
						onClick={() => fileInputRef.current?.click()}
						className="relative overflow-hidden rounded-xl bg-white/[0.07] text-left"
					>
						<ProfileNameplate
							nameplate={currentNameplate}
							animateOnHoverOnly
							className="flex h-16 items-center rounded-xl px-3"
						>
							<div className="flex items-center gap-2.5">
								<ProfileAvatarView
									name={profile.name}
									avatar={profile.avatar}
									accentColor={profile.accentColor}
									size="xs"
								/>
								<div className="min-w-0 flex-1">
									<p className="truncate text-xs font-semibold text-zinc-50">
										{profile.name}
									</p>
									<p className="text-[10px] text-zinc-300/80">
										{t("cosmetics.nameplates.custom")}
									</p>
								</div>
								<span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-zinc-200 text-zinc-950">
									<Check className="size-3 stroke-[2.5]" />
								</span>
							</div>
						</ProfileNameplate>
					</button>
				)}

				{visibleItems.map((item) => {
					const selected =
						!currentNameplate?.isCustom &&
						currentNameplate?.packId === item.packId &&
						currentNameplate?.id === item.id;
					const preview: ResolvedNameplate = {
						id: item.id,
						name: item.name,
						packId: item.packId,
						url: item.url,
						staticUrl: item.staticUrl,
						paletteColor: item.paletteColor,
						animated: item.animated,
						isCustom: false,
						isVideo: Boolean(
							item.isVideo || item.url.toLowerCase().endsWith(".webm"),
						),
					};
					return (
						<button
							key={`${item.packId}:${item.id}`}
							type="button"
							disabled={busy}
							onClick={() => equipMutation.mutate(item)}
							className={cn(
								"group relative transform-gpu overflow-hidden rounded-xl text-left transition-[transform,background-color] duration-150 ease-out [contain:layout_paint_style] [content-visibility:auto] [contain-intrinsic-size:64px] hover:-translate-y-0.5 active:scale-[0.98]",
								selected
									? "bg-white/[0.09]"
									: "bg-white/[0.025] hover:bg-white/[0.06]",
							)}
						>
							<ProfileNameplate
								nameplate={preview}
								animateOnHoverOnly
								className="h-16 rounded-xl px-3 py-2.5"
							>
								<div className="flex h-full items-center justify-between gap-2">
									<div className="flex min-w-0 items-center gap-2.5">
										<ProfileAvatarView
											name={profile.name}
											avatar={profile.avatar}
											accentColor={profile.accentColor}
											size="xs"
										/>
										<p className="min-w-0 truncate text-xs font-semibold text-zinc-50 [text-shadow:0_1px_2px_rgba(0,0,0,0.85)]">
											{item.name}
										</p>
									</div>
									{selected && (
										<span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-zinc-200 text-zinc-950 shadow">
											<Check className="size-3 stroke-[2.5]" />
										</span>
									)}
								</div>
							</ProfileNameplate>
						</button>
					);
				})}
			</div>

			{visibleCount < filteredItems.length && (
				<div ref={sentinelRef} className="flex justify-center pt-1">
					<button
						type="button"
						onClick={() =>
							setVisibleCount((prev) =>
								Math.min(filteredItems.length, prev + PAGE_SIZE * 2),
							)
						}
						className="h-8 rounded-lg bg-white/[0.04] px-3.5 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
					>
						{t("common.showMore", { count: filteredItems.length - visibleCount })}
					</button>
				</div>
			)}

			{packsQuery.isLoading && (
				<div className="flex items-center justify-center py-6 text-xs text-zinc-500">
					<Loader2 className="mr-2 size-4 animate-spin" />
					<span>{t("cosmetics.nameplates.loading")}</span>
				</div>
			)}

			{!packsQuery.isLoading && items.length === 0 && (
				<div className="rounded-xl bg-white/[0.025] px-4 py-5 text-center">
					<p className="text-xs font-medium text-zinc-300">
						{t("cosmetics.nameplates.empty")}
					</p>
					<p className="mt-1 text-[11px] text-zinc-500">
						{t("cosmetics.nameplates.emptyHint")}
					</p>
				</div>
			)}
		</div>
	);
}
