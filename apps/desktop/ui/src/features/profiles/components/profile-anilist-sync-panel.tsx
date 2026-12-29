import { useQueryClient } from "@tanstack/react-query";
import {
	AlertCircle,
	AlertTriangle,
	ArrowDown,
	ArrowLeftRight,
	ArrowUp,
	Check,
	Clock,
	ExternalLink,
	KeyRound,
	Loader2,
	LogIn,
	PauseCircle,
	RefreshCw,
	Unlink,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
	profileKeys,
	useConnectProfileAnilistAuth,
	useDeleteProfileAnilistSync,
	useDisconnectProfileAnilistAuth,
	useProfileAnilistSync,
	useRunProfileAnilistSync,
	useUpsertProfileAnilistSync,
} from "@/hooks/useProfiles";
import {
	getUiLocale,
	t as translate,
	type TranslationKey,
	type UiLocale,
	useI18n,
} from "@/lib/i18n";
import { isDesktopRuntime } from "@/server/utils";
import { cn } from "@/lib/utils";
import type {
	AnilistConflictPolicy,
	AnilistSyncDirection,
} from "@/server/profiles";
import { ProfileAnilistConflictsModal } from "./profile-anilist-conflicts-modal";

const INTERVAL_OPTIONS = [
	{ minutes: 15, label: "15m" },
	{ minutes: 30, label: "30m" },
	{ minutes: 60, label: "1h" },
	{ minutes: 360, label: "6h" },
] as const;

export const DIRECTION_OPTIONS: Array<{
	id: AnilistSyncDirection;
	labelKey: TranslationKey;
	shortSymbol: string;
	requiresAuth: boolean;
}> = [
	{
		id: "none",
		labelKey: "profileAnilist.dir.none",
		shortSymbol: "—",
		requiresAuth: false,
	},
	{
		id: "pull",
		labelKey: "profileAnilist.dir.pull",
		shortSymbol: "↓",
		requiresAuth: false,
	},
	{
		id: "push",
		labelKey: "profileAnilist.dir.push",
		shortSymbol: "↑",
		requiresAuth: true,
	},
	{
		id: "both",
		labelKey: "profileAnilist.dir.both",
		shortSymbol: "⇄",
		requiresAuth: true,
	},
];

export const CONFLICT_POLICY_OPTIONS: Array<{
	id: AnilistConflictPolicy;
	labelKey: TranslationKey;
}> = [
	{ id: "ask", labelKey: "profileAnilist.policy.ask" },
	{ id: "newest_wins", labelKey: "profileAnilist.policy.newest_wins" },
	{
		id: "highest_progress",
		labelKey: "profileAnilist.policy.highest_progress",
	},
	{ id: "waluna_wins", labelKey: "profileAnilist.policy.waluna_wins" },
	{ id: "anilist_wins", labelKey: "profileAnilist.policy.anilist_wins" },
];

export function directionSymbol(direction?: string): string {
	switch (direction) {
		case "push":
			return "↑";
		case "both":
			return "⇄";
		case "pull":
			return "↓";
		default:
			return "";
	}
}

export function formatRelativeSyncTime(
	timestampMs?: number | null,
	locale: UiLocale = getUiLocale(),
): string {
	if (!timestampMs) return translate("profileAnilist.relNever", undefined, locale);
	const diffMs = Date.now() - timestampMs;
	if (diffMs < 0) {
		const mins = Math.max(1, Math.round(Math.abs(diffMs) / 60_000));
		if (mins < 60) {
			return translate("profileAnilist.relInMins", { count: mins }, locale);
		}
		const hours = Math.round(mins / 60);
		if (hours < 24) {
			return translate("profileAnilist.relInHours", { count: hours }, locale);
		}
		return translate(
			"profileAnilist.relInDays",
			{ count: Math.round(hours / 24) },
			locale,
		);
	}
	const mins = Math.floor(diffMs / 60_000);
	if (mins < 1) {
		return translate("profileAnilist.relJustNow", undefined, locale);
	}
	if (mins < 60) {
		return translate("profileAnilist.relAgoMins", { count: mins }, locale);
	}
	const hours = Math.floor(mins / 60);
	if (hours < 24) {
		return translate("profileAnilist.relAgoHours", { count: hours }, locale);
	}
	const days = Math.floor(hours / 24);
	return translate("profileAnilist.relAgoDays", { count: days }, locale);
}

export function formatSyncStatusLabel(
	status?: string,
	enabled?: boolean,
	direction?: string,
	locale: UiLocale = getUiLocale(),
): string {
	if (direction === "none") {
		return translate("profileAnilist.statusOff", undefined, locale);
	}
	switch (status) {
		case "syncing":
			return translate("profileAnilist.statusSyncing", undefined, locale);
		case "rate_limited":
			return translate("profileAnilist.statusRateLimited", undefined, locale);
		case "auth_expired":
			return translate("profileAnilist.statusAuthExpired", undefined, locale);
		case "error":
			return translate("profileAnilist.statusError", undefined, locale);
		default:
			return enabled
				? translate("profileAnilist.statusActive", undefined, locale)
				: translate("profileAnilist.statusPaused", undefined, locale);
	}
}

interface AnilistAuthCompletePayload {
	profileId: string;
	ok: boolean;
	cancelled: boolean;
	error?: string | null;
}

export function ProfileAnilistSyncPanel({
	profileId,
}: {
	profileId: string;
}) {
	const { t, locale } = useI18n();
	const queryClient = useQueryClient();
	const syncQuery = useProfileAnilistSync(profileId);
	const upsertSync = useUpsertProfileAnilistSync();
	const runSync = useRunProfileAnilistSync();
	const deleteSync = useDeleteProfileAnilistSync();
	const connectAuth = useConnectProfileAnilistAuth();
	const disconnectAuth = useDisconnectProfileAnilistAuth();

	const [usernameInput, setUsernameInput] = useState("");
	const [tokenInput, setTokenInput] = useState("");
	const [showManualToken, setShowManualToken] = useState(false);
	const [showAuthCard, setShowAuthCard] = useState(false);
	const [pendingAuthDirection, setPendingAuthDirection] =
		useState<AnilistSyncDirection | null>(null);
	const [waitingMiniBrowser, setWaitingMiniBrowser] = useState(false);
	const [draftInterval, setDraftInterval] = useState<number>(60);
	const [draftMode, setDraftMode] = useState<"merge" | "overwrite">("merge");
	const [confirmUnlink, setConfirmUnlink] = useState(false);
	const [conflictsOpen, setConflictsOpen] = useState(false);

	const sync = syncQuery.data;

	// Listen for integrated Tauri minibrowser OAuth completion
	useEffect(() => {
		if (!isDesktopRuntime()) return;
		let active = true;
		let unlisten: (() => void) | null = null;

		void import("@tauri-apps/api/event")
			.then(({ listen }) =>
				listen<AnilistAuthCompletePayload>(
					"waluna:anilist-auth-complete",
					(event) => {
						if (!active) return;
						const payload = event.payload;
						if (payload.profileId && payload.profileId !== profileId) return;
						setWaitingMiniBrowser(false);
						if (payload.ok) {
							setShowAuthCard(false);
							setPendingAuthDirection(null);
							void queryClient.invalidateQueries({
								queryKey: profileKeys.anilistSync(profileId),
							});
							toast.success(t("profileAnilist.connectedToast"));
						} else if (payload.error) {
							toast.error(payload.error);
						} else if (payload.cancelled) {
							toast.message(t("profileAnilist.loginCancelled"));
						}
					},
				),
			)
			.then((fn) => {
				if (!active) {
					fn();
					return;
				}
				unlisten = fn;
			})
			.catch(() => undefined);

		return () => {
			active = false;
			unlisten?.();
		};
	}, [profileId, queryClient, t]);

	const launchMiniBrowserAuth = useCallback(
		async (
			authorizeUrl: string,
			targetDirection?: AnilistSyncDirection,
			targetPolicy?: AnilistConflictPolicy,
		) => {
			const dir = targetDirection ?? pendingAuthDirection ?? "both";
			const policy =
				targetPolicy ??
				((sync?.conflictPolicy as AnilistConflictPolicy) || "ask");

			if (isDesktopRuntime()) {
				setWaitingMiniBrowser(true);
				try {
					const { invoke } = await import("@tauri-apps/api/core");
					await invoke("waluna_open_anilist_auth_window", {
						profileId,
						authorizeUrl,
						syncDirection: dir,
						conflictPolicy: policy,
					});
				} catch (err) {
					setWaitingMiniBrowser(false);
					toast.error(
						err instanceof Error
							? err.message
							: t("profileAnilist.openAuthWindowError"),
					);
				}
				return;
			}

			window.open(authorizeUrl, "_blank", "noopener,noreferrer");
		},
		[pendingAuthDirection, profileId, sync?.conflictPolicy, t],
	);

	const handleCancelMiniBrowser = async () => {
		setWaitingMiniBrowser(false);
		if (!isDesktopRuntime()) return;
		try {
			const { invoke } = await import("@tauri-apps/api/core");
			await invoke("waluna_close_anilist_auth_window");
		} catch {
			// Ignore close errors
		}
	};

	const handleLink = (e: React.FormEvent) => {
		e.preventDefault();
		const trimmed = usernameInput.trim();
		if (!trimmed) {
			toast.error(t("profileAnilist.usernameRequired"));
			return;
		}
		upsertSync.mutate(
			{
				profileId,
				username: trimmed,
				enabled: true,
				intervalMinutes: draftInterval,
				mergeMode: draftMode,
				syncDirection: "pull",
			},
			{
				onSuccess: () => {
					setUsernameInput("");
					toast.success(t("profileAnilist.linkedToast"));
				},
				onError: (err) =>
					toast.error(
						err instanceof Error ? err.message : t("profileAnilist.linkError"),
					),
			},
		);
	};

	const handleConnectToken = (e: React.FormEvent) => {
		e.preventDefault();
		const token = tokenInput.trim();
		if (!token) {
			toast.error(t("profileAnilist.tokenRequired"));
			return;
		}
		connectAuth.mutate(
			{
				profileId,
				accessToken: token,
				syncDirection: pendingAuthDirection ?? "both",
			},
			{
				onSuccess: () => {
					setTokenInput("");
					setShowAuthCard(false);
					setShowManualToken(false);
					setPendingAuthDirection(null);
					toast.success(t("profileAnilist.writeConnectedToast"));
				},
				onError: (err) =>
					toast.error(
						err instanceof Error
							? err.message
							: t("profileAnilist.invalidToken"),
					),
			},
		);
	};

	const handleSyncNow = () => {
		runSync.mutate(profileId, {
			onSuccess: (res) => {
				if (res.rateLimited) {
					toast.error(t("profileAnilist.rateLimitedToast"));
				} else if (res.summary) {
					const parts: string[] = [];
					if ((res.summary.pulled ?? 0) > 0) {
						parts.push(
							t("profileAnilist.summaryPulled", {
								count: res.summary.pulled ?? 0,
							}),
						);
					}
					if ((res.summary.pushed ?? 0) > 0) {
						parts.push(
							t("profileAnilist.summaryPushed", {
								count: res.summary.pushed ?? 0,
							}),
						);
					}
					if ((res.summary.conflicts ?? 0) > 0) {
						parts.push(
							res.summary.conflicts === 1
								? t("profileAnilist.summaryConflictsOne")
								: t("profileAnilist.summaryConflictsMany", {
										count: res.summary.conflicts ?? 0,
									}),
						);
					}
					toast.success(
						parts.length > 0
							? t("profileAnilist.syncedSummary", {
									summary: parts.join(" · "),
								})
							: t("profileAnilist.allSynced"),
					);
				} else {
					toast.success(t("profileAnilist.syncComplete"));
				}
			},
			onError: (err) =>
				toast.error(
					err instanceof Error ? err.message : t("profileAnilist.syncError"),
				),
		});
	};

	const handleUpdateSetting = (patch: {
		enabled?: boolean;
		intervalMinutes?: number;
		mergeMode?: "merge" | "overwrite";
		syncDirection?: AnilistSyncDirection;
		conflictPolicy?: AnilistConflictPolicy;
	}) => {
		if (!sync?.anilistUsername) return;
		const nextDirection =
			patch.syncDirection ??
			((sync.syncDirection as AnilistSyncDirection) || "pull");
		if (
			(nextDirection === "push" || nextDirection === "both") &&
			!sync.hasAuthToken
		) {
			setPendingAuthDirection(nextDirection);
			setShowAuthCard(true);
			void launchMiniBrowserAuth(authorizeUrl, nextDirection);
			return;
		}
		upsertSync.mutate(
			{
				profileId,
				username: sync.anilistUsername,
				enabled:
					patch.syncDirection === "none"
						? false
						: (patch.enabled ?? (nextDirection !== "none" ? true : sync.enabled)),
				intervalMinutes:
					patch.intervalMinutes ??
					sync.intervalMinutes ??
					sync.intervalHours * 60,
				mergeMode:
					patch.mergeMode ??
					(sync.mergeMode === "overwrite" ? "overwrite" : "merge"),
				syncDirection: nextDirection,
				conflictPolicy:
					patch.conflictPolicy ??
					((sync.conflictPolicy as AnilistConflictPolicy) || "ask"),
				anilistUserId: sync.anilistUserId,
				anilistAvatarUrl: sync.anilistAvatarUrl,
				anilistSiteUrl: sync.anilistSiteUrl,
			},
			{
				onError: (err) =>
					toast.error(
						err instanceof Error
							? err.message
							: t("profileAnilist.updateError"),
					),
			},
		);
	};

	const callbackUrl =
		sync?.oauthCallbackUrl || "https://anilist.co/api/v2/oauth/pin";
	const authorizeUrl =
		sync?.oauthAuthorizeUrl ||
		"https://anilist.co/api/v2/oauth/authorize?client_id=61075&response_type=token";

	const renderOAuthBlock = (title: string) => (
		<div className="space-y-3 rounded-xl bg-zinc-950/75 p-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-200">
					<KeyRound className="size-3.5 text-zinc-400" />
					{title}
				</span>
				{!waitingMiniBrowser && (
					<button
						type="button"
						onClick={() => setShowManualToken((v) => !v)}
						className="text-[11px] text-zinc-500 transition hover:text-zinc-300"
					>
						{showManualToken
							? t("profileAnilist.backToLogin")
							: t("profileAnilist.pasteManualToken")}
					</button>
				)}
			</div>

			{waitingMiniBrowser ? (
				<div className="flex items-center justify-between gap-3 rounded-lg bg-white/[0.04] px-3.5 py-2.5">
					<div className="flex items-center gap-2 text-xs text-zinc-200">
						<Loader2 className="size-3.5 animate-spin text-zinc-400" />
						<span>{t("profileAnilist.completeLoginWindow")}</span>
					</div>
					<button
						type="button"
						onClick={() => void handleCancelMiniBrowser()}
						className="h-7 rounded-md bg-white/[0.06] px-2.5 text-[11px] font-medium text-zinc-300 transition hover:bg-white/[0.12] hover:text-white"
					>
						{t("common.cancel")}
					</button>
				</div>
			) : showManualToken ? (
				<form onSubmit={handleConnectToken} className="flex gap-2">
					<input
						type="password"
						value={tokenInput}
						onChange={(e) => setTokenInput(e.target.value)}
						placeholder={t("profileAnilist.pasteTokenPlaceholder")}
						className="h-9 flex-1 rounded-lg bg-zinc-900 px-3 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none"
					/>
					<button
						type="submit"
						disabled={connectAuth.isPending || !tokenInput.trim()}
						className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-zinc-200 px-3.5 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-100 disabled:opacity-40"
					>
						{connectAuth.isPending && (
							<Loader2 className="size-3.5 animate-spin" />
						)}
						<span>{t("profileAnilist.connect")}</span>
					</button>
				</form>
			) : (
				<button
					type="button"
					onClick={() => void launchMiniBrowserAuth(authorizeUrl)}
					className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-zinc-200 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-100 active:scale-[0.99]"
				>
					<LogIn className="size-3.5" />
					<span>{t("profileAnilist.signInWithAnilist")}</span>
				</button>
			)}
			<span className="sr-only">{callbackUrl}</span>
		</div>
	);

	if (syncQuery.isLoading) {
		return (
			<div className="flex items-center justify-center py-12 text-xs text-zinc-500">
				<Loader2 className="mr-2 size-4 animate-spin" />
				{t("profileAnilist.loadingSync")}
			</div>
		);
	}

	if (!sync?.linked) {
		return (
			<div className="mx-auto max-w-xl space-y-4 rounded-2xl bg-[#101013] p-6">
				<div>
					<h3 className="text-sm font-semibold text-zinc-100">
						{t("profileAnilist.connectTitle")}
					</h3>
					<p className="mt-1 text-xs text-zinc-500">
						{t("profileAnilist.connectDescription")}
					</p>
				</div>

				{renderOAuthBlock(t("profileAnilist.integratedLoginTitle"))}

				<div className="relative py-1">
					<div className="h-px bg-white/[0.06]" />
					<span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-[#101013] px-2.5 text-[10.5px] text-zinc-500">
						{t("profileAnilist.orPublicUsername")}
					</span>
				</div>

				<form onSubmit={handleLink} className="space-y-3">
					<input
						type="text"
						value={usernameInput}
						onChange={(e) => setUsernameInput(e.target.value)}
						placeholder={t("profileAnilist.usernamePlaceholder")}
						className="h-10 w-full rounded-lg bg-zinc-900 px-3 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:ring-1 focus:ring-zinc-700"
					/>

					<div className="grid grid-cols-2 gap-3">
						<div className="space-y-1.5">
							<span className="text-[11px] font-medium text-zinc-400">
								{t("profileAnilist.interval")}
							</span>
							<div className="flex flex-wrap gap-1.5">
								{INTERVAL_OPTIONS.map((opt) => (
									<button
										key={opt.minutes}
										type="button"
										onClick={() => setDraftInterval(opt.minutes)}
										className={cn(
											"h-7 rounded-md px-2.5 text-[11px] font-medium transition-colors",
											draftInterval === opt.minutes
												? "bg-zinc-200 text-zinc-950"
												: "bg-zinc-900 text-zinc-400 hover:text-zinc-100",
										)}
									>
										{opt.label}
									</button>
								))}
							</div>
						</div>

						<div className="space-y-1.5">
							<span className="text-[11px] font-medium text-zinc-400">
								{t("profileAnilist.importMode")}
							</span>
							<div className="flex gap-1.5">
								{(
									[
										{ id: "merge", label: t("profileAnilist.modeMerge") },
										{
											id: "overwrite",
											label: t("profileAnilist.modeOverwrite"),
										},
									] as const
								).map((opt) => (
									<button
										key={opt.id}
										type="button"
										onClick={() => setDraftMode(opt.id)}
										className={cn(
											"h-7 rounded-md px-2.5 text-[11px] font-medium transition-colors",
											draftMode === opt.id
												? "bg-zinc-200 text-zinc-950"
												: "bg-zinc-900 text-zinc-400 hover:text-zinc-100",
										)}
									>
										{opt.label}
									</button>
								))}
							</div>
						</div>
					</div>

					<button
						type="submit"
						disabled={upsertSync.isPending}
						className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-white/[0.06] text-xs font-semibold text-zinc-100 transition hover:bg-white/[0.11] disabled:opacity-50"
					>
						{upsertSync.isPending && (
							<Loader2 className="size-3.5 animate-spin" />
						)}
						<span>{t("profileAnilist.linkPullOnly")}</span>
					</button>
				</form>
			</div>
		);
	}

	const isBusy = runSync.isPending || sync.lastStatus === "syncing";
	const activeDirection =
		(sync.syncDirection as AnilistSyncDirection) || "pull";
	const activePolicy =
		(sync.conflictPolicy as AnilistConflictPolicy) || "ask";
	const isAuthExpired = sync.lastStatus === "auth_expired";

	return (
		<div className="space-y-4">
			{/* Pending Conflicts Alert Banner */}
			{sync.pendingConflictCount > 0 && (
				<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-500/10 px-4 py-3 ring-1 ring-amber-400/25">
					<div className="flex items-center gap-2.5 text-xs text-amber-200">
						<AlertTriangle className="size-4 shrink-0 text-amber-400" />
						<span>
							<strong className="font-semibold tabular-nums">
								{sync.pendingConflictCount}
							</strong>{" "}
							{sync.pendingConflictCount === 1
								? t("profileAnilist.pendingConflictOneWord")
								: t("profileAnilist.pendingConflictManyWord")}
						</span>
					</div>
					<button
						type="button"
						onClick={() => setConflictsOpen(true)}
						className="h-8 rounded-lg bg-amber-400/90 px-3 text-[11px] font-semibold text-zinc-950 transition hover:bg-amber-300"
					>
						{t("profileAnilist.resolveConflicts")}
					</button>
				</div>
			)}

			{/* Auth Expired Alert */}
			{isAuthExpired && (
				<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-500/10 px-4 py-3 ring-1 ring-amber-400/25">
					<div className="flex items-center gap-2 text-xs text-amber-200">
						<AlertCircle className="size-4 shrink-0 text-amber-400" />
						<span>{t("profileAnilist.sessionExpiredNotice")}</span>
					</div>
					<button
						type="button"
						onClick={() => {
							setShowAuthCard(true);
							if (sync.oauthAuthorizeUrl) {
								void launchMiniBrowserAuth(sync.oauthAuthorizeUrl);
							}
						}}
						className="h-8 rounded-lg bg-zinc-200 px-3 text-[11px] font-semibold text-zinc-950 transition hover:bg-zinc-100"
					>
						{t("profileAnilist.reconnect")}
					</button>
				</div>
			)}

			{/* Account Header + Sync Now */}
			<div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-[#101013] p-5">
				<div className="flex min-w-0 items-center gap-3.5">
					{sync.anilistAvatarUrl ? (
						<img
							src={sync.anilistAvatarUrl}
							alt={sync.anilistUsername || "AniList"}
							className="size-12 shrink-0 rounded-full bg-zinc-900 object-cover"
						/>
					) : (
						<div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-sm font-semibold text-zinc-200">
							{(sync.anilistUsername || "A").slice(0, 1).toUpperCase()}
						</div>
					)}
					<div className="min-w-0">
						<div className="flex flex-wrap items-center gap-2">
							<span className="truncate text-sm font-semibold text-zinc-100">
								{sync.anilistUsername}
							</span>
							{directionSymbol(activeDirection) && (
								<span className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-zinc-200">
									{directionSymbol(activeDirection)}
								</span>
							)}
							{sync.hasAuthToken && !isAuthExpired && (
								<span className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-medium text-zinc-300">
									<Check className="size-2.5 text-zinc-200" />
									{t("profileAnilist.writeEnabledBadge")}
								</span>
							)}
							{sync.anilistSiteUrl && (
								<a
									href={sync.anilistSiteUrl}
									target="_blank"
									rel="noreferrer"
									className="text-zinc-500 transition hover:text-zinc-200"
									aria-label={t("profileAnilist.openAnilistProfileAria")}
								>
									<ExternalLink className="size-3.5" />
								</a>
							)}
						</div>
						<div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-400">
							<span className="inline-flex items-center gap-1.5">
								<span
									className={cn(
										"size-1.5 rounded-full",
										isAuthExpired
											? "bg-amber-400"
											: sync.lastStatus === "error" ||
												  sync.lastStatus === "rate_limited"
												? "bg-zinc-400"
												: activeDirection !== "none" && sync.enabled
													? "bg-zinc-200"
													: "bg-zinc-600",
									)}
								/>
								{formatSyncStatusLabel(
									sync.lastStatus,
									sync.enabled,
									activeDirection,
									locale,
								)}
							</span>
							<span className="inline-flex items-center gap-1 text-zinc-500">
								<Clock className="size-3" />
								{t("profileAnilist.lastSync", {
									time: formatRelativeSyncTime(sync.lastSyncedAt, locale),
								})}
							</span>
						</div>
					</div>
				</div>

				<div className="flex items-center gap-2">
					<button
						type="button"
						disabled={isBusy || activeDirection === "none"}
						onClick={handleSyncNow}
						className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-zinc-200 px-3.5 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-100 disabled:opacity-40"
					>
						<RefreshCw className={cn("size-3.5", isBusy && "animate-spin")} />
						<span>{t("profileAnilist.syncNow")}</span>
					</button>
					{!confirmUnlink ? (
						<button
							type="button"
							onClick={() => setConfirmUnlink(true)}
							title={t("profileAnilist.unlinkAnilist")}
							aria-label={t("profileAnilist.unlinkAnilist")}
							className="inline-flex size-9 items-center justify-center rounded-lg bg-white/[0.04] text-zinc-400 transition hover:bg-white/[0.08] hover:text-zinc-100"
						>
							<Unlink className="size-3.5" />
						</button>
					) : (
						<button
							type="button"
							disabled={deleteSync.isPending}
							onClick={() =>
								deleteSync.mutate(profileId, {
									onSuccess: () => {
										setConfirmUnlink(false);
										toast.success(t("profileAnilist.unlinkedToast"));
									},
								})
							}
							className="h-9 rounded-lg bg-white/[0.08] px-3 text-xs font-semibold text-zinc-100 transition hover:bg-white/[0.14]"
						>
							{t("common.confirm")}
						</button>
					)}
				</div>
			</div>

			{/* Direction Selector (4 modes: none / pull / push / both) */}
			<div className="space-y-3 rounded-2xl bg-[#101013] p-5">
				<div className="space-y-2">
					<span className="text-[11px] font-medium text-zinc-400">
						{t("profileAnilist.syncDirection")}
					</span>
					<div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
						{DIRECTION_OPTIONS.map((opt) => {
							const active = activeDirection === opt.id;
							const Icon =
								opt.id === "none"
									? PauseCircle
									: opt.id === "pull"
										? ArrowDown
										: opt.id === "push"
											? ArrowUp
											: ArrowLeftRight;
							return (
								<button
									key={opt.id}
									type="button"
									disabled={upsertSync.isPending}
									onClick={() =>
										handleUpdateSetting({ syncDirection: opt.id })
									}
									className={cn(
										"flex flex-col items-center justify-center gap-1 rounded-xl px-3 py-2.5 text-center transition-colors",
										active
											? "bg-zinc-200 text-zinc-950"
											: "bg-white/[0.03] text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100",
									)}
								>
									<Icon className="size-3.5" />
									<span className="text-[11px] font-semibold leading-tight">
										{t(opt.labelKey)}
									</span>
								</button>
							);
						})}
					</div>
				</div>

				{/* OAuth Minibrowser / Callback Block */}
				{(showAuthCard || !sync.hasAuthToken || isAuthExpired) &&
					renderOAuthBlock(
						sync.hasAuthToken
							? t("profileAnilist.reconnectAccountTitle")
							: t("profileAnilist.connectWriteTitle"),
					)}

				{sync.hasAuthToken && !showAuthCard && !isAuthExpired && (
					<div className="flex items-center justify-center pt-0.5">
						<button
							type="button"
							disabled={disconnectAuth.isPending}
							onClick={() =>
								disconnectAuth.mutate(profileId, {
									onSuccess: () =>
										toast.success(t("profileAnilist.tokenDisconnectedToast")),
									onError: (err) =>
										toast.error(
											err instanceof Error
												? err.message
												: t("profileAnilist.tokenDisconnectError"),
										),
								})
							}
							className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/[0.04] px-3 text-[11px] font-medium text-zinc-400 transition hover:bg-white/[0.08] hover:text-zinc-100 disabled:opacity-50"
						>
							<KeyRound className="size-3.5 text-zinc-400" />
							<span>{t("profileAnilist.disconnectToken")}</span>
						</button>
					</div>
				)}

				{/* Conflict Policy Selector (visible in `both` mode) */}
				{activeDirection === "both" && (
					<div className="space-y-2 pt-1">
						<span className="text-[11px] font-medium text-zinc-400">
							{t("profileAnilist.conflictPolicy")}
						</span>
						<div className="flex flex-wrap gap-1.5">
							{CONFLICT_POLICY_OPTIONS.map((opt) => (
								<button
									key={opt.id}
									type="button"
									disabled={upsertSync.isPending}
									onClick={() =>
										handleUpdateSetting({ conflictPolicy: opt.id })
									}
									className={cn(
										"h-7 rounded-lg px-2.5 text-[11px] font-medium transition-colors",
										activePolicy === opt.id
											? "bg-zinc-200 text-zinc-950"
											: "bg-white/[0.04] text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100",
									)}
								>
									{t(opt.labelKey)}
								</button>
							))}
						</div>
					</div>
				)}

				{/* Interval & Import Mode */}
				{activeDirection !== "none" && (
					<div className="flex flex-wrap items-center justify-between gap-3 pt-1">
						<div className="flex flex-wrap items-center gap-1.5">
							<span className="mr-1 text-[11px] text-zinc-500">
								{t("profileAnilist.interval")}
							</span>
							{INTERVAL_OPTIONS.map((opt) => {
								const currentMinutes =
									sync.intervalMinutes ?? sync.intervalHours * 60;
								return (
									<button
										key={opt.minutes}
										type="button"
										disabled={upsertSync.isPending}
										onClick={() =>
											handleUpdateSetting({ intervalMinutes: opt.minutes })
										}
										className={cn(
											"h-7 rounded-md px-2.5 text-[11px] font-medium transition-colors",
											currentMinutes === opt.minutes
												? "bg-zinc-200 text-zinc-950"
												: "bg-white/[0.04] text-zinc-400 hover:text-zinc-100",
										)}
									>
										{opt.label}
									</button>
								);
							})}
						</div>

						{activeDirection === "pull" && (
							<div className="flex items-center gap-1.5">
								{(
									[
										{ id: "merge", label: t("profileAnilist.modeMerge") },
										{
											id: "overwrite",
											label: t("profileAnilist.modeOverwrite"),
										},
									] as const
								).map((opt) => (
									<button
										key={opt.id}
										type="button"
										disabled={upsertSync.isPending}
										onClick={() =>
											handleUpdateSetting({ mergeMode: opt.id })
										}
										className={cn(
											"h-7 rounded-md px-2.5 text-[11px] font-medium transition-colors",
											sync.mergeMode === opt.id
												? "bg-zinc-200 text-zinc-950"
												: "bg-white/[0.04] text-zinc-400 hover:text-zinc-100",
										)}
									>
										{opt.label}
									</button>
								))}
							</div>
						)}
					</div>
				)}
			</div>

			{/* Telemetry Counters */}
			<div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
				<MetricPill
					label={t("profileAnilist.metricPulled")}
					value={String(sync.lastSummary?.pulled ?? sync.lastSummary?.added ?? 0)}
				/>
				<MetricPill
					label={t("profileAnilist.metricPushed")}
					value={String(sync.lastSummary?.pushed ?? 0)}
				/>
				<MetricPill
					label={t("profileAnilist.metricQueued")}
					value={String(sync.pendingPushCount ?? 0)}
				/>
				<MetricPill
					label={t("profileAnilist.metricConflicts")}
					value={String(sync.pendingConflictCount ?? 0)}
					highlight={sync.pendingConflictCount > 0}
					onClick={
						sync.pendingConflictCount > 0
							? () => setConflictsOpen(true)
							: undefined
					}
				/>
			</div>

			{/* Recent Sync Logs */}
			{sync.logs.length > 0 && (
				<div className="rounded-2xl bg-[#101013] p-4">
					<p className="mb-2.5 text-[11px] font-medium text-zinc-500">
						{t("profileAnilist.recentLogs")}
					</p>
					<div className="space-y-1.5">
						{sync.logs.slice(0, 5).map((log) => (
							<div
								key={log.id}
								className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/[0.02] px-3 py-2 text-[11px] tabular-nums"
							>
								<span className="text-zinc-400">
									{formatRelativeSyncTime(log.syncedAt, locale)}
								</span>
								<span className="text-zinc-300">
									{log.error
										? log.error
										: `↓ ${log.pulled ?? log.added + log.updated} · ↑ ${log.pushed ?? 0}`}
								</span>
							</div>
						))}
					</div>
				</div>
			)}

			<ProfileAnilistConflictsModal
				profileId={profileId}
				open={conflictsOpen}
				onClose={() => setConflictsOpen(false)}
			/>
		</div>
	);
}

function MetricPill({
	label,
	value,
	highlight = false,
	onClick,
}: {
	label: string;
	value: string;
	highlight?: boolean;
	onClick?: () => void;
}) {
	const Comp = onClick ? "button" : "div";
	return (
		<Comp
			type={onClick ? "button" : undefined}
			onClick={onClick}
			className={cn(
				"flex flex-col items-center justify-center rounded-xl px-3.5 py-2.5 text-center transition-colors",
				highlight
					? "bg-amber-500/10 ring-1 ring-amber-400/25 hover:bg-amber-500/15"
					: "bg-[#101013]",
			)}
		>
			<p className="text-[10.5px] text-zinc-500">{label}</p>
			<p
				className={cn(
					"mt-0.5 text-sm font-semibold tabular-nums",
					highlight ? "text-amber-300" : "text-zinc-100",
				)}
			>
				{value}
			</p>
		</Comp>
	);
}
