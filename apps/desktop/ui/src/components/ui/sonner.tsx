import {
	AlertTriangle,
	Check,
	Info,
	Loader2,
	X,
} from "lucide-react";
import { Toaster as Sonner } from "sonner";
import { useTheme } from "@/components/theme-provider";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
	const { theme = "system" } = useTheme();

	return (
		<Sonner
			theme={theme as ToasterProps["theme"]}
			className="waluna-toaster toaster group"
			position="top-right"
			expand={false}
			visibleToasts={4}
			gap={8}
			offset={{ top: "2.75rem", right: "1rem" }}
			mobileOffset={{ top: "0.75rem", right: "0.75rem" }}
			icons={{
				success: (
					<span className="waluna-toast-badge is-success" aria-hidden="true">
						<Check className="size-3.5 stroke-[2.5]" />
					</span>
				),
				error: (
					<span className="waluna-toast-badge is-error" aria-hidden="true">
						<X className="size-3.5 stroke-[2.5]" />
					</span>
				),
				info: (
					<span className="waluna-toast-badge is-info" aria-hidden="true">
						<Info className="size-3.5 stroke-[2.2]" />
					</span>
				),
				warning: (
					<span className="waluna-toast-badge is-warning" aria-hidden="true">
						<AlertTriangle className="size-3.5 stroke-[2.2]" />
					</span>
				),
				loading: (
					<span className="waluna-toast-badge is-loading" aria-hidden="true">
						<Loader2 className="size-3.5 animate-spin stroke-[2.2]" />
					</span>
				),
			}}
			toastOptions={{
				duration: 3400,
				classNames: {
					toast: "waluna-sonner-toast group toast",
					content: "waluna-sonner-content",
					title: "waluna-sonner-title",
					description: "waluna-sonner-description",
					icon: "waluna-sonner-icon",
					actionButton: "waluna-sonner-action",
					cancelButton: "waluna-sonner-cancel",
					closeButton: "waluna-sonner-close",
				},
			}}
			{...props}
		/>
	);
};

export { Toaster };
