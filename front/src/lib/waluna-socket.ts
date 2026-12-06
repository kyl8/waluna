import { getApiUrl } from "@/server/utils";

export type WalunaSocketMessage = {
	version: 1;
	event_id: string;
	type: string;
	timestamp: string;
	correlation_id?: string;
	payload: unknown;
};

export type WalunaSocketStatus =
	| "idle"
	| "connecting"
	| "connected"
	| "reconnecting"
	| "unavailable"
	| "closed";

type Listener = (message: WalunaSocketMessage) => void;
type StatusListener = (status: WalunaSocketStatus) => void;

const DEFAULT_TOPICS = [
	"player",
	"stream",
	"transcode",
	"downloads",
	"library",
	"history",
	"server",
	"plugins",
];
const HEARTBEAT_MS = 20_000;
const STALE_MS = 45_000;
const BACKOFF_MS = [500, 1000, 2000, 4000, 8000, 10_000];
const MAX_PENDING_MESSAGES = 128;

type PendingMessage = {
	type: string;
	payload: unknown;
	correlationId?: string;
};

export function getWalunaSocketUrl(apiUrl = getApiUrl()) {
	const url = new URL(apiUrl);
	url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
	url.pathname = "/ws";
	url.search = "";
	url.hash = "";
	return url.toString();
}

export class WalunaSocketClient {
	private socket: WebSocket | null = null;
	private status: WalunaSocketStatus = "idle";
	private listeners = new Set<Listener>();
	private typeListeners = new Map<string, Set<Listener>>();
	private topicListeners = new Map<string, Set<Listener>>();
	private statusListeners = new Set<StatusListener>();
	private reconnectTimer: number | null = null;
	private heartbeatTimer: number | null = null;
	private reconnectAttempt = 0;
	private manuallyClosed = false;
	private lastMessageAt = 0;
	private topics = new Set(DEFAULT_TOPICS);
	private pendingMessages: PendingMessage[] = [];

	connect(topics = DEFAULT_TOPICS) {
		if (typeof window === "undefined") return;
		if (!["http:", "https:"].includes(window.location.protocol)) return;
		for (const topic of topics) this.topics.add(topic);
		if (
			this.socket &&
			(this.socket.readyState === WebSocket.OPEN ||
				this.socket.readyState === WebSocket.CONNECTING)
		) {
			this.sendSubscribe();
			return;
		}

		this.manuallyClosed = false;
		this.clearReconnectTimer();
		this.setStatus(this.reconnectAttempt > 0 ? "reconnecting" : "connecting");

		const socket = new WebSocket(getWalunaSocketUrl());
		this.socket = socket;

		socket.addEventListener("open", () => {
			if (this.socket !== socket) {
				socket.close();
				return;
			}
			this.reconnectAttempt = 0;
			this.lastMessageAt = Date.now();
			this.setStatus("connected");
			this.send("client.hello", { user_agent: navigator.userAgent });
			this.sendSubscribe();
			this.flushPendingMessages();
			this.startHeartbeat();
		});

		socket.addEventListener("message", (event) => {
			if (this.socket !== socket) return;
			this.lastMessageAt = Date.now();
			const message = parseMessage(event.data);
			if (!message) return;
			for (const listener of this.listeners) listener(message);
			for (const listener of this.typeListeners.get(message.type) ?? [])
				listener(message);
			const topic = message.type.split(".", 1)[0] ?? "server";
			for (const listener of this.topicListeners.get(topic) ?? [])
				listener(message);
		});

		socket.addEventListener("close", () => {
			if (this.socket !== socket) return;
			this.handleClosed();
		});
		socket.addEventListener("error", () => {
			if (this.socket !== socket) return;
			if (this.status !== "connected") this.setStatus("unavailable");
		});
	}

	close() {
		this.manuallyClosed = true;
		this.clearHeartbeat();
		this.clearReconnectTimer();
		const socket = this.socket;
		this.socket = null;
		socket?.close();
		this.setStatus("closed");
	}

	subscribe(topics: string[]) {
		for (const topic of topics) this.topics.add(topic);
		this.sendSubscribe();
	}

	unsubscribe(topics: string[]) {
		for (const topic of topics) this.topics.delete(topic);
		this.send("client.unsubscribe", { topics });
	}

	send(type: string, payload: unknown = {}, correlationId?: string) {
		if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return false;
		this.sendNow(type, payload, correlationId);
		return true;
	}

	sendReliable(type: string, payload: unknown = {}, correlationId?: string) {
		if (this.send(type, payload, correlationId)) return true;
		if (this.pendingMessages.length >= MAX_PENDING_MESSAGES) {
			return false;
		}
		this.pendingMessages.push({ type, payload, correlationId });
		if (this.status === "idle" || this.status === "closed") this.connect();
		return true;
	}

	private sendNow(type: string, payload: unknown, correlationId?: string) {
		if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
		const message: WalunaSocketMessage = {
			version: 1,
			event_id: `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
			type,
			timestamp: new Date().toISOString(),
			correlation_id: correlationId,
			payload,
		};
		this.socket.send(JSON.stringify(message));
	}

	private flushPendingMessages() {
		if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
		const pending = this.pendingMessages;
		this.pendingMessages = [];
		for (const message of pending) {
			this.sendNow(message.type, message.payload, message.correlationId);
		}
	}

	onMessage(listener: Listener) {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	onType(type: string, listener: Listener) {
		return addMappedListener(this.typeListeners, type, listener);
	}

	onTopic(topic: string, listener: Listener) {
		return addMappedListener(this.topicListeners, topic, listener);
	}

	onStatus(listener: StatusListener) {
		this.statusListeners.add(listener);
		listener(this.status);
		return () => this.statusListeners.delete(listener);
	}

	getStatus() {
		return this.status;
	}

	private sendSubscribe() {
		this.send("client.subscribe", { topics: [...this.topics] });
	}

	private startHeartbeat() {
		this.clearHeartbeat();
		this.heartbeatTimer = window.setInterval(() => {
			if (Date.now() - this.lastMessageAt > STALE_MS) {
				this.socket?.close();
				return;
			}
			this.send("client.heartbeat", { client_time: new Date().toISOString() });
		}, HEARTBEAT_MS);
	}

	private handleClosed() {
		this.clearHeartbeat();
		this.socket = null;
		if (this.manuallyClosed) return;
		this.scheduleReconnect();
	}

	private scheduleReconnect() {
		this.setStatus(this.reconnectAttempt > 4 ? "unavailable" : "reconnecting");
		const base =
			BACKOFF_MS[Math.min(this.reconnectAttempt, BACKOFF_MS.length - 1)];
		const jitter = Math.floor(Math.random() * 250);
		this.reconnectAttempt += 1;
		this.clearReconnectTimer();
		this.reconnectTimer = window.setTimeout(
			() => this.connect([...this.topics]),
			base + jitter,
		);
	}

	private clearReconnectTimer() {
		if (this.reconnectTimer !== null) {
			window.clearTimeout(this.reconnectTimer);
			this.reconnectTimer = null;
		}
	}

	private clearHeartbeat() {
		if (this.heartbeatTimer !== null) {
			window.clearInterval(this.heartbeatTimer);
			this.heartbeatTimer = null;
		}
	}

	private setStatus(status: WalunaSocketStatus) {
		if (this.status === status) return;
		this.status = status;
		for (const listener of this.statusListeners) listener(status);
	}
}

function parseMessage(data: unknown): WalunaSocketMessage | null {
	if (typeof data !== "string") return null;
	try {
		const value = JSON.parse(data) as WalunaSocketMessage;
		if (value?.version !== 1 || typeof value.type !== "string") return null;
		return value;
	} catch {
		return null;
	}
}

export const walunaSocket = new WalunaSocketClient();

function addMappedListener(
	map: Map<string, Set<Listener>>,
	key: string,
	listener: Listener,
) {
	let listeners = map.get(key);
	if (!listeners) {
		listeners = new Set();
		map.set(key, listeners);
	}
	listeners.add(listener);
	return () => {
		listeners?.delete(listener);
		if (listeners?.size === 0) map.delete(key);
	};
}
