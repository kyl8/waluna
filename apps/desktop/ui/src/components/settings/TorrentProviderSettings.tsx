import { useQueryClient } from "@tanstack/react-query";
import {
	Check,
	KeyRound,
	Loader2,
	Pencil,
	Trash2,
	Wifi,
	X,
} from "lucide-react";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
	torrentProviderConfigKey,
	useTorrentProviderConfig,
} from "@/hooks/useTorrentProviderConfig";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
	type TorrentProviderConfig,
	type TorrentProviderId,
	testNekoBtConnectionFn,
	updateTorrentProviderConfigFn,
} from "@/server/torrent-providers";

export function TorrentProviderSettings() {
	const { t } = useI18n();
	const queryClient = useQueryClient();
	const apiKeyId = useId();
	const configQuery = useTorrentProviderConfig();
	const [config, setConfig] = useState<TorrentProviderConfig | null>(
		() => configQuery.data ?? null,
	);
	const [provider, setProvider] = useState<TorrentProviderId>(
		() => configQuery.data?.provider ?? "nekobt",
	);
	const [fallbackEnabled, setFallbackEnabled] = useState(
		() => configQuery.data?.fallback.enabled ?? true,
	);
	const [apiKey, setApiKey] = useState("");
	const [editingKey, setEditingKey] = useState(false);
	const [testState, setTestState] = useState<"idle" | "ok" | "error">("idle");
	const [busy, setBusy] = useState<"load" | "save" | "test" | null>(() =>
		configQuery.data ? null : "load",
	);

	useEffect(() => {
		if (configQuery.data) {
			setConfig(configQuery.data);
			setProvider(configQuery.data.provider);
			setFallbackEnabled(configQuery.data.fallback.enabled);
			setBusy((prev) => (prev === "load" ? null : prev));
		} else if (configQuery.isError) {
			toast.error(
				configQuery.error instanceof Error
					? configQuery.error.message
					: String(configQuery.error),
			);
			setBusy((prev) => (prev === "load" ? null : prev));
		}
	}, [configQuery.data, configQuery.isError, configQuery.error]);

	const configured = Boolean(config?.nekobt.apiKeyConfigured);
	const showInput = !configured || editingKey;

	async function save(clearApiKey = false) {
		if (
			!clearApiKey &&
			provider === "nekobt" &&
			!apiKey.trim() &&
			!configured
		) {
			toast.error(t("settingsTorrent.missingApiKey"));
			return;
		}
		setBusy("save");
		try {
			const next = await updateTorrentProviderConfigFn({
				data: {
					provider,
					fallbackEnabled: provider === "nekobt" && fallbackEnabled,
					apiKey: clearApiKey ? undefined : apiKey.trim() || undefined,
					clearApiKey,
				},
			});
			setConfig(next);
			queryClient.setQueryData(torrentProviderConfigKey, next);
			setApiKey("");
			setEditingKey(false);
			setTestState("idle");
			toast.success(
				clearApiKey
					? t("settingsTorrent.keyRemoved")
					: t("settingsTorrent.saved"),
			);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : String(error));
		} finally {
			setBusy(null);
		}
	}

	async function testConnection() {
		setBusy("test");
		setTestState("idle");
		try {
			const result = await testNekoBtConnectionFn({
				data: { apiKey: apiKey.trim() || undefined },
			});
			if (result.ok) {
				setTestState("ok");
				toast.success(result.message);
			} else {
				setTestState("error");
				toast.error(result.message);
			}
		} catch (error) {
			setTestState("error");
			toast.error(error instanceof Error ? error.message : String(error));
		} finally {
			setBusy(null);
		}
	}

	return (
		<section className="overflow-hidden rounded-2xl bg-white/[0.025]">
			<div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.05] px-5 py-4">
				<div className="flex items-center gap-3">
					<div className="flex size-8 items-center justify-center rounded-lg bg-white/[0.05] text-zinc-300">
						<KeyRound className="size-4" />
					</div>
					<div>
						<h3 className="text-sm font-semibold leading-tight text-zinc-100">
							{t("settingsTorrent.title")}
						</h3>
						<p className="mt-0.5 text-xs text-zinc-500">
							{t("settingsTorrent.description")}
						</p>
					</div>
				</div>
				<Button
					type="button"
					size="sm"
					disabled={busy !== null}
					onClick={() => void save(false)}
					className="rounded-lg bg-zinc-300 px-3.5 text-xs font-semibold text-zinc-950 hover:bg-zinc-200"
				>
					{busy === "save" ? t("common.saving") : t("common.save")}
				</Button>
			</div>

			<div className="space-y-3.5 p-5">
				<div className="grid gap-2.5 sm:grid-cols-2">
					{(
						[
							["nekobt", "nekoBT", t("settingsTorrent.nekobtDesc")],
							["nyaa", "Nyaa.si", t("settingsTorrent.nyaaDesc")],
						] as const
					).map(([value, label, description]) => {
						const active = provider === value;
						return (
							<button
								key={value}
								type="button"
								role="radio"
								aria-checked={active}
								onClick={() => setProvider(value)}
								className={cn(
									"flex items-start gap-3 rounded-xl p-3.5 text-left transition-colors",
									active
										? "bg-white/[0.09] ring-1 ring-white/15"
										: "bg-white/[0.03] hover:bg-white/[0.05]",
								)}
							>
								<span
									className={cn(
										"mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full transition-colors",
										active ? "bg-zinc-300" : "bg-white/[0.1]",
									)}
								>
									{active && (
										<span className="size-1.5 rounded-full bg-zinc-950" />
									)}
								</span>
								<div className="min-w-0">
									<p className="text-[13px] font-semibold text-zinc-100">
										{label}
									</p>
									<p className="mt-0.5 text-xs text-zinc-500">{description}</p>
								</div>
							</button>
						);
					})}
				</div>

				{provider === "nekobt" && (
					<div className="divide-y divide-white/[0.05] rounded-xl bg-white/[0.03] px-4">
						<div className="py-3.5">
							<div className="flex items-center justify-between gap-2">
								<label
									className="text-xs font-medium text-zinc-300"
									htmlFor={apiKeyId}
								>
									{t("settingsTorrent.apiKeyLabel")}
								</label>
								<span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-400">
									<span
										className={cn(
											"size-1.5 rounded-full",
											configured ? "bg-zinc-400" : "bg-zinc-700",
										)}
									/>
									{configured
										? t("settingsTorrent.statusActive")
										: t("settingsTorrent.statusNotConfigured")}
								</span>
							</div>

							{!showInput ? (
								<div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-black/45 px-3 py-2">
									<span className="font-mono text-xs tracking-widest text-zinc-500">
										••••••••••••••••
									</span>
									<div className="flex items-center gap-1.5">
										<button
											type="button"
											onClick={() => void testConnection()}
											disabled={busy !== null}
											className={cn(
												"inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-medium transition-colors disabled:opacity-45",
												testState === "ok"
													? "bg-white/[0.12] text-white"
													: "bg-white/[0.06] text-zinc-200 hover:bg-white/[0.11] hover:text-white",
											)}
										>
											{busy === "test" ? (
												<Loader2 className="size-3 animate-spin" />
											) : testState === "ok" ? (
												<Check className="size-3" />
											) : (
												<Wifi className="size-3" />
											)}
											{testState === "ok"
												? t("settingsTorrent.connected")
												: t("settingsTorrent.test")}
										</button>
										<button
											type="button"
											onClick={() => {
												setEditingKey(true);
												setTestState("idle");
											}}
											disabled={busy !== null}
											className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-white/[0.06] px-2.5 text-[11px] font-medium text-zinc-200 transition-colors hover:bg-white/[0.11] hover:text-white disabled:opacity-45"
										>
											<Pencil className="size-3" />
											{t("settingsTorrent.change")}
										</button>
										<button
											type="button"
											onClick={() => void save(true)}
											disabled={busy !== null}
											aria-label={t("settingsTorrent.removeKey")}
											title={t("settingsTorrent.removeKey")}
											className="inline-flex size-7 items-center justify-center rounded-lg bg-white/[0.04] text-zinc-500 transition-colors hover:bg-white/[0.1] hover:text-zinc-100 disabled:opacity-45"
										>
											<Trash2 className="size-3.5" />
										</button>
									</div>
								</div>
							) : (
								<div className="mt-2.5 flex items-center gap-1.5 rounded-xl bg-black/55 p-1.5">
									<input
										id={apiKeyId}
										type="password"
										autoComplete="off"
										value={apiKey}
										onChange={(event) => {
											setApiKey(event.target.value);
											setTestState("idle");
										}}
										placeholder={
											configured
												? t("settingsTorrent.placeholderNewKey")
												: t("settingsTorrent.placeholderKey")
										}
										className="h-8 min-w-0 flex-1 bg-transparent px-2.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 outline-none"
									/>
									<button
										type="button"
										onClick={() => void testConnection()}
										disabled={busy !== null || (!apiKey.trim() && !configured)}
										className={cn(
											"inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors disabled:opacity-40",
											testState === "ok"
												? "bg-white/[0.14] text-white"
												: "bg-white/[0.07] text-zinc-200 hover:bg-white/[0.12] hover:text-white",
										)}
									>
										{busy === "test" ? (
											<Loader2 className="size-3.5 animate-spin" />
										) : testState === "ok" ? (
											<Check className="size-3.5" />
										) : (
											<Wifi className="size-3.5" />
										)}
										{testState === "ok"
											? t("settingsTorrent.ok")
											: t("settingsTorrent.test")}
									</button>
									{configured && (
										<button
											type="button"
											onClick={() => {
												setEditingKey(false);
												setApiKey("");
												setTestState("idle");
											}}
											aria-label={t("common.cancel")}
											className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
										>
											<X className="size-3.5" />
										</button>
									)}
								</div>
							)}
						</div>

						<div className="flex items-center justify-between gap-4 py-3">
							<div className="min-w-0">
								<p className="text-xs font-medium text-zinc-200">
									{t("settingsTorrent.fallbackTitle")}
								</p>
								<p className="mt-0.5 text-[11px] text-zinc-500">
									{t("settingsTorrent.fallbackDesc")}
								</p>
							</div>
							<Switch
								aria-label={t("settingsTorrent.fallbackTitle")}
								checked={fallbackEnabled}
								onCheckedChange={setFallbackEnabled}
							/>
						</div>
					</div>
				)}
			</div>
		</section>
	);
}
