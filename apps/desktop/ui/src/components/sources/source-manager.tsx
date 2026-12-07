import { Globe } from "lucide-react";
import { toast } from "sonner";
import {
	useClearSourceCache,
	useClearSourceMatches,
	useDeleteSource,
	useDisableSource,
	useEnableSource,
	useSources,
} from "@/hooks/useSources";
import type { SourceInfo } from "@/server/sources";
import { SourceCard } from "./source-card";

const rowSkeletonSlots = ["source-a", "source-b", "source-c", "source-d"];

export function SourceManager() {
	const { data, isLoading, error } = useSources();
	const { mutate: enableSource } = useEnableSource();
	const { mutate: disableSource } = useDisableSource();
	const { mutate: deleteSource } = useDeleteSource();
	const clearCache = useClearSourceCache();
	const clearMatches = useClearSourceMatches();

	const handleToggle = (id: string, shouldEnable: boolean) => {
		if (shouldEnable) {
			enableSource(id, {
				onSuccess: () => toast.success(`Source "${id}" habilitada`),
				onError: (err) => toast.error(`Erro: ${String(err)}`),
			});
		} else {
			disableSource(id, {
				onSuccess: () => toast.success(`Source "${id}" desabilitada`),
				onError: (err) => toast.error(`Erro: ${String(err)}`),
			});
		}
	};

	const handleDelete = (id: string) => {
		deleteSource(id, {
			onSuccess: () => toast.success(`Source "${id}" removida`),
			onError: (err) => toast.error(`Erro: ${String(err)}`),
		});
	};

	if (isLoading)
		return (
			<div className="space-y-3" aria-busy="true">
				{rowSkeletonSlots.map((slot) => (
					<SourceCard key={slot} loading />
				))}
			</div>
		);

	if (error) {
		return (
			<div className="flex flex-col items-center justify-center rounded-lg border border-zinc-900 bg-zinc-950 px-6 py-16 text-zinc-500">
				<Globe className="mb-3 h-8 w-8 text-red-300" />
				<p className="text-sm font-semibold text-zinc-100">
					Falha ao carregar sources
				</p>
			</div>
		);
	}

	const sources = data?.data || [];
	return (
		<div className="sources-reveal space-y-4">
			{sources.length > 0 && (
				<div className="space-y-2">
					{sources.map((source: SourceInfo) => (
						<SourceCard
							key={source.id}
							source={source}
							onToggle={handleToggle}
							onDelete={handleDelete}
							onClearCache={(id) =>
								clearCache.mutate(id, {
									onSuccess: () =>
										toast.success(`Cache da source "${id}" limpo`),
									onError: (err) => toast.error(`Erro: ${String(err)}`),
								})
							}
							onClearMatches={(id) =>
								clearMatches.mutate(id, {
									onSuccess: () =>
										toast.success(`Matches da source "${id}" removidos`),
									onError: (err) => toast.error(`Erro: ${String(err)}`),
								})
							}
						/>
					))}
				</div>
			)}

			{sources.length === 0 && (
				<div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-zinc-900 bg-zinc-950 py-16 text-zinc-500">
					<Globe className="mb-3 h-10 w-10 opacity-20" />
					<p className="text-sm font-medium">Nenhuma source configurada</p>
				</div>
			)}
		</div>
	);
}
