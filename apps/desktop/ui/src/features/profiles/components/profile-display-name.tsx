import { useProfileCustomizationsEnabled } from "@/hooks/useProfileCustomizations";
import { cn } from "@/lib/utils";
import type { ProfileCosmetics } from "@/server/profiles";
import {
	getNameStylePresentation,
	getOwnerBadgePresentation,
	getTitleStylePresentation,
} from "../constants/profile-cosmetics";

interface ProfileDisplayNameProps {
	name: string;
	cosmetics?: ProfileCosmetics | null;
	className?: string;
}

export function ProfileDisplayName({
	name,
	cosmetics,
	className,
}: ProfileDisplayNameProps) {
	const customizationsEnabled = useProfileCustomizationsEnabled();
	if (!customizationsEnabled) {
		return <span className={cn("text-zinc-50", className)}>{name}</span>;
	}
	const presentation = getNameStylePresentation(cosmetics);
	return (
		<span
			className={cn(presentation.className, className)}
			style={presentation.style}
		>
			{name}
		</span>
	);
}

interface ProfileStyledTitleProps {
	title: string;
	cosmetics?: ProfileCosmetics | null;
	className?: string;
}

export function ProfileStyledTitle({
	title,
	cosmetics,
	className,
}: ProfileStyledTitleProps) {
	const customizationsEnabled = useProfileCustomizationsEnabled();
	if (!customizationsEnabled) {
		return <span className={cn("text-zinc-300", className)}>{title}</span>;
	}
	const presentation = getTitleStylePresentation(cosmetics);
	return (
		<span
			className={cn(
				presentation.className || "text-zinc-300",
				className,
			)}
			style={presentation.style}
		>
			{title}
		</span>
	);
}

interface ProfileOwnerBadgeProps {
	label: string;
	cosmetics?: ProfileCosmetics | null;
	className?: string;
}

export function ProfileOwnerBadge({
	label,
	cosmetics,
	className,
}: ProfileOwnerBadgeProps) {
	const customizationsEnabled = useProfileCustomizationsEnabled();
	if (!customizationsEnabled) return null;
	const presentation = getOwnerBadgePresentation(cosmetics);
	const dotColor = cosmetics?.customBadgeColor || "#e4e4e7";
	return (
		<span
			className={cn(
				"inline-flex h-6 items-center gap-1.5 rounded-full bg-white/[0.055] px-2.5 text-[11px] font-medium ring-1 ring-white/[0.08]",
				className,
			)}
		>
			<span
				aria-hidden="true"
				className="size-1.5 shrink-0 rounded-full"
				style={{ backgroundColor: dotColor }}
			/>
			<span
				className={cn(presentation.className || "text-zinc-200")}
				style={presentation.style}
			>
				{label}
			</span>
		</span>
	);
}
