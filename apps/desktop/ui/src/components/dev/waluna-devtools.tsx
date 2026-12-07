import { TanStackDevtools } from "@tanstack/react-devtools";
import { ReactQueryDevtoolsPanel } from "@tanstack/react-query-devtools";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";

export default function WalunaDevtools() {
	return (
		<TanStackDevtools
			config={{
				position: "bottom-right",
				defaultOpen: false,
				hideUntilHover: false,
			}}
			plugins={[
				{
					name: "Router",
					render: <TanStackRouterDevtoolsPanel />,
				},
				{
					name: "Query",
					render: <ReactQueryDevtoolsPanel />,
				},
			]}
		/>
	);
}
