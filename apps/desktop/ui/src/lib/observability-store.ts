import { useEffect, useSyncExternalStore } from "react";
import { getUiLocale, t, type TranslationKey, type UiLocale } from "@/lib/i18n";
import { getApiUrl, rustFetch } from "@/server/utils";
import { type WalunaSocketMessage, walunaSocket } from "./waluna-socket";

const OBSERVABILITY_TEXT_KEY_MAP: Record<string, TranslationKey> = {
	"inicializar native core integrado":
		"settingsRecords.task.startupCoreDesktop",
	"inicializar native core standalone":
		"settingsRecords.task.startupCoreStandalone",
	"preparando servicos essenciais": "settingsRecords.task.startupCoreMsg",
	"preparar diretorios": "settingsRecords.task.startupCacheDirs",
	"abrir e migrar sqlite": "settingsRecords.task.startupDatabase",
	"carregar perfis": "settingsRecords.task.startupProfiles",
	"carregar sources": "settingsRecords.task.startupSources",
	"carregar biblioteca": "settingsRecords.task.startupLibrary",
	"manter cache persistente": "settingsRecords.task.startupCachePrune",
	"inicializar plugins": "settingsRecords.task.startupPlugins",
	"carregar manifests de plugins":
		"settingsRecords.task.startupPluginManifests",
	"carregar catalogo": "settingsRecords.task.catalogLoad",
	"carregar calendario": "settingsRecords.task.calendarLoad",
	"carregar detalhes do anime": "settingsRecords.task.metadataDetails",
	"buscar torrents": "settingsRecords.task.torrentSearch",
	"carregar lancamentos": "settingsRecords.task.torrentReleases",
	"abrindo episodio": "settingsRecords.task.playerOpen",
	"resolvendo midia": "settingsRecords.task.resolvingMedia",
	"resolver fonte": "settingsRecords.task.resolveSource",
	"resolver episodio e fonte": "settingsRecords.task.resolveEpisodeSource",
	"resolvendo episodio e fonte":
		"settingsRecords.task.resolvingEpisodeSource",
	"episodio e fonte resolvidos": "settingsRecords.task.resolvedEpisodeSource",
	"preparar stream": "settingsRecords.task.prepareStream",
	"preparar stream local": "settingsRecords.task.prepareLocalStream",
	"preparando stream local": "settingsRecords.task.preparingLocalStream",
	"stream local pronto": "settingsRecords.task.localStreamReady",
	"criar player": "settingsRecords.task.createPlayer",
	"player criado": "settingsRecords.task.playerCreated",
	"inspecionar midia": "settingsRecords.task.probeMedia",
	"inspecionando midia": "settingsRecords.task.probingMedia",
	"midia inspecionada": "settingsRecords.task.mediaProbed",
	"iniciar decoder": "settingsRecords.task.startDecoder",
	"decoder iniciado": "settingsRecords.task.decoderStarted",
	"preparar audio": "settingsRecords.task.prepareAudio",
	"audio pronto": "settingsRecords.task.audioReady",
	"preparar video": "settingsRecords.task.prepareVideo",
	"video pronto": "settingsRecords.task.videoReady",
	"preparar buffer inicial": "settingsRecords.task.prepareInitialBuffer",
	"preparando buffer inicial": "settingsRecords.task.preparingInitialBuffer",
	"buffer inicial pronto": "settingsRecords.task.initialBufferReady",
	"apresentar primeiro frame": "settingsRecords.task.presentFirstFrame",
	"primeiro frame apresentado": "settingsRecords.task.firstFramePresented",
	"iniciar reproducao": "settingsRecords.task.startPlayback",
	"reproducao iniciada": "settingsRecords.task.playbackStarted",
};

export function translateObservabilityText(
	raw: string,
	locale: UiLocale = getUiLocale(),
): string {
	const trimmed = raw.trim();
	if (!trimmed) return raw;
	const normalized = trimmed
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toLowerCase();
	const key = OBSERVABILITY_TEXT_KEY_MAP[normalized];
	return key ? t(key, undefined, locale) : raw;
}

export type ObservabilityLevel = "off" | "basic" | "detailed";
export type ObservabilityTaskStatus =
	| "pending"
	| "running"
	| "completed"
	| "failed"
	| "cancelled"
	| "waiting";
export type ObservabilityCriticality = "critical" | "deferred" | "background";

export interface ObservabilityTask {
	id: string;
	parentId?: string | null;
	category: string;
	label: string;
	message: string;
	status: ObservabilityTaskStatus;
	progress?: number | null;
	aggregateProgress: number;
	weight: number;
	weightSource: "configured" | "duration_ema";
	unitsTotal?: number | null;
	unitsCompleted: number;
	startedAt: string;
	updatedAt: string;
	completedAt?: string | null;
	durationMs?: number | null;
	error?: string | null;
	criticality: ObservabilityCriticality;
	correlationId?: string | null;
	waitingFor?: string | null;
	revision: number;
}

export interface ResourceSample {
	timestamp: string;
	collectorDurationUs: number;
	cpuPercent?: number | null;
	processCpuMs?: number | null;
	workingSetBytes?: number | null;
	privateBytes?: number | null;
	activeTasks: number;
	activeCriticalTasks: number;
	gpuPercent?: number | null;
	gpuMemoryBytes?: number | null;
	processes: ProcessResourceSample[];
}

export interface ProcessResourceSample {
	pid: number;
	parentPid?: number | null;
	name: string;
	kind: "native_core" | "webview2" | "child" | string;
	threads?: number | null;
	cpuPercent?: number | null;
	workingSetBytes?: number | null;
	privateBytes?: number | null;
	gpuPercent?: number | null;
	gpuMemoryBytes?: number | null;
}

export interface RequestSample {
	timestamp: string;
	provider: string;
	method: string;
	endpoint: string;
	durationMs: number;
	status: number;
	responseBytes?: number | null;
	cache?: string | null;
	retry: number;
	error?: string | null;
	taskId?: string | null;
	correlationId?: string | null;
}

export interface ObservabilityError {
	timestamp: string;
	severity: string;
	subsystem: string;
	operation: string;
	message: string;
	errorChain: string[];
	relatedTask?: string | null;
	durationMs?: number | null;
	occurrences: number;
}

export interface TimelineEvent {
	timestamp: string;
	kind: string;
	subsystem: string;
	message: string;
	taskId?: string | null;
	correlationId?: string | null;
	data: unknown;
}

export interface CounterSnapshot {
	reads: number;
	writes: number;
	hits: number;
	misses: number;
	evictions: number;
	invalidations: number;
	totalTimeMs: number;
	slowOperations: number;
}

export interface DurationStats {
	samples: number;
	averageMs: number;
	emaMs: number;
	minMs: number;
	maxMs: number;
}

export interface SessionSummary {
	sessionId: string;
	startedAt: string;
	lastSeenAt: string;
	version: string;
	platform: string;
	architecture: string;
	desktop: boolean;
	startupMs?: number | null;
	ttffMs?: number | null;
	peakPrivateBytes?: number | null;
	peakCpuPercent?: number | null;
	errorCount: number;
}

export interface ObservabilitySnapshot {
	level: ObservabilityLevel;
	sessionId: string;
	startedAt: string;
	desktop: boolean;
	uptimeMs: number;
	revision: number;
	state: "running" | "working";
	globalProgress: number;
	tasks: ObservabilityTask[];
	timeline: TimelineEvent[];
	resources: ResourceSample[];
	requests: RequestSample[];
	errors: ObservabilityError[];
	cache: CounterSnapshot;
	database: CounterSnapshot;
	taskDurations: Record<string, DurationStats>;
	sessions: SessionSummary[];
}

const EMPTY_COUNTER: CounterSnapshot = {
	reads: 0,
	writes: 0,
	hits: 0,
	misses: 0,
	evictions: 0,
	invalidations: 0,
	totalTimeMs: 0,
	slowOperations: 0,
};

const EMPTY_SNAPSHOT: ObservabilitySnapshot = {
	level: "basic",
	sessionId: "",
	startedAt: "",
	desktop: false,
	uptimeMs: 0,
	revision: 0,
	state: "running",
	globalProgress: 1,
	tasks: [],
	timeline: [],
	resources: [],
	requests: [],
	errors: [],
	cache: EMPTY_COUNTER,
	database: EMPTY_COUNTER,
	taskDurations: {},
	sessions: [],
};

type StoreChannel = "snapshot" | "tasks" | "resources" | "requests" | "errors";

class ObservabilityStore {
	private snapshot: ObservabilitySnapshot = EMPTY_SNAPSHOT;
	private listeners = new Map<StoreChannel, Set<() => void>>();
	private started = false;
	private stopSocket: (() => void) | null = null;
	private subscribers = 0;
	private stopTimer: number | null = null;

	getSnapshot = () => this.snapshot;

	subscribe = (channel: StoreChannel, listener: () => void) => {
		let listeners = this.listeners.get(channel);
		if (!listeners) {
			listeners = new Set();
			this.listeners.set(channel, listeners);
		}
		listeners.add(listener);
		this.subscribers += 1;
		this.start();
		return () => {
			listeners?.delete(listener);
			this.subscribers = Math.max(0, this.subscribers - 1);
			if (this.subscribers === 0) this.scheduleStop();
		};
	};

	private start() {
		if (this.stopTimer !== null) {
			window.clearTimeout(this.stopTimer);
			this.stopTimer = null;
		}
		if (this.started) return;
		this.started = true;
		walunaSocket.subscribe(["observability"]);
		this.stopSocket = walunaSocket.onTopic("observability", (message) =>
			this.consume(message),
		);
		void this.refresh();
	}

	private scheduleStop() {
		if (typeof window === "undefined" || this.stopTimer !== null) return;
		this.stopTimer = window.setTimeout(() => {
			this.stopTimer = null;
			if (this.subscribers > 0) return;
			this.stopSocket?.();
			this.stopSocket = null;
			walunaSocket.unsubscribe(["observability"]);
			this.started = false;
		}, 5_000);
	}

	private async refresh() {
		try {
			const response = await rustFetch(`${getApiUrl()}/system/analytics`);
			if (!response.ok) return;
			this.replace((await response.json()) as ObservabilitySnapshot);
		} catch {
			// The realtime snapshot will hydrate the store when the backend connects.
		}
	}

	private consume(message: WalunaSocketMessage) {
		if (message.type === "observability.snapshot") {
			this.replace(message.payload as ObservabilitySnapshot);
			return;
		}
		if (message.type === "observability.task") {
			const task = readPayloadItem<ObservabilityTask>(message.payload, "task");
			if (!task) return;
			const index = this.snapshot.tasks.findIndex(
				(item) => item.id === task.id,
			);
			const previousTask = index >= 0 ? this.snapshot.tasks[index] : null;
			const tasks = [...this.snapshot.tasks];
			if (index >= 0) tasks[index] = task;
			else tasks.push(task);
			if (isTerminalTaskStatus(task.status)) {
				const childStatus: ObservabilityTaskStatus =
					task.status === "completed" ? "completed" : "cancelled";
				for (let i = 0; i < tasks.length; i += 1) {
					const candidate = tasks[i];
					if (
						candidate.parentId === task.id &&
						!isTerminalTaskStatus(candidate.status)
					) {
						tasks[i] = {
							...candidate,
							status: childStatus,
							completedAt: task.completedAt ?? task.updatedAt,
							updatedAt: task.updatedAt,
							waitingFor: null,
						};
					}
				}
			}
			recalculateTaskAncestors(task.id, tasks);
			const timeline = appendTaskTimelineEvent(
				this.snapshot.timeline,
				task,
				previousTask,
			);
			this.snapshot = {
				...this.snapshot,
				revision: Math.max(this.snapshot.revision, task.revision),
				state: hasActiveCriticalTask(tasks) ? "working" : "running",
				globalProgress: calculateGlobalProgress(tasks),
				tasks,
				timeline,
			};
			this.emit("tasks");
			return;
		}
		if (message.type === "observability.resource") {
			const resource = readPayloadItem<ResourceSample>(
				message.payload,
				"resource",
			);
			if (!resource) return;
			const payload = message.payload as Record<string, unknown>;
			this.snapshot = {
				...this.snapshot,
				revision: readFiniteNumber(payload.revision, this.snapshot.revision),
				uptimeMs: readFiniteNumber(payload.uptimeMs, this.snapshot.uptimeMs),
				state:
					payload.state === "working" || payload.state === "running"
						? payload.state
						: this.snapshot.state,
				globalProgress: readFiniteNumber(
					payload.globalProgress,
					this.snapshot.globalProgress,
				),
				resources: [...this.snapshot.resources.slice(-899), resource],
				cache:
					readPayloadItem<CounterSnapshot>(payload, "cache") ??
					this.snapshot.cache,
				database:
					readPayloadItem<CounterSnapshot>(payload, "database") ??
					this.snapshot.database,
				taskDurations:
					readPayloadItem<Record<string, DurationStats>>(
						payload,
						"taskDurations",
					) ?? this.snapshot.taskDurations,
			};
			this.emit("resources");
			return;
		}
		if (message.type === "observability.request") {
			const request = readPayloadItem<RequestSample>(
				message.payload,
				"request",
			);
			if (!request) return;
			this.snapshot = {
				...this.snapshot,
				requests: [...this.snapshot.requests.slice(-999), request],
			};
			this.emit("requests");
			return;
		}
		if (message.type === "observability.error") {
			const error = readPayloadItem<ObservabilityError>(
				message.payload,
				"error",
			);
			if (!error) return;
			this.snapshot = {
				...this.snapshot,
				errors: [...this.snapshot.errors.slice(-249), error],
			};
			this.emit("errors");
		}
	}

	private replace(snapshot: ObservabilitySnapshot) {
		if (!snapshot || typeof snapshot !== "object") return;
		this.snapshot = snapshot;
		this.emit("snapshot");
		this.emit("tasks");
		this.emit("resources");
		this.emit("requests");
		this.emit("errors");
	}

	private emit(channel: StoreChannel) {
		for (const listener of this.listeners.get(channel) ?? []) listener();
		if (channel !== "snapshot") {
			for (const listener of this.listeners.get("snapshot") ?? []) listener();
		}
	}
}

function readPayloadItem<T>(payload: unknown, key: string): T | null {
	if (!payload || typeof payload !== "object" || Array.isArray(payload))
		return null;
	return ((payload as Record<string, unknown>)[key] as T | undefined) ?? null;
}

function readFiniteNumber(value: unknown, fallback: number): number {
	return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function hasActiveCriticalTask(tasks: ObservabilityTask[]): boolean {
	return tasks.some(
		(task) =>
			task.criticality === "critical" && !isTerminalTaskStatus(task.status),
	);
}

function calculateGlobalProgress(tasks: ObservabilityTask[]): number {
	let weighted = 0;
	let totalWeight = 0;
	for (const task of tasks) {
		if (
			task.parentId ||
			task.criticality !== "critical" ||
			isTerminalTaskStatus(task.status)
		)
			continue;
		const weight = Math.max(0.01, task.weight);
		weighted += calculateTaskProgress(task.id, tasks, new Set()) * weight;
		totalWeight += weight;
	}
	return totalWeight > 0 ? weighted / totalWeight : 1;
}

function appendTaskTimelineEvent(
	timeline: TimelineEvent[],
	task: ObservabilityTask,
	previousTask: ObservabilityTask | null,
): TimelineEvent[] {
	let kind: string | null = null;
	let timestamp = task.updatedAt;
	if (!previousTask) {
		kind = "task_started";
		timestamp = task.startedAt;
	} else if (
		!isTerminalTaskStatus(previousTask.status) &&
		isTerminalTaskStatus(task.status)
	) {
		kind = `task_${task.status}`;
		timestamp = task.completedAt ?? task.updatedAt;
	}
	if (!kind) return timeline;
	const duplicate = timeline.some(
		(event) =>
			event.kind === kind &&
			event.taskId === task.id &&
			event.timestamp === timestamp,
	);
	if (duplicate) return timeline;
	return [
		...timeline.slice(-1_999),
		{
			timestamp,
			kind,
			subsystem: task.category,
			message: task.message,
			taskId: task.id,
			correlationId: task.correlationId,
			data: {
				durationMs: task.durationMs,
				error: task.error,
			},
		},
	];
}

function isTerminalTaskStatus(status: ObservabilityTaskStatus): boolean {
	return (
		status === "completed" || status === "failed" || status === "cancelled"
	);
}

const observabilityStore = new ObservabilityStore();

export function useObservabilitySnapshot() {
	return useSyncExternalStore(
		(listener) => observabilityStore.subscribe("snapshot", listener),
		observabilityStore.getSnapshot,
		observabilityStore.getSnapshot,
	);
}

function useObservabilityTasks() {
	return useSyncExternalStore(
		(listener) => observabilityStore.subscribe("tasks", listener),
		() => observabilityStore.getSnapshot().tasks,
		() => EMPTY_SNAPSHOT.tasks,
	);
}

export function usePlayerOperationTask(operationId?: string | null) {
	const tasks = useObservabilityTasks();
	if (!operationId) return null;
	const rootId = `player.open:${operationId}`;
	const root = tasks.find((task) => task.id === rootId);
	if (!root) return null;
	return {
		...root,
		aggregateProgress: calculateTaskProgress(rootId, tasks, new Set()),
	};
}

function calculateTaskProgress(
	taskId: string,
	tasks: ObservabilityTask[],
	visiting: Set<string>,
): number {
	if (visiting.has(taskId)) return 0;
	visiting.add(taskId);
	const task = tasks.find((item) => item.id === taskId);
	if (!task) return 0;
	const children = tasks.filter((item) => item.parentId === taskId);
	if (children.length === 0) {
		visiting.delete(taskId);
		return task.progress ?? (task.status === "completed" ? 1 : 0);
	}
	let weighted = 0;
	let totalWeight = 0;
	const criticalChildren = children.filter(
		(child) => child.criticality === "critical",
	);
	for (const child of criticalChildren.length > 0
		? criticalChildren
		: children) {
		weighted +=
			calculateTaskProgress(child.id, tasks, visiting) *
			Math.max(0.01, child.weight);
		totalWeight += Math.max(0.01, child.weight);
	}
	visiting.delete(taskId);
	return totalWeight > 0 ? weighted / totalWeight : 0;
}

function recalculateTaskAncestors(taskId: string, tasks: ObservabilityTask[]) {
	let currentId: string | null | undefined = taskId;
	const visited = new Set<string>();
	while (currentId && !visited.has(currentId)) {
		visited.add(currentId);
		const index = tasks.findIndex((task) => task.id === currentId);
		if (index < 0) return;
		const current = tasks[index];
		tasks[index] = {
			...current,
			aggregateProgress: calculateTaskProgress(current.id, tasks, new Set()),
		};
		currentId = current.parentId;
	}
}

export function usePlayerOperationLifecycle(operationId?: string | null) {
	useEffect(() => {
		if (!operationId) return;
		return acquirePlayerOperation(operationId);
	}, [operationId]);
}

interface PlayerOperationOwnership {
	owners: number;
	cancelTimer: ReturnType<typeof setTimeout> | null;
}

const playerOperationOwnership = new Map<string, PlayerOperationOwnership>();

function acquirePlayerOperation(operationId: string) {
	const existing = playerOperationOwnership.get(operationId);
	if (existing) {
		existing.owners += 1;
		if (existing.cancelTimer) {
			clearTimeout(existing.cancelTimer);
			existing.cancelTimer = null;
		}
	} else {
		playerOperationOwnership.set(operationId, {
			owners: 1,
			cancelTimer: null,
		});
		startPlayerOperation(operationId);
	}

	return () => {
		const ownership = playerOperationOwnership.get(operationId);
		if (!ownership) return;
		ownership.owners = Math.max(0, ownership.owners - 1);
		if (ownership.owners > 0 || ownership.cancelTimer) return;

		ownership.cancelTimer = setTimeout(() => {
			const latest = playerOperationOwnership.get(operationId);
			if (!latest || latest.owners > 0) return;
			playerOperationOwnership.delete(operationId);
			cancelPlayerOperation(operationId);
		}, 0);
	};
}

export function startPlayerOperation(operationId: string) {
	walunaSocket.sendReliable("observability.player.open", {
		operation_id: operationId,
	});
}

export function cancelPlayerOperation(operationId: string) {
	walunaSocket.sendReliable("observability.player.cancelled", {
		operation_id: operationId,
	});
}

export function reportPlayerMilestone(
	operationId: string | null | undefined,
	milestone:
		| "media_resolve_started"
		| "media_resolved"
		| "stream_prepare_started"
		| "stream_ready"
		| "player_created"
		| "media_probe_started"
		| "media_probe_completed"
		| "decoder_started"
		| "audio_ready"
		| "video_ready"
		| "initial_buffer_started"
		| "initial_buffer_ready"
		| "playback_started"
		| "first_frame",
) {
	if (!operationId) return;
	walunaSocket.sendReliable("observability.player.milestone", {
		operation_id: operationId,
		milestone,
	});
}

export function reportPlayerFailure(
	operationId: string | null | undefined,
	error: unknown,
) {
	if (!operationId) return;
	const message =
		error instanceof Error
			? error.message
			: typeof error === "string"
				? error
				: t("runtime.playerOpenFailed");
	walunaSocket.sendReliable("observability.player.failed", {
		operation_id: operationId,
		error: message.slice(0, 1_024),
	});
}
