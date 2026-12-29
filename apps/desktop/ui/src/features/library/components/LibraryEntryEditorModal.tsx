import { Heart, Minus, Plus, Star, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { useAnimeDetails } from "@/hooks/useAnimeDetails";
import { resolveClearLogo } from "@/lib/artwork";
import { type TranslationKey, useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type {
	EditableLibraryStatus,
	LibraryAnime,
	PatchLibraryAnimeInput,
} from "@/server/library";
import {
	dateInputToEpochMs,
	epochMsToDateInput,
	getEpisodesWatched,
} from "../utils/library-utils";
import { cacheAnimeLogo, getCachedAnimeLogo } from "../utils/logo-preload";
import { LibraryDatePicker } from "./LibraryDatePicker";

const STATUS_OPTIONS: Array<{
	value: EditableLibraryStatus;
	labelKey: TranslationKey;
}> = [
	{ value: "watching", labelKey: "library.status.watching" },
	{ value: "planned", labelKey: "library.status.planned" },
	{ value: "completed", labelKey: "library.status.completed" },
	{ value: "paused", labelKey: "library.status.paused" },
	{ value: "dropped", labelKey: "library.status.dropped" },
];

const STATUS_LABEL_KEY_BY_VALUE: Record<EditableLibraryStatus, TranslationKey> = {
	watching: "library.status.watching",
	planned: "library.status.planned",
	completed: "library.status.completed",
	paused: "library.status.paused",
	dropped: "library.status.dropped",
};

function normalizeEditableStatus(raw: unknown): EditableLibraryStatus {
	const value = String(raw ?? "").trim().toLowerCase();
	if (value === "planning" || value === "planned") return "planned";
	if (value === "completed") return "completed";
	if (value === "paused") return "paused";
	if (value === "dropped") return "dropped";
	return "watching";
}

interface LibraryEntryEditorModalProps {
	item: LibraryAnime | null;
	isSaving: boolean;
	onClose: () => void;
	onSave: (payload: PatchLibraryAnimeInput) => void;
	onRemove: (item: LibraryAnime) => void;
}

export function LibraryEntryEditorModal({
	item,
	isSaving,
	onClose,
	onSave,
	onRemove,
}: LibraryEntryEditorModalProps) {
	const { t } = useI18n();
	const [status, setStatus] = useState<EditableLibraryStatus>("watching");
	const [episodesWatched, setEpisodesWatched] = useState(0);
	const [score, setScore] = useState("");
	const [rewatchCount, setRewatchCount] = useState(0);
	const [startedAt, setStartedAt] = useState("");
	const [completedAt, setCompletedAt] = useState("");
	const [favorite, setFavorite] = useState(false);
	const [notes, setNotes] = useState("");
	const [logoFailed, setLogoFailed] = useState(false);

	const animeId = item?.anilistId ? String(item.anilistId) : "";
	const cachedLogo = animeId ? getCachedAnimeLogo(animeId) : "";
	const { data: details } = useAnimeDetails(
		animeId,
		"anilist",
		undefined,
		Boolean(animeId),
	);
	const detailsAnime = details?.data;
	const resolvedDetailsLogo =
		detailsAnime &&
		[detailsAnime.id, detailsAnime.ids?.anilist].some(
			(id) => String(id) === animeId,
		)
			? resolveClearLogo(detailsAnime.artwork?.logo, detailsAnime.logo)
			: "";
	const logoUrl = cachedLogo || resolvedDetailsLogo;

	useEffect(() => {
		if (animeId && resolvedDetailsLogo) {
			cacheAnimeLogo(animeId, resolvedDetailsLogo);
		}
	}, [animeId, resolvedDetailsLogo]);

	useEffect(() => {
		if (!item) return;
		setStatus(normalizeEditableStatus(item.status));
		setEpisodesWatched(getEpisodesWatched(item));
		setScore(item.score && item.score > 0 ? String(item.score) : "");
		setRewatchCount(item.rewatchCount ?? 0);
		setStartedAt(epochMsToDateInput(item.startedAt));
		setCompletedAt(epochMsToDateInput(item.completedAt));
		setFavorite(Boolean(item.favorite));
		setNotes(item.notes ?? "");
		setLogoFailed(false);
	}, [item]);

	useEffect(() => {
		if (!item) return;
		const prevBodyOverflow = document.body.style.overflow;
		const prevHtmlOverflow = document.documentElement.style.overflow;
		document.body.style.overflow = "hidden";
		document.documentElement.style.overflow = "hidden";
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") onClose();
		};
		window.addEventListener("keydown", onKeyDown);
		return () => {
			document.body.style.overflow = prevBodyOverflow;
			document.documentElement.style.overflow = prevHtmlOverflow;
			window.removeEventListener("keydown", onKeyDown);
		};
	}, [item, onClose]);

	if (!item || typeof document === "undefined") return null;

	const maxEpisodes =
		item.totalEpisodes && item.totalEpisodes > 0
			? item.totalEpisodes
			: undefined;

	const clampEpisodes = (val: number) => {
		const nonNeg = Math.max(0, Math.round(val));
		return maxEpisodes ? Math.min(maxEpisodes, nonNeg) : nonNeg;
	};

	const handleSubmit = (event: React.FormEvent) => {
		event.preventDefault();
		const parsedScore = Number.parseFloat(score.replace(",", "."));
		const normalizedScore = Number.isFinite(parsedScore)
			? Math.max(0, Math.min(10, Math.round(parsedScore * 10) / 10))
			: 0;
		onSave({
			id: item.anilistId,
			status,
			episodesWatched: clampEpisodes(episodesWatched),
			score: normalizedScore,
			rewatchCount: Math.max(0, Math.round(rewatchCount)),
			startedAt: dateInputToEpochMs(startedAt),
			completedAt: dateInputToEpochMs(completedAt),
			favorite,
			notes,
		});
	};

	return createPortal(
		<div
			className="waluna-library-backdrop fixed inset-0 z-[220] flex items-center justify-center overflow-hidden bg-black/75 px-4 pt-12 pb-6 backdrop-blur-sm"
			onClick={onClose}
			role="dialog"
			aria-modal="true"
			aria-label={t("library.editor.dialogAria", { title: item.title })}
		>
			<form
				onSubmit={handleSubmit}
				onClick={(e) => e.stopPropagation()}
				className="waluna-library-modal flex max-h-[calc(100dvh-5rem)] w-full max-w-lg flex-col rounded-2xl bg-zinc-950 text-zinc-100 shadow-2xl"
			>
				<div className="relative flex min-h-[5.25rem] items-center justify-center px-16 pt-6 pb-3">
					<div className="flex min-w-0 max-w-full items-center justify-center">
						{logoUrl && !logoFailed ? (
							<img
								src={logoUrl}
								alt={item.title}
								decoding="sync"
								onError={() => setLogoFailed(true)}
								className="mx-auto max-h-16 max-w-[300px] w-auto object-contain object-center"
							/>
						) : (
							<h2 className="truncate text-center text-base font-semibold text-zinc-100">
								{item.title}
							</h2>
						)}
					</div>
					<div className="absolute right-4 top-4 flex shrink-0 items-center gap-1">
						<button
							type="button"
							onClick={() => setFavorite((prev) => !prev)}
							className={cn(
								"inline-flex size-8 items-center justify-center rounded-lg transition-colors hover:bg-zinc-800/80 hover:text-white",
								favorite ? "text-white" : "text-zinc-500",
							)}
							aria-label={
								favorite
									? t("library.card.removeFavoriteAria")
									: t("library.editor.markFavoriteAria")
							}
							aria-pressed={favorite}
						>
							<Heart className={cn("size-4", favorite && "fill-current")} />
						</button>
						<button
							type="button"
							onClick={onClose}
							className="inline-flex size-8 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-zinc-800/80 hover:text-white"
							aria-label={t("common.close")}
						>
							<X className="size-4" />
						</button>
					</div>
				</div>

				<div className="space-y-4 overflow-y-auto overscroll-contain px-6 py-3">
					<div className="grid gap-3 sm:grid-cols-2">
						<div className="space-y-1.5">
							<span className="block text-xs font-medium text-zinc-400">
								{t("library.editor.status")}
							</span>
							<Select
								key={item.anilistId}
								value={status}
								onValueChange={(value) =>
									setStatus(normalizeEditableStatus(value))
								}
							>
								<SelectTrigger className="h-9 w-full rounded-lg border-0 bg-zinc-900/80 px-3 text-xs font-medium text-zinc-100 shadow-none transition-colors hover:bg-zinc-800/80 focus-visible:ring-0">
									<SelectValue>{t(STATUS_LABEL_KEY_BY_VALUE[status])}</SelectValue>
								</SelectTrigger>
								<SelectContent
									position="popper"
									className="waluna-library-popover border-0 bg-zinc-950/95 text-zinc-100 shadow-2xl backdrop-blur-md data-[state=open]:animate-none data-[state=closed]:animate-none"
								>
									{STATUS_OPTIONS.map((opt) => (
										<SelectItem
											key={opt.value}
											value={opt.value}
											className="rounded-md text-xs text-zinc-300 focus:bg-zinc-800/80 focus:text-white"
										>
											{t(opt.labelKey)}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>

						<div className="space-y-1.5">
							<span className="block text-xs font-medium text-zinc-400">
								{maxEpisodes
									? t("library.editor.progressMax", { max: maxEpisodes })
									: t("library.editor.progress")}
							</span>
							<div className="flex h-9 items-center gap-1 rounded-lg bg-zinc-900/80 px-1.5 transition-colors focus-within:bg-zinc-900">
								<button
									type="button"
									onClick={() =>
										setEpisodesWatched((prev) => clampEpisodes(prev - 1))
									}
									className="inline-flex size-7 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-white"
									aria-label={t("library.editor.decreaseEpisodeAria")}
								>
									<Minus className="size-3.5" />
								</button>
								<input
									type="number"
									min={0}
									max={maxEpisodes}
									value={episodesWatched}
									onChange={(e) =>
										setEpisodesWatched(
											clampEpisodes(Number(e.target.value) || 0),
										)
									}
									className="w-full bg-transparent text-center text-xs font-semibold tabular-nums text-zinc-100 focus:outline-none"
								/>
								<button
									type="button"
									onClick={() =>
										setEpisodesWatched((prev) => clampEpisodes(prev + 1))
									}
									className="inline-flex size-7 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-white"
									aria-label={t("library.editor.increaseEpisodeAria")}
								>
									<Plus className="size-3.5" />
								</button>
							</div>
						</div>
					</div>

					<div className="grid gap-3 sm:grid-cols-2">
						<label className="space-y-1.5">
							<span className="flex items-center gap-1.5 text-xs font-medium text-zinc-400">
								<Star className="size-3 text-zinc-400" />
								{t("library.editor.score")}
							</span>
							<input
								type="number"
								step="0.1"
								min="0"
								max="10"
								placeholder={t("library.editor.scorePlaceholder")}
								value={score}
								onChange={(e) => setScore(e.target.value)}
								className="h-9 w-full rounded-lg bg-zinc-900/80 px-3 text-xs tabular-nums text-zinc-100 placeholder:text-zinc-500 transition-colors hover:bg-zinc-800/80 focus:bg-zinc-900 focus:outline-none"
							/>
						</label>

						<label className="space-y-1.5">
							<span className="block text-xs font-medium text-zinc-400">
								{t("library.editor.rewatches")}
							</span>
							<input
								type="number"
								min={0}
								value={rewatchCount}
								onChange={(e) =>
									setRewatchCount(Math.max(0, Number(e.target.value) || 0))
								}
								className="h-9 w-full rounded-lg bg-zinc-900/80 px-3 text-xs tabular-nums text-zinc-100 transition-colors hover:bg-zinc-800/80 focus:bg-zinc-900 focus:outline-none"
							/>
						</label>
					</div>

					<div className="grid gap-3 sm:grid-cols-2">
						<div className="space-y-1.5">
							<span className="block text-xs font-medium text-zinc-400">
								{t("library.editor.startedAt")}
							</span>
							<LibraryDatePicker
								value={startedAt}
								onChange={setStartedAt}
								ariaLabel={t("library.editor.startedAtAria")}
							/>
						</div>

						<div className="space-y-1.5">
							<span className="block text-xs font-medium text-zinc-400">
								{t("library.editor.completedAt")}
							</span>
							<LibraryDatePicker
								value={completedAt}
								onChange={setCompletedAt}
								ariaLabel={t("library.editor.completedAtAria")}
							/>
						</div>
					</div>

					<label className="block space-y-1.5">
						<span className="block text-xs font-medium text-zinc-400">
							{t("library.editor.notes")}
						</span>
						<textarea
							rows={3}
							value={notes}
							onChange={(e) => setNotes(e.target.value)}
							placeholder={t("library.editor.notesPlaceholder")}
							className="w-full resize-none rounded-lg bg-zinc-900/80 px-3 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 transition-colors hover:bg-zinc-800/80 focus:bg-zinc-900 focus:outline-none"
						/>
					</label>
				</div>

				<div className="flex items-center justify-between px-6 pt-3 pb-5">
					<button
						type="button"
						onClick={() => {
							onRemove(item);
							onClose();
						}}
						className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-zinc-400 transition-colors hover:bg-zinc-800/80 hover:text-white"
					>
						<Trash2 className="size-3.5" />
						{t("common.remove")}
					</button>

					<div className="flex items-center gap-2">
						<button
							type="button"
							onClick={onClose}
							className="inline-flex h-9 items-center justify-center rounded-lg bg-zinc-900 px-4 text-xs font-semibold text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-white"
						>
							{t("common.cancel")}
						</button>
						<button
							type="submit"
							disabled={isSaving}
							className="inline-flex h-9 items-center justify-center rounded-lg bg-zinc-300 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-50"
						>
							{isSaving ? t("common.saving") : t("common.save")}
						</button>
					</div>
				</div>
			</form>
		</div>,
		document.body,
	);
}
