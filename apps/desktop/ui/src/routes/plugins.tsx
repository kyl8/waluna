import { createFileRoute } from "@tanstack/react-router";
import { Puzzle } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { PluginCard } from "@/features/plugins/components/PluginCard";
import {
	type PluginFilter,
	PluginsHeader,
} from "@/features/plugins/components/PluginsHeader";
import { usePlugins, useReloadPlugins } from "@/hooks/usePlugins";

export const Route = createFileRoute("/plugins")({ component: PluginsPage });

const LOADING_PLUGINS = ["plugin-a", "plugin-b", "plugin-c"];

function PluginsPage() {
	const { data, isLoading, error, refetch } = usePlugins();
	const reload = useReloadPlugins();
	const [filter, setFilter] = useState<PluginFilter>("all");
	const [search, setSearch] = useState("");

	const plugins = data?.data ?? [];
	const activeCount = useMemo(
		() => plugins.filter((plugin) => plugin.enabled).length,
		[plugins],
	);
	const disabledCount = plugins.length - activeCount;
	const errorCount = useMemo(
		() =>
			plugins.filter(
				(plugin) =>
					Boolean(plugin.lastError) || plugin.runtimeStatus === "error",
			).length,
		[plugins],
	);

	const filteredPlugins = useMemo(() => {
		const term = search.trim().toLowerCase();
		const sorted = [...plugins].sort((a, b) => {
			if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
			return a.name.localeCompare(b.name, "pt-BR");
		});

		return sorted.filter((plugin) => {
			const hasError =
				Boolean(plugin.lastError) || plugin.runtimeStatus === "error";
			if (filter === "active" && !plugin.enabled) return false;
			if (filter === "disabled" && plugin.enabled) return false;
			if (filter === "error" && !hasError) return false;

			if (!term) return true;
			const haystack =
				`${plugin.name} ${plugin.id} ${plugin.description ?? ""} ${plugin.author ?? ""}`.toLowerCase();
			return haystack.includes(term);
		});
	}, [filter, plugins, search]);

	const handleReload = () => {
		reload.mutate(undefined, {
			onSuccess: (response) => {
				if (response.errors.length > 0) {
					toast.warning(
						`Recarregamento com avisos: ${response.errors.length} erro(s) nos manifestos`,
					);
				} else {
					toast.success(
						`Plugins atualizados: ${response.loaded} ativo(s), ${response.disabled} desativado(s)`,
					);
				}
				refetch();
			},
			onError: (err) => toast.error(`Erro ao recarregar: ${String(err)}`),
		});
	};

	return (
		<div className="min-h-screen text-zinc-100">
			<div className="waluna-page-gutter mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 py-10">
				<PluginsHeader
					count={plugins.length}
					activeCount={activeCount}
					disabledCount={disabledCount}
					errorCount={errorCount}
					filter={filter}
					search={search}
					onFilterChange={setFilter}
					onSearchChange={setSearch}
					onReload={handleReload}
					reloading={reload.isPending}
				/>

				{isLoading && (
					<div className="divide-y divide-white/[0.05]" aria-busy="true">
						{LOADING_PLUGINS.map((slot) => (
							<PluginCard key={slot} loading />
						))}
					</div>
				)}

				{error && (
					<div className="flex flex-col items-center justify-center py-16 text-center text-zinc-500">
						<Puzzle className="mb-3 h-7 w-7 text-red-400/80" />
						<p className="text-sm font-medium text-zinc-200">
							Falha ao carregar plugins
						</p>
						<p className="mt-1 text-xs">{String(error)}</p>
					</div>
				)}

				{!isLoading && !error && plugins.length === 0 && <EmptyPluginState />}

				{!isLoading &&
					!error &&
					plugins.length > 0 &&
					filteredPlugins.length === 0 && (
						<div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
							<p className="text-sm text-zinc-400">
								Nenhum plugin encontrado para o filtro atual.
							</p>
							<button
								type="button"
								onClick={() => {
									setFilter("all");
									setSearch("");
								}}
								className="rounded-lg bg-white/[0.06] px-3.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/[0.1]"
							>
								Limpar filtros
							</button>
						</div>
					)}

				{!isLoading && !error && filteredPlugins.length > 0 && (
					<div className="divide-y divide-white/[0.05]">
						{filteredPlugins.map((plugin) => (
							<PluginCard key={plugin.id} plugin={plugin} />
						))}
					</div>
				)}
			</div>
		</div>
	);
}

function EmptyPluginState() {
	return (
		<div className="flex flex-col items-center justify-center py-16 text-center text-zinc-500">
			<Puzzle className="mb-3 h-8 w-8 opacity-25" />
			<p className="text-sm font-medium text-zinc-200">
				Nenhum plugin instalado
			</p>
			<p className="mt-1 max-w-md text-xs leading-relaxed">
				Adicione um diretório com <code className="font-mono">plugin.json</code>{" "}
				em <code className="font-mono">cache/plugins</code> ou em{" "}
				<code className="font-mono">./plugins</code>.
			</p>
		</div>
	);
}
