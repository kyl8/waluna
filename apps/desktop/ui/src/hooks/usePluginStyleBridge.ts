import { useEffect, useState } from "react";
import { usePluginUiSlots } from "@/hooks/usePluginUiSlots";
import type { PluginUiStyle } from "@/server/plugins";
import { resolveClientApiUrl } from "@/server/utils";

interface PluginStyleEventDetail {
	pluginId?: string;
	event?: string;
	payload?: {
		id?: string;
		css?: string;
		removed?: boolean;
		clearAll?: boolean;
	};
}

function rewritePluginCssUrls(css: string): string {
	return css.replace(
		/url\(\s*(?:"(\/plugins\/[^"]+)"|'(\/plugins\/[^']+)'|(\/plugins\/[^)\s]+))\s*\)/g,
		(_match, doubleQuoted, singleQuoted, unquoted) => {
			const rawPath = doubleQuoted || singleQuoted || unquoted;
			if (!rawPath) return _match;
			return `url("${resolveClientApiUrl(rawPath)}")`;
		},
	);
}

/**
 * Sincroniza estilos CSS registrados por plugins (`waluna.ui.set_style`)
 * no `<head>` do documento e reage em tempo real via eventos `ui.style.updated`.
 */
export function usePluginStyleBridge() {
	const { data } = usePluginUiSlots();
	const [styles, setStyles] = useState<PluginUiStyle[]>([]);

	useEffect(() => {
		if (!data) return;
		setStyles(data.styles ?? []);
	}, [data]);

	useEffect(() => {
		if (typeof window === "undefined") return;

		const handlePluginEvent = (rawEvent: Event) => {
			const event = rawEvent as CustomEvent<PluginStyleEventDetail>;
			const detail = event.detail;
			if (!detail || detail.event !== "ui.style.updated") return;
			const pluginId = detail.pluginId;
			if (!pluginId) return;
			const payload = detail.payload ?? {};

			setStyles((current) => {
				if (payload.clearAll) {
					return current.filter((item) => item.pluginId !== pluginId);
				}
				const styleId = payload.id;
				if (!styleId) return current;
				if (payload.removed) {
					return current.filter(
						(item) => !(item.pluginId === pluginId && item.id === styleId),
					);
				}
				if (typeof payload.css !== "string") return current;

				const nextEntry: PluginUiStyle = {
					id: styleId,
					pluginId,
					css: payload.css,
				};
				const index = current.findIndex(
					(item) => item.pluginId === pluginId && item.id === styleId,
				);
				if (index >= 0) {
					const copy = [...current];
					copy[index] = nextEntry;
					return copy;
				}
				return [...current, nextEntry];
			});
		};

		window.addEventListener("waluna:plugin-event", handlePluginEvent);
		return () => {
			window.removeEventListener("waluna:plugin-event", handlePluginEvent);
		};
	}, []);

	useEffect(() => {
		if (typeof document === "undefined") return;
		const selector = "style[data-waluna-plugin-style]";
		const existing = new Map<string, HTMLStyleElement>();
		for (const el of document.head.querySelectorAll<HTMLStyleElement>(selector)) {
			const key = el.dataset.walunaPluginStyle;
			if (key) existing.set(key, el);
		}

		const activeKeys = new Set<string>();
		for (const style of styles) {
			const key = `${style.pluginId}:${style.id}`;
			activeKeys.add(key);
			const rewrittenCss = rewritePluginCssUrls(style.css);
			let el = existing.get(key);
			if (!el) {
				el = document.createElement("style");
				el.dataset.walunaPluginStyle = key;
				document.head.appendChild(el);
			}
			if (el.textContent !== rewrittenCss) {
				el.textContent = rewrittenCss;
			}
		}

		for (const [key, el] of existing.entries()) {
			if (!activeKeys.has(key)) {
				el.remove();
			}
		}
	}, [styles]);

	useEffect(() => {
		return () => {
			if (typeof document === "undefined") return;
			for (const el of document.head.querySelectorAll<HTMLStyleElement>(
				"style[data-waluna-plugin-style]",
			)) {
				el.remove();
			}
		};
	}, []);
}
