import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Check, Loader2, Search, Upload } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useProfileCustomizationsEnabled } from "@/hooks/useProfileCustomizations";
import { type TranslationKey, useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
	equipPackDecorationFn,
	listCosmeticPacksFn,
	MAX_CUSTOM_DECORATION_BYTES,
	type ResolvedAvatarDecoration,
	type ResolvedCosmeticItem,
	unequipDecorationFn,
	uploadCustomDecorationFile,
} from "@/server/cosmetics";
import type { UserProfile } from "@/server/profiles";
import { ProfileAvatarView } from "./profile-avatar-view";

const DECORATION_CATEGORY_ORDER: Record<string, number> = {
	anime: 0,
	jogos: 1,
	fantasia: 2,
	fofo: 3,
	natureza: 4,
	outros: 99,
};

const DECORATION_CATEGORY_LABEL_KEYS: Record<string, TranslationKey> = {
	all: "cosmetics.cat.allDecorations",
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

const PAGE_SIZE = 18;

export function ProfileDecorationsPicker({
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
		queryKey: ["cosmetic-packs", "decoration"],
		queryFn: () =>
			listCosmeticPacksFn({
				data: { includeDisabled: false, type: "decoration" },
			}),
		enabled,
		staleTime: 60_000,
	});

	const invalidateProfiles = () => {
		void queryClient.invalidateQueries({ queryKey: ["profiles"] });
		void queryClient.invalidateQueries({ queryKey: ["cosmetic-packs"] });
	};

	const equipMutation = useMutation({
		mutationFn: (item: ResolvedCosmeticItem) =>
			equipPackDecorationFn({
				data: { profileId: profile.id, packId: item.packId, itemId: item.id },
			}),
		onSuccess: () => {
			invalidateProfiles();
		},
		onError: (err) => {
			toast.error(
				err instanceof Error ? err.message : t("cosmetics.decorations.equipError"),
			);
		},
	});

	const unequipMutation = useMutation({
		mutationFn: () => unequipDecorationFn({ data: profile.id }),
		onSuccess: () => {
			invalidateProfiles();
		},
		onError: (err) => {
			toast.error(
				err instanceof Error ? err.message : t("cosmetics.decorations.removeError"),
			);
		},
	});

	const uploadMutation = useMutation({
		mutationFn: (file: File) => uploadCustomDecorationFile(profile.id, file),
		onSuccess: () => {
			toast.success(t("cosmetics.decorations.uploaded"));
			invalidateProfiles();
		},
		onError: (err) => {
			toast.error(
				err instanceof Error ? err.message : t("cosmetics.uploadError"),
			);
		},
	});

	const items = packsQuery.data?.items ?? [];

	const categories = useMemo(() => {
		const counts = new Map<string, number>();
		for (const item of items) {
			const cat = item.category || "outros";
			counts.set(cat, (counts.get(cat) ?? 0) + 1);
		}
		const sorted = Array.from(counts.keys()).sort((a, b) => {
			const oa = DECORATION_CATEGORY_ORDER[a] ?? 50;
			const ob = DECORATION_CATEGORY_ORDER[b] ?? 50;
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
				// Prioritize items with lightweight static thumbnails (official Discord shop) first
				const aHasStatic = a.staticUrl ? 0 : 1;
				const bHasStatic = b.staticUrl ? 0 : 1;
				if (!q && aHasStatic !== bHasStatic) return aHasStatic - bHasStatic;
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

	const currentDecoration = profile.avatarDecoration ?? null;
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
						placeholder={t("cosmetics.decorations.search")}
						aria-label={t("cosmetics.decorations.search")}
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
					accept="image/png,image/webp,image/gif"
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
								{DECORATION_CATEGORY_LABEL_KEYS[cat.toLowerCase()]
									? t(DECORATION_CATEGORY_LABEL_KEYS[cat.toLowerCase()])
									: cat}
							</button>
						);
					})}
				</div>
			)}

			<div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
				{/* None option */}
				<button
					type="button"
					disabled={busy}
					onClick={() => unequipMutation.mutate()}
					className={cn(
						"relative flex transform-gpu flex-col items-center gap-2.5 rounded-xl p-3.5 text-center transition-[transform,background-color] duration-150 ease-out hover:-translate-y-0.5 active:scale-[0.97]",
						!currentDecoration
							? "bg-white/[0.09]"
							: "bg-white/[0.025] hover:bg-white/[0.06]",
					)}
				>
					{!currentDecoration && (
						<span className="absolute right-2 top-2 flex size-5 items-center justify-center rounded-full bg-zinc-200 text-zinc-950">
							<Check className="size-3 stroke-[2.5]" />
						</span>
					)}
					<span className="flex size-16 items-center justify-center rounded-full bg-white/[0.04] text-zinc-500">
						<Ban className="size-5" />
					</span>
					<div>
						<p className="text-xs font-semibold text-zinc-100">
							{t("cosmetics.decorations.none")}
						</p>
						<p className="mt-0.5 text-[10px] text-zinc-500">
							{t("cosmetics.decorations.noneHint")}
						</p>
					</div>
				</button>

				{/* Custom active preview */}
				{currentDecoration?.isCustom && (
					<button
						type="button"
						disabled={busy}
						onClick={() => fileInputRef.current?.click()}
						className="relative flex flex-col items-center gap-2.5 rounded-xl bg-white/[0.08] p-3.5 text-center"
					>
						<span className="absolute right-2 top-2 flex size-5 items-center justify-center rounded-full bg-zinc-200 text-zinc-950">
							<Check className="size-3 stroke-[2.5]" />
						</span>
						<div className="py-1">
							<ProfileAvatarView
								name={profile.name}
								avatar={profile.avatar}
								accentColor={profile.accentColor}
								decoration={currentDecoration}
								animateOnHoverOnly
								size="md"
							/>
						</div>
						<div>
							<p className="text-xs font-semibold text-zinc-100">
								{t("cosmetics.decorations.custom")}
							</p>
							<p className="mt-0.5 text-[10px] text-zinc-500">
								{t("cosmetics.decorations.customHint")}
							</p>
						</div>
					</button>
				)}

				{visibleItems.map((item) => {
					const selected =
						!currentDecoration?.isCustom &&
						currentDecoration?.packId === item.packId &&
						currentDecoration?.id === item.id;
					const previewDecoration: ResolvedAvatarDecoration = {
						id: item.id,
						name: item.name,
						packId: item.packId,
						url: item.url,
						staticUrl: item.staticUrl,
						scale: item.scale,
						animated: item.animated,
						isCustom: false,
					};
					return (
						<button
							key={`${item.packId}:${item.id}`}
							type="button"
							disabled={busy}
							onClick={() => equipMutation.mutate(item)}
							className={cn(
								"relative flex transform-gpu flex-col items-center gap-2.5 rounded-xl p-3.5 text-center transition-[transform,background-color] duration-150 ease-out [contain:layout_paint_style] [content-visibility:auto] [contain-intrinsic-size:132px] hover:-translate-y-0.5 active:scale-[0.97]",
								selected
									? "bg-white/[0.09]"
									: "bg-white/[0.025] hover:bg-white/[0.06]",
							)}
						>
							{selected && (
								<span className="absolute right-2 top-2 flex size-5 items-center justify-center rounded-full bg-zinc-200 text-zinc-950">
									<Check className="size-3 stroke-[2.5]" />
								</span>
							)}
							<div className="py-1">
								<ProfileAvatarView
									name={profile.name}
									avatar={profile.avatar}
									accentColor={profile.accentColor}
									decoration={previewDecoration}
									animateOnHoverOnly
									size="md"
								/>
							</div>
							<div className="w-full min-w-0">
								<p className="truncate text-xs font-semibold text-zinc-100">
									{item.name}
								</p>
							</div>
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
					<span>{t("cosmetics.decorations.loading")}</span>
				</div>
			)}

			{!packsQuery.isLoading && items.length === 0 && (
				<div className="rounded-xl bg-white/[0.025] px-4 py-5 text-center">
					<p className="text-xs font-medium text-zinc-300">
						{t("cosmetics.decorations.empty")}
					</p>
					<p className="mt-1 text-[11px] text-zinc-500">
						{t("cosmetics.decorations.emptyHint")}
					</p>
				</div>
			)}
		</div>
	);
}
