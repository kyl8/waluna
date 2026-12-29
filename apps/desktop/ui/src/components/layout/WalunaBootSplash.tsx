import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface WalunaBootSplashProps {
	overlay?: boolean;
	exiting?: boolean;
}

export function WalunaBootSplash({
	overlay = false,
	exiting = false,
}: WalunaBootSplashProps) {
	const { t } = useI18n();
	return (
		<div
			data-waluna-boot-splash="1"
			data-tauri-drag-region=""
			aria-busy={!exiting}
			className={cn(
				"flex select-none flex-col items-center justify-center",
				overlay
					? "fixed inset-0 z-[65] transition-opacity duration-200 ease-out"
					: "min-h-dvh w-full",
				overlay && exiting ? "pointer-events-none opacity-0" : "opacity-100",
			)}
		>
			<div className="waluna-boot-art">
				<video
					aria-hidden="true"
					poster="/brand/startup.webp"
					autoPlay={!exiting}
					loop
					muted
					playsInline
					width={160}
					height={160}
					draggable={false}
					className="waluna-boot-portrait"
				>
					{!exiting && (
						<source
							media="(prefers-reduced-motion: no-preference)"
							src="/brand/startup.webm"
							type="video/webm"
						/>
					)}
				</video>

				<img
					className="waluna-boot-logo"
					src="/brand/logo.svg"
					alt="Waluna"
					width={686}
					height={274}
					draggable={false}
				/>
				<div className="waluna-boot-signal" aria-hidden="true" />
			</div>
			<output aria-live="polite" className="sr-only">
				{t("layout.boot.loadingWaluna")}
			</output>
		</div>
	);
}
