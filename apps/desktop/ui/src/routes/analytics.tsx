import { createFileRoute } from "@tanstack/react-router";
import {
	Activity,
	Cpu,
	Download,
	Gauge,
	HardDrive,
	PlayCircle,
	Timer,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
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
import { resolveClientApiUrl } from "@/server/utils";

export const Route = createFileRoute("/analytics")({
	component: AnalyticsPage,
});

type AnalyticsTab =
	| "overview"
	| "performance"
	| "tasks"
	| "player"
	| "requests"
	| "cache"
	| "errors"
	| "system";

const TABS: Array<{ id: AnalyticsTab; label: string }> = [
	{ id: "overview", label: "Visão geral" },
	{ id: "performance", label: "Desempenho" },
	{ id: "tasks", label: "Tarefas" },
	{ id: "player", label: "Player" },
	{ id: "requests", label: "Requisições" },
	{ id: "cache", label: "Cache & DB" },
	{ id: "errors", label: "Erros" },
	{ id: "system", label: "Sistema" },
];

const COMPARABLE_SESSION_MIN_DURATION_MS = 30_000;

function AnalyticsPage() {
	const [tab, setTab] = useState<AnalyticsTab>("overview");
	const snapshot = useObservabilitySnapshot();

	return (
		<div className="min-h-screen text-zinc-100">
			<div className="waluna-page-gutter mx-auto flex w-full max-w-[1440px] flex-col gap-6 py-8">
				<header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
					<div>
						<p className="text-xs font-bold uppercase tracking-[0.28em] text-zinc-600">
							Native Core
						</p>
						<h1 className="mt-2 flex items-center gap-3 text-2xl font-bold tracking-tight">
							<Activity className="size-6 text-violet-400" />
							Analytics
						</h1>
						<p className="mt-1 text-sm text-zinc-500">
							Métricas locais, tasks reais e timeline do Waluna.
						</p>
					</div>
					<div className="flex items-center gap-2">
						<StatusPill snapshot={snapshot} />
						<ExportButton format="json" />
						<ExportButton format="markdown" />
					</div>
				</header>

				<nav className="flex gap-1 overflow-x-auto rounded-xl border border-zinc-900 bg-zinc-950/70 p-1">
					{TABS.map((item) => (
						<button
							key={item.id}
							type="button"
							onClick={() => setTab(item.id)}
							className={cn(
								"shrink-0 rounded-lg px-3 py-2 text-xs font-semibold transition-colors",
								tab === item.id
									? "bg-zinc-100 text-zinc-950"
									: "text-zinc-500 hover:bg-zinc-900 hover:text-zinc-200",
							)}
						>
							{item.label}
						</button>
					))}
				</nav>

				{tab === "overview" && <Overview snapshot={snapshot} />}
				{tab === "performance" && <Performance snapshot={snapshot} />}
				{tab === "tasks" && <Tasks snapshot={snapshot} />}
				{tab === "player" && <PlayerAnalytics snapshot={snapshot} />}
				{tab === "requests" && <Requests snapshot={snapshot} />}
				{tab === "cache" && <CacheAndDatabase snapshot={snapshot} />}
				{tab === "errors" && <Errors snapshot={snapshot} />}
				{tab === "system" && <System snapshot={snapshot} />}
			</div>
		</div>
	);
}

function Overview({ snapshot }: { snapshot: ObservabilitySnapshot }) {
	const resourceSummary = summarizeResources(snapshot);
	const activeTasks = snapshot.tasks.filter((task) => !isTerminal(task.status));
	const ttff = latestDuration(snapshot, "player.open");

	return (
		<div className="grid gap-5">
			<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
				<MetricCard
					icon={Cpu}
					label="CPU"
					value={formatPercent(resourceSummary.cpuCurrent)}
					detail={`média ${formatPercent(resourceSummary.cpuAverage)} · pico ${formatPercent(resourceSummary.cpuPeak)}`}
				/>
				<MetricCard
					icon={HardDrive}
					label="RAM total observada"
					value={formatBytes(resourceSummary.ramCurrent)}
					detail={`média ${formatBytes(resourceSummary.ramAverage)} · pico ${formatBytes(resourceSummary.ramPeak)}`}
				/>
				<MetricCard
					icon={Gauge}
					label="GPU"
					value={formatPercent(resourceSummary.gpuCurrent)}
					detail={`média ${formatPercent(resourceSummary.gpuAverage)} · pico ${formatPercent(resourceSummary.gpuPeak)}`}
				/>
				<MetricCard
					icon={HardDrive}
					label="Memória GPU"
					value={formatBytes(resourceSummary.gpuMemoryCurrent)}
					detail={`média ${formatBytes(resourceSummary.gpuMemoryAverage)} · pico ${formatBytes(resourceSummary.gpuMemoryPeak)}`}
				/>
				<MetricCard
					icon={Timer}
					label="TTFF mais recente"
					value={ttff == null ? "—" : formatDuration(ttff)}
					detail="ação → primeiro frame"
				/>
				<MetricCard
					icon={Gauge}
					label="Tasks ativas"
					value={String(activeTasks.length)}
					detail={`${snapshot.errors.length} erros registrados`}
				/>
			</div>

			<div className="grid gap-5 xl:grid-cols-2">
				<Panel
					title="CPU over time"
					subtitle="Amostragem nativa a cada 2 segundos"
				>
					<LineChart
						values={snapshot.resources.map((sample) => sample.cpuPercent ?? 0)}
						color="#a78bfa"
						formatValue={formatPercent}
					/>
				</Panel>
				<Panel title="RAM over time" subtitle="Soma dos processos observados">
					<LineChart
						values={snapshot.resources.map(totalPrivateBytes)}
						color="#38bdf8"
						formatValue={formatBytes}
					/>
				</Panel>
			</div>

			<div className="grid gap-5 xl:grid-cols-[1.15fr_0.85fr]">
				<Panel
					title="Timeline"
					subtitle="Tasks, falhas e alterações correlacionadas"
				>
					<Timeline snapshot={snapshot} />
				</Panel>
				<Panel
					title="Trabalho ativo"
					subtitle="Somente operações que ainda não terminaram"
				>
					<div className="space-y-2">
						{activeTasks.length === 0 ? (
							<EmptyState label="Nenhuma task ativa" />
						) : (
							activeTasks
								.slice(-10)
								.map((task) => <TaskRow key={task.id} task={task} />)
						)}
					</div>
				</Panel>
			</div>
		</div>
	);
}

function Performance({ snapshot }: { snapshot: ObservabilitySnapshot }) {
	const requestDurations = snapshot.requests.map(
		(request) => request.durationMs,
	);
	const durationRows = Object.entries(snapshot.taskDurations)
		.sort(([, left], [, right]) => right.emaMs - left.emaMs)
		.slice(0, 15);

	return (
		<div className="grid gap-5">
			<SessionComparison snapshot={snapshot} />
			<RegressionAlerts snapshot={snapshot} />
			<div className="grid gap-5 xl:grid-cols-3">
				<Panel
					title="CPU"
					subtitle="Percentual normalizado pela quantidade de CPUs"
				>
					<LineChart
						values={snapshot.resources.map((item) => item.cpuPercent ?? 0)}
						color="#a78bfa"
						formatValue={formatPercent}
					/>
				</Panel>
				<Panel title="RAM" subtitle="Private bytes da árvore Waluna/WebView2">
					<LineChart
						values={snapshot.resources.map(totalPrivateBytes)}
						color="#38bdf8"
						formatValue={formatBytes}
					/>
				</Panel>
				<Panel
					title="GPU"
					subtitle="Maior engine ativa na árvore Waluna/WebView2"
				>
					<LineChart
						values={snapshot.resources.flatMap((item) =>
							item.gpuPercent == null ? [] : [item.gpuPercent],
						)}
						color="#f59e0b"
						formatValue={formatPercent}
					/>
				</Panel>
				<Panel
					title="Memória GPU"
					subtitle="Memória dedicada + compartilhada atribuída ao app"
				>
					<LineChart
						values={snapshot.resources.flatMap((item) =>
							item.gpuMemoryBytes == null ? [] : [item.gpuMemoryBytes],
						)}
						color="#fb7185"
						formatValue={formatBytes}
					/>
				</Panel>
				<Panel
					title="Request latency"
					subtitle={percentileLabel(requestDurations)}
				>
					<LineChart
						values={requestDurations}
						color="#34d399"
						formatValue={formatDuration}
					/>
				</Panel>
			</div>

			<ResourceSpikeDiagnostics snapshot={snapshot} />

			<Panel title="Slowest tasks" subtitle="Ordenado pela duração EMA medida">
				<div className="space-y-3">
					{durationRows.length === 0 ? (
						<EmptyState label="Ainda não há histórico suficiente" />
					) : (
						durationRows.map(([name, stats]) => (
							<div
								key={name}
								className="grid grid-cols-[1fr_auto] gap-4 text-xs"
							>
								<div>
									<p className="font-mono text-zinc-300">{name}</p>
									<div className="mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-900">
										<div
											className="h-full rounded-full bg-violet-400"
											style={{
												width: `${Math.max(2, (stats.emaMs / (durationRows[0]?.[1].emaMs || 1)) * 100)}%`,
											}}
										/>
									</div>
								</div>
								<p className="tabular-nums text-zinc-500">
									{formatDuration(stats.emaMs)} · {stats.samples} amostras
								</p>
							</div>
						))
					)}
				</div>
			</Panel>
		</div>
	);
}

function RegressionAlerts({ snapshot }: { snapshot: ObservabilitySnapshot }) {
	const historical = comparableSessions(snapshot);
	if (historical.length === 0) return null;
	const current = {
		TTFF: latestDuration(snapshot, "player.open"),
		Startup: latestDuration(snapshot, "startup.core"),
		"RAM peak": maximum(snapshot.resources.map(totalPrivateBytes)),
		"CPU peak": maximum(
			snapshot.resources.flatMap((sample) =>
				sample.cpuPercent == null ? [] : [sample.cpuPercent],
			),
		),
	};
	const historicalValues: Record<
		keyof typeof current,
		Array<number | null | undefined>
	> = {
		TTFF: historical.map((session) => session.ttffMs),
		Startup: historical.map((session) => session.startupMs),
		"RAM peak": historical.map((session) => session.peakPrivateBytes),
		"CPU peak": historical.map((session) => session.peakCpuPercent),
	};
	const regressions = Object.entries(current).flatMap(([label, value]) => {
		if (value == null) return [];
		const baseline = average(
			historicalValues[label as keyof typeof current].flatMap((item) =>
				item == null ? [] : [item],
			),
		);
		if (baseline == null || baseline <= 0) return [];
		const difference = ((value - baseline) / baseline) * 100;
		return difference >= 20 ? [{ label, value, baseline, difference }] : [];
	});
	if (regressions.length === 0) return null;
	return (
		<Panel
			title="Regressions detected"
			subtitle="Atual comparado com a média das sessões locais anteriores"
		>
			<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
				{regressions.map((regression) => (
					<div
						key={regression.label}
						className="rounded-lg border border-red-950/70 bg-red-950/15 p-3"
					>
						<p className="text-xs font-semibold text-red-300">
							{regression.label}
						</p>
						<p className="mt-2 text-lg font-semibold tabular-nums text-zinc-100">
							+{regression.difference.toFixed(1)}%
						</p>
						<p className="mt-1 text-[10px] tabular-nums text-zinc-500">
							{formatMetricByName(regression.label, regression.value)} vs.{" "}
							{formatMetricByName(regression.label, regression.baseline)}
						</p>
					</div>
				))}
			</div>
		</Panel>
	);
}

function ResourceSpikeDiagnostics({
	snapshot,
}: {
	snapshot: ObservabilitySnapshot;
}) {
	const spikes = detectMemorySpikes(snapshot);
	const [selectedTimestamp, setSelectedTimestamp] = useState<string | null>(
		null,
	);
	const selected =
		spikes.find((spike) => spike.peak.timestamp === selectedTimestamp) ??
		spikes[0];
	return (
		<Panel
			title="RAM spikes"
			subtitle="Clique em um pico para correlacionar tasks e processos"
		>
			{spikes.length === 0 ? (
				<EmptyState label="Nenhum pico relevante detectado" />
			) : (
				<div className="grid gap-4 xl:grid-cols-[0.75fr_1.25fr]">
					<div className="space-y-2">
						{spikes.map((spike) => (
							<button
								type="button"
								key={spike.peak.timestamp}
								onClick={() => setSelectedTimestamp(spike.peak.timestamp)}
								className={cn(
									"flex w-full items-center justify-between rounded-lg border p-3 text-left transition-colors",
									selected?.peak.timestamp === spike.peak.timestamp
										? "border-sky-500/40 bg-sky-500/10"
										: "border-zinc-900 bg-black/25 hover:bg-zinc-900/70",
								)}
							>
								<span className="text-xs text-zinc-400">
									{formatClock(spike.peak.timestamp)}
								</span>
								<span className="text-xs font-semibold tabular-nums text-sky-300">
									{formatSignedBytes(spike.delta)}
								</span>
							</button>
						))}
					</div>
					{selected && <SpikeDetails snapshot={snapshot} spike={selected} />}
				</div>
			)}
		</Panel>
	);
}

interface MemorySpike {
	before: ObservabilitySnapshot["resources"][number];
	peak: ObservabilitySnapshot["resources"][number];
	after: ObservabilitySnapshot["resources"][number];
	delta: number;
}

function SpikeDetails({
	snapshot,
	spike,
}: {
	snapshot: ObservabilitySnapshot;
	spike: MemorySpike;
}) {
	const start = new Date(spike.before.timestamp).getTime();
	const end = new Date(spike.after.timestamp).getTime();
	const activeTasks = snapshot.tasks.filter((task) => {
		const taskStart = new Date(task.startedAt).getTime();
		const taskEnd = task.completedAt
			? new Date(task.completedAt).getTime()
			: Date.now();
		return taskStart <= end && taskEnd >= start;
	});
	const beforeProcesses = new Map(
		spike.before.processes.map((process) => [process.pid, process]),
	);
	const processDeltas = spike.peak.processes
		.map((process) => ({
			...process,
			delta:
				(process.privateBytes ?? 0) -
				(beforeProcesses.get(process.pid)?.privateBytes ?? 0),
		}))
		.filter((process) => process.delta > 0)
		.sort((left, right) => right.delta - left.delta)
		.slice(0, 8);
	return (
		<div className="rounded-lg border border-zinc-900 bg-black/25 p-4">
			<div className="grid gap-3 sm:grid-cols-4">
				<SmallValue
					label="Before"
					value={formatBytes(totalPrivateBytes(spike.before))}
				/>
				<SmallValue
					label="Peak"
					value={formatBytes(totalPrivateBytes(spike.peak))}
				/>
				<SmallValue
					label="After"
					value={formatBytes(totalPrivateBytes(spike.after))}
				/>
				<SmallValue label="Duration" value={formatDuration(end - start)} />
			</div>
			<div className="mt-4 grid gap-4 md:grid-cols-2">
				<div>
					<p className="text-[10px] font-bold uppercase tracking-wider text-zinc-600">
						Tasks ativas
					</p>
					<div className="mt-2 space-y-1">
						{activeTasks.length === 0 ? (
							<p className="text-xs text-zinc-700">
								Nenhuma task correlacionada
							</p>
						) : (
							activeTasks.slice(-10).map((task) => (
								<p
									key={task.id}
									className="font-mono text-[11px] text-zinc-400"
								>
									{task.category} · {task.status}
								</p>
							))
						)}
					</div>
				</div>
				<div>
					<p className="text-[10px] font-bold uppercase tracking-wider text-zinc-600">
						Crescimento por processo
					</p>
					<div className="mt-2 space-y-1">
						{processDeltas.length === 0 ? (
							<p className="text-xs text-zinc-700">Detalhe indisponível</p>
						) : (
							processDeltas.map((process) => (
								<div
									key={process.pid}
									className="flex justify-between gap-3 text-[11px]"
								>
									<span className="truncate text-zinc-400">
										{process.kind} · {process.name}
									</span>
									<span className="shrink-0 tabular-nums text-sky-300">
										{formatSignedBytes(process.delta)}
									</span>
								</div>
							))
						)}
					</div>
				</div>
			</div>
		</div>
	);
}

function SmallValue({ label, value }: { label: string; value: string }) {
	return (
		<div>
			<p className="text-[9px] uppercase tracking-wider text-zinc-700">
				{label}
			</p>
			<p className="mt-1 text-xs font-semibold tabular-nums text-zinc-300">
				{value}
			</p>
		</div>
	);
}

function SessionComparison({ snapshot }: { snapshot: ObservabilitySnapshot }) {
	const previous = comparableSessions(snapshot)[0];
	const currentTtff = latestDuration(snapshot, "player.open");
	const currentStartup = latestDuration(snapshot, "startup.core");
	const currentPeakRam = maximum(snapshot.resources.map(totalPrivateBytes));
	const currentPeakCpu = maximum(
		snapshot.resources.flatMap((sample) =>
			sample.cpuPercent == null ? [] : [sample.cpuPercent],
		),
	);
	return (
		<Panel
			title="Current vs previous session"
			subtitle={
				previous
					? `${previous.version} · ${new Date(previous.startedAt).toLocaleString()}`
					: snapshot.sessions.length > 0
						? "Sessões isoladas ou curtas não são usadas como baseline"
						: "A comparação aparece após uma sessão persistida"
			}
		>
			<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
				<ComparisonValue
					label="Startup"
					current={currentStartup}
					previous={previous?.startupMs}
					formatter={formatDuration}
				/>
				<ComparisonValue
					label="TTFF"
					current={currentTtff}
					previous={previous?.ttffMs}
					formatter={formatDuration}
				/>
				<ComparisonValue
					label="RAM peak"
					current={currentPeakRam}
					previous={previous?.peakPrivateBytes}
					formatter={formatBytes}
				/>
				<ComparisonValue
					label="CPU peak"
					current={currentPeakCpu}
					previous={previous?.peakCpuPercent}
					formatter={formatPercent}
				/>
			</div>
		</Panel>
	);
}

function comparableSessions(snapshot: ObservabilitySnapshot) {
	return snapshot.sessions.filter((session) => {
		const startedAt = new Date(session.startedAt).getTime();
		const lastSeenAt = new Date(session.lastSeenAt).getTime();
		return (
			session.desktop === snapshot.desktop &&
			Number.isFinite(startedAt) &&
			Number.isFinite(lastSeenAt) &&
			lastSeenAt - startedAt >= COMPARABLE_SESSION_MIN_DURATION_MS
		);
	});
}

function ComparisonValue({
	label,
	current,
	previous,
	formatter,
}: {
	label: string;
	current?: number | null;
	previous?: number | null;
	formatter: (value?: number | null) => string;
}) {
	const difference =
		current != null && previous != null && previous > 0
			? ((current - previous) / previous) * 100
			: null;
	return (
		<div className="rounded-lg bg-black/25 p-3">
			<p className="text-[10px] font-bold uppercase tracking-wider text-zinc-600">
				{label}
			</p>
			<p className="mt-2 text-lg font-semibold tabular-nums text-zinc-200">
				{formatter(current)}
			</p>
			<p
				className={cn(
					"mt-1 text-[10px] tabular-nums",
					difference == null
						? "text-zinc-700"
						: difference > 10
							? "text-red-400"
							: difference < -10
								? "text-emerald-400"
								: "text-zinc-500",
				)}
			>
				{difference == null
					? "sem baseline anterior"
					: `${difference > 0 ? "+" : ""}${difference.toFixed(1)}% vs anterior`}
			</p>
		</div>
	);
}

function Tasks({ snapshot }: { snapshot: ObservabilitySnapshot }) {
	const roots = snapshot.tasks.filter((task) => !task.parentId).reverse();
	return (
		<Panel
			title="Task tree"
			subtitle={`${snapshot.tasks.length} tasks retidas nesta sessão`}
		>
			<div className="space-y-3">
				{roots.length === 0 ? (
					<EmptyState label="Nenhuma task registrada" />
				) : (
					roots.map((task) => (
						<TaskTree
							key={task.id}
							task={task}
							tasks={snapshot.tasks}
							depth={0}
						/>
					))
				)}
			</div>
		</Panel>
	);
}

function PlayerAnalytics({ snapshot }: { snapshot: ObservabilitySnapshot }) {
	const operation = snapshot.tasks
		.filter((task) => task.category === "player.open")
		.at(-1);
	if (!operation) {
		return (
			<Panel
				title="Player Analytics"
				subtitle="Abra um episódio para criar uma operação correlacionada"
			>
				<EmptyState label="Nenhuma abertura de player registrada" />
			</Panel>
		);
	}
	const stages = snapshot.tasks
		.filter((task) => task.parentId === operation.id)
		.sort(
			(left, right) =>
				new Date(left.startedAt).getTime() -
				new Date(right.startedAt).getTime(),
		);
	const memory = playerMemoryWindow(snapshot, operation);
	const operationStart = new Date(operation.startedAt).getTime();
	const operationEnd = operation.completedAt
		? new Date(operation.completedAt).getTime()
		: Date.now();
	const operationDuration = Math.max(1, operationEnd - operationStart);

	return (
		<div className="grid gap-5">
			<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
				<MetricCard
					icon={Timer}
					label="TTFF"
					value={formatDuration(operation.durationMs)}
					detail={
						operation.status === "completed"
							? "primeiro frame apresentado"
							: operation.message
					}
				/>
				<MetricCard
					icon={PlayCircle}
					label="Estado"
					value={operation.status}
					detail={`${Math.round(operation.aggregateProgress * 100)}% crítico medido`}
				/>
				<MetricCard
					icon={HardDrive}
					label="Pico durante TTFF"
					value={formatBytes(memory.peak)}
					detail={
						memory.delta == null
							? "amostras insuficientes"
							: `${formatSignedBytes(memory.delta)} desde o início`
					}
				/>
				<MetricCard
					icon={Activity}
					label="Operation ID"
					value={operation.correlationId?.slice(0, 12) || "—"}
					detail={`${stages.length} etapas contabilizadas`}
				/>
			</div>

			<Panel
				title="Open request → first frame"
				subtitle="Barras usam timestamps e durações medidos; waiting não é contado como execução"
			>
				<div className="space-y-3">
					{stages.map((stage) => {
						const stageStartedAt = new Date(stage.startedAt).getTime();
						const start = Math.max(0, stageStartedAt - operationStart);
						const duration =
							stage.durationMs ?? Math.max(1, Date.now() - stageStartedAt);
						const left = Math.min(100, (start / operationDuration) * 100);
						const width = Math.max(
							0.75,
							Math.min(100 - left, (duration / operationDuration) * 100),
						);
						return (
							<div
								key={stage.id}
								className="grid gap-2 sm:grid-cols-[150px_1fr_88px] sm:items-center"
							>
								<div className="min-w-0">
									<p className="truncate font-mono text-[11px] text-zinc-300">
										{stage.category}
									</p>
									<p className="truncate text-[10px] text-zinc-600">
										{stage.status === "waiting"
											? `waiting for ${stage.waitingFor || "dependency"}`
											: stage.message}
									</p>
								</div>
								<div className="relative h-5 overflow-hidden rounded bg-zinc-950">
									<div
										className={cn(
											"absolute top-1 h-3 rounded",
											stage.status === "failed"
												? "bg-red-500"
												: stage.status === "waiting"
													? "bg-zinc-800"
													: stage.status === "completed"
														? "bg-emerald-500/80"
														: "bg-violet-500",
										)}
										style={{ left: `${left}%`, width: `${width}%` }}
									/>
								</div>
								<p className="text-right text-[10px] tabular-nums text-zinc-500">
									{stage.status === "waiting"
										? "indeterminado"
										: formatDuration(stage.durationMs)}
								</p>
							</div>
						);
					})}
				</div>
			</Panel>
		</div>
	);
}

function Requests({ snapshot }: { snapshot: ObservabilitySnapshot }) {
	return (
		<Panel
			title="Requests"
			subtitle="Endpoints normalizados; tokens e query strings não são armazenados"
		>
			<div className="overflow-x-auto">
				<table className="w-full min-w-[760px] text-left text-xs">
					<thead className="text-zinc-600">
						<tr>
							<th className="pb-3 font-medium">Quando</th>
							<th className="pb-3 font-medium">Provider</th>
							<th className="pb-3 font-medium">Request</th>
							<th className="pb-3 text-right font-medium">Status</th>
							<th className="pb-3 text-right font-medium">Latência</th>
							<th className="pb-3 text-right font-medium">Tamanho</th>
						</tr>
					</thead>
					<tbody className="divide-y divide-zinc-900/70">
						{snapshot.requests
							.slice(-200)
							.reverse()
							.map((request, index) => (
								<tr key={`${request.timestamp}:${index}`}>
									<td className="py-3 text-zinc-600">
										{formatClock(request.timestamp)}
									</td>
									<td className="py-3 text-zinc-400">{request.provider}</td>
									<td className="py-3 font-mono text-zinc-300">
										{request.method} {request.endpoint}
									</td>
									<td
										className={cn(
											"py-3 text-right",
											request.status >= 400 ? "text-red-400" : "text-zinc-400",
										)}
									>
										{request.status}
									</td>
									<td className="py-3 text-right tabular-nums text-zinc-300">
										{formatDuration(request.durationMs)}
									</td>
									<td className="py-3 text-right tabular-nums text-zinc-500">
										{formatBytes(request.responseBytes)}
									</td>
								</tr>
							))}
					</tbody>
				</table>
				{snapshot.requests.length === 0 && (
					<EmptyState label="Nenhum request registrado" />
				)}
			</div>
		</Panel>
	);
}

function CacheAndDatabase({ snapshot }: { snapshot: ObservabilitySnapshot }) {
	const cacheTotal = snapshot.cache.hits + snapshot.cache.misses;
	const hitRatio =
		cacheTotal > 0 ? (snapshot.cache.hits / cacheTotal) * 100 : null;
	return (
		<div className="grid gap-5 xl:grid-cols-2">
			<Panel title="Cache" subtitle="Contadores instrumentados no Native Core">
				<CounterGrid
					items={[
						["Hits", snapshot.cache.hits],
						["Misses", snapshot.cache.misses],
						["Hit ratio", hitRatio == null ? "—" : `${hitRatio.toFixed(1)}%`],
						["Evictions", snapshot.cache.evictions],
						["Invalidations", snapshot.cache.invalidations],
						["Tempo total", formatDuration(snapshot.cache.totalTimeMs)],
					]}
				/>
			</Panel>
			<Panel
				title="SQLite"
				subtitle="Leituras, escritas e operações lentas medidas"
			>
				<CounterGrid
					items={[
						["Reads", snapshot.database.reads],
						["Writes", snapshot.database.writes],
						["Slow queries", snapshot.database.slowOperations],
						["Tempo total", formatDuration(snapshot.database.totalTimeMs)],
					]}
				/>
			</Panel>
		</div>
	);
}

function Errors({ snapshot }: { snapshot: ObservabilitySnapshot }) {
	return (
		<Panel title="Errors" subtitle="Falhas repetidas são agrupadas localmente">
			<div className="space-y-2">
				{snapshot.errors.length === 0 ? (
					<EmptyState label="Nenhum erro registrado nesta sessão" />
				) : (
					snapshot.errors
						.slice()
						.reverse()
						.map((error, index) => (
							<div
								key={`${error.timestamp}:${index}`}
								className="rounded-lg border border-red-950/60 bg-red-950/10 p-3"
							>
								<div className="flex items-center justify-between gap-4">
									<p className="text-xs font-semibold text-red-300">
										{error.subsystem} · {error.operation}
									</p>
									<span className="text-[10px] text-zinc-600">
										×{error.occurrences}
									</span>
								</div>
								<p className="mt-1 text-xs text-zinc-400">{error.message}</p>
								<p className="mt-2 text-[10px] text-zinc-600">
									{formatClock(error.timestamp)}
								</p>
							</div>
						))
				)}
			</div>
		</Panel>
	);
}

function System({ snapshot }: { snapshot: ObservabilitySnapshot }) {
	const latest = snapshot.resources.at(-1);
	const processes = latest?.processes ?? [];
	const [gpu, setGpu] = useState<GpuDiagnostics | null>(null);
	const collectorAverageUs = average(
		snapshot.resources.map((sample) => sample.collectorDurationUs ?? 0),
	);
	useEffect(() => {
		let active = true;
		void getRuntimeGpuDiagnostics().then((diagnostics) => {
			if (active) setGpu(diagnostics);
		});
		return () => {
			active = false;
		};
	}, []);
	return (
		<div className="grid gap-5 xl:grid-cols-2">
			<Panel
				title="Session"
				subtitle="Analytics permanece somente nesta instalação"
			>
				<CounterGrid
					items={[
						["Session ID", snapshot.sessionId || "—"],
						[
							"Started",
							snapshot.startedAt
								? new Date(snapshot.startedAt).toLocaleString()
								: "—",
						],
						["Uptime", formatDuration(snapshot.uptimeMs)],
						["Level", snapshot.level],
						["Revision", snapshot.revision],
						[
							"Collector overhead",
							collectorAverageUs == null
								? "—"
								: `${collectorAverageUs.toFixed(0)} µs / sample`,
						],
					]}
				/>
			</Panel>
			<Panel
				title="Capabilities"
				subtitle="Métricas indisponíveis não são estimadas"
			>
				<CounterGrid
					items={[
						[
							"Native CPU",
							latest?.cpuPercent == null ? "Unavailable" : "Available",
						],
						[
							"Native RAM",
							latest?.privateBytes == null ? "Unavailable" : "Available",
						],
						[
							"GPU usage",
							latest?.gpuPercent == null
								? "Collector unavailable"
								: formatPercent(latest.gpuPercent),
						],
						[
							"GPU memory",
							latest?.gpuMemoryBytes == null
								? "Collector unavailable"
								: formatBytes(latest.gpuMemoryBytes),
						],
						["Acceleration", gpuAccelerationLabel(gpu)],
						["WebGL2", gpu?.webgl2 ? "Available" : "Unavailable"],
						["WebCodecs", gpu?.webCodecs ? "Available" : "Unavailable"],
						["VideoDecoder", gpu?.videoDecoder ? "Available" : "Unavailable"],
						[
							"HW decode config",
							gpu?.preferredHardwareDecodeConfigSupported == null
								? "Unknown"
								: gpu.preferredHardwareDecodeConfigSupported
									? "Supported"
									: "Unsupported",
						],
						[
							"Renderer",
							gpu?.unmaskedRenderer || gpu?.renderer || "Unavailable",
						],
					]}
				/>
			</Panel>
			<div className="xl:col-span-2">
				<Panel
					title="Processos"
					subtitle="CPU, RAM e contadores PDH de GPU por PID"
				>
					<div className="overflow-x-auto">
						<table className="w-full min-w-[860px] text-left text-xs">
							<thead className="text-zinc-600">
								<tr>
									<th className="pb-3 font-medium">PID</th>
									<th className="pb-3 font-medium">Tipo</th>
									<th className="pb-3 font-medium">Processo</th>
									<th className="pb-3 text-right font-medium">Threads</th>
									<th className="pb-3 text-right font-medium">CPU</th>
									<th className="pb-3 text-right font-medium">GPU</th>
									<th className="pb-3 text-right font-medium">GPU mem.</th>
									<th className="pb-3 text-right font-medium">Private</th>
									<th className="pb-3 text-right font-medium">Working set</th>
								</tr>
							</thead>
							<tbody className="divide-y divide-zinc-900/70">
								{processes.map((process) => (
									<tr key={process.pid}>
										<td className="py-3 font-mono text-zinc-600">
											{process.pid}
										</td>
										<td className="py-3 text-zinc-400">{process.kind}</td>
										<td className="py-3 text-zinc-300">{process.name}</td>
										<td className="py-3 text-right tabular-nums text-zinc-500">
											{process.threads ?? "—"}
										</td>
										<td className="py-3 text-right tabular-nums text-zinc-400">
											{formatPercent(process.cpuPercent)}
										</td>
										<td className="py-3 text-right tabular-nums text-amber-300/80">
											{formatPercent(process.gpuPercent)}
										</td>
										<td className="py-3 text-right tabular-nums text-rose-300/80">
											{formatBytes(process.gpuMemoryBytes)}
										</td>
										<td className="py-3 text-right tabular-nums text-zinc-400">
											{formatBytes(process.privateBytes)}
										</td>
										<td className="py-3 text-right tabular-nums text-zinc-500">
											{formatBytes(process.workingSetBytes)}
										</td>
									</tr>
								))}
							</tbody>
						</table>
						{processes.length === 0 && (
							<EmptyState label="Processos indisponíveis" />
						)}
					</div>
				</Panel>
			</div>
		</div>
	);
}

function Timeline({ snapshot }: { snapshot: ObservabilitySnapshot }) {
	const events = snapshot.timeline.slice(-30).reverse();
	if (events.length === 0)
		return <EmptyState label="Nenhum evento na timeline" />;
	return (
		<div className="max-h-[420px] space-y-1 overflow-y-auto pr-1">
			{events.map((event, index) => (
				<div
					key={`${event.timestamp}:${index}`}
					className="grid grid-cols-[64px_8px_1fr] items-start gap-3 py-2 text-xs"
				>
					<span className="font-mono text-zinc-600">
						{formatClock(event.timestamp)}
					</span>
					<span
						className={cn(
							"mt-1 size-2 rounded-full",
							event.kind.includes("failed")
								? "bg-red-400"
								: event.kind.includes("completed")
									? "bg-emerald-400"
									: "bg-violet-400",
						)}
					/>
					<div>
						<p className="text-zinc-300">{event.message}</p>
						<p className="mt-0.5 font-mono text-[10px] text-zinc-600">
							{event.kind} · {event.subsystem}
						</p>
					</div>
				</div>
			))}
		</div>
	);
}

function TaskTree({
	task,
	tasks,
	depth,
}: {
	task: ObservabilityTask;
	tasks: ObservabilityTask[];
	depth: number;
}) {
	const children = tasks.filter((candidate) => candidate.parentId === task.id);
	return (
		<div style={{ marginLeft: depth * 16 }}>
			<TaskRow task={task} />
			{children.length > 0 && (
				<div className="mt-2 space-y-2 border-l border-zinc-900 pl-2">
					{children.map((child) => (
						<TaskTree
							key={child.id}
							task={child}
							tasks={tasks}
							depth={depth + 1}
						/>
					))}
				</div>
			)}
		</div>
	);
}

function TaskRow({ task }: { task: ObservabilityTask }) {
	const progress = task.aggregateProgress ?? task.progress;
	return (
		<div className="rounded-lg border border-zinc-900 bg-black/30 p-3">
			<div className="flex items-start justify-between gap-4">
				<div className="min-w-0">
					<div className="flex items-center gap-2">
						<span
							className={cn("size-2 rounded-full", statusColor(task.status))}
						/>
						<p className="truncate text-xs font-semibold text-zinc-200">
							{task.label}
						</p>
						<span className="rounded bg-zinc-900 px-1.5 py-0.5 text-[9px] uppercase text-zinc-600">
							{task.criticality}
						</span>
					</div>
					<p className="mt-1 truncate text-[11px] text-zinc-500">
						{task.message}
					</p>
				</div>
				<p className="shrink-0 text-[11px] tabular-nums text-zinc-500">
					{task.durationMs == null
						? task.status
						: formatDuration(task.durationMs)}
				</p>
			</div>
			{!isTerminal(task.status) && progress != null && (
				<div className="mt-3 flex items-center gap-3">
					<div className="h-1 flex-1 overflow-hidden rounded-full bg-zinc-900">
						<div
							className="h-full origin-left bg-violet-400"
							style={{
								transform: `scaleX(${Math.max(0, Math.min(1, progress))})`,
							}}
						/>
					</div>
					<span className="w-10 text-right text-[10px] tabular-nums text-zinc-500">
						{Math.round(progress * 100)}%
					</span>
				</div>
			)}
			{task.unitsTotal != null && (
				<p className="mt-2 text-[10px] tabular-nums text-zinc-600">
					{task.unitsCompleted} / {task.unitsTotal} unidades
				</p>
			)}
			{task.waitingFor && (
				<p className="mt-2 text-[10px] text-amber-400/80">
					Aguardando: {task.waitingFor}
				</p>
			)}
		</div>
	);
}

function MetricCard({
	icon: Icon,
	label,
	value,
	detail,
}: {
	icon: typeof Cpu;
	label: string;
	value: string;
	detail: string;
}) {
	return (
		<div className="rounded-xl border border-zinc-900 bg-zinc-950/70 p-4">
			<div className="flex items-center gap-2 text-zinc-600">
				<Icon className="size-4" />
				<span className="text-[10px] font-bold uppercase tracking-[0.16em]">
					{label}
				</span>
			</div>
			<p className="mt-3 text-2xl font-semibold tabular-nums text-zinc-100">
				{value}
			</p>
			<p className="mt-1 text-[11px] text-zinc-600">{detail}</p>
		</div>
	);
}

function Panel({
	title,
	subtitle,
	children,
}: {
	title: string;
	subtitle?: string;
	children: React.ReactNode;
}) {
	return (
		<section className="rounded-xl border border-zinc-900 bg-zinc-950/70 p-4">
			<div className="mb-4">
				<h2 className="text-sm font-semibold text-zinc-200">{title}</h2>
				{subtitle && (
					<p className="mt-1 text-[11px] text-zinc-600">{subtitle}</p>
				)}
			</div>
			{children}
		</section>
	);
}

function LineChart({
	values,
	color,
	formatValue,
}: {
	values: number[];
	color: string;
	formatValue: (value?: number | null) => string;
}) {
	const points = values.slice(-120);
	if (points.length < 2) return <EmptyState label="Aguardando amostras" />;
	const max = Math.max(...points, 1);
	const min = Math.min(...points, 0);
	const range = Math.max(1, max - min);
	const path = points
		.map(
			(value, index) =>
				`${index === 0 ? "M" : "L"} ${(index / (points.length - 1)) * 100} ${36 - ((value - min) / range) * 32}`,
		)
		.join(" ");
	return (
		<div>
			<svg
				viewBox="0 0 100 40"
				preserveAspectRatio="none"
				className="h-40 w-full overflow-visible"
				role="img"
				aria-label="Série temporal de métricas"
			>
				<path
					d={path}
					fill="none"
					stroke={color}
					strokeWidth="1.2"
					vectorEffect="non-scaling-stroke"
				/>
			</svg>
			<div className="mt-2 flex justify-between text-[10px] tabular-nums text-zinc-600">
				<span>min {formatValue(min)}</span>
				<span>atual {formatValue(points.at(-1))}</span>
				<span>pico {formatValue(max)}</span>
			</div>
		</div>
	);
}

function CounterGrid({ items }: { items: Array<[string, string | number]> }) {
	return (
		<dl className="grid gap-3 sm:grid-cols-2">
			{items.map(([label, value]) => (
				<div key={label} className="rounded-lg bg-black/25 p-3">
					<dt className="text-[10px] uppercase tracking-wider text-zinc-600">
						{label}
					</dt>
					<dd className="mt-1 break-all text-sm font-semibold text-zinc-300">
						{value}
					</dd>
				</div>
			))}
		</dl>
	);
}

function StatusPill({ snapshot }: { snapshot: ObservabilitySnapshot }) {
	return (
		<span
			className={cn(
				"rounded-full border px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider",
				snapshot.state === "working"
					? "border-violet-500/30 bg-violet-500/10 text-violet-300"
					: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
			)}
		>
			{snapshot.state}
		</span>
	);
}

function ExportButton({ format }: { format: "json" | "markdown" }) {
	return (
		<Button
			variant="ghost"
			size="sm"
			className="rounded-lg bg-zinc-900 text-zinc-300"
			asChild
		>
			<a
				href={resolveClientApiUrl(`/system/diagnostics?format=${format}`)}
				download
			>
				<Download className="size-3.5" />
				{format.toUpperCase()}
			</a>
		</Button>
	);
}

function EmptyState({ label }: { label: string }) {
	return (
		<div className="grid min-h-28 place-items-center text-xs text-zinc-700">
			{label}
		</div>
	);
}

function summarizeResources(snapshot: ObservabilitySnapshot) {
	const cpu = snapshot.resources.flatMap((sample) =>
		sample.cpuPercent == null ? [] : [sample.cpuPercent],
	);
	const ram = snapshot.resources.map(totalPrivateBytes);
	const gpu = snapshot.resources.flatMap((sample) =>
		sample.gpuPercent == null ? [] : [sample.gpuPercent],
	);
	const gpuMemory = snapshot.resources.flatMap((sample) =>
		sample.gpuMemoryBytes == null ? [] : [sample.gpuMemoryBytes],
	);
	return {
		cpuCurrent: cpu.at(-1),
		cpuAverage: average(cpu),
		cpuPeak: maximum(cpu),
		ramCurrent: ram.at(-1),
		ramAverage: average(ram),
		ramPeak: maximum(ram),
		gpuCurrent: gpu.at(-1),
		gpuAverage: average(gpu),
		gpuPeak: maximum(gpu),
		gpuMemoryCurrent: gpuMemory.at(-1),
		gpuMemoryAverage: average(gpuMemory),
		gpuMemoryPeak: maximum(gpuMemory),
	};
}

function gpuAccelerationLabel(gpu: GpuDiagnostics | null) {
	const renderer = gpu?.unmaskedRenderer || gpu?.renderer;
	if (!renderer) return "Unknown";
	return /swiftshader|basic render|llvmpipe|software/iu.test(renderer)
		? "Software fallback"
		: "Hardware accelerated";
}

function totalPrivateBytes(sample: ObservabilitySnapshot["resources"][number]) {
	const measured =
		sample.processes?.flatMap((process) =>
			process.privateBytes == null ? [] : [process.privateBytes],
		) ?? [];
	return measured.length > 0
		? measured.reduce((total, value) => total + value, 0)
		: (sample.privateBytes ?? 0);
}

function playerMemoryWindow(
	snapshot: ObservabilitySnapshot,
	operation: ObservabilityTask,
) {
	const start = new Date(operation.startedAt).getTime();
	const end = operation.completedAt
		? new Date(operation.completedAt).getTime()
		: Date.now();
	const before = snapshot.resources
		.filter((sample) => new Date(sample.timestamp).getTime() <= start)
		.at(-1);
	const during = snapshot.resources.filter((sample) => {
		const timestamp = new Date(sample.timestamp).getTime();
		return timestamp >= start && timestamp <= end;
	});
	const baseline = before ? totalPrivateBytes(before) : null;
	const peak =
		during.length > 0 ? maximum(during.map(totalPrivateBytes)) : null;
	return {
		peak,
		delta: baseline != null && peak != null ? peak - baseline : null,
	};
}

function detectMemorySpikes(snapshot: ObservabilitySnapshot): MemorySpike[] {
	const samples = snapshot.resources;
	const spikes: MemorySpike[] = [];
	for (let index = 1; index < samples.length; index += 1) {
		const before = samples[index - 1];
		const peak = samples[index];
		const beforeBytes = totalPrivateBytes(before);
		const peakBytes = totalPrivateBytes(peak);
		const delta = peakBytes - beforeBytes;
		const threshold = Math.max(64 * 1024 * 1024, beforeBytes * 0.15);
		if (delta < threshold) continue;
		spikes.push({
			before,
			peak,
			after: samples[Math.min(samples.length - 1, index + 2)] ?? peak,
			delta,
		});
	}
	return spikes.sort((left, right) => right.delta - left.delta).slice(0, 8);
}

function formatMetricByName(name: string, value?: number | null) {
	if (name.includes("RAM")) return formatBytes(value);
	if (name.includes("CPU")) return formatPercent(value);
	return formatDuration(value);
}

function latestDuration(snapshot: ObservabilitySnapshot, category: string) {
	return (
		snapshot.tasks
			.filter(
				(task) =>
					task.category === category &&
					task.status === "completed" &&
					task.durationMs != null,
			)
			.at(-1)?.durationMs ?? null
	);
}

function percentileLabel(values: number[]) {
	if (values.length === 0) return "Sem amostras";
	return `p50 ${formatDuration(percentile(values, 0.5))} · p95 ${formatDuration(percentile(values, 0.95))} · p99 ${formatDuration(percentile(values, 0.99))}`;
}

function percentile(values: number[], ratio: number) {
	const sorted = [...values].sort((a, b) => a - b);
	return (
		sorted[
			Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * ratio))
		] ?? 0
	);
}

function average(values: number[]) {
	return values.length
		? values.reduce((sum, value) => sum + value, 0) / values.length
		: undefined;
}
function maximum(values: number[]) {
	return values.length ? Math.max(...values) : undefined;
}
function isTerminal(status: ObservabilityTask["status"]) {
	return (
		status === "completed" || status === "failed" || status === "cancelled"
	);
}
function statusColor(status: ObservabilityTask["status"]) {
	if (status === "completed") return "bg-emerald-400";
	if (status === "failed") return "bg-red-400";
	if (status === "cancelled") return "bg-zinc-600";
	if (status === "waiting") return "bg-amber-400";
	return "bg-violet-400";
}
function formatClock(value: string) {
	try {
		return new Date(value).toLocaleTimeString([], {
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
	return `${(value / 1_000).toFixed(value < 10_000 ? 2 : 1)} s`;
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

function formatSignedBytes(value: number) {
	return `${value > 0 ? "+" : value < 0 ? "−" : ""}${formatBytes(Math.abs(value))}`;
}
