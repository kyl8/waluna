import { Pipette } from "lucide-react";
import { Popover } from "radix-ui";
import {
	type PointerEvent as ReactPointerEvent,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface Rgb {
	r: number;
	g: number;
	b: number;
}

interface Hsv {
	h: number;
	s: number;
	v: number;
}

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;
const RGB_RE = /^rgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})/i;

export function clampByte(n: number): number {
	return Math.max(0, Math.min(255, Math.round(Number.isFinite(n) ? n : 0)));
}

export function rgbToHex({ r, g, b }: Rgb): string {
	return `#${[r, g, b]
		.map((v) => clampByte(v).toString(16).padStart(2, "0"))
		.join("")}`;
}

export function hexToRgb(raw: string): Rgb | null {
	const match = raw.trim().match(HEX_RE);
	if (!match) return null;
	const hex =
		match[1].length === 3
			? match[1]
					.split("")
					.map((ch) => ch + ch)
					.join("")
			: match[1];
	return {
		r: Number.parseInt(hex.slice(0, 2), 16),
		g: Number.parseInt(hex.slice(2, 4), 16),
		b: Number.parseInt(hex.slice(4, 6), 16),
	};
}

export function rgbToHsv({ r, g, b }: Rgb): Hsv {
	const rn = clampByte(r) / 255;
	const gn = clampByte(g) / 255;
	const bn = clampByte(b) / 255;
	const max = Math.max(rn, gn, bn);
	const min = Math.min(rn, gn, bn);
	const d = max - min;
	let h = 0;
	if (d !== 0) {
		if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
		else if (max === gn) h = ((bn - rn) / d + 2) / 6;
		else h = ((rn - gn) / d + 4) / 6;
	}
	return {
		h: Math.round(h * 360) % 360,
		s: max === 0 ? 0 : d / max,
		v: max,
	};
}

export function hsvToRgb({ h, s, v }: Hsv): Rgb {
	const hue = ((h % 360) + 360) % 360;
	const c = v * s;
	const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
	const m = v - c;
	let rn = 0;
	let gn = 0;
	let bn = 0;
	if (hue < 60) [rn, gn, bn] = [c, x, 0];
	else if (hue < 120) [rn, gn, bn] = [x, c, 0];
	else if (hue < 180) [rn, gn, bn] = [0, c, x];
	else if (hue < 240) [rn, gn, bn] = [0, x, c];
	else if (hue < 300) [rn, gn, bn] = [x, 0, c];
	else [rn, gn, bn] = [c, 0, x];
	return {
		r: clampByte((rn + m) * 255),
		g: clampByte((gn + m) * 255),
		b: clampByte((bn + m) * 255),
	};
}

/** Resolves #hex, rgb(...), or oklch(...) presets into RGB via browser color engine. */
export function parseColorToRgb(color: string): Rgb {
	const direct = hexToRgb(color);
	if (direct) return direct;

	const rgbMatch = color.trim().match(RGB_RE);
	if (rgbMatch) {
		return {
			r: clampByte(Number(rgbMatch[1])),
			g: clampByte(Number(rgbMatch[2])),
			b: clampByte(Number(rgbMatch[3])),
		};
	}

	if (typeof document !== "undefined") {
		const probe = document.createElement("canvas");
		probe.width = 1;
		probe.height = 1;
		const ctx = probe.getContext("2d");
		if (ctx) {
			ctx.fillStyle = "#888888";
			ctx.fillStyle = color;
			ctx.fillRect(0, 0, 1, 1);
			const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
			return { r, g, b };
		}
	}

	return { r: 161, g: 161, b: 170 };
}

function formatRgb(rgb: Rgb): string {
	return `${rgb.r}, ${rgb.g}, ${rgb.b}`;
}

interface ProfileColorPickerProps {
	value: string;
	isCustomActive: boolean;
	onChange: (hex: string) => void;
}

export function ProfileColorPicker({
	value,
	isCustomActive,
	onChange,
}: ProfileColorPickerProps) {
	const { t } = useI18n();
	const [open, setOpen] = useState(false);
	const [mode, setMode] = useState<"hex" | "rgb">("hex");
	const [hsv, setHsv] = useState<Hsv>(() => rgbToHsv(parseColorToRgb(value)));
	const [hexDraft, setHexDraft] = useState(() =>
		rgbToHex(parseColorToRgb(value)),
	);
	const [rgbDraft, setRgbDraft] = useState<Rgb>(() => parseColorToRgb(value));
	const [rgbText, setRgbText] = useState(() =>
		formatRgb(parseColorToRgb(value)),
	);

	const wasOpenRef = useRef(false);
	const svRef = useRef<HTMLDivElement | null>(null);
	const hueRef = useRef<HTMLDivElement | null>(null);
	const draggingSvRef = useRef(false);
	const draggingHueRef = useRef(false);

	// Only hydrate from parent `value` when the popover opens, so typing partial
	// HEX/RGB strings or dragging through grayscale never resets the Hue slider.
	useEffect(() => {
		if (open && !wasOpenRef.current) {
			const rgb = parseColorToRgb(value);
			setRgbDraft(rgb);
			setRgbText(formatRgb(rgb));
			setHexDraft(rgbToHex(rgb));
			setHsv(rgbToHsv(rgb));
		}
		wasOpenRef.current = open;
	}, [open, value]);

	const commitRgb = useCallback(
		(rgb: Rgb, nextHsv?: Hsv, opts?: { preserveText?: "hex" | "rgb" }) => {
			const clean: Rgb = {
				r: clampByte(rgb.r),
				g: clampByte(rgb.g),
				b: clampByte(rgb.b),
			};
			const hex = rgbToHex(clean);
			setRgbDraft(clean);
			if (opts?.preserveText !== "rgb") {
				setRgbText(formatRgb(clean));
			}
			if (opts?.preserveText !== "hex") {
				setHexDraft(hex);
			}
			if (nextHsv) {
				setHsv(nextHsv);
			} else {
				setHsv((prev) => {
					const computed = rgbToHsv(clean);
					// Keep previous hue when saturation is 0 so grayscale doesn't jump to red.
					return computed.s === 0 ? { ...computed, h: prev.h } : computed;
				});
			}
			onChange(hex);
		},
		[onChange],
	);

	const updateSvFromPointer = useCallback(
		(clientX: number, clientY: number) => {
			const rect = svRef.current?.getBoundingClientRect();
			if (!rect || rect.width <= 0 || rect.height <= 0) return;
			const s = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
			const v = Math.max(
				0,
				Math.min(1, 1 - (clientY - rect.top) / rect.height),
			);
			const nextHsv: Hsv = { h: hsv.h, s, v };
			commitRgb(hsvToRgb(nextHsv), nextHsv);
		},
		[commitRgb, hsv.h],
	);

	const updateHueFromPointer = useCallback(
		(clientX: number) => {
			const rect = hueRef.current?.getBoundingClientRect();
			if (!rect || rect.width <= 0) return;
			const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
			const nextHsv: Hsv = { h: ratio * 360, s: hsv.s, v: hsv.v };
			commitRgb(hsvToRgb(nextHsv), nextHsv);
		},
		[commitRgb, hsv.s, hsv.v],
	);

	const stopSvDrag = () => {
		draggingSvRef.current = false;
	};

	const stopHueDrag = () => {
		draggingHueRef.current = false;
	};

	const onSvPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
		draggingSvRef.current = true;
		e.currentTarget.setPointerCapture?.(e.pointerId);
		updateSvFromPointer(e.clientX, e.clientY);
	};

	const onHuePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
		draggingHueRef.current = true;
		e.currentTarget.setPointerCapture?.(e.pointerId);
		updateHueFromPointer(e.clientX);
	};

	const handleHexInput = (raw: string) => {
		const stripped = raw.replace(/[^0-9a-f#]/gi, "");
		const normalized = stripped.startsWith("#")
			? stripped
			: stripped
				? `#${stripped}`
				: "";
		const trimmed = normalized.slice(0, 7);
		setHexDraft(trimmed);
		const parsed = hexToRgb(trimmed);
		if (parsed && (trimmed.length === 4 || trimmed.length === 7)) {
			commitRgb(parsed, undefined, { preserveText: "hex" });
		}
	};

	const handleRgbTextInput = (raw: string) => {
		setRgbText(raw);
		const nums = raw.match(/\d{1,3}/g);
		if (nums && nums.length >= 3) {
			const [r, g, b] = nums.slice(0, 3).map((n) => clampByte(Number(n)));
			commitRgb({ r, g, b }, undefined, { preserveText: "rgb" });
		}
	};

	const currentHex = rgbToHex(rgbDraft);

	return (
		<Popover.Root open={open} onOpenChange={setOpen}>
			<Popover.Trigger asChild>
				<button
					type="button"
					aria-label={t("profileEditor.customColorAria")}
					title={t("profileEditor.customColorTitle")}
					style={isCustomActive ? { backgroundColor: value } : undefined}
					className={cn(
						"flex size-6 transform-gpu items-center justify-center rounded-full transition-transform duration-150 hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-200",
						isCustomActive
							? "scale-110 text-zinc-950 ring-2 ring-zinc-200 ring-offset-2 ring-offset-zinc-950"
							: "bg-white/[0.08] text-zinc-300 hover:bg-white/[0.15] hover:text-white",
					)}
				>
					<Pipette className="size-3" />
				</button>
			</Popover.Trigger>

			<Popover.Portal>
				<Popover.Content
					side="top"
					align="center"
					sideOffset={12}
					className="z-[260] w-64 space-y-3 rounded-2xl bg-[#0b0b0d] p-4 text-zinc-100 shadow-[0_24px_64px_rgba(0,0,0,0.9)] ring-1 ring-white/[0.06] outline-none animate-in fade-in-0 zoom-in-95 duration-150"
				>
					{/* Saturation / Value Area — exact 1:1 cursor-to-thumb alignment, zero clipping */}
					<div
						ref={svRef}
						role="slider"
						tabIndex={0}
						aria-label={t("profileEditor.saturationBrightnessAria")}
						aria-valuemin={0}
						aria-valuemax={100}
						aria-valuenow={Math.round(hsv.s * 100)}
						onPointerDown={onSvPointerDown}
						onPointerMove={(e) => {
							if (draggingSvRef.current)
								updateSvFromPointer(e.clientX, e.clientY);
						}}
						onPointerUp={stopSvDrag}
						onPointerCancel={stopSvDrag}
						onLostPointerCapture={stopSvDrag}
						className="relative h-32 w-full cursor-crosshair touch-none select-none"
					>
						<div
							style={{
								backgroundImage: `linear-gradient(to top, #000 0%, rgba(0,0,0,0) 100%), linear-gradient(to right, #fff 0%, hsl(${hsv.h} 100% 50%) 100%)`,
							}}
							className="pointer-events-none absolute inset-0 rounded-xl"
						/>
						<span
							style={{
								left: `${hsv.s * 100}%`,
								top: `${(1 - hsv.v) * 100}%`,
								backgroundColor: currentHex,
							}}
							className="pointer-events-none absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-[1.5px] ring-white shadow-[0_1px_6px_rgba(0,0,0,0.75)]"
						/>
					</div>

					{/* Hue Track — exact 1:1 cursor alignment, thumb contained inside popover padding */}
					<div
						ref={hueRef}
						role="slider"
						tabIndex={0}
						aria-label={t("profileEditor.hueAria")}
						aria-valuemin={0}
						aria-valuemax={360}
						aria-valuenow={Math.round(hsv.h)}
						onPointerDown={onHuePointerDown}
						onPointerMove={(e) => {
							if (draggingHueRef.current) updateHueFromPointer(e.clientX);
						}}
						onPointerUp={stopHueDrag}
						onPointerCancel={stopHueDrag}
						onLostPointerCapture={stopHueDrag}
						className="relative flex h-4 w-full cursor-pointer touch-none select-none items-center"
					>
						<div
							style={{
								background:
									"linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)",
							}}
							className="pointer-events-none h-2.5 w-full rounded-full"
						/>
						<span
							style={{
								left: `${Math.max(0, Math.min(100, (hsv.h / 360) * 100))}%`,
								backgroundColor: `hsl(${hsv.h} 100% 50%)`,
							}}
							className="pointer-events-none absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-[1.5px] ring-white shadow-[0_1px_6px_rgba(0,0,0,0.75)]"
						/>
					</div>

					{/* Single Compact Bottom Row: Swatch + Input + HEX/RGB Switch */}
					<div className="flex items-center gap-2 pt-0.5">
						<span
							className="size-8 shrink-0 rounded-lg ring-1 ring-white/15"
							style={{ backgroundColor: currentHex }}
						/>

						{mode === "hex" ? (
							<input
								type="text"
								value={hexDraft}
								onChange={(e) => handleHexInput(e.target.value)}
								onFocus={(e) => e.currentTarget.select()}
								onBlur={() => setHexDraft(currentHex)}
								aria-label={t("profileEditor.colorHexAria")}
								placeholder="#38bdf8"
								spellCheck={false}
								className="h-8 min-w-0 flex-1 rounded-lg bg-white/[0.05] px-2.5 font-mono text-xs uppercase text-zinc-100 placeholder:text-zinc-600 outline-none transition-colors focus:bg-white/[0.08]"
							/>
						) : (
							<input
								type="text"
								value={rgbText}
								onChange={(e) => handleRgbTextInput(e.target.value)}
								onFocus={(e) => e.currentTarget.select()}
								onBlur={() => setRgbText(formatRgb(rgbDraft))}
								aria-label={t("profileEditor.colorRgbAria")}
								placeholder="56, 189, 248"
								spellCheck={false}
								className="h-8 min-w-0 flex-1 rounded-lg bg-white/[0.05] px-2.5 font-mono text-xs tabular-nums text-zinc-100 placeholder:text-zinc-600 outline-none transition-colors focus:bg-white/[0.08]"
							/>
						)}

						<button
							type="button"
							onClick={() => setMode((m) => (m === "hex" ? "rgb" : "hex"))}
							aria-label={t("profileEditor.toggleHexRgbAria")}
							title={t("profileEditor.toggleHexRgbAria")}
							className="h-8 shrink-0 rounded-lg bg-white/[0.05] px-2.5 font-mono text-[10.5px] font-semibold uppercase text-zinc-300 transition-colors hover:bg-white/[0.1] hover:text-white"
						>
							{mode}
						</button>
					</div>
				</Popover.Content>
			</Popover.Portal>
		</Popover.Root>
	);
}
