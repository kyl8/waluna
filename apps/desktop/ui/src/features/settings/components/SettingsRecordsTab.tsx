import {
	ChevronDown,
	Cpu,
	Database,
	Download,
	HardDrive,
	ListChecks,
	Monitor,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Switch } from "@/components/ui/switch";
import {
	setDebugHudVisible,
	setDebugModeEnabled,
	useDebugModeState,
} from "@/lib/debug-mode";
import {
	type ObservabilitySnapshot,
	type ObservabilityTask,
	useObservabilitySnapshot,
} from "@/lib/observability-store";
import {
	type GpuDiagnostics,
	getRuntimeGpuDiagnostics,
} from "@/lib/runtime-performance-debug";
import { cn } from "@/lib/utils";
import { getApiUrl } from "@/server/utils";

type RecordsSubTab = "tasks" | "storage" | "system";

const SUB_TABS: Array<{
	id: RecordsSubTab;
	label: string;
	icon: typeof ListChecks;
}> = [
	{ id: "tasks", label: "Tarefas", icon: ListChecks },
	{ id: "storage", label: "Cache & DB", icon: Database },
	{ id: "system", label: "Sistema", icon: Monitor },
];

export function SettingsRecordsTab() {
	const [subTab, setSubTab] = useState<RecordsSubTab>("tasks");
	const snapshot = useObservabilitySnapshot();
	const activeCount = snapshot.tasks.filter(
		(task) => !isTerminal(task.status),
	).length;
	const isWorking = snapshot.state === "working" && activeCount > 0;

	return (
		<div className="waluna-panel-enter flex w-full min-w-0 flex-col gap-5">
			<div className="flex flex-wrap items-center justify-between gap-2.5">
				<div className="inline-flex flex-wrap gap-1 rounded-xl bg-zinc-900/70 p-1">
					{SUB_TABS.map(({ id, label, icon: Icon }) => {
						const active = subTab === id;
						return (
							<button
								key={id}
								type="button"
								onClick={() => setSubTab(id)}
								className={cn(
									"inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors",
									active
										? "bg-zinc-800 text-zinc-100"
										: "text-zinc-500 hover:text-zinc-200",
								)}
							>
								<Icon className="size-3.5" />
								<span>{label}</span>
							</button>
						);
					})}
				</div>

				<div className="flex items-center gap-1.5">
					<span className="inline-flex h-8 items-center gap-2 rounded-lg bg-zinc-900/70 px-3 text-xs font-medium text-zinc-300 tabular-nums">
						<span
							className={cn(
								"size-2 rounded-full bg-emerald-400",
								isWorking && "animate-pulse",
							)}
						/>
						<span>
							{isWorking
								? `Ativo · ${activeCount}`
								: `Online · ${formatDuration(snapshot.uptimeMs)}`}
						</span>
					</span>
					<ExportLink format="json" label="JSON" />
					<ExportLink format="markdown" label="MD" />
				</div>
			</div>

			<div key={subTab} className="waluna-panel-enter min-w-0">
				{subTab === "tasks" && <TasksView snapshot={snapshot} />}
				{subTab === "storage" && <CacheDbView snapshot={snapshot} />}
				{subTab === "system" && <SystemView snapshot={snapshot} />}
			</div>

			{import.meta.env.DEV && <DevDebugSettingsCard />}
		</div>
	);
}

function DevDebugSettingsCard() {
	const debug = useDebugModeState();
	return (
		<div className="min-w-0 rounded-xl bg-zinc-900/45 p-4">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h3 className="text-xs font-semibold text-zinc-100">
						Debug Mode (DEV · F3+M)
					</h3>
					<p className="mt-0.5 text-[11px] text-zinc-500">
						HUD de sistema e drawer de diagnóstico (Ctrl+Shift+D).
					</p>
				</div>
				<div className="flex items-center gap-4">
					<label className="flex items-center gap-2 text-xs text-zinc-400">
						<span>HUD</span>
						<Switch
							aria-label="Mostrar HUD de FPS e sistema"
							checked={debug.showHud}
							disabled={!debug.enabled}
							onCheckedChange={setDebugHudVisible}
						/>
					</label>
					<label className="flex items-center gap-2 text-xs text-zinc-300">
						<span>Ativo</span>
						<Switch
							aria-label="Ativar Debug Mode"
							checked={debug.enabled}
							onCheckedChange={setDebugModeEnabled}
						/>
					</label>
				</div>
			</div>
		</div>
	);
}

function ExportLink({
	format,
	label,
}: {
	format: "json" | "markdown";
	label: string;
}) {
	const href = `${getApiUrl()}/system/analytics/export?format=${format}`;
	return (
		<a
			href={href}
			download={`waluna-registros.${format === "json" ? "json" : "md"}`}
			className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-900/70 px-2.5 text-xs font-medium text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
		>
			<Download className="size-3.5" />
			<span>{label}</span>
		</a>
	);
}

function TasksView({ snapshot }: { snapshot: ObservabilitySnapshot }) {
	const [expandedId, setExpandedId] = useState<string | null>(null);
	const roots = snapshot.tasks.filter((task) => !task.parentId).reverse();
	const activeCount = snapshot.tasks.filter(
		(task) => !isTerminal(task.status),
	).length;
	const completedCount = snapshot.tasks.filter(
		(task) => task.status === "completed",
	).length;
	const failedCount = snapshot.tasks.filter(
		(task) => task.status === "failed",
	).length;

	return (
		<div className="grid min-w-0 grid-cols-1 gap-4">
			<div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
				<StatTile label="Ativas" value={String(activeCount)} />
				<StatTile label="Concluídas" value={String(completedCount)} />
				<StatTile label="Falhas" value={String(failedCount)} />
			</div>

			<div className="min-w-0 overflow-hidden rounded-xl bg-zinc-900/45 p-4">
				{roots.length === 0 ? (
					<p className="py-10 text-center text-xs text-zinc-500">
						Nenhuma tarefa registrada nesta sessão.
					</p>
				) : (
					<div className="divide-y divide-zinc-800/60">
						{roots.slice(0, 30).map((task) => {
							const children = snapshot.tasks.filter(
								(candidate) => candidate.parentId === task.id,
							);
							const expanded = expandedId === task.id;
							const progress = task.aggregateProgress ?? task.progress;
							return (
								<div key={task.id} className="py-3 first:pt-0 last:pb-0">
									<div className="flex items-center justify-between gap-3">
										<button
											type="button"
											disabled={children.length === 0}
											onClick={() =>
												setExpandedId((prev) =>
													prev === task.id ? null : task.id,
												)
											}
											className={cn(
												"flex min-w-0 flex-1 items-center gap-2.5 text-left",
												children.length > 0 && "cursor-pointer",
											)}
										>
											<span
												className={cn(
													"size-2 shrink-0 rounded-full",
													statusDot(task.status),
												)}
											/>
											<div className="min-w-0 flex-1">
												<p className="truncate text-xs font-semibold text-zinc-100">
													{task.label}
												</p>
												{task.message && task.message !== task.label && (
													<p className="truncate text-[11px] text-zinc-500">
														{task.message}
													</p>
												)}
											</div>
										</button>

										<div className="flex shrink-0 items-center gap-2.5 text-[11px] tabular-nums text-zinc-400">
											{children.length > 0 && (
												<button
													type="button"
													onClick={() =>
														setExpandedId((prev) =>
															prev === task.id ? null : task.id,
														)
													}
													className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
												>
													<span>{children.length} etapas</span>
													<ChevronDown
														className={cn(
															"size-3 transition-[rotate] duration-200",
															expanded && "rotate-180",
														)}
													/>
												</button>
											)}
											<span className="min-w-[54px] text-right text-zinc-400">
												{task.durationMs != null
													? formatDuration(task.durationMs)
													: statusLabel(task.status)}
											</span>
										</div>
									</div>

									{!isTerminal(task.status) && progress != null && (
										<div className="mt-2 flex items-center gap-2.5 pl-4">
											<div className="h-1 flex-1 overflow-hidden rounded-full bg-zinc-800">
												<div
													className="h-full w-full origin-left rounded-full bg-zinc-100 transition-transform duration-200 ease-out"
													style={{
														transform: `scaleX(${Math.max(0, Math.min(1, progress))})`,
													}}
												/>
											</div>
											<span className="text-[10px] tabular-nums text-zinc-500">
												{Math.round(progress * 100)}%
											</span>
										</div>
									)}

									{expanded && children.length > 0 && (
										<div className="mt-2.5 space-y-1.5 pl-4">
											{children.map((child) => (
												<div
													key={child.id}
													className="flex items-center justify-between gap-3 rounded-lg bg-zinc-950/60 px-3 py-1.5 text-[11px]"
												>
													<div className="flex min-w-0 items-center gap-2">
														<span
															className={cn(
																"size-1.5 shrink-0 rounded-full",
																statusDot(child.status),
															)}
														/>
														<span className="truncate text-zinc-300">
															{child.label}
														</span>
													</div>
													<span className="shrink-0 tabular-nums text-zinc-500">
														{child.durationMs != null
															? formatDuration(child.durationMs)
															: statusLabel(child.status)}
													</span>
												</div>
											))}
										</div>
									)}
								</div>
							);
						})}
					</div>
				)}
			</div>

			{snapshot.errors.length > 0 && (
				<div className="min-w-0 overflow-hidden rounded-xl bg-zinc-900/45 p-4">
					<h3 className="mb-3 text-center text-xs font-semibold text-zinc-300">
						Erros recentes ({snapshot.errors.length})
					</h3>
					<div className="space-y-2">
						{snapshot.errors
							.slice(-6)
							.reverse()
							.map((error, index) => (
								<div
									key={`${error.timestamp}:${index}`}
									className="flex items-start justify-between gap-3 rounded-lg bg-zinc-950/60 px-3 py-2 text-xs"
								>
									<div className="min-w-0">
										<p className="truncate font-medium text-zinc-200">
											{error.subsystem} · {error.operation}
										</p>
										<p className="mt-0.5 truncate text-[11px] text-zinc-500">
											{error.message}
										</p>
									</div>
									<span className="shrink-0 text-[10px] tabular-nums text-zinc-500">
										{error.occurrences > 1 ? `×${error.occurrences} · ` : ""}
										{formatClock(error.timestamp)}
									</span>
								</div>
							))}
					</div>
				</div>
			)}
		</div>
	);
}

function CacheDbView({ snapshot }: { snapshot: ObservabilitySnapshot }) {
	const cacheTotal = snapshot.cache.hits + snapshot.cache.misses;
	const hitRatio =
		cacheTotal > 0 ? (snapshot.cache.hits / cacheTotal) * 100 : null;

	return (
		<div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
			<div className="min-w-0 rounded-xl bg-zinc-900/45 p-5 text-center">
				<h3 className="text-sm font-semibold text-zinc-100">Cache</h3>
				<p className="mt-0.5 text-xs font-medium tabular-nums text-zinc-400">
					{hitRatio == null ? "Sem leituras" : `${hitRatio.toFixed(1)}% de acerto`}
				</p>

				<div className="mx-auto my-4 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
					<div
						className="h-full w-full origin-left rounded-full bg-emerald-400 transition-transform duration-300 ease-out"
						style={{ transform: `scaleX(${(hitRatio ?? 0) / 100})` }}
					/>
				</div>

				<dl className="grid grid-cols-2 gap-2.5 text-xs">
					<KeyValue label="Acertos" value={String(snapshot.cache.hits)} />
					<KeyValue label="Falhas" value={String(snapshot.cache.misses)} />
					<KeyValue
						label="Descartes"
						value={String(snapshot.cache.evictions)}
					/>
					<KeyValue
						label="Tempo total"
						value={formatDuration(snapshot.cache.totalTimeMs)}
					/>
				</dl>
			</div>

			<div className="flex flex-col justify-between rounded-xl bg-zinc-900/45 p-5 text-center">
				<div>
					<h3 className="text-sm font-semibold text-zinc-100">SQLite</h3>
					<p className="mt-0.5 text-xs tabular-nums text-zinc-400">
						{snapshot.database.reads + snapshot.database.writes} operações
					</p>
				</div>

				<dl className="mt-6 grid grid-cols-2 gap-2.5 text-xs">
					<KeyValue label="Leituras" value={String(snapshot.database.reads)} />
					<KeyValue label="Escritas" value={String(snapshot.database.writes)} />
					<KeyValue
						label="Lentas"
						value={String(snapshot.database.slowOperations)}
					/>
					<KeyValue
						label="Tempo total"
						value={formatDuration(snapshot.database.totalTimeMs)}
					/>
				</dl>
			</div>
		</div>
	);
}

function SystemView({ snapshot }: { snapshot: ObservabilitySnapshot }) {
	const latest = snapshot.resources.at(-1);
	const processes = latest?.processes ?? [];
	const hasGpuColumns = processes.some(
		(proc) => proc.gpuPercent != null || proc.gpuMemoryBytes != null,
	);
	const [gpu, setGpu] = useState<GpuDiagnostics | null>(null);

	useEffect(() => {
		let active = true;
		void getRuntimeGpuDiagnostics().then((diagnostics) => {
			if (active) setGpu(diagnostics);
		});
		return () => {
			active = false;
		};
	}, []);

	const totalRam = processes.length
		? processes.reduce((sum, proc) => sum + (proc.privateBytes ?? 0), 0)
		: latest?.privateBytes;

	const capabilities: Array<{ label: string; ok: boolean }> = [
		{ label: "WebGL2", ok: Boolean(gpu?.webgl2) },
		{ label: "WebCodecs", ok: Boolean(gpu?.webCodecs) },
		{ label: "VideoDecoder", ok: Boolean(gpu?.videoDecoder) },
		{
			label: "HW Decode",
			ok: Boolean(gpu?.preferredHardwareDecodeConfigSupported),
		},
	];

	return (
		<div className="grid min-w-0 grid-cols-1 gap-4">
			<div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
				<StatTile
					icon={Cpu}
					label="CPU"
					value={formatPercent(latest?.cpuPercent)}
				/>
				<StatTile
					icon={HardDrive}
					label="RAM"
					value={formatBytes(totalRam)}
				/>
				<StatTile
					icon={Monitor}
					label="Aceleração"
					value={gpuAccelerationLabel(gpu)}
				/>
			</div>

			<div className="flex flex-col items-center gap-2.5 rounded-xl bg-zinc-900/45 px-4 py-3.5 text-center">
				<div className="flex flex-wrap items-center justify-center gap-2">
					{capabilities.map((cap) => (
						<span
							key={cap.label}
							className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-950/70 px-2.5 py-1 text-[11px] font-medium text-zinc-300"
						>
							<span
								className={cn(
									"size-1.5 rounded-full",
									cap.ok ? "bg-emerald-400" : "bg-zinc-600",
								)}
							/>
							{cap.label}
						</span>
					))}
				</div>
				{gpu?.unmaskedRenderer && (
					<span className="max-w-full truncate text-[11px] text-zinc-500">
						{cleanRenderer(gpu.unmaskedRenderer)}
					</span>
				)}
			</div>

			<div className="rounded-xl bg-zinc-900/45 p-4">
				<div className="mb-3 flex flex-col items-center text-center">
					<h3 className="text-xs font-semibold text-zinc-200">Processos</h3>
					<span className="mt-0.5 text-[11px] tabular-nums text-zinc-500">
						{processes.length} {processes.length === 1 ? "ativo" : "ativos"}
					</span>
				</div>

				{processes.length === 0 ? (
					<p className="py-6 text-center text-xs text-zinc-500">
						Aguardando leitura dos processos…
					</p>
				) : (
					<div className="overflow-x-auto">
						<table className="w-full table-fixed text-center text-xs">
							<thead className="text-[11px] text-zinc-500">
								<tr>
									<th className="w-[40%] pb-2.5 font-medium">Processo</th>
									<th className="pb-2.5 font-medium">PID</th>
									<th className="pb-2.5 font-medium">CPU</th>
									{hasGpuColumns && <th className="pb-2.5 font-medium">GPU</th>}
									<th className="pb-2.5 font-medium">Memória</th>
								</tr>
							</thead>
							<tbody className="divide-y divide-zinc-800/60">
								{processes.map((proc) => (
									<tr key={proc.pid}>
										<td className="truncate py-2.5 font-medium text-zinc-200">
											<span>{proc.name}</span>
											<span className="ml-1.5 text-[11px] font-normal text-zinc-500">
												{formatProcessKind(proc.kind)}
											</span>
										</td>
										<td className="py-2.5 tabular-nums text-zinc-400">
											{proc.pid}
										</td>
										<td className="py-2.5 tabular-nums text-zinc-300">
											{formatPercent(proc.cpuPercent)}
										</td>
										{hasGpuColumns && (
											<td className="py-2.5 tabular-nums text-zinc-300">
												{formatPercent(proc.gpuPercent)}
											</td>
										)}
										<td className="py-2.5 tabular-nums text-zinc-200">
											{formatBytes(proc.privateBytes ?? proc.workingSetBytes)}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				)}
			</div>
		</div>
	);
}

function StatTile({
	icon: Icon,
	label,
	value,
}: {
	icon?: typeof Cpu;
	label: string;
	value: string;
}) {
	return (
		<div className="flex flex-col items-center justify-center rounded-xl bg-zinc-900/45 px-4 py-4 text-center">
			<div className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-zinc-500">
				{Icon && <Icon className="size-3.5" />}
				<span>{label}</span>
			</div>
			<p className="mt-1.5 text-lg font-semibold tabular-nums text-zinc-100">
				{value}
			</p>
		</div>
	);
}

function KeyValue({ label, value }: { label: string; value: string }) {
	return (
		<div className="flex flex-col items-center justify-center rounded-lg bg-zinc-950/65 px-3 py-2.5 text-center">
			<dt className="text-[11px] text-zinc-500">{label}</dt>
			<dd className="mt-1 text-sm font-semibold tabular-nums text-zinc-100">
				{value}
			</dd>
		</div>
	);
}

function isTerminal(status: ObservabilityTask["status"]) {
	return (
		status === "completed" || status === "failed" || status === "cancelled"
	);
}

function statusDot(status: ObservabilityTask["status"]) {
	if (status === "completed") return "bg-emerald-400";
	if (status === "failed") return "bg-red-400";
	if (status === "cancelled") return "bg-zinc-600";
	if (status === "waiting") return "bg-zinc-400";
	return "animate-pulse bg-emerald-400";
}

function statusLabel(status: ObservabilityTask["status"]) {
	if (status === "completed") return "Concluída";
	if (status === "failed") return "Falhou";
	if (status === "cancelled") return "Cancelada";
	if (status === "waiting") return "Aguardando";
	return "Rodando";
}

function formatProcessKind(kind: string) {
	if (kind === "native_core") return "Core";
	if (kind === "webview2") return "Interface";
	return "Auxiliar";
}

function gpuAccelerationLabel(gpu: GpuDiagnostics | null) {
	const renderer = gpu?.unmaskedRenderer || gpu?.renderer;
	if (!renderer) return "—";
	return /swiftshader|basic render|llvmpipe|software/iu.test(renderer)
		? "Software"
		: "Hardware";
}

function cleanRenderer(raw: string) {
	return raw
		.replace(/^ANGLE\s*\([^,]+,\s*/i, "")
		.replace(/\s*\(0x[0-9a-f]+\)/gi, "")
		.replace(/\s*Direct3D.*$/i, "")
		.trim();
}

function formatClock(value: string) {
	try {
		return new Date(value).toLocaleTimeString("pt-BR", {
			hour: "2-digit",
			minute: "2-digit",
			second: "2-digit",
		});
	} catch {
		return value;
	}
}

function formatDuration(value?: number | null) {
	if (value == null || !Number.isFinite(value)) return "—";
	if (value < 1_000) return `${Math.round(value)} ms`;
	if (value < 60_000) return `${(value / 1_000).toFixed(1)} s`;
	const minutes = Math.floor(value / 60_000);
	const seconds = Math.floor((value % 60_000) / 1_000);
	return `${minutes}m ${seconds}s`;
}

function formatPercent(value?: number | null) {
	return value == null || !Number.isFinite(value)
		? "—"
		: `${value.toFixed(1)}%`;
}

function formatBytes(value?: number | null) {
	if (value == null || !Number.isFinite(value)) return "—";
	const units = ["B", "KB", "MB", "GB"];
	let current = value;
	let unit = 0;
	while (current >= 1024 && unit < units.length - 1) {
		current /= 1024;
		unit += 1;
	}
	return `${current.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}
