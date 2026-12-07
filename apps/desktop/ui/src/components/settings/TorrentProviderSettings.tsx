import { useQueryClient } from "@tanstack/react-query";
import { KeyRound, Loader2 } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { torrentProviderConfigKey } from "@/hooks/useTorrentProviderConfig";
import { cn } from "@/lib/utils";
import {
	getTorrentProviderConfigFn,
	type TorrentProviderConfig,
	type TorrentProviderId,
	testNekoBtConnectionFn,
	updateTorrentProviderConfigFn,
} from "@/server/torrent-providers";

export function TorrentProviderSettings() {
	const queryClient = useQueryClient();
	const apiKeyId = useId();
	const [config, setConfig] = useState<TorrentProviderConfig | null>(null);
	const [provider, setProvider] = useState<TorrentProviderId>("nekobt");
	const [fallbackEnabled, setFallbackEnabled] = useState(true);
	const [apiKey, setApiKey] = useState("");
	const [busy, setBusy] = useState<"load" | "save" | "test" | null>("load");

	useEffect(() => {
		getTorrentProviderConfigFn()
			.then((next) => {
				setConfig(next);
				queryClient.setQueryData(torrentProviderConfigKey, next);
				setProvider(next.provider);
				setFallbackEnabled(next.fallback.enabled);
			})
			.catch((error) =>
				toast.error(error instanceof Error ? error.message : String(error)),
			)
			.finally(() => setBusy(null));
	}, [queryClient]);

	async function save(clearApiKey = false) {
		if (
			!clearApiKey &&
			provider === "nekobt" &&
			!apiKey.trim() &&
			!config?.nekobt.apiKeyConfigured
		) {
			toast.error("Informe a API key do nekoBT.");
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
			toast.success("Fonte de torrents salva.");
		} catch (error) {
			toast.error(error instanceof Error ? error.message : String(error));
		} finally {
			setBusy(null);
		}
	}

	async function testConnection() {
		setBusy("test");
		try {
			const result = await testNekoBtConnectionFn({
				data: { apiKey: apiKey.trim() || undefined },
			});
			if (result.ok) toast.success(result.message);
			else toast.error(result.message);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : String(error));
		} finally {
			setBusy(null);
		}
	}

	return (
		<div className="rounded-lg border border-zinc-900 bg-zinc-950/70 p-5">
			<div className="mb-5 flex items-center gap-3">
				<div className="flex size-10 items-center justify-center rounded-lg bg-red-950/35 text-red-200 ring-1 ring-red-500/20">
					<KeyRound className="size-5" />
				</div>
				<div>
					<h3 className="text-base font-bold text-zinc-100">
						Fonte de torrents
					</h3>
					<p className="mt-1 text-sm text-zinc-500">
						nekoBT completo; Nyaa.si como fallback simples.
					</p>
				</div>
			</div>

			<div className="grid gap-3 sm:grid-cols-2">
				{(
					[
						[
							"nekobt",
							"nekoBT",
							"Filtros e metadados avançados. Requer API key.",
						],
						["nyaa", "Nyaa.si", "Fonte simples, sem API key."],
					] as const
				).map(([value, label, description]) => (
					<label
						key={value}
						className={cn(
							"cursor-pointer rounded-lg border p-4",
							provider === value
								? "border-red-500/50 bg-red-950/20"
								: "border-zinc-800 bg-black/20",
						)}
					>
						<div className="flex gap-3">
							<input
								type="radio"
								name="torrent-provider"
								value={value}
								checked={provider === value}
								onChange={() => setProvider(value)}
								className="accent-red-600"
							/>
							<div>
								<p className="text-sm font-semibold text-zinc-100">{label}</p>
								<p className="mt-1 text-xs text-zinc-500">{description}</p>
							</div>
						</div>
					</label>
				))}
			</div>

			{provider === "nekobt" && (
				<div className="mt-4 rounded-lg border border-zinc-800 bg-black/20 p-4">
					<label
						className="text-xs font-semibold text-zinc-400"
						htmlFor={apiKeyId}
					>
						API Key
					</label>
					<div className="mt-2 flex flex-col gap-2 sm:flex-row">
						<Input
							id={apiKeyId}
							type="password"
							autoComplete="off"
							value={apiKey}
							onChange={(event) => setApiKey(event.target.value)}
							placeholder={
								config?.nekobt.apiKeyConfigured
									? "Configurada — informe apenas para substituir"
									: "API key do nekoBT"
							}
							className="border-zinc-800 bg-zinc-950"
						/>
						<Button
							type="button"
							variant="outline"
							onClick={testConnection}
							disabled={busy !== null}
							className="border-zinc-800 bg-zinc-950"
						>
							{busy === "test" && <Loader2 className="size-4 animate-spin" />}{" "}
							Testar conexão
						</Button>
					</div>
					<label className="mt-4 flex items-center gap-2 text-xs font-semibold text-zinc-300">
						<input
							type="checkbox"
							checked={fallbackEnabled}
							onChange={(event) => setFallbackEnabled(event.target.checked)}
							className="accent-red-600"
						/>
						Usar Nyaa.si quando o nekoBT estiver indisponível
					</label>
				</div>
			)}

			<div className="mt-5 flex justify-end gap-2">
				{config?.nekobt.apiKeyConfigured && provider === "nekobt" && (
					<Button
						type="button"
						variant="ghost"
						disabled={busy !== null}
						onClick={() => save(true)}
					>
						Remover chave
					</Button>
				)}
				<Button
					type="button"
					disabled={busy !== null}
					onClick={() => save(false)}
					className="bg-red-600 text-white hover:bg-red-500"
				>
					{busy === "save" ? "Salvando..." : "Salvar"}
				</Button>
			</div>
		</div>
	);
}
