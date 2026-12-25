import { useEffect, useRef } from "react";
import { useProfileCustomizationsEnabled } from "@/hooks/useProfileCustomizations";
import type { BannerEffectId } from "../constants/profile-cosmetics";

interface ProfileBannerParticlesProps {
	effect?: BannerEffectId | string | null;
	accentColor?: string;
	className?: string;
}

interface Particle {
	x: number;
	y: number;
	vx: number;
	vy: number;
	size: number;
	alpha: number;
	phase: number;
	rot: number;
	vrot: number;
}

function animationsDisabled(): boolean {
	if (typeof document === "undefined") return true;
	if (document.documentElement.dataset.walunaAnimations === "off") return true;
	if (
		typeof window !== "undefined" &&
		window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
	) {
		return true;
	}
	return false;
}

export function ProfileBannerParticles({
	effect,
	className,
}: ProfileBannerParticlesProps) {
	const canvasRef = useRef<HTMLCanvasElement | null>(null);
	const customizationsEnabled = useProfileCustomizationsEnabled();
	const activeEffect = (
		customizationsEnabled ? effect || "none" : "none"
	) as BannerEffectId;

	useEffect(() => {
		if (activeEffect === "none" || animationsDisabled()) return;
		const canvas = canvasRef.current;
		if (!canvas) return;
		const ctx = canvas.getContext("2d");
		if (!ctx) return;

		let raf = 0;
		let width = 0;
		let height = 0;
		let dpr = 1;
		let particles: Particle[] = [];

		const countFor = (kind: BannerEffectId) => {
			switch (kind) {
				case "rain":
					return 42;
				case "sakura":
					return 20;
				case "snow":
					return 32;
				case "wired_grid":
					return 18;
				default:
					return 28;
			}
		};

		const spawn = (randomY: boolean): Particle => {
			const w = Math.max(width, 320);
			const h = Math.max(height, 160);
			switch (activeEffect) {
				case "rain":
					return {
						x: Math.random() * (w + 120) - 60,
						y: randomY ? Math.random() * h : -20,
						vx: -1.1 - Math.random() * 0.6,
						vy: 5.5 + Math.random() * 3.5,
						size: 10 + Math.random() * 10,
						alpha: 0.14 + Math.random() * 0.2,
						phase: Math.random() * Math.PI * 2,
						rot: 0,
						vrot: 0,
					};
				case "sakura":
					return {
						x: Math.random() * w,
						y: randomY ? Math.random() * h : -12,
						vx: -0.35 - Math.random() * 0.45,
						vy: 0.45 + Math.random() * 0.55,
						size: 3.5 + Math.random() * 3.5,
						alpha: 0.24 + Math.random() * 0.34,
						phase: Math.random() * Math.PI * 2,
						rot: Math.random() * Math.PI * 2,
						vrot: (Math.random() - 0.5) * 0.03,
					};
				case "snow":
					return {
						x: Math.random() * w,
						y: randomY ? Math.random() * h : -8,
						vx: (Math.random() - 0.5) * 0.3,
						vy: 0.35 + Math.random() * 0.55,
						size: 1.4 + Math.random() * 2.2,
						alpha: 0.2 + Math.random() * 0.38,
						phase: Math.random() * Math.PI * 2,
						rot: 0,
						vrot: 0,
					};
				case "wired_grid":
					return {
						x: Math.random() * w,
						y: randomY ? Math.random() * h : h + 10,
						vx: (Math.random() > 0.5 ? 1 : -1) * (0.4 + Math.random() * 0.6),
						vy: 0,
						size: 28 + Math.random() * 54,
						alpha: 0.14 + Math.random() * 0.22,
						phase: Math.random() * Math.PI * 2,
						rot: 0,
						vrot: 0,
					};
				default:
					return {
						x: Math.random() * w,
						y: randomY ? Math.random() * h : h + 8,
						vx: (Math.random() - 0.5) * 0.18,
						vy: -0.18 - Math.random() * 0.32,
						size: 1.1 + Math.random() * 1.9,
						alpha: 0.18 + Math.random() * 0.42,
						phase: Math.random() * Math.PI * 2,
						rot: 0,
						vrot: 0,
					};
			}
		};

		const resize = () => {
			const rect = canvas.getBoundingClientRect();
			width = Math.max(1, Math.round(rect.width));
			height = Math.max(1, Math.round(rect.height));
			dpr = Math.min(window.devicePixelRatio || 1, 2);
			canvas.width = Math.round(width * dpr);
			canvas.height = Math.round(height * dpr);
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
			if (particles.length === 0) {
				particles = Array.from({ length: countFor(activeEffect) }, () =>
					spawn(true),
				);
			}
		};

		resize();
		const ro = new ResizeObserver(resize);
		ro.observe(canvas);

		let lastTime = performance.now();
		const draw = (now: number) => {
			if (document.hidden) {
				lastTime = now;
				raf = window.requestAnimationFrame(draw);
				return;
			}
			const dt = Math.min(2.2, (now - lastTime) / 16.67);
			lastTime = now;
			ctx.clearRect(0, 0, width, height);

			for (let i = 0; i < particles.length; i += 1) {
				const p = particles[i];
				p.phase += 0.025 * dt;
				p.rot += p.vrot * dt;

				if (activeEffect === "rain") {
					p.x += p.vx * dt;
					p.y += p.vy * dt;
					if (p.y > height + 24 || p.x < -40) {
						particles[i] = spawn(false);
						continue;
					}
					const fade = Math.max(0, 1 - p.y / height);
					ctx.strokeStyle = `rgba(186, 230, 253, ${(p.alpha * fade).toFixed(3)})`;
					ctx.lineWidth = 1;
					ctx.beginPath();
					ctx.moveTo(p.x, p.y);
					ctx.lineTo(p.x - p.vx * 1.4, p.y - p.size);
					ctx.stroke();
				} else if (activeEffect === "sakura") {
					p.x += (p.vx + Math.sin(p.phase) * 0.35) * dt;
					p.y += p.vy * dt;
					if (p.y > height + 16 || p.x < -16) {
						particles[i] = spawn(false);
						continue;
					}
					const fade = Math.max(0, 1 - (p.y / height) * 0.92);
					ctx.save();
					ctx.translate(p.x, p.y);
					ctx.rotate(p.rot);
					ctx.fillStyle = `rgba(249, 168, 212, ${(p.alpha * fade).toFixed(3)})`;
					ctx.beginPath();
					ctx.ellipse(0, 0, p.size, p.size * 0.56, 0, 0, Math.PI * 2);
					ctx.fill();
					ctx.restore();
				} else if (activeEffect === "snow") {
					p.x += (p.vx + Math.sin(p.phase) * 0.25) * dt;
					p.y += p.vy * dt;
					if (p.y > height + 10) {
						particles[i] = spawn(false);
						continue;
					}
					const fade = Math.max(0, 1 - (p.y / height) * 0.9);
					ctx.fillStyle = `rgba(244, 244, 245, ${(p.alpha * fade).toFixed(3)})`;
					ctx.beginPath();
					ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
					ctx.fill();
				} else if (activeEffect === "wired_grid") {
					p.x += p.vx * dt;
					if (p.x > width + p.size) p.x = -p.size;
					if (p.x < -p.size) p.x = width + p.size;
					const pulse = 0.55 + 0.45 * Math.sin(p.phase);
					const fade = Math.max(0, 1 - (p.y / height) * 0.85);
					const alpha = p.alpha * pulse * fade;
					ctx.fillStyle = `rgba(125, 211, 252, ${alpha.toFixed(3)})`;
					ctx.fillRect(p.x, Math.round(p.y), p.size, 1);
					ctx.fillStyle = `rgba(224, 242, 254, ${(alpha * 1.6).toFixed(3)})`;
					ctx.fillRect(
						p.vx > 0 ? p.x + p.size - 2 : p.x,
						Math.round(p.y) - 0.5,
						2,
						2,
					);
				} else {
					p.x += p.vx * dt;
					p.y += p.vy * dt;
					if (p.y < -8) {
						particles[i] = spawn(false);
						continue;
					}
					const twinkle = 0.5 + 0.5 * Math.sin(p.phase * 1.4);
					const fade = Math.max(0, 1 - (p.y / height) * 0.65);
					ctx.fillStyle = `rgba(244, 244, 245, ${(p.alpha * twinkle * fade).toFixed(3)})`;
					ctx.beginPath();
					ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
					ctx.fill();
				}
			}

			raf = window.requestAnimationFrame(draw);
		};

		raf = window.requestAnimationFrame(draw);
		return () => {
			window.cancelAnimationFrame(raf);
			ro.disconnect();
		};
	}, [activeEffect]);

	if (activeEffect === "none") return null;

	return (
		<canvas
			ref={canvasRef}
			aria-hidden="true"
			className={
				className ??
				"pointer-events-none absolute inset-0 size-full transform-gpu"
			}
		/>
	);
}
