import { ChevronLeft, ChevronRight } from "lucide-react";
import { type RefObject, useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";

export function ProfileRailArrowButton({
	direction,
	visible,
	ariaLabel,
	onClick,
}: {
	direction: "left" | "right";
	visible: boolean;
	ariaLabel: string;
	onClick: () => void;
}) {
	const Icon = direction === "left" ? ChevronLeft : ChevronRight;

	return (
		<button
			type="button"
			onClick={onClick}
			aria-label={ariaLabel}
			aria-hidden={!visible}
			tabIndex={visible ? 0 : -1}
			className={cn(
				"absolute top-1/2 z-20 flex size-10 -translate-y-1/2 transform-gpu items-center justify-center rounded-full bg-zinc-950/90 text-zinc-200 shadow-[0_8px_24px_rgba(0,0,0,0.65)] ring-1 ring-white/10 backdrop-blur-sm transition-[opacity,transform,background-color,color] duration-150 hover:scale-105 hover:bg-zinc-900 hover:text-white active:scale-95",
				direction === "left" ? "left-2" : "right-4",
				visible
					? "opacity-100"
					: "pointer-events-none scale-90 opacity-0",
			)}
		>
			<Icon className="size-5" aria-hidden="true" />
		</button>
	);
}

export function useRailScrollState(
	scrollRef: RefObject<HTMLDivElement | null>,
) {
	const [state, setState] = useState({
		canScrollLeft: false,
		canScrollRight: false,
	});

	const update = useCallback(() => {
		const node = scrollRef.current;
		if (!node) return;
		const maxScroll = node.scrollWidth - node.clientWidth;
		setState((current) => {
			const next = {
				canScrollLeft: node.scrollLeft > 4,
				canScrollRight: node.scrollLeft < maxScroll - 4,
			};
			if (
				current.canScrollLeft === next.canScrollLeft &&
				current.canScrollRight === next.canScrollRight
			) {
				return current;
			}
			return next;
		});
	}, [scrollRef]);

	useEffect(() => {
		update();
	});

	useEffect(() => {
		const node = scrollRef.current;
		if (!node) return;
		update();
		node.addEventListener("scroll", update, { passive: true });
		window.addEventListener("resize", update);
		const observer =
			"ResizeObserver" in window ? new ResizeObserver(update) : undefined;
		observer?.observe(node);
		return () => {
			node.removeEventListener("scroll", update);
			window.removeEventListener("resize", update);
			observer?.disconnect();
		};
	}, [scrollRef, update]);

	return { ...state, update };
}
