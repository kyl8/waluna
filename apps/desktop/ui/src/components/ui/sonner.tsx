import { Toaster as Sonner } from "sonner";
import { useTheme } from "@/components/theme-provider";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
	const { theme = "system" } = useTheme();

	return (
		<Sonner
			theme={theme as ToasterProps["theme"]}
			className="toaster group"
			position="top-right"
			expand={false}
			visibleToasts={4}
			gap={8}
			offset={{ top: "2.75rem", right: "1rem" }}
			mobileOffset={{ top: "0.75rem", right: "0.75rem" }}
			toastOptions={{
				duration: 3400,
				classNames: {
					toast:
						"group toast group-[.toaster]:bg-zinc-950/95 group-[.toaster]:text-zinc-100 group-[.toaster]:border-0 group-[.toaster]:shadow-[0_14px_36px_rgba(0,0,0,0.78)] group-[.toaster]:rounded-xl group-[.toaster]:px-3.5 group-[.toaster]:py-2.5 group-[.toaster]:text-xs",
					title:
						"group-[.toast]:font-semibold group-[.toast]:text-zinc-100 group-[.toast]:text-xs",
					description:
						"group-[.toast]:text-zinc-400 group-[.toast]:text-[11.5px]",
					actionButton:
						"group-[.toast]:bg-zinc-300 group-[.toast]:text-zinc-950 font-semibold font-sans group-[.toast]:rounded-lg group-[.toast]:text-xs group-[.toast]:px-2.5 group-[.toast]:py-1",
					cancelButton:
						"group-[.toast]:bg-zinc-900 group-[.toast]:text-zinc-400 font-sans group-[.toast]:rounded-lg",
					closeButton:
						"group-[.toast]:bg-zinc-900 group-[.toast]:text-zinc-400 group-[.toast]:hover:text-zinc-100 group-[.toast]:border-0 !top-2 !right-2 h-5 w-5 group-[.toast]:rounded-full",
				},
			}}
			{...props}
		/>
	);
};

export { Toaster };
