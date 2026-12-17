import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
	ArrowLeftRight,
	Calendar,
	Clock,
	Cpu,
	Database,
	FolderOpen,
	HardDrive,
	MemoryStick,
	Palette,
	PanelTop,
	Play,
	RotateCcw,
	Shield,
	Thermometer,
	Trash2,
} from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ApiKeysSettings } from "@/components/settings/ApiKeysSettings";
import { TorrentProviderSettings } from "@/components/settings/TorrentProviderSettings";
import { useTheme } from "@/components/theme-provider";
import { Button } from "@/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
	type SettingsTabId,
	SettingsTabs,
} from "@/features/settings/components/SettingsTabs";
import { SettingsRecordsTab } from "@/features/settings/components/SettingsRecordsTab";
import { useNetworkAddresses } from "@/hooks/useNetworkAddresses";
import {
	type AppearancePreferences,
	type AppearancePreferencesPatch,
	getAppearancePreferences,
	getSettings,
	loadSettings,
	resetAppearancePreferences,
	type ThemePreference,
	type TopBarPreferences,
	type TopBarSlot,
	updateAppearancePreferences,
	updateSettings,
	type WalunaSettings,
	type WalunaSettingsPatch,
} from "@/lib/settings";
import { cn } from "@/lib/utils";
import {
	type CacheInfo,
	clearCacheFn,
	clearLocalDataFn,
	getCacheInfoFn,
	openStoragePathFn,
	resetWalunaSettingsFn,
} from "@/server/settings";

export const Route = createFileRoute("/settings")({ component: Settings });

export function Settings() {
	const [settings, setSettingsState] = useState<WalunaSettings>(() =>
		getSettings(),
	);
	const [appearance, setAppearance] = useState<AppearancePreferences>(() =>
		getAppearancePreferences(),
	);
	const [cacheInfo, setCacheInfo] = useState<CacheInfo | null>(null);
	const [busy, setBusy] = useState<string | null>(null);
	const [confirm, setConfirm] = useState<ConfirmState | null>(null);
	const [activeTab, setActiveTab] = useState<SettingsTabId>("appearance");
	const { setTheme } = useTheme();
	const queryClient = useQueryClient();
	const { data: addresses = [], isError: networkError, isLoading: loadingAddresses } =
		useNetworkAddresses(activeTab === "appearance" && appearance.topBar.serverEnabled);
	const preferredIp = appearance.topBar.serverIp;
	const missingIp = preferredIp && !addresses.some(({ ip }) => ip === preferredIp);
	const ipOptions: Array<[string, string]> = [
		["auto", addresses.length ? `Automático · ${addresses[0].ip}` : "Automático"],
		...addresses.map(({ ip }): [string, string] => [ip, ip]),
	];
	if (missingIp) ipOptions.push([preferredIp, `${preferredIp} · indisponível`]);

	useEffect(() => {
		let mounted = true;
		void Promise.allSettled([loadSettings(), getCacheInfoFn()]).then(
			([settingsResult, cacheResult]) => {
				if (!mounted) return;
				if (settingsResult.status === "fulfilled") {
					setSettingsState(settingsResult.value);
				} else {
					toast.error("Não foi possível carregar as configurações do backend.");
				}
				if (cacheResult.status === "fulfilled" && cacheResult.value.ok) {
					setCacheInfo(cacheResult.value.data);
				}
			},
		);
		return () => {
			mounted = false;
		};
	}, []);

	async function patch(partial: WalunaSettingsPatch, message?: string) {
		setBusy("setting");
		try {
			const next = await updateSettings(partial);
			setSettingsState(next);
			if (message) toast.success(message);
		} catch (error) {
			toast.error(errorMessage(error));
		} finally {
			setBusy(null);
		}
	}

	function patchAppearance(partial: AppearancePreferencesPatch) {
		setAppearance(updateAppearancePreferences(partial));
	}

	function patchTopBar(partial: Partial<TopBarPreferences>) {
		patchAppearance({ topBar: partial });
	}

	function swapTopBarPositions() {
		patchTopBar({
			clockPosition: appearance.topBar.metricsPosition,
			metricsPosition: appearance.topBar.clockPosition,
		});
	}

	async function refreshCacheInfo() {
		const payload = await getCacheInfoFn();
		if (payload?.ok) setCacheInfo(payload.data);
	}

	async function runAction(
		key: string,
		action: () => Promise<unknown>,
		message: string,
	) {
		setBusy(key);
		try {
			await action();
			toast.success(message);
		} catch (error) {
			toast.error(errorMessage(error));
		} finally {
			setBusy(null);
		}
	}

	return (
		<div className="min-h-screen text-zinc-100">
			<div className="waluna-page-gutter mx-auto flex w-full max-w-[1040px] flex-col gap-6 py-8">
				<header className="sources-reveal">
					<p className="text-xs font-bold uppercase tracking-[0.28em] text-zinc-600">
						Waluna
					</p>
					<h1 className="mt-2 text-2xl font-bold tracking-tight text-zinc-100">
						Configurações
					</h1>
					<p className="mt-1 text-sm text-zinc-500">
						Somente preferências conectadas ao comportamento real do aplicativo.
					</p>
				</header>

				<SettingsTabs activeTab={activeTab} onTabChange={setActiveTab} />

				<div className="grid gap-5">
					{activeTab === "appearance" && (
						<div className="grid gap-5">
							<SettingsSection
								icon={Palette}
								title="Aparência"
								description="Preferências visuais locais desta instalação."
							>
								<SelectRow
									label="Tema"
									description="Segue o sistema ou força o tema claro/escuro."
									value={appearance.theme}
									onChange={(value) => {
										const theme = toThemePreference(value);
										setTheme(theme);
										setAppearance((current) => ({ ...current, theme }));
									}}
									options={[
										["system", "Sistema"],
										["dark", "Escuro"],
										["light", "Claro"],
									]}
								/>
								<SwitchRow
									label="Animações"
									description="Ativa transições e movimentos da interface."
									checked={appearance.animations}
									onChange={(animations) => patchAppearance({ animations })}
								/>
								<SwitchRow
									label="Mostrar barra de rolagem"
									description="Exibe a scrollbar da janela para permitir arraste manual."
									checked={appearance.showScrollbars}
									onChange={(showScrollbars) =>
										patchAppearance({ showScrollbars })
									}
								/>
								<SelectRow
									label="Tamanho do texto"
									description="Ajusta a escala tipográfica global."
									value={String(appearance.fontScale)}
									onChange={(fontScale) =>
										patchAppearance({ fontScale: Number(fontScale) })
									}
									options={[
										["0.95", "95%"],
										["1", "100%"],
										["1.05", "105%"],
										["1.1", "110%"],
									]}
								/>
							</SettingsSection>

							<SettingsSection
								icon={PanelTop}
								title="Barra superior"
								description="Personalize a posição e os itens exibidos na faixa superior da janela."
								headerAction={
									<Button
										type="button"
										variant="ghost"
										size="sm"
										onClick={swapTopBarPositions}
										disabled={
											appearance.topBar.clockPosition ===
											appearance.topBar.metricsPosition
										}
										className="shrink-0 rounded-md bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white"
									>
										<ArrowLeftRight className="size-3.5" />
										Inverter posições
									</Button>
								}
							>
								<div className="space-y-4 py-4">
									<div className="flex items-center justify-between gap-5">
										<SettingText
											label="IP na rede"
											description="Mostra o IP deste computador sem habilitar acesso ao servidor pela rede."
										/>
										<Switch
											aria-label="Exibir endereço do servidor"
											checked={appearance.topBar.serverEnabled}
											onCheckedChange={(serverEnabled) => patchTopBar({ serverEnabled })}
										/>
									</div>
									<PositionSelectorRow
										label="Posição do IP na rede"
										value={appearance.topBar.serverPosition}
										disabled={!appearance.topBar.serverEnabled}
										onChange={(serverPosition) => patchTopBar({ serverPosition })}
									/>
									<SelectRow
										label="Endereço exibido"
										description={loadingAddresses
											? "Buscando endereços na rede…"
											: networkError
												? "Não foi possível ler as interfaces de rede."
												: !addresses.length
													? "Nenhum endereço de rede detectado."
													: missingIp
														? `IP indisponível. Exibindo ${addresses[0].ip} por enquanto.`
														: "Escolha um IP ou deixe o Waluna dar preferência à rede 192.168.x.x."}
										value={preferredIp ?? "auto"}
										options={ipOptions}
										disabled={!appearance.topBar.serverEnabled || addresses.length === 0}
										onChange={(ip) => patchTopBar({ serverIp: ip === "auto" ? null : ip })}
									/>
								</div>
								<div className="space-y-4 py-4">
									<div className="flex items-center justify-between gap-5">
										<SettingText
											label="Data e hora"
											description="Exibe o dia da semana, a data e o relógio na faixa superior."
										/>
										<Switch
											aria-label="Exibir data e hora"
											checked={appearance.topBar.clockEnabled}
											onCheckedChange={(clockEnabled) =>
												patchTopBar({ clockEnabled })
											}
										/>
									</div>

									<PositionSelectorRow
										label="Posição da data e hora"
										value={appearance.topBar.clockPosition}
										disabled={!appearance.topBar.clockEnabled}
										onChange={(clockPosition) =>
											patchTopBar({ clockPosition })
										}
									/>

									<div className="grid gap-2.5 sm:grid-cols-2">
										<CompactToggleCard
											icon={Calendar}
											label="Dia e data"
											hint="Ex.: sáb 26 de jun"
											checked={appearance.topBar.showDate}
											disabled={!appearance.topBar.clockEnabled}
											onChange={(showDate) => patchTopBar({ showDate })}
										/>
										<CompactToggleCard
											icon={Clock}
											label="Horário"
											hint="Ex.: 08:53"
											checked={appearance.topBar.showTime}
											disabled={!appearance.topBar.clockEnabled}
											onChange={(showTime) => patchTopBar({ showTime })}
										/>
									</div>
								</div>

								<div className="space-y-4 py-4">
									<div className="flex items-center justify-between gap-5">
										<SettingText
											label="Monitoramento do sistema"
											description="Exibe uso de RAM, CPU, frequência e temperatura com ícones."
										/>
										<Switch
											aria-label="Exibir monitoramento do sistema"
											checked={appearance.topBar.metricsEnabled}
											onCheckedChange={(metricsEnabled) =>
												patchTopBar({ metricsEnabled })
											}
										/>
									</div>

									<PositionSelectorRow
										label="Posição do monitoramento"
										value={appearance.topBar.metricsPosition}
										disabled={!appearance.topBar.metricsEnabled}
										onChange={(metricsPosition) =>
											patchTopBar({ metricsPosition })
										}
									/>

									<div className="grid gap-2.5 sm:grid-cols-2">
										<CompactToggleCard
											icon={MemoryStick}
											label="Uso de RAM"
											hint="Percentual de memória"
											checked={appearance.topBar.showRam}
											disabled={!appearance.topBar.metricsEnabled}
											onChange={(showRam) => patchTopBar({ showRam })}
										/>
										<CompactToggleCard
											icon={Cpu}
											label="Uso de CPU"
											hint="Carga total da CPU"
											checked={appearance.topBar.showCpu}
											disabled={!appearance.topBar.metricsEnabled}
											onChange={(showCpu) => patchTopBar({ showCpu })}
										/>
										<CompactToggleCard
											icon={Cpu}
											label="Frequência (GHz)"
											hint="Clock médio atual"
											checked={appearance.topBar.showCpuGhz}
											disabled={!appearance.topBar.metricsEnabled}
											onChange={(showCpuGhz) => patchTopBar({ showCpuGhz })}
										/>
										<CompactToggleCard
											icon={Thermometer}
											label="Temperatura (°C)"
											hint="Sensor térmico do sistema"
											checked={appearance.topBar.showTemperature}
											disabled={!appearance.topBar.metricsEnabled}
											onChange={(showTemperature) =>
												patchTopBar({ showTemperature })
											}
										/>
									</div>
								</div>
							</SettingsSection>
						</div>
					)}

					{activeTab === "content" && (
						<SettingsSection
							icon={Shield}
							title="Conteúdo"
							description="Preferências consumidas pela busca e pelas fontes de episódios."
						>
							<SwitchRow
								label="Ocultar conteúdo adulto na busca"
								description="Remove resultados adultos quando o AniList fornece essa classificação."
								checked={settings.content.hideAdultContent}
								disabled={busy === "setting"}
								onChange={(hideAdultContent) =>
									void patch({ content: { hideAdultContent } })
								}
							/>
							<SwitchRow
								label="Fontes de streaming externas"
								description="Quando desligado, episódios usam somente o fluxo de torrents."
								checked={settings.content.enableStreaming}
								disabled={busy === "setting"}
								onChange={(enableStreaming) =>
									void patch({ content: { enableStreaming } })
								}
							/>
							<SelectRow
								label="Áudio preferido"
								description="Prioridade usada para escolher episódios e streams disponíveis."
								value={settings.content.preferredAudio}
								disabled={busy === "setting"}
								onChange={(preferredAudio) =>
									void patch({
										content: {
											preferredAudio: toPreferredAudio(preferredAudio),
										},
									})
								}
								options={[
									["sub", "Legendado"],
									["dub", "Dublado"],
									["auto", "Automático"],
								]}
							/>
						</SettingsSection>
					)}

					{activeTab === "playback" && (
						<SettingsSection
							icon={Play}
							title="Reprodução"
							description="Opções lidas diretamente pelo player e pelo fluxo de torrents."
						>
							<SwitchRow
								label="Autoplay"
								description="Inicia o vídeo quando o stream estiver pronto."
								checked={settings.playback.autoplay}
								disabled={busy === "setting"}
								onChange={(autoplay) => void patch({ playback: { autoplay } })}
							/>
							<SwitchRow
								label="Prévia de trailers"
								description="Reproduz trailers mutados nos cards e na página do anime."
								checked={settings.playback.trailerPreviews}
								disabled={busy === "setting"}
								onChange={(trailerPreviews) =>
									void patch({ playback: { trailerPreviews } })
								}
							/>
						</SettingsSection>
					)}

					{activeTab === "storage" && (
						<SettingsSection
							icon={HardDrive}
							title="Armazenamento"
							description="Pastas reais gerenciadas pelo backend nativo."
						>
							<PathRow
								label="Cache"
								value={cacheInfo?.baseDir || "Carregando…"}
								onOpen={() =>
									void runAction(
										"open-cache",
										() => openStoragePathFn({ data: { kind: "cache" } }),
										"Pasta de cache aberta",
									)
								}
							/>
							<PathRow
								label="Dados do aplicativo"
								value={cacheInfo?.dataDir || "Carregando…"}
								onOpen={() =>
									void runAction(
										"open-data",
										() => openStoragePathFn({ data: { kind: "data" } }),
										"Pasta de dados aberta",
									)
								}
							/>
							<ActionRow
								label="Cache temporário"
								description={`${formatBytes(cacheInfo?.totalSizeBytes || 0)} em metadados, imagens e streams temporários.`}
								actionLabel="Limpar cache"
								disabled={busy === "clear-cache"}
								onClick={() =>
									setConfirm({
										title: "Limpar cache temporário",
										description:
											"Metadados e imagens serão baixados novamente quando necessários. Downloads concluídos não serão removidos.",
										action: async () => {
											await runAction(
												"clear-cache",
												() => clearCacheFn(),
												"Cache temporário limpo",
											);
											await refreshCacheInfo();
										},
									})
								}
							/>
							<ActionRow
								label="Local de armazenamento"
								description="Reabre a escolha de pasta e reinicia o Waluna."
								actionLabel="Trocar pasta"
								onClick={() =>
									void runAction(
										"storage-setup",
										async () => {
											await invokeTauri("waluna_clear_storage_preference");
											await invokeTauri("waluna_relaunch");
										},
										"Reiniciando para escolher outra pasta",
									)
								}
							/>
						</SettingsSection>
					)}

					{activeTab === "integrations" && (
						<div className="grid gap-5">
							<TorrentProviderSettings />
							<ApiKeysSettings />
						</div>
					)}

					{activeTab === "data" && (
						<SettingsSection
							icon={Database}
							title="Dados locais"
							description="Ações de manutenção com efeito verificável no SQLite."
						>
							{(
								[
									[
										"history",
										"Histórico de reprodução",
										"Remove o progresso salvo dos episódios.",
									],
									[
										"favorites",
										"Favoritos",
										"Remove a marcação de favorito sem apagar a biblioteca.",
									],
									[
										"library",
										"Biblioteca",
										"Remove itens da biblioteca e o progresso relacionado.",
									],
								] as const
							).map(([kind, label, description]) => (
								<ActionRow
									key={kind}
									label={label}
									description={description}
									actionLabel="Limpar"
									danger
									onClick={() =>
										setConfirm({
											title: `Limpar ${label.toLowerCase()}`,
											description,
											phrase: kind === "library" ? "LIMPAR" : undefined,
											action: () =>
												runAction(
													`clear-${kind}`,
													async () => {
														const result = await clearLocalDataFn({
															data: { kind },
														});
														queryClient.removeQueries({
															queryKey: ["library"],
														});
														return result;
													},
													`${label} limpo`,
												),
										})
									}
								/>
							))}
							<ActionRow
								label="Restaurar preferências"
								description="Restaura aparência, conteúdo e reprodução sem apagar biblioteca ou integrações."
								actionLabel="Restaurar"
								danger
								onClick={() =>
									setConfirm({
										title: "Restaurar preferências",
										description:
											"Aparência, conteúdo e reprodução voltarão aos valores padrão.",
										phrase: "RESET",
										action: () =>
											runAction(
												"reset-settings",
												async () => {
													await resetWalunaSettingsFn();
													setSettingsState(await loadSettings());
													const defaults = resetAppearancePreferences();
													setAppearance(defaults);
													setTheme(defaults.theme);
												},
												"Preferências restauradas",
											),
									})
								}
							/>
						</SettingsSection>
					)}

					{activeTab === "records" && <SettingsRecordsTab />}
				</div>
			</div>

			<ConfirmDialog
				confirm={confirm}
				onOpenChange={(open) => !open && setConfirm(null)}
			/>
		</div>
	);
}

function SettingsSection({
	icon: Icon,
	title,
	description,
	headerAction,
	children,
}: {
	icon: ComponentType<{ className?: string }>;
	title: string;
	description: string;
	headerAction?: ReactNode;
	children: ReactNode;
}) {
	return (
		<Card className="sources-reveal rounded-xl border-zinc-900 bg-zinc-950/70 py-0 shadow-none">
			<CardHeader className="border-b border-zinc-900/70 px-5 py-4">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div className="flex items-center gap-3">
						<div className="flex size-9 items-center justify-center rounded-lg bg-zinc-900 text-zinc-300">
							<Icon className="size-4" />
						</div>
						<div>
							<CardTitle className="text-base text-zinc-100">{title}</CardTitle>
							<CardDescription className="mt-1 text-xs text-zinc-500">
								{description}
							</CardDescription>
						</div>
					</div>
					{headerAction}
				</div>
			</CardHeader>
			<CardContent className="divide-y divide-zinc-900/70 px-5 py-1">
				{children}
			</CardContent>
		</Card>
	);
}

const TOP_BAR_SLOTS: Array<{ value: TopBarSlot; label: string }> = [
	{ value: "left", label: "Esquerda" },
	{ value: "center", label: "Centro" },
	{ value: "right", label: "Direita" },
];

function PositionSelectorRow({
	label,
	value,
	disabled,
	onChange,
}: {
	label: string;
	value: TopBarSlot;
	disabled?: boolean;
	onChange: (slot: TopBarSlot) => void;
}) {
	return (
		<div
			className={cn(
				"flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between",
				disabled && "opacity-50",
			)}
		>
			<span className="text-xs font-medium text-zinc-400">{label}</span>
			<div
				role="radiogroup"
				aria-label={label}
				className="inline-flex rounded-lg border border-zinc-800/90 bg-zinc-950 p-0.5"
			>
				{TOP_BAR_SLOTS.map((slot) => {
					const active = value === slot.value;
					return (
						<button
							key={slot.value}
							type="button"
							role="radio"
							aria-checked={active}
							disabled={disabled}
							onClick={() => onChange(slot.value)}
							className={cn(
								"rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100",
								active
									? "bg-zinc-800 text-zinc-100"
									: "text-zinc-500 hover:text-zinc-200",
								disabled && "pointer-events-none",
							)}
						>
							{slot.label}
						</button>
					);
				})}
			</div>
		</div>
	);
}

function CompactToggleCard({
	icon: Icon,
	label,
	hint,
	checked,
	disabled,
	onChange,
}: {
	icon: ComponentType<{ className?: string }>;
	label: string;
	hint: string;
	checked: boolean;
	disabled?: boolean;
	onChange: (value: boolean) => void;
}) {
	return (
		<div
			className={cn(
				"flex items-center justify-between gap-3 rounded-lg border border-zinc-900 bg-zinc-900/35 px-3.5 py-2.5 transition-opacity",
				disabled && "opacity-45",
			)}
		>
			<div className="flex min-w-0 items-center gap-2.5">
				<Icon className="size-4 shrink-0 text-zinc-400" />
				<div className="min-w-0">
					<p className="truncate text-xs font-semibold text-zinc-200">
						{label}
					</p>
					<p className="truncate text-[11px] text-zinc-500">{hint}</p>
				</div>
			</div>
			<Switch
				aria-label={label}
				checked={checked}
				disabled={disabled}
				onCheckedChange={onChange}
			/>
		</div>
	);
}

function SwitchRow({
	label,
	description,
	checked,
	disabled,
	onChange,
}: {
	label: string;
	description: string;
	checked: boolean;
	disabled?: boolean;
	onChange: (value: boolean) => void;
}) {
	return (
		<div className="flex items-center justify-between gap-5 py-4">
			<SettingText label={label} description={description} />
			<Switch
				aria-label={label}
				checked={checked}
				disabled={disabled}
				onCheckedChange={onChange}
			/>
		</div>
	);
}

function SelectRow({
	label,
	description,
	value,
	options,
	disabled,
	onChange,
}: {
	label: string;
	description: string;
	value: string;
	options: Array<[string, string]>;
	disabled?: boolean;
	onChange: (value: string) => void;
}) {
	return (
		<div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-5">
			<SettingText label={label} description={description} />
			<Select value={value} disabled={disabled} onValueChange={onChange}>
				<SelectTrigger
					aria-label={label}
					className="h-9 w-full rounded-md border-zinc-800 bg-zinc-950 text-zinc-200 sm:w-[180px]"
				>
					<SelectValue />
				</SelectTrigger>
				<SelectContent className="border-zinc-800 bg-zinc-950 text-zinc-100">
					{options.map(([optionValue, optionLabel]) => (
						<SelectItem key={optionValue} value={optionValue}>
							{optionLabel}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</div>
	);
}

function SettingText({
	label,
	description,
}: {
	label: string;
	description: string;
}) {
	return (
		<div className="min-w-0">
			<Label className="text-sm font-semibold text-zinc-200">{label}</Label>
			<p className="mt-1 max-w-xl text-xs leading-relaxed text-zinc-500">
				{description}
			</p>
		</div>
	);
}

function PathRow({
	label,
	value,
	onOpen,
}: {
	label: string;
	value: string;
	onOpen: () => void;
}) {
	return (
		<div className="flex items-center justify-between gap-4 py-4">
			<div className="min-w-0">
				<p className="text-sm font-semibold text-zinc-200">{label}</p>
				<p className="mt-1 truncate font-mono text-xs text-zinc-500">{value}</p>
			</div>
			<Button
				variant="ghost"
				size="sm"
				className="shrink-0 rounded-md bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white"
				onClick={onOpen}
			>
				<FolderOpen className="size-4" />
				Abrir
			</Button>
		</div>
	);
}

function ActionRow({
	label,
	description,
	actionLabel,
	danger = false,
	disabled,
	onClick,
}: {
	label: string;
	description: string;
	actionLabel: string;
	danger?: boolean;
	disabled?: boolean;
	onClick: () => void;
}) {
	return (
		<div className="flex items-center justify-between gap-4 py-4">
			<SettingText label={label} description={description} />
			<Button
				variant="ghost"
				size="sm"
				disabled={disabled}
				className={
					danger
						? "shrink-0 rounded-md bg-red-950/35 text-red-100 hover:bg-red-900/50"
						: "shrink-0 rounded-md bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white"
				}
				onClick={onClick}
			>
				{danger ? (
					<Trash2 className="size-4" />
				) : (
					<RotateCcw className="size-4" />
				)}
				{actionLabel}
			</Button>
		</div>
	);
}

interface ConfirmState {
	title: string;
	description: string;
	phrase?: string;
	action: () => Promise<unknown> | unknown;
}

function ConfirmDialog({
	confirm,
	onOpenChange,
}: {
	confirm: ConfirmState | null;
	onOpenChange: (open: boolean) => void;
}) {
	const [input, setInput] = useState("");
	const confirmKey = confirm
		? `${confirm.title}:${confirm.phrase ?? ""}`
		: "closed";
	useEffect(() => {
		void confirmKey;
		setInput("");
	}, [confirmKey]);
	if (!confirm) return null;
	const canConfirm = !confirm.phrase || input === confirm.phrase;
	return (
		<Dialog open onOpenChange={onOpenChange}>
			<DialogContent className="rounded-xl border border-zinc-800 bg-zinc-950 text-zinc-100 shadow-2xl sm:max-w-[440px]">
				<DialogHeader>
					<DialogTitle>{confirm.title}</DialogTitle>
					<DialogDescription>{confirm.description}</DialogDescription>
				</DialogHeader>
				{confirm.phrase && (
					<div className="space-y-2">
						<Label className="text-xs text-zinc-500">
							Digite {confirm.phrase} para confirmar
						</Label>
						<input
							value={input}
							onChange={(event) => setInput(event.target.value)}
							className="h-10 w-full rounded-md border border-zinc-800 bg-black px-3 text-sm text-zinc-100 outline-none focus:border-zinc-600"
						/>
					</div>
				)}
				<DialogFooter>
					<Button variant="ghost" onClick={() => onOpenChange(false)}>
						Cancelar
					</Button>
					<Button
						variant="destructive"
						disabled={!canConfirm}
						onClick={async () => {
							await confirm.action();
							onOpenChange(false);
						}}
					>
						Confirmar
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

async function invokeTauri(command: string) {
	if (typeof window === "undefined" || !window.__WALUNA_DESKTOP) {
		throw new Error("Esta ação está disponível apenas no aplicativo desktop.");
	}
	const { invoke } = await import("@tauri-apps/api/core");
	await invoke(command);
}

function toThemePreference(value: string): ThemePreference {
	return value === "light" || value === "dark" ? value : "system";
}

function toPreferredAudio(
	value: string,
): WalunaSettings["content"]["preferredAudio"] {
	return value === "dub" || value === "auto" ? value : "sub";
}

function errorMessage(error: unknown) {
	return error instanceof Error ? error.message : String(error);
}

function formatBytes(value: number) {
	if (!Number.isFinite(value) || value <= 0) return "0 B";
	const units = ["B", "KB", "MB", "GB", "TB"];
	let next = value;
	let unit = 0;
	while (next >= 1024 && unit < units.length - 1) {
		next /= 1024;
		unit += 1;
	}
	return `${next.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}
