import {
	AlertTriangle,
	ArrowUp,
	Check,
	Loader2,
	SlidersHorizontal,
	X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import {
	useProfileAnilistConflicts,
	useResolveProfileAnilistConflicts,
} from "@/hooks/useProfiles";
import {
	t as translate,
	type TranslationKey,
	type UiLocale,
	useI18n,
} from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type {
	AnilistConflictItem,
	ConflictResolutionKind,
} from "@/server/profiles";

const STATUS_LABEL_KEYS: Record<string, TranslationKey> = {
	WATCHING: "profileAnilist.status.watching",
	PLANNING: "profileAnilist.status.planning",
	COMPLETED: "profileAnilist.status.completed",
	PAUSED: "profileAnilist.status.paused",
	DROPPED: "profileAnilist.status.dropped",
};

function formatStatus(status: string, locale: UiLocale): string {
	const key = STATUS_LABEL_KEYS[status.toUpperCase()];
	return key ? translate(key, undefined, locale) : status;
}

function formatDateTime(ts: number, locale: UiLocale): string {
	if (!ts) return "—";
	try {
		return new Date(ts).toLocaleString(locale, {
			day: "2-digit",
			month: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
		});
	} catch {
		return "—";
	}
}

type CustomDraft = {
	status?: "local" | "remote";
	progress?: "local" | "remote";
	score?: "local" | "remote";
};

export function ProfileAnilistConflictsModal({
	profileId,
	open,
	onClose,
}: {
	profileId: string;
	open: boolean;
	onClose: () => void;
}) {
	const { t } = useI18n();
	const conflictsQuery = useProfileAnilistConflicts(profileId, open);
	const resolveMutation = useResolveProfileAnilistConflicts();
	const [customDrafts, setCustomDrafts] = useState<Record<number, CustomDraft>>(
		{},
	);

	useEffect(() => {
		if (!open) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") {
				e.stopPropagation();
				onClose();
			}
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [open, onClose]);

	if (!open || typeof document === "undefined") return null;

	const conflicts = conflictsQuery.data ?? [];

	const resolveMany = (
		conflictIds: number[],
		resolution: ConflictResolutionKind,
		customPayload?: { status?: string; progress?: number; score?: number },
	) => {
		if (conflictIds.length === 0) return;
		resolveMutation.mutate(
			{ profileId, conflictIds, resolution, customPayload },
			{
				onSuccess: (res) => {
					toast.success(
						res.resolved === 1
							? t("profileAnilist.conflictResolvedOne")
							: t("profileAnilist.conflictResolvedMany", {
									count: res.resolved,
								}),
					);
					if (res.status.pendingConflictCount === 0) {
						onClose();
					}
				},
				onError: (err) =>
					toast.error(
						err instanceof Error
							? err.message
							: t("profileAnilist.resolveConflictError"),
					),
			},
		);
	};

	const pickField = (
		conflictId: number,
		field: "status" | "progress" | "score",
		side: "local" | "remote",
	) => {
		setCustomDrafts((prev) => ({
			...prev,
			[conflictId]: {
				...prev[conflictId],
				[field]: side,
			},
		}));
	};

	const applyCustom = (item: AnilistConflictItem) => {
		const draft = customDrafts[item.id] ?? {};
		const status =
			draft.status === "remote" ? item.remote.status : item.local.status;
		const progress =
			draft.progress === "remote" ? item.remote.progress : item.local.progress;
		const score =
			draft.score === "remote" ? item.remote.score : item.local.score;
		resolveMany([item.id], "custom", { status, progress, score });
	};

	const allIds = conflicts.map((c) => c.id);

	return createPortal(
		<div
			role="dialog"
			aria-modal="true"
			aria-label={t("profileAnilist.conflictsModalAria")}
			onClick={onClose}
			className="waluna-library-backdrop fixed inset-0 z-[260] flex items-center justify-center bg-black/80 px-4 py-8 backdrop-blur-sm"
		>
			<section
				onClick={(e) => e.stopPropagation()}
				className="waluna-library-modal flex max-h-[calc(100dvh-5rem)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-[#0e0e11] text-zinc-100 shadow-2xl ring-1 ring-white/[0.08]"
			>
				{/* Header */}
				<div className="flex items-center justify-between border-b border-white/[0.06] px-6 py-4">
					<div className="flex items-center gap-2.5">
						<AlertTriangle className="size-4 text-amber-400" />
						<h2 className="text-sm font-semibold text-zinc-100">
							{t("profileAnilist.resolveConflicts")}
						</h2>
						<span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium tabular-nums text-amber-300">
							{conflicts.length}
						</span>
					</div>
					<button
						type="button"
						onClick={onClose}
						aria-label={t("common.close")}
						className="flex size-8 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-white/[0.06] hover:text-zinc-100"
					>
						<X className="size-4" />
					</button>
				</div>

				{/* Batch Actions */}
				{conflicts.length > 1 && (
					<div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.05] bg-white/[0.02] px-6 py-3">
						<span className="text-[11px] text-zinc-400">
							{t("profileAnilist.batchActions", { count: conflicts.length })}
						</span>
						<div className="flex flex-wrap items-center gap-1.5">
							<button
								type="button"
								disabled={resolveMutation.isPending}
								onClick={() => resolveMany(allIds, "keep_waluna")}
								className="h-7 rounded-lg bg-white/[0.06] px-2.5 text-[11px] font-medium text-zinc-200 transition hover:bg-white/[0.1] disabled:opacity-40"
							>
								{t("profileAnilist.keepAllWaluna")}
							</button>
							<button
								type="button"
								disabled={resolveMutation.isPending}
								onClick={() => resolveMany(allIds, "keep_anilist")}
								className="h-7 rounded-lg bg-white/[0.06] px-2.5 text-[11px] font-medium text-zinc-200 transition hover:bg-white/[0.1] disabled:opacity-40"
							>
								{t("profileAnilist.keepAllAnilist")}
							</button>
							<button
								type="button"
								disabled={resolveMutation.isPending}
								onClick={() => resolveMany(allIds, "merge_highest")}
								className="h-7 rounded-lg bg-zinc-200 px-2.5 text-[11px] font-semibold text-zinc-950 transition hover:bg-zinc-100 disabled:opacity-40"
							>
								{t("profileAnilist.mergeHighestAll")}
							</button>
						</div>
					</div>
				)}

				{/* Conflict List */}
				<div className="profile-scrollbar flex-1 space-y-3 overflow-y-auto px-6 py-4">
					{conflictsQuery.isLoading ? (
						<div className="flex items-center justify-center gap-2 py-16 text-xs text-zinc-500">
							<Loader2 className="size-4 animate-spin" />
							<span>{t("profileAnilist.loadingConflicts")}</span>
						</div>
					) : conflicts.length === 0 ? (
						<div className="flex flex-col items-center justify-center py-16 text-center">
							<Check className="mb-2 size-6 text-zinc-400" />
							<p className="text-xs font-medium text-zinc-300">
								{t("profileAnilist.noPendingConflicts")}
							</p>
						</div>
					) : (
						conflicts.map((item) => {
							const draft = customDrafts[item.id];
							const hasCustom = Boolean(
								draft &&
									(draft.status || draft.progress || draft.score),
							);
							const diffSet = new Set(item.diffFields);

							return (
								<div
									key={item.id}
									className="rounded-xl bg-[#131317] p-4 ring-1 ring-white/[0.05]"
								>
									<div className="flex items-center gap-3">
										{item.coverUrl ? (
											<img
												src={item.coverUrl}
												alt=""
												className="h-12 w-9 shrink-0 rounded-md bg-zinc-900 object-cover"
											/>
										) : (
											<div className="h-12 w-9 shrink-0 rounded-md bg-zinc-900" />
										)}
										<div className="min-w-0 flex-1">
											<p className="truncate text-xs font-semibold text-zinc-100">
												{item.animeTitle}
											</p>
											<p className="mt-0.5 text-[11px] text-zinc-500">
												{t("profileAnilist.conflictCustomHint")}
											</p>
										</div>
									</div>

									{/* Side-by-side comparison */}
									<div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
										<SideColumn
											title="Waluna"
											side="local"
											snapshot={item.local}
											diffSet={diffSet}
											draft={draft}
											onPick={(field) => pickField(item.id, field, "local")}
										/>
										<SideColumn
											title="AniList"
											side="remote"
											snapshot={item.remote}
											diffSet={diffSet}
											draft={draft}
											onPick={(field) => pickField(item.id, field, "remote")}
										/>
									</div>

									{/* Per-item resolution buttons */}
									<div className="mt-3 flex flex-wrap items-center justify-end gap-1.5">
										{hasCustom && (
											<button
												type="button"
												disabled={resolveMutation.isPending}
												onClick={() => applyCustom(item)}
												className="mr-auto inline-flex h-8 items-center gap-1.5 rounded-lg bg-amber-400/90 px-3 text-[11px] font-semibold text-zinc-950 transition hover:bg-amber-300 disabled:opacity-40"
											>
												<SlidersHorizontal className="size-3" />
												<span>{t("profileAnilist.applyMerge")}</span>
											</button>
										)}
										<button
											type="button"
											disabled={resolveMutation.isPending}
											onClick={() => resolveMany([item.id], "keep_waluna")}
											className="h-8 rounded-lg bg-white/[0.05] px-3 text-[11px] font-medium text-zinc-200 transition hover:bg-white/[0.1] disabled:opacity-40"
										>
											{t("profileAnilist.keepWaluna")}
										</button>
										<button
											type="button"
											disabled={resolveMutation.isPending}
											onClick={() => resolveMany([item.id], "keep_anilist")}
											className="h-8 rounded-lg bg-white/[0.05] px-3 text-[11px] font-medium text-zinc-200 transition hover:bg-white/[0.1] disabled:opacity-40"
										>
											{t("profileAnilist.keepAnilist")}
										</button>
										<button
											type="button"
											disabled={resolveMutation.isPending}
											onClick={() => resolveMany([item.id], "merge_highest")}
											className="inline-flex h-8 items-center gap-1 rounded-lg bg-zinc-200 px-3 text-[11px] font-semibold text-zinc-950 transition hover:bg-zinc-100 disabled:opacity-40"
										>
											<ArrowUp className="size-3" />
											<span>{t("profileAnilist.mergeHighest")}</span>
										</button>
									</div>
								</div>
							);
						})
					)}
				</div>
			</section>
		</div>,
		document.body,
	);
}

function SideColumn({
	title,
	side,
	snapshot,
	diffSet,
	draft,
	onPick,
}: {
	title: string;
	side: "local" | "remote";
	snapshot: AnilistConflictItem["local"];
	diffSet: Set<string>;
	draft?: CustomDraft;
	onPick: (field: "status" | "progress" | "score") => void;
}) {
	const { t, locale } = useI18n();
	const fields: Array<{
		key: "status" | "progress" | "score";
		label: string;
		value: string;
	}> = [
		{
			key: "status",
			label: t("profileAnilist.fieldStatus"),
			value: formatStatus(snapshot.status, locale),
		},
		{
			key: "progress",
			label: t("profileAnilist.fieldProgress"),
			value: t("profileAnilist.progressEp", { count: snapshot.progress }),
		},
		{
			key: "score",
			label: t("profileAnilist.fieldScore"),
			value: snapshot.score > 0 ? snapshot.score.toFixed(1) : "—",
		},
	];

	return (
		<div className="rounded-lg bg-zinc-950/75 p-3">
			<div className="mb-2 flex items-center justify-between">
				<span className="text-[11px] font-semibold text-zinc-200">{title}</span>
				<span className="font-mono text-[10px] tabular-nums text-zinc-500">
					{formatDateTime(snapshot.updatedAt, locale)}
				</span>
			</div>
			<div className="space-y-1.5">
				{fields.map((f) => {
					const diverges = diffSet.has(f.key);
					const chosen = draft?.[f.key] === side;
					return (
						<button
							key={f.key}
							type="button"
							disabled={!diverges}
							onClick={() => onPick(f.key)}
							className={cn(
								"flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-[11px] transition-colors",
								diverges
									? chosen
										? "bg-amber-400/25 text-amber-100 ring-1 ring-amber-400/60"
										: "cursor-pointer bg-amber-500/10 text-amber-200 ring-1 ring-amber-400/20 hover:bg-amber-500/20"
									: "cursor-default bg-white/[0.02] text-zinc-400",
							)}
						>
							<span className="text-zinc-400">{f.label}</span>
							<span className="font-medium tabular-nums">{f.value}</span>
						</button>
					);
				})}
			</div>
		</div>
	);
}
