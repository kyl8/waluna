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

const gpuDiagnostics: GpuDiagnostics = {
	webgl: false,
	webgl2: false,
	webCodecs: false,
	videoDecoder: false,
	contextLostEvents: 0,
	memoryPressureEvents: 0,
};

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
