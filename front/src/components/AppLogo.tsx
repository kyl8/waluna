type AppLogoProps = {
	className?: string;
};

export function AppLogo({ className = "" }: AppLogoProps) {
	return (
		<img
			src="/lain.png"
			alt="Waluna"
			className={`h-6 w-6 rounded-md object-cover ${className}`.trim()}
			draggable={false}
		/>
	);
}
