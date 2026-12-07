import { createFileRoute } from "@tanstack/react-router";
import { Globe, KeyRound, type LucideIcon, Search } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { SourcesHeader } from "@/features/sources/components/SourcesHeader";
import { cn } from "@/lib/utils";

const SourceManager = lazy(() =>
	import("@/components/sources/source-manager").then((module) => ({
		default: module.SourceManager,
	})),
);
const SourceAuthManager = lazy(() =>
	import("@/components/sources/source-auth-manager").then((module) => ({
		default: module.SourceAuthManager,
	})),
);
const UnifiedSearchPanel = lazy(() =>
	import("@/features/sources/components/UnifiedSearchPanel").then((module) => ({
		default: module.UnifiedSearchPanel,
	})),
);

type SourcePageTab = "manager" | "search" | "auth";

export const Route = createFileRoute("/sources")({
	validateSearch: (
		search: Record<string, unknown>,
	): { tab?: SourcePageTab } => {
		const tab = search.tab;
		if (tab === "manager" || tab === "search" || tab === "auth") {
			return { tab };
		}
		return {};
	},
	component: SourcesPage,
});

const sourceTabs: Array<{
	icon: LucideIcon;
	id: SourcePageTab;
	label: string;
}> = [
	{ id: "manager", label: "Sources", icon: Globe },
	{ id: "search", label: "Search", icon: Search },
	{ id: "auth", label: "Auth", icon: KeyRound },
];

function SourcesPage() {
	const search = Route.useSearch();
	const [activeTab, setActiveTab] = useState<SourcePageTab>(
		() => search.tab ?? "manager",
	);

	useEffect(() => {
		if (search.tab) {
			setActiveTab(search.tab);
		}
	}, [search.tab]);

	return (
		<div className="min-h-screen text-zinc-100">
			<div className="waluna-page-gutter mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-7 py-8">
				<SourcesHeader />

				<div className="space-y-7">
					<SourceTabs activeTab={activeTab} onTabChange={setActiveTab} />

					{activeTab === "manager" && (
						<Suspense fallback={<div className="min-h-40" aria-busy="true" />}>
							<SourceManager />
						</Suspense>
					)}

					{activeTab === "search" && (
						<Suspense fallback={<div className="min-h-40" aria-busy="true" />}>
							<UnifiedSearchPanel />
						</Suspense>
					)}

					{activeTab === "auth" && (
						<Suspense fallback={<div className="min-h-40" aria-busy="true" />}>
							<SourceAuthManager />
						</Suspense>
					)}
				</div>
			</div>
		</div>
	);
}

function SourceTabs({
	activeTab,
	onTabChange,
}: {
	activeTab: SourcePageTab;
	onTabChange: (tab: SourcePageTab) => void;
}) {
	const tabsRef = useRef<HTMLDivElement>(null);
	const tabRefs = useRef<Record<SourcePageTab, HTMLButtonElement | null>>({
		manager: null,
		search: null,
		auth: null,
	});
	const [indicator, setIndicator] = useState({ left: 0, width: 0 });

	useEffect(() => {
		const updateIndicator = () => {
			const activeNode = tabRefs.current[activeTab];
			if (!activeNode) return;
			setIndicator({
				left: activeNode.offsetLeft,
				width: activeNode.offsetWidth,
			});
		};

		updateIndicator();
		window.addEventListener("resize", updateIndicator);
		return () => window.removeEventListener("resize", updateIndicator);
	}, [activeTab]);

	return (
		<nav className="home-row-scroll overflow-x-auto border-b border-zinc-900 px-1">
			<div
				ref={tabsRef}
				className="relative mx-auto flex min-w-max items-center gap-6 sm:gap-10"
			>
				{sourceTabs.map((tab) => {
					const Icon = tab.icon;
					const active = activeTab === tab.id;

					return (
						<button
							key={tab.id}
							ref={(node) => {
								tabRefs.current[tab.id] = node;
							}}
							type="button"
							onClick={() => onTabChange(tab.id)}
							className={cn(
								"relative flex items-center gap-2 whitespace-nowrap py-4 text-base transition duration-200 ease-out",
								active
									? "font-bold text-zinc-100"
									: "font-medium text-zinc-500 hover:-translate-y-0.5 hover:text-zinc-100",
							)}
						>
							<Icon className="h-4 w-4" />
							{tab.label}
						</button>
					);
				})}
				<span
					className="pointer-events-none absolute bottom-[-1px] left-0 h-[2px] w-px origin-left rounded-full bg-zinc-100 transition-transform duration-300 [transition-timing-function:cubic-bezier(0.16,1,0.3,1)]"
					style={{
						transform: `translateX(${indicator.left}px) scaleX(${Math.max(indicator.width, 0)})`,
					}}
				/>
			</div>
		</nav>
	);
}
