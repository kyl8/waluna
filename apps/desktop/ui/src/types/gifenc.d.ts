declare module "gifenc" {
	export type GifFormat = "rgb565" | "rgb444" | "rgba4444";

	export interface GifQuantizeOptions {
		format?: GifFormat;
		oneBitAlpha?: boolean | number;
		clearAlpha?: boolean;
		clearAlphaThreshold?: number;
		clearAlphaColor?: number;
		useSqrt?: boolean;
	}

	export interface GifFrameOptions {
		palette?: number[][];
		first?: boolean;
		transparent?: boolean;
		transparentIndex?: number;
		delay?: number;
		repeat?: number;
		dispose?: number;
		colorDepth?: number;
	}

	export interface GifEncoderOptions {
		auto?: boolean;
		initialCapacity?: number;
	}

	export interface GifEncoderInstance {
		reset(): void;
		finish(): void;
		bytes(): Uint8Array;
		bytesView(): Uint8Array;
		writeHeader(): void;
		writeFrame(
			index: Uint8Array,
			width: number,
			height: number,
			opts?: GifFrameOptions,
		): void;
	}

	export function GIFEncoder(opts?: GifEncoderOptions): GifEncoderInstance;
	export function quantize(
		rgba: Uint8Array | Uint8ClampedArray,
		maxColors: number,
		options?: GifQuantizeOptions,
	): number[][];
	export function applyPalette(
		rgba: Uint8Array | Uint8ClampedArray,
		palette: number[][],
		format?: GifFormat,
	): Uint8Array;
}
