export function formatBytes(bytes: number): string {
	if (bytes === 0) return "0 B";
	const k = 1024;
	const sizes = ["B", "KB", "MB", "GB", "TB"];
	const i = Math.floor(Math.log(bytes) / Math.log(k));
	return `${(bytes / k ** i).toFixed(1)} ${sizes[i]}`;
}

export function formatMbps(mibPerSec: number): string {
	// librqbit reports Speed.mbps in MiB/s (bytes/sec divided by 1024^2)
	const value = Number(mibPerSec) || 0;
	if (value <= 0) return "0 KB/s";
	if (value >= 1024) return `${(value / 1024).toFixed(2)} GB/s`;
	if (value >= 1) return `${value.toFixed(1)} MB/s`;
	return `${(value * 1024).toFixed(0)} KB/s`;
}
