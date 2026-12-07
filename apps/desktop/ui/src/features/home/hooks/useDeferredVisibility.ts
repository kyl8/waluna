import { useEffect, useRef, useState } from "react";

export function useDeferredVisibility<T extends HTMLElement = HTMLDivElement>(
	rootMargin = "420px",
) {
	const ref = useRef<T | null>(null);
	const [isVisible, setIsVisible] = useState(false);

	useEffect(() => {
		if (isVisible) return;
		if (typeof window === "undefined") return;

		const node = ref.current;
		if (!node || !("IntersectionObserver" in window)) {
			setIsVisible(true);
			return;
		}

		const observer = new IntersectionObserver(
			([entry]) => {
				if (!entry?.isIntersecting) return;
				setIsVisible(true);
				observer.disconnect();
			},
			{ rootMargin },
		);

		observer.observe(node);
		return () => observer.disconnect();
	}, [isVisible, rootMargin]);

	return { isVisible, ref };
}
