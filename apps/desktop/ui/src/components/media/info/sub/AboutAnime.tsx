import {
	Activity,
	BookOpen,
	Building2,
	CalendarDays,
	Clock3,
	ExternalLink,
	Film,
	Globe2,
	Languages,
	type LucideIcon,
	Shapes,
} from "lucide-react";
import { type ReactNode, useEffect, useId, useState } from "react";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { formatInformativeGenres } from "@/lib/genre-icons";
import { type TranslationKey, type UiLocale, useI18n } from "@/lib/i18n";
import type { UnifiedStudio } from "@/server/anime-adapter";
import type { InfoAnime } from "../types/info.types";
import { formatLocalizedAnimeSeason } from "../utils/info-utils";
import {
	AniListEntityHoverPortal,
	type HoveredAniListEntity,
} from "./anilist-references";
import type { SelectedStudioSeed } from "./StudioModal";

const ANILIST_ICON_PATH =
	"M24 17.53v2.421c0 .71-.391 1.101-1.1 1.101h-5l-.057-.165L11.84 3.736c.106-.502.46-.788 1.053-.788h2.422c.71 0 1.1.391 1.1 1.1v12.38H22.9c.71 0 1.1.392 1.1 1.101zM11.034 2.947l6.337 18.104h-4.918l-1.052-3.131H6.019l-1.077 3.131H0L6.361 2.948h4.673zm-.66 10.96-1.69-5.014-1.541 5.015h3.23z";
const KITSU_ICON_PATH =
	"M1.429 5.441a12.478 12.478 0 0 0 1.916 2.056c.011.011.022.011.022.022.452.387 1.313.947 1.937 1.173 0 0 3.886 1.496 4.091 1.582a1.4 1.4 0 0 0 .237.075.694.694 0 0 0 .808-.549c.011-.065.022-.172.022-.248V5.161c.011-.667-.205-1.679-.398-2.239 0-.011-.011-.022-.011-.032A11.979 11.979 0 0 0 8.824.36L8.781.285a.697.697 0 0 0-.958-.162c-.054.032-.086.075-.129.119L7.608.36a4.743 4.743 0 0 0-.786 3.412 8.212 8.212 0 0 0-.775.463c-.043.032-.42.291-.71.56A4.803 4.803 0 0 0 1.87 4.3c-.043.011-.097.021-.14.032-.054.022-.107.043-.151.076a.702.702 0 0 0-.193.958l.043.075zM8.222 1.07c.366.614.678 1.249.925 1.917-.495.086-.98.215-1.453.388a3.918 3.918 0 0 1 .528-2.305zM4.658 5.463a7.467 7.467 0 0 0-.893 1.216 11.68 11.68 0 0 1-1.453-1.55 3.825 3.825 0 0 1 2.346.334zm13.048-.302a7.673 7.673 0 0 0-2.347-.474 7.583 7.583 0 0 0-3.811.818l-.215.108v3.918c0 .054 0 .258-.032.431a1.535 1.535 0 0 1-.646.98 1.545 1.545 0 0 1-1.152.247 2.618 2.618 0 0 1-.409-.118 747.6 747.6 0 0 1-3.402-1.313 8.9 8.9 0 0 0-.323-.129 30.597 30.597 0 0 0-3.822 3.832l-.075.086a.698.698 0 0 0 .538 1.098.676.676 0 0 0 .42-.118c.011-.011.022-.022.043-.032 1.313-.947 2.756-1.712 4.284-2.325a.7.7 0 0 1 .818.13.704.704 0 0 1 .054.915l-.237.388a20.277 20.277 0 0 0-1.97 4.306l-.032.129a.646.646 0 0 0 .108.538.713.713 0 0 0 .549.301.657.657 0 0 0 .42-.118c.054-.043.108-.086.151-.14l.043-.065a18.95 18.95 0 0 1 1.765-2.153 20.156 20.156 0 0 1 10.797-6.018c.032-.011.065-.011.097-.011.237.011.42.215.409.452a.424.424 0 0 1-.344.398c-3.908.829-10.948 5.469-8.483 12.208.043.108.075.172.129.269a.71.71 0 0 0 .538.301.742.742 0 0 0 .657-.398c.398-.754 1.152-1.593 3.326-2.497 6.061-2.508 7.062-6.093 7.17-8.364v-.129a7.716 7.716 0 0 0-5.016-7.451zm-6.083 17.762c-.56-1.669-.506-3.283.151-4.823 1.26 2.035 3.456 2.207 3.456 2.207-2.25.937-3.133 1.863-3.607 2.616z";
const MAL_ICON_PATH =
	"M14.921 6.479c-.82 0-3.683 0-4.947 3.156-.662 1.652-.986 4.812.876 7.886l1.934-1.41s-.767-1.095-1.083-3.191h2.897l.022 3.19h2.604V8.835h-2.581v2.043l-2.46-.023s.413-2.408 2.877-2.336h2.454l-.572-2.04ZM0 6.528v9.624h2.348v-5.84l2.031 2.664 2.047-2.652v5.828h2.336V6.528H6.437L4.368 9.474 2.31 6.528Zm18.447.022v9.583h5.022L24 14.09h-3.232V6.55Z";
const TMDB_ICON_PATH =
	"M6.62 12a2.291 2.291 0 0 1 2.292-2.295h-.013A2.291 2.291 0 0 1 11.189 12a2.291 2.291 0 0 1-2.29 2.291h.013A2.291 2.291 0 0 1 6.62 12zm10.72-4.062h4.266a2.291 2.291 0 0 0 2.29-2.291 2.291 2.291 0 0 0-2.29-2.296H17.34a2.291 2.291 0 0 0-2.291 2.296 2.291 2.291 0 0 0 2.29 2.29zM2.688 20.645h8.285a2.291 2.291 0 0 0 2.291-2.292 2.291 2.291 0 0 0-2.29-2.295H2.687a2.291 2.291 0 0 0-2.291 2.295 2.291 2.291 0 0 0 2.29 2.292zm10.881-6.354h.81l1.894-4.586H15.19l-1.154 3.008h-.013l-1.135-3.008h-1.154zm4.208 0h1.011V9.705h-1.011zm2.878 0h3.235v-.93h-2.223v-.933h1.99v-.934h-1.99v-.855h2.107v-.934h-3.112zM1.31 7.941h1.01V4.247h1.31v-.895H0v.895h1.31zm3.747 0h1.011V5.959h1.958v1.984h1.011v-4.59h-1.01v1.711H6.061V3.351H5.057zm5.348 0h3.242v-.933H11.41v-.934h1.99v-.933h-1.99v-.856h2.107v-.934h-3.112zM.162 14.296h1.005v-3.52h.013l1.167 3.52h.765l1.206-3.52h.013v3.52h1.011v-4.59H3.82L2.755 12.7h-.013L1.686 9.705H.156zm14.534 6.353h1.641a3.188 3.188 0 0 0 .98-.149 2.531 2.531 0 0 0 .824-.437 2.123 2.123 0 0 0 .567-.713 2.193 2.193 0 0 0 .223-.983 2.399 2.399 0 0 0-.218-1.07 1.958 1.958 0 0 0-.586-.716 2.405 2.405 0 0 0-.873-.392 4.349 4.349 0 0 0-1.046-.13h-1.519zm1.013-3.656h.596a2.26 2.26 0 0 1 .606.08 1.514 1.514 0 0 1 .503.244 1.167 1.167 0 0 1 .34.412 1.28 1.28 0 0 1 .13.587 1.546 1.546 0 0 1-.13.658 1.127 1.127 0 0 1-.347.433 1.41 1.41 0 0 1-.518.238 2.797 2.797 0 0 1-.649.07h-.538zm4.686 3.656h1.88a2.997 2.997 0 0 0 .613-.064 1.735 1.735 0 0 0 .554-.214 1.221 1.221 0 0 0 .402-.39 1.105 1.105 0 0 0 .155-.606 1.188 1.188 0 0 0-.071-.415 1.01 1.01 0 0 0-.204-.34 1.087 1.087 0 0 0-.317-.24 1.297 1.297 0 0 0-.413-.13v-.012a1.203 1.203 0 0 0 .575-.366.962.962 0 0 0 .216-.648 1.081 1.081 0 0 0-.149-.603 1.022 1.022 0 0 0-.389-.354 1.673 1.673 0 0 0-.54-.169 4.463 4.463 0 0 0-.6-.041h-1.712zm1.011-3.734h.687a1.4 1.4 0 0 1 .24.022.748.748 0 0 1 .22.075.432.432 0 0 1 .16.147.418.418 0 0 1 .061.236.47.47 0 0 1-.055.233.433.433 0 0 1-.146.156.62.62 0 0 1-.204.084 1.058 1.058 0 0 1-.23.026h-.745zm0 1.835h.765a1.96 1.96 0 0 1 .266.02 1.015 1.015 0 0 1 .26.07.519.519 0 0 1 .204.152.406.406 0 0 1 .08.26.481.481 0 0 1-.06.253.519.519 0 0 1-.16.168.62.62 0 0 1-.217.09 1.155 1.155 0 0 1-.237.027H21.4z";

const COUNTRY_FLAGS: Record<string, { viewBox: string; paths: ReactNode }> = {
	BR: {
		viewBox: "0 0 513 342",
		paths: (
			<>
				<path fill="#009b3a" d="M0 0h513v342H0z" />
				<path
					fill="#fedf00"
					d="m256.5 19.3 204.9 151.4L256.5 322 50.6 170.7z"
				/>
				<circle fill="#FFF" cx="256.5" cy="171" r="80.4" />
				<path
					fill="#002776"
					d="M215.9 165.7c-13.9 0-27.4 2.1-40.1 6 .6 43.9 36.3 79.3 80.3 79.3 27.2 0 51.3-13.6 65.8-34.3-24.9-31-63.2-51-106-51zM334.9 186c.9-5 1.5-10.1 1.5-15.4 0-44.4-36-80.4-80.4-80.4-33.1 0-61.5 20.1-73.9 48.6 10.9-2.2 22.1-3.4 33.6-3.4 46.8.1 89 19.5 119.2 50.6z"
				/>
			</>
		),
	},
	CA: {
		viewBox: "0 0 513 342",
		paths: (
			<>
				<path fill="#FFF" d="M0 0h513v342H0z" />
				<g fill="red">
					<path d="M0 0h142v342H0zM371 0h142v342H371zM306.5 206l50.4-25.2-25.2-12.6V143l-50.4 25.2 25.2-50.4h-25.2L256.1 80l-25.2 37.8h-25.2l25.2 50.4-50.4-25.2v25.2l-25.2 12.6 50.4 25.2-12.6 25.2h50.4V269h25.2v-37.8h50.4z" />
				</g>
			</>
		),
	},
	CN: {
		viewBox: "0 0 513 342",
		paths: (
			<>
				<path fill="#D80027" d="M0 0h513v342H0z" />
				<g fill="#FFDA44">
					<path d="m226.8 239.2-9.7-15.6-17.9 4.4 11.9-14.1-9.7-15.6 17.1 6.9 11.8-14.1-1.3 18.4 17.1 6.9-17.9 4.4zM290.6 82l-10.1 15.4 11.6 14.3-17.7-4.8-10.1 15.5-1-18.4-17.7-4.8 17.2-6.6-1-18.4 11.6 14.3zM236.2 25.4l-2 18.3 16.8 7.6-18 3.8-2 18.3-9.2-16-17.9 3.8 12.3-13.7-9.2-15.9 16.8 7.5zM292.8 161.8l-14.9 10.9 5.8 17.5-14.9-10.8-14.9 11 5.6-17.6-14.9-10.7 18.4-.1 5.6-17.6 5.8 17.5zM115 46.3l17.3 53.5h56.2l-45.4 32.9 17.3 53.5-45.4-33-45.5 33 17.4-53.5-45.5-32.9h56.3z" />
				</g>
			</>
		),
	},
	FR: {
		viewBox: "0 0 513 342",
		paths: (
			<>
				<path fill="#FFF" d="M0 0h513v342H0z" />
				<path fill="#00318A" d="M0 0h171v342H0z" />
				<path fill="#D80027" d="M342 0h171v342H342z" />
			</>
		),
	},
	GB: {
		viewBox: "0 0 513 342",
		paths: (
			<>
				<g fill="#FFF">
					<path d="M0 0h513v341.3H0V0z" />
					<path d="M311.7 230 513 341.3v-31.5L369.3 230h-57.6zM200.3 111.3 0 0v31.5l143.7 79.8h56.6z" />
				</g>
				<g fill="#012169">
					<path d="M393.8 230 513 295.7V230H393.8zm-82.1 0L513 341.3v-31.5L369.3 230h-57.6zm146.9 111.3-147-81.7v81.7h147zM90.3 230 0 280.2V230h90.3zm110 14.2v97.2H25.5l174.8-97.2zM118.2 111.3 0 45.6v65.7h118.2zm82.1 0L0 0v31.5l143.7 79.8h56.6zM53.4 0l147 81.7V0h-147zM421.7 111.3 513 61.1v50.2h-91.3zm-110-14.2V0h174.9L311.7 97.1z" />
				</g>
				<g fill="#c8102e">
					<path d="M288 0h-64v138.7H0v64h224v138.7h64V202.7h224v-64H288V0z" />
					<path d="M311.7 230 513 341.3v-31.5L369.3 230h-57.6zM143.7 230 0 309.9v31.5L200.3 230h-56.6zM200.3 111.3 0 0v31.5l143.7 79.8h56.6zM368.3 111.3 513 31.5V0L311.7 111.3h56.6z" />
				</g>
			</>
		),
	},
	JP: {
		viewBox: "0 0 513 342",
		paths: (
			<>
				<path fill="#FFF" d="M0 0h512v342H0z" />
				<circle fill="#D80027" cx="256.5" cy="171" r="96" />
			</>
		),
	},
	KR: {
		viewBox: "0 0 513 342",
		paths: (
			<>
				<path fill="#FFF" d="M0 0h513v342H0z" />
				<g stroke="#000" strokeWidth="14.25">
					<path d="M84.6 107.8 132 36.6m-29.7 83 47.4-71.1m-29.6 83 47.4-71.1M345.4 281.7l47.4-71.1m-29.6 82.9 47.4-71.1m-29.6 83 47.4-71.1M132 305.4l-47.4-71.1m65.2 59.2-47.4-71.1m65.2 59.3-47.4-71.1M392.8 131.5l-47.4-71.1m65.2 59.2-47.4-71.1m65.2 59.3L381 36.6" />
				</g>
				<g stroke="#FFF" strokeWidth="12.5">
					<path d="m357.3 238.2 59.3 39.5M117.2 263.9 135 252m222.3-148.2L378 90m17.8-11.9 17.8-11.9" />
				</g>
				<circle fill="#CA163A" cx="256.5" cy="171" r="85.5" />
				<path
					fill="#0E4896"
					d="M185.3 123.6c-13.1 19.6-7.8 46.2 11.9 59.3s46.2 7.8 59.3-11.9 39.6-24.9 59.3-11.9c19.6 13.1 24.9 39.6 11.9 59.3-26.2 39.3-79.3 49.9-118.6 23.7s-49.9-79.3-23.8-118.5z"
				/>
			</>
		),
	},
	TH: {
		viewBox: "0 85.333 512 341.333",
		paths: (
			<>
				<path fill="#FFF" d="M0 85.334h512V426.66H0z" />
				<path fill="#0052B4" d="M0 194.056h512v123.882H0z" />
				<g fill="#D80027">
					<path d="M0 85.334h512v54.522H0zM0 372.143h512v54.522H0z" />
				</g>
			</>
		),
	},
	TW: {
		viewBox: "0 85.333 512 341.333",
		paths: (
			<>
				<path fill="#D80027" d="M0 85.337h512v341.326H0z" />
				<path fill="#0052B4" d="M0 85.337h256V256H0z" />
				<path
					fill="#FFF"
					d="M186.435 170.669 162.558 181.9l12.714 23.125-25.927-4.961-3.286 26.192L128 206.993l-18.06 19.263-3.285-26.192-25.927 4.96 12.714-23.125-23.877-11.23 23.877-11.231-12.714-23.125 25.927 4.96 3.286-26.192L128 134.344l18.06-19.263 3.285 26.192 25.928-4.96-12.715 23.125z"
				/>
				<circle fill="#0052B4" cx="128" cy="170.674" r="29.006" />
				<path
					fill="#FFF"
					d="M128 190.06c-10.692 0-19.391-8.7-19.391-19.391 0-10.692 8.7-19.391 19.391-19.391 10.692 0 19.391 8.7 19.391 19.391 0 10.691-8.699 19.391-19.391 19.391z"
				/>
			</>
		),
	},
	US: {
		viewBox: "0 0 513 342",
		paths: (
			<>
				<path fill="#FFF" d="M0 0h513v342H0z" />
				<g fill="#D80027">
					<path d="M0 0h513v26.3H0zM0 52.6h513v26.3H0zM0 105.2h513v26.3H0zM0 157.8h513v26.3H0zM0 210.5h513v26.3H0zM0 263.1h513v26.3H0zM0 315.7h513V342H0z" />
				</g>
				<path fill="#2E52B2" d="M0 0h256.5v184.1H0z" />
				<g fill="#FFF">
					<path d="m47.8 138.9-4-12.8-4.4 12.8H26.2l10.7 7.7-4 12.8 10.9-7.9 10.6 7.9-4.1-12.8 10.9-7.7zM104.1 138.9l-4.1-12.8-4.2 12.8H82.6l10.7 7.7-4 12.8 10.7-7.9 10.8 7.9-4-12.8 10.7-7.7zM160.6 138.9l-4.3-12.8-4 12.8h-13.5l11 7.7-4.2 12.8 10.7-7.9 11 7.9-4.2-12.8 10.7-7.7zM216.8 138.9l-4-12.8-4.2 12.8h-13.3l10.8 7.7-4 12.8 10.7-7.9 10.8 7.9-4.3-12.8 11-7.7zM100 75.3l-4.2 12.8H82.6L93.3 96l-4 12.6 10.7-7.8 10.8 7.8-4-12.6 10.7-7.9h-13.4zM43.8 75.3l-4.4 12.8H26.2L36.9 96l-4 12.6 10.9-7.8 10.6 7.8L50.3 96l10.9-7.9H47.8zM156.3 75.3l-4 12.8h-13.5l11 7.9-4.2 12.6 10.7-7.8 11 7.8-4.2-12.6 10.7-7.9h-13.2zM212.8 75.3l-4.2 12.8h-13.3l10.8 7.9-4 12.6 10.7-7.8 10.8 7.8-4.3-12.6 11-7.9h-13.5zM43.8 24.7l-4.4 12.6H26.2l10.7 7.9-4 12.7L43.8 50l10.6 7.9-4.1-12.7 10.9-7.9H47.8zM100 24.7l-4.2 12.6H82.6l10.7 7.9-4 12.7L100 50l10.8 7.9-4-12.7 10.7-7.9h-13.4zM156.3 24.7l-4 12.6h-13.5l11 7.9-4.2 12.7 10.7-7.9 11 7.9-4.2-12.7 10.7-7.9h-13.2zM212.8 24.7l-4.2 12.6h-13.3l10.8 7.9-4 12.7 10.7-7.9 10.8 7.9-4.3-12.7 11-7.9h-13.5z" />
				</g>
			</>
		),
	},
};

const COUNTRY_NAME_KEYS: Record<string, TranslationKey> = {
	BR: "infoPage.country.BR",
	CA: "infoPage.country.CA",
	CN: "infoPage.country.CN",
	FR: "infoPage.country.FR",
	GB: "infoPage.country.GB",
	JP: "infoPage.country.JP",
	KR: "infoPage.country.KR",
	TH: "infoPage.country.TH",
	TW: "infoPage.country.TW",
	US: "infoPage.country.US",
};

export function AboutAnime({
	anime,
	onSelectStudio,
}: {
	anime: InfoAnime;
	onSelectStudio?: (studio: SelectedStudioSeed) => void;
}) {
	const { t, locale, translateAnimeFormat, translateAnimeStatus } = useI18n();
	const headingId = useId();
	const [hoveredStudio, setHoveredStudio] =
		useState<HoveredAniListEntity | null>(null);

	useEffect(() => {
		const clearHover = () => setHoveredStudio(null);
		window.addEventListener("scroll", clearHover, true);
		return () => window.removeEventListener("scroll", clearHover, true);
	}, []);
	const seasonLabel = formatLocalizedAnimeSeason(
		anime.season || anime.seasonLabel,
		anime.year,
		locale,
	);
	const countryCode = resolveCountryCode(anime.countryOfOrigin);
	const countryName = resolveCountryName(
		countryCode,
		anime.countryOfOrigin,
		t,
		locale,
	);
	const studios = resolveStudios(anime);
	const externalLinks = resolveExternalLinks(anime);
	const duration = formatDuration(anime.duration, t);
	const sourceLabel = formatSourceMaterial(anime.source, t);
	const displayGenres = formatInformativeGenres(anime.genres, locale);
	const rawStatus = knownValue(anime.status);
	const statusDisplay = rawStatus
		? translateAnimeStatus(rawStatus)
		: knownValue(anime.statusLabel);
	const rawFormat = knownValue(anime.format);
	const formatDisplay = rawFormat
		? translateAnimeFormat(rawFormat)
		: knownValue(anime.formatLabel);
	const titleVariants = [
		{
			id: "native",
			label: t("infoPage.about.titleNative"),
			value: knownValue(anime.titles?.native || anime.nativeTitle),
			lang: "ja",
		},
		{
			id: "romaji",
			label: t("infoPage.about.titleRomaji"),
			value: knownValue(anime.titles?.romaji || anime.romajiTitle),
		},
		{
			id: "english",
			label: t("infoPage.about.titleEnglish"),
			value: knownValue(anime.titles?.english),
			lang: "en",
		},
	];

	return (
		<section
			className="border-t border-border/20 pt-12"
			aria-labelledby={headingId}
		>
			<div className="mx-auto w-full max-w-5xl space-y-8">
				<h4
					id={headingId}
					className="text-center text-2xl font-semibold text-foreground"
				>
					{t("infoPage.about.heading")}
				</h4>

				<dl className="border-y border-white/10">
					<AboutWideRow icon={Languages} label={t("infoPage.about.titles")}>
						<div className="grid gap-x-8 gap-y-5 sm:grid-cols-3">
							{titleVariants.map((title) => (
								<TitleIdentity
									key={title.id}
									label={title.label}
									value={title.value}
									lang={title.lang}
								/>
							))}
						</div>
					</AboutWideRow>

					<AboutWideRow icon={Building2} label={t("infoPage.about.studios")}>
						{studios.length > 0 ? (
							<div className="flex flex-wrap items-center gap-x-6 gap-y-3">
								{studios.map((studio, index) => (
									<StudioIdentity
										key={`${studio.id || studio.name}-${index}`}
										studio={studio}
										onHoverStart={(el) => {
											if (!studio.id || studio.id <= 0) return;
											setHoveredStudio({
												entity: {
													kind: "studio",
													id: studio.id,
													label: studio.name,
													image: studio.logo,
												},
												rect: el.getBoundingClientRect(),
											});
										}}
										onHoverEnd={() => setHoveredStudio(null)}
										onSelect={
											studio.id && studio.id > 0 && onSelectStudio
												? () => {
														setHoveredStudio(null);
														onSelectStudio({
															id: studio.id!,
															name: studio.name,
															logo: studio.logo,
														});
													}
												: undefined
										}
									/>
								))}
							</div>
						) : (
							<UnknownValue />
						)}
					</AboutWideRow>

					<div className="grid sm:grid-cols-2">
						<AboutFact
							icon={Activity}
							label={t("infoPage.about.status")}
							value={statusDisplay}
							className="sm:border-r"
						/>
						<AboutFact
							icon={Film}
							label={t("infoPage.about.format")}
							value={formatDisplay}
						/>
						<AboutFact
							icon={CalendarDays}
							label={t("infoPage.about.release")}
							value={seasonLabel || undefined}
							className="sm:border-r"
						/>
						<AboutFact
							icon={Clock3}
							label={t("infoPage.about.duration")}
							value={duration}
						/>
						<AboutFact
							icon={BookOpen}
							label={t("infoPage.about.source")}
							className="sm:border-r"
						>
							{sourceLabel ? (
								anime.sourceUrl ? (
									<a
										href={anime.sourceUrl}
										target="_blank"
										rel="noreferrer"
										title={
											anime.sourceTitle
												? t("infoPage.about.sourceOnAnilist", {
														title: anime.sourceTitle,
													})
												: t("infoPage.about.openSourceOnAnilist")
										}
										className="group inline-flex items-center gap-1.5 text-sm font-medium text-foreground underline-offset-4 transition-colors hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
									>
										<span>{sourceLabel}</span>
										<ExternalLink
											className="size-3.5 text-white/45 transition-colors group-hover:text-white/85"
											aria-hidden="true"
										/>
									</a>
								) : (
									sourceLabel
								)
							) : (
								<UnknownValue />
							)}
						</AboutFact>
						<AboutFact icon={Globe2} label={t("infoPage.about.country")}>
							{countryName ? (
								<span className="inline-flex items-center gap-2.5">
									<CountryFlag code={countryCode} label={countryName} />
									{countryName}
								</span>
							) : (
								<UnknownValue />
							)}
						</AboutFact>
					</div>

					<AboutWideRow icon={Shapes} label={t("infoPage.about.genres")}>
						{displayGenres.length > 0 ? (
							<span className="text-sm leading-6 text-foreground">
								{displayGenres.join(" · ")}
							</span>
						) : (
							<UnknownValue />
						)}
					</AboutWideRow>

					{externalLinks.length > 0 && (
						<AboutWideRow
							icon={ExternalLink}
							label={t("infoPage.about.links")}
							last
						>
							<div className="flex flex-wrap items-center gap-x-6 gap-y-3">
								{externalLinks.map((link) => (
									<a
										key={link.label}
										href={link.url}
										target="_blank"
										rel="noreferrer"
										className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-white/70 underline-offset-4 transition-colors hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
									>
										<BrandIcon path={link.iconPath} />
										{link.label}
									</a>
								))}
							</div>
						</AboutWideRow>
					)}
				</dl>
			</div>
			<AniListEntityHoverPortal hovered={hoveredStudio} />
		</section>
	);
}

function TitleIdentity({
	label,
	lang,
	value,
}: {
	label: string;
	lang?: string;
	value?: string;
}) {
	return (
		<div className="min-w-0 space-y-1.5">
			<span className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-white/40">
				{label}
			</span>
			<span
				className="block break-words text-sm font-medium leading-6 text-foreground"
				lang={lang}
			>
				{value || <UnknownValue />}
			</span>
		</div>
	);
}

function AboutFact({
	children,
	className,
	icon: Icon,
	label,
	value,
}: {
	children?: React.ReactNode;
	className?: string;
	icon: LucideIcon;
	label: string;
	value?: string;
}) {
	return (
		<div
			className={`flex min-h-20 gap-4 border-b border-white/10 px-3 py-5 sm:px-6 ${className || ""}`}
		>
			<Icon
				className="mt-0.5 size-5 shrink-0 text-white/45"
				strokeWidth={1.6}
			/>
			<div className="min-w-0 space-y-1.5">
				<dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/45">
					{label}
				</dt>
				<dd className="text-sm font-medium leading-6 text-foreground">
					{children || (value ? value : <UnknownValue />)}
				</dd>
			</div>
		</div>
	);
}

function AboutWideRow({
	children,
	icon: Icon,
	label,
	last = false,
}: {
	children: React.ReactNode;
	icon: LucideIcon;
	label: string;
	last?: boolean;
}) {
	return (
		<div
			className={`grid gap-4 px-3 py-6 sm:grid-cols-[10rem_minmax(0,1fr)] sm:px-6 ${last ? "" : "border-b border-white/10"}`}
		>
			<dt className="flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/45">
				<Icon className="size-5 shrink-0" strokeWidth={1.6} />
				{label}
			</dt>
			<dd className="min-w-0 sm:self-center">{children}</dd>
		</div>
	);
}

function StudioIdentity({
	studio,
	onHoverStart,
	onHoverEnd,
	onSelect,
}: {
	studio: UnifiedStudio;
	onHoverStart?: (el: HTMLElement) => void;
	onHoverEnd?: () => void;
	onSelect?: () => void;
}) {
	const content = (
		<>
			{studio.logo && (
				<OptimizedImage
					src={studio.logo}
					alt=""
					variant="logo"
					className="h-7 w-11 shrink-0 bg-transparent"
					imgClassName="object-contain object-center"
					placeholder="none"
				/>
			)}
			<span>{studio.name}</span>
		</>
	);

	if (studio.id && studio.id > 0) {
		return (
			<button
				type="button"
				onMouseEnter={(e) => onHoverStart?.(e.currentTarget)}
				onMouseLeave={() => onHoverEnd?.()}
				onFocus={(e) => {
					if (e.currentTarget.matches?.(":focus-visible")) {
						onHoverStart?.(e.currentTarget);
					}
				}}
				onBlur={() => onHoverEnd?.()}
				onClick={(e) => {
					e.currentTarget.blur();
					onSelect?.();
				}}
				className="-mx-2 inline-flex min-h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2 text-sm font-semibold text-foreground transition-colors duration-150 hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/50"
			>
				{content}
			</button>
		);
	}

	return (
		<span className="inline-flex min-h-9 items-center gap-2.5 text-sm font-semibold text-foreground">
			{content}
		</span>
	);
}

function CountryFlag({ code, label }: { code?: string; label: string }) {
	const flag = code
		? COUNTRY_FLAGS[code as keyof typeof COUNTRY_FLAGS]
		: undefined;
	if (!flag) {
		return <Globe2 className="size-4 text-white/45" aria-hidden="true" />;
	}

	return (
		<span
			className="inline-flex h-4 w-6 overflow-hidden rounded-[2px]"
			title={label}
		>
			<svg viewBox={flag.viewBox} className="size-full" aria-hidden="true">
				{flag.paths}
			</svg>
		</span>
	);
}

function BrandIcon({ path }: { path: string }) {
	return (
		<svg viewBox="0 0 24 24" className="size-4 fill-current" aria-hidden="true">
			<path d={path} />
		</svg>
	);
}

function UnknownValue() {
	const { t } = useI18n();
	return (
		<span className="text-muted-foreground">
			{t("infoPage.about.notInformed")}
		</span>
	);
}

function resolveStudios(anime: InfoAnime): UnifiedStudio[] {
	if (anime.studioDetails.length > 0) {
		return [...anime.studioDetails].sort(
			(left, right) =>
				Number(Boolean(right.isMain)) - Number(Boolean(left.isMain)),
		);
	}
	return anime.studios.map((name) => ({ name }));
}

function resolveCountryCode(country?: string) {
	if (!country) return undefined;
	const normalized = country
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/gu, "")
		.trim()
		.toUpperCase();
	if (normalized.length === 2) return normalized;

	const aliases: Record<string, string> = {
		BRAZIL: "BR",
		BRASIL: "BR",
		CANADA: "CA",
		CHINA: "CN",
		FRANCE: "FR",
		FRANCA: "FR",
		JAPAN: "JP",
		JAPAO: "JP",
		KOREA: "KR",
		"SOUTH KOREA": "KR",
		"COREIA DO SUL": "KR",
		TAIWAN: "TW",
		THAILAND: "TH",
		TAILANDIA: "TH",
		"UNITED KINGDOM": "GB",
		"REINO UNIDO": "GB",
		"UNITED STATES": "US",
		"ESTADOS UNIDOS": "US",
	};
	return aliases[normalized];
}

function resolveCountryName(
	code: string | undefined,
	raw: string | undefined,
	translate: (key: TranslationKey) => string,
	locale: UiLocale,
) {
	if (!code) return raw;
	const key = COUNTRY_NAME_KEYS[code];
	if (key) return translate(key);
	try {
		const displayNames = new Intl.DisplayNames([locale], { type: "region" });
		const localized = displayNames.of(code);
		if (localized) return localized;
	} catch {
		// Ignore unsupported Intl.DisplayNames environments.
	}
	return raw || code;
}

function knownValue(value?: string) {
	const normalized = value?.trim();
	if (!normalized || normalized === "?" || /^unknown$/iu.test(normalized)) {
		return undefined;
	}
	return normalized;
}

function formatDuration(
	value: string | undefined,
	translate: (
		key: TranslationKey,
		vars?: Record<string, string | number>,
	) => string,
) {
	const duration = knownValue(value);
	if (!duration) return undefined;
	return /^\d+$/u.test(duration)
		? translate("infoPage.durationMinutes", { minutes: duration })
		: duration;
}

const SOURCE_LABEL_KEYS: Record<string, TranslationKey> = {
	MANGA: "infoPage.sourceMaterial.manga",
	LIGHT_NOVEL: "infoPage.sourceMaterial.lightNovel",
	VISUAL_NOVEL: "infoPage.sourceMaterial.visualNovel",
	WEB_NOVEL: "infoPage.sourceMaterial.webNovel",
	NOVEL: "infoPage.sourceMaterial.novel",
	VIDEO_GAME: "infoPage.sourceMaterial.videoGame",
	GAME: "infoPage.sourceMaterial.videoGame",
	ORIGINAL: "infoPage.sourceMaterial.original",
	DOUJINSHI: "infoPage.sourceMaterial.doujinshi",
	ANIME: "infoPage.sourceMaterial.anime",
	LIVE_ACTION: "infoPage.sourceMaterial.liveAction",
	COMIC: "infoPage.sourceMaterial.comic",
	MULTIMEDIA_PROJECT: "infoPage.sourceMaterial.multimediaProject",
	PICTURE_BOOK: "infoPage.sourceMaterial.pictureBook",
	OTHER: "infoPage.sourceMaterial.other",
};

function formatSourceMaterial(
	value: string | undefined,
	translate: (key: TranslationKey) => string,
) {
	const cleaned = knownValue(value);
	if (!cleaned) return undefined;
	const key = cleaned.toUpperCase().replace(/[\s-]+/g, "_");
	const translationKey = SOURCE_LABEL_KEYS[key];
	return translationKey ? translate(translationKey) : cleaned;
}

function resolveExternalLinks(anime: InfoAnime) {
	const links: Array<{ iconPath: string; label: string; url: string }> = [];
	const anilistId = Number(anime.ids?.anilist || 0);
	if (anilistId > 0) {
		links.push({
			iconPath: ANILIST_ICON_PATH,
			label: "AniList",
			url: anime.externalUrl?.includes("anilist.co/anime/")
				? anime.externalUrl
				: `https://anilist.co/anime/${anilistId}`,
		});
	}

	const tmdbId = anime.ids?.tmdb?.trim();
	if (tmdbId) {
		const normalizedTmdbId = tmdbId.replace(/^themoviedb:/iu, "");
		const typedTmdbId = /^(?:tv|movie)\/\d+$/iu.test(normalizedTmdbId)
			? normalizedTmdbId
			: /^\d+$/u.test(normalizedTmdbId)
				? `${anime.format.toUpperCase().includes("MOVIE") ? "movie" : "tv"}/${normalizedTmdbId}`
				: undefined;
		if (typedTmdbId) {
			links.push({
				iconPath: TMDB_ICON_PATH,
				label: "TMDB",
				url: `https://www.themoviedb.org/${typedTmdbId}`,
			});
		}
	}

	if (anime.ids?.mal) {
		links.push({
			iconPath: MAL_ICON_PATH,
			label: "MyAnimeList",
			url: `https://myanimelist.net/anime/${anime.ids.mal}`,
		});
	}
	if (anime.ids?.kitsu) {
		links.push({
			iconPath: KITSU_ICON_PATH,
			label: "Kitsu",
			url: `https://kitsu.app/anime/${anime.ids.kitsu}`,
		});
	}

	return links;
}
