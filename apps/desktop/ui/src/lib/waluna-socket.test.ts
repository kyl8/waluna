import { afterEach, describe, expect, it, vi } from "vitest";
import { getWalunaSocketUrl, WalunaSocketClient } from "./waluna-socket";

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe("getWalunaSocketUrl", () => {
	it("uses the dynamic desktop backend port", () => {
		expect(getWalunaSocketUrl("http://127.0.0.1:57723")).toBe(
			"ws://127.0.0.1:57723/ws",
		);
	});

	it("maps HTTPS API origins to secure WebSockets", () => {
		expect(getWalunaSocketUrl("https://waluna.test/api?stale=1")).toBe(
			"wss://waluna.test/ws",
		);
	});

	it("ignores a delayed close event from an old connection", () => {
		vi.useFakeTimers();

		type SocketEvent = "open" | "message" | "close" | "error";
		class FakeWebSocket {
			static readonly CONNECTING = 0;
			static readonly OPEN = 1;
			static readonly CLOSED = 3;
			static readonly instances: FakeWebSocket[] = [];
			readonly handlers = new Map<SocketEvent, Array<(event: Event) => void>>();
			readyState = FakeWebSocket.CONNECTING;

			constructor(_url: string) {
				FakeWebSocket.instances.push(this);
			}

			addEventListener(type: SocketEvent, listener: (event: Event) => void) {
				const listeners = this.handlers.get(type) ?? [];
				listeners.push(listener);
				this.handlers.set(type, listeners);
			}

			send(_payload: string) {}

			close() {
				this.readyState = FakeWebSocket.CLOSED;
			}

			emit(type: SocketEvent) {
				if (type === "open") this.readyState = FakeWebSocket.OPEN;
				for (const listener of this.handlers.get(type) ?? []) {
					listener(new Event(type));
				}
			}
		}

		vi.stubGlobal("WebSocket", FakeWebSocket);
		const client = new WalunaSocketClient();
		client.connect();
		const first = FakeWebSocket.instances[0];
		first.emit("open");

		client.close();
		client.connect();
		first.emit("close");
		vi.advanceTimersByTime(30_000);

		expect(FakeWebSocket.instances).toHaveLength(2);
		expect(client.getStatus()).toBe("connecting");
		client.close();
	});

	it("flushes reliable semantic messages in order after connecting", () => {
		type SocketEvent = "open" | "message" | "close" | "error";
		class FakeWebSocket {
			static readonly CONNECTING = 0;
			static readonly OPEN = 1;
			static readonly CLOSED = 3;
			static readonly instances: FakeWebSocket[] = [];
			readonly handlers = new Map<SocketEvent, Array<(event: Event) => void>>();
			readonly sent: string[] = [];
			readyState = FakeWebSocket.CONNECTING;

			constructor(_url: string) {
				FakeWebSocket.instances.push(this);
			}

			addEventListener(type: SocketEvent, listener: (event: Event) => void) {
				const listeners = this.handlers.get(type) ?? [];
				listeners.push(listener);
				this.handlers.set(type, listeners);
			}

			send(payload: string) {
				this.sent.push(payload);
			}

			close() {
				this.readyState = FakeWebSocket.CLOSED;
			}

			emit(type: SocketEvent) {
				if (type === "open") this.readyState = FakeWebSocket.OPEN;
				for (const listener of this.handlers.get(type) ?? []) {
					listener(new Event(type));
				}
			}
		}

		vi.stubGlobal("WebSocket", FakeWebSocket);
		const client = new WalunaSocketClient();
		client.connect();
		expect(
			client.sendReliable("observability.player.milestone", {
				milestone: "player_created",
			}),
		).toBe(true);
		const socket = FakeWebSocket.instances[0];
		socket.emit("open");

		const sentTypes = socket.sent.map(
			(payload) => (JSON.parse(payload) as { type: string }).type,
		);
		expect(sentTypes).toEqual([
			"client.hello",
			"client.subscribe",
			"observability.player.milestone",
		]);
		client.close();
	});
});
