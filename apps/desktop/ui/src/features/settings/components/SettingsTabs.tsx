import type { LucideIcon } from "lucide-react";
import {
	Activity,
	Database,
	HardDrive,
	KeyRound,
	Palette,
	Play,
	Shield,
} from "lucide-react";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { type TranslationKey, useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type SettingsTabId =
	| "appearance"
	| "content"
	| "playback"
	| "storage"
	| "integrations"
	| "data"
	| "records";

const tabs: Array<{
	id: SettingsTabId;
	labelKey: TranslationKey;
	icon: LucideIcon;
}> = [
	{ id: "appearance", labelKey: "settings.tabs.appearance", icon: Palette },
	{ id: "content", labelKey: "settings.tabs.content", icon: Shield },
	{ id: "playback", labelKey: "settings.tabs.playback", icon: Play },
	{ id: "storage", labelKey: "settings.tabs.storage", icon: HardDrive },
	{ id: "integrations", labelKey: "settings.tabs.integrations", icon: KeyRound },
	{ id: "data", labelKey: "settings.tabs.data", icon: Database },
	{ id: "records", labelKey: "settings.tabs.records", icon: Activity },
];

export function SettingsTabs({
	activeTab,
	onTabChange,
}: {
	activeTab: SettingsTabId;
	onTabChange: (tab: SettingsTabId) => void;
}) {
	const { t, locale } = useI18n();
	const navRef = useRef<HTMLElement>(null);
	const btnRefs = useRef<Partial<Record<SettingsTabId, HTMLButtonElement | null>>>(
		{},
	);
	const [indicator, setIndicator] = useState<{
		x: number;
		width: number;
		ready: boolean;
	}>({ x: 0, width: 0, ready: false });

	const measure = useCallback(() => {
		const nav = navRef.current;
		const btn = btnRefs.current[activeTab];
		if (!nav || !btn) return;
		const width = btn.offsetWidth;
		const x = btn.offsetLeft;
		if (width <= 0) return;
		setIndicator((prev) =>
			prev.x === x && prev.width === width && prev.ready
				? prev
				: { x, width, ready: true },
		);
	}, [activeTab]);

	useLayoutEffect(() => {
		void locale;
		measure();
		const nav = navRef.current;
		if (!nav || typeof ResizeObserver === "undefined") return;
		const ro = new ResizeObserver(() => measure());
		ro.observe(nav);
		return () => ro.disconnect();
	}, [measure, locale]);

	return (
		<nav
			ref={navRef}
			aria-label={t("settings.tabsAria")}
			className="relative mx-auto flex w-fit max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-xl bg-white/[0.03] p-1 [scrollbar-width:none]"
		>
			{indicator.ready && (
				<span
					aria-hidden="true"
					className="waluna-settings-tab-pill pointer-events-none absolute bottom-1 top-1 left-0 rounded-lg bg-zinc-300"
					style={{
						width: `${indicator.width}px`,
						transform: `translate3d(${indicator.x}px, 0, 0)`,
					}}
				/>
			)}
			{tabs.map((tab) => {
				const Icon = tab.icon;
				const active = activeTab === tab.id;
				const label = t(tab.labelKey);
				return (
					<button
						key={tab.id}
						ref={(el) => {
							btnRefs.current[tab.id] = el;
						}}
						type="button"
						onClick={() => onTabChange(tab.id)}
						className={cn(
							"relative z-10 inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-[color,transform] duration-150 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/35",
							active
								? indicator.ready
									? "font-semibold text-zinc-950"
									: "bg-zinc-300 font-semibold text-zinc-950"
								: "bg-transparent text-zinc-400 hover:text-zinc-100",
						)}
						aria-current={active ? "page" : undefined}
					>
						<Icon className="size-3.5" />
						{label}
					</button>
				);
			})}
		</nav>
	);
}
