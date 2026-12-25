<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { withBase } from "vitepress";

type ShotId = "home" | "catalog" | "marketplace";

interface ReleaseInfo {
  tag: string;
  url: string;
  windowsUrl: string | null;
  androidUrl: string | null;
}

const activeShot = ref<ShotId>("home");
const detectedPlatform = ref<"windows" | "android" | "other">("other");

const release = ref<ReleaseInfo>({
  tag: "v0.1.14-beta",
  url: "https://github.com/kyl8/waluna/releases/latest",
  windowsUrl: null,
  androidUrl: null,
});

const primaryCtaLabel = computed(() => {
  if (detectedPlatform.value === "android") return "Baixar para Android";
  if (detectedPlatform.value === "windows") return "Baixar para Windows";
  return "Baixar Waluna";
});

const primaryCtaUrl = computed(() => {
  if (detectedPlatform.value === "android" && release.value.androidUrl) {
    return release.value.androidUrl;
  }
  if (detectedPlatform.value === "windows" && release.value.windowsUrl) {
    return release.value.windowsUrl;
  }
  return release.value.url;
});

const shots: ReadonlyArray<{ id: ShotId; label: string; src: string; alt: string }> = [
  {
    id: "home",
    label: "Início",
    src: "/screenshots/home.png",
    alt: "Tela inicial do Waluna Desktop exibindo banner em destaque e populares da temporada",
  },
  {
    id: "catalog",
    label: "Catálogo",
    src: "/screenshots/catalog.png",
    alt: "Catálogo de animes do Waluna Desktop com busca e grades de capas",
  },
  {
    id: "marketplace",
    label: "Marketplace",
    src: "/screenshots/marketplace.png",
    alt: "Marketplace do Waluna com plugins e sources disponíveis para instalação",
  },
];

const currentShot = computed(
  () => shots.find((s) => s.id === activeShot.value) ?? shots[0],
);

onMounted(async () => {
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes("android")) {
    detectedPlatform.value = "android";
  } else if (ua.includes("windows")) {
    detectedPlatform.value = "windows";
  }

  try {
    const res = await fetch(
      "https://api.github.com/repos/kyl8/waluna/releases?per_page=1",
      { headers: { Accept: "application/vnd.github+json" } },
    );
    if (!res.ok) return;
    const list = (await res.json()) as Array<{
      tag_name?: string;
      html_url?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    }>;
    const latest = list?.[0];
    if (!latest?.html_url) return;
    const assets = latest.assets ?? [];
    const winAsset = assets.find((a) =>
      a.name?.toLowerCase().endsWith("-setup.exe") ||
      a.name?.toLowerCase().endsWith(".zip"),
    );
    const androidAsset = assets.find(
      (a) =>
        a.name?.toLowerCase().endsWith(".apk") &&
        !a.name?.toLowerCase().includes("server"),
    );
    release.value = {
      tag: latest.tag_name ?? release.value.tag,
      url: latest.html_url,
      windowsUrl: winAsset?.browser_download_url ?? null,
      androidUrl: androidAsset?.browser_download_url ?? null,
    };
  } catch {
    // Fallback para /releases/latest
  }
});
</script>

<template>
  <main class="waluna-landing">
    <div class="cinema-backdrop" aria-hidden="true">
      <img :src="withBase('/screenshots/home.png')" alt="" />
      <div class="cinema-scrim" />
    </div>

    <!-- HERO -->
    <section class="hero">
      <div class="hero-copy">
        <h1 class="hero-title">
          <span class="hero-line-sans">O jeito calmo de</span>
          <span class="hero-line-serif">assistir seus animes</span>
        </h1>

        <p class="hero-lead">
          Player nativo, sincronização com o AniList e extensões abertas — local, rápido e sem ruído.
        </p>

        <div class="hero-actions">
          <a
            class="action-primary"
            :href="primaryCtaUrl"
            target="_blank"
            rel="noreferrer"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 4v11" />
              <path d="m7.5 10.5 4.5 4.5 4.5-4.5" />
              <path d="M5 19h14" />
            </svg>
            <span>{{ primaryCtaLabel }}</span>
          </a>

          <a class="action-secondary" :href="withBase('/guide/getting-started.html')">
            Explorar o guia
          </a>
        </div>

        <div class="availability" aria-label="Plataformas disponíveis">
          <span class="availability-label">Disponível em</span>
          <ul class="platform-list">
            <li class="platform-item">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M3 5.5 10.5 4.4v7.1H3V5.5Zm8.8-1.3L21 3v8.5h-9.2V4.2ZM3 12.8h7.5v7.1L3 18.8v-6Zm8.8 0H21V21l-9.2-1.3v-6.9Z" />
              </svg>
              <span>Windows</span>
            </li>
            <li class="platform-item">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <rect x="6" y="3" width="12" height="18" rx="2.5" />
                <path d="M10.5 17.5h3" />
              </svg>
              <span>Android</span>
            </li>
            <li class="platform-item">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <rect x="4" y="5" width="16" height="5.5" rx="1.5" />
                <rect x="4" y="13.5" width="16" height="5.5" rx="1.5" />
                <circle cx="7.5" cy="7.75" r="0.8" />
                <circle cx="7.5" cy="16.25" r="0.8" />
              </svg>
              <span>Waluna Server</span>
            </li>
          </ul>
        </div>
      </div>

      <!-- REAL APP SCREENSHOT STAGE -->
      <figure class="stage">
        <div class="stage-frame">
          <img
            :key="currentShot.id"
            :src="withBase(currentShot.src)"
            :alt="currentShot.alt"
            class="stage-img"
            width="1440"
            height="900"
          />
        </div>

        <nav class="shot-switcher" aria-label="Telas do Waluna">
          <button
            v-for="shot in shots"
            :key="shot.id"
            type="button"
            class="shot-tab"
            :class="{ active: activeShot === shot.id }"
            :aria-pressed="activeShot === shot.id"
            @click="activeShot = shot.id"
          >
            {{ shot.label }}
          </button>
        </nav>
      </figure>
    </section>

    <!-- ESSENTIAL STATEMENTS (NO AI-SLOP CARDS, NO BORDERS) -->
    <section class="pillars" aria-label="O essencial do Waluna">
      <div class="pillars-inner">
        <div class="pillar-row">
          <h2>Player nativo com libmpv</h2>
          <p>
            Miniplayer arrastável, pulo de abertura, legendas ASS nítidas e reprodução fluida sem depender de navegador.
          </p>
        </div>

        <div class="pillar-row">
          <h2>Desktop e Android em sintonia</h2>
          <p>
            Conecte o celular ao PC pela rede local ou rode tudo direto no aparelho usando o Waluna Server, escolhendo sempre a menor latência.
          </p>
        </div>

        <div class="pillar-row">
          <h2>Extensível com waluna.*</h2>
          <p>
            Instale sources e plugins no Marketplace ou escreva os seus em QuickJS e Lua 5.4 — com
            <a :href="withBase('/sources/guide.html')">referência completa</a>
            e
            <a :href="withBase('/llms.txt')" target="_blank">llms.txt</a>.
          </p>
        </div>
      </div>
    </section>

    <!-- CLEAN FOOTER -->
    <footer class="landing-footer">
      <div class="footer-shell">
        <div class="footer-id">
          <img :src="withBase('/app-icon.svg')" alt="" width="20" height="20" />
          <span>Waluna</span>
        </div>

        <nav class="footer-nav" aria-label="Links do projeto">
          <a href="https://github.com/kyl8/waluna" target="_blank" rel="noreferrer">GitHub</a>
          <a href="https://github.com/kyl8/waluna-extensions" target="_blank" rel="noreferrer">Extensões</a>
          <a :href="withBase('/guide/getting-started.html')">Wiki</a>
          <a :href="release.url" target="_blank" rel="noreferrer">Releases</a>
          <a :href="withBase('/llms.txt')" target="_blank">llms.txt</a>
        </nav>
      </div>
    </footer>
  </main>
</template>

<style scoped>
.waluna-landing,
.waluna-landing * {
  box-sizing: border-box;
}

.waluna-landing {
  position: relative;
  width: 100%;
  max-width: 100%;
  min-height: 100vh;
  background: var(--w-bg);
  color: var(--w-ink);
  overflow-x: clip;
}

/* CINEMATIC BACKDROP (SEANIME-INSPIRED, PURE WALUNA MONOCHROME) */
.cinema-backdrop {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 760px;
  overflow: hidden;
  pointer-events: none;
  user-select: none;
}

.cinema-backdrop img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: 68% 18%;
  opacity: 0.28;
  filter: blur(12px) saturate(0.85) contrast(1.06);
  transform: scale(1.12);
}

.cinema-scrim {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    180deg,
    rgba(9, 9, 11, 0.28) 0%,
    rgba(9, 9, 11, 0.72) 55%,
    var(--w-bg) 96%
  );
}

/* HERO */
.hero {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 1120px;
  margin: 0 auto;
  padding: clamp(104px, 14vh, 148px) 24px 0;
}

.hero-copy {
  width: 100%;
  max-width: 640px;
  margin: 0 auto;
  text-align: center;
}

.hero-title {
  margin: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  overflow-wrap: break-word;
  min-width: 0;
}

.hero-line-sans {
  font-family: var(--w-font-sans);
  font-size: clamp(2.1rem, 4.8vw, 3.6rem);
  font-weight: 700;
  line-height: 1.08;
  letter-spacing: -0.035em;
  color: var(--w-ink);
}

.hero-line-serif {
  font-family: var(--w-font-serif);
  font-style: italic;
  font-weight: 400;
  font-size: clamp(2.25rem, 5.1vw, 3.85rem);
  line-height: 1.08;
  letter-spacing: -0.02em;
  color: var(--w-ink);
}

.hero-lead {
  margin: 22px auto 0;
  max-width: 48ch;
  font-size: clamp(0.98rem, 1.45vw, 1.08rem);
  line-height: 1.6;
  color: var(--w-ink-muted);
}

.hero-actions {
  margin-top: 30px;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 12px;
}

.action-primary,
.action-secondary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  height: 46px;
  padding: 0 24px;
  border-radius: 10px;
  font-size: 14.5px;
  font-weight: 600;
  text-decoration: none !important;
  transition: background-color 150ms ease, transform 150ms ease, color 150ms ease;
}

.action-primary {
  background: var(--w-cta-bg);
  color: var(--w-cta-ink) !important;
}

.action-primary:hover {
  background: var(--w-cta-hover);
  transform: translateY(-1px);
}

.action-primary svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.action-secondary {
  background: var(--w-surface-hover);
  color: var(--w-ink) !important;
}

.action-secondary:hover {
  background: var(--w-surface-active);
  transform: translateY(-1px);
}

/* AVAILABILITY STRIP */
.availability {
  margin-top: 34px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}

.availability-label {
  font-size: 12.5px;
  color: var(--w-ink-subtle);
}

.platform-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 24px;
}

.platform-item {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--w-ink-muted);
}

.platform-item svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.65;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.platform-item:first-child svg {
  fill: currentColor;
  stroke: none;
}

/* SCREENSHOT STAGE */
.stage {
  margin: clamp(44px, 7vh, 72px) auto 0;
  max-width: 1060px;
}

.stage-frame {
  position: relative;
  border-radius: 16px;
  overflow: hidden;
  background: var(--w-surface);
  box-shadow: var(--w-shadow-cinema);
}

.stage-img {
  display: block;
  width: 100%;
  height: auto;
  animation: shotReveal 260ms cubic-bezier(0.22, 1, 0.36, 1);
}

@keyframes shotReveal {
  from {
    opacity: 0.45;
    transform: translateY(4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.shot-switcher {
  margin-top: 20px;
  display: flex;
  justify-content: center;
  gap: 8px;
}

.shot-tab {
  border: 0;
  background: transparent;
  color: var(--w-ink-subtle);
  font-size: 13.5px;
  font-weight: 500;
  padding: 8px 16px;
  border-radius: 999px;
  cursor: pointer;
  transition: background-color 150ms ease, color 150ms ease;
}

.shot-tab:hover {
  color: var(--w-ink);
}

.shot-tab.active {
  background: var(--w-surface-hover);
  color: var(--w-ink);
}

/* EDITORIAL PILLARS */
.pillars {
  max-width: 860px;
  margin: clamp(72px, 11vh, 120px) auto 0;
  padding: 0 24px;
}

.pillars-inner {
  display: flex;
  flex-direction: column;
  gap: 44px;
}

.pillar-row {
  display: grid;
  grid-template-columns: minmax(0, 260px) minmax(0, 1fr);
  gap: 16px 40px;
  align-items: baseline;
}

.pillar-row h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--w-ink);
}

.pillar-row p {
  margin: 0;
  font-size: 15px;
  line-height: 1.65;
  color: var(--w-ink-muted);
}

.pillar-row a {
  color: var(--w-ink);
  text-decoration: underline;
  text-decoration-color: rgba(244, 244, 245, 0.3);
  text-underline-offset: 4px;
  transition: text-decoration-color 140ms ease;
}

.pillar-row a:hover {
  text-decoration-color: var(--w-ink);
}

/* FOOTER */
.landing-footer {
  max-width: 1060px;
  margin: clamp(80px, 12vh, 128px) auto 0;
  padding: 28px 24px 44px;
}

.footer-shell {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 16px;
}

.footer-id {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  font-weight: 600;
  color: var(--w-ink-muted);
}

.footer-nav {
  display: flex;
  flex-wrap: wrap;
  gap: 20px;
  font-size: 13.5px;
}

.footer-nav a {
  color: var(--w-ink-subtle);
  text-decoration: none;
  transition: color 140ms ease;
}

.footer-nav a:hover {
  color: var(--w-ink);
}

@media (max-width: 720px) {
  .hero {
    padding: 88px 20px 0;
  }

  .hero-line-sans {
    font-size: 2rem;
  }

  .hero-line-serif {
    font-size: 2.15rem;
  }

  .hero-lead {
    font-size: 0.95rem;
    padding: 0 4px;
  }

  .hero-actions {
    flex-direction: column;
    width: 100%;
    max-width: 300px;
    margin-left: auto;
    margin-right: auto;
  }

  .action-primary,
  .action-secondary {
    width: 100%;
  }

  .platform-list {
    gap: 12px 18px;
  }

  .stage {
    width: 100%;
  }

  .stage-frame {
    border-radius: 12px;
  }

  .pillars {
    padding: 0 20px;
  }

  .pillar-row {
    grid-template-columns: 1fr;
    gap: 8px;
  }

  .footer-shell {
    flex-direction: column;
    align-items: center;
  }
}

@media (prefers-reduced-motion: reduce) {
  .stage-img {
    animation: none;
  }

  .action-primary,
  .action-secondary,
  .shot-tab,
  .pillar-row a,
  .footer-nav a {
    transition: none;
  }
}
</style>
