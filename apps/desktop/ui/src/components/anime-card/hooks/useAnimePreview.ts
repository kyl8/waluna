import {
	type FocusEvent,
	type KeyboardEvent,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import {
	getAppPerformanceLifecycleSnapshot,
	subscribeAppPerformanceLifecycle,
} from "@/lib/app-performance-lifecycle";
import {
	getPreviewPosition,
	PREVIEW_CLOSE_DELAY,
	PREVIEW_EXIT_DELAY,
	PREVIEW_OPEN_DELAY,
} from "../utils/preview-position";

export function useAnimePreview() {
	const anchorRef = useRef<HTMLAnchorElement | null>(null);
	const previewRef = useRef<HTMLDivElement | null>(null);
	const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const [renderPreview, setRenderPreview] = useState(false);
	const [previewVisible, setPreviewVisible] = useState(false);
	const [position, setPosition] = useState({ top: 0, left: 0, width: 280 });

	const clearTimer = useCallback((ref: typeof openTimerRef) => {
		if (ref.current) clearTimeout(ref.current);
		ref.current = null;
	}, []);

	const syncPosition = useCallback(() => {
		if (anchorRef.current && typeof window !== "undefined")
			setPosition(getPreviewPosition(anchorRef.current));
	}, []);

	const closePreview = useCallback(() => {
		clearTimer(openTimerRef);
		clearTimer(closeTimerRef);
		setPreviewVisible(false);
		clearTimer(exitTimerRef);
		exitTimerRef.current = setTimeout(
			() => setRenderPreview(false),
			PREVIEW_EXIT_DELAY,
		);
	}, [clearTimer]);

	const keepOpen = useCallback(() => {
		clearTimer(closeTimerRef);
		clearTimer(exitTimerRef);
		if (renderPreview) setPreviewVisible(true);
	}, [clearTimer, renderPreview]);

	const openPreview = useCallback(() => {
		if (typeof window === "undefined") return;
		clearTimer(closeTimerRef);
		clearTimer(exitTimerRef);
		if (renderPreview) {
			syncPosition();
			setPreviewVisible(true);
			return;
		}
		clearTimer(openTimerRef);
		openTimerRef.current = setTimeout(() => {
			syncPosition();
			setRenderPreview(true);
			window.requestAnimationFrame(() => setPreviewVisible(true));
		}, PREVIEW_OPEN_DELAY);
	}, [clearTimer, renderPreview, syncPosition]);

	const scheduleClose = useCallback(() => {
		clearTimer(openTimerRef);
		clearTimer(closeTimerRef);
		closeTimerRef.current = setTimeout(closePreview, PREVIEW_CLOSE_DELAY);
	}, [clearTimer, closePreview]);

	const handleBlur = useCallback(
		(event: FocusEvent<HTMLElement | HTMLDivElement>) => {
			const nextFocused = event.relatedTarget;
			if (
				nextFocused instanceof Node &&
				(anchorRef.current?.contains(nextFocused) ||
					previewRef.current?.contains(nextFocused))
			)
				return;
			scheduleClose();
		},
		[scheduleClose],
	);

	const handleCardKeyDown = useCallback(
		(event: KeyboardEvent<HTMLElement>) => {
			if (event.key === "Escape" && renderPreview) {
				event.stopPropagation();
				closePreview();
			}
		},
		[closePreview, renderPreview],
	);

	useEffect(
		() => () => {
			clearTimer(openTimerRef);
			clearTimer(closeTimerRef);
			clearTimer(exitTimerRef);
		},
		[clearTimer],
	);

	useEffect(() => {
		if (!renderPreview) return;
		const closeWhenInactive = () => {
			if (!getAppPerformanceLifecycleSnapshot().uiActive) closePreview();
		};
		closeWhenInactive();
		return subscribeAppPerformanceLifecycle(closeWhenInactive);
	}, [closePreview, renderPreview]);

	useEffect(() => {
		if (!renderPreview) return;
		const handleResize = () => syncPosition();
		const handleScroll = () => {
			if (!anchorRef.current) return;
			const rect = anchorRef.current.getBoundingClientRect();
			const threshold = rect.height * 0.15;
			const inViewport =
				rect.bottom > threshold &&
				rect.top < window.innerHeight - threshold &&
				rect.right > threshold &&
				rect.left < window.innerWidth - threshold;
			if (inViewport) {
				syncPosition();
			} else {
				closePreview();
			}
		};
		window.addEventListener("resize", handleResize, { passive: true });
		window.addEventListener("scroll", handleScroll, {
			capture: true,
			passive: true,
		});
		return () => {
			window.removeEventListener("resize", handleResize);
			window.removeEventListener("scroll", handleScroll, true);
		};
	}, [renderPreview, syncPosition, closePreview]);

	useEffect(() => {
		if (!renderPreview) return;
		const handleEscape = (event: globalThis.KeyboardEvent) => {
			if (event.key === "Escape") {
				event.stopPropagation();
				closePreview();
			}
		};
		window.addEventListener("keydown", handleEscape);
		return () => window.removeEventListener("keydown", handleEscape);
	}, [closePreview, renderPreview]);

	return {
		anchorRef,
		previewRef,
		renderPreview,
		previewVisible,
		position,
		openPreview,
		scheduleClose,
		handleBlur,
		handleCardKeyDown,
		closePreview,
		keepOpen,
	};
}

export type AnimePreviewState = ReturnType<typeof useAnimePreview>;
