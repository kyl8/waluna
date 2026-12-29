import { type RefObject, useEffect, useRef } from "react";
import { t } from "@/lib/i18n";

const FOCUSABLE_SELECTOR = [
	"a[href]",
	"button:not([disabled])",
	"input:not([disabled])",
	"select:not([disabled])",
	"textarea:not([disabled])",
	'[tabindex]:not([tabindex="-1"])',
].join(",");

export function useProfilePickerKeyboard(
	rootRef: RefObject<HTMLElement | null>,
	onCancel: () => void,
) {
	const cancelRef = useRef(onCancel);
	cancelRef.current = onCancel;

	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				const notifLabel = t("settings.topBar.notifications");
				const hasNotifDialog = Array.from(
					document.querySelectorAll('[role="dialog"]'),
				).some((el) => {
					const label = el.getAttribute("aria-label");
					return (
						label === notifLabel ||
						label === "Notificações" ||
						label === "Notifications"
					);
				});
				if (hasNotifDialog) {
					return;
				}
				event.preventDefault();
				cancelRef.current();
				return;
			}
			if (event.key !== "Tab") return;
			const root = rootRef.current;
			if (!root) return;
			const focusables = Array.from(
				root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
			).filter(
				(node) => node.tabIndex >= 0 && node.getClientRects().length > 0,
			);
			if (focusables.length === 0) {
				event.preventDefault();
				root.focus();
				return;
			}
			const first = focusables[0];
			const last = focusables[focusables.length - 1];
			const active = document.activeElement;
			if (!active || !root.contains(active)) {
				event.preventDefault();
				(event.shiftKey ? last : first).focus();
				return;
			}
			if (event.shiftKey && active === first) {
				event.preventDefault();
				last.focus();
			} else if (!event.shiftKey && active === last) {
				event.preventDefault();
				first.focus();
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [rootRef]);
}
