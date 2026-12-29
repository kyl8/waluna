import { Lock, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { UserProfile } from "@/server/profiles";
import { ProfileAvatarView } from "./profile-avatar-view";

interface ProfilePinModalProps {
	profile: UserProfile;
	verifying?: boolean;
	error?: string | null;
	onSubmit: (pin: string) => void;
	onCancel: () => void;
}

export function ProfilePinModal({
	profile,
	verifying = false,
	error,
	onSubmit,
	onCancel,
}: ProfilePinModalProps) {
	const { t } = useI18n();
	const [digits, setDigits] = useState<string[]>(["", "", "", ""]);
	const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

	useEffect(() => {
		inputRefs.current[0]?.focus();
	}, []);

	useEffect(() => {
		if (error) {
			setDigits(["", "", "", ""]);
			inputRefs.current[0]?.focus();
		}
	}, [error]);

	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === "Escape") onCancel();
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [onCancel]);

	function handleDigitChange(index: number, raw: string) {
		const cleaned = raw.replace(/\D/g, "");
		if (!cleaned) {
			const next = [...digits];
			next[index] = "";
			setDigits(next);
			return;
		}
		if (cleaned.length > 1) {
			const next = ["", "", "", ""];
			for (let i = 0; i < 4; i += 1) {
				next[i] = cleaned[i] ?? "";
			}
			setDigits(next);
			const joined = next.join("");
			if (joined.length === 4) {
				onSubmit(joined);
			} else {
				inputRefs.current[Math.min(cleaned.length, 3)]?.focus();
			}
			return;
		}
		const next = [...digits];
		next[index] = cleaned;
		setDigits(next);
		if (index < 3) {
			inputRefs.current[index + 1]?.focus();
		} else {
			const joined = next.join("");
			if (joined.length === 4) {
				onSubmit(joined);
			}
		}
	}

	function handleKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
		if (e.key === "Backspace" && !digits[index] && index > 0) {
			const next = [...digits];
			next[index - 1] = "";
			setDigits(next);
			inputRefs.current[index - 1]?.focus();
		}
	}

	const pinValue = digits.join("");

	if (typeof document === "undefined") return null;

	return createPortal(
		<div
			className="waluna-library-backdrop fixed inset-0 z-[220] flex items-center justify-center bg-black/75 px-4 pt-12 pb-6 backdrop-blur-sm"
			onClick={onCancel}
			role="dialog"
			aria-modal="true"
			aria-label={t("profilePin.modalAria", { name: profile.name })}
		>
			<section
				onClick={(e) => e.stopPropagation()}
				className="waluna-library-modal relative w-full max-w-sm rounded-2xl bg-zinc-950 p-6 text-center shadow-2xl"
			>
				<button
					type="button"
					onClick={onCancel}
					aria-label={t("common.close")}
					className="absolute right-4 top-4 rounded-lg p-1.5 text-zinc-500 transition hover:bg-zinc-900 hover:text-zinc-100"
				>
					<X className="size-4" />
				</button>

				<div className="flex flex-col items-center">
					<ProfileAvatarView
						name={profile.name}
						avatar={profile.avatar}
						accentColor={profile.accentColor}
						decoration={profile.avatarDecoration}
						size="md"
					/>
					<div className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-zinc-100">
						<Lock className="size-3.5 text-zinc-400" />
						<span>{profile.name}</span>
					</div>
					<p className="mt-1 text-xs text-zinc-500">
						{t("profilePin.enterPrompt")}
					</p>
				</div>

				<div className="mt-6 flex justify-center gap-3">
					{digits.map((digit, index) => (
						<input
							key={index}
							ref={(el) => {
								inputRefs.current[index] = el;
							}}
							type="password"
							inputMode="numeric"
							maxLength={4}
							disabled={verifying}
							value={digit}
							onChange={(e) => handleDigitChange(index, e.target.value)}
							onKeyDown={(e) => handleKeyDown(index, e)}
							aria-label={t("profilePin.digitAria", { index: index + 1 })}
							className={cn(
								"h-13 w-12 rounded-xl border bg-zinc-900/90 text-center text-xl font-semibold text-zinc-100 outline-none transition focus:border-zinc-400",
								error ? "border-zinc-500" : "border-zinc-800",
							)}
						/>
					))}
				</div>

				{error && (
					<p className="mt-3 text-xs font-medium text-zinc-300">{error}</p>
				)}

				<div className="mt-6 flex justify-end gap-2">
					<Button
						type="button"
						variant="ghost"
						onClick={onCancel}
						className="h-9 rounded-lg px-4 text-xs text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
					>
						{t("common.cancel")}
					</Button>
					<Button
						type="button"
						disabled={verifying || pinValue.length !== 4}
						onClick={() => onSubmit(pinValue)}
						className="h-9 rounded-lg bg-zinc-300 px-5 text-xs font-semibold text-zinc-950 hover:bg-zinc-200 disabled:opacity-40"
					>
						{verifying ? t("profilePin.verifying") : t("profilePin.enter")}
					</Button>
				</div>
			</section>
		</div>,
		document.body,
	);
}
