const DEBUG_ENABLED =
	import.meta.env.DEV && import.meta.env.VITE_RUNTIME_PERF_DEBUG === "true";

let ipcMessages = 0;
let ipcRequestBytes = 0;
let ipcResponseBytes = 0;

export function recordNativeIpcExchange(
	requestBytes: number,
	responseBytes: number,
) {
	if (!DEBUG_ENABLED) return;
	ipcMessages += 1;
	ipcRequestBytes += Math.max(0, requestBytes);
	ipcResponseBytes += Math.max(0, responseBytes);
}

export function consumeRuntimeTransportCounters(elapsedSeconds: number) {
	const divisor = Math.max(0.001, elapsedSeconds);
	const sample = {
		ipcMessagesPerSecond: ipcMessages / divisor,
		ipcRequestBytesPerSecond: ipcRequestBytes / divisor,
		ipcResponseBytesPerSecond: ipcResponseBytes / divisor,
	};
	ipcMessages = 0;
	ipcRequestBytes = 0;
	ipcResponseBytes = 0;
	return sample;
}
