import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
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
import { FontSettings } from "@/components/settings/FontSettings";
import { MarketplaceSecuritySettings } from "@/components/settings/MarketplaceSecuritySettings";
import { TorrentProviderSettings } from "@/components/settings/TorrentProviderSettings";
import { UpdatesSettings } from "@/components/settings/UpdatesSettings";
import { useTheme } from "@/components/theme-provider";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { SettingsRecordsTab } from "@/features/settings/components/SettingsRecordsTab";
import {
	type SettingsTabId,
	SettingsTabs,
} from "@/features/settings/components/SettingsTabs";
import {
	type AppearancePreferences,
	type AppearancePreferencesPatch,
	getAppearancePreferences,
	getSettings,
	loadSettings,
	resetAppearancePreferences,
	resetTopBarPreferences,
	type ThemePreference,
	type TopBarPreferences,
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

	useEffect(() => {
		const onAppearanceChanged = (event: Event) => {
			const detail = (event as CustomEvent<AppearancePreferences>).detail;
			if (detail) setAppearance(detail);
		};
		window.addEventListener("waluna-appearance-changed", onAppearanceChanged);
		return () =>
			window.removeEventListener(
				"waluna-appearance-changed",
				onAppearanceChanged,
			);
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

	function resetTopBarLayout() {
		patchAppearance({ topBar: resetTopBarPreferences() });
		toast.success("Layout da barra superior restaurado");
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
		<div className="min-h-screen overflow-x-hidden text-zinc-100">
			<div className="waluna-page-gutter mx-auto flex w-full max-w-[1060px] flex-col gap-5 pb-24 pt-9">
				<header className="sources-reveal flex flex-col items-center">
					<h1 className="sr-only">Configurações</h1>
					<img
						src="/brand/logo.svg"
						alt="Waluna"
						draggable={false}
						className="h-8 w-auto object-contain opacity-95"
					/>
				</header>

				<SettingsTabs activeTab={activeTab} onTabChange={setActiveTab} />

				<div
					key={activeTab}
					className="waluna-settings-panel grid min-w-0 grid-cols-1 gap-4"
				>
					{activeTab === "appearance" && (
						<div className="grid min-w-0 grid-cols-1 gap-4">
							<div className="grid min-w-0 grid-cols-1 items-start gap-4 lg:grid-cols-2">
								<UpdatesSettings />
								<SettingsSection
									icon={Palette}
									title="Aparência"
									description="Preferências visuais locais."
								>
									<SelectRow
										label="Tema"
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
										description="Transições e movimentos da interface."
										checked={appearance.animations}
										onChange={(animations) => patchAppearance({ animations })}
									/>
									<SwitchRow
										label="Personalizações de perfil (experimental)"
										description="Molduras, cores, fontes, partículas e títulos customizados."
										checked={appearance.profileCustomizations}
										onChange={(profileCustomizations) =>
											patchAppearance({ profileCustomizations })
										}
									/>
									<SwitchRow
										label="Mostrar barra de rolagem"
										description="Exibe a scrollbar da janela."
										checked={appearance.showScrollbars}
										onChange={(showScrollbars) =>
											patchAppearance({ showScrollbars })
										}
									/>
									<SelectRow
										label="Tamanho do texto"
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
							</div>

							<FontSettings
								value={appearance.fontFamily}
								onChange={(fontFamily) => patchAppearance({ fontFamily })}
							/>

							<SettingsSection
								icon={PanelTop}
								title="Barra superior"
								description="Ative ou desative os itens exibidos na faixa superior da janela."
								headerAction={
									<Button
										type="button"
										variant="ghost"
										size="sm"
										onClick={resetTopBarLayout}
										title="Restaurar posições, ordem e itens padrão da barra superior"
										className="shrink-0 rounded-md bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white"
									>
										<RotateCcw className="size-3.5" />
										Resetar barra
									</Button>
								}
							>
								<div className="space-y-4 py-4">
									<div className="flex items-center justify-between gap-5">
										<SettingText
											label="Notificações"
											description="Exibe o sino animado na barra superior com centro de notificações e redirecionamento."
										/>
										<Switch
											aria-label="Exibir notificações na barra superior"
											checked={appearance.topBar.notificationsEnabled}
											onCheckedChange={(notificationsEnabled) =>
												patchTopBar({ notificationsEnabled })
											}
										/>
									</div>
								</div>

								<div className="space-y-4 py-4">
									<div className="flex items-center justify-between gap-5">
										<SettingText
											label="IP na rede"
											description="Mostra o IP deste computador sem habilitar acesso ao servidor pela rede."
										/>
										<Switch
											aria-label="Exibir endereço do servidor"
											checked={appearance.topBar.serverEnabled}
											onCheckedChange={(serverEnabled) =>
												patchTopBar({ serverEnabled })
											}
										/>
									</div>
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
							description="Comportamento e atalhos do player."
						>
							<SwitchRow
								label="Autoplay"
								checked={settings.playback.autoplay}
								disabled={busy === "setting"}
								onChange={(autoplay) => void patch({ playback: { autoplay } })}
							/>
							<SwitchRow
								label="Prévia de trailers"
								checked={settings.playback.trailerPreviews}
								disabled={busy === "setting"}
								onChange={(trailerPreviews) =>
									void patch({ playback: { trailerPreviews } })
								}
							/>
							<SwitchRow
								label="Volume exponencial"
								description="Controle mais fino em volumes baixos."
								checked={settings.playback.exponentialVolume}
								disabled={busy === "setting"}
								onChange={(exponentialVolume) =>
									void patch({ playback: { exponentialVolume } })
								}
							/>
							<SwitchRow
								label="Próximo episódio automático"
								checked={settings.playback.autoplayNext}
								disabled={busy === "setting"}
								onChange={(autoplayNext) =>
									void patch({ playback: { autoplayNext } })
								}
							/>
							{settings.playback.autoplayNext && (
								<SelectRow
									label="Contagem do próximo episódio"
									value={String(settings.playback.autoplayCountdownSec)}
									disabled={busy === "setting"}
									onChange={(value) =>
										void patch({
											playback: {
												autoplayCountdownSec: Number(value) || 0,
											},
										})
									}
									options={[
										["0", "Imediato"],
										["3", "3 segundos"],
										["5", "5 segundos"],
										["10", "10 segundos"],
									]}
								/>
							)}
							<SwitchRow
								label="Pular fillers"
								checked={settings.playback.skipFillers}
								disabled={busy === "setting"}
								onChange={(skipFillers) =>
									void patch({ playback: { skipFillers } })
								}
							/>
							<SwitchRow
								label="Miniplayer flutuante"
								description="Atalho I"
								checked={settings.playback.miniplayerEnabled}
								disabled={busy === "setting"}
								onChange={(miniplayerEnabled) =>
									void patch({ playback: { miniplayerEnabled } })
								}
							/>
							{settings.playback.miniplayerEnabled && (
								<SwitchRow
									label="Voltar ativa o miniplayer"
									checked={settings.playback.backToMiniplayer}
									disabled={busy === "setting"}
									onChange={(backToMiniplayer) =>
										void patch({ playback: { backToMiniplayer } })
									}
								/>
							)}
							<SelectRow
								label="Ao sair da janela (Alt+Tab)"
								value={settings.playback.onWindowBlurAction}
								disabled={busy === "setting"}
								onChange={(value) =>
									void patch({
										playback: {
											onWindowBlurAction: value as "none" | "pause" | "pip",
										},
									})
								}
								options={[
									["pip", "Picture-in-Picture"],
									["pause", "Pausar"],
									["none", "Desligado"],
								]}
							/>
							{settings.playback.onWindowBlurAction === "pause" && (
								<SwitchRow
									label="Retomar ao voltar"
									checked={settings.playback.autoResumeOnFocus}
									disabled={busy === "setting"}
									onChange={(autoResumeOnFocus) =>
										void patch({ playback: { autoResumeOnFocus } })
									}
								/>
							)}
							<SwitchRow
								label="Atalho +85s"
								description="Tecla S"
								checked={settings.playback.quickSkip85sEnabled}
								disabled={busy === "setting"}
								onChange={(quickSkip85sEnabled) =>
									void patch({ playback: { quickSkip85sEnabled } })
								}
							/>
							<SwitchRow
								label="Scroll para volume"
								checked={settings.playback.wheelVolumeEnabled}
								disabled={busy === "setting"}
								onChange={(wheelVolumeEnabled) =>
									void patch({ playback: { wheelVolumeEnabled } })
								}
							/>
							<SwitchRow
								label="Duplo clique para tela cheia"
								checked={settings.playback.doubleClickFullscreenEnabled}
								disabled={busy === "setting"}
								onChange={(doubleClickFullscreenEnabled) =>
									void patch({ playback: { doubleClickFullscreenEnabled } })
								}
							/>
							<SwitchRow
								label="Lembrar idiomas"
								description="Mantém áudio e legenda escolhidos."
								checked={settings.playback.rememberTrackLanguages}
								disabled={busy === "setting"}
								onChange={(rememberTrackLanguages) =>
									void patch({ playback: { rememberTrackLanguages } })
								}
							/>
							<SwitchRow
								label="Atraso de legenda"
								description="Atalhos [ e ] · reset \"
								checked={settings.playback.subtitleDelayEnabled}
								disabled={busy === "setting"}
								onChange={(subtitleDelayEnabled) =>
									void patch({ playback: { subtitleDelayEnabled } })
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
						<div className="grid min-w-0 grid-cols-1 gap-5">
							<MarketplaceSecuritySettings />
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
														await queryClient.cancelQueries({
															queryKey: ["library"],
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
		<section className="group/section waluna-settings-section overflow-hidden rounded-2xl bg-white/[0.025]">
			<div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.05] px-5 py-4">
				<div className="flex items-center gap-3">
					<div className="flex size-8 items-center justify-center rounded-lg bg-white/[0.05] text-zinc-300 transition-transform duration-200 ease-out group-hover/section:scale-105">
						<Icon className="size-4" />
					</div>
					<div>
						<h2 className="text-sm font-semibold leading-tight text-zinc-100">
							{title}
						</h2>
						<p className="mt-0.5 text-xs text-zinc-500">{description}</p>
					</div>
				</div>
				{headerAction}
			</div>
			<div className="divide-y divide-white/[0.05] px-5">{children}</div>
		</section>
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
				"flex items-center justify-between gap-3 rounded-xl bg-white/[0.03] px-3.5 py-2.5 transition-opacity",
				disabled && "opacity-45",
			)}
		>
			<div className="flex min-w-0 items-center gap-2.5">
				<Icon className="size-4 shrink-0 text-zinc-400" />
				<div className="min-w-0">
					<p className="truncate text-xs font-medium text-zinc-200">{label}</p>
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
	description?: string;
	checked: boolean;
	disabled?: boolean;
	onChange: (value: boolean) => void;
}) {
	return (
		<div className="flex items-center justify-between gap-5 py-3.5">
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
	description?: string;
	value: string;
	options: Array<[string, string]>;
	disabled?: boolean;
	onChange: (value: string) => void;
}) {
	return (
		<div className="flex flex-col gap-2.5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
			<SettingText label={label} description={description} />
			<div
				role="radiogroup"
				aria-label={label}
				className="inline-flex w-fit max-w-full flex-wrap items-center gap-1 rounded-xl bg-white/[0.04] p-1"
			>
				{options.map(([optionValue, optionLabel]) => {
					const active = value === optionValue;
					return (
						<button
							key={optionValue}
							type="button"
							role="radio"
							aria-checked={active}
							disabled={disabled}
							onClick={() => onChange(optionValue)}
							className={cn(
								"h-7 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/35 disabled:opacity-40",
								active
									? "bg-zinc-300 text-zinc-950 font-semibold"
									: "bg-transparent text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100",
							)}
						>
							{optionLabel}
						</button>
					);
				})}
			</div>
		</div>
	);
}

function SettingText({
	label,
	description,
}: {
	label: string;
	description?: string;
}) {
	return (
		<div className="min-w-0">
			<Label className="text-[13px] font-medium text-zinc-100">{label}</Label>
			{description && (
				<p className="mt-0.5 max-w-lg text-xs leading-relaxed text-zinc-500">
					{description}
				</p>
			)}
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
		<div className="flex items-center justify-between gap-4 py-3.5">
			<div className="min-w-0">
				<p className="text-[13px] font-medium text-zinc-100">{label}</p>
				<p className="mt-0.5 truncate font-mono text-xs text-zinc-500">
					{value}
				</p>
			</div>
			<Button
				variant="ghost"
				size="sm"
				className="shrink-0 rounded-lg bg-white/[0.06] text-xs font-medium text-zinc-200 hover:bg-white/[0.11] hover:text-white"
				onClick={onOpen}
			>
				<FolderOpen className="size-3.5" />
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
		<div className="flex items-center justify-between gap-4 py-3.5">
			<SettingText label={label} description={description} />
			<Button
				variant="ghost"
				size="sm"
				disabled={disabled}
				className="shrink-0 rounded-lg bg-white/[0.06] text-xs font-medium text-zinc-200 hover:bg-white/[0.11] hover:text-white"
				onClick={onClick}
			>
				{danger ? (
					<Trash2 className="size-3.5" />
				) : (
					<RotateCcw className="size-3.5" />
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
						disabled={!canConfirm}
						className="rounded-lg bg-zinc-300 text-xs font-semibold text-zinc-950 hover:bg-zinc-200"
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
