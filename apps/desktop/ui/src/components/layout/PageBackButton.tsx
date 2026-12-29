import { useRouter, useRouterState } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";
import { useEffect, useRef } from "react";
import { useI18n } from "@/lib/i18n";

const CHILD_ROUTE_PARENTS: ReadonlyArray<{ prefix: string; parent: string }> = [
	{ prefix: "/info/", parent: "/" },
];

export function getChildRouteParent(pathname: string): string | null {
	for (const rule of CHILD_ROUTE_PARENTS) {
		if (pathname.startsWith(rule.prefix)) return rule.parent;
	}
	return null;
}

export function updateNavigationTrail(
	trail: string[],
	pathname: string,
	href: string,
): string[] {
	if (pathname.startsWith("/watch/")) return trail;

	const childParent = getChildRouteParent(pathname);
	if (!childParent) {
		return [href];
	}

	if (trail.length === 0) {
		return [childParent, href];
	}

	const last = trail[trail.length - 1];
	if (last === href) return trail;

	const existingIndex = trail.lastIndexOf(href);
	if (existingIndex >= 0) {
		return trail.slice(0, existingIndex + 1);
	}

	return [...trail, href];
}

export function PageBackButton() {
	const { t } = useI18n();
	const router = useRouter();
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});
	const href = useRouterState({
		select: (state) => state.location.href,
	});
	const trailRef = useRef<string[]>([]);

	useEffect(() => {
		trailRef.current = updateNavigationTrail(trailRef.current, pathname, href);
	}, [pathname, href]);

	const fallbackParent = getChildRouteParent(pathname);
	if (!fallbackParent) return null;

	const handleBack = () => {
		const trail = trailRef.current;
		const nextTrail =
			trail.length > 1 && trail[trail.length - 1] === href
				? trail.slice(0, -1)
				: trail;
		const target = nextTrail[nextTrail.length - 1] || fallbackParent;
		trailRef.current = nextTrail;
		void router.navigate({ href: target });
	};

	return (
		<button
			type="button"
			onClick={handleBack}
			aria-label={t("common.back")}
			title={t("common.back")}
			className="fixed left-4 top-[calc(var(--waluna-titlebar-height,0px)+0.75rem)] z-30 inline-flex size-9 items-center justify-center rounded-full text-white/75 transition-[color,background-color,transform] duration-150 hover:bg-white/10 hover:text-white active:scale-95 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30"
		>
			<ChevronLeft size={22} strokeWidth={2} aria-hidden="true" />
		</button>
	);
}
