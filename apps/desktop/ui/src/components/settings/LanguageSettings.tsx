import { ArrowUpRight, Check, ChevronDown, Languages } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { CountryFlag } from "@/components/ui/country-flag";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useActiveProfile, useUpdateProfile } from "@/hooks/useProfiles";
import {
	getAvailableLocales,
	type LocaleSummary,
	setUiLocale,
	t as translate,
	useI18n,
} from "@/lib/i18n";
import { updateAppearancePreferences } from "@/lib/settings";
import { cn } from "@/lib/utils";

const TRANSLATE_GUIDE_URL =
	"https://github.com/kyl8/waluna/blob/main/docs/TRANSLATING.md";

function openExternalLink(url: string) {
	if (typeof window === "undefined") return;
	window.open(url, "_blank", "noopener,noreferrer");
}

function formatTranslatorNames(item: LocaleSummary): string {
	return item.translators
		.map((tr) => (tr.github ? `@${tr.github}` : tr.name))
		.join(", ");
}

export function LanguageSettings() {
	const { locale, t } = useI18n();
	const { data: activeProfile } = useActiveProfile();
	const updateProfile = useUpdateProfile();
	const [open, setOpen] = useState(false);

	const locales = getAvailableLocales();
	const current = locales.find((item) => item.code === locale) ?? locales[0];

	const handleSelect = (item: LocaleSummary) => {
		setOpen(false);
		if (item.code === locale) return;
		const applied = setUiLocale(item.code);
		updateAppearancePreferences({ language: applied });
		if (activeProfile) {
			updateProfile.mutate({
				id: activeProfile.id,
				preferences: {
					...activeProfile.preferences,
					language: applied,
				},
			});
		}
		toast.success(
			translate("settings.language.changed", { name: item.nativeName }, applied),
		);
	};

	return (
		<section className="group/section waluna-settings-section rounded-2xl bg-white/[0.025] px-5 py-3.5">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex min-w-0 items-center gap-3">
					<div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.05] text-zinc-300 transition-transform duration-200 ease-out group-hover/section:scale-105">
						<Languages className="size-4" />
					</div>
					<div className="min-w-0">
						<h2 className="text-sm font-semibold leading-tight text-zinc-100">
							{t("settings.language.title")}
						</h2>
						{current && current.translators.length > 0 ? (
							<div className="mt-0.5 flex flex-wrap items-center gap-x-1 text-xs text-zinc-500">
								<span>{t("settings.language.translatedBy")}</span>
								{current.translators.map((tr, idx) => {
									const href =
										tr.url ||
										(tr.github
											? `https://github.com/${encodeURIComponent(tr.github)}`
											: null);
									const label = tr.github ? `@${tr.github}` : tr.name;
									return (
										<span
											key={`${current.code}:${tr.name}:${idx}`}
											className="inline-flex items-center"
										>
											{href ? (
												<button
													type="button"
													onClick={() => openExternalLink(href)}
													className="font-medium text-zinc-400 underline-offset-2 transition-colors hover:text-zinc-100 hover:underline"
												>
													{label}
												</button>
											) : (
												<span className="font-medium text-zinc-400">
													{label}
												</span>
											)}
											{idx < current.translators.length - 1 ? "," : ""}
										</span>
									);
								})}
							</div>
						) : (
							<p className="mt-0.5 text-xs text-zinc-500">
								{t("settings.language.description")}
							</p>
						)}
					</div>
				</div>

				<DropdownMenu open={open} onOpenChange={setOpen}>
					<DropdownMenuTrigger asChild>
						<button
							type="button"
							aria-label={t("settings.language.title")}
							className="group inline-flex h-9 min-w-[196px] items-center justify-between gap-3 rounded-xl bg-white/[0.045] px-3 text-xs font-medium text-zinc-200 transition-[background-color,color] duration-150 hover:bg-white/[0.08] hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/20"
						>
							<span className="flex min-w-0 items-center gap-2.5">
								{current && (
									<CountryFlag
										code={current.flagCode}
										className="h-[13px] w-[19px] rounded-[2.5px] ring-white/10"
									/>
								)}
								<span className="truncate">{current?.nativeName ?? locale}</span>
							</span>
							<ChevronDown className="size-3.5 shrink-0 text-zinc-500 transition-transform duration-150 group-hover:text-zinc-300 group-data-[state=open]:rotate-180" />
						</button>
					</DropdownMenuTrigger>

					<DropdownMenuContent
						align="end"
						sideOffset={8}
						className="w-[244px] rounded-xl border-0 bg-[oklch(0.115_0.012_270)] p-1.5 text-zinc-100 shadow-[0_20px_52px_rgba(0,0,0,0.82)] ring-1 ring-white/[0.06]"
					>
						<div className="max-h-72 space-y-0.5 overflow-y-auto">
							{locales.map((item) => {
								const active = item.code === locale;
								const credit = formatTranslatorNames(item);
								return (
									<button
										key={item.code}
										type="button"
										onClick={() => handleSelect(item)}
										className={cn(
											"flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors duration-150 outline-none",
											active
												? "bg-white/[0.065] text-zinc-50"
												: "text-zinc-300 hover:bg-white/[0.045] hover:text-zinc-100",
										)}
									>
										<div className="flex min-w-0 items-center gap-2.5">
											<CountryFlag
												code={item.flagCode}
												className="h-[13px] w-[19px] rounded-[2.5px] ring-white/10"
											/>
											<div className="min-w-0">
												<p className="truncate text-[12.5px] font-medium leading-tight text-zinc-100">
													{item.nativeName}
												</p>
												{(credit || item.completionPercent < 100) && (
													<p className="mt-0.5 truncate text-[10.5px] leading-tight text-zinc-500">
														{credit}
														{item.completionPercent < 100
															? `${credit ? " · " : ""}${item.completionPercent}%`
															: ""}
													</p>
												)}
											</div>
										</div>
										{active && (
											<Check
												className="size-3.5 shrink-0 text-zinc-300"
												strokeWidth={2.2}
											/>
										)}
									</button>
								);
							})}
						</div>

						<div className="mt-1.5 border-t border-white/[0.05] pt-1.5">
							<button
								type="button"
								onClick={() => {
									setOpen(false);
									openExternalLink(TRANSLATE_GUIDE_URL);
								}}
								className="group/help flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium text-zinc-400 transition-colors duration-150 hover:bg-white/[0.045] hover:text-zinc-100"
							>
								<span>{t("settings.language.helpTranslate")}</span>
								<ArrowUpRight className="size-3.5 shrink-0 text-zinc-500 transition-transform duration-150 group-hover/help:translate-x-[1px] group-hover/help:-translate-y-[1px] group-hover/help:text-zinc-300" />
							</button>
						</div>
					</DropdownMenuContent>
				</DropdownMenu>
			</div>
		</section>
	);
}
