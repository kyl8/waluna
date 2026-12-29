import { Component, type ErrorInfo, type ReactNode } from "react";
import { t } from "@/lib/i18n";

interface SectionErrorBoundaryProps {
	children: ReactNode;
	label?: string;
}

interface SectionErrorBoundaryState {
	failed: boolean;
}

export class SectionErrorBoundary extends Component<
	SectionErrorBoundaryProps,
	SectionErrorBoundaryState
> {
	state: SectionErrorBoundaryState = { failed: false };

	static getDerivedStateFromError(): SectionErrorBoundaryState {
		return { failed: true };
	}

	componentDidCatch(error: Error, info: ErrorInfo) {
		if (import.meta.env.DEV) {
			console.error("[section] render failed", error, info.componentStack);
		}
	}

	render() {
		if (!this.state.failed) return this.props.children;
		return (
			<div
				role="alert"
				className="flex min-h-24 items-center justify-between gap-4 border-y border-zinc-900 py-5 text-sm text-zinc-500"
			>
				<span>
					{this.props.label || t("layout.sectionError.fallback")}
				</span>
				<button
					type="button"
					onClick={() => this.setState({ failed: false })}
					className="shrink-0 rounded-md bg-zinc-900 px-3 py-2 font-semibold text-zinc-300 hover:bg-zinc-800"
				>
					{t("layout.error.retry")}
				</button>
			</div>
		);
	}
}
