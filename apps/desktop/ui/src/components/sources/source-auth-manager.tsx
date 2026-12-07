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
import { Button } from "@/components/ui/button";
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
					`${matchingGroup?.primary.sourceName || targetId} conectado com sucesso`,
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
				toast.success(`${status.sourceName}: conexão ativa e validada`);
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
				toast.success(`${status.sourceName} desconectada deste perfil`);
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
			toast.error(isToken ? "Cole o token para continuar." : "Cole o cookie para continuar.");
			return false;
		}
		try {
			await saveSession.mutateAsync({
				sourceId: status.sourceId,
				session: isToken ? { accessToken: trimmed } : { rawCookie: trimmed },
			});
			await testAuth.mutateAsync(status.sourceId);
			setAuthErrorBySource((prev) => ({ ...prev, [status.sourceId]: null }));
			toast.success(`${status.sourceName}: sessão salva e validada`);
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
			<div className="space-y-3" aria-busy="true">
				<div className="h-24 animate-pulse rounded-xl border border-zinc-900 bg-zinc-950" />
				<div className="h-36 animate-pulse rounded-xl border border-zinc-900 bg-zinc-950" />
			</div>
		);
	}

	if (groups.length === 0) {
		return (
			<div className="rounded-xl border border-zinc-900 bg-zinc-950 px-6 py-14 text-center text-zinc-500">
				<KeyRound className="mx-auto mb-3 h-8 w-8 text-zinc-700" />
				<p className="text-sm font-medium text-zinc-300">
					Nenhuma source conectável encontrada
				</p>
				<p className="mt-1 text-xs text-zinc-600">
					Instale ou habilite uma source que exija autenticação para gerenciar a
					sessão aqui.
				</p>
			</div>
		);
	}

	return (
		<div className="sources-reveal space-y-4">
			<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-900 bg-zinc-950 px-5 py-4">
				<div className="space-y-1">
					<div className="flex flex-wrap items-center gap-2.5">
						<h2 className="text-sm font-semibold text-zinc-100">
							Contas conectadas neste perfil
						</h2>
						<span className="rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-0.5 text-[11px] font-medium text-zinc-400">
							Perfil: {profileId}
						</span>
						<span
							className={cn(
								"rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
								connectedCount > 0
									? "border-emerald-500/20 bg-emerald-500/10 text-emerald-300"
									: "border-zinc-800 bg-zinc-900 text-zinc-500",
							)}
						>
							{connectedCount} de {groups.length}{" "}
							{groups.length === 1 ? "ativa" : "ativas"}
						</span>
					</div>
					<p className="text-xs text-zinc-500">
						O login abre integrado no Waluna e renova a sessão automaticamente
						em segundo plano.
					</p>
				</div>

				<Button
					type="button"
					variant="ghost"
					size="sm"
					disabled={isFetching}
					onClick={() => void refetch()}
					className="h-8 rounded-lg border border-zinc-800 bg-zinc-900/70 px-3 text-xs text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100"
				>
					<RefreshCw
						className={cn("h-3.5 w-3.5", isFetching && "animate-spin")}
					/>
					Atualizar
				</Button>
			</div>

			<div className="space-y-3">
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
		<section className="overflow-hidden rounded-xl border border-zinc-900 bg-zinc-950 transition duration-200 hover:border-zinc-800/90">
			<div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
				<div className="min-w-0 space-y-2">
					<div className="flex flex-wrap items-center gap-2.5">
						<span
							className={cn(
								"h-2.5 w-2.5 shrink-0 rounded-full",
								pending
									? "animate-pulse bg-amber-400"
									: primary.connected
										? "bg-emerald-400"
										: "bg-zinc-600",
							)}
						/>
						<h3 className="text-base font-semibold text-zinc-100">
							{primary.sourceName}
						</h3>
						<span className="rounded-md border border-zinc-800 bg-zinc-900/90 px-2 py-0.5 text-[11px] font-medium text-zinc-400">
							{providerLabel}
						</span>
						<span
							className={cn(
								"inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
								pending
									? "border-amber-500/25 bg-amber-500/10 text-amber-300"
									: primary.connected
										? "border-emerald-500/20 bg-emerald-500/10 text-emerald-300"
										: "border-zinc-800 bg-zinc-900 text-zinc-500",
							)}
						>
							{pending ? (
								"Aguardando login"
							) : primary.connected ? (
								<>
									<CheckCircle2 className="h-3 w-3" />
									Conectado
								</>
							) : (
								"Desconectado"
							)}
						</span>
					</div>

					<p className="max-w-2xl text-xs leading-relaxed text-zinc-400">
						{primary.connected
							? isDiscord
								? "Conta Discord autorizada. Suas buscas e streams nesta extensão estão liberados."
								: "Sessão ativa neste perfil."
							: isDiscord
								? "Conecte sua conta do Discord com 1 clique sem sair do Waluna."
								: `Faça login para liberar o catálogo e streams de ${primary.sourceName}.`}
					</p>

					<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500">
						{sharedSources.length > 0 && (
							<span className="text-zinc-400">
								Inclui {sharedSources.map((s) => s.sourceName).join(", ")}
							</span>
						)}
						{primary.connected && lastUsedLabel && (
							<span>Último uso {lastUsedLabel}</span>
						)}
						{primary.connected && expiresLabel && (
							<span className={cn(isExpired && "text-amber-300")}>
								{isExpired
									? "Token aguardando renovação"
									: `Token renova ${expiresLabel}`}
							</span>
						)}
						{primary.renewFailures > 0 && (
							<span className="inline-flex items-center gap-1 text-amber-300">
								<AlertTriangle className="h-3 w-3" />
								Falha ao renovar ({primary.renewFailures})
							</span>
						)}
					</div>
				</div>

				<div className="flex shrink-0 flex-wrap items-center gap-2">
					{!primary.connected ? (
						!pending ? (
							<Button
								type="button"
								size="sm"
								disabled={isBusy}
								onClick={() => (canOpenLogin ? onConnect() : setShowAdvanced(true))}
								className="h-9 rounded-lg bg-zinc-100 px-4 text-xs font-semibold text-zinc-950 hover:bg-white"
							>
								{starting ? (
									<Loader2 className="h-3.5 w-3.5 animate-spin" />
								) : isDesktop ? (
									<AppWindow className="h-3.5 w-3.5" />
								) : (
									<ExternalLink className="h-3.5 w-3.5" />
								)}
								{!canOpenLogin
									? "Importar sessão"
									: isDiscord ? "Conectar com Discord" : "Conectar conta"}
							</Button>
						) : (
							<>
								{pending.mode === "desktop-window" ? (
									<Button
										type="button"
										size="sm"
										onClick={onFocusWindow}
										className="h-9 rounded-lg bg-zinc-100 px-3.5 text-xs font-semibold text-zinc-950 hover:bg-white"
									>
										<AppWindow className="h-3.5 w-3.5" />
										Focar janela
									</Button>
								) : (
									<Button
										type="button"
										size="sm"
										disabled={isBusy}
										onClick={onVerifyExternal}
										className="h-9 rounded-lg bg-zinc-100 px-3.5 text-xs font-semibold text-zinc-950 hover:bg-white"
									>
										{testing ? (
											<Loader2 className="h-3.5 w-3.5 animate-spin" />
										) : (
											<ShieldCheck className="h-3.5 w-3.5" />
										)}
										Verificar login
									</Button>
								)}
								<Button
									type="button"
									size="sm"
									variant="ghost"
									onClick={onCancelPending}
									className="h-9 rounded-lg border border-zinc-800 bg-zinc-900/70 px-3 text-xs text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100"
								>
									<X className="h-3.5 w-3.5" />
									Cancelar
								</Button>
							</>
						)
					) : (
						<>
							<Button
								type="button"
								size="sm"
								variant="ghost"
								disabled={isBusy}
								onClick={onTest}
								className="h-8 rounded-lg border border-zinc-800 bg-zinc-900/70 px-3 text-xs text-zinc-200 hover:bg-zinc-900"
							>
								<RefreshCw
									className={cn("h-3.5 w-3.5", testing && "animate-spin")}
								/>
								Testar
							</Button>
							<Button
								type="button"
								size="sm"
								variant="ghost"
								disabled={isBusy}
								onClick={() => (canOpenLogin ? onConnect({ switchAccount: true }) : setShowAdvanced(true))}
								className="h-8 rounded-lg border border-zinc-800 bg-zinc-900/70 px-3 text-xs text-zinc-200 hover:bg-zinc-900"
							>
								<UserRoundCheck className="h-3.5 w-3.5" />
								Trocar conta
							</Button>
							<Button
								type="button"
								size="sm"
								variant="ghost"
								disabled={isBusy}
								onClick={onDisconnect}
								className="h-8 rounded-lg border border-red-950/70 bg-red-950/20 px-3 text-xs text-red-300 hover:bg-red-950/40 hover:text-red-200"
							>
								{removing ? (
									<Loader2 className="h-3.5 w-3.5 animate-spin" />
								) : (
									<LogOut className="h-3.5 w-3.5" />
								)}
								Desconectar
							</Button>
						</>
					)}
				</div>
			</div>

			{pending && (
				<div className="border-t border-zinc-900 bg-zinc-900/40 px-5 py-3 text-xs text-zinc-300">
					<div className="flex items-center gap-2">
						<Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-300" />
						<span>{pending.message}</span>
					</div>
				</div>
			)}

			{error && (
				<div className="border-t border-red-950/60 bg-red-950/20 px-5 py-3 text-xs text-red-300">
					{error}
				</div>
			)}

			<div className="border-t border-zinc-900/80 px-5 py-2">
				<button
					type="button"
					onClick={() => setShowAdvanced((v) => !v)}
					className="inline-flex items-center gap-1.5 py-1 text-[11px] font-medium text-zinc-500 transition hover:text-zinc-300"
				>
					{showAdvanced ? (
						<ChevronUp className="h-3.5 w-3.5" />
					) : (
						<ChevronDown className="h-3.5 w-3.5" />
					)}
					Opções avançadas
				</button>

				{showAdvanced && (
					<div className="mt-2 space-y-3 pb-3 pt-1">
						{isDesktop && (
							<div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-900 bg-zinc-900/40 px-3 py-2.5">
								<p className="text-xs text-zinc-400">
									Caso tenha problema na janela integrada, tente abrir pelo
									Chrome/Edge do sistema.
								</p>
								<Button
									type="button"
									size="sm"
									variant="ghost"
									disabled={isBusy}
									onClick={() => onConnect({ forceExternalBrowser: true })}
									className="h-7 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 text-[11px] text-zinc-300 hover:bg-zinc-900"
								>
									<ExternalLink className="h-3 w-3" />
									Abrir navegador externo
								</Button>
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
							className="space-y-2"
						>
							<label
								htmlFor={`manual-cookie-${primary.sourceId}`}
								className="block text-[11px] font-medium text-zinc-500"
							>
								{isToken ? "Importar token de acesso" : "Importar cookie de sessão"}
							</label>
							<div className="flex flex-col gap-2 sm:flex-row">
								<input
									id={`manual-cookie-${primary.sourceId}`}
									type="password"
									value={manualSession}
									onChange={(e) => setManualSession(e.target.value)}
									placeholder={isToken ? "Token da source" : "nome=valor"}
									className="h-8 flex-1 rounded-md border border-zinc-800 bg-zinc-900 px-3 font-mono text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none"
								/>
								<Button
									type="submit"
									size="sm"
									disabled={isBusy || !manualSession.trim()}
									className="h-8 rounded-md bg-zinc-800 px-3 text-xs text-zinc-200 hover:bg-zinc-700"
								>
									{savingManual ? (
										<Loader2 className="h-3.5 w-3.5 animate-spin" />
									) : (
										"Salvar e testar"
									)}
								</Button>
							</div>
						</form>
					</div>
				)}
			</div>
		</section>
	);
}
