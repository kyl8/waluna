import type { QueryClient } from "@tanstack/react-query";
import { getAppPerformanceLifecycleSnapshot } from "@/lib/app-performance-lifecycle";
import { consumeRuntimeTransportCounters } from "@/lib/runtime-performance-counters";
import { walunaSocket } from "@/lib/waluna-socket";

type MemoryPerformance = Performance & {
	memory?: {
		usedJSHeapSize: number;
		totalJSHeapSize: number;
		jsHeapSizeLimit: number;
	};
};

export type GpuDiagnostics = {
	webgl: boolean;
	webgl2: boolean;
	renderer?: string;
	vendor?: string;
	unmaskedRenderer?: string;
	unmaskedVendor?: string;
	webCodecs: boolean;
	videoDecoder: boolean;
	preferredHardwareDecodeConfigSupported?: boolean;
	contextLostEvents: number;
	memoryPressureEvents: number;
};

type RuntimeSample = {
	at: string;
	route: string;
	visibility: DocumentVisibilityState;
	focused: boolean;
	fullscreen: boolean;
	desktopHidden: boolean;
	uiActive: boolean;
	eventLoopLagMs: number;
	longTaskCount: number;
	longTaskMs: number;
	activeIntervals: number;
	activeTimeouts: number;
	activeAnimationFrames: number;
	activeWorkers: number;
	activeObjectUrls: number;
	runningAnimations: number;
	hiddenRunningAnimations: number;
	domNodes: number;
	imagePlaceholders: number;
	visibleImagePlaceholders: number;
	activePreviews: number;
	mediaElements: number;
	videos: number;
	playingVideos: number;
	queryCount?: number;
	activeQueryCount?: number;
	queryDataApproxBytes?: number;
	socketEventsPerSecond: number;
	ipcMessagesPerSecond: number;
	ipcRequestBytesPerSecond: number;
	ipcResponseBytesPerSecond: number;
	reactCommits: number;
	usedJsHeapMb?: number;
};

const SAMPLE_INTERVAL_MS = 5_000;
const MAX_SAMPLES = 120;
const DEBUG_ENABLED =
	import.meta.env.DEV && import.meta.env.VITE_RUNTIME_PERF_DEBUG === "true";
let started = false;
let queryClient: QueryClient | null = null;
let reactCommits = 0;
const samples: RuntimeSample[] = [];
const gpuDiagnostics: GpuDiagnostics = {
	webgl: false,
	webgl2: false,
	webCodecs: false,
	videoDecoder: false,
	contextLostEvents: 0,
	memoryPressureEvents: 0,
};

export function registerRuntimePerformanceQueryClient(
	client: QueryClient | null,
) {
	if (!DEBUG_ENABLED) return;
	queryClient = client;
}

export function recordRuntimeReactCommit() {
	if (DEBUG_ENABLED) reactCommits += 1;
}

export function startRuntimePerformanceDebug() {
	if (!DEBUG_ENABLED || started || typeof window === "undefined") return;
	started = true;

	const activeIntervals = new Set<number>();
	const activeTimeouts = new Set<number>();
	const activeFrames = new Set<number>();
	const activeWorkers = new Set<Worker>();
	const activeObjectUrls = new Set<string>();
	const nativeSetInterval = window.setInterval.bind(window);
	const nativeClearInterval = window.clearInterval.bind(window);
	const nativeSetTimeout = window.setTimeout.bind(window);
	const nativeClearTimeout = window.clearTimeout.bind(window);
	const nativeRequestFrame = window.requestAnimationFrame.bind(window);
	const nativeCancelFrame = window.cancelAnimationFrame.bind(window);
	const nativeCreateObjectUrl = URL.createObjectURL.bind(URL);
	const nativeRevokeObjectUrl = URL.revokeObjectURL.bind(URL);

	window.setInterval = ((
		handler: TimerHandler,
		timeout?: number,
		...args: unknown[]
	) => {
		const id = nativeSetInterval(handler, timeout, ...args);
		activeIntervals.add(id);
		return id;
	}) as typeof window.setInterval;
	window.clearInterval = ((id?: number) => {
		if (typeof id === "number") activeIntervals.delete(id);
		nativeClearInterval(id);
	}) as typeof window.clearInterval;
	window.setTimeout = ((
		handler: TimerHandler,
		timeout?: number,
		...args: unknown[]
	) => {
		let id = 0;
		const wrapped =
			typeof handler === "function"
				? (...callbackArgs: unknown[]) => {
						activeTimeouts.delete(id);
						handler(...callbackArgs);
					}
				: handler;
		id = nativeSetTimeout(wrapped, timeout, ...args);
		activeTimeouts.add(id);
		return id;
	}) as typeof window.setTimeout;
	window.clearTimeout = ((id?: number) => {
		if (typeof id === "number") activeTimeouts.delete(id);
		nativeClearTimeout(id);
	}) as typeof window.clearTimeout;
	window.requestAnimationFrame = ((callback: FrameRequestCallback) => {
		let id = 0;
		id = nativeRequestFrame((timestamp) => {
			activeFrames.delete(id);
			callback(timestamp);
		});
		activeFrames.add(id);
		return id;
	}) as typeof window.requestAnimationFrame;
	window.cancelAnimationFrame = ((id: number) => {
		activeFrames.delete(id);
		nativeCancelFrame(id);
	}) as typeof window.cancelAnimationFrame;
	URL.createObjectURL = ((object: Blob | MediaSource) => {
		const url = nativeCreateObjectUrl(object);
		activeObjectUrls.add(url);
		return url;
	}) as typeof URL.createObjectURL;
	URL.revokeObjectURL = ((url: string) => {
		activeObjectUrls.delete(url);
		nativeRevokeObjectUrl(url);
	}) as typeof URL.revokeObjectURL;

	const NativeWorker = window.Worker;
	window.Worker = class TrackedWorker extends NativeWorker {
		constructor(scriptURL: string | URL, options?: WorkerOptions) {
			super(scriptURL, options);
			activeWorkers.add(this);
		}

		override terminate() {
			activeWorkers.delete(this);
			super.terminate();
		}
	} as typeof Worker;

	document.addEventListener(
		"webglcontextlost",
		() => {
			gpuDiagnostics.contextLostEvents += 1;
		},
		true,
	);
	window.addEventListener("memorypressure", () => {
		gpuDiagnostics.memoryPressureEvents += 1;
	});
	void collectGpuDiagnostics();

	let socketEvents = 0;
	walunaSocket.onMessage(() => {
		socketEvents += 1;
	});

	let longTaskCount = 0;
	let longTaskMs = 0;
	const observer =
		typeof PerformanceObserver !== "undefined"
			? new PerformanceObserver((list) => {
					for (const entry of list.getEntries()) {
						longTaskCount += 1;
						longTaskMs += entry.duration;
					}
				})
			: null;
	try {
		observer?.observe({ type: "longtask", buffered: false });
	} catch {
		observer?.disconnect();
	}

	let expectedAt = performance.now() + SAMPLE_INTERVAL_MS;
	let previousSampleAt = performance.now();
	nativeSetInterval(() => {
		const now = performance.now();
		const elapsedSeconds = Math.max(0.001, (now - previousSampleAt) / 1000);
		const eventLoopLagMs = Math.max(0, now - expectedAt);
		expectedAt = now + SAMPLE_INTERVAL_MS;
		previousSampleAt = now;
		const animations = document.getAnimations();
		const runningAnimations = animations.filter(
			(animation) => animation.playState === "running",
		);
		const hiddenRunningAnimations = runningAnimations.filter((animation) => {
			const target =
				animation.effect instanceof KeyframeEffect
					? animation.effect.target
					: null;
			if (!(target instanceof Element)) return false;
			const style = getComputedStyle(target);
			const rect = target.getBoundingClientRect();
			return (
				style.display === "none" ||
				style.visibility === "hidden" ||
				Number(style.opacity) === 0 ||
				rect.bottom <= 0 ||
				rect.right <= 0 ||
				rect.top >= window.innerHeight ||
				rect.left >= window.innerWidth
			);
		}).length;
		const placeholders = Array.from(
			document.querySelectorAll<HTMLElement>(".waluna-image-placeholder"),
		);
		const videos = Array.from(document.querySelectorAll("video"));
		const lifecycle = getAppPerformanceLifecycleSnapshot();
		const queries = queryClient?.getQueryCache().getAll();
		const memory = (performance as MemoryPerformance).memory;
		const transport = consumeRuntimeTransportCounters(elapsedSeconds);
		const sample: RuntimeSample = {
			at: new Date().toISOString(),
			route: location.pathname,
			visibility: lifecycle.visibility,
			focused: lifecycle.focused,
			fullscreen: lifecycle.fullscreen,
			desktopHidden: lifecycle.desktopHidden,
			uiActive: lifecycle.uiActive,
			eventLoopLagMs: round(eventLoopLagMs),
			longTaskCount,
			longTaskMs: round(longTaskMs),
			activeIntervals: activeIntervals.size,
			activeTimeouts: activeTimeouts.size,
			activeAnimationFrames: activeFrames.size,
			activeWorkers: activeWorkers.size,
			activeObjectUrls: activeObjectUrls.size,
			runningAnimations: runningAnimations.length,
			hiddenRunningAnimations,
			domNodes: document.getElementsByTagName("*").length,
			imagePlaceholders: placeholders.length,
			visibleImagePlaceholders: placeholders.filter(
				(node) => Number(getComputedStyle(node).opacity) > 0,
			).length,
			activePreviews: document.querySelectorAll("[data-waluna-preview]").length,
			mediaElements: document.querySelectorAll("audio,video").length,
			videos: videos.length,
			playingVideos: videos.filter((video) => !video.paused && !video.ended)
				.length,
			queryCount: queries?.length,
			activeQueryCount: queries?.filter(
				(query) => query.getObserversCount() > 0,
			).length,
			queryDataApproxBytes: queries
				? approximateQueryDataBytes(queries.map((query) => query.state.data))
				: undefined,
			socketEventsPerSecond: round(socketEvents / elapsedSeconds),
			ipcMessagesPerSecond: round(transport.ipcMessagesPerSecond),
			ipcRequestBytesPerSecond: round(transport.ipcRequestBytesPerSecond),
			ipcResponseBytesPerSecond: round(transport.ipcResponseBytesPerSecond),
			reactCommits,
			usedJsHeapMb: memory
				? round(memory.usedJSHeapSize / (1024 * 1024))
				: undefined,
		};
		samples.push(sample);
		if (samples.length > MAX_SAMPLES) samples.shift();
		longTaskCount = 0;
		longTaskMs = 0;
		socketEvents = 0;
		reactCommits = 0;
	}, SAMPLE_INTERVAL_MS);

	Object.assign(window, {
		__WALUNA_PERFORMANCE__: {
			get samples() {
				return [...samples];
			},
			gpu: gpuDiagnostics,
			snapshot: () => samples.at(-1),
		},
	});
	console.info("[Waluna perf] runtime diagnostics enabled", {
		sampleIntervalMs: SAMPLE_INTERVAL_MS,
		maxSamples: MAX_SAMPLES,
	});
}

async function collectGpuDiagnostics() {
	const canvas = document.createElement("canvas");
	const webgl2 = canvas.getContext("webgl2", {
		powerPreference: "high-performance",
	});
	const webgl =
		webgl2 ||
		canvas.getContext("webgl", { powerPreference: "high-performance" });
	gpuDiagnostics.webgl2 = Boolean(webgl2);
	gpuDiagnostics.webgl = Boolean(webgl);
	gpuDiagnostics.webCodecs =
		"VideoFrame" in window && "EncodedVideoChunk" in window;
	gpuDiagnostics.videoDecoder = "VideoDecoder" in window;
	if (webgl) {
		gpuDiagnostics.renderer = String(webgl.getParameter(webgl.RENDERER) || "");
		gpuDiagnostics.vendor = String(webgl.getParameter(webgl.VENDOR) || "");
		const extension = webgl.getExtension("WEBGL_debug_renderer_info");
		if (extension) {
			gpuDiagnostics.unmaskedRenderer = String(
				webgl.getParameter(extension.UNMASKED_RENDERER_WEBGL) || "",
			);
			gpuDiagnostics.unmaskedVendor = String(
				webgl.getParameter(extension.UNMASKED_VENDOR_WEBGL) || "",
			);
		}
		webgl.getExtension("WEBGL_lose_context")?.loseContext();
	}

	const decoder = (
		window as typeof window & {
			VideoDecoder?: {
				isConfigSupported: (
					config: Record<string, unknown>,
				) => Promise<{ supported?: boolean }>;
			};
		}
	).VideoDecoder;
	if (!decoder?.isConfigSupported) return;
	try {
		const result = await decoder.isConfigSupported({
			codec: "avc1.42001E",
			codedWidth: 1920,
			codedHeight: 1080,
			hardwareAcceleration: "prefer-hardware",
		});
		gpuDiagnostics.preferredHardwareDecodeConfigSupported = Boolean(
			result.supported,
		);
	} catch {
		gpuDiagnostics.preferredHardwareDecodeConfigSupported = false;
	}
}

export async function getRuntimeGpuDiagnostics() {
	if (typeof window === "undefined") return { ...gpuDiagnostics };
	await collectGpuDiagnostics();
	return { ...gpuDiagnostics };
}

function approximateQueryDataBytes(values: unknown[]) {
	let bytes = 0;
	let remainingNodes = 5_000;
	const seen = new WeakSet<object>();
	const visit = (value: unknown) => {
		if (remainingNodes <= 0 || value === null || value === undefined) return;
		remainingNodes -= 1;
		switch (typeof value) {
			case "string":
				bytes += value.length * 2;
				return;
			case "number":
			case "bigint":
				bytes += 8;
				return;
			case "boolean":
				bytes += 4;
				return;
			case "object": {
				const object = value as object;
				if (seen.has(object)) return;
				seen.add(object);
				if (Array.isArray(value)) {
					for (const item of value) visit(item);
					return;
				}
				for (const [key, item] of Object.entries(
					value as Record<string, unknown>,
				)) {
					bytes += key.length * 2;
					visit(item);
				}
				return;
			}
			default:
				return;
		}
	};
	for (const value of values) visit(value);
	return bytes;
}

function round(value: number) {
	return Math.round(value * 100) / 100;
}
