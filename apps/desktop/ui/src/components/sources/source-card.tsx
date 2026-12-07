import {
	Globe,
	Power,
	RotateCcw,
	ShieldCheck,
	ShieldOff,
	Signal,
	Trash2,
	Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { SourceInfo } from "@/server/sources";

interface SourceCardProps {
	source?: SourceInfo;
	loading?: boolean;
	onToggle?: (id: string, enabled: boolean) => void;
	onDelete?: (id: string) => void;
	onClearCache?: (id: string) => void;
	onClearMatches?: (id: string) => void;
}

const typeConfig: Record<string, { icon: typeof Globe }> = {
	anime: { icon: Globe },
	torrent: { icon: Zap },
	streaming: { icon: Signal },
};

const statusStyles: Record<string, string> = {
	active: "border-emerald-900/50 bg-emerald-950/40 text-emerald-300",
	inactive: "border-zinc-800 bg-zinc-900 text-zinc-500",
	error: "border-red-950/70 bg-red-950/30 text-red-300",
	maintenance: "border-zinc-800 bg-zinc-900 text-zinc-400",
};

const statusLabels: Record<string, string> = {
	active: "Ativo",
	inactive: "Inativo",
	error: "Erro",
	maintenance: "Manut.",
};

export function SourceCard({
	source,
	onToggle,
	onDelete,
	onClearCache,
	onClearMatches,
}: SourceCardProps) {
	if (!source) {
		return (
			<article
				className="flex min-h-24 items-center gap-4 rounded-lg border border-zinc-800/50 px-4 py-3"
				aria-busy="true"
			>
				<Skeleton width={40} height={40} borderRadius={8} />
				<div className="min-w-0 flex-1 text-sm leading-5">
					<Skeleton width="35%" />
					<Skeleton width="62%" />
					<Skeleton width="82%" />
				</div>
				<div className="hidden gap-2 sm:flex">
					<Skeleton width={68} height={36} borderRadius={6} />
					<Skeleton width={52} height={36} borderRadius={6} />
				</div>
			</article>
		);
	}

	const sourceType = source.source_type.toLowerCase();
	const cfg = typeConfig[sourceType] || typeConfig.anime;
	const Icon = cfg.icon;
	const sourceIconUrl = resolveSourceIconUrl(source);

	return (
		<article
			className={cn(
				"group/source sources-row-enter flex flex-col gap-4 rounded-lg border border-zinc-800/50 px-4 py-3 transition duration-200 hover:border-zinc-700 hover:bg-zinc-900/40 lg:flex-row lg:items-center",
				!source.enabled && "opacity-50 hover:opacity-100",
			)}
		>
			<div className="flex min-w-0 flex-1 items-center gap-4">
				<div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg text-zinc-100">
					{sourceIconUrl ? (
						<OptimizedImage
							src={sourceIconUrl}
							alt=""
							proxy={false}
							className="flex h-8 w-8 items-center justify-center rounded-md bg-transparent"
							imgClassName="object-contain"
							fallback={<Icon className="h-6 w-6" />}
						/>
					) : (
						<Icon className="h-6 w-6" />
					)}
				</div>
				<div className="min-w-0 flex-1">
					<div className="flex min-w-0 flex-wrap items-center gap-2">
						<h3 className="truncate text-sm font-semibold text-zinc-100">
							{source.name}
						</h3>
						<StatusPill
							className={statusStyles[source.status] || statusStyles.inactive}
						>
							{statusLabels[source.status] || source.status}
						</StatusPill>
					</div>
					<p className="mt-1 truncate font-mono text-[11px] text-zinc-600">
						{source.id}
					</p>
					<p className="mt-2 line-clamp-1 text-xs leading-relaxed text-zinc-500">
						{source.description}
					</p>
					<div className="mt-3 flex flex-wrap items-center gap-1.5">
						<MetaPill>
							{source.has_auth ? (
								<ShieldCheck className="h-3 w-3" />
							) : (
								<ShieldOff className="h-3 w-3" />
							)}
							{source.has_auth ? "Login" : "Public"}
						</MetaPill>
						<MetaPill>{sourceType}</MetaPill>
						<MetaPill>Prio {source.priority}</MetaPill>
						{source.language.length > 0 && (
							<MetaPill>{source.language.join(", ")}</MetaPill>
						)}
						{source.country && <MetaPill>{source.country}</MetaPill>}
					</div>
				</div>
			</div>
			<div className="grid w-full grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:justify-end lg:w-auto lg:shrink-0">
				{onClearCache && (
					<Button
						size="sm"
						variant="ghost"
						className="h-9 justify-center rounded-md px-3 text-[11px] font-semibold text-zinc-500 hover:bg-zinc-900 hover:text-zinc-100"
						onClick={() => onClearCache(source.id)}
					>
						<RotateCcw className="h-3.5 w-3.5" />
						Cache
					</Button>
				)}
				{onClearMatches && (
					<Button
						size="sm"
						variant="ghost"
						className="h-9 justify-center rounded-md px-3 text-[11px] font-semibold text-zinc-500 hover:bg-zinc-900 hover:text-zinc-100"
						onClick={() => onClearMatches(source.id)}
					>
						<ShieldOff className="h-3.5 w-3.5" />
						Matches
					</Button>
				)}
				<Button
					size="sm"
					variant="ghost"
					className={cn(
						"h-9 justify-center rounded-md px-3 text-[11px] font-semibold tracking-wide",
						source.enabled
							? "bg-white text-black hover:bg-white/90"
							: "bg-white/10 text-zinc-300 hover:bg-white/20 hover:text-white",
					)}
					onClick={() => onToggle?.(source.id, !source.enabled)}
				>
					<Power className="h-3.5 w-3.5" />
					{source.enabled ? "On" : "Off"}
				</Button>

				{onDelete && (
					<Button
						size="sm"
						variant="ghost"
						className="h-9 w-full rounded-md p-0 text-zinc-600 hover:bg-red-950/50 hover:text-red-200 sm:w-9"
						onClick={() => onDelete(source.id)}
					>
						<Trash2 className="h-3.5 w-3.5" />
					</Button>
				)}
			</div>
		</article>
	);
}

function resolveSourceIconUrl(source: SourceInfo) {
	if (source.icon_url) return source.icon_url;
	if (!source.auth?.loginUrl) return null;

	try {
		const loginUrl = new URL(source.auth.loginUrl);
		return `${loginUrl.origin}/favicon.ico`;
	} catch {
		return null;
	}
}

function StatusPill({
	className,
	children,
}: {
	className: string;
	children: React.ReactNode;
}) {
	return (
		<span
			className={cn(
				"inline-flex h-5 items-center rounded-md border px-2 text-[10px] font-semibold capitalize leading-none",
				className,
			)}
		>
			{children}
		</span>
	);
}

function MetaPill({ children }: { children: React.ReactNode }) {
	return (
		<span className="inline-flex h-5 items-center gap-1 rounded-md border border-zinc-900 bg-zinc-900/70 px-2 text-[10px] font-semibold uppercase text-zinc-500">
			{children}
		</span>
	);
}
