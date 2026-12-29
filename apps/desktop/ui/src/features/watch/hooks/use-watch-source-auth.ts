import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useSourceAuthStatuses, useTestSourceAuth } from "@/hooks/useSources";
import { useI18n } from "@/lib/i18n";
import {
	focusDesktopSourceAuthWindow,
	isDiscordSourceAuth,
	isSourceAuthRequiredError,
	sourceAuthErrorMessage,
	startSourceConnect,
	subscribeSourceAuthEvents,
} from "@/lib/source-auth-client";
import type { SourceAuthStatus } from "@/server/sources";
import { isDesktopRuntime } from "@/server/utils";

interface UseWatchSourceAuthArgs {
	sourceId?: string | null;
	authRequired?: boolean;
	error?: string | null;
	onAuthenticated: () => Promise<unknown> | unknown;
}

export interface WatchSourceAuthState {
	required: boolean;
	sourceName: string;
	isDiscord: boolean;
	isDesktop: boolean;
	started: boolean;
	starting: boolean;
	checking: boolean;
	error: string | null;
	start: () => void;
	focusWindow: () => void;
	verify: () => void;
}

/**
 * Coordinates source login directly from Watch when stream resolution, probe,
 * or proxy playback fails with an authentication error, then retries playback.
 */
export function useWatchSourceAuth({
	sourceId,
	authRequired = false,
	error,
	onAuthenticated,
}: UseWatchSourceAuthArgs): WatchSourceAuthState {
	const { t } = useI18n();
	const queryClient = useQueryClient();
	const isDesktop = isDesktopRuntime();
	const normalizedSourceId = sourceId?.trim() || "";
	const authStatusesQuery = useSourceAuthStatuses();
	const testAuth = useTestSourceAuth();
	const [flowState, setFlowState] = useState<{
		sourceId: string;
		started: boolean;
		error: string | null;
	} | null>(null);
	const [starting, setStarting] = useState(false);
	const [checking, setChecking] = useState(false);
	const started =
		flowState?.sourceId === normalizedSourceId ? flowState.started : false;
	const actionError =
		flowState?.sourceId === normalizedSourceId ? flowState.error : null;
	const onAuthenticatedRef = useRef(onAuthenticated);
	onAuthenticatedRef.current = onAuthenticated;

	const sourceStatus = useMemo<SourceAuthStatus | undefined>(() => {
		if (!normalizedSourceId) return undefined;
		const items = (
			authStatusesQuery.data as { data?: SourceAuthStatus[] } | undefined
		)?.data;
		return items?.find((item) => item.sourceId === normalizedSourceId);
	}, [authStatusesQuery.data, normalizedSourceId]);

	const sourceName =
		sourceStatus?.sourceName ||
		normalizedSourceId ||
		t("watch.auth.defaultSource");
	const isDiscord = sourceStatus ? isDiscordSourceAuth(sourceStatus) : false;
	const disconnectedWithError = Boolean(
		sourceStatus?.hasAuth && sourceStatus.connected === false && error,
	);
	const required = Boolean(
		normalizedSourceId &&
			(authRequired ||
				isSourceAuthRequiredError(error) ||
				disconnectedWithError),
	);

	const completeAuthentication = useCallback(() => {
		setFlowState(null);
		toast.success(t("watch.auth.connectedToast", { source: sourceName }));
		void queryClient.invalidateQueries({ queryKey: ["sources", "auth"] });
		void onAuthenticatedRef.current();
	}, [queryClient, sourceName, t]);

	useEffect(() => {
		if (!required || !normalizedSourceId) return;
		return subscribeSourceAuthEvents((event) => {
			const matchesSource =
				event.sourceId === normalizedSourceId ||
				event.requestedSourceId === normalizedSourceId;
			if (!matchesSource) return;
			if (event.ok) {
				completeAuthentication();
				return;
			}
			setFlowState({
				sourceId: normalizedSourceId,
				started: false,
				error: !event.cancelled && event.error ? event.error : null,
			});
		});
	}, [completeAuthentication, normalizedSourceId, required]);

	useEffect(() => {
		if (!started) return;
		const timer = window.setInterval(() => {
			void authStatusesQuery.refetch();
		}, 2000);
		return () => window.clearInterval(timer);
	}, [authStatusesQuery.refetch, started]);

	useEffect(() => {
		if (!started || !sourceStatus?.connected) return;
		completeAuthentication();
	}, [completeAuthentication, sourceStatus?.connected, started]);

	const start = useCallback(() => {
		if (!normalizedSourceId || starting) return;
		setFlowState({
			sourceId: normalizedSourceId,
			started: false,
			error: null,
		});
		setStarting(true);
		void startSourceConnect({
			sourceId: normalizedSourceId,
			sourceName,
			loginUrl: sourceStatus?.loginUrl,
		})
			.then(() => {
				setFlowState({
					sourceId: normalizedSourceId,
					started: true,
					error: null,
				});
				void queryClient.invalidateQueries({ queryKey: ["sources", "auth"] });
			})
			.catch((err) => {
				const message = sourceAuthErrorMessage(err, sourceName);
				setFlowState({
					sourceId: normalizedSourceId,
					started: false,
					error: message,
				});
				toast.error(message);
			})
			.finally(() => {
				setStarting(false);
			});
	}, [
		normalizedSourceId,
		queryClient,
		sourceName,
		sourceStatus?.loginUrl,
		starting,
	]);

	const focusWindow = useCallback(() => {
		void focusDesktopSourceAuthWindow();
	}, []);

	const verify = useCallback(() => {
		if (!normalizedSourceId || checking) return;
		setChecking(true);
		setFlowState((prev) =>
			prev?.sourceId === normalizedSourceId
				? { ...prev, error: null }
				: { sourceId: normalizedSourceId, started: false, error: null },
		);
		testAuth.mutate(normalizedSourceId, {
			onSuccess: (result) => {
				if ((result as { ok?: boolean } | undefined)?.ok) {
					completeAuthentication();
					return;
				}
				const message =
					(result as { error?: string } | undefined)?.error ||
					t("watch.auth.notVerified", { source: sourceName });
				setFlowState({
					sourceId: normalizedSourceId,
					started: false,
					error: message,
				});
			},
			onError: (err) => {
				setFlowState({
					sourceId: normalizedSourceId,
					started: false,
					error: sourceAuthErrorMessage(err, sourceName),
				});
			},
			onSettled: () => {
				setChecking(false);
				void authStatusesQuery.refetch();
			},
		});
	}, [
		authStatusesQuery,
		checking,
		completeAuthentication,
		normalizedSourceId,
		sourceName,
		t,
		testAuth,
	]);

	return {
		required,
		sourceName,
		isDiscord,
		isDesktop,
		started,
		starting,
		checking,
		error: actionError,
		start,
		focusWindow,
		verify,
	};
}
