import { Link } from "@tanstack/react-router";
import {
	CircleAlert,
	CircleCheck,
	ExternalLink,
	KeyRound,
	Loader2,
	RefreshCw,
} from "lucide-react";
import { type CSSProperties, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useSourceAuthStatuses, useTestSourceAuth } from "@/hooks/useSources";
import { useI18n } from "@/lib/i18n";
import {
	formatAuthProviderLabel,
	groupAuthSources,
	startSourceConnect,
	subscribeSourceAuthEvents,
} from "@/lib/source-auth-client";
import { cn } from "@/lib/utils";
import type { UserProfile } from "@/server/profiles";

type ProfileSourceAuthSummaryProps = {
	activeProfile?: UserProfile;
	profileId?: string;
	pendingProfile?: boolean;
	compact?: boolean;
	className?: string;
};

export function ProfileSourceAuthSummary({
	activeProfile,
	profileId,
	pendingProfile = false,
	compact = false,
	className,
}: ProfileSourceAuthSummaryProps) {
	const { t } = useI18n();
	const { data, isLoading, refetch } = useSourceAuthStatuses();
	const testAuth = useTestSourceAuth();
	const [testingSource, setTestingSource] = useState<string | null>(null);
	const [connectingSource, setConnectingSource] = useState<string | null>(null);
	const authGroups = useMemo(
		() => groupAuthSources(data?.data || []),
		[data?.data],
	);
	const isActiveProfile =
		!profileId || !activeProfile || activeProfile.id === profileId;

	useEffect(() => {
		return subscribeSourceAuthEvents((event) => {
			if (event.ok) {
				setConnectingSource(null);
				void refetch();
			} else if (event.cancelled) {
				setConnectingSource(null);
			}
		});
	}, [refetch]);

	function testConnection(sourceId: string, sourceName: string) {
		setTestingSource(sourceId);
		testAuth.mutate(sourceId, {
			onSuccess: () =>
				toast.success(
					t("profilePage.sourceConnectionOk", { name: sourceName }),
				),
			onError: (error) => toast.error(`${sourceName}: ${String(error)}`),
			onSettled: () => setTestingSource(null),
		});
	}

	async function connectSource(
		sourceId: string,
		sourceName: string,
		loginUrl?: string,
	) {
		setConnectingSource(sourceId);
		try {
			await startSourceConnect({ sourceId, sourceName, loginUrl });
		} catch (error) {
			setConnectingSource(null);
			toast.error(`${sourceName}: ${String(error)}`);
		}
	}

	return (
		<section className={cn("space-y-4", className)}>
			{!compact && (
				<div>
					<p className="text-sm font-semibold text-zinc-200">
						{t("profilePage.sourcesHeading")}
					</p>
					{activeProfile && (
						<p className="mt-1 text-sm text-zinc-500">{activeProfile.name}</p>
					)}
				</div>
			)}

			{pendingProfile ? (
				<p className="profile-state-message rounded-lg border border-zinc-800 bg-zinc-950/70 px-4 py-3 text-sm text-zinc-500">
					{t("profilePage.sourcesPendingProfile")}
				</p>
			) : !isActiveProfile ? (
				<p className="profile-state-message rounded-lg border border-zinc-800 bg-zinc-950/70 px-4 py-3 text-sm text-zinc-500">
					{t("profilePage.sourcesInactiveProfile")}
				</p>
			) : isLoading ? (
				<div className="space-y-2">
					<Skeleton className="h-12 rounded-lg bg-zinc-900" />
					<Skeleton className="h-12 rounded-lg bg-zinc-900/70" />
				</div>
			) : authGroups.length === 0 ? (
				<p className="profile-state-message rounded-lg border border-zinc-800 bg-zinc-950/70 px-4 py-3 text-sm text-zinc-500">
					{t("profilePage.sourcesNoneRequireLogin")}
				</p>
			) : (
				<div className="space-y-2">
					{authGroups.map(({ primary: source, sharedSources }, index) => {
						const connected = source.connected;
						const isTesting =
							testingSource === source.sourceId && testAuth.isPending;
						const isConnecting = connectingSource === source.sourceId;
						return (
							<div
								key={source.sourceId}
								className="profile-source-row flex flex-col gap-3 rounded-lg border border-zinc-900 bg-zinc-950 px-4 py-3 transition duration-200 hover:border-zinc-800 hover:bg-zinc-950/80 sm:flex-row sm:items-center sm:justify-between"
								style={
									{
										"--profile-source-delay": `${index * 46}ms`,
									} as CSSProperties
								}
							>
								<div className="min-w-0">
									<div className="flex items-center gap-2">
										{connected ? (
											<CircleCheck className="h-4 w-4 text-emerald-400" />
										) : (
											<CircleAlert className="h-4 w-4 text-zinc-500" />
										)}
										<p className="truncate text-sm font-semibold text-zinc-100">
											{source.sourceName}
										</p>
										{sharedSources.length > 0 && (
											<span className="truncate text-[11px] text-zinc-500">
												· +{sharedSources.length}{" "}
												{sharedSources.length === 1
													? t("profilePage.sourcesSharedOne")
													: t("profilePage.sourcesSharedMany")}
											</span>
										)}
									</div>
									<p className="mt-1 text-xs text-zinc-600">
										{connected
											? t("profilePage.sourceConnected")
											: t("profilePage.sourceDisconnected")}{" "}
										· {formatAuthProviderLabel(source)}
									</p>
								</div>

								<div className="flex shrink-0 items-center gap-2">
									{connected ? (
										<Button
											type="button"
											size="sm"
											variant="ghost"
											disabled={isTesting}
											className="profile-action h-8 rounded-md border border-zinc-900 bg-zinc-950 px-3 text-xs text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100 active:scale-[0.98]"
											onClick={() =>
												testConnection(source.sourceId, source.sourceName)
											}
										>
											<RefreshCw
												className={cn(
													"h-3.5 w-3.5",
													isTesting && "animate-spin",
												)}
											/>
											{t("profilePage.sourceTest")}
										</Button>
									) : (
										<Button
											type="button"
											size="sm"
											variant="ghost"
											disabled={isConnecting}
											className="profile-action h-8 rounded-md border border-zinc-800 bg-zinc-900 px-3 text-xs text-zinc-100 hover:bg-zinc-800 active:scale-[0.98]"
											onClick={() =>
												void connectSource(
													source.sourceId,
													source.sourceName,
													source.loginUrl,
												)
											}
										>
											{isConnecting ? (
												<Loader2 className="h-3.5 w-3.5 animate-spin" />
											) : (
												<KeyRound className="h-3.5 w-3.5" />
											)}
											{t("profilePage.sourceConnect")}
										</Button>
									)}
									<Button
										type="button"
										size="sm"
										variant="ghost"
										className="profile-action h-8 rounded-md border border-zinc-900 bg-zinc-950 px-3 text-xs text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100 active:scale-[0.98]"
										asChild
									>
										<Link to="/sources" search={{ tab: "auth" }}>
											<ExternalLink className="h-3.5 w-3.5" />
											{t("profilePage.sourceManage")}
										</Link>
									</Button>
								</div>
							</div>
						);
					})}
				</div>
			)}
		</section>
	);
}
