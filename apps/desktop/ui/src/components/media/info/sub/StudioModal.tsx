import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
	ArrowLeft,
	Building2,
	ExternalLink,
	Heart,
	Loader2,
} from "lucide-react";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { useI18n } from "@/lib/i18n";
import { getStudioDetailsFn } from "@/server/anime";
import { MetaIconBadge } from "./anilist-references";
import { FilmographySection } from "./FilmographySection";

export interface SelectedStudioSeed {
	id: number;
	name: string;
	logo?: string;
}

interface StudioModalProps {
	studio: SelectedStudioSeed | null;
	onBack?: () => void;
	onClose: () => void;
}

export function StudioModal({ studio, onBack, onClose }: StudioModalProps) {
	const { t, locale } = useI18n();
	const detailQuery = useQuery({
		queryKey: ["anime-studio", studio?.id ?? 0],
		queryFn: () => getStudioDetailsFn({ data: { id: studio!.id } }),
		enabled: Boolean(studio?.id && studio.id > 0),
		staleTime: 1000 * 60 * 30,
	});

	const detail = detailQuery.data;
	const displayName = detail?.name || studio?.name || "";
	const works = detail?.works ?? [];
	const favourites =
		typeof detail?.favourites === "number" && detail.favourites > 0
			? detail.favourites
			: null;

	return (
		<Dialog
			open={Boolean(studio)}
			onOpenChange={(nextOpen) => {
				if (!nextOpen) onClose();
			}}
		>
			<DialogContent
				aria-describedby={undefined}
				onOpenAutoFocus={(event) => event.preventDefault()}
				className="max-w-xl overflow-hidden rounded-2xl border-0 bg-[#0b0b0d] p-0 text-zinc-100 shadow-[0_28px_80px_rgba(0,0,0,0.88)]"
			>
				<DialogHeader className="sr-only">
					<DialogTitle>{displayName || t("infoPage.studio.label")}</DialogTitle>
				</DialogHeader>

				<div
					key={studio?.id ?? 0}
					className="animate-in fade-in-0 zoom-in-[0.985] space-y-5 p-6 duration-200"
				>
					{/* Header */}
					<div className="flex items-center gap-4 pr-8">
						<div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white/[0.04] p-2.5 text-zinc-300">
							{studio?.logo ? (
								<OptimizedImage
									src={studio.logo}
									alt={displayName}
									variant="logo"
									placeholder="none"
									className="size-full bg-transparent"
									imgClassName="object-contain object-center"
									fallback={<Building2 className="size-7" strokeWidth={1.5} />}
								/>
							) : (
								<Building2 className="size-7" strokeWidth={1.5} />
							)}
						</div>

						<div className="min-w-0 flex-1">
							{onBack && (
								<button
									type="button"
									onClick={onBack}
									className="mb-1 inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 transition-colors hover:text-zinc-200"
								>
									<ArrowLeft className="size-3" />
									<span>{t("infoPage.back")}</span>
								</button>
							)}
							<div className="flex items-center gap-2">
								<h2 className="truncate text-lg font-semibold leading-tight tracking-tight text-white sm:text-xl">
									{displayName}
								</h2>
								{detail?.siteUrl && (
									<a
										href={detail.siteUrl}
										target="_blank"
										rel="noreferrer"
										title={t("infoPage.viewOnAnilist")}
										aria-label={t("infoPage.viewOnAnilist")}
										className="shrink-0 text-zinc-500 transition-colors hover:text-zinc-200"
									>
										<ExternalLink className="size-3.5" />
									</a>
								)}
							</div>

							<div className="mt-1.5 flex items-center gap-3 text-[11.5px] text-zinc-400">
								<span>
									{detail?.isAnimationStudio === false
										? t("infoPage.studio.producer")
										: t("infoPage.studio.animationStudio")}
								</span>
								{favourites !== null && (
									<MetaIconBadge
										label={
											favourites === 1
												? t("infoPage.favourites.one")
												: t("infoPage.favourites.other", {
														count: favourites.toLocaleString(locale),
													})
										}
									>
										<Heart className="size-3.5" aria-hidden="true" />
										<span className="tabular-nums">
											{favourites.toLocaleString(locale)}
										</span>
									</MetaIconBadge>
								)}
							</div>
						</div>
					</div>

					{/* Works Grid with year filter */}
					<div className="no-scrollbar max-h-[54vh] overflow-y-auto">
						{detailQuery.isLoading ? (
							<div className="flex items-center justify-center py-10 text-zinc-500">
								<Loader2 className="size-4 animate-spin" />
							</div>
						) : works.length > 0 ? (
							<FilmographySection
								key={`studio-works-${studio?.id ?? 0}`}
								title={t("infoPage.works")}
								items={works}
								getKey={(work) => work.id}
								getYear={(work) => work.year}
								getSearchText={(work) => work.title}
								renderItem={(work) => (
									<Link
										to="/info/$id"
										params={{ id: String(work.id) }}
										search={{ source: "anilist" as const }}
										onClick={onClose}
										title={work.title}
										className="group block min-w-0"
									>
										<div className="relative aspect-[2/3] w-full overflow-hidden rounded-lg bg-zinc-900">
											{work.cover ? (
												<OptimizedImage
													src={work.cover}
													alt={work.title}
													variant="poster"
													className="absolute inset-0 size-full"
													imgClassName="transition-transform duration-300 group-hover:scale-105"
												/>
											) : null}
										</div>
										<p className="mt-1 line-clamp-1 text-[10.5px] text-zinc-400 transition-colors group-hover:text-zinc-100">
											{work.title}
										</p>
									</Link>
								)}
							/>
						) : (
							<p className="py-6 text-center text-xs text-zinc-500">
								{t("infoPage.studio.noWorks")}
							</p>
						)}
					</div>
				</div>
			</DialogContent>
		</Dialog>
	);
}
