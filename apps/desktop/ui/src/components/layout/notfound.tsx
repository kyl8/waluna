import { Link } from "@tanstack/react-router";
import { ArrowLeft, Home } from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";

export function NotFound() {
	const { t } = useI18n();
	const [mascotSrc, setMascotSrc] = useState("/brand/emotes/confused.webp");

	return (
		<div className="relative flex min-h-dvh w-full flex-col items-center justify-center overflow-hidden bg-[#050506] px-6 py-12 text-center text-zinc-100 select-none">
			<div
				aria-hidden="true"
				className="pointer-events-none absolute inset-0"
				style={{
					backgroundImage:
						"radial-gradient(circle at 50% 42%, rgba(255,255,255,0.045), transparent 52%)",
				}}
			/>

			<section className="relative z-10 flex w-full max-w-md flex-col items-center">
				<div className="relative mb-5 flex items-center justify-center">
					<img
						src={mascotSrc}
						alt={t("layout.error.mascotAlt")}
						width={168}
						height={168}
						draggable={false}
						onError={() => {
							if (mascotSrc !== "/brand/emotes/distant.webp") {
								setMascotSrc("/brand/emotes/distant.webp");
							}
						}}
						className="size-36 object-contain drop-shadow-[0_18px_36px_rgba(0,0,0,0.85)] sm:size-44"
					/>
				</div>

				<p className="text-xs font-medium tabular-nums tracking-[0.22em] text-zinc-500">
					404
				</p>

				<h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-white sm:text-[28px]">
					{t("layout.notFound.title")}
				</h1>

				<p className="mt-2 max-w-xs text-xs leading-relaxed text-zinc-400 sm:text-sm">
					{t("layout.notFound.description")}
				</p>

				<div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
					<Link
						to="/"
						className="inline-flex h-10 items-center gap-2 rounded-xl bg-zinc-300 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 active:scale-[0.98]"
					>
						<Home className="size-3.5" />
						{t("layout.notFound.goHome")}
					</Link>

					<button
						type="button"
						onClick={() => window.history.back()}
						className="inline-flex h-10 items-center gap-2 rounded-xl bg-white/[0.06] px-4 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.11] hover:text-white active:scale-[0.98]"
					>
						<ArrowLeft className="size-3.5" />
						{t("common.back")}
					</button>
				</div>
			</section>
		</div>
	);
}
