import { useRouterState } from "@tanstack/react-router";
import { ArrowUpRight, Bell, Download, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import {
	clearAllNotifications,
	dismissNotification,
	formatRelativeNotificationTime,
	markAllNotificationsRead,
	markNotificationRead,
	NOTIFICATION_KIND_ICON,
	navigateToAppRoute,
	RichNotificationText,
	useNotifications,
} from "@/lib/notifications";
import type { TopBarSlot } from "@/lib/settings";
import {
	APP_UPDATE_NOTIFICATION_DEDUPE_KEY,
	installAvailableUpdate,
	openUpdatePrompt,
	useAppUpdater,
} from "@/lib/updater";
import { cn } from "@/lib/utils";

interface TopBarNotificationsProps {
	slot: TopBarSlot;
	suppressClickRef?: React.RefObject<boolean>;
}

// The bell may remount when its top-bar slot preview changes during a drag.
// Keep the once-per-home-visit ring state outside the component so reordering
// previews never replay the one-shot ring.
let bellHomeVisitPath: string | null = null;
let bellRangOnCurrentHomeVisit = false;

export function resetBellHomeRingState() {
	bellHomeVisitPath = null;
	bellRangOnCurrentHomeVisit = false;
}

export function TopBarNotifications({
	slot,
	suppressClickRef,
}: TopBarNotificationsProps) {
	const { t, locale } = useI18n();
	const { items, unreadCount } = useNotifications();
	const { availableUpdate, status: updaterStatus } = useAppUpdater();
	const [open, setOpen] = useState(false);
	const [ringTick, setRingTick] = useState(0);
	const rootRef = useRef<HTMLDivElement>(null);
	const visibleItems = availableUpdate
		? items.filter(
				(item) => item.dedupeKey !== APP_UPDATE_NOTIFICATION_DEDUPE_KEY,
			)
		: items;
	const totalCount = visibleItems.length + (availableUpdate ? 1 : 0);
	const hasNotifications = totalCount > 0;
	const updaterBusy =
		updaterStatus === "downloading" || updaterStatus === "installing";
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});

	// Ring once when the home screen loads, only if notifications exist.
	useEffect(() => {
		if (pathname !== "/") {
			bellHomeVisitPath = pathname;
			bellRangOnCurrentHomeVisit = false;
			return;
		}
		if (bellHomeVisitPath !== "/") {
			bellHomeVisitPath = "/";
			bellRangOnCurrentHomeVisit = false;
		}
		if (!hasNotifications || bellRangOnCurrentHomeVisit) return;
		const timer = window.setTimeout(() => {
			if (bellHomeVisitPath !== "/" || bellRangOnCurrentHomeVisit) return;
			bellRangOnCurrentHomeVisit = true;
			setRingTick((tick) => tick + 1);
		}, 420);
		return () => window.clearTimeout(timer);
	}, [hasNotifications, pathname]);

	useEffect(() => {
		if (!open) return;
		const onPointerDown = (event: MouseEvent) => {
			if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
				setOpen(false);
			}
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") setOpen(false);
		};
		document.addEventListener("mousedown", onPointerDown);
		document.addEventListener("keydown", onKeyDown);
		return () => {
			document.removeEventListener("mousedown", onPointerDown);
			document.removeEventListener("keydown", onKeyDown);
		};
	}, [open]);

	const alignClass =
		slot === "left"
			? "left-0"
			: slot === "center"
				? "left-1/2 -translate-x-1/2"
				: "right-0";

	const shouldRing = hasNotifications && ringTick > 0;
	const ringKey = shouldRing ? `ring-${ringTick}` : "idle";

	return (
		<div
			ref={rootRef}
			data-waluna-no-window-drag="true"
			className="pointer-events-auto relative flex items-center [text-shadow:none]"
		>
			<button
				type="button"
				onClick={() => {
					if (suppressClickRef?.current) return;
					setOpen((prev) => {
						const next = !prev;
						if (next && unreadCount > 0) {
							markAllNotificationsRead();
						}
						return next;
					});
				}}
				aria-label={
					hasNotifications
						? t("topbar.notificationsCountAria", { count: totalCount })
						: t("settings.topBar.notifications")
				}
				aria-expanded={open}
				aria-haspopup="dialog"
				title={t("settings.topBar.notifications")}
				className={cn(
					"relative inline-flex size-7 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40",
					open
						? "bg-white/10 text-white"
						: "bg-transparent text-zinc-200/90 hover:bg-white/10 hover:text-white",
				)}
			>
				<Bell
					key={ringKey}
					className={cn(
						"size-3.5",
						shouldRing && "waluna-bell-ring text-white",
					)}
				/>
				{hasNotifications && (
					<span
						key={`dot-${ringKey}`}
						className={cn(
							"pointer-events-none absolute right-1.5 top-1.5 size-1.5 rounded-full bg-white",
							shouldRing && "waluna-unread-dot",
						)}
					/>
				)}
			</button>

			{open && (
				<div
					className={cn("absolute top-full z-[280] mt-2", alignClass)}
					onPointerDown={(event) => event.stopPropagation()}
				>
					<div
						role="dialog"
						aria-label={t("settings.topBar.notifications")}
						style={{
							transformOrigin:
								slot === "left"
									? "top left"
									: slot === "center"
										? "top center"
										: "top right",
						}}
						className="waluna-notification-popover w-[312px] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-2xl bg-zinc-950/98 p-3 text-zinc-100 shadow-[0_20px_50px_rgba(0,0,0,0.85)]"
					>
						<div className="mb-2 flex items-center justify-between gap-2 px-1">
							<h2 className="text-[13px] font-semibold text-zinc-100">
								{t("settings.topBar.notifications")}
							</h2>
							{visibleItems.length > 0 && (
								<button
									type="button"
									onClick={() => clearAllNotifications()}
									className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
								>
									<Trash2 className="size-3" />
									{t("common.clear")}
								</button>
							)}
						</div>

						{!hasNotifications ? (
							<p className="py-7 text-center text-xs text-zinc-500">
								{t("topbar.noNotifications")}
							</p>
						) : (
							<ul className="player-settings-scrollbar max-h-[340px] space-y-1 overflow-y-auto">
								{availableUpdate && (
									<li className="group relative rounded-xl bg-white/[0.05] transition-colors hover:bg-white/[0.08]">
										<div className="flex items-start gap-2.5 px-3 py-2.5">
											<Download className="mt-0.5 size-3.5 shrink-0 text-zinc-200" />
											<div className="min-w-0 flex-1">
												<button
													type="button"
													onClick={() => {
														setOpen(false);
														openUpdatePrompt();
													}}
													className="block w-full text-left"
												>
													<div className="flex items-center justify-between gap-2">
														<span className="truncate text-xs font-semibold text-white">
															{availableUpdate.mandatory
																? t("topbar.updateMandatory")
																: t("topbar.updateAvailable")}
														</span>
														<span className="shrink-0 text-[10px] font-medium tabular-nums text-zinc-400">
															v{availableUpdate.version}
														</span>
													</div>
													<p className="mt-0.5 text-[11.5px] leading-snug text-zinc-400">
														{t("topbar.updateReadyBody", {
															version: availableUpdate.version,
														})}
													</p>
												</button>
												<div className="mt-2 flex items-center gap-2">
													<button
														type="button"
														disabled={updaterBusy}
														onClick={() => {
															setOpen(false);
															void installAvailableUpdate();
														}}
														className="inline-flex h-6 items-center rounded-md bg-zinc-300 px-2.5 text-[11px] font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-50"
													>
														{updaterBusy
															? t("updater.updating")
															: t("topbar.updateNow")}
													</button>
													<button
														type="button"
														onClick={() => {
															setOpen(false);
															openUpdatePrompt();
														}}
														className="inline-flex h-6 items-center rounded-md px-2 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
													>
														{t("topbar.details")}
													</button>
												</div>
											</div>
										</div>
									</li>
								)}
								{visibleItems.map((item) => {
									const Icon = NOTIFICATION_KIND_ICON[item.kind];
									return (
										<li
											key={item.id}
											className="group relative rounded-xl bg-white/[0.03] transition-colors hover:bg-white/[0.06]"
										>
											<button
												type="button"
												onClick={() => {
													markNotificationRead(item.id);
													if (item.route) {
														setOpen(false);
														navigateToAppRoute(item.route);
													}
												}}
												className={cn(
													"flex w-full items-start gap-2.5 px-3 py-2.5 pr-7 text-left",
													item.route ? "cursor-pointer" : "cursor-default",
												)}
											>
												<Icon className="mt-0.5 size-3.5 shrink-0 text-zinc-400" />
												<div className="min-w-0 flex-1">
													{item.title && (
														<div className="flex items-center justify-between gap-2">
															<span className="truncate text-xs font-semibold text-zinc-100">
																<RichNotificationText text={item.title} />
															</span>
															<span className="shrink-0 text-[10px] tabular-nums text-zinc-600">
																{formatRelativeNotificationTime(
																	item.createdAt,
																	locale,
																)}
															</span>
														</div>
													)}
													<p
														className={cn(
															"line-clamp-2 break-words text-[11.5px] leading-snug text-zinc-400",
															item.title && "mt-0.5",
														)}
													>
														<RichNotificationText text={item.message} />
													</p>
												</div>
												{item.route && (
													<ArrowUpRight className="mt-0.5 size-3 shrink-0 text-zinc-600 transition-colors group-hover:text-zinc-200" />
												)}
											</button>
											<button
												type="button"
												onClick={(e) => {
													e.stopPropagation();
													dismissNotification(item.id);
												}}
												aria-label={t("common.remove")}
												className="absolute right-1.5 top-1.5 inline-flex size-5 items-center justify-center rounded-md text-zinc-600 opacity-0 transition-opacity hover:bg-white/[0.08] hover:text-zinc-200 group-hover:opacity-100 focus-visible:opacity-100"
											>
												<X className="size-3" />
											</button>
										</li>
									);
								})}
							</ul>
						)}
					</div>
				</div>
			)}
		</div>
	);
}
