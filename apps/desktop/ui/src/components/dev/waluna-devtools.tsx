import { TanStackDevtools } from "@tanstack/react-devtools";
import { ReactQueryDevtoolsPanel } from "@tanstack/react-query-devtools";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import { useI18n } from "@/lib/i18n";

export default function WalunaDevtools() {
	const { t } = useI18n();
	return (
		<TanStackDevtools
			config={{
				position: "bottom-right",
				defaultOpen: false,
				hideUntilHover: false,
			}}
			plugins={[
				{
					name: t("dev.devtools.router"),
					render: <TanStackRouterDevtoolsPanel />,
				},
				{
					name: t("dev.devtools.query"),
					render: <ReactQueryDevtoolsPanel />,
				},
			]}
		/>
	);
}
