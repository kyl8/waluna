import { Globe } from "lucide-react";
import { cn } from "@/lib/utils";

interface CountryFlagProps {
	code?: string | null;
	className?: string;
}

/**
 * Crisp vector SVG country flags (zero Unicode emojis, works identically on Windows/macOS/Linux).
 * Automatically supports community translation PRs across major ISO-3166-1 alpha-2 codes,
 * with a clean monochrome fallback badge for any unmapped code.
 */
export function CountryFlag({ code, className }: CountryFlagProps) {
	const iso = (code || "").trim().toUpperCase();
	const cls = cn(
		"inline-block h-[14px] w-[20px] shrink-0 overflow-hidden rounded-[3px] ring-1 ring-white/15",
		className,
	);

	switch (iso) {
		case "BR":
			return (
				<svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
					<rect width="24" height="16" fill="#009B3A" />
					<polygon points="12,2.2 21.5,8 12,13.8 2.5,8" fill="#FEDF00" />
					<circle cx="12" cy="8" r="3.4" fill="#002776" />
					<path
						d="M8.8 7.5c2.2-.8 4.6-.5 6.4.8"
						fill="none"
						stroke="#FFFFFF"
						strokeWidth="0.9"
						strokeLinecap="round"
					/>
				</svg>
			);
		case "US":
			return (
				<svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
					<rect width="24" height="16" fill="#B22234" />
					<rect y="2.46" width="24" height="1.23" fill="#FFFFFF" />
					<rect y="4.92" width="24" height="1.23" fill="#FFFFFF" />
					<rect y="7.38" width="24" height="1.23" fill="#FFFFFF" />
					<rect y="9.84" width="24" height="1.23" fill="#FFFFFF" />
					<rect y="12.3" width="24" height="1.23" fill="#FFFFFF" />
					<rect y="14.77" width="24" height="1.23" fill="#FFFFFF" />
					<rect width="10.5" height="8.6" fill="#3C3B6E" />
					<g fill="#FFFFFF">
						<circle cx="2" cy="2" r="0.65" />
						<circle cx="5.2" cy="2" r="0.65" />
						<circle cx="8.4" cy="2" r="0.65" />
						<circle cx="3.6" cy="4.3" r="0.65" />
						<circle cx="6.8" cy="4.3" r="0.65" />
						<circle cx="2" cy="6.6" r="0.65" />
						<circle cx="5.2" cy="6.6" r="0.65" />
						<circle cx="8.4" cy="6.6" r="0.65" />
					</g>
				</svg>
			);
		case "GB":
		case "UK":
			return (
				<svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
					<rect width="24" height="16" fill="#012169" />
					<path d="M0 0L24 16M24 0L0 16" stroke="#FFFFFF" strokeWidth="3" />
					<path d="M0 0L24 16M24 0L0 16" stroke="#C8102E" strokeWidth="1.4" />
					<path d="M12 0V16M0 8H24" stroke="#FFFFFF" strokeWidth="4.4" />
					<path d="M12 0V16M0 8H24" stroke="#C8102E" strokeWidth="2.4" />
				</svg>
			);
		case "PT":
			return (
				<svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
					<rect width="24" height="16" fill="#FF0000" />
					<rect width="9.6" height="16" fill="#006600" />
					<circle cx="9.6" cy="8" r="2.8" fill="#FFCC00" />
					<circle cx="9.6" cy="8" r="1.6" fill="#FF0000" />
				</svg>
			);
		case "ES":
			return (
				<svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
					<rect width="24" height="16" fill="#AA151B" />
					<rect y="4" width="24" height="8" fill="#F1BF00" />
					<rect x="6" y="6" width="2.8" height="4" rx="0.5" fill="#AA151B" />
				</svg>
			);
		case "MX":
			return (
				<svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
					<rect width="8" height="16" fill="#006847" />
					<rect x="8" width="8" height="16" fill="#FFFFFF" />
					<rect x="16" width="8" height="16" fill="#CE1126" />
					<circle cx="12" cy="8" r="1.8" fill="#8C5A2B" />
				</svg>
			);
		case "AR":
			return (
				<svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
					<rect width="24" height="16" fill="#75AADB" />
					<rect y="5.33" width="24" height="5.34" fill="#FFFFFF" />
					<circle cx="12" cy="8" r="1.6" fill="#F6B40E" />
				</svg>
			);
		case "JP":
			return (
				<svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
					<rect width="24" height="16" fill="#FFFFFF" />
					<circle cx="12" cy="8" r="4.4" fill="#BC002D" />
				</svg>
			);
		case "KR":
			return (
				<svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
					<rect width="24" height="16" fill="#FFFFFF" />
					<path d="M12 4.4a3.6 3.6 0 0 1 0 7.2 1.8 1.8 0 0 1 0-3.6 1.8 1.8 0 0 0 0-3.6z" fill="#CD2E3A" />
					<path d="M12 11.6a3.6 3.6 0 0 1 0-7.2 1.8 1.8 0 0 1 0 3.6 1.8 1.8 0 0 0 0 3.6z" fill="#0047A0" />
				</svg>
			);
		case "FR":
			return (
				<svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
					<rect width="8" height="16" fill="#002395" />
					<rect x="8" width="8" height="16" fill="#FFFFFF" />
					<rect x="16" width="8" height="16" fill="#ED2939" />
				</svg>
			);
		case "DE":
			return (
				<svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
					<rect width="24" height="5.34" fill="#000000" />
					<rect y="5.33" width="24" height="5.34" fill="#DD0000" />
					<rect y="10.66" width="24" height="5.34" fill="#FFCE00" />
				</svg>
			);
		case "IT":
			return (
				<svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
					<rect width="8" height="16" fill="#009246" />
					<rect x="8" width="8" height="16" fill="#FFFFFF" />
					<rect x="16" width="8" height="16" fill="#CE2B37" />
				</svg>
			);
		case "RU":
			return (
				<svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
					<rect width="24" height="5.34" fill="#FFFFFF" />
					<rect y="5.33" width="24" height="5.34" fill="#0039A6" />
					<rect y="10.66" width="24" height="5.34" fill="#D52B1E" />
				</svg>
			);
		case "UA":
			return (
				<svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
					<rect width="24" height="8" fill="#0057B7" />
					<rect y="8" width="24" height="8" fill="#FFD700" />
				</svg>
			);
		case "PL":
			return (
				<svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
					<rect width="24" height="8" fill="#FFFFFF" />
					<rect y="8" width="24" height="8" fill="#DC143C" />
				</svg>
			);
		case "NL":
			return (
				<svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
					<rect width="24" height="5.34" fill="#AE1C28" />
					<rect y="5.33" width="24" height="5.34" fill="#FFFFFF" />
					<rect y="10.66" width="24" height="5.34" fill="#21468B" />
				</svg>
			);
		case "TR":
			return (
				<svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
					<rect width="24" height="16" fill="#E30A17" />
					<circle cx="10" cy="8" r="3.8" fill="#FFFFFF" />
					<circle cx="11.2" cy="8" r="3" fill="#E30A17" />
					<circle cx="14.6" cy="8" r="1.2" fill="#FFFFFF" />
				</svg>
			);
		case "ID":
			return (
				<svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
					<rect width="24" height="8" fill="#CE1126" />
					<rect y="8" width="24" height="8" fill="#FFFFFF" />
				</svg>
			);
		case "VN":
			return (
				<svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
					<rect width="24" height="16" fill="#DA251D" />
					<polygon
						points="12,3.6 13.1,6.9 16.6,6.9 13.8,9 14.8,12.3 12,10.3 9.2,12.3 10.2,9 7.4,6.9 10.9,6.9"
						fill="#FFFF00"
					/>
				</svg>
			);
		case "CN":
			return (
				<svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
					<rect width="24" height="16" fill="#DE2910" />
					<polygon
						points="5.2,2.6 5.9,4.7 8.1,4.7 6.3,6 7,8.1 5.2,6.8 3.4,8.1 4.1,6 2.3,4.7 4.5,4.7"
						fill="#FFDE00"
					/>
				</svg>
			);
		case "TW":
			return (
				<svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
					<rect width="24" height="16" fill="#FE0000" />
					<rect width="12" height="8" fill="#000095" />
					<circle cx="6" cy="4" r="2" fill="#FFFFFF" />
				</svg>
			);
		default:
			return (
				<span
					aria-hidden="true"
					className={cn(
						"inline-flex h-[14px] w-[20px] shrink-0 items-center justify-center rounded-[3px] bg-white/[0.08] text-[8px] font-bold uppercase text-zinc-300 ring-1 ring-white/15",
						className,
					)}
				>
					{iso.length === 2 ? iso : <Globe className="size-2.5" />}
				</span>
			);
	}
}
