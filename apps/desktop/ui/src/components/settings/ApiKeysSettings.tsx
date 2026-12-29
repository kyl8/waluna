import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, KeyRound, Loader2, Pencil, Trash2, Wifi, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
	API_KEY_DEFINITIONS,
	type ApiKeyName,
	type ApiKeyStatus,
	type ApiKeys,
	removeApiKey,
	setApiKeys,
} from "@/config/apiKeys";
import {
	apiKeyStatusQueryOptions,
	settingsQueryKeys,
} from "@/hooks/usePreloadSettings";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function ApiKeysSettings() {
	const { t } = useI18n();
	const queryClient = useQueryClient();
	const statusQuery = useQuery(apiKeyStatusQueryOptions());
	const [keys, setKeysState] = useState<ApiKeys>({});
	const [persistedStatus, setPersistedStatus] = useState<ApiKeyStatus>(
		() => statusQuery.data ?? {},
	);
	const [editing, setEditing] = useState<Partial<Record<ApiKeyName, boolean>>>(
		{},
	);
	const [testResult, setTestResult] = useState<
		Partial<Record<ApiKeyName, "ok" | "error">>
	>({});
	const [statusLoaded, setStatusLoaded] = useState(() =>
		Boolean(statusQuery.data),
	);
	const [savingKey, setSavingKey] = useState<ApiKeyName | null>(null);
	const [testing, setTesting] = useState<ApiKeyName | null>(null);

	useEffect(() => {
		if (statusQuery.data) {
			setPersistedStatus(statusQuery.data);
			setStatusLoaded(true);
		} else if (statusQuery.isError) {
			toast.error(errorMessage(statusQuery.error));
			setStatusLoaded(true);
		}
	}, [statusQuery.data, statusQuery.isError, statusQuery.error]);

	async function saveOne(name: ApiKeyName) {
		const value = keys[name]?.trim();
		if (!value) {
			toast.info(t("settingsKeys.enterKeyToSave"));
			return;
		}
		setSavingKey(name);
		try {
			const nextStatus = await setApiKeys({ [name]: value });
			setPersistedStatus(nextStatus);
			queryClient.setQueryData(settingsQueryKeys.apiKeyStatus, nextStatus);
			setKeysState((current) => ({ ...current, [name]: "" }));
			setEditing((current) => ({ ...current, [name]: false }));
			setTestResult((current) => ({ ...current, [name]: undefined }));
			toast.success(t("settingsKeys.saved"));
		} catch (error) {
			toast.error(errorMessage(error));
		} finally {
			setSavingKey(null);
		}
	}

	async function remove(name: ApiKeyName) {
		if (!persistedStatus[name]) {
			setKeysState((current) => ({ ...current, [name]: "" }));
			setEditing((current) => ({ ...current, [name]: false }));
			return;
		}
		setSavingKey(name);
		try {
			const nextStatus = await removeApiKey(name);
			setPersistedStatus(nextStatus);
			queryClient.setQueryData(settingsQueryKeys.apiKeyStatus, nextStatus);
			setKeysState((current) => ({ ...current, [name]: "" }));
			setEditing((current) => ({ ...current, [name]: false }));
			setTestResult((current) => ({ ...current, [name]: undefined }));
			toast.success(t("settingsKeys.removed"));
		} catch (error) {
			toast.error(errorMessage(error));
		} finally {
			setSavingKey(null);
		}
	}

	async function test(name: ApiKeyName) {
		setTesting(name);
		setTestResult((current) => ({ ...current, [name]: undefined }));
		try {
			const { invoke } = await import("@tauri-apps/api/core");
			const result = await invoke<{
				ok?: boolean;
				status?: number;
				error?: string;
			}>("waluna_test_api_key", {
				name,
				value: keys[name]?.trim() || null,
			});
			if (!result.ok) {
				throw new Error(
					result.error ||
						t("settingsKeys.httpError", {
							status: result.status ?? t("settingsKeys.invalidStatus"),
						}),
				);
			}
			setTestResult((current) => ({ ...current, [name]: "ok" }));
			toast.success(t("settingsKeys.connectionValidated"));
		} catch (error) {
			setTestResult((current) => ({ ...current, [name]: "error" }));
			toast.error(errorMessage(error));
		} finally {
			setTesting(null);
		}
	}

	return (
		<section className="overflow-hidden rounded-2xl bg-white/[0.025]">
			<div className="flex items-center gap-3 border-b border-white/[0.05] px-5 py-4">
				<div className="flex size-8 items-center justify-center rounded-lg bg-white/[0.05] text-zinc-300">
					<KeyRound className="size-4" />
				</div>
				<div>
					<h2 className="text-sm font-semibold leading-tight text-zinc-100">
						{t("settingsKeys.title")}
					</h2>
					<p className="mt-0.5 text-xs text-zinc-500">
						{t("settingsKeys.description")}
					</p>
				</div>
			</div>

			<div className="divide-y divide-white/[0.05] px-5">
				{API_KEY_DEFINITIONS.map((definition) => {
					const configured = Boolean(persistedStatus[definition.name]);
					const isEditing = !configured || Boolean(editing[definition.name]);
					const isSaving = savingKey === definition.name;
					const isTesting = testing === definition.name;
					const draft = keys[definition.name] || "";
					const result = testResult[definition.name];
					const description =
						definition.name === "fanartTv"
							? t("settingsKeys.desc.fanartTv")
							: definition.name === "tmdb"
								? t("settingsKeys.desc.tmdb")
								: definition.description;

					return (
						<div key={definition.name} className="py-4">
							<div className="flex items-center justify-between gap-3">
								<div className="min-w-0">
									<p className="text-[13px] font-semibold text-zinc-100">
										{definition.label}
									</p>
									<p className="mt-0.5 text-xs text-zinc-500">{description}</p>
								</div>
								<span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-zinc-400">
									<span
										className={cn(
											"size-1.5 rounded-full",
											configured ? "bg-zinc-400" : "bg-zinc-700",
										)}
									/>
									{configured
										? t("settingsKeys.statusActive")
										: t("common.optional")}
								</span>
							</div>

							{!isEditing ? (
								<div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-black/45 px-3 py-2">
									<span className="font-mono text-xs tracking-widest text-zinc-500">
										••••••••••••••••
									</span>
									<div className="flex items-center gap-1.5">
										<button
											type="button"
											onClick={() => void test(definition.name)}
											disabled={isTesting || isSaving}
											className={cn(
												"inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-medium transition-colors disabled:opacity-45",
												result === "ok"
													? "bg-white/[0.14] text-white"
													: "bg-white/[0.06] text-zinc-200 hover:bg-white/[0.11] hover:text-white",
											)}
										>
											{isTesting ? (
												<Loader2 className="size-3 animate-spin" />
											) : result === "ok" ? (
												<Check className="size-3" />
											) : (
												<Wifi className="size-3" />
											)}
											{result === "ok"
												? t("settingsKeys.connected")
												: t("settingsKeys.test")}
										</button>
										<button
											type="button"
											onClick={() => {
												setEditing((current) => ({
													...current,
													[definition.name]: true,
												}));
												setTestResult((current) => ({
													...current,
													[definition.name]: undefined,
												}));
											}}
											disabled={isSaving}
											className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-white/[0.06] px-2.5 text-[11px] font-medium text-zinc-200 transition-colors hover:bg-white/[0.11] hover:text-white disabled:opacity-45"
										>
											<Pencil className="size-3" />
											{t("settingsKeys.change")}
										</button>
										<button
											type="button"
											onClick={() => void remove(definition.name)}
											disabled={isSaving}
											aria-label={t("settingsKeys.removeAria", {
												label: definition.label,
											})}
											title={t("settingsKeys.removeTitle")}
											className="inline-flex size-7 items-center justify-center rounded-lg bg-white/[0.04] text-zinc-500 transition-colors hover:bg-white/[0.1] hover:text-zinc-100 disabled:opacity-45"
										>
											<Trash2 className="size-3.5" />
										</button>
									</div>
								</div>
							) : (
								<div className="mt-3 flex flex-wrap items-center gap-1.5 rounded-xl bg-black/55 p-1.5">
									<input
										type="password"
										autoComplete="off"
										value={draft}
										onChange={(event) => {
											setKeysState((current) => ({
												...current,
												[definition.name]: event.target.value,
											}));
											setTestResult((current) => ({
												...current,
												[definition.name]: undefined,
											}));
										}}
										onKeyDown={(event) => {
											if (event.key === "Enter" && draft.trim()) {
												event.preventDefault();
												void saveOne(definition.name);
											}
										}}
										placeholder={
											configured
												? t("settingsKeys.placeholderNewKey")
												: t("settingsKeys.placeholderKey")
										}
										className="h-8 min-w-[180px] flex-1 bg-transparent px-2.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 outline-none"
									/>
									<button
										type="button"
										onClick={() => void test(definition.name)}
										disabled={
											isTesting || (!configured && !draft.trim())
										}
										className={cn(
											"inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors disabled:opacity-40",
											result === "ok"
												? "bg-white/[0.14] text-white"
												: "bg-white/[0.07] text-zinc-200 hover:bg-white/[0.12] hover:text-white",
										)}
									>
										{isTesting ? (
											<Loader2 className="size-3.5 animate-spin" />
										) : result === "ok" ? (
											<Check className="size-3.5" />
										) : (
											<Wifi className="size-3.5" />
										)}
										{result === "ok"
											? t("settingsKeys.ok")
											: t("settingsKeys.test")}
									</button>
									<button
										type="button"
										onClick={() => void saveOne(definition.name)}
										disabled={isSaving || !statusLoaded || !draft.trim()}
										className="inline-flex h-8 shrink-0 items-center rounded-lg bg-zinc-300 px-3 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-40"
									>
										{isSaving ? t("common.saving") : t("common.save")}
									</button>
									{configured && (
										<button
											type="button"
											onClick={() => {
												setEditing((current) => ({
													...current,
													[definition.name]: false,
												}));
												setKeysState((current) => ({
													...current,
													[definition.name]: "",
												}));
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
					);
				})}
			</div>
		</section>
	);
}

function errorMessage(error: unknown) {
	return error instanceof Error ? error.message : String(error);
}
