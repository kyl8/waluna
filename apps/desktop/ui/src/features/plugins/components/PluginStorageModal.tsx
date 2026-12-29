import { Loader2, Trash2 } from "lucide-react";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { MonokaiJson } from "@/components/ui/monokai-json";
import { useDeletePluginStorage, usePluginStorage } from "@/hooks/usePlugins";
import { useI18n } from "@/lib/i18n";

interface PluginStorageModalProps {
	pluginId: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

export function PluginStorageModal({
	pluginId,
	open,
	onOpenChange,
}: PluginStorageModalProps) {
	const { t } = useI18n();
	const { data, isLoading, error } = usePluginStorage(pluginId, open);
	const deleteStorage = useDeletePluginStorage();
	const hasEntries = (data?.data?.length ?? 0) > 0;

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-h-[calc(100vh-4rem)] max-w-2xl overflow-hidden border-0 bg-zinc-950 text-zinc-100 shadow-2xl">
				<DialogHeader>
					<div className="flex items-center justify-between gap-3 pr-7">
						<div className="flex min-w-0 items-center gap-2">
							<DialogTitle className="truncate text-base font-semibold text-zinc-100">
								{pluginId}
							</DialogTitle>
							<span className="rounded-md bg-white/[0.05] px-2 py-0.5 text-[11px] font-medium text-zinc-400">
								{t("plugins.card.storage")}
							</span>
						</div>
						{hasEntries && (
							<button
								type="button"
								onClick={() => deleteStorage.mutate({ id: pluginId })}
								disabled={deleteStorage.isPending}
								className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-white/[0.04] px-2.5 text-xs font-medium text-zinc-400 transition hover:bg-red-500/15 hover:text-red-300 disabled:opacity-50"
							>
								<Trash2 className="size-3" />
								{t("plugins.storage.clearAll")}
							</button>
						)}
					</div>
				</DialogHeader>

				<div className="player-settings-scrollbar h-[55vh] max-h-[460px] min-w-0 overflow-y-auto rounded-xl bg-white/[0.02] p-2.5 font-mono text-[11.5px]">
					{isLoading && (
						<div className="flex items-center gap-2 p-2 text-zinc-500">
							<Loader2 className="size-3.5 animate-spin" />
							{t("common.loading")}
						</div>
					)}
					{error && (
						<div className="p-2 text-red-400">
							{t("plugins.storage.loadError", { error: String(error) })}
						</div>
					)}
					{!isLoading && !error && !hasEntries && (
						<div className="p-2 text-zinc-500">
							{t("plugins.storage.empty")}
						</div>
					)}
					<ul className="min-w-0 space-y-2">
						{data?.data.map((entry) => (
							<li
								key={entry.key}
								className="min-w-0 overflow-hidden rounded-lg bg-white/[0.025] p-3"
							>
								<div className="mb-1.5 flex items-center justify-between gap-2">
									<span className="truncate text-xs font-medium text-[#a6e22e]">
										{entry.key}.json
									</span>
									<button
										type="button"
										onClick={() =>
											deleteStorage.mutate({ id: pluginId, key: entry.key })
										}
										disabled={deleteStorage.isPending}
										title={t("plugins.storage.removeKeyTitle", {
											key: entry.key,
										})}
										aria-label={t("plugins.storage.removeKeyTitle", {
											key: entry.key,
										})}
										className="rounded-md p-1 text-zinc-500 transition hover:bg-red-500/15 hover:text-red-300"
									>
										<Trash2 className="size-3.5" />
									</button>
								</div>
								<pre className="max-w-full overflow-x-auto whitespace-pre-wrap break-words leading-relaxed">
									<MonokaiJson value={JSON.stringify(entry.value, null, 2)} />
								</pre>
							</li>
						))}
					</ul>
				</div>
			</DialogContent>
		</Dialog>
	);
}
