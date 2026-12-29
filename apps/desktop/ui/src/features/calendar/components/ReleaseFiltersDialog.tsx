import { SlidersHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { type TranslationKey, useI18n } from "@/lib/i18n";
import {
	NEKOBT_VIDEO_CODECS,
	NEKOBT_VIDEO_TYPES,
} from "@/lib/torrent/providers/nekobt";
import type { ReleaseCalendarFilters } from "../types/calendar.types";

const VIDEO_TYPE_KEYS: Partial<Record<number, TranslationKey>> = {
	0: "torrents.videoType.other",
	1: "torrents.videoType.vhs",
	2: "torrents.videoType.laserDisc",
	3: "torrents.videoType.tvEncode",
	4: "torrents.videoType.tvRaw",
	5: "torrents.videoType.dvdRemux",
	6: "torrents.videoType.dvdEncode",
	7: "torrents.videoType.webMini",
	8: "torrents.videoType.webEncode",
	9: "torrents.videoType.webDl",
	11: "torrents.videoType.bdDisc",
	12: "torrents.videoType.bdMini",
	13: "torrents.videoType.bdEncode",
	14: "torrents.videoType.bdRemux",
	15: "torrents.videoType.hybrid",
	16: "torrents.videoType.dvdDisc",
};

const VIDEO_CODEC_KEYS: Partial<Record<number, TranslationKey>> = {
	0: "torrents.videoCodec.other",
	1: "torrents.videoCodec.h264",
	2: "torrents.videoCodec.h265",
	3: "torrents.videoCodec.av1",
	4: "torrents.videoCodec.vp9",
};

export interface ReleaseFilterOptions {
	audioLanguages: string[];
	subtitleLanguages: string[];
	groups: Array<{ id: string; label: string }>;
}

export function ReleaseFiltersDialog({
	open,
	filters,
	options,
	onOpenChange,
	onApply,
}: {
	open: boolean;
	filters: ReleaseCalendarFilters;
	options: ReleaseFilterOptions;
	onOpenChange: (open: boolean) => void;
	onApply: (filters: ReleaseCalendarFilters) => void;
}) {
	const { t } = useI18n();
	const [draft, setDraft] = useState(filters);
	useEffect(() => {
		if (open) setDraft(filters);
	}, [filters, open]);

	const booleanOptions = [
		{ value: "true", label: t("calendar.filtersDialog.yes") },
		{ value: "false", label: t("calendar.filtersDialog.no") },
	];

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="gap-0 overflow-hidden rounded-2xl border-0 bg-zinc-950 p-0 text-zinc-100 shadow-2xl data-[state=closed]:zoom-out-100 data-[state=open]:zoom-in-100 sm:max-w-xl">
				<DialogHeader className="px-6 pb-3 pt-5">
					<div className="flex items-center gap-3">
						<div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-zinc-300">
							<SlidersHorizontal className="size-4" aria-hidden="true" />
						</div>
						<div className="space-y-0.5 text-left">
							<DialogTitle className="text-base font-semibold">
								{t("calendar.filtersDialog.title")}
							</DialogTitle>
							<DialogDescription className="text-xs text-zinc-400">
								{t("calendar.filtersDialog.description")}
							</DialogDescription>
						</div>
					</div>
				</DialogHeader>

				<div className="grid gap-x-4 gap-y-4 px-6 py-4 sm:grid-cols-2">
					<FilterSelect
						label={t("calendar.releases.fact.quality")}
						value={stringValue(draft.videoType)}
						onChange={(value) =>
							setDraft((current) => ({
								...current,
								videoType: numberValue(value),
							}))
						}
						options={NEKOBT_VIDEO_TYPES.map((item) => {
							const key = VIDEO_TYPE_KEYS[item.id];
							return {
								value: String(item.id),
								label: key ? t(key) : item.name,
							};
						})}
					/>
					<FilterSelect
						label={t("calendar.releases.fact.codec")}
						value={stringValue(draft.videoCodec)}
						onChange={(value) =>
							setDraft((current) => ({
								...current,
								videoCodec: numberValue(value),
							}))
						}
						options={NEKOBT_VIDEO_CODECS.map((item) => {
							const key = VIDEO_CODEC_KEYS[item.id];
							return {
								value: String(item.id),
								label: key ? t(key) : item.name,
							};
						})}
					/>
					<FilterSelect
						label={t("calendar.releases.lang.audio")}
						value={draft.audioLanguage ?? "all"}
						onChange={(value) =>
							setDraft((current) => ({
								...current,
								audioLanguage: nullableValue(value),
							}))
						}
						options={options.audioLanguages.map(languageOption)}
					/>
					<FilterSelect
						label={t("calendar.releases.lang.subtitles")}
						value={draft.subtitleLanguage ?? "all"}
						onChange={(value) =>
							setDraft((current) => ({
								...current,
								subtitleLanguage: nullableValue(value),
							}))
						}
						options={options.subtitleLanguages.map(languageOption)}
					/>
					<FilterSelect
						label={t("calendar.releases.fact.group")}
						value={draft.groupId ?? "all"}
						onChange={(value) =>
							setDraft((current) => ({
								...current,
								groupId: nullableValue(value),
							}))
						}
						options={options.groups.map((group) => ({
							value: group.id,
							label: group.label,
						}))}
					/>
					<FilterSelect
						label={t("calendar.releases.batch")}
						value={booleanValue(draft.batch)}
						onChange={(value) =>
							setDraft((current) => ({
								...current,
								batch: parseBooleanValue(value),
							}))
						}
						options={booleanOptions}
					/>
					<FilterSelect
						label={t("calendar.releases.hardsub")}
						value={booleanValue(draft.hardsub)}
						onChange={(value) =>
							setDraft((current) => ({
								...current,
								hardsub: parseBooleanValue(value),
							}))
						}
						options={booleanOptions}
					/>
				</div>

				<DialogFooter className="gap-2 bg-zinc-950 px-6 pb-5 pt-3 sm:gap-2">
					<Button
						type="button"
						variant="ghost"
						className="h-9 rounded-lg px-4 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
						onClick={() => setDraft(emptyReleaseFilters())}
					>
						{t("common.clear")}
					</Button>
					<Button
						type="button"
						className="h-9 rounded-lg bg-zinc-300 px-4 font-medium text-zinc-950 hover:bg-zinc-200"
						onClick={() => {
							onApply(draft);
							onOpenChange(false);
						}}
					>
						{t("calendar.filtersDialog.apply")}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

export function emptyReleaseFilters(): ReleaseCalendarFilters {
	return {
		videoType: null,
		videoCodec: null,
		audioLanguage: null,
		subtitleLanguage: null,
		groupId: null,
		batch: null,
		hardsub: null,
	};
}

function FilterSelect({
	label,
	value,
	options,
	onChange,
}: {
	label: string;
	value: string;
	options: Array<{ value: string; label: string }>;
	onChange: (value: string) => void;
}) {
	const { t } = useI18n();
	return (
		<div className="space-y-1.5">
			<span className="block text-xs font-medium text-zinc-400">{label}</span>
			<Select value={value} onValueChange={onChange}>
				<SelectTrigger className="h-10 w-full rounded-xl border-0 bg-zinc-900/75 px-3 text-sm text-zinc-100 shadow-none transition-colors hover:bg-zinc-800/80 focus:ring-1 focus:ring-zinc-600">
					<SelectValue />
				</SelectTrigger>
				<SelectContent className="border-0 bg-zinc-900 text-zinc-100 shadow-2xl data-[state=closed]:zoom-out-100 data-[state=open]:zoom-in-100">
					<SelectItem value="all">{t("calendar.scope.all")}</SelectItem>
					{options.map((option) => (
						<SelectItem key={option.value} value={option.value}>
							{option.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</div>
	);
}

function stringValue(value: number | null) {
	return value === null ? "all" : String(value);
}

function numberValue(value: string) {
	return value === "all" ? null : Number(value);
}

function nullableValue(value: string) {
	return value === "all" ? null : value;
}

function booleanValue(value: boolean | null) {
	return value === null ? "all" : String(value);
}

function parseBooleanValue(value: string) {
	return value === "all" ? null : value === "true";
}

function languageOption(value: string) {
	return { value, label: value.toUpperCase() };
}
