import { Check, Copy, Download, Film, Loader2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { useProfileCustomizationsEnabled } from "@/hooks/useProfileCustomizations";
import { useI18n } from "@/lib/i18n";
import type { ProfileStats, UserProfile } from "@/server/profiles";
import {
	createWrappedCardRenderer,
	encodeWrappedCardGif,
	loadWrappedCardAssets,
	revokeObjectUrls,
	type WrappedCardRenderer,
	type WrappedFavoriteItem,
	WRAPPED_GIF_DURATION_SECONDS,
} from "./profile-wrapped-card-renderer";

export type { WrappedFavoriteItem };

interface ProfileWrappedCardModalProps {
	open: boolean;
	profile: UserProfile;
	stats?: ProfileStats;
	favorites: WrappedFavoriteItem[];
	onClose: () => void;
}

interface WrappedCardScene {
	renderer: WrappedCardRenderer;
	dispose: () => void;
}

function triggerBlobDownload(blob: Blob, filename: string) {
	const url = URL.createObjectURL(blob);
	const anchor = document.createElement("a");
	anchor.href = url;
	anchor.download = filename;
	document.body.appendChild(anchor);
	anchor.click();
	anchor.remove();
	window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function createCanvasForRenderer(renderer: WrappedCardRenderer) {
	const canvas = document.createElement("canvas");
	canvas.width = renderer.width;
	canvas.height = renderer.height;
	const ctx = canvas.getContext("2d");
	if (!ctx) return null;
	renderer.drawFrame(ctx, 0);
	return canvas;
}

export function ProfileWrappedCardModal({
	open,
	profile,
	stats,
	favorites,
	onClose,
}: ProfileWrappedCardModalProps) {
	const { t, locale } = useI18n();
	const customizationsEnabled = useProfileCustomizationsEnabled();
	const effectiveProfile = useMemo(
		() =>
			customizationsEnabled
				? profile
				: {
						...profile,
						cosmetics: undefined,
						avatarDecoration: null,
						nameplate: null,
						profileEffect: null,
						profileTheme: null,
						nameStyle: null,
					},
		[customizationsEnabled, profile],
	);
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const exportTokenRef = useRef(0);
	const [scene, setScene] = useState<WrappedCardScene | null>(null);
	const [rendering, setRendering] = useState(false);
	const [copied, setCopied] = useState(false);
	const [gifBusy, setGifBusy] = useState(false);
	const [gifProgress, setGifProgress] = useState<number | null>(null);

	useEffect(() => {
		exportTokenRef.current += 1;
		if (!open) {
			setScene(null);
			setRendering(false);
			setGifBusy(false);
			setGifProgress(null);
			return;
		}

		let cancelled = false;
		let delivered = false;
		let objectUrls: string[] = [];
		setRendering(true);
		setScene(null);
		setGifBusy(false);
		setGifProgress(null);

		void (async () => {
			try {
				const loaded = await loadWrappedCardAssets(
					effectiveProfile,
					favorites,
					customizationsEnabled,
				);
				objectUrls = loaded.objectUrls;
				if (cancelled) {
					loaded.revoke();
					return;
				}
				const renderer = createWrappedCardRenderer(
					loaded.assets,
					effectiveProfile,
					stats,
					favorites,
					locale,
				);
				delivered = true;
				setScene({ renderer, dispose: loaded.revoke });
				setRendering(false);
			} catch {
				if (!cancelled) {
					setRendering(false);
					toast.error(t("profileWrapped.generateError"));
				}
			}
		})();

		return () => {
			cancelled = true;
			if (!delivered) revokeObjectUrls(objectUrls);
		};
	}, [open, effectiveProfile, stats, favorites, customizationsEnabled, locale, t]);

	useEffect(() => {
		if (!scene) return;
		return () => scene.dispose();
	}, [scene]);

	useEffect(() => {
		if (!open || !scene) return;
		const canvas = canvasRef.current;
		if (!canvas) return;
		const ctx = canvas.getContext("2d");
		if (!ctx) return;
		canvas.width = scene.renderer.width;
		canvas.height = scene.renderer.height;
		scene.renderer.drawFrame(ctx, 0);

		const reduceMotion =
			typeof window.matchMedia === "function" &&
			window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		const animationsOff =
			document.documentElement.dataset.walunaAnimations === "off";
		if (reduceMotion || animationsOff) return;

		let raf = 0;
		let lastDraw = 0;
		const frameInterval = 1000 / 12;
		const tick = (now: number) => {
			if (now - lastDraw >= frameInterval) {
				lastDraw = now;
				scene.renderer.drawFrame(
					ctx,
					(now / 1000) % WRAPPED_GIF_DURATION_SECONDS,
				);
			}
			raf = requestAnimationFrame(tick);
		};
		raf = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(raf);
	}, [open, scene]);

	useEffect(() => {
		if (!open) return;
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === "Escape") onClose();
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [open, onClose]);

	if (!open || typeof document === "undefined") return null;

	const actionsDisabled = rendering || !scene || gifBusy;

	const handleDownload = () => {
		if (!scene) return;
		const canvas = createCanvasForRenderer(scene.renderer);
		if (!canvas) return;
		canvas.toBlob((blob) => {
			if (!blob) {
				toast.error(t("profileWrapped.imageError"));
				return;
			}
			triggerBlobDownload(blob, `waluna-card-${profile.id}.png`);
			toast.success(t("profileWrapped.exportedPng"));
		}, "image/png");
	};

	const handleDownloadGif = async () => {
		if (!scene || gifBusy) return;
		const token = exportTokenRef.current + 1;
		exportTokenRef.current = token;
		setGifBusy(true);
		setGifProgress(0);
		try {
			const blob = await encodeWrappedCardGif(scene.renderer, {
				onProgress: (progress) => {
					if (exportTokenRef.current === token) setGifProgress(progress);
				},
				isCancelled: () => exportTokenRef.current !== token,
			});
			if (!blob || exportTokenRef.current !== token) return;
			triggerBlobDownload(blob, `waluna-card-${profile.id}.gif`);
			toast.success(t("profileWrapped.exportedGif"));
		} catch {
			if (exportTokenRef.current === token) {
				toast.error(t("profileWrapped.gifError"));
			}
		} finally {
			if (exportTokenRef.current === token) {
				setGifBusy(false);
				setGifProgress(null);
			}
		}
	};

	const handleCopy = async () => {
		if (!scene) return;
		const canvas = createCanvasForRenderer(scene.renderer);
		if (!canvas) return;
		try {
			const blob = await new Promise<Blob | null>((resolve) =>
				canvas.toBlob(resolve, "image/png"),
			);
			if (!blob) throw new Error(t("profileWrapped.imageError"));
			await navigator.clipboard.write([
				new ClipboardItem({ "image/png": blob }),
			]);
			setCopied(true);
			toast.success(t("profileWrapped.copiedToast"));
			window.setTimeout(() => setCopied(false), 2000);
		} catch {
			toast.error(t("profileWrapped.copyError"));
		}
	};

	const gifPercent = Math.round((gifProgress ?? 0) * 100);

	return createPortal(
		<div
			className="waluna-library-backdrop fixed inset-0 z-[220] flex items-center justify-center bg-black/75 px-4 pt-12 pb-6 backdrop-blur-sm"
			onClick={onClose}
			role="dialog"
			aria-modal="true"
			aria-label={t("profileWrapped.modalAria")}
		>
			<div
				onClick={(e) => e.stopPropagation()}
				className="waluna-library-modal w-full max-w-3xl rounded-2xl bg-zinc-950 p-5 shadow-2xl ring-1 ring-white/[0.06]"
			>
				<div className="relative mb-4 flex items-center justify-center">
					<div className="text-center">
						<h3 className="text-sm font-semibold text-zinc-100">
							{t("profileWrapped.title")}
						</h3>
						<p className="text-[11px] text-zinc-500">
							{t("profileWrapped.subtitle")}
						</p>
					</div>
					<button
						type="button"
						onClick={onClose}
						className="absolute right-0 top-0 rounded-lg p-1.5 text-zinc-500 transition hover:bg-zinc-900 hover:text-zinc-100"
						aria-label={t("common.close")}
					>
						<X className="size-4" />
					</button>
				</div>

				<div className="relative overflow-hidden rounded-xl bg-zinc-900/50 ring-1 ring-white/[0.06]">
					<canvas ref={canvasRef} className="block aspect-[1200/630] w-full" />
					{(rendering || !scene) && (
						<div className="absolute inset-0 flex items-center justify-center bg-zinc-950/70">
							<Loader2 className="size-5 animate-spin text-zinc-300" />
						</div>
					)}
					{gifBusy && (
						<div className="pointer-events-none absolute inset-x-0 bottom-0 h-1 bg-black/40">
							<div
								className="h-full bg-zinc-200 transition-[width] duration-150"
								style={{ width: `${gifPercent}%` }}
							/>
						</div>
					)}
				</div>

				<div className="mt-4 flex flex-wrap justify-end gap-2">
					<button
						type="button"
						onClick={handleCopy}
						disabled={actionsDisabled}
						className="inline-flex h-9 items-center gap-2 rounded-lg bg-zinc-900 px-4 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
					>
						{copied ? (
							<Check className="size-3.5" />
						) : (
							<Copy className="size-3.5" />
						)}
						<span>
							{copied ? t("common.copied") : t("profileWrapped.copyImage")}
						</span>
					</button>
					<button
						type="button"
						onClick={handleDownloadGif}
						disabled={actionsDisabled}
						className="inline-flex h-9 items-center gap-2 rounded-lg bg-zinc-900 px-4 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
					>
						{gifBusy ? (
							<Loader2 className="size-3.5 animate-spin" />
						) : (
							<Film className="size-3.5" />
						)}
						<span>
							{gifBusy
								? t("profileWrapped.generatingGif", { percent: gifPercent })
								: t("profileWrapped.downloadGif")}
						</span>
					</button>
					<button
						type="button"
						onClick={handleDownload}
						disabled={actionsDisabled}
						className="inline-flex h-9 items-center gap-2 rounded-lg bg-zinc-300 px-4 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-50"
					>
						<Download className="size-3.5" />
						<span>{t("profileWrapped.downloadPng")}</span>
					</button>
				</div>
			</div>
		</div>,
		document.body,
	);
}
