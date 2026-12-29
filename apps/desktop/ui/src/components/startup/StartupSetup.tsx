import { useState } from "react";
import { toast } from "sonner";
import {
	API_KEY_DEFINITIONS,
	type ApiKeys,
	setApiKeys,
	setApiSetupCompleted,
} from "@/config/apiKeys";
import { useI18n } from "@/lib/i18n";

export function StartupSetup({ onComplete }: { onComplete: () => void }) {
	const { t } = useI18n();
	const [keys, setKeysState] = useState<ApiKeys>({});
	const [saving, setSaving] = useState(false);

	async function finish(nextKeys: ApiKeys) {
		setSaving(true);
		try {
			const hasAnyKey = Object.values(nextKeys).some(
				(value) => typeof value === "string" && value.trim().length > 0,
			);
			if (hasAnyKey) {
				await setApiKeys(nextKeys);
			}
			setApiSetupCompleted(true);
			onComplete();
		} catch (error) {
			toast.error(
				error instanceof Error
					? error.message
					: t("startup.apiKeysSaveError"),
			);
		} finally {
			setSaving(false);
		}
	}

	return (
		<div className="flex min-h-dvh items-center justify-center bg-zinc-950 px-6 py-10 text-zinc-100">
			<main className="w-full max-w-lg space-y-6">
				<header className="flex items-center gap-3.5">
					<img
						src="/brand/icon.svg"
						alt="Waluna"
						className="size-10 rounded-xl object-cover"
					/>
					<div>
						<h1 className="text-lg font-semibold tracking-tight text-zinc-50">
							{t("startup.integrationsTitle")}
						</h1>
						<p className="text-xs text-zinc-500">
							{t("startup.integrationsSubtitle")}
						</p>
					</div>
				</header>

				<div className="space-y-3 rounded-2xl bg-white/[0.03] p-5">
					{API_KEY_DEFINITIONS.map((definition) => {
						const description =
							definition.name === "fanartTv"
								? t("settingsKeys.desc.fanartTv")
								: definition.name === "tmdb"
									? t("settingsKeys.desc.tmdb")
									: definition.description;
						return (
							<label
								key={definition.name}
								className="block rounded-xl bg-white/[0.025] p-3.5 transition-colors hover:bg-white/[0.04]"
							>
								<div className="mb-2 flex items-baseline justify-between gap-3">
									<span className="text-sm font-medium text-zinc-100">
										{t("startup.apiKeyLabel", { label: definition.label })}
									</span>
									<span className="text-[11px] text-zinc-500">
										{keys[definition.name]
											? t("startup.configured")
											: t("common.optional")}
									</span>
								</div>
								<p className="mb-2.5 text-xs leading-relaxed text-zinc-500">
									{description}
								</p>
								<input
									type="password"
									value={keys[definition.name] || ""}
									onChange={(event) =>
										setKeysState((current) => ({
											...current,
											[definition.name]: event.target.value,
										}))
									}
									placeholder={t("startup.pasteKeyPlaceholder")}
									className="h-10 w-full rounded-lg bg-zinc-950/90 px-3 text-sm text-zinc-100 placeholder:text-zinc-600 outline-none transition focus:bg-zinc-950"
								/>
							</label>
						);
					})}
				</div>

				<div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
					<button
						type="button"
						onClick={() => finish({})}
						disabled={saving}
						className="h-10 rounded-lg px-4 text-sm font-medium text-zinc-400 transition hover:bg-white/[0.05] hover:text-zinc-200 disabled:opacity-50"
					>
						{t("startup.skipForNow")}
					</button>
					<button
						type="button"
						onClick={() => finish(keys)}
						disabled={saving}
						className="h-10 rounded-lg bg-zinc-300 px-5 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-50"
					>
						{saving ? t("common.saving") : t("startup.saveAndContinue")}
					</button>
				</div>
			</main>
		</div>
	);
}
