export function ytCommand(
	iframe: HTMLIFrameElement | null,
	func: string,
	args: unknown[] = [],
) {
	iframe?.contentWindow?.postMessage(
		JSON.stringify({
			event: "command",
			func,
			args,
		}),
		"*",
	);
}

interface TrailerSrcOptions {
	loop?: boolean;
}

export function buildTrailerSrc(
	trailerId?: string,
	enabled = false,
	options: TrailerSrcOptions = {},
) {
	if (!trailerId || !enabled) return undefined;

	const params = new URLSearchParams({
		enablejsapi: "1",
		autoplay: "1",
		controls: "0",
		mute: "1",
		disablekb: "1",
		playsinline: "1",
		rel: "0",
		modestbranding: "1",
		iv_load_policy: "3",
		fs: "0",
		showinfo: "0",
		cc_load_policy: "0",
	});

	if (options.loop ?? true) {
		params.set("loop", "1");
		params.set("playlist", trailerId);
	}

	if (typeof window !== "undefined") {
		const origin = window.location.origin;
		if (/^https?:\/\//i.test(origin)) {
			params.set("origin", origin);
			params.set("widget_referrer", window.location.href);
		}
	}

	return `https://www.youtube-nocookie.com/embed/${trailerId}?${params.toString()}`;
}
