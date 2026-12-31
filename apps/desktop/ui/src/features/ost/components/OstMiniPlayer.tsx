import {
	Captions,
	Film,
	Loader2,
	Mic2,
	Minimize2,
	Music,
	Pause,
	Play,
	SkipBack,
	SkipForward,
	Volume1,
	Volume2,
	VolumeX,
	X,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { resolveOstThumbUrl } from "@/features/ost/components/AnimeOstTab";
import { useOstPlayer } from "@/features/ost/context/ost-player-context";
import {
	extractKaraokePalette,
	getDefaultKaraokePalette,
	type KaraokePalette,
} from "@/features/ost/utils/karaoke-palette";
import { usePlayerSession } from "@/features/watch/context/player-session-context";
import { useI18n } from "@/lib/i18n";
import {
	type AppearancePreferences,
	getAppearancePreferences,
	type OstPlayerStyle,
} from "@/lib/settings";
import { cn } from "@/lib/utils";
import type { OstLyricLine } from "@/server/ost";

function formatClock(sec: number): string {
	if (!Number.isFinite(sec) || sec < 0) return "0:00";
	const total = Math.floor(sec);
	const mins = Math.floor(total / 60);
	const rem = total % 60;
	return `${mins}:${rem.toString().padStart(2, "0")}`;
}

function useOstPlayerStyle(): OstPlayerStyle {
	const [style, setStyle] = useState<OstPlayerStyle>(
		() => getAppearancePreferences().ostPlayerStyle,
	);
	useEffect(() => {
		const onAppearance = (event: Event) => {
			const detail = (event as CustomEvent<AppearancePreferences>).detail;
			if (detail?.ostPlayerStyle) {
				setStyle(detail.ostPlayerStyle);
			}
		};
		window.addEventListener("waluna-appearance-changed", onAppearance);
		return () =>
			window.removeEventListener("waluna-appearance-changed", onAppearance);
	}, []);
	return style;
}

const OST_POS_STORAGE_KEY = "waluna-ost-position-v1";

interface FloatingPos {
	x: number;
	y: number;
}

function readStoredPosition(): FloatingPos | null {
	if (typeof window === "undefined") return null;
	try {
		const raw = window.localStorage.getItem(OST_POS_STORAGE_KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as Partial<FloatingPos>;
		if (
			typeof parsed.x === "number" &&
			typeof parsed.y === "number" &&
			Number.isFinite(parsed.x) &&
			Number.isFinite(parsed.y)
		) {
			return { x: parsed.x, y: parsed.y };
		}
	} catch {
		// ignore
	}
	return null;
}

interface ClampMargins {
	top: number;
	bottom: number;
	left: number;
	right: number;
}

function measureFloatingMargins(el: HTMLDivElement | null): ClampMargins {
	if (!el) return { top: 0, bottom: 0, left: 0, right: 0 };
	const base = el.getBoundingClientRect();
	const popups = el.querySelectorAll<HTMLElement>("[data-ost-floating-popup]");
	let top = 0;
	let bottom = 0;
	let left = 0;
	let right = 0;
	popups.forEach((popup) => {
		const r = popup.getBoundingClientRect();
		if (r.width <= 0 || r.height <= 0) return;
		top = Math.max(top, base.top - r.top);
		bottom = Math.max(bottom, r.bottom - base.bottom);
		left = Math.max(left, base.left - r.left);
		right = Math.max(right, r.right - base.right);
	});
	return { top, bottom, left, right };
}

function clampPosition(
	pos: FloatingPos,
	width: number,
	height: number,
	margins: ClampMargins = { top: 0, bottom: 0, left: 0, right: 0 },
): FloatingPos {
	const pad = 12;
	const minX = pad + margins.left;
	const maxX = Math.max(minX, window.innerWidth - width - pad - margins.right);
	const minY = pad + margins.top;
	const maxY = Math.max(minY, window.innerHeight - height - pad - margins.bottom);
	return {
		x: Math.max(minX, Math.min(pos.x, maxX)),
		y: Math.max(minY, Math.min(pos.y, maxY)),
	};
}

function useDraggableFloatingPlayer(
	containerRef: React.RefObject<HTMLDivElement | null>,
	styleKey: OstPlayerStyle,
	layoutKey: string,
) {
	const [pos, setPos] = useState<FloatingPos | null>(() =>
		readStoredPosition(),
	);
	const [dragging, setDragging] = useState(false);
	const wasDraggedRef = useRef(false);
	const dragOriginRef = useRef<{
		pointerId: number;
		startClientX: number;
		startClientY: number;
		startX: number;
		startY: number;
		width: number;
		height: number;
		margins: ClampMargins;
		moved: boolean;
	} | null>(null);

	// Re-clamp on viewport resize, style switch, or video/lyrics popup toggle
	useEffect(() => {
		const reclamp = () => {
			setPos((current) => {
				if (!current) return null;
				const el = containerRef.current;
				const rect = el?.getBoundingClientRect();
				if (!rect || rect.width <= 0) return current;
				const margins = measureFloatingMargins(el);
				return clampPosition(current, rect.width, rect.height, margins);
			});
		};
		const raf = window.requestAnimationFrame(reclamp);
		window.addEventListener("resize", reclamp);
		return () => {
			window.cancelAnimationFrame(raf);
			window.removeEventListener("resize", reclamp);
		};
	}, [containerRef, styleKey, layoutKey]);

	// Track pointer movement globally while a drag gesture is active so dragging
	// works smoothly across <video>, thumbnails, overlays, and fast cursor moves.
	useEffect(() => {
		const onWindowPointerMove = (e: PointerEvent) => {
			const origin = dragOriginRef.current;
			if (!origin || origin.pointerId !== e.pointerId) return;
			const dx = e.clientX - origin.startClientX;
			const dy = e.clientY - origin.startClientY;
			if (!origin.moved && Math.hypot(dx, dy) < 4) return;
			if (!origin.moved) {
				origin.moved = true;
				wasDraggedRef.current = true;
				setDragging(true);
			}
			const next = clampPosition(
				{ x: origin.startX + dx, y: origin.startY + dy },
				origin.width,
				origin.height,
				origin.margins,
			);
			setPos(next);
		};

		const finishWindowDrag = (e: PointerEvent) => {
			const origin = dragOriginRef.current;
			if (!origin || origin.pointerId !== e.pointerId) return;
			dragOriginRef.current = null;
			if (origin.moved) {
				setDragging(false);
				setPos((latest) => {
					if (latest) {
						try {
							window.localStorage.setItem(
								OST_POS_STORAGE_KEY,
								JSON.stringify(latest),
							);
						} catch {
							// ignore
						}
					}
					return latest;
				});
				// Clear click suppression right after the browser's synthetic click fires
				window.setTimeout(() => {
					wasDraggedRef.current = false;
				}, 60);
			}
		};

		window.addEventListener("pointermove", onWindowPointerMove);
		window.addEventListener("pointerup", finishWindowDrag);
		window.addEventListener("pointercancel", finishWindowDrag);
		return () => {
			window.removeEventListener("pointermove", onWindowPointerMove);
			window.removeEventListener("pointerup", finishWindowDrag);
			window.removeEventListener("pointercancel", finishWindowDrag);
		};
	}, []);

	const onPointerDown = useCallback(
		(e: React.PointerEvent<HTMLDivElement>) => {
			if (e.button !== 0) return;
			const target = e.target as HTMLElement | null;
			const interactive = target?.closest(
				"button, input, a, [role='slider'], [data-no-ost-drag]",
			) as HTMLElement | null;
			if (interactive && !interactive.dataset.ostDragSurface) return;
			const el = containerRef.current;
			if (!el) return;
			const rect = el.getBoundingClientRect();
			const margins = measureFloatingMargins(el);
			wasDraggedRef.current = false;
			dragOriginRef.current = {
				pointerId: e.pointerId,
				startClientX: e.clientX,
				startClientY: e.clientY,
				startX: rect.left,
				startY: rect.top,
				width: rect.width,
				height: rect.height,
				margins,
				moved: false,
			};
		},
		[containerRef],
	);

	const onClickCapture = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
		if (!wasDraggedRef.current) return;
		wasDraggedRef.current = false;
		e.preventDefault();
		e.stopPropagation();
	}, []);

	const onDragStart = useCallback((e: React.DragEvent<HTMLDivElement>) => {
		e.preventDefault();
	}, []);

	const resetPosition = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
		const target = e.target as HTMLElement | null;
		if (target?.closest("button, input, a, [role='slider'], video")) return;
		setPos(null);
		try {
			window.localStorage.removeItem(OST_POS_STORAGE_KEY);
		} catch {
			// ignore
		}
	}, []);

	return {
		pos,
		dragging,
		dragHandlers: {
			onPointerDown,
			onClickCapture,
			onDragStart,
			onDoubleClick: resetPosition,
		},
	};
}

function KaraokeLyricsCard({
	lyrics,
	loading,
	currentTime,
	artworkUrl,
	onClose,
	className,
}: {
	lyrics: OstLyricLine[];
	loading: boolean;
	currentTime: number;
	artworkUrl?: string | null;
	onClose: () => void;
	className?: string;
}) {
	const { t } = useI18n();
	const [palette, setPalette] = useState<KaraokePalette>(
		getDefaultKaraokePalette,
	);
	const lineContainerRef = useRef<HTMLDivElement | null>(null);
	const syllableRefs = useRef<Array<HTMLSpanElement | null>>([]);
	const [syllableBoxes, setSyllableBoxes] = useState<
		Array<{ left: number; width: number }>
	>([]);

	useEffect(() => {
		let cancelled = false;
		void extractKaraokePalette(artworkUrl).then((next) => {
			if (!cancelled) setPalette(next);
		});
		return () => {
			cancelled = true;
		};
	}, [artworkUrl]);

	const { activeIndex, activeLine, nextLine } = useMemo(() => {
		if (!lyrics.length)
			return { activeIndex: -1, activeLine: null, nextLine: null };
		let activeIdx = -1;
		for (let i = 0; i < lyrics.length; i += 1) {
			const line = lyrics[i];
			if (
				currentTime >= line.startSec - 0.08 &&
				currentTime <= line.endSec + 0.18
			) {
				activeIdx = i;
				break;
			}
		}
		if (activeIdx >= 0) {
			return {
				activeIndex: activeIdx,
				activeLine: lyrics[activeIdx],
				nextLine: lyrics[activeIdx + 1] ?? null,
			};
		}
		const upcoming = lyrics.find((line) => line.startSec > currentTime) ?? null;
		return { activeIndex: -1, activeLine: null, nextLine: upcoming };
	}, [currentTime, lyrics]);

	// Measure syllable bounding boxes whenever the active line changes
	useLayoutEffect(() => {
		const container = lineContainerRef.current;
		if (!container || !activeLine) {
			setSyllableBoxes([]);
			return;
		}
		const cRect = container.getBoundingClientRect();
		const boxes = activeLine.syllables.map((_, i) => {
			const node = syllableRefs.current[i];
			if (!node) return { left: 0, width: 0 };
			const r = node.getBoundingClientRect();
			return {
				left: r.left - cRect.left,
				width: r.width,
			};
		});
		setSyllableBoxes(boxes);
	}, [activeLine]);

	// Cycle harmoniously through the 3 anime cover palette colors per lyric line
	const colorSlot = activeIndex >= 0 ? activeIndex % 3 : 0;
	const nextColorSlot = (colorSlot + 1) % 3;
	const accentColor = palette.colors[colorSlot];
	const companionColor = palette.colors[nextColorSlot];
	const glowColor = palette.glowRgba[colorSlot];

	// Compute the exact glowing rhythm orb position hopping syllable-by-syllable
	const orbState = useMemo(() => {
		if (!activeLine || activeLine.syllables.length === 0 || !syllableBoxes.length) {
			return null;
		}
		const syls = activeLine.syllables;
		let idx = syls.findIndex(
			(s) => currentTime >= s.startSec && currentTime <= s.endSec,
		);
		if (idx < 0) {
			if (currentTime < syls[0].startSec) idx = 0;
			else {
				// Find last started syllable
				for (let i = syls.length - 1; i >= 0; i -= 1) {
					if (currentTime >= syls[i].startSec) {
						idx = i;
						break;
					}
				}
			}
		}
		if (idx < 0 || !syllableBoxes[idx]) return null;
		const syl = syls[idx];
		const box = syllableBoxes[idx];
		const dur = Math.max(0.06, syl.endSec - syl.startSec);
		const p = Math.max(0, Math.min(1, (currentTime - syl.startSec) / dur));
		const x = box.left + box.width * (0.15 + p * 0.75);
		// Graceful fairy flight arc along each syllable beat
		const hopY = -Math.sin(p * Math.PI) * 7.5;
		const scale = 0.97 + Math.sin(p * Math.PI) * 0.08;
		const tiltDeg = Math.cos(p * Math.PI) * 7;
		return { x, hopY, scale, tiltDeg, activeSyllableIdx: idx, progress: p };
	}, [activeLine, currentTime, syllableBoxes]);

	return (
		<div
			className={cn(
				"relative w-[min(calc(100vw-2rem),31rem)] overflow-hidden rounded-2xl bg-[#0a0a0d]/92 px-6 pb-4 pt-5 text-center font-sans shadow-[0_24px_60px_rgba(0,0,0,0.88)] ring-1 ring-white/[0.08] backdrop-blur-xl animate-in fade-in duration-200",
				className,
			)}
		>
			{/* Whisper-soft dynamic ambient top aura tinted by the anime cover palette */}
			<div
				aria-hidden="true"
				className="pointer-events-none absolute inset-x-0 -top-10 h-20 opacity-30 blur-2xl transition-colors duration-700"
				style={{
					background: `radial-gradient(60% 100% at 50% 50%, ${accentColor}, transparent 75%)`,
				}}
			/>

			<button
				type="button"
				onClick={onClose}
				aria-label={t("ost.player.hideKaraoke")}
				className="absolute right-2.5 top-2.5 z-10 inline-flex size-6 items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-200"
			>
				<X className="size-3.5" aria-hidden="true" />
			</button>

			{loading ? (
				<div className="flex items-center justify-center gap-2 py-2 text-xs text-zinc-500">
					<Loader2 className="size-3.5 animate-spin" />
					<span>{t("ost.player.loadingKaraoke")}</span>
				</div>
			) : !lyrics.length ? (
				<p className="py-1.5 text-xs text-zinc-500">
					{t("ost.player.noLyrics")}
				</p>
			) : (
				<div className="space-y-1.5 px-3">
					<div
						ref={lineContainerRef}
						className="relative inline-block min-h-[1.75rem] pt-6"
					>
						{/* Graceful minimalist anime fairy fluttering over syllables in the cover's palette */}
						{orbState && (
							<span
								aria-hidden="true"
								className="pointer-events-none absolute left-0 -top-0.5 will-change-transform"
								style={{
									transform: `translate3d(${orbState.x}px, ${orbState.hopY}px, 0) translateX(-62%) scale(${orbState.scale})`,
									transition: "transform 45ms linear",
								}}
							>
								{/* Crisp 4-point twinkling fairy dust stars trailing behind her */}
								<svg
									viewBox="0 0 12 12"
									className="waluna-fairy-dust absolute -left-3 top-2.5 size-2"
									style={{ color: accentColor }}
								>
									<path
										fill="currentColor"
										d="M6 0.5L7.1 4.9L11.5 6L7.1 7.1L6 11.5L4.9 7.1L0.5 6L4.9 4.9Z"
									/>
								</svg>
								<svg
									viewBox="0 0 12 12"
									className="waluna-fairy-dust absolute -left-5 top-4 size-1.5 opacity-75"
									style={{
										color: companionColor,
										animationDelay: "280ms",
									}}
								>
									<path
										fill="currentColor"
										d="M6 0.5L7.1 4.9L11.5 6L7.1 7.1L6 11.5L4.9 7.1L0.5 6L4.9 4.9Z"
									/>
								</svg>
								<svg
									viewBox="0 0 12 12"
									className="waluna-fairy-dust absolute -left-1.5 top-5 size-1.5 opacity-80"
									style={{
										color: "#ffffff",
										animationDelay: "520ms",
									}}
								>
									<path
										fill="currentColor"
										d="M6 0.5L7.1 4.9L11.5 6L7.1 7.1L6 11.5L4.9 7.1L0.5 6L4.9 4.9Z"
									/>
								</svg>

								{/* Crisp luminous anime fairy silhouette in flight */}
								<svg
									viewBox="0 0 40 32"
									className="h-[26px] w-[32px] overflow-visible"
									style={{
										transform: `rotate(${orbState.tiltDeg}deg)`,
										transition: "transform 85ms ease-out",
									}}
								>
									<defs>
										<radialGradient
											id="waluna-fairy-aura"
											cx="50%"
											cy="48%"
											r="50%"
										>
											<stop
												offset="0%"
												stopColor={accentColor}
												stopOpacity="0.48"
											/>
											<stop
												offset="55%"
												stopColor={companionColor}
												stopOpacity="0.14"
											/>
											<stop
												offset="100%"
												stopColor={accentColor}
												stopOpacity="0"
											/>
										</radialGradient>
										<linearGradient
											id="waluna-fairy-wing-grad"
											x1="0%"
											y1="0%"
											x2="100%"
											y2="100%"
										>
											<stop
												offset="0%"
												stopColor="#ffffff"
												stopOpacity="0.88"
											/>
											<stop
												offset="55%"
												stopColor={accentColor}
												stopOpacity="0.58"
											/>
											<stop
												offset="100%"
												stopColor={companionColor}
												stopOpacity="0.32"
											/>
										</linearGradient>
										<linearGradient
											id="waluna-fairy-body-grad"
											x1="15%"
											y1="0%"
											x2="85%"
											y2="100%"
										>
											<stop offset="0%" stopColor="#ffffff" />
											<stop offset="78%" stopColor="#f4f4f5" />
											<stop offset="100%" stopColor={accentColor} />
										</linearGradient>
									</defs>

									{/* Soft internal aura so the silhouette stays razor-sharp */}
									<circle cx="20.5" cy="14.5" r="14.5" fill="url(#waluna-fairy-aura)" />

									{/* Back pair of translucent wings (depth layer) */}
									<g className="waluna-fairy-wing-back">
										<path
											d="M17.5 14.2C15.6 8.6 11.4 3.4 7.8 3.2C6.1 3.1 6.8 7.1 10.4 10.6C12.8 12.9 15.4 14 17.5 14.2Z"
											fill={companionColor}
											fillOpacity="0.34"
											stroke="#ffffff"
											strokeOpacity="0.35"
											strokeWidth="0.45"
										/>
										<path
											d="M17.1 15C13.8 15.6 9.8 17.8 9.2 20.1C8.8 21.6 11.8 21.2 14.6 19C16 17.8 16.9 16.3 17.1 15Z"
											fill={companionColor}
											fillOpacity="0.26"
										/>
									</g>

									{/* Front pair of iridescent fairy wings with delicate vein */}
									<g className="waluna-fairy-wing-front">
										<path
											d="M17.8 14.3C15.2 8.2 9.4 3.4 4.4 4.4C2.6 4.8 3.9 8.8 7.6 11.8C10.5 14.1 14.3 14.9 17.8 14.3Z"
											fill="url(#waluna-fairy-wing-grad)"
											stroke="#ffffff"
											strokeOpacity="0.72"
											strokeWidth="0.55"
										/>
										<path
											d="M16.2 13.7Q10.8 9.6 6.2 6.2"
											fill="none"
											stroke="#ffffff"
											strokeOpacity="0.5"
											strokeWidth="0.45"
											strokeLinecap="round"
										/>
										<path
											d="M17.1 15.1C13.3 16.1 8.1 18.8 7.7 21.4C7.4 23.1 11.1 22.8 14.2 20.1C15.8 18.7 16.8 16.8 17.1 15.1Z"
											fill="url(#waluna-fairy-wing-grad)"
											fillOpacity="0.82"
											stroke="#ffffff"
											strokeOpacity="0.5"
											strokeWidth="0.45"
										/>
									</g>

									{/* Graceful flying fairy silhouette (facing right toward the next syllable) */}
									<g fill="url(#waluna-fairy-body-grad)">
										{/* Head & small cute bun */}
										<circle cx="24.5" cy="9.4" r="2.15" />
										<circle cx="22.8" cy="7.7" r="1.05" />
										{/* Flowing hair wisp */}
										<path d="M22.8 8.3C20.9 7.8 18.8 8.6 17.5 10.1C19.4 9.8 21.1 9.7 22.6 10.3Z" />
										{/* Torso & outstretched graceful arm pointing forward */}
										<path d="M23.1 11.2C21.8 12.2 20.4 13.7 19.5 15.3L21.9 16.3C23.1 14.6 24.4 13.1 25.5 12.1C27.2 11.4 28.9 11 30.1 10.4C29.8 9.7 28.5 10 26.8 10.5C25.4 10.9 24.1 10.7 23.1 11.2Z" />
										{/* Petal-like flowing dress */}
										<path d="M19.7 15C17.4 16.7 14.8 18.7 13.1 20.5C15.1 20.3 16.8 19.6 18.2 18.6C17.5 20 16.7 21.2 16 22.3C18.3 21.3 20.3 19.5 21.6 17.4L22.2 16Z" />
										{/* Extended delicate trailing legs */}
										<path d="M16.5 20.1C14.4 22.2 12 24.4 10.7 25.6C12 25 14.7 23.1 17.6 20.8Z" />
										<path
											d="M18.3 19.5C16.7 21.8 15.2 24.1 14.3 25.7C15.5 24.8 17.4 22.4 19.2 19.9Z"
											opacity="0.82"
										/>
									</g>

									{/* Tiny twinkling sparkle at her outstretched fingertips */}
									<g className="waluna-fairy-spark">
										<path
											d="M31 7.4L31.65 9.55L33.8 10.2L31.65 10.85L31 13L30.35 10.85L28.2 10.2L30.35 9.55Z"
											fill="#ffffff"
										/>
										<circle cx="31" cy="10.2" r="2.2" fill={accentColor} fillOpacity="0.35" />
									</g>
								</svg>
							</span>
						)}

						<p className="text-[15.5px] font-medium leading-snug tracking-[-0.012em]">
							{activeLine ? (
								activeLine.syllables.length > 0 ? (
									activeLine.syllables.map((syl, idx) => {
										const dur = Math.max(0.05, syl.endSec - syl.startSec);
										const p = Math.max(
											0,
											Math.min(1, (currentTime - syl.startSec) / dur),
										);
										const sung = currentTime >= syl.endSec;
										const singing = !sung && currentTime >= syl.startSec;
										const lift = singing ? -Math.sin(p * Math.PI) * 1.6 : 0;

										return (
											<span
												key={`${activeLine.startSec}-${idx}`}
												ref={(node) => {
													syllableRefs.current[idx] = node;
												}}
												className="inline-block whitespace-pre will-change-transform"
												style={
													singing
														? {
																transform: `translate3d(0, ${lift}px, 0)`,
																backgroundImage: `linear-gradient(90deg, ${accentColor} 0%, #ffffff ${Math.round(p * 100)}%, rgba(161,161,170,0.48) ${Math.min(100, Math.round(p * 100) + 12)}%)`,
																WebkitBackgroundClip: "text",
																backgroundClip: "text",
																color: "transparent",
																textShadow: `0 0 12px ${glowColor}`,
															}
														: sung
															? {
																	color: "#fafafa",
																	textShadow: `0 0 10px ${glowColor}`,
																}
															: {
																	color: "rgba(161, 161, 170, 0.55)",
																}
												}
											>
												{syl.text}
											</span>
										);
									})
								) : (
									<span
										style={{
											color: accentColor,
											textShadow: `0 0 12px ${glowColor}`,
										}}
									>
										{activeLine.text}
									</span>
								)
							) : (
								<span className="inline-flex items-center gap-1.5 text-zinc-600">
									<span
										className="size-1.5 rounded-full opacity-75 animate-pulse"
										style={{ backgroundColor: accentColor }}
									/>
									<span
										className="size-1.5 rounded-full opacity-50 animate-pulse"
										style={{
											backgroundColor: companionColor,
											animationDelay: "180ms",
										}}
									/>
									<span
										className="size-1.5 rounded-full opacity-30 animate-pulse"
										style={{
											backgroundColor: accentColor,
											animationDelay: "360ms",
										}}
									/>
								</span>
							)}
						</p>
					</div>

					{nextLine && (
						<p className="truncate text-xs text-zinc-600 transition-opacity duration-300">
							{nextLine.text}
						</p>
					)}
				</div>
			)}
		</div>
	);
}

function InteractiveSeekBar({
	progressRatio,
	currentTime,
	duration,
	onSeek,
	onDragChange,
	heightClass = "h-1",
	className,
}: {
	progressRatio: number;
	currentTime: number;
	duration: number;
	onSeek: (sec: number) => void;
	onDragChange: (ratio: number | null) => void;
	heightClass?: string;
	className?: string;
}) {
	const { t } = useI18n();
	const barRef = useRef<HTMLDivElement | null>(null);
	const draggingRef = useRef(false);

	const calcRatio = useCallback((clientX: number) => {
		const bar = barRef.current;
		if (!bar) return 0;
		const rect = bar.getBoundingClientRect();
		if (rect.width <= 0) return 0;
		return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
	}, []);

	return (
		<div
			ref={barRef}
			role="slider"
			tabIndex={0}
			aria-label={t("ost.player.seekAria")}
			aria-valuemin={0}
			aria-valuemax={Math.round(duration)}
			aria-valuenow={Math.round(currentTime)}
			onPointerDown={(e) => {
				if (duration <= 0) return;
				draggingRef.current = true;
				e.currentTarget.setPointerCapture(e.pointerId);
				onDragChange(calcRatio(e.clientX));
			}}
			onPointerMove={(e) => {
				if (!draggingRef.current) return;
				onDragChange(calcRatio(e.clientX));
			}}
			onPointerUp={(e) => {
				if (!draggingRef.current) return;
				draggingRef.current = false;
				const ratio = calcRatio(e.clientX);
				onDragChange(null);
				onSeek(ratio * duration);
				if (e.currentTarget.hasPointerCapture(e.pointerId)) {
					e.currentTarget.releasePointerCapture(e.pointerId);
				}
			}}
			onKeyDown={(e) => {
				if (e.key === "ArrowRight") onSeek(currentTime + 5);
				if (e.key === "ArrowLeft") onSeek(currentTime - 5);
			}}
			className={cn(
				"group/seek flex cursor-pointer items-center py-1.5",
				className,
			)}
		>
			<div
				className={cn(
					"relative w-full overflow-hidden rounded-full bg-white/12 transition-[height] duration-150",
					heightClass,
				)}
			>
				<div
					className="h-full rounded-full bg-white transition-[width] duration-75"
					style={{ width: `${progressRatio * 100}%` }}
				/>
			</div>
		</div>
	);
}

function WalunaVolumeSlider({
	value,
	onChange,
	className,
}: {
	value: number;
	onChange: (next: number) => void;
	className?: string;
}) {
	const { t } = useI18n();
	const trackRef = useRef<HTMLDivElement | null>(null);
	const draggingRef = useRef(false);
	const clamped = Math.max(0, Math.min(1, value));

	const calc = useCallback((clientX: number) => {
		const el = trackRef.current;
		if (!el) return 0;
		const rect = el.getBoundingClientRect();
		if (rect.width <= 0) return 0;
		return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
	}, []);

	return (
		<div
			ref={trackRef}
			role="slider"
			tabIndex={0}
			aria-label={t("ost.player.volume")}
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={Math.round(clamped * 100)}
			onPointerDown={(e) => {
				e.stopPropagation();
				draggingRef.current = true;
				e.currentTarget.setPointerCapture(e.pointerId);
				onChange(calc(e.clientX));
			}}
			onPointerMove={(e) => {
				if (!draggingRef.current) return;
				onChange(calc(e.clientX));
			}}
			onPointerUp={(e) => {
				if (!draggingRef.current) return;
				draggingRef.current = false;
				onChange(calc(e.clientX));
				if (e.currentTarget.hasPointerCapture(e.pointerId)) {
					e.currentTarget.releasePointerCapture(e.pointerId);
				}
			}}
			onKeyDown={(e) => {
				if (e.key === "ArrowRight" || e.key === "ArrowUp")
					onChange(Math.min(1, clamped + 0.05));
				if (e.key === "ArrowLeft" || e.key === "ArrowDown")
					onChange(Math.max(0, clamped - 0.05));
			}}
			className={cn(
				"group/vol relative flex h-5 cursor-pointer items-center select-none touch-none",
				className || "w-24",
			)}
		>
			<div className="relative h-[3px] w-full rounded-full bg-white/15">
				<div
					className="h-full rounded-full bg-white"
					style={{ width: `${clamped * 100}%` }}
				/>
				<span
					aria-hidden="true"
					className="pointer-events-none absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_1px_6px_rgba(0,0,0,0.65)] transition-transform duration-150 group-hover/vol:scale-125"
					style={{ left: `${clamped * 100}%` }}
				/>
			</div>
		</div>
	);
}

function VolumePopoverButton({
	volume,
	muted,
	onVolumeChange,
	onToggleMute,
	openBelow = false,
	size = "md",
}: {
	volume: number;
	muted: boolean;
	onVolumeChange: (nextVol: number) => void;
	onToggleMute: () => void;
	openBelow?: boolean;
	size?: "sm" | "md";
}) {
	const { t } = useI18n();
	const [open, setOpen] = useState(false);
	const wrapRef = useRef<HTMLDivElement | null>(null);

	useEffect(() => {
		if (!open) return;
		const onDown = (event: MouseEvent) => {
			if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
				setOpen(false);
			}
		};
		document.addEventListener("mousedown", onDown);
		return () => document.removeEventListener("mousedown", onDown);
	}, [open]);

	const effectiveVol = muted ? 0 : volume;
	const Icon = effectiveVol === 0 ? VolumeX : effectiveVol < 0.5 ? Volume1 : Volume2;
	const btnClass = size === "sm" ? "size-6 rounded-md" : "size-7 rounded-lg";
	const iconClass = size === "sm" ? "size-3" : "size-3.5";

	return (
		<div
			ref={wrapRef}
			className="relative"
			onWheel={(e) => {
				e.preventDefault();
				const delta = e.deltaY < 0 ? 0.05 : -0.05;
				onVolumeChange(Math.max(0, Math.min(1, effectiveVol + delta)));
			}}
		>
			<button
				type="button"
				onClick={() => setOpen((v) => !v)}
				onDoubleClick={onToggleMute}
				aria-label={t("ost.player.volume")}
				title={t("ost.player.volume")}
				className={cn(
					"inline-flex items-center justify-center transition-colors",
					btnClass,
					open
						? "bg-white/15 text-white"
						: "text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-100",
				)}
			>
				<Icon className={iconClass} aria-hidden="true" />
			</button>

			{open && (
				<div
					className={cn(
						"absolute right-0 z-30 flex items-center gap-2.5 rounded-xl bg-[#0b0b0e]/95 px-3 py-2 font-sans shadow-[0_14px_36px_rgba(0,0,0,0.88)] ring-1 ring-white/[0.09] backdrop-blur-xl animate-in fade-in duration-150",
						openBelow ? "top-full mt-3" : "bottom-full mb-3",
					)}
				>
					<button
						type="button"
						onClick={onToggleMute}
						aria-label={t("ost.player.muteToggle")}
						className="inline-flex size-5 shrink-0 items-center justify-center rounded text-zinc-400 transition-colors hover:text-white"
					>
						<Icon className="size-3.5" aria-hidden="true" />
					</button>
					<WalunaVolumeSlider
						value={effectiveVol}
						onChange={onVolumeChange}
						className="w-24"
					/>
					<span className="w-8 shrink-0 text-right font-sans text-[10.5px] font-medium tabular-nums text-zinc-400">
						{Math.round(effectiveVol * 100)}%
					</span>
				</div>
			)}
		</div>
	);
}

export function OstMiniPlayer() {
	const { t } = useI18n();
	const player = useOstPlayer();
	const watchSession = usePlayerSession();
	const playerStyle = useOstPlayerStyle();
	const containerRef = useRef<HTMLDivElement | null>(null);
	const layoutKey = `${player?.videoOpen ? "v" : ""}:${player?.lyricsOpen ? "l" : ""}`;
	const { pos, dragging, dragHandlers } = useDraggableFloatingPlayer(
		containerRef,
		playerStyle,
		layoutKey,
	);
	const popoverSideRef = useRef(false);

	const [draggingProgress, setDraggingProgress] = useState<number | null>(null);
	const [thumbFailed, setThumbFailed] = useState(false);

	const track = player?.currentTrack ?? null;
	const meta = player?.animeMeta ?? null;

	useEffect(() => {
		setThumbFailed(false);
	}, [track?.kid]);

	if (!player || !track || !meta) return null;
	if (watchSession?.session && watchSession.mode === "full") return null;

	const duration = player.duration || track.durationSec || 0;
	const currentTime = player.currentTime || 0;
	const displayTime =
		draggingProgress !== null ? draggingProgress * duration : currentTime;
	const progressRatio =
		draggingProgress !== null
			? draggingProgress
			: duration > 0
				? Math.max(0, Math.min(1, currentTime / duration))
				: 0;

	const canCycle = player.queue.length > 1;
	const VolumeIcon =
		player.muted || player.volume === 0
			? VolumeX
			: player.volume < 0.5
				? Volume1
				: Volume2;
	const thumbSrc = !thumbFailed
		? resolveOstThumbUrl(track.previewUrl, meta.fallbackImage)
		: resolveOstThumbUrl(null, meta.fallbackImage);

	const isCardEmbeddedVideo = playerStyle === "card";
	// Freeze popup side (above vs below) while actively dragging so the floating video
	// or karaoke card never teleports out from under the cursor mid-drag.
	if (!dragging) {
		popoverSideRef.current = Boolean(
			pos && typeof window !== "undefined" && pos.y < window.innerHeight * 0.35,
		);
	}
	const openPopoverBelow = popoverSideRef.current;
	const defaultAnchorClass =
		playerStyle === "card"
			? "bottom-[4.35rem] right-5"
			: "bottom-[4.35rem] left-1/2 -translate-x-1/2";
	const widthClass =
		playerStyle === "thin"
			? "w-[min(calc(100vw-2rem),27rem)]"
			: playerStyle === "compact"
				? "w-[min(calc(100vw-2rem),26.5rem)]"
				: playerStyle === "card"
					? "w-[min(calc(100vw-2rem),20.5rem)]"
					: "w-[min(calc(100vw-1.5rem),34rem)]";

	return (
		<div
			ref={containerRef}
			role="region"
			aria-label={t("ost.player.ariaLabel")}
			{...dragHandlers}
			style={
				pos
					? { left: `${pos.x}px`, top: `${pos.y}px` }
					: undefined
			}
			className={cn(
				"fixed z-[45] font-sans select-none touch-none",
				widthClass,
				!pos && defaultAnchorClass,
				dragging ? "cursor-grabbing" : "cursor-grab",
			)}
		>
			{/* Floating Karaoke Video viewer anchored cleanly to the draggable player */}
			{!isCardEmbeddedVideo && player.videoOpen && track.hasVideo && (
				<div
					data-ost-floating-popup="video"
					role="dialog"
					aria-label={track.title}
					className={cn(
						"group/vid absolute left-1/2 z-[46] w-[min(calc(100vw-2rem),34rem)] -translate-x-1/2 overflow-hidden rounded-2xl bg-[#09090b] shadow-[0_28px_72px_rgba(0,0,0,0.92)] ring-1 ring-white/[0.09] animate-in fade-in zoom-in-95 duration-200",
						openPopoverBelow ? "top-full mt-2.5" : "bottom-full mb-2.5",
						dragging ? "cursor-grabbing" : "cursor-grab",
					)}
				>
					<div className="relative aspect-video w-full bg-black">
						<div
							ref={player.attachMediaHost}
							onClick={player.togglePlay}
							className={cn(
								"h-full w-full",
								dragging ? "cursor-grabbing" : "cursor-grab",
							)}
						/>

						{/* Buffering or Paused state visual feedback inside the video frame */}
						{player.isLoading ? (
							<div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35">
								<Loader2 className="size-7 animate-spin text-white/90" />
							</div>
						) : !player.isPlaying ? (
							<button
								type="button"
								data-ost-drag-surface="true"
								onClick={player.togglePlay}
								aria-label={t("ost.player.play")}
								className={cn(
									"absolute inset-0 flex items-center justify-center bg-black/25 transition-colors hover:bg-black/35",
									dragging ? "cursor-grabbing" : "cursor-grab",
								)}
							>
								<span className="inline-flex size-12 items-center justify-center rounded-full bg-white/15 text-white ring-1 ring-white/25 backdrop-blur-md">
									<Play className="size-5 translate-x-[1px] fill-current" />
								</span>
							</button>
						) : null}

						<div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-2 bg-gradient-to-b from-black/80 via-black/30 to-transparent px-3.5 py-2.5 opacity-0 transition-opacity duration-200 group-hover/vid:opacity-100">
							<p className="truncate text-xs font-medium text-zinc-100">
								{track.title}
							</p>
							<div className="pointer-events-auto flex shrink-0 items-center gap-1">
								{track.mediaIsVideo && track.hardsubFile && (
									<button
										type="button"
										onClick={player.toggleKaraokeVideo}
										aria-label={t("ost.player.karaokeToggle")}
										title={t("ost.player.karaokeToggle")}
										className={cn(
											"inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-[11px] font-medium transition-colors",
											player.karaokeVideo
												? "bg-white/18 text-white"
												: "bg-black/45 text-zinc-400 hover:bg-white/10 hover:text-zinc-100",
										)}
									>
										<Captions className="size-3.5" aria-hidden="true" />
										<span>{t("ost.player.karaokeLabel")}</span>
									</button>
								)}
								<button
									type="button"
									onClick={() => player.setVideoOpen(false)}
									aria-label={t("ost.player.hideVideo")}
									title={t("ost.player.hideVideo")}
									className="inline-flex size-7 items-center justify-center rounded-lg bg-black/45 text-zinc-300 transition-colors hover:bg-white/15 hover:text-white"
								>
									<Minimize2 className="size-3.5" aria-hidden="true" />
								</button>
							</div>
						</div>
					</div>
				</div>
			)}

			{/* Minimalist Synced Karaoke Lyrics Strip anchored cleanly to the draggable player */}
			{player.lyricsOpen && !player.videoOpen && (
				<div
					data-ost-floating-popup="lyrics"
					className={cn(
						"absolute left-1/2 z-[46] -translate-x-1/2",
						openPopoverBelow ? "top-full mt-2.5" : "bottom-full mb-2.5",
					)}
				>
					<KaraokeLyricsCard
						lyrics={player.lyrics}
						loading={player.lyricsLoading}
						currentTime={currentTime}
						artworkUrl={thumbSrc}
						onClose={() => player.setLyricsOpen(false)}
					/>
				</div>
			)}

			{/* === STYLE 1: THIN (Ultra-minimal sleek slim pill) === */}
			{playerStyle === "thin" && (
				<div className="flex h-10 items-center gap-2.5 rounded-full bg-[#0a0a0d]/92 px-2.5 shadow-[0_16px_44px_rgba(0,0,0,0.85)] ring-1 ring-white/[0.08] backdrop-blur-xl">
						<button
							type="button"
							onClick={player.togglePlay}
							aria-label={
								player.isPlaying ? t("ost.player.pause") : t("ost.player.play")
							}
							className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-zinc-100 transition-colors hover:bg-white/10"
						>
							{player.isLoading ? (
								<Loader2 className="size-3.5 animate-spin" />
							) : player.isPlaying ? (
								<Pause className="size-3.5 fill-current" />
							) : (
								<Play className="size-3.5 translate-x-[0.5px] fill-current" />
							)}
						</button>

						<p className="min-w-0 flex-1 truncate text-xs text-zinc-200">
							<span className="font-medium text-zinc-100">{track.title}</span>
							{track.artistDisplay && (
								<span className="text-zinc-500"> · {track.artistDisplay}</span>
							)}
						</p>

						<InteractiveSeekBar
							progressRatio={progressRatio}
							currentTime={currentTime}
							duration={duration}
							onSeek={player.seek}
							onDragChange={setDraggingProgress}
							heightClass="h-1 group-hover/seek:h-1.5"
							className="w-16 shrink-0 sm:w-20"
						/>

						<div className="flex shrink-0 items-center gap-0.5">
							<VolumePopoverButton
								volume={player.volume}
								muted={player.muted}
								onVolumeChange={player.setVolume}
								onToggleMute={player.toggleMute}
								openBelow={openPopoverBelow}
								size="sm"
							/>
							<button
								type="button"
								onClick={player.toggleLyrics}
								aria-label={t("ost.player.karaokeLabel")}
								title={t("ost.player.karaokeLabel")}
								className={cn(
									"inline-flex size-6 items-center justify-center rounded-full transition-colors",
									player.lyricsOpen
										? "bg-white/15 text-white"
										: "text-zinc-500 hover:text-zinc-100",
								)}
							>
								<Mic2 className="size-3" />
							</button>
							{track.hasVideo && (
								<button
									type="button"
									onClick={player.toggleVideo}
									aria-label={t("ost.player.showVideo")}
									title={t("ost.player.showVideo")}
									className={cn(
										"inline-flex size-6 items-center justify-center rounded-full transition-colors",
										player.videoOpen
											? "bg-white/15 text-white"
											: "text-zinc-500 hover:text-zinc-100",
									)}
								>
									<Film className="size-3" />
								</button>
							)}
							<button
								type="button"
								onClick={player.close}
								aria-label={t("ost.player.close")}
								className="inline-flex size-6 items-center justify-center rounded-full text-zinc-500 transition-colors hover:text-zinc-100"
							>
								<X className="size-3" />
							</button>
						</div>
					</div>
			)}

			{/* === STYLE 2: COMPACT (Intermediário clean — cover + title + inline bar) === */}
			{playerStyle === "compact" && (
				<div className="flex items-center gap-3 rounded-2xl bg-[#0a0a0d]/92 p-2 shadow-[0_20px_54px_rgba(0,0,0,0.85)] ring-1 ring-white/[0.08] backdrop-blur-xl">
						{/* Clean square/16:9 art — short click toggles play or video, drag moves player */}
						<button
							type="button"
							data-ost-drag-surface="true"
							onClick={() => {
								if (track.hasVideo) player.toggleVideo();
								else player.togglePlay();
							}}
							title={track.hasVideo ? t("ost.player.showVideo") : track.title}
							className="group/art relative h-11 w-14 shrink-0 overflow-hidden rounded-xl bg-white/[0.04] ring-1 ring-white/[0.08]"
						>
							{thumbSrc ? (
								<img
									src={thumbSrc}
									alt={track.title}
									draggable={false}
									onError={() => setThumbFailed(true)}
									className="h-full w-full object-cover transition-transform duration-200 group-hover/art:scale-105"
								/>
							) : (
								<div className="flex h-full w-full items-center justify-center text-zinc-500">
									<Music className="size-4" />
								</div>
							)}
						</button>

						<div className="min-w-0 flex-1 space-y-1">
							<div className="flex items-center justify-between gap-2">
								<p className="min-w-0 truncate text-xs text-zinc-200">
									<span className="font-medium text-zinc-100">
										{track.title}
									</span>
									{track.artistDisplay && (
										<span className="text-zinc-500">
											{" "}
											· {track.artistDisplay}
										</span>
									)}
								</p>
								<div className="flex shrink-0 items-center gap-0.5">
									<button
										type="button"
										onClick={player.prev}
										disabled={!canCycle && currentTime <= 3}
										aria-label={t("ost.player.previous")}
										className="inline-flex size-6 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-white/[0.07] hover:text-zinc-100 disabled:opacity-30"
									>
										<SkipBack className="size-3" />
									</button>
									<button
										type="button"
										onClick={player.togglePlay}
										aria-label={
											player.isPlaying
												? t("ost.player.pause")
												: t("ost.player.play")
										}
										className="inline-flex size-6 items-center justify-center rounded-full bg-zinc-100 text-zinc-950 transition-transform hover:bg-white active:scale-95"
									>
										{player.isLoading ? (
											<Loader2 className="size-3 animate-spin" />
										) : player.isPlaying ? (
											<Pause className="size-3 fill-current" />
										) : (
											<Play className="size-3 translate-x-[0.5px] fill-current" />
										)}
									</button>
									<button
										type="button"
										onClick={player.next}
										disabled={!canCycle}
										aria-label={t("ost.player.next")}
										className="inline-flex size-6 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-white/[0.07] hover:text-zinc-100 disabled:opacity-30"
									>
										<SkipForward className="size-3" />
									</button>
									<VolumePopoverButton
										volume={player.volume}
										muted={player.muted}
										onVolumeChange={player.setVolume}
										onToggleMute={player.toggleMute}
										openBelow={openPopoverBelow}
										size="sm"
									/>
									<button
										type="button"
										onClick={player.toggleLyrics}
										aria-label={t("ost.player.karaokeLabel")}
										title={t("ost.player.karaokeLabel")}
										className={cn(
											"inline-flex size-6 items-center justify-center rounded-md transition-colors",
											player.lyricsOpen
												? "bg-white/15 text-white"
												: "text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-100",
										)}
									>
										<Mic2 className="size-3" />
									</button>
									{track.hasVideo && (
										<button
											type="button"
											onClick={player.toggleVideo}
											aria-label={t("ost.player.showVideo")}
											title={t("ost.player.showVideo")}
											className={cn(
												"inline-flex size-6 items-center justify-center rounded-md transition-colors",
												player.videoOpen
													? "bg-white/15 text-white"
													: "text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-100",
											)}
										>
											<Film className="size-3" />
										</button>
									)}
									<button
										type="button"
										onClick={player.close}
										aria-label={t("ost.player.close")}
										className="inline-flex size-6 items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-white/[0.07] hover:text-zinc-100"
									>
										<X className="size-3" />
									</button>
								</div>
							</div>

							<InteractiveSeekBar
								progressRatio={progressRatio}
								currentTime={currentTime}
								duration={duration}
								onSeek={player.seek}
								onDragChange={setDraggingProgress}
								heightClass="h-1 group-hover/seek:h-1.5"
								className="py-0.5 pr-1"
							/>
						</div>
					</div>
			)}

			{/* === STYLE 3: CARD (Visual widget — cover/live karaoke video on top + clean controls below) === */}
			{playerStyle === "card" && (
				<div className="overflow-hidden rounded-2xl bg-[#0a0a0d]/95 shadow-[0_24px_64px_rgba(0,0,0,0.9)] ring-1 ring-white/[0.09] backdrop-blur-xl">
						{/* Top 16:9 Stage: shows either the clean artwork OR live Karaoke video directly inline */}
						<div className="group/stage relative aspect-video w-full overflow-hidden bg-black">
							{player.videoOpen && track.hasVideo ? (
								<div
									ref={player.attachMediaHost}
									onClick={player.togglePlay}
									className="h-full w-full"
								/>
							) : thumbSrc ? (
								<img
									src={thumbSrc}
									alt={track.title}
									draggable={false}
									onError={() => setThumbFailed(true)}
									className="h-full w-full object-cover"
								/>
							) : (
								<div className="flex h-full w-full items-center justify-center bg-zinc-950 text-zinc-600">
									<Music className="size-7" />
								</div>
							)}

							<div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-[#0a0a0d] to-transparent" />

							{/* Discreet top-right actions */}
							<div className="absolute right-2 top-2 flex items-center gap-1">
								{player.videoOpen && track.mediaIsVideo && track.hardsubFile && (
									<button
										type="button"
										onClick={player.toggleKaraokeVideo}
										aria-label={t("ost.player.karaokeToggle")}
										title={t("ost.player.karaokeToggle")}
										className={cn(
											"inline-flex size-7 items-center justify-center rounded-lg backdrop-blur-md transition-colors",
											player.karaokeVideo
												? "bg-white/20 text-white"
												: "bg-black/55 text-zinc-400 hover:bg-black/75 hover:text-white",
										)}
									>
										<Captions className="size-3.5" />
									</button>
								)}
								{track.hasVideo && (
									<button
										type="button"
										onClick={player.toggleVideo}
										aria-label={
											player.videoOpen
												? t("ost.player.hideVideo")
												: t("ost.player.showVideo")
										}
										title={
											player.videoOpen
												? t("ost.player.hideVideo")
												: t("ost.player.showVideo")
										}
										className={cn(
											"inline-flex size-7 items-center justify-center rounded-lg backdrop-blur-md transition-colors",
											player.videoOpen
												? "bg-white/20 text-white"
												: "bg-black/55 text-zinc-200 hover:bg-black/75 hover:text-white",
										)}
									>
										<Film className="size-3.5" />
									</button>
								)}
								<button
									type="button"
									onClick={player.close}
									aria-label={t("ost.player.close")}
									title={t("ost.player.close")}
									className="inline-flex size-7 items-center justify-center rounded-lg bg-black/55 text-zinc-300 backdrop-blur-md transition-colors hover:bg-black/75 hover:text-white"
								>
									<X className="size-3.5" />
								</button>
							</div>
						</div>

						{/* Bottom metadata + seek + controls */}
						<div className="space-y-2.5 px-4 pb-3.5 pt-1">
							<div className="text-center">
								<p className="truncate text-sm font-medium tracking-[-0.015em] text-zinc-100">
									{track.title}
								</p>
								<p className="mt-0.5 truncate text-xs text-zinc-500">
									{track.artistDisplay || meta.animeTitle}
								</p>
							</div>

							<div className="space-y-0.5">
								<InteractiveSeekBar
									progressRatio={progressRatio}
									currentTime={currentTime}
									duration={duration}
									onSeek={player.seek}
									onDragChange={setDraggingProgress}
									heightClass="h-1 group-hover/seek:h-1.5"
									className="py-1"
								/>
								<div className="flex items-center justify-between font-sans text-[10px] font-medium tabular-nums text-zinc-500">
									<span>{formatClock(displayTime)}</span>
									<span>{formatClock(duration)}</span>
								</div>
							</div>

							<div className="flex items-center justify-between gap-2 pt-0.5">
								{/* Inline minimal custom volume */}
								<div className="flex items-center gap-2">
									<button
										type="button"
										onClick={player.toggleMute}
										aria-label={t("ost.player.muteToggle")}
										className="text-zinc-500 transition-colors hover:text-zinc-200"
									>
										<VolumeIcon className="size-3.5" />
									</button>
									<WalunaVolumeSlider
										value={player.muted ? 0 : player.volume}
										onChange={player.setVolume}
										className="w-[4.5rem]"
									/>
								</div>

								{/* Transport + Karaoke lyrics */}
								<div className="flex items-center gap-1">
									<button
										type="button"
										onClick={player.toggleLyrics}
										aria-label={t("ost.player.karaokeLabel")}
										title={t("ost.player.karaokeLabel")}
										className={cn(
											"inline-flex size-7 items-center justify-center rounded-lg transition-colors",
											player.lyricsOpen
												? "bg-white/15 text-white"
												: "text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-100",
										)}
									>
										<Mic2 className="size-3.5" />
									</button>
									<button
										type="button"
										onClick={player.prev}
										disabled={!canCycle && currentTime <= 3}
										aria-label={t("ost.player.previous")}
										className="inline-flex size-7 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.07] hover:text-zinc-100 disabled:opacity-30"
									>
										<SkipBack className="size-3.5" />
									</button>
									<button
										type="button"
										onClick={player.togglePlay}
										aria-label={
											player.isPlaying
												? t("ost.player.pause")
												: t("ost.player.play")
										}
										className="inline-flex size-9 items-center justify-center rounded-full bg-zinc-100 text-zinc-950 transition-[background-color,transform] duration-150 hover:bg-white active:scale-95"
									>
										{player.isLoading ? (
											<Loader2 className="size-4 animate-spin" />
										) : player.isPlaying ? (
											<Pause className="size-4 fill-current" />
										) : (
											<Play className="size-4 translate-x-[0.5px] fill-current" />
										)}
									</button>
									<button
										type="button"
										onClick={player.next}
										disabled={!canCycle}
										aria-label={t("ost.player.next")}
										className="inline-flex size-7 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.07] hover:text-zinc-100 disabled:opacity-30"
									>
										<SkipForward className="size-3.5" />
									</button>
								</div>
							</div>
						</div>
					</div>
			)}

			{/* === STYLE 4: BAR (Full horizontal floating Waluna pill) === */}
			{playerStyle === "bar" && (
				<div className="relative rounded-2xl bg-[#0a0a0d]/92 shadow-[0_20px_54px_rgba(0,0,0,0.85)] ring-1 ring-white/[0.08] backdrop-blur-xl">
						<InteractiveSeekBar
							progressRatio={progressRatio}
							currentTime={currentTime}
							duration={duration}
							onSeek={player.seek}
							onDragChange={setDraggingProgress}
							heightClass="h-[1.5px] group-hover/seek:h-[3px]"
							className="absolute inset-x-3.5 -top-[5px] z-10 h-3 py-0"
						/>

						<div className="flex items-center gap-3 px-2.5 py-2">
							<button
								type="button"
								data-ost-drag-surface="true"
								onClick={() => {
									if (track.hasVideo) player.toggleVideo();
								}}
								title={track.hasVideo ? t("ost.player.showVideo") : track.title}
								className={cn(
									"relative h-10 w-14 shrink-0 overflow-hidden rounded-lg bg-white/[0.04] ring-1 ring-white/[0.08]",
									track.hasVideo && "cursor-pointer",
								)}
							>
								{thumbSrc ? (
									<img
										src={thumbSrc}
										alt={track.title}
										draggable={false}
										onError={() => setThumbFailed(true)}
										className="h-full w-full object-cover transition-transform duration-200 hover:scale-105"
									/>
								) : (
									<div className="flex h-full w-full items-center justify-center text-zinc-500">
										<Music className="size-3.5" aria-hidden="true" />
									</div>
								)}
							</button>

							<div className="min-w-0 flex-1">
								<p className="truncate text-[13px] font-medium tracking-[-0.01em] text-zinc-100">
									{track.title}
								</p>
								<p className="mt-0.5 truncate text-[11px] text-zinc-500">
									{[track.artistDisplay, meta.animeTitle]
										.filter(Boolean)
										.join(" · ")}
								</p>
							</div>

							<span className="hidden shrink-0 font-sans text-[10.5px] font-medium tabular-nums text-zinc-600 sm:inline">
								{formatClock(displayTime)}
							</span>

							<div className="flex shrink-0 items-center gap-0.5">
								<button
									type="button"
									onClick={player.prev}
									disabled={!canCycle && currentTime <= 3}
									aria-label={t("ost.player.previous")}
									title={t("ost.player.previous")}
									className="inline-flex size-7 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.07] hover:text-zinc-100 disabled:opacity-30"
								>
									<SkipBack className="size-3.5" aria-hidden="true" />
								</button>

								<button
									type="button"
									onClick={player.togglePlay}
									aria-label={
										player.isPlaying
											? t("ost.player.pause")
											: t("ost.player.play")
									}
									title={
										player.isPlaying
											? t("ost.player.pause")
											: t("ost.player.play")
									}
									className="inline-flex size-8 items-center justify-center rounded-full bg-zinc-100 text-zinc-950 transition-[background-color,transform] duration-150 hover:bg-white active:scale-95"
								>
									{player.isLoading ? (
										<Loader2
											className="size-3.5 animate-spin"
											aria-hidden="true"
										/>
									) : player.isPlaying ? (
										<Pause
											className="size-3.5 fill-current"
											aria-hidden="true"
										/>
									) : (
										<Play
											className="size-3.5 translate-x-[0.5px] fill-current"
											aria-hidden="true"
										/>
									)}
								</button>

								<button
									type="button"
									onClick={player.next}
									disabled={!canCycle}
									aria-label={t("ost.player.next")}
									title={t("ost.player.next")}
									className="inline-flex size-7 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.07] hover:text-zinc-100 disabled:opacity-30"
								>
									<SkipForward className="size-3.5" aria-hidden="true" />
								</button>

								<button
									type="button"
									onClick={player.toggleLyrics}
									aria-label={t("ost.player.karaokeLabel")}
									title={t("ost.player.karaokeLabel")}
									className={cn(
										"inline-flex size-7 items-center justify-center rounded-lg transition-colors",
										player.lyricsOpen
											? "bg-white/15 text-white"
											: "text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-100",
									)}
								>
									<Mic2 className="size-3.5" aria-hidden="true" />
								</button>

								<VolumePopoverButton
									volume={player.volume}
									muted={player.muted}
									onVolumeChange={player.setVolume}
									onToggleMute={player.toggleMute}
									openBelow={openPopoverBelow}
									size="md"
								/>

								{track.hasVideo && (
									<button
										type="button"
										onClick={player.toggleVideo}
										aria-label={
											player.videoOpen
												? t("ost.player.hideVideo")
												: t("ost.player.showVideo")
										}
										title={
											player.videoOpen
												? t("ost.player.hideVideo")
												: t("ost.player.showVideo")
										}
										className={cn(
											"inline-flex size-7 items-center justify-center rounded-lg transition-colors",
											player.videoOpen
												? "bg-white/15 text-white"
												: "text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-100",
										)}
									>
										<Film className="size-3.5" aria-hidden="true" />
									</button>
								)}

								<button
									type="button"
									onClick={player.close}
									aria-label={t("ost.player.close")}
									title={t("ost.player.close")}
									className="inline-flex size-7 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-white/[0.07] hover:text-zinc-100"
								>
									<X className="size-3.5" aria-hidden="true" />
								</button>
							</div>
						</div>
					</div>
			)}
		</div>
	);
}
