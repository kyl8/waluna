import { useQuery } from "@tanstack/react-query";
import { Check, Crop, Loader2, RefreshCw, Search, X } from "lucide-react";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { toWalunaImageUrl } from "@/components/ui/optimized-image";
import {
	useProfileBanners,
	useProfilePackSyncStatus,
	useTriggerProfilePackSync,
} from "@/hooks/useProfiles";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
	type ProfileBanner,
	type ProfileBannerSearchResult,
	searchProfileBannersFn,
} from "@/server/profiles";
import { resolveClientApiUrl } from "@/server/utils";
import { parseProfileMediaFraming } from "../utils/profile-media-framing";
import {
	ProfileAvatarView,
	resolveProfileMediaUrl,
} from "./profile-avatar-view";
import { ProfileImageEditorModal } from "./profile-image-editor-modal";
import { ProfilePackProgressBar } from "./profile-pack-progress-bar";
import { useProfilePickerKeyboard } from "./profile-picker-dialog";
import {
	ProfileRailArrowButton,
	useRailScrollState,
} from "./profile-picker-rail";

type BannerPickerTab = "packs" | "search";

function resolveBannerImageSrc(url: string, direct: boolean) {
	if (!url) return "";
	if (url.startsWith("/plugins/") || url.startsWith("/profiles/")) {
		return resolveClientApiUrl(url);
	}
	if (/^https?:\/\//i.test(url)) {
		return direct ? url : toWalunaImageUrl(url);
	}
	return url;
}

export function ProfileBannerPickerOverlay({
	profileName,
	avatar,
	accentColor,
	currentBanner,
	onCancel,
	onSelect,
}: {
	profileName: string;
	avatar: string;
	accentColor: string;
	currentBanner: string;
	onCancel: () => void;
	onSelect: (banner: string) => void;
}) {
	const { t } = useI18n();
	const [tab, setTab] = useState<BannerPickerTab>("packs");
	const [input, setInput] = useState("");
	const [submittedQuery, setSubmittedQuery] = useState("");
	const [selected, setSelected] = useState(currentBanner);
	const [editingUrl, setEditingUrl] = useState<string | null>(null);
	const rootRef = useRef<HTMLDivElement>(null);
	const searchInputRef = useRef<HTMLInputElement>(null);

	useProfilePickerKeyboard(rootRef, () => {
		if (editingUrl) return;
		onCancel();
	});

	// Lock background scroll while overlay is open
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

	// Debounce typing for clean background search tab
	useEffect(() => {
		if (tab !== "search") return;
		const trimmed = input.trim();
		if (trimmed.length < 2) {
			setSubmittedQuery("");
			return;
		}
		const timer = window.setTimeout(() => {
			setSubmittedQuery(trimmed);
		}, 420);
		return () => window.clearTimeout(timer);
	}, [input, tab]);

	const bannersQuery = useProfileBanners(tab === "packs");
	const packsStatusQuery = useProfilePackSyncStatus(true);
	const triggerSync = useTriggerProfilePackSync();

	const bannerSyncProgress = packsStatusQuery.data?.data?.find(
		(item) => item.pluginId === "cr_banners",
	);

	const bannerGroups = bannersQuery.data?.data ?? [];
	const normalizedSearch = input.trim().toLowerCase();
	const filteredGroups = normalizedSearch
		? bannerGroups
				.map((group) => {
					const titleMatches = group.title
						.toLowerCase()
						.includes(normalizedSearch);
					return {
						...group,
						banners: titleMatches
							? group.banners
							: group.banners.filter((banner) =>
									banner.name.toLowerCase().includes(normalizedSearch),
								),
					};
				})
				.filter((group) => group.banners.length > 0)
		: bannerGroups;

	const searchQuery = useQuery({
		queryKey: ["profile", "banner-search", submittedQuery.toLowerCase()],
		queryFn: () => searchProfileBannersFn({ data: submittedQuery }),
		enabled: tab === "search" && submittedQuery.length >= 2,
		staleTime: 1000 * 60 * 10,
	});

	const results = searchQuery.data?.data ?? [];
	const providers = searchQuery.data?.providers;
	const noProvidersConfigured =
		Boolean(providers) && !providers?.tmdb && !providers?.fanartTv;

	const searchCentered = tab === "search" && input.trim().length === 0;

	const handleTabChange = (nextTab: BannerPickerTab) => {
		setTab(nextTab);
		if (nextTab === "search") {
			window.requestAnimationFrame(() => searchInputRef.current?.focus());
		}
	};

	const handleSubmit = (event: React.FormEvent) => {
		event.preventDefault();
		if (tab === "search") {
			const trimmed = input.trim();
			if (trimmed.length >= 2) {
				setSubmittedQuery(trimmed);
			}
		}
	};

	if (typeof document === "undefined") return null;

	return createPortal(
		<div
			ref={rootRef}
			role="dialog"
			aria-modal="true"
			aria-label={t("profilePicker.chooseBannerAria")}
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
							avatar={avatar}
							accentColor={accentColor}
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
					onSubmit={handleSubmit}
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
						value={input}
						onChange={(e) => setInput(e.target.value)}
						placeholder={t("profilePicker.searchAnimePlaceholder")}
						aria-label={t("profilePicker.searchBannerAria")}
						autoFocus
						className={cn(
							"h-10 w-full rounded-xl bg-zinc-900 pl-10 pr-9 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none transition-shadow duration-200",
							searchCentered
								? "shadow-[0_18px_48px_rgba(0,0,0,0.65)] ring-1 ring-white/[0.08]"
								: "focus:bg-zinc-900/90",
						)}
					/>
					{input && (
						<button
							type="button"
							onClick={() => {
								setInput("");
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
					{tab === "packs" && bannerSyncProgress?.status !== "running" && (
						<button
							type="button"
							onClick={() =>
								triggerSync.mutate({
									pluginId: "cr_banners",
									retryFailed: true,
								})
							}
							disabled={triggerSync.isPending}
							title={t("profilePicker.syncBannersPack")}
							aria-label={t("profilePicker.syncBannersPack")}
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
					{selected && (
						<button
							type="button"
							onClick={() => setEditingUrl(selected)}
							title={t("profileEditor.adjustBanner")}
							aria-label={t("profileEditor.adjustBanner")}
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
						disabled={!selected}
						className="h-9 gap-1.5 rounded-lg bg-zinc-300 px-4 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-40"
						onClick={() => {
							if (selected) onSelect(selected);
						}}
					>
						<Check className="size-3.5" />
						{t("profilePicker.select")}
					</Button>
				</div>
			</header>

			<main className="profile-scrollbar min-h-0 flex-1 overflow-y-auto">
				{tab === "packs" ? (
					<div className="space-y-10 pb-14 pl-5 pt-4 md:pl-8">
						<div className="pr-5 md:pr-8">
							<ProfilePackProgressBar
								progress={bannerSyncProgress}
								isTriggering={triggerSync.isPending}
								onRetry={() =>
									triggerSync.mutate({
										pluginId: "cr_banners",
										retryFailed: true,
									})
								}
							/>
						</div>

						{bannersQuery.isLoading && filteredGroups.length === 0 && (
							<div className="flex min-h-[40vh] items-center justify-center gap-3 pr-5 text-sm font-medium text-zinc-500">
								<Loader2 className="h-4 w-4 animate-spin" />
								{t("profilePicker.loadingBanners")}
							</div>
						)}

						{bannersQuery.isError && (
							<div className="pr-5 text-sm text-zinc-400">
								{t("profilePicker.loadBannersError", {
									error: String(bannersQuery.error),
								})}
							</div>
						)}

						{!bannersQuery.isLoading &&
							!bannersQuery.isError &&
							filteredGroups.length === 0 && (
								<div className="flex min-h-[40vh] flex-col items-center justify-center gap-2 pr-5 text-center">
									<p className="text-sm text-zinc-500">
										{bannerSyncProgress?.status === "running"
											? t("profilePicker.downloading")
											: t("profilePicker.noResults")}
									</p>
								</div>
							)}

						{!bannersQuery.isError &&
							filteredGroups.map((group, groupIndex) => (
								<section key={group.title} className="space-y-4">
									<h3 className="text-xl font-semibold text-zinc-100 md:text-2xl">
										{group.title}
									</h3>
									<BannerRailRow
										groupIndex={groupIndex}
										banners={group.banners}
										selected={selected}
										onSelect={setSelected}
										onConfirm={onSelect}
									/>
								</section>
							))}
					</div>
				) : (
					<div className="px-5 pb-14 pt-4 md:px-8">
						{submittedQuery && searchQuery.isFetching && (
							<div className="flex min-h-[45vh] items-center justify-center gap-2.5 text-sm font-medium text-zinc-500">
								<Loader2 className="h-4 w-4 animate-spin" />
								{t("profilePicker.searching")}
							</div>
						)}

						{submittedQuery &&
							!searchQuery.isFetching &&
							searchQuery.isError && (
								<div className="flex min-h-[45vh] items-center justify-center text-sm text-zinc-500">
									{t("profilePicker.searchError")}
								</div>
							)}

						{submittedQuery &&
							!searchQuery.isFetching &&
							!searchQuery.isError &&
							results.length === 0 && (
								<div className="flex min-h-[45vh] items-center justify-center text-sm text-zinc-500">
									{noProvidersConfigured
										? t("profilePicker.noProvidersConfigured")
										: t("profilePicker.noResults")}
								</div>
							)}

						{submittedQuery &&
							!searchQuery.isFetching &&
							results.length > 0 && (
								<div className="waluna-profile-tab-panel mx-auto max-w-6xl">
									<div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
										{results.map((item) => (
											<BannerImageCard
												key={item.url}
												item={item}
												selected={selected === item.url}
												onSelect={setSelected}
												onConfirm={(url) => setEditingUrl(url)}
											/>
										))}
									</div>
								</div>
							)}
					</div>
				)}
			</main>

			{editingUrl && (
				<ProfileImageEditorModal
					kind="banner"
					rawValue={editingUrl}
					displaySrc={
						resolveProfileMediaUrl(editingUrl) ||
						resolveBannerImageSrc(
							parseProfileMediaFraming(editingUrl).url,
							true,
						)
					}
					onCancel={() => setEditingUrl(null)}
					onApply={(nextValue) => {
						setEditingUrl(null);
						onSelect(nextValue);
					}}
				/>
			)}
		</div>,
		document.body,
	);
}

const BannerRailRow = memo(function BannerRailRow({
	groupIndex,
	banners,
	selected,
	onSelect,
	onConfirm,
}: {
	groupIndex: number;
	banners: ProfileBanner[];
	selected: string;
	onSelect: (id: string) => void;
	onConfirm: (id: string) => void;
}) {
	const { t } = useI18n();
	const [visible, setVisible] = useState(groupIndex < 4);
	const sentinelRef = useRef<HTMLDivElement>(null);
	const scrollRef = useRef<HTMLDivElement>(null);
	const { canScrollLeft, canScrollRight, update } =
		useRailScrollState(scrollRef);

	const scrollRow = useCallback(
		(direction: -1 | 1) => {
			const node = scrollRef.current;
			if (!node) return;
			node.scrollBy({
				left: direction * Math.max(460, node.clientWidth * 0.72),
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
			{ rootMargin: "240px" },
		);
		observer.observe(el);
		return () => observer.disconnect();
	}, [visible]);

	if (!visible) {
		return <div ref={sentinelRef} className="h-44 md:h-48" />;
	}

	return (
		<div className="relative">
			<ProfileRailArrowButton
				direction="left"
				visible={canScrollLeft}
				ariaLabel={t("profilePicker.prevBannersAria")}
				onClick={() => scrollRow(-1)}
			/>
			<div
				ref={scrollRef}
				className="home-row-scroll flex gap-5 overflow-x-auto scroll-smooth pb-3 pl-0.5 pr-8 pt-1"
			>
				{banners.map((banner) => {
					const src = resolveBannerImageSrc(banner.id, true);
					const isSelected = selected === banner.id;
					return (
						<button
							key={banner.id}
							type="button"
							aria-pressed={isSelected}
							aria-label={t("profilePicker.selectBannerNamedAria", {
								name: banner.name,
							})}
							onClick={() => onSelect(banner.id)}
							onDoubleClick={() => onConfirm(banner.id)}
							className={cn(
								"group relative aspect-video w-72 shrink-0 transform-gpu overflow-hidden rounded-xl bg-zinc-900 text-left outline-none ring-1 ring-white/[0.06] transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:ring-white/25 focus-visible:ring-2 focus-visible:ring-zinc-100 md:w-80",
								isSelected && "ring-2 ring-zinc-100 hover:ring-zinc-100",
							)}
						>
							<img
								src={src}
								alt=""
								loading="lazy"
								decoding="async"
								className="size-full transform-gpu object-cover transition-transform duration-300 group-hover:scale-[1.03]"
							/>
							{isSelected && (
								<span className="absolute right-2.5 top-2.5 flex size-6 items-center justify-center rounded-full bg-zinc-100 text-zinc-950 shadow-lg">
									<Check className="size-3.5" strokeWidth={2.5} />
								</span>
							)}
						</button>
					);
				})}
			</div>
			<ProfileRailArrowButton
				direction="right"
				visible={canScrollRight}
				ariaLabel={t("profilePicker.nextBannersAria")}
				onClick={() => scrollRow(1)}
			/>
		</div>
	);
});

const BannerImageCard = memo(function BannerImageCard({
	item,
	selected,
	onSelect,
	onConfirm,
}: {
	item: ProfileBannerSearchResult;
	selected: boolean;
	onSelect: (url: string) => void;
	onConfirm: (url: string) => void;
}) {
	const { t } = useI18n();
	const [direct, setDirect] = useState(false);
	const src = resolveBannerImageSrc(item.url, direct);

	return (
		<button
			type="button"
			aria-pressed={selected}
			aria-label={t("profilePicker.selectBannerAria")}
			onClick={() => onSelect(item.url)}
			onDoubleClick={() => onConfirm(item.url)}
			className={cn(
				"group relative aspect-video w-full transform-gpu overflow-hidden rounded-xl bg-zinc-900 text-left outline-none ring-1 ring-white/[0.06] transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:ring-white/25 focus-visible:ring-2 focus-visible:ring-zinc-100",
				selected && "ring-2 ring-zinc-100 hover:ring-zinc-100",
			)}
		>
			<img
				src={src}
				alt=""
				loading="lazy"
				decoding="async"
				onError={() => {
					if (!direct) setDirect(true);
				}}
				className="size-full transform-gpu object-cover transition-transform duration-300 group-hover:scale-[1.03]"
			/>
			{selected && (
				<span className="absolute right-2 top-2 flex size-6 items-center justify-center rounded-full bg-zinc-100 text-zinc-950 shadow-lg">
					<Check className="size-3.5" strokeWidth={2.5} />
				</span>
			)}
		</button>
	);
});
