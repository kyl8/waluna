import { ArrowDown, ArrowUp } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";
import { type InfoTab, infoTabs } from "../types/info.types";
import { tabLabel } from "../utils/info-utils";
import { SeasonSelect, type SeasonSelectOption } from "./SeasonSelect";

interface LoadedInfoTabsProps {
	loading?: false;
	activeTab: InfoTab;
	showSoundtrack?: boolean;
	episodeCount: number;
	loadingEpisodes: boolean;
	seasonOptions: SeasonSelectOption[];
	selectedSeason: number;
	sortOrder: "oldest" | "newest";
	onSeasonChange: (season: number) => void;
	onSortToggle: () => void;
	onTabChange: (tab: InfoTab) => void;
}

type InfoTabsProps = LoadedInfoTabsProps | { loading: true };

export function InfoTabs(props: InfoTabsProps) {
	const { t, locale } = useI18n();
	const loading = props.loading === true;
	const loadedProps = "activeTab" in props ? props : undefined;
	const activeTab = loadedProps?.activeTab || "Episodes";
	const showSoundtrack = Boolean(loadedProps?.showSoundtrack);
	const visibleTabs: InfoTab[] = showSoundtrack
		? ["Episodes", "Soundtrack", "Relations", "Recommendations"]
		: infoTabs;
	const tabsRef = useRef<HTMLDivElement>(null);
	const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
	const [indicator, setIndicator] = useState({ left: 0, width: 0 });

	const updateIndicator = useCallback(() => {
		const activeNode = tabRefs.current[activeTab];
		const containerNode = tabsRef.current;
		if (!activeNode || !containerNode) return;
		setIndicator({
			left: activeNode.offsetLeft,
			width: activeNode.offsetWidth,
		});
	}, [activeTab, locale, showSoundtrack]);

	useEffect(() => {
		updateIndicator();
		const frame = window.requestAnimationFrame(updateIndicator);
		const containerNode = tabsRef.current;
		const observer =
			containerNode && typeof ResizeObserver !== "undefined"
				? new ResizeObserver(updateIndicator)
				: undefined;
		if (containerNode && observer) observer.observe(containerNode);
		window.addEventListener("resize", updateIndicator);
		return () => {
			window.cancelAnimationFrame(frame);
			observer?.disconnect();
			window.removeEventListener("resize", updateIndicator);
		};
	}, [updateIndicator]);

	return (
		<div className="waluna-overlay-font mx-auto mb-9 grid w-full max-w-5xl grid-cols-1 items-center gap-x-6 gap-y-2 px-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
			<div className="hidden sm:block" aria-hidden="true" />
			<div
				ref={tabsRef}
				className="relative flex items-center justify-center gap-6 justify-self-center sm:gap-10"
			>
				{loading ? (
					<div className="flex items-center gap-8 py-4" aria-hidden="true">
						<Skeleton width={76} height={15} borderRadius={6} />
						<Skeleton width={68} height={15} borderRadius={6} />
						<Skeleton width={88} height={15} borderRadius={6} />
					</div>
				) : (
					<>
						{visibleTabs.map((tab) => (
							<button
								type="button"
								key={tab}
								ref={(node) => {
									tabRefs.current[tab] = node;
								}}
								onClick={() => loadedProps?.onTabChange(tab)}
								className={`relative py-4 text-[15px] tracking-[-0.01em] transition duration-200 ease-out whitespace-nowrap ${activeTab === tab ? "font-semibold text-zinc-100" : "font-medium text-zinc-400 hover:-translate-y-0.5 hover:text-zinc-100"}`}
							>
								{tabLabel(tab, locale)}
							</button>
						))}
						<span
							className="pointer-events-none absolute bottom-0 left-0 h-[2px] w-px origin-left rounded-full bg-foreground transition-transform duration-300 [transition-timing-function:cubic-bezier(0.16,1,0.3,1)]"
							style={{
								transform: `translateX(${indicator.left}px) scaleX(${Math.max(indicator.width, 0)})`,
							}}
						/>
					</>
				)}
			</div>
			<div className="flex min-w-0 items-center justify-center sm:justify-end">
				{loading ? (
					<div className="hidden items-center gap-4 sm:flex" aria-hidden="true">
						<span className="text-sm">
							<Skeleton width={92} />
						</span>
						<span className="text-sm">
							<Skeleton width={72} />
						</span>
					</div>
				) : loadedProps &&
					activeTab === "Episodes" &&
					loadedProps.episodeCount > 0 &&
					!loadedProps.loadingEpisodes ? (
					<div className="flex shrink-0 items-center gap-2.5 animate-in fade-in duration-500">
						{loadedProps.seasonOptions.length > 1 && (
							<div className="flex items-center py-2">
								<SeasonSelect
									options={loadedProps.seasonOptions}
									value={loadedProps.selectedSeason}
									onValueChange={loadedProps.onSeasonChange}
								/>
							</div>
						)}
						<button
							type="button"
							onClick={loadedProps.onSortToggle}
							className="group inline-flex h-9 shrink-0 items-center gap-2 rounded-xl bg-[#111113]/90 px-3.5 text-xs transition-[background-color,color,transform] duration-150 hover:bg-[#18181b] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
						>
							<span className="text-[11px] font-medium text-zinc-500">
								{t("info.orderLabel")}
							</span>
							<span className="font-semibold text-zinc-100">
								{loadedProps.sortOrder === "oldest"
									? t("info.orderOldest")
									: t("info.orderNewest")}
							</span>
							{loadedProps.sortOrder === "oldest" ? (
								<ArrowUp
									size={13.5}
									className="text-zinc-400 transition-colors group-hover:text-zinc-100"
								/>
							) : (
								<ArrowDown
									size={13.5}
									className="text-zinc-400 transition-colors group-hover:text-zinc-100"
								/>
							)}
						</button>
					</div>
				) : null}
			</div>
		</div>
	);
}
