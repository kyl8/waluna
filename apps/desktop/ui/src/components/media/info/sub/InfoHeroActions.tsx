import { Check, Heart, Info, ListPlus, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";

interface LoadedInfoHeroActionsProps {
	loading?: false;
	canPlay: boolean;
	isFavorite: boolean;
	isPlanned: boolean;
	libraryPending: boolean;
	onAddToPlanned: () => void;
	onOpenSynopsis: () => void;
	onPlay: () => void;
	onToggleFavorite: () => void;
}

type InfoHeroActionsProps = LoadedInfoHeroActionsProps | { loading: true };

const secondaryActionClass =
	"size-11 rounded-md border-0 bg-transparent p-0 text-white/70 shadow-none transition-[color,transform] hover:bg-transparent hover:text-white focus-visible:ring-white/70 active:scale-95";

export function InfoHeroActions(props: InfoHeroActionsProps) {
	const { t } = useI18n();
	if (props.loading) {
		return (
			<div
				className="flex w-full flex-wrap items-center justify-center gap-3 pt-1"
				aria-hidden="true"
			>
				<Skeleton width={128} height={48} borderRadius={8} />
				<div className="flex items-center gap-2">
					<Skeleton circle width={48} height={48} />
					<Skeleton circle width={48} height={48} />
					<Skeleton circle width={48} height={48} />
				</div>
			</div>
		);
	}

	const {
		canPlay,
		isFavorite,
		isPlanned,
		libraryPending,
		onAddToPlanned,
		onOpenSynopsis,
		onPlay,
		onToggleFavorite,
	} = props;

	return (
		<div className="flex w-full flex-wrap items-center justify-center gap-3 pt-1">
			<Button
				onClick={onPlay}
				disabled={!canPlay}
				size="lg"
				className="h-12 min-w-32 gap-2 rounded-lg bg-zinc-300 px-7 text-base font-bold text-zinc-950 shadow-lg shadow-black/25 transition-colors hover:bg-zinc-200"
			>
				<Play className="size-5 fill-current" aria-hidden="true" />
				{t("common.play")}
			</Button>
			<fieldset
				className="flex items-center gap-2"
				aria-label={t("infoPage.actions.groupAria")}
			>
				<Button
					onClick={onOpenSynopsis}
					variant="ghost"
					size="icon"
					className={secondaryActionClass}
					aria-label={t("infoPage.actions.viewSynopsis")}
					title={t("infoPage.actions.viewSynopsis")}
				>
					<Info className="size-5" aria-hidden="true" />
				</Button>
				<Button
					variant="ghost"
					size="icon"
					className={`${secondaryActionClass} ${isFavorite ? "text-white" : ""}`}
					onClick={onToggleFavorite}
					disabled={libraryPending}
					aria-label={
						isFavorite
							? t("infoPage.actions.removeFavorite")
							: t("infoPage.actions.addFavorite")
					}
					aria-pressed={isFavorite}
					title={
						isFavorite
							? t("infoPage.actions.removeFavorite")
							: t("infoPage.actions.addFavorite")
					}
				>
					<Heart
						className={`size-5 ${isFavorite ? "fill-current" : ""}`}
						aria-hidden="true"
					/>
				</Button>
				<Button
					variant="ghost"
					size="icon"
					className={`${secondaryActionClass} ${isPlanned ? "text-white" : ""}`}
					onClick={onAddToPlanned}
					disabled={libraryPending}
					aria-label={
						isPlanned
							? t("infoPage.actions.removeFromList")
							: t("infoPage.actions.addToList")
					}
					aria-pressed={isPlanned}
					title={
						isPlanned
							? t("infoPage.actions.removeFromList")
							: t("infoPage.actions.addToList")
					}
				>
					{isPlanned ? (
						<Check className="size-5" aria-hidden="true" />
					) : (
						<ListPlus className="size-5" aria-hidden="true" />
					)}
				</Button>
			</fieldset>
		</div>
	);
}
