import { useQueryClient } from "@tanstack/react-query";
import {
	AlertTriangle,
	AppWindow,
	CheckCircle2,
	ChevronDown,
	ChevronUp,
	ExternalLink,
	KeyRound,
	Loader2,
	LogOut,
	RefreshCw,
	ShieldCheck,
	UserRoundCheck,
	X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
	useCaptureSourceBrowserAuth,
	useRemoveSourceSession,
	useSaveSourceSession,
	useSourceAuthStatuses,
	useTestSourceAuth,
} from "@/hooks/useSources";
import {
	clearDesktopSourceAuthCookies,
	closeDesktopSourceAuthWindow,
	focusDesktopSourceAuthWindow,
	formatAuthProviderLabel,
	formatRelativeTimePt,
	groupAuthSources,
	isDiscordSourceAuth,
	type SourceAuthGroup,
	startSourceConnect,
	subscribeSourceAuthEvents,
} from "@/lib/source-auth-client";
import { cn } from "@/lib/utils";
import type { SourceAuthStatus } from "@/server/sources";
import { isDesktopRuntime } from "@/server/utils";

interface PendingConnection {
	sourceId: string;
	mode: "desktop-window" | "external-browser" | "mobile";
	message: string;
}

export function SourceAuthManager() {
	const queryClient = useQueryClient();
	const { data, isLoading, isFetching, refetch } = useSourceAuthStatuses();
	const saveSession = useSaveSourceSession();
	const removeSession = useRemoveSourceSession();
	const testAuth = useTestSourceAuth();
	const captureBrowserAuth = useCaptureSourceBrowserAuth();

	const [startingId, setStartingId] = useState<string | null>(null);
	const [testingId, setTestingId] = useState<string | null>(null);
	const [removingId, setRemovingId] = useState<string | null>(null);
	const [pending, setPending] = useState<PendingConnection | null>(null);
	const [authErrorBySource, setAuthErrorBySource] = useState<
		Record<string, string | null>
	>({});

	const groups = useMemo(
		() => groupAuthSources(data?.data || []),
		[data?.data],
	);
	const connectedCount = useMemo(
		() => groups.filter((group) => group.primary.connected).length,
		[groups],
	);
	const profileId = groups[0]?.primary.profileId || "default";

	useEffect(() => {
		return subscribeSourceAuthEvents((event) => {
			if (!event.sourceId && !event.requestedSourceId) return;
			const matchingGroup = groups.find(
				(g) =>
					g.primary.sourceId === event.sourceId ||
					g.primary.sourceId === event.requestedSourceId ||
					g.sharedSources.some(
						(s) =>
							s.sourceId === event.sourceId ||
							s.sourceId === event.requestedSourceId,
					),
			);
			const targetId = matchingGroup?.primary.sourceId || event.sourceId;

			if (event.ok) {
				setPending((curr) =>
					curr &&
					(curr.sourceId === targetId || curr.sourceId === event.sourceId)
						? null
						: curr,
				);
				setAuthErrorBySource((prev) => ({ ...prev, [targetId]: null }));
				toast.success(
					`${matchingGroup?.primary.sourceName || targetId} conectado`,
				);
				queryClient.invalidateQueries({ queryKey: ["sources"] });
				queryClient.invalidateQueries({ queryKey: ["sources", "auth"] });
				queryClient.invalidateQueries({ queryKey: ["source-episodes"] });
				queryClient.invalidateQueries({ queryKey: ["sources", "candidates"] });
				void refetch();
				return;
			}

			setPending((curr) =>
				curr && (curr.sourceId === targetId || curr.sourceId === event.sourceId)
					? null
					: curr,
			);
			if (event.error) {
				setAuthErrorBySource((prev) => ({
					...prev,
					[targetId]: event.error || "Falha ao autenticar.",
				}));
			}
		});
	}, [groups, queryClient, refetch]);

	useEffect(() => {
		if (!pending || pending.mode === "desktop-window") return;
		const timer = window.setInterval(() => {
			void refetch();
		}, 2000);
		return () => window.clearInterval(timer);
	}, [pending, refetch]);

	useEffect(() => {
		if (!pending) return;
		const matched = groups.find((g) => g.primary.sourceId === pending.sourceId);
		if (matched?.primary.connected && pending.mode !== "desktop-window") {
			setPending(null);
		}
	}, [groups, pending]);

	async function handleConnect(
		status: SourceAuthStatus,
		options?: { switchAccount?: boolean; forceExternalBrowser?: boolean },
	) {
		if (startingId) return;
		setStartingId(status.sourceId);
		setAuthErrorBySource((prev) => ({ ...prev, [status.sourceId]: null }));
		try {
			const started = await startSourceConnect({
				sourceId: status.sourceId,
				sourceName: status.sourceName,
				loginUrl: status.loginUrl,
				switchAccount: options?.switchAccount,
				forceExternalBrowser: options?.forceExternalBrowser,
			});
			setPending({
				sourceId: status.sourceId,
				mode: started.mode,
				message: started.message,
			});
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			setAuthErrorBySource((prev) => ({ ...prev, [status.sourceId]: message }));
			toast.error(`${status.sourceName}: ${message}`);
		} finally {
			setStartingId(null);
		}
	}

	async function handleCancelPending(sourceId: string) {
		setPending((curr) => (curr?.sourceId === sourceId ? null : curr));
		await closeDesktopSourceAuthWindow().catch(() => {});
	}

	function handleVerifyExternal(status: SourceAuthStatus) {
		setTestingId(status.sourceId);
		captureBrowserAuth.mutate(status.sourceId, {
			onSuccess: () => {
				testAuth.mutate(status.sourceId, {
					onSuccess: () => {
						setPending(null);
						setAuthErrorBySource((prev) => ({
							...prev,
							[status.sourceId]: null,
						}));
						toast.success(`${status.sourceName}: sessão validada`);
						void refetch();
					},
					onError: (err) => {
						const message = err instanceof Error ? err.message : String(err);
						setAuthErrorBySource((prev) => ({
							...prev,
							[status.sourceId]: message,
						}));
						toast.error(`${status.sourceName}: ${message}`);
					},
					onSettled: () => setTestingId(null),
				});
			},
			onError: (err) => {
				const message = err instanceof Error ? err.message : String(err);
				setAuthErrorBySource((prev) => ({
					...prev,
					[status.sourceId]: message,
				}));
				toast.error(`${status.sourceName}: ${message}`);
				setTestingId(null);
			},
		});
	}

	function handleTest(status: SourceAuthStatus) {
		setTestingId(status.sourceId);
		setAuthErrorBySource((prev) => ({ ...prev, [status.sourceId]: null }));
		testAuth.mutate(status.sourceId, {
			onSuccess: () => {
				toast.success(`${status.sourceName}: conexão ativa`);
			},
			onError: (err) => {
				const message = err instanceof Error ? err.message : String(err);
				setAuthErrorBySource((prev) => ({
					...prev,
					[status.sourceId]: message,
				}));
				toast.error(`${status.sourceName}: ${message}`);
			},
			onSettled: () => setTestingId(null),
		});
	}

	function handleDisconnect(status: SourceAuthStatus) {
		setRemovingId(status.sourceId);
		setPending((curr) => (curr?.sourceId === status.sourceId ? null : curr));
		removeSession.mutate(status.sourceId, {
			onSuccess: () => {
				void clearDesktopSourceAuthCookies(status.sourceId).catch(() => {});
				setAuthErrorBySource((prev) => ({
					...prev,
					[status.sourceId]: null,
				}));
				toast.success(`${status.sourceName} desconectada`);
			},
			onError: (err) => {
				toast.error(`${status.sourceName}: ${String(err)}`);
			},
			onSettled: () => setRemovingId(null),
		});
	}

	async function handleSaveManualSession(
		status: SourceAuthStatus,
		rawSession: string,
	) {
		const trimmed = rawSession.trim();
		const isToken = status.authType === "jwt";
		if (!trimmed) {
			toast.error(isToken ? "Cole o token." : "Cole o cookie.");
			return false;
		}
		try {
			await saveSession.mutateAsync({
				sourceId: status.sourceId,
				session: isToken ? { accessToken: trimmed } : { rawCookie: trimmed },
			});
			await testAuth.mutateAsync(status.sourceId);
			setAuthErrorBySource((prev) => ({ ...prev, [status.sourceId]: null }));
			toast.success(`${status.sourceName}: sessão salva`);
			await refetch();
			return true;
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			setAuthErrorBySource((prev) => ({
				...prev,
				[status.sourceId]: message,
			}));
			toast.error(`${status.sourceName}: ${message}`);
			return false;
		}
	}

	if (isLoading) {
		return (
			<div className="space-y-2" aria-busy="true">
				<div className="h-20 animate-pulse rounded-xl bg-white/[0.025]" />
				<div className="h-20 animate-pulse rounded-xl bg-white/[0.025]" />
			</div>
		);
	}

	if (groups.length === 0) {
		return (
			<div className="rounded-xl bg-white/[0.02] px-6 py-14 text-center text-zinc-500">
				<KeyRound className="mx-auto mb-2.5 size-6 text-zinc-600" />
				<p className="text-sm font-medium text-zinc-300">
					Nenhuma source exige autenticação
				</p>
			</div>
		);
	}

	return (
		<div className="space-y-3">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="flex flex-wrap items-center gap-2">
					<span className="rounded-full bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-400">
						Perfil {profileId}
					</span>
					<span
						className={cn(
							"rounded-full px-2.5 py-1 text-[11px] font-semibold tabular-nums",
							connectedCount > 0
								? "bg-emerald-500/15 text-emerald-300"
								: "bg-zinc-900 text-zinc-500",
						)}
					>
						{connectedCount}/{groups.length} conectada
						{connectedCount === 1 ? "" : "s"}
					</span>
				</div>

				<button
					type="button"
					disabled={isFetching}
					onClick={() => void refetch()}
					className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-950 px-3 text-xs font-medium text-zinc-400 transition hover:bg-zinc-800/60 hover:text-zinc-100 disabled:opacity-50"
				>
					<RefreshCw className={cn("size-3.5", isFetching && "animate-spin")} />
					Atualizar
				</button>
			</div>

			<div className="space-y-2">
				{groups.map((group) => (
					<AuthGroupCard
						key={group.primary.sourceId}
						group={group}
						pending={
							pending?.sourceId === group.primary.sourceId ? pending : null
						}
						starting={startingId === group.primary.sourceId}
						testing={testingId === group.primary.sourceId}
						removing={removingId === group.primary.sourceId}
						savingManual={saveSession.isPending}
						error={authErrorBySource[group.primary.sourceId] ?? null}
						onConnect={(opts) => void handleConnect(group.primary, opts)}
						onFocusWindow={() => void focusDesktopSourceAuthWindow()}
						onCancelPending={() =>
							void handleCancelPending(group.primary.sourceId)
						}
						onVerifyExternal={() => handleVerifyExternal(group.primary)}
						onTest={() => handleTest(group.primary)}
						onDisconnect={() => handleDisconnect(group.primary)}
						onSaveManualSession={(rawSession) =>
							handleSaveManualSession(group.primary, rawSession)
						}
					/>
				))}
			</div>
		</div>
	);
}

function AuthGroupCard({
	group,
	pending,
	starting,
	testing,
	removing,
	savingManual,
	error,
	onConnect,
	onFocusWindow,
	onCancelPending,
	onVerifyExternal,
	onTest,
	onDisconnect,
	onSaveManualSession,
}: {
	group: SourceAuthGroup;
	pending: PendingConnection | null;
	starting: boolean;
	testing: boolean;
	removing: boolean;
	savingManual: boolean;
	error: string | null;
	onConnect: (opts?: {
		switchAccount?: boolean;
		forceExternalBrowser?: boolean;
	}) => void;
	onFocusWindow: () => void;
	onCancelPending: () => void;
	onVerifyExternal: () => void;
	onTest: () => void;
	onDisconnect: () => void;
	onSaveManualSession: (rawSession: string) => Promise<boolean>;
}) {
	const [showAdvanced, setShowAdvanced] = useState(false);
	const [manualSession, setManualSession] = useState("");
	const { primary, sharedSources } = group;
	const isDiscord = isDiscordSourceAuth(primary);
	const isToken = primary.authType === "jwt";
	const canOpenLogin = Boolean(primary.loginUrl);
	const providerLabel = formatAuthProviderLabel(primary);
	const isExpired =
		primary.connected &&
		typeof primary.expiresAt === "number" &&
		primary.expiresAt <= Date.now();
	const expiresLabel = formatRelativeTimePt(primary.expiresAt);
	const lastUsedLabel = formatRelativeTimePt(primary.lastSuccessfulRequest);
	const isBusy = starting || testing || removing || savingManual;
	const isDesktop = isDesktopRuntime();

	return (
		<section className="overflow-hidden rounded-xl bg-white/[0.025] transition-colors hover:bg-zinc-900/60">
			<div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
				<div className="min-w-0 flex-1 space-y-1">
					<div className="flex flex-wrap items-center gap-2">
						<span
							className={cn(
								"size-2 shrink-0 rounded-full",
								pending
									? "animate-pulse bg-amber-400"
									: primary.connected
										? "bg-emerald-400"
										: "bg-zinc-600",
							)}
						/>
						<h3 className="truncate text-sm font-semibold text-zinc-100">
							{primary.sourceName}
						</h3>
						<span className="rounded-full bg-zinc-900 px-2 py-0.5 text-[10px] font-semibold text-zinc-400">
							{providerLabel}
						</span>
						<span
							className={cn(
								"inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold",
								pending
									? "bg-amber-500/15 text-amber-300"
									: primary.connected
										? "bg-emerald-500/15 text-emerald-300"
										: "bg-zinc-900 text-zinc-500",
							)}
						>
							{pending ? (
								"Aguardando"
							) : primary.connected ? (
								<>
									<CheckCircle2 className="size-3" />
									Conectado
								</>
							) : (
								"Desconectado"
							)}
						</span>
					</div>

					<div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-zinc-500">
						{sharedSources.length > 0 && (
							<span className="text-zinc-400">
								Inclui {sharedSources.map((s) => s.sourceName).join(", ")}
							</span>
						)}
						{primary.connected && lastUsedLabel && (
							<span>Usado {lastUsedLabel}</span>
						)}
						{primary.connected && expiresLabel && (
							<span className={cn(isExpired && "text-amber-300")}>
								{isExpired ? "Renovação pendente" : `Renova ${expiresLabel}`}
							</span>
						)}
						{primary.renewFailures > 0 && (
							<span className="inline-flex items-center gap-1 text-amber-300">
								<AlertTriangle className="size-3" />
								Falhas ({primary.renewFailures})
							</span>
						)}
						<button
							type="button"
							onClick={() => setShowAdvanced((v) => !v)}
							className="inline-flex items-center gap-1 text-zinc-500 transition hover:text-zinc-200"
						>
							Avançado
							{showAdvanced ? (
								<ChevronUp className="size-3" />
							) : (
								<ChevronDown className="size-3" />
							)}
						</button>
					</div>
				</div>

				<div className="flex shrink-0 flex-wrap items-center gap-1.5">
					{!primary.connected ? (
						!pending ? (
							<button
								type="button"
								disabled={isBusy}
								onClick={() =>
									canOpenLogin ? onConnect() : setShowAdvanced(true)
								}
								className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-300 px-3.5 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-50"
							>
								{starting ? (
									<Loader2 className="size-3.5 animate-spin" />
								) : isDesktop ? (
									<AppWindow className="size-3.5" />
								) : (
									<ExternalLink className="size-3.5" />
								)}
								{!canOpenLogin
									? "Importar"
									: isDiscord
										? "Conectar Discord"
										: "Conectar"}
							</button>
						) : (
							<>
								{pending.mode === "desktop-window" ? (
									<button
										type="button"
										onClick={onFocusWindow}
										className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-300 px-3 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200"
									>
										<AppWindow className="size-3.5" />
										Focar janela
									</button>
								) : (
									<button
										type="button"
										disabled={isBusy}
										onClick={onVerifyExternal}
										className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-300 px-3 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-50"
									>
										{testing ? (
											<Loader2 className="size-3.5 animate-spin" />
										) : (
											<ShieldCheck className="size-3.5" />
										)}
										Verificar
									</button>
								)}
								<button
									type="button"
									onClick={onCancelPending}
									className="inline-flex h-8 items-center gap-1 rounded-lg bg-zinc-950 px-2.5 text-xs font-medium text-zinc-400 transition hover:bg-zinc-800/70 hover:text-zinc-100"
								>
									<X className="size-3.5" />
									Cancelar
								</button>
							</>
						)
					) : (
						<>
							<button
								type="button"
								disabled={isBusy}
								onClick={onTest}
								className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-950 px-2.5 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800/70 hover:text-zinc-100 disabled:opacity-50"
							>
								<RefreshCw
									className={cn("size-3.5", testing && "animate-spin")}
								/>
								Testar
							</button>
							<button
								type="button"
								disabled={isBusy}
								onClick={() =>
									canOpenLogin
										? onConnect({ switchAccount: true })
										: setShowAdvanced(true)
								}
								className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-950 px-2.5 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800/70 hover:text-zinc-100 disabled:opacity-50"
							>
								<UserRoundCheck className="size-3.5" />
								Trocar
							</button>
							<button
								type="button"
								disabled={isBusy}
								onClick={onDisconnect}
								className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-red-500/10 px-2.5 text-xs font-medium text-red-400 transition hover:bg-red-500/20 hover:text-red-300 disabled:opacity-50"
							>
								{removing ? (
									<Loader2 className="size-3.5 animate-spin" />
								) : (
									<LogOut className="size-3.5" />
								)}
								Desconectar
							</button>
						</>
					)}
				</div>
			</div>

			{pending && (
				<div className="flex items-center gap-2 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
					<Loader2 className="size-3.5 shrink-0 animate-spin" />
					<span>{pending.message}</span>
				</div>
			)}

			{error && (
				<div className="bg-red-500/10 px-4 py-2.5 text-xs text-red-300">
					{error}
				</div>
			)}

			{showAdvanced && (
				<div className="space-y-3 bg-zinc-950/60 px-4 py-3.5">
					{isDesktop && canOpenLogin && (
						<div className="flex flex-wrap items-center justify-between gap-2">
							<span className="text-xs text-zinc-500">
								Problemas na janela integrada?
							</span>
							<button
								type="button"
								disabled={isBusy}
								onClick={() => onConnect({ forceExternalBrowser: true })}
								className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-900 px-3 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-50"
							>
								<ExternalLink className="size-3.5" />
								Navegador externo
							</button>
						</div>
					)}

					<form
						onSubmit={async (e) => {
							e.preventDefault();
							const ok = await onSaveManualSession(manualSession);
							if (ok) {
								setManualSession("");
								setShowAdvanced(false);
							}
						}}
						className="flex flex-col gap-2 sm:flex-row"
					>
						<input
							id={`manual-cookie-${primary.sourceId}`}
							type="password"
							value={manualSession}
							onChange={(e) => setManualSession(e.target.value)}
							placeholder={
								isToken ? "Colar token de acesso" : "Colar cookie (nome=valor)"
							}
							aria-label={isToken ? "Token de acesso" : "Cookie de sessão"}
							className="h-9 flex-1 rounded-lg bg-zinc-900/80 px-3 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:bg-zinc-900 focus:outline-none"
						/>
						<button
							type="submit"
							disabled={isBusy || !manualSession.trim()}
							className="inline-flex h-9 items-center justify-center rounded-lg bg-zinc-800 px-3.5 text-xs font-semibold text-zinc-100 transition hover:bg-zinc-700 disabled:opacity-50"
						>
							{savingManual ? (
								<Loader2 className="size-3.5 animate-spin" />
							) : (
								"Salvar e testar"
							)}
						</button>
					</form>
				</div>
			)}
		</section>
	);
}
