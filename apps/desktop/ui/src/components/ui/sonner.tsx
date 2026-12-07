import { Toaster as Sonner } from "sonner";
import { useTheme } from "@/components/theme-provider";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
	const { theme = "system" } = useTheme();

	return (
		<Sonner
			theme={theme as ToasterProps["theme"]}
			className="toaster group"
			position="bottom-right"
			expand={false}
			closeButton={true}
			gap={8}
			toastOptions={{
				duration: 3000,
				classNames: {
					toast:
						"group toast group-[.toaster]:bg-card/95 group-[.toaster]:backdrop-blur-xl group-[.toaster]:text-foreground group-[.toaster]:border-border/50 shadow-2xl shadow-black/20 rounded-xl group-[.toaster]:text-sm",
					title:
						"group-[.toast]:font-bold group-[.toast]:text-foreground group-[.toast]:text-[13px]",
					description:
						"group-[.toast]:text-muted-foreground group-[.toast]:text-xs",
					actionButton:
						"group-[.toast]:bg-foreground group-[.toast]:text-background font-bold font-sans group-[.toast]:rounded-lg group-[.toast]:text-xs group-[.toast]:px-3 group-[.toast]:py-1.5",
					cancelButton:
						"group-[.toast]:bg-muted group-[.toast]:text-muted-foreground font-sans group-[.toast]:rounded-lg",
					closeButton:
						"group-[.toast]:bg-muted/80 group-[.toast]:text-foreground/60 group-[.toast]:hover:text-foreground group-[.toast]:hover:bg-muted group-[.toast]:border-border/30 !top-1.5 !right-1.5 h-5 w-5 group-[.toast]:rounded-full",
					success: "group-[.toaster]:border-foreground/10",
					error: "group-[.toaster]:border-destructive/30",
					info: "group-[.toaster]:border-foreground/10",
				},
			}}
			{...props}
		/>
	);
};

export { Toaster };
