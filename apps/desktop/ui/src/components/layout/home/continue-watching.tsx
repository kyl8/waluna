import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useCallback, useRef } from "react";
import { useI18n } from "@/lib/i18n";
import type { LibraryAnime } from "@/server/library";
import { ContinueWatchingCard } from "./continue-watching-card";
import {
	getRowScrollTarget,
	RowArrowButton,
	useRowScrollState,
} from "./media-row";

export function ContinueWatching({ items }: { items: LibraryAnime[] }) {
	const { t } = useI18n();
	const scrollRef = useRef<HTMLDivElement>(null);
	const scrollBusyRef = useRef(false);
	const {
		canScrollLeft,
		canScrollRight,
		railGap,
		update: updateScrollState,
	} = useRowScrollState(scrollRef, {
		fixedGap: 16,
		itemCount: items?.length ?? 0,
	});
	const scrollRow = useCallback(
		(direction: -1 | 1) => {
			if (scrollBusyRef.current) return;
			const node = scrollRef.current;
			if (!node) return;
			const target = getRowScrollTarget(node, direction);
			if (target === null) return;
			scrollBusyRef.current = true;
			node.scrollTo({
				behavior: "smooth",
				left: target,
			});
			requestAnimationFrame(updateScrollState);
			window.setTimeout(updateScrollState, 180);
			window.setTimeout(() => {
				updateScrollState();
				scrollBusyRef.current = false;
			}, 400);
		},
		[updateScrollState],
	);

	if (!items || items.length === 0) return null;

	return (
		<section
			className="group/row relative z-10 animate-in fade-in duration-300"
			aria-label={t("home.continueWatching")}
		>
			<div className="relative mb-3 flex min-h-7 items-center justify-between px-5 sm:px-7">
				<h2 className="text-base font-semibold tracking-tight text-zinc-100 md:text-lg">
					{t("home.continueWatching")}
				</h2>
				<Link
					to="/library"
					className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500 transition-colors duration-150 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/25"
				>
					{t("home.viewLibrary")}
					<ArrowRight
						size={13}
						className="transition-transform duration-150 group-hover/row:translate-x-0.5"
					/>
				</Link>
			</div>

			<div className="group/scroll relative px-4 sm:px-6">
				<RowArrowButton
					direction="left"
					visible={canScrollLeft}
					onClick={() => scrollRow(-1)}
				/>
				<div
					ref={scrollRef}
					className="home-row-scroll flex snap-x snap-mandatory scroll-px-1 overflow-x-auto scroll-smooth px-1 pb-5 pt-1"
					style={{ columnGap: railGap }}
				>
					{items.map((item) => (
						<div
							key={item.anilistId}
							data-media-row-item
							className="w-[228px] max-w-[calc(100vw-3rem)] shrink-0 snap-start sm:w-[244px]"
						>
							<ContinueWatchingCard item={item} />
						</div>
					))}
				</div>
				<RowArrowButton
					direction="right"
					visible={canScrollRight}
					onClick={() => scrollRow(1)}
				/>
			</div>
		</section>
	);
}
