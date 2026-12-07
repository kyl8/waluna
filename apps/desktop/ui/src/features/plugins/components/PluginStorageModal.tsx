import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useDeletePluginStorage, usePluginStorage } from "@/hooks/usePlugins";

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
	const { data, isLoading, error } = usePluginStorage(pluginId, open);
	const deleteStorage = useDeletePluginStorage();
	const hasEntries = (data?.data?.length ?? 0) > 0;

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-h-[calc(100vh-4rem)] max-w-3xl overflow-hidden">
				<DialogHeader>
					<div className="flex items-center justify-between gap-3 pr-6">
						<div>
							<DialogTitle>Armazenamento - {pluginId}</DialogTitle>
							<DialogDescription>
								Chaves JSON persistidas via `waluna.storage.set`.
							</DialogDescription>
						</div>
						{hasEntries && (
							<Button
								variant="outline"
								size="xs"
								onClick={() => deleteStorage.mutate({ id: pluginId })}
								disabled={deleteStorage.isPending}
								className="gap-1.5 border-zinc-800 text-zinc-300 hover:text-red-300"
							>
								<Trash2 className="size-3" />
								Limpar tudo
							</Button>
						)}
					</div>
				</DialogHeader>
				<ScrollArea className="h-[420px] min-w-0 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950 p-3 font-mono text-[11px]">
					{isLoading && (
						<div className="flex items-center gap-2 text-zinc-500">
							<Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando...
						</div>
					)}
					{error && (
						<div className="text-red-300">
							Falha ao carregar armazenamento: {String(error)}
						</div>
					)}
					{!isLoading && !error && !hasEntries && (
						<div className="text-zinc-500">Armazenamento vazio.</div>
					)}
					<ul className="min-w-0 space-y-3">
						{data?.data.map((entry) => (
							<li
								key={entry.key}
								className="min-w-0 overflow-hidden rounded-md border border-zinc-900 bg-zinc-950 p-3"
							>
								<div className="mb-1 flex items-center justify-between gap-2">
									<div className="truncate text-emerald-300">
										{entry.key}.json
									</div>
									<button
										type="button"
										onClick={() =>
											deleteStorage.mutate({ id: pluginId, key: entry.key })
										}
										disabled={deleteStorage.isPending}
										title={`Remover ${entry.key}`}
										className="rounded p-1 text-zinc-500 transition hover:bg-zinc-900 hover:text-red-300"
									>
										<Trash2 className="size-3" />
									</button>
								</div>
								<pre className="max-w-full whitespace-pre-wrap break-all text-zinc-300">
									{JSON.stringify(entry.value, null, 2)}
								</pre>
							</li>
						))}
					</ul>
				</ScrollArea>
			</DialogContent>
		</Dialog>
	);
}
