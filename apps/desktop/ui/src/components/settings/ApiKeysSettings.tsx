import { KeyRound } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	API_KEY_DEFINITIONS,
	type ApiKeyName,
	type ApiKeyStatus,
	type ApiKeys,
	getPersistedApiKeyStatus,
	removeApiKey,
	setApiKeys,
} from "@/config/apiKeys";
import { cn } from "@/lib/utils";

export function ApiKeysSettings() {
	const [keys, setKeysState] = useState<ApiKeys>({});
	const [persistedStatus, setPersistedStatus] = useState<ApiKeyStatus>({});
	const [statusLoaded, setStatusLoaded] = useState(false);
	const [saving, setSaving] = useState(false);
	const [testing, setTesting] = useState<ApiKeyName | null>(null);

	useEffect(() => {
		let cancelled = false;
		void getPersistedApiKeyStatus()
			.then((status) => {
				if (!cancelled) setPersistedStatus(status);
			})
			.catch((error) => {
				if (!cancelled) toast.error(errorMessage(error));
			})
			.finally(() => {
				if (!cancelled) setStatusLoaded(true);
			});
		return () => {
			cancelled = true;
		};
	}, []);

	async function save() {
		const pending = Object.fromEntries(
			Object.entries(keys).filter(([, value]) => value?.trim()),
		) as ApiKeys;
		if (Object.keys(pending).length === 0) {
			toast.info("Informe uma nova chave para salvar");
			return;
		}

		setSaving(true);
		try {
			setPersistedStatus(await setApiKeys(pending));
			setKeysState({});
			toast.success("API keys salvas no backend nativo");
		} catch (error) {
			toast.error(errorMessage(error));
		} finally {
			setSaving(false);
		}
	}

	async function remove(name: ApiKeyName) {
		if (!persistedStatus[name]) {
			setKeysState((current) => ({ ...current, [name]: "" }));
			return;
		}
		setSaving(true);
		try {
			setPersistedStatus(await removeApiKey(name));
			setKeysState((current) => ({ ...current, [name]: "" }));
			toast.success("Chave removida do backend");
		} catch (error) {
			toast.error(errorMessage(error));
		} finally {
			setSaving(false);
		}
	}

	async function test(name: ApiKeyName) {
		setTesting(name);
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
					result.error || `Resposta HTTP ${result.status ?? "inválida"}`,
				);
			}
			toast.success("Conexão realizada com sucesso");
		} catch (error) {
			toast.error(errorMessage(error));
		} finally {
			setTesting(null);
		}
	}

	return (
		<section className="rounded-xl border border-zinc-900 bg-zinc-950/70 p-5">
			<div className="mb-5 flex items-center gap-3">
				<div className="flex size-10 items-center justify-center rounded-lg bg-red-950/35 text-red-200 ring-1 ring-red-500/20">
					<KeyRound className="size-5" />
				</div>
				<div>
					<h2 className="text-base font-bold text-zinc-100">Metadados</h2>
					<p className="mt-1 text-sm text-zinc-500">
						As chaves ficam somente no backend nativo e nunca são exibidas.
					</p>
				</div>
			</div>

			<div className="grid gap-3">
				{API_KEY_DEFINITIONS.map((definition) => {
					const configured = Boolean(persistedStatus[definition.name]);
					return (
						<div
							key={definition.name}
							className="rounded-lg border border-white/8 bg-black/20 p-4"
						>
							<div className="mb-3 flex flex-wrap items-start justify-between gap-3">
								<div>
									<p className="text-sm font-semibold text-zinc-100">
										{definition.label}
									</p>
									<p className="mt-1 text-xs leading-5 text-zinc-500">
										{definition.description}
									</p>
								</div>
								<span
									className={cn(
										"rounded-full px-2.5 py-1 text-[11px] font-bold",
										configured
											? "bg-red-500/15 text-red-100"
											: "bg-zinc-900 text-zinc-400",
									)}
								>
									{configured ? "Configurada" : "Não configurada"}
								</span>
							</div>
							<div className="flex flex-col gap-2 sm:flex-row">
								<Input
									type="password"
									autoComplete="off"
									value={keys[definition.name] || ""}
									onChange={(event) =>
										setKeysState((current) => ({
											...current,
											[definition.name]: event.target.value,
										}))
									}
									placeholder={
										configured
											? "Configurada — informe apenas para substituir"
											: "Não configurada"
									}
									className="border-zinc-800 bg-zinc-950 text-zinc-100"
								/>
								<Button
									type="button"
									variant="ghost"
									onClick={() => void remove(definition.name)}
									disabled={saving || (!configured && !keys[definition.name])}
									className="rounded-md border border-zinc-800 bg-zinc-950 text-zinc-400 hover:bg-zinc-900 hover:text-white"
								>
									Remover
								</Button>
								<Button
									type="button"
									variant="outline"
									onClick={() => void test(definition.name)}
									disabled={
										testing !== null || (!configured && !keys[definition.name])
									}
									className="rounded-md border-zinc-800 bg-zinc-950 text-zinc-100 hover:bg-zinc-900 hover:text-white"
								>
									{testing === definition.name ? "Testando…" : "Testar"}
								</Button>
							</div>
						</div>
					);
				})}
			</div>

			<div className="mt-5 flex justify-end">
				<Button
					type="button"
					onClick={save}
					disabled={saving || !statusLoaded}
					className="rounded-md bg-red-600 text-white hover:bg-red-500"
				>
					{saving ? "Salvando…" : "Salvar novas chaves"}
				</Button>
			</div>
		</section>
	);
}

function errorMessage(error: unknown) {
	return error instanceof Error ? error.message : String(error);
}
