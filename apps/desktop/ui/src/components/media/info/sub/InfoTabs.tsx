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
	const { t } = useI18n();
	const loading = props.loading === true;
	const loadedProps = "activeTab" in props ? props : undefined;
	const activeTab = loadedProps?.activeTab || "Episodes";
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
	}, [activeTab]);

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
		<div className="mx-auto mb-10 grid w-full max-w-5xl grid-cols-1 items-center gap-x-6 gap-y-2 px-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
			<div className="hidden sm:block" aria-hidden="true" />
			<div
				ref={tabsRef}
				className="relative flex items-center justify-center gap-6 justify-self-center sm:gap-10"
			>
				{infoTabs.map((tab) => (
					<button
						type="button"
						key={tab}
						ref={(node) => {
							tabRefs.current[tab] = node;
						}}
						onClick={() => loadedProps?.onTabChange(tab)}
						disabled={loading}
						className={`relative py-4 text-base transition duration-200 ease-out whitespace-nowrap ${activeTab === tab ? "text-foreground font-bold" : "text-muted-foreground font-medium hover:-translate-y-0.5 hover:text-foreground"}`}
					>
						{tabLabel(tab)}
					</button>
				))}
				<span
					className="pointer-events-none absolute bottom-0 left-0 h-[2px] w-px origin-left rounded-full bg-foreground transition-transform duration-300 [transition-timing-function:cubic-bezier(0.16,1,0.3,1)]"
					style={{
						transform: `translateX(${indicator.left}px) scaleX(${Math.max(indicator.width, 0)})`,
					}}
				/>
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
					<div className="flex shrink-0 items-center gap-3 animate-in fade-in duration-500">
						{loadedProps.seasonOptions.length > 1 && (
							<div className="flex items-center gap-2 py-3 text-sm font-medium text-muted-foreground">
								<SeasonSelect
									options={loadedProps.seasonOptions}
									value={loadedProps.selectedSeason}
									onValueChange={loadedProps.onSeasonChange}
								/>
							</div>
						)}
						{loadedProps.seasonOptions.length > 1 && (
							<div className="hidden h-4 w-px bg-white/10 sm:block" />
						)}
						<button
							type="button"
							onClick={loadedProps.onSortToggle}
							className="flex shrink-0 items-center gap-2 py-3 text-sm font-medium text-muted-foreground transition-[color,opacity,transform] hover:text-foreground sm:py-4"
						>
							<span className="text-[10px] font-black uppercase tracking-widest opacity-30">
								{t("info.orderLabel")}
							</span>
							<span className="text-sm font-bold text-foreground/80">
								{loadedProps.sortOrder === "oldest"
									? t("info.orderOldest")
									: t("info.orderNewest")}
							</span>
							{loadedProps.sortOrder === "oldest" ? (
								<ArrowUp size={14} className="text-primary/60" />
							) : (
								<ArrowDown size={14} className="text-primary/60" />
							)}
						</button>
					</div>
				) : null}
			</div>
		</div>
	);
}
