import { type RefObject, useEffect, useMemo } from "react";
import { useDeferredVisibility } from "@/features/home/hooks/useDeferredVisibility";
import {
	createExclusionSets,
	filterUniqueHomeItems,
} from "@/features/home/utils/home-dedup";
import { useAllTimePopular, useUpcomingAnime } from "@/hooks/useTrending";
import { useI18n } from "@/lib/i18n";
import type { UnifiedAnimeItem } from "@/server/anime-adapter";
import { MediaRow } from "./media-row";

const HOME_ROW_INTRINSIC_HEIGHT_PX = 330;
const HOME_ROW_LIMIT = 18;
const EMPTY_EXCLUSIONS = createExclusionSets([]);

interface DeferredRowProps {
	excludedItems?: readonly UnifiedAnimeItem[];
	onItemsChange?: (items: readonly UnifiedAnimeItem[]) => void;
}

export function DeferredAllTimePopularRow({
	excludedItems = [],
	onItemsChange,
}: DeferredRowProps) {
	const { t } = useI18n();
	const visibility = useDeferredVisibility<HTMLDivElement>();
	const allTime = useAllTimePopular(visibility.isVisible);
	const exclusions = useMemo(
		() => createExclusionSets(excludedItems),
		[excludedItems],
	);
	const items = useMemo(() => {
		const raw = Array.isArray(allTime.data) ? allTime.data : [];
		const filtered = filterUniqueHomeItems(
			raw,
			exclusions.ids,
			exclusions.titles,
			HOME_ROW_LIMIT,
		);
		return filtered.length >= 6
			? filtered
			: filterUniqueHomeItems(
					raw,
					EMPTY_EXCLUSIONS.ids,
					EMPTY_EXCLUSIONS.titles,
					HOME_ROW_LIMIT,
				);
	}, [allTime.data, exclusions]);

	useEffect(() => {
		onItemsChange?.(items);
	}, [items, onItemsChange]);

	if (!visibility.isVisible) {
		return <DeferredRowPlaceholder visibilityRef={visibility.ref} />;
	}

	return (
		<div ref={visibility.ref} className="waluna-offscreen-section">
			<MediaRow
				title={t("home.allTimePopular")}
				items={items}
				isLoading={allTime.isLoading}
			/>
		</div>
	);
}

export function DeferredComingSoonRow({
	excludedItems = [],
	onItemsChange,
}: DeferredRowProps) {
	const { t } = useI18n();
	const visibility = useDeferredVisibility<HTMLDivElement>();
	const upcoming = useUpcomingAnime(visibility.isVisible);
	const exclusions = useMemo(
		() => createExclusionSets(excludedItems),
		[excludedItems],
	);
	const items = useMemo(() => {
		const raw = Array.isArray(upcoming.data) ? upcoming.data : [];
		const filtered = filterUniqueHomeItems(
			raw,
			exclusions.ids,
			exclusions.titles,
			HOME_ROW_LIMIT,
		);
		return filterUniqueHomeItems(
			[...filtered, ...raw],
			EMPTY_EXCLUSIONS.ids,
			EMPTY_EXCLUSIONS.titles,
			HOME_ROW_LIMIT,
		);
	}, [upcoming.data, exclusions]);

	useEffect(() => {
		onItemsChange?.(items);
	}, [items, onItemsChange]);

	if (!visibility.isVisible) {
		return <DeferredRowPlaceholder visibilityRef={visibility.ref} />;
	}

	return (
		<div ref={visibility.ref} className="waluna-offscreen-section">
			<MediaRow
				title={t("home.comingSoon")}
				items={items}
				isLoading={upcoming.isLoading}
			/>
		</div>
	);
}

function DeferredRowPlaceholder({
	visibilityRef,
}: {
	visibilityRef: RefObject<HTMLDivElement | null>;
}) {
	return (
		<div
			ref={visibilityRef}
			className="waluna-offscreen-section"
			aria-hidden="true"
			style={{ minHeight: `${HOME_ROW_INTRINSIC_HEIGHT_PX}px` }}
		/>
	);
}
