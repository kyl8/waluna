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
import { cn } from "@/lib/utils";

export type SettingsTabId =
	| "appearance"
	| "content"
	| "playback"
	| "storage"
	| "integrations"
	| "data"
	| "records";

const tabs: Array<{ id: SettingsTabId; label: string; icon: LucideIcon }> = [
	{ id: "appearance", label: "Aparência", icon: Palette },
	{ id: "content", label: "Conteúdo", icon: Shield },
	{ id: "playback", label: "Playback", icon: Play },
	{ id: "storage", label: "Armazenamento", icon: HardDrive },
	{ id: "integrations", label: "Integrações", icon: KeyRound },
	{ id: "data", label: "Dados", icon: Database },
	{ id: "records", label: "Registros", icon: Activity },
];

export function SettingsTabs({
	activeTab,
	onTabChange,
}: {
	activeTab: SettingsTabId;
	onTabChange: (tab: SettingsTabId) => void;
}) {
	return (
		<nav aria-label="Seções das configurações" className="flex flex-wrap gap-2">
			{tabs.map((tab) => {
				const Icon = tab.icon;
				const active = activeTab === tab.id;
				return (
					<button
						key={tab.id}
						type="button"
						onClick={() => onTabChange(tab.id)}
						className={cn(
							"inline-flex min-w-[112px] items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100",
							active
								? "bg-zinc-800 text-zinc-100"
								: "bg-zinc-950 text-zinc-500 hover:bg-zinc-900 hover:text-zinc-100",
						)}
						aria-current={active ? "page" : undefined}
					>
						<Icon className="size-4" />
						{tab.label}
					</button>
				);
			})}
		</nav>
	);
}
