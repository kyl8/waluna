export function isPlayerTypingTarget(target: EventTarget | null): boolean {
	return (
		target instanceof HTMLInputElement ||
		target instanceof HTMLTextAreaElement ||
		target instanceof HTMLSelectElement ||
		(target instanceof HTMLElement && target.isContentEditable)
	);
}

export function shouldIgnorePlayerShortcut(event: KeyboardEvent): boolean {
	if (isPlayerTypingTarget(event.target)) return true;
	if (event.ctrlKey || event.metaKey || event.altKey) return true;
	if (event.key === " " && event.target instanceof HTMLButtonElement) {
		return true;
	}
	return false;
}

interface CaptureScreenshotOptions {
	source: CanvasImageSource;
	width: number;
	height: number;
	title?: string;
	timeSeconds: number;
	createObjectURL?: (blob: Blob) => string;
	revokeObjectURL?: (url: string) => void;
}

export function captureCanvasScreenshot({
	source,
	width,
	height,
	title,
	timeSeconds,
	createObjectURL = (blob) => URL.createObjectURL(blob),
	revokeObjectURL = (url) => URL.revokeObjectURL(url),
}: CaptureScreenshotOptions): boolean {
	if (width <= 0 || height <= 0) return false;

	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext("2d");
	if (!context) {
		canvas.width = 0;
		canvas.height = 0;
		return false;
	}

	try {
		context.drawImage(source, 0, 0, width, height);
		canvas.toBlob((blob) => {
			canvas.width = 0;
			canvas.height = 0;
			if (!blob) return;

			const url = createObjectURL(blob);
			const anchor = document.createElement("a");
			anchor.href = url;
			const safeTime = Math.max(0, Math.floor(timeSeconds));
			const safeName = (title || "screenshot").replace(/[^a-zA-Z0-9-_ ]/g, "");
			anchor.download = `${safeName || "screenshot"}_${safeTime}s.png`;
			anchor.click();
			window.setTimeout(() => {
				revokeObjectURL(url);
			}, 1000);
		}, "image/png");
		return true;
	} catch {
		canvas.width = 0;
		canvas.height = 0;
		return false;
	}
}
