const port = Number(process.argv[2] || 9333);
const action = process.argv[3];
const targets = await fetch(`http://127.0.0.1:${port}/json`).then((response) =>
	response.json(),
);
const target = targets.find(
	(item) =>
		item.type === "page" &&
		(item.url.includes("tauri.localhost") || item.url.includes("localhost:3000")),
);

if (!target?.webSocketDebuggerUrl) {
	throw new Error(`Waluna WebView target not found on DevTools port ${port}`);
}

const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
	socket.addEventListener("open", resolve, { once: true });
	socket.addEventListener("error", reject, { once: true });
});

let commandId = 0;
function command(method, params = {}) {
	commandId += 1;
	const id = commandId;
	socket.send(JSON.stringify({ id, method, params }));
	return new Promise((resolve, reject) => {
		const onMessage = (event) => {
			const payload = JSON.parse(event.data);
			if (payload.id !== id) return;
			socket.removeEventListener("message", onMessage);
			if (payload.error) reject(new Error(payload.error.message));
			else resolve(payload.result);
		};
		socket.addEventListener("message", onMessage);
	});
}

if (action === "enter-profile") {
	await command("Runtime.evaluate", {
		expression: `(() => {
			const candidates = [...document.querySelectorAll("button, [role=button]")];
			const profile = candidates.find((node) => {
				const label = (node.getAttribute("aria-label") || "").toLowerCase();
				if (label.startsWith("entrar no perfil")) return true;
				const text = (node.textContent || "").trim().toLowerCase();
				return text && !text.includes("novo perfil") && !text.includes("adicionar");
			});
			if (!profile) return false;
			profile.click();
			return true;
		})()`,
		returnByValue: true,
	});
	await new Promise((resolve) => setTimeout(resolve, 15_000));
}

const result = await command("Runtime.evaluate", {
	expression: `(() => {
		const animations = document.getAnimations();
		const running = animations.filter((animation) => animation.playState === "running");
		const hiddenRunning = running.filter((animation) => {
			const target = animation.effect instanceof KeyframeEffect
				? animation.effect.target
				: null;
			if (!(target instanceof Element)) return false;
			const style = getComputedStyle(target);
			const rect = target.getBoundingClientRect();
			return style.display === "none" ||
				style.visibility === "hidden" ||
				Number(style.opacity) === 0 ||
				rect.bottom <= 0 ||
				rect.right <= 0 ||
				rect.top >= innerHeight ||
				rect.left >= innerWidth;
		});
		const placeholders = [...document.querySelectorAll(".waluna-image-placeholder")];
		const videos = [...document.querySelectorAll("video")];
		return {
			url: location.href,
			title: document.title,
			bodyText: (document.body?.innerText || "").slice(0, 500),
			visibility: document.visibilityState,
			elements: document.getElementsByTagName("*").length,
			scripts: document.scripts.length,
			animations: animations.length,
			runningAnimations: running.length,
			hiddenRunningAnimations: hiddenRunning.length,
			imagePlaceholders: placeholders.length,
			visibleImagePlaceholders: placeholders.filter(
				(node) => Number(getComputedStyle(node).opacity) > 0,
			).length,
			videos: videos.length,
			playingVideos: videos.filter((video) => !video.paused && !video.ended).length,
			heap: performance.memory ? {
				usedMb: Math.round(performance.memory.usedJSHeapSize / 1048576 * 100) / 100,
				totalMb: Math.round(performance.memory.totalJSHeapSize / 1048576 * 100) / 100,
			} : null,
		};
	})()`,
	returnByValue: true,
});

console.log(JSON.stringify(result.result.value, null, 2));
socket.close();
