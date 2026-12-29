import {
	AlertTriangle,
	ArrowUpRight,
	Bell,
	CheckCircle2,
	Download,
	Info,
	Sparkles,
	X,
	XCircle,
} from "lucide-react";
import type { ReactNode } from "react";
import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { getUiLocale, t, type UiLocale, useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type NotificationKind =
	| "info"
	| "success"
	| "warning"
	| "error"
	| "update"
	| "release";

export type NotificationPriority = "low" | "normal" | "high" | "critical";

export interface WalunaNotificationItem {
	id: string;
	title?: string;
	message: string;
	kind: NotificationKind;
	priority: NotificationPriority;
	createdAt: number;
	read: boolean;
	source?: string;
	route?: string;
	actionLabel?: string;
	dedupeKey?: string;
}

export interface WalunaNotificationInput {
	id?: string;
	title?: string | null;
	message: string;
	kind?: string | null;
	priority?: string | null;
	durationMs?: number | null;
	source?: string | null;
	route?: string | null;
	actionLabel?: string | null;
	persist?: boolean;
	silentToast?: boolean;
	dedupeKey?: string | null;
}

const STORAGE_KEY = "waluna:notifications:v1";
const MAX_STORED_NOTIFICATIONS = 50;

const PRIORITY_DEFAULTS: Record<
	NotificationPriority,
	{
		durationMs: number;
		widthClass: string;
		paddingClass: string;
		titleClass: string;
		bodyClass: string;
		enterClass: string;
		showProgress: boolean;
	}
> = {
	low: {
		durationMs: 3200,
		widthClass: "w-[280px]",
		paddingClass: "px-3.5 py-2.5",
		titleClass: "text-xs font-semibold text-zinc-100",
		bodyClass: "text-[11.5px] leading-snug text-zinc-400",
		enterClass: "waluna-toast-enter",
		showProgress: false,
	},
	normal: {
		durationMs: 4600,
		widthClass: "w-[316px]",
		paddingClass: "px-3.5 py-3",
		titleClass: "text-[13px] font-semibold text-zinc-100",
		bodyClass: "text-xs leading-snug text-zinc-400",
		enterClass: "waluna-toast-enter",
		showProgress: false,
	},
	high: {
		durationMs: 7000,
		widthClass: "w-[348px]",
		paddingClass: "px-4 py-3.5",
		titleClass: "text-[13.5px] font-semibold text-zinc-50",
		bodyClass: "text-xs leading-relaxed text-zinc-300",
		enterClass: "waluna-toast-enter-prominent",
		showProgress: true,
	},
	critical: {
		durationMs: 10500,
		widthClass: "w-[388px]",
		paddingClass: "px-4 py-4",
		titleClass: "text-sm font-semibold text-white",
		bodyClass: "text-[12.5px] leading-relaxed text-zinc-200",
		enterClass: "waluna-toast-enter-prominent",
		showProgress: true,
	},
};

export const NOTIFICATION_KIND_ICON: Record<NotificationKind, typeof Info> = {
	info: Info,
	success: CheckCircle2,
	warning: AlertTriangle,
	error: XCircle,
	update: Download,
	release: Sparkles,
};

const RICH_COLOR_CLASS: Record<string, string> = {
	emerald: "text-emerald-300",
	green: "text-emerald-300",
	red: "text-red-300",
	amber: "text-amber-300",
	yellow: "text-amber-300",
	sky: "text-sky-300",
	blue: "text-sky-300",
	violet: "text-violet-300",
	purple: "text-violet-300",
	pink: "text-pink-300",
	white: "text-white",
	muted: "text-zinc-500",
	zinc: "text-zinc-400",
};

interface NotificationSnapshot {
	items: WalunaNotificationItem[];
	unreadCount: number;
	ringNonce: number;
}

type NavigatorFn = (route: string) => void;

let navigatorCallback: NavigatorFn | null = null;
const routeActionHandlers = new Map<string, () => void>();
const listeners = new Set<() => void>();
let snapshot: NotificationSnapshot = createInitialSnapshot();

function createInitialSnapshot(): NotificationSnapshot {
	const items = loadPersistedItems();
	return {
		items,
		unreadCount: items.filter((item) => !item.read).length,
		ringNonce: 0,
	};
}

function loadPersistedItems(): WalunaNotificationItem[] {
	if (typeof window === "undefined") return [];
	try {
		const raw = window.localStorage.getItem(STORAGE_KEY);
		if (!raw) return [];
		const parsed = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		return parsed
			.filter(
				(entry): entry is WalunaNotificationItem =>
					Boolean(entry) &&
					typeof entry === "object" &&
					typeof entry.id === "string" &&
					typeof entry.message === "string",
			)
			.slice(0, MAX_STORED_NOTIFICATIONS)
			.map((entry) => ({
				...entry,
				kind: normalizeKind(entry.kind),
				priority: normalizePriority(entry.priority),
				createdAt: Number.isFinite(entry.createdAt)
					? entry.createdAt
					: Date.now(),
				read: Boolean(entry.read),
				route: normalizeInternalRoute(entry.route) ?? undefined,
			}));
	} catch {
		return [];
	}
}

function persistItems(items: WalunaNotificationItem[]) {
	if (typeof window === "undefined") return;
	try {
		window.localStorage.setItem(
			STORAGE_KEY,
			JSON.stringify(items.slice(0, MAX_STORED_NOTIFICATIONS)),
		);
	} catch {
		// Ignore quota failures
	}
}

function commit(items: WalunaNotificationItem[], bumpRing = false) {
	const trimmed = items.slice(0, MAX_STORED_NOTIFICATIONS);
	snapshot = {
		items: trimmed,
		unreadCount: trimmed.filter((item) => !item.read).length,
		ringNonce: bumpRing ? snapshot.ringNonce + 1 : snapshot.ringNonce,
	};
	persistItems(trimmed);
	for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

function getSnapshot() {
	return snapshot;
}

export function useNotifications() {
	return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function registerNotificationNavigator(fn: NavigatorFn | null) {
	navigatorCallback = fn;
}

export function registerNotificationActionHandler(
	route: string,
	handler: (() => void) | null,
) {
	const safe = normalizeInternalRoute(route);
	if (!safe) return;
	if (handler) {
		routeActionHandlers.set(safe, handler);
	} else {
		routeActionHandlers.delete(safe);
	}
}

export function normalizeInternalRoute(raw?: string | null): string | null {
	if (typeof raw !== "string") return null;
	const trimmed = raw.trim();
	if (
		!trimmed ||
		trimmed.length > 256 ||
		!trimmed.startsWith("/") ||
		trimmed.startsWith("//") ||
		trimmed.includes("..") ||
		trimmed.includes("\\") ||
		/\s/.test(trimmed)
	) {
		return null;
	}
	return trimmed;
}

export function navigateToAppRoute(rawRoute?: string | null): boolean {
	const safe = normalizeInternalRoute(rawRoute);
	if (!safe) return false;
	const actionHandler = routeActionHandlers.get(safe);
	if (actionHandler) {
		actionHandler();
		return true;
	}
	if (navigatorCallback) {
		navigatorCallback(safe);
		return true;
	}
	if (typeof window !== "undefined") {
		window.history.pushState({}, "", safe);
		window.dispatchEvent(new PopStateEvent("popstate"));
		return true;
	}
	return false;
}

export function normalizeKind(raw?: string | null): NotificationKind {
	switch ((raw ?? "").toLowerCase()) {
		case "success":
		case "warning":
		case "error":
		case "update":
		case "release":
			return (raw as string).toLowerCase() as NotificationKind;
		default:
			return "info";
	}
}

export function normalizePriority(raw?: string | null): NotificationPriority {
	switch ((raw ?? "").toLowerCase()) {
		case "low":
		case "normal":
		case "high":
		case "critical":
			return (raw as string).toLowerCase() as NotificationPriority;
		default:
			return "normal";
	}
}

export function markNotificationRead(id: string) {
	const next = snapshot.items.map((item) =>
		item.id === id ? { ...item, read: true } : item,
	);
	commit(next, false);
}

export function markAllNotificationsRead() {
	if (snapshot.unreadCount === 0) return;
	commit(
		snapshot.items.map((item) => ({ ...item, read: true })),
		false,
	);
}

export function dismissNotification(id: string) {
	const removed = snapshot.items.find((item) => item.id === id);
	commit(
		snapshot.items.filter((item) => item.id !== id),
		false,
	);
	if (removed) {
		toast.dismiss(removed.dedupeKey ? `waluna:${removed.dedupeKey}` : removed.id);
	}
}

export function dismissNotificationsWhere(
	predicate: (item: WalunaNotificationItem) => boolean,
) {
	const removed = snapshot.items.filter(predicate);
	if (removed.length === 0) return;
	const remaining = snapshot.items.filter((item) => !predicate(item));
	commit(remaining, false);
	for (const item of removed) {
		toast.dismiss(item.dedupeKey ? `waluna:${item.dedupeKey}` : item.id);
	}
}

export function isMarketplacePendingNotification(
	item: WalunaNotificationItem,
): boolean {
	return (
		Boolean(item.dedupeKey?.startsWith("marketplace-pending")) ||
		(item.kind === "update" && item.route === "/marketplace")
	);
}

export function clearMarketplacePendingNotifications() {
	dismissNotificationsWhere(isMarketplacePendingNotification);
}

export function clearAllNotifications() {
	if (snapshot.items.length === 0) return;
	commit([], false);
}

export function pushNotification(input: WalunaNotificationInput): string {
	const kind = normalizeKind(input.kind);
	const priority = normalizePriority(input.priority);
	const route = normalizeInternalRoute(input.route) ?? undefined;
	const dedupeKey = input.dedupeKey?.trim() || undefined;
	const id =
		input.id ||
		`ntf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
	const shouldPersist =
		input.persist ??
		(priority === "high" ||
			priority === "critical" ||
			kind === "update" ||
			kind === "release" ||
			Boolean(route));

	const item: WalunaNotificationItem = {
		id,
		title: input.title?.trim() || undefined,
		message: input.message,
		kind,
		priority,
		createdAt: Date.now(),
		read: false,
		source: input.source?.trim() || undefined,
		route,
		actionLabel: input.actionLabel?.trim() || undefined,
		dedupeKey,
	};

	if (shouldPersist) {
		const filtered = dedupeKey
			? snapshot.items.filter((existing) => existing.dedupeKey !== dedupeKey)
			: snapshot.items;
		commit([item, ...filtered], true);
	}

	if (!input.silentToast) {
		const tier = PRIORITY_DEFAULTS[priority];
		const duration =
			typeof input.durationMs === "number" && input.durationMs > 0
				? input.durationMs
				: tier.durationMs;

		toast.custom(
			(toastId) => (
				<WalunaToastCard
					item={item}
					durationMs={duration}
					onDismiss={() => toast.dismiss(toastId)}
					onAction={() => {
						markNotificationRead(item.id);
						toast.dismiss(toastId);
						if (item.route) navigateToAppRoute(item.route);
					}}
				/>
			),
			{
				id: dedupeKey ? `waluna:${dedupeKey}` : id,
				duration,
				unstyled: true,
			},
		);
	}

	return id;
}

function WalunaToastCard({
	item,
	durationMs,
	onDismiss,
	onAction,
}: {
	item: WalunaNotificationItem;
	durationMs: number;
	onDismiss: () => void;
	onAction: () => void;
}) {
	const { t: translate } = useI18n();
	const tier = PRIORITY_DEFAULTS[item.priority];
	const Icon = NOTIFICATION_KIND_ICON[item.kind];

	return (
		<div
			role={
				item.priority === "critical" || item.kind === "error"
					? "alert"
					: "status"
			}
			className={cn(
				tier.enterClass,
				"waluna-toast-card",
				tier.widthClass,
				tier.paddingClass,
				"group relative max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl bg-zinc-950/95 text-zinc-100 shadow-[0_14px_36px_rgba(0,0,0,0.78)]",
				item.route && "transition-colors hover:bg-zinc-900",
			)}
		>
			{item.route && (
				<button
					type="button"
					onClick={onAction}
					aria-label={translate("topbar.openNotificationAria", {
						label: item.title ?? item.message,
					})}
					className="absolute inset-0 z-0 cursor-pointer rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/40"
				/>
			)}
			<div className="pointer-events-none relative z-10 flex items-start gap-2.5 pr-6">
				<Icon className="mt-0.5 size-4 shrink-0 text-zinc-400" />
				<div className="min-w-0 flex-1">
					{item.title && (
						<p className={cn("truncate", tier.titleClass)}>
							<RichNotificationText text={item.title} />
						</p>
					)}
					<p
						className={cn(
							tier.bodyClass,
							item.title && "mt-0.5",
							"break-words",
						)}
					>
						<RichNotificationText text={item.message} />
					</p>
				</div>
				{item.route && (
					<ArrowUpRight className="mt-0.5 size-3.5 shrink-0 text-zinc-500 transition-colors group-hover:text-zinc-200" />
				)}
			</div>

			<button
				type="button"
				onClick={onDismiss}
				aria-label={translate("common.close")}
				className="absolute right-2 top-2 z-20 inline-flex size-5 items-center justify-center rounded-md text-zinc-600 opacity-0 transition-opacity hover:bg-white/[0.06] hover:text-zinc-200 group-hover:opacity-100 focus-visible:opacity-100"
			>
				<X className="size-3" />
			</button>

			{tier.showProgress && (
				<div className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] bg-white/[0.04]">
					<div
						className="waluna-toast-progress h-full w-full bg-white/30"
						style={{ animationDuration: `${durationMs}ms` }}
					/>
				</div>
			)}
		</div>
	);
}

const INLINE_TOKEN_RE =
	/\{([a-z]+):([^}]+)\}|\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`/g;

function renderInlineFormatted(text: string, depth = 0): ReactNode[] {
	if (!text || depth > 2) return [text];
	const out: ReactNode[] = [];
	const re = new RegExp(INLINE_TOKEN_RE.source, "g");
	let cursor = 0;
	let idx = 0;
	let match = re.exec(text);

	while (match !== null) {
		if (match.index > cursor) {
			out.push(text.slice(cursor, match.index));
		}
		const [full, colorName, coloredText, boldText, italicText, codeText] =
			match;
		if (colorName && coloredText !== undefined) {
			const cls = RICH_COLOR_CLASS[colorName.toLowerCase()];
			if (cls) {
				out.push(
					<span key={`c-${depth}-${idx++}`} className={cls}>
						{renderInlineFormatted(coloredText, depth + 1)}
					</span>,
				);
			} else {
				out.push(full);
			}
		} else if (boldText !== undefined) {
			out.push(
				<strong
					key={`b-${depth}-${idx++}`}
					className="font-semibold text-zinc-50"
				>
					{renderInlineFormatted(boldText, depth + 1)}
				</strong>,
			);
		} else if (italicText !== undefined) {
			out.push(
				<em key={`i-${depth}-${idx++}`} className="italic text-zinc-200">
					{renderInlineFormatted(italicText, depth + 1)}
				</em>,
			);
		} else if (codeText !== undefined) {
			out.push(
				<code
					key={`k-${depth}-${idx++}`}
					className="rounded bg-white/[0.08] px-1 py-0.5 font-mono text-[0.9em] text-zinc-100"
				>
					{codeText}
				</code>,
			);
		}
		cursor = match.index + full.length;
		match = re.exec(text);
	}

	if (cursor < text.length) {
		out.push(text.slice(cursor));
	}
	return out;
}

export function RichNotificationText({ text }: { text: string }) {
	return <>{renderInlineFormatted(text)}</>;
}

export function formatRelativeNotificationTime(
	ts: number,
	locale: UiLocale = getUiLocale(),
): string {
	const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
	if (diffSec < 45) return t("time.justNow", undefined, locale);
	const mins = Math.floor(diffSec / 60);
	if (mins < 60) return t("time.minutesShort", { count: mins }, locale);
	const hours = Math.floor(mins / 60);
	if (hours < 24) return t("time.hoursShort", { count: hours }, locale);
	return t("time.daysShort", { count: Math.floor(hours / 24) }, locale);
}

export { Bell };
