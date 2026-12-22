import {
	AlertCircle,
	Check,
	Clock,
	ExternalLink,
	Loader2,
	RefreshCw,
	Unlink,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
	useDeleteProfileAnilistSync,
	useProfileAnilistSync,
	useRunProfileAnilistSync,
	useUpsertProfileAnilistSync,
} from "@/hooks/useProfiles";
import { cn } from "@/lib/utils";

const INTERVAL_OPTIONS = [
	{ hours: 6, label: "A cada 6h" },
	{ hours: 12, label: "A cada 12h" },
	{ hours: 24, label: "A cada 24h" },
	{ hours: 72, label: "A cada 3 dias" },
] as const;

export function formatRelativeSyncTime(timestampMs?: number | null): string {
	if (!timestampMs) return "nunca";
	const diffMs = Date.now() - timestampMs;
	if (diffMs < 0) {
		const mins = Math.max(1, Math.round(Math.abs(diffMs) / 60_000));
		if (mins < 60) return `em ${mins}min`;
		const hours = Math.round(mins / 60);
		if (hours < 24) return `em ${hours}h`;
		return `em ${Math.round(hours / 24)}d`;
	}
	const mins = Math.floor(diffMs / 60_000);
	if (mins < 1) return "agora";
	if (mins < 60) return `há ${mins}min`;
	const hours = Math.floor(mins / 60);
	if (hours < 24) return `há ${hours}h`;
	const days = Math.floor(hours / 24);
	return `há ${days}d`;
}

export function formatSyncStatusLabel(status?: string, enabled?: boolean): string {
	switch (status) {
		case "syncing":
			return "Sincronizando...";
		case "rate_limited":
			return "Aguardando limite da API";
		case "error":
			return "Erro na última sincronização";
		default:
			return enabled ? "Sincronização ativa" : "Pausado";
	}
}

export function ProfileAnilistSyncPanel({
	profileId,
}: {
	profileId: string;
}) {
	const syncQuery = useProfileAnilistSync(profileId);
	const upsertSync = useUpsertProfileAnilistSync();
	const runSync = useRunProfileAnilistSync();
	const deleteSync = useDeleteProfileAnilistSync();

	const [usernameInput, setUsernameInput] = useState("");
	const [draftInterval, setDraftInterval] = useState<number>(24);
	const [draftMode, setDraftMode] = useState<"merge" | "overwrite">("merge");
	const [confirmUnlink, setConfirmUnlink] = useState(false);

	const sync = syncQuery.data;

	const handleLink = (e: React.FormEvent) => {
		e.preventDefault();
		const trimmed = usernameInput.trim();
		if (!trimmed) {
			toast.error("Informe um usuário do AniList");
			return;
		}
		upsertSync.mutate(
			{
				profileId,
				username: trimmed,
				enabled: true,
				intervalHours: draftInterval,
				mergeMode: draftMode,
			},
			{
				onSuccess: () => {
					setUsernameInput("");
					toast.success("Conta AniList vinculada");
				},
				onError: (err) =>
					toast.error(
						err instanceof Error ? err.message : "Erro ao vincular AniList",
					),
			},
		);
	};

	const handleSyncNow = () => {
		runSync.mutate(profileId, {
			onSuccess: (res) => {
				if (res.rateLimited) {
					toast.error("Limite do AniList atingido. Aguarde alguns minutos.");
				} else if (!res.ran && res.cooldownRemainingSecs > 0) {
					const mins = Math.ceil(res.cooldownRemainingSecs / 60);
					toast.message(`Aguarde ${mins}min antes de sincronizar novamente`);
				} else if (res.summary) {
					toast.success(
						`Sincronizado: ${res.summary.added} novos · ${res.summary.updated} atualizados`,
					);
				} else {
					toast.success("Sincronização concluída");
				}
			},
			onError: (err) =>
				toast.error(
					err instanceof Error ? err.message : "Erro ao sincronizar AniList",
				),
		});
	};

	const handleUpdateSetting = (patch: {
		enabled?: boolean;
		intervalHours?: number;
		mergeMode?: "merge" | "overwrite";
	}) => {
		if (!sync?.anilistUsername) return;
		upsertSync.mutate(
			{
				profileId,
				username: sync.anilistUsername,
				enabled: patch.enabled ?? sync.enabled,
				intervalHours: patch.intervalHours ?? sync.intervalHours,
				mergeMode:
					patch.mergeMode ??
					(sync.mergeMode === "overwrite" ? "overwrite" : "merge"),
				anilistUserId: sync.anilistUserId,
				anilistAvatarUrl: sync.anilistAvatarUrl,
				anilistSiteUrl: sync.anilistSiteUrl,
			},
			{
				onError: (err) =>
					toast.error(
						err instanceof Error ? err.message : "Falha ao atualizar sincronização",
					),
			},
		);
	};

	if (syncQuery.isLoading) {
		return (
			<div className="flex items-center justify-center py-12 text-xs text-zinc-500">
				<Loader2 className="mr-2 size-4 animate-spin" />
				Carregando sincronização...
			</div>
		);
	}

	if (!sync?.linked) {
		return (
			<div className="mx-auto max-w-xl rounded-2xl bg-zinc-900/40 p-6">
				<h3 className="text-sm font-semibold text-zinc-100">
					Vincular conta do AniList
				</h3>
				<p className="mt-1 text-xs text-zinc-500">
					Mantenha a biblioteca deste perfil atualizada automaticamente com sua
					lista pública do AniList.
				</p>

				<form onSubmit={handleLink} className="mt-5 space-y-4">
					<input
						type="text"
						value={usernameInput}
						onChange={(e) => setUsernameInput(e.target.value)}
						placeholder="Nome de usuário no AniList"
						className="h-10 w-full rounded-lg bg-zinc-900 px-3 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:ring-1 focus:ring-zinc-700"
					/>

					<div className="grid grid-cols-2 gap-3">
						<div className="space-y-1.5">
							<span className="text-[11px] font-medium text-zinc-400">
								Intervalo
							</span>
							<div className="flex flex-wrap gap-1.5">
								{INTERVAL_OPTIONS.map((opt) => (
									<button
										key={opt.hours}
										type="button"
										onClick={() => setDraftInterval(opt.hours)}
										className={cn(
											"h-7 rounded-md px-2.5 text-[11px] font-medium transition-colors",
											draftInterval === opt.hours
												? "bg-zinc-300 text-zinc-950"
												: "bg-zinc-900 text-zinc-400 hover:text-zinc-100",
										)}
									>
										{opt.label.replace("A cada ", "")}
									</button>
								))}
							</div>
						</div>

						<div className="space-y-1.5">
							<span className="text-[11px] font-medium text-zinc-400">
								Modo
							</span>
							<div className="flex gap-1.5">
								{(
									[
										{ id: "merge", label: "Mesclar" },
										{ id: "overwrite", label: "Sobrescrever" },
									] as const
								).map((opt) => (
									<button
										key={opt.id}
										type="button"
										onClick={() => setDraftMode(opt.id)}
										className={cn(
											"h-7 rounded-md px-2.5 text-[11px] font-medium transition-colors",
											draftMode === opt.id
												? "bg-zinc-300 text-zinc-950"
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
						className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-zinc-300 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-50"
					>
						{upsertSync.isPending && (
							<Loader2 className="size-3.5 animate-spin" />
						)}
						<span>Vincular e ativar sincronização</span>
					</button>
				</form>
			</div>
		);
	}

	const isBusy = runSync.isPending || sync.lastStatus === "syncing";

	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-zinc-900/45 p-5">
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
						<div className="flex items-center gap-2">
							<span className="truncate text-sm font-semibold text-zinc-100">
								{sync.anilistUsername}
							</span>
							{sync.anilistSiteUrl && (
								<a
									href={sync.anilistSiteUrl}
									target="_blank"
									rel="noreferrer"
									className="text-zinc-500 transition hover:text-zinc-200"
									aria-label="Abrir perfil no AniList"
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
										sync.lastStatus === "error" ||
											sync.lastStatus === "rate_limited"
											? "bg-zinc-400"
											: sync.enabled
												? "bg-zinc-200"
												: "bg-zinc-600",
									)}
								/>
								{formatSyncStatusLabel(sync.lastStatus, sync.enabled)}
							</span>
							<span>
								Última: {formatRelativeSyncTime(sync.lastSyncedAt)}
							</span>
							{sync.enabled && sync.nextSyncAt && (
								<span>
									Próxima: {formatRelativeSyncTime(sync.nextSyncAt)}
								</span>
							)}
						</div>
					</div>
				</div>

				<div className="flex flex-wrap items-center gap-2">
					<button
						type="button"
						disabled={isBusy}
						onClick={handleSyncNow}
						className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-zinc-300 px-3.5 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-50"
					>
						<RefreshCw className={cn("size-3.5", isBusy && "animate-spin")} />
						<span>{isBusy ? "Sincronizando..." : "Sincronizar agora"}</span>
					</button>
					{!confirmUnlink ? (
						<button
							type="button"
							onClick={() => setConfirmUnlink(true)}
							className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-zinc-900 px-3 text-xs font-medium text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
						>
							<Unlink className="size-3.5" />
							<span>Desvincular</span>
						</button>
					) : (
						<div className="flex items-center gap-1.5 rounded-lg bg-zinc-900 px-2.5 py-1">
							<span className="text-[11px] text-zinc-300">Desvincular?</span>
							<button
								type="button"
								onClick={() => setConfirmUnlink(false)}
								className="rounded px-2 py-1 text-[11px] text-zinc-400 hover:text-zinc-100"
							>
								Não
							</button>
							<button
								type="button"
								disabled={deleteSync.isPending}
								onClick={() =>
									deleteSync.mutate(profileId, {
										onSuccess: () => {
											setConfirmUnlink(false);
											toast.success("Conta AniList desvinculada");
										},
									})
								}
								className="rounded bg-zinc-300 px-2 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-zinc-200"
							>
								Sim
							</button>
						</div>
					)}
				</div>
			</div>

			{sync.lastError && (
				<div className="flex items-center gap-2 rounded-xl bg-zinc-900/70 px-4 py-3 text-xs text-zinc-300">
					<AlertCircle className="size-4 shrink-0 text-zinc-400" />
					<span>{sync.lastError}</span>
				</div>
			)}

			<div className="grid gap-3 md:grid-cols-3">
				<div className="flex items-center justify-between rounded-xl bg-zinc-900/45 px-4 py-3.5">
					<div>
						<p className="text-xs font-semibold text-zinc-100">
							Sincronização automática
						</p>
						<p className="text-[11px] text-zinc-500">
							Respeita o limite da API
						</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={sync.enabled}
						disabled={upsertSync.isPending}
						onClick={() => handleUpdateSetting({ enabled: !sync.enabled })}
						className={cn(
							"relative inline-flex h-6 w-10 items-center rounded-full transition-colors",
							sync.enabled ? "bg-zinc-300" : "bg-zinc-800",
						)}
					>
						<span
							className={cn(
								"inline-block size-4 rounded-full transition-transform",
								sync.enabled
									? "translate-x-5 bg-zinc-950"
									: "translate-x-1 bg-zinc-400",
							)}
						/>
					</button>
				</div>

				<div className="rounded-xl bg-zinc-900/45 px-4 py-3">
					<p className="mb-2 text-[11px] font-semibold text-zinc-400">
						Intervalo
					</p>
					<div className="flex flex-wrap gap-1">
						{INTERVAL_OPTIONS.map((opt) => (
							<button
								key={opt.hours}
								type="button"
								disabled={upsertSync.isPending}
								onClick={() => handleUpdateSetting({ intervalHours: opt.hours })}
								className={cn(
									"h-7 rounded-md px-2 text-[11px] font-medium transition-colors",
									sync.intervalHours === opt.hours
										? "bg-zinc-300 text-zinc-950"
										: "bg-zinc-900 text-zinc-400 hover:text-zinc-100",
								)}
							>
								{opt.label.replace("A cada ", "")}
							</button>
						))}
					</div>
				</div>

				<div className="rounded-xl bg-zinc-900/45 px-4 py-3">
					<p className="mb-2 text-[11px] font-semibold text-zinc-400">Modo</p>
					<div className="flex gap-1.5">
						{(
							[
								{ id: "merge", label: "Mesclar" },
								{ id: "overwrite", label: "Sobrescrever" },
							] as const
						).map((opt) => (
							<button
								key={opt.id}
								type="button"
								disabled={upsertSync.isPending}
								onClick={() => handleUpdateSetting({ mergeMode: opt.id })}
								className={cn(
									"h-7 flex-1 rounded-md px-2 text-[11px] font-medium transition-colors",
									sync.mergeMode === opt.id
										? "bg-zinc-300 text-zinc-950"
										: "bg-zinc-900 text-zinc-400 hover:text-zinc-100",
								)}
							>
								{opt.label}
							</button>
						))}
					</div>
				</div>
			</div>

			{sync.logs.length > 0 && (
				<div className="rounded-2xl bg-zinc-900/35 p-4">
					<h4 className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-zinc-300">
						<Clock className="size-3.5 text-zinc-500" />
						Histórico recente
					</h4>
					<div className="space-y-1.5">
						{sync.logs.slice(0, 8).map((log) => (
							<div
								key={log.id}
								className="flex items-center justify-between gap-3 rounded-lg bg-zinc-950/60 px-3 py-2 text-[11px]"
							>
								<div className="flex min-w-0 items-center gap-2">
									{log.status === "ok" ? (
										<Check className="size-3.5 shrink-0 text-zinc-300" />
									) : (
										<AlertCircle className="size-3.5 shrink-0 text-zinc-500" />
									)}
									<span className="truncate text-zinc-200">
										{log.status === "ok"
											? `${log.added} novos · ${log.updated} atualizados (${log.total} total)`
											: log.error || log.status}
									</span>
								</div>
								<span className="shrink-0 tabular-nums text-zinc-500">
									{formatRelativeSyncTime(log.syncedAt)}
								</span>
							</div>
						))}
					</div>
				</div>
			)}
		</div>
	);
}
