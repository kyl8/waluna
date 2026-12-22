import { createFileRoute } from "@tanstack/react-router";

// Rendered persistently by KeepAliveTabs in __root.tsx for zero-remount tab switching.
export const Route = createFileRoute("/")({ component: Index });

function Index() {
	return null;
}

export default Index;
