<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { withBase } from "vitepress";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

type Lang = "pt" | "en";

interface ReleaseInfo {
  tag: string;
  url: string;
  windowsUrl: string | null;
  androidUrl: string | null;
}

interface SceneItem {
  id: string;
  icon: "player" | "continue" | "info" | "library" | "extensions";
  src: string;
  title: string;
  caption: string;
  alt: string;
}

interface CopyBundle {
  headlinePrimary: string;
  headlineSecondary: string;
  downloadWin: string;
  downloadAndroid: string;
  downloadDefault: string;
  wikiCta: string;
  heroAlt: string;
  scenes: SceneItem[];
  footer: {
    extensions: string;
    wiki: string;
    releases: string;
  };
}

const COPY: Record<Lang, CopyBundle> = {
  pt: {
    headlinePrimary: "Seus animes.",
    headlineSecondary: "Do seu jeito.",
    downloadWin: "Baixar para Windows",
    downloadAndroid: "Baixar para Android",
    downloadDefault: "Baixar Waluna",
    wikiCta: "Wiki",
    heroAlt: "Janela do Waluna Desktop exibindo a tela inicial",
    scenes: [
      {
        id: "player",
        icon: "player",
        src: "/screenshots/scene-player.png",
        title: "Player e episódios",
        caption: "Assista sem distrações e troque de episódio sem sair da cena.",
        alt: "Janela do player do Waluna com lista de episódios aberta",
      },
      {
        id: "continue",
        icon: "continue",
        src: "/screenshots/scene-continue-mini.png",
        title: "Continue de onde parou",
        caption: "Seu progresso sempre visível com miniplayer livre na janela.",
        alt: "Seção Continuar Assistindo e miniplayer flutuante do Waluna",
      },
      {
        id: "info",
        icon: "info",
        src: "/screenshots/scene-info.png",
        title: "Cada detalhe no lugar",
        caption: "Episódios, elenco, criadores e obras relacionadas em uma só tela.",
        alt: "Página de informações e detalhes de anime do Waluna",
      },
      {
        id: "library",
        icon: "library",
        src: "/screenshots/scene-library-catalog.png",
        title: "Biblioteca e catálogo",
        caption: "Sua lista sincronizada com o AniList junto ao que está em alta.",
        alt: "Janelas de biblioteca e catálogo do Waluna",
      },
      {
        id: "extensions",
        icon: "extensions",
        src: "/screenshots/scene-extensions.png",
        title: "Extensões e playground",
        caption: "Instale novas fontes ou edite seu próprio código direto no app.",
        alt: "Janelas de Marketplace e Playground do Waluna",
      },
    ],
    footer: {
      extensions: "Extensões",
      wiki: "Wiki",
      releases: "Releases",
    },
  },
  en: {
    headlinePrimary: "Your anime.",
    headlineSecondary: "Your way.",
    downloadWin: "Download for Windows",
    downloadAndroid: "Download for Android",
    downloadDefault: "Download Waluna",
    wikiCta: "Docs",
    heroAlt: "Waluna Desktop window showing the home screen",
    scenes: [
      {
        id: "player",
        icon: "player",
        src: "/screenshots/scene-player.png",
        title: "Player and episodes",
        caption: "Watch without distractions and switch episodes right inside the scene.",
        alt: "Waluna player window with the episode list open",
      },
      {
        id: "continue",
        icon: "continue",
        src: "/screenshots/scene-continue-mini.png",
        title: "Pick up where you left off",
        caption: "Your progress stays at hand with a floating miniplayer.",
        alt: "Waluna Continue Watching view with floating miniplayer",
      },
      {
        id: "info",
        icon: "info",
        src: "/screenshots/scene-info.png",
        title: "Every detail in place",
        caption: "Episodes, cast, creators, and related titles in one calm screen.",
        alt: "Waluna anime info and details windows",
      },
      {
        id: "library",
        icon: "library",
        src: "/screenshots/scene-library-catalog.png",
        title: "Library and catalog",
        caption: "Your AniList synced library right beside what is trending.",
        alt: "Waluna library and catalog windows",
      },
      {
        id: "extensions",
        icon: "extensions",
        src: "/screenshots/scene-extensions.png",
        title: "Extensions and playground",
        caption: "Install community extensions or edit code directly inside the app.",
        alt: "Waluna Marketplace and Playground windows",
      },
    ],
    footer: {
      extensions: "Extensions",
      wiki: "Docs",
      releases: "Releases",
    },
  },
};

const rootRef = ref<HTMLElement | null>(null);
const lang = ref<Lang>("pt");
const detectedPlatform = ref<"windows" | "android" | "other">("other");

const release = ref<ReleaseInfo>({
  tag: "v0.1.14-beta",
  url: "https://github.com/kyl8/waluna/releases/latest",
  windowsUrl: null,
  androidUrl: null,
});

const t = computed(() => COPY[lang.value]);

const primaryCtaLabel = computed(() => {
  if (detectedPlatform.value === "android") return t.value.downloadAndroid;
  if (detectedPlatform.value === "windows") return t.value.downloadWin;
  return t.value.downloadDefault;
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

function setLang(next: Lang) {
  lang.value = next;
  try {
    localStorage.setItem("waluna_site_lang", next);
  } catch {
    // Ignore storage errors
  }
}

let gsapCtx: gsap.Context | null = null;
let gsapMm: gsap.MatchMedia | null = null;

onMounted(async () => {
  try {
    const saved = localStorage.getItem("waluna_site_lang");
    if (saved === "pt" || saved === "en") {
      lang.value = saved;
    } else if (!navigator.language.toLowerCase().startsWith("pt")) {
      lang.value = "en";
    }
  } catch {
    // Default pt
  }

  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes("android")) {
    detectedPlatform.value = "android";
  } else if (ua.includes("windows")) {
    detectedPlatform.value = "windows";
  }

  gsap.registerPlugin(ScrollTrigger);

  if (rootRef.value) {
    gsapMm = gsap.matchMedia();
    gsapMm.add("(prefers-reduced-motion: no-preference)", () => {
      gsapCtx = gsap.context(() => {
        const heroTl = gsap.timeline({
          defaults: { ease: "power3.out", clearProps: "transform,opacity" },
        });
        heroTl
          .from(".anim-logo", { y: 14, opacity: 0, duration: 0.45 })
          .from(".anim-title", { y: 16, opacity: 0, duration: 0.45 }, "-=0.3")
          .from(".anim-actions", { y: 12, opacity: 0, duration: 0.4 }, "-=0.28")
          .from(".anim-stage", { y: 24, scale: 0.975, opacity: 0, duration: 0.6 }, "-=0.24");

        gsap.to(".hero-window-img", {
          y: -18,
          scale: 1.015,
          ease: "none",
          scrollTrigger: {
            trigger: ".anim-stage",
            start: "top 85%",
            end: "bottom 15%",
            scrub: 0.55,
            invalidateOnRefresh: true,
          },
        });

        gsap.utils.toArray<HTMLElement>(".cinema-scene").forEach((scene) => {
          const head = scene.querySelector(".scene-head");
          const frame = scene.querySelector(".scene-frame");
          if (head) {
            gsap.from(head, {
              y: 20,
              opacity: 0,
              duration: 0.55,
              ease: "power3.out",
              clearProps: "transform,opacity",
              scrollTrigger: {
                trigger: scene,
                start: "top 88%",
                once: true,
              },
            });
          }
          if (frame) {
            gsap.from(frame, {
              y: 30,
              scale: 0.97,
              opacity: 0,
              duration: 0.72,
              ease: "power3.out",
              clearProps: "transform,opacity",
              scrollTrigger: {
                trigger: scene,
                start: "top 84%",
                once: true,
              },
            });
          }
        });
      }, rootRef.value!);
    });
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
    const winAsset = assets.find(
      (a) =>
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
    // Fallback to /releases/latest
  }
});

onUnmounted(() => {
  gsapCtx?.revert();
  gsapMm?.revert();
});
</script>

<template>
  <main ref="rootRef" class="waluna-landing">
    <div class="lang-switch" role="group" aria-label="Language">
      <button
        type="button"
        class="lang-btn"
        :class="{ active: lang === 'pt' }"
        :aria-pressed="lang === 'pt'"
        @click="setLang('pt')"
      >
        PT
      </button>
      <button
        type="button"
        class="lang-btn"
        :class="{ active: lang === 'en' }"
        :aria-pressed="lang === 'en'"
        @click="setLang('en')"
      >
        EN
      </button>
    </div>

    <!-- HERO: CENTERED WALUNA LOGO + WINDOWED HOME SHOWCASE -->
    <section class="hero">
      <div class="hero-ambient" aria-hidden="true" />

      <div class="hero-center">
        <a :href="withBase('/')" class="brand-mark anim-logo" aria-label="Waluna">
          <img :src="withBase('/logo.svg')" alt="Waluna" width="248" height="100" />
        </a>

        <h1 class="hero-title anim-title">
          <span>{{ t.headlinePrimary }}</span>
          <span class="hero-title-muted">{{ t.headlineSecondary }}</span>
        </h1>

        <div class="hero-actions anim-actions">
          <a
            class="cta-primary"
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

          <a class="cta-secondary" :href="withBase('/guide/getting-started.html')">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
              <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
            </svg>
            <span>{{ t.wikiCta }}</span>
          </a>
        </div>

        <div class="platform-icons anim-actions" aria-label="Platforms">
          <span class="plat">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 5.5 10.5 4.4v7.1H3V5.5Zm8.8-1.3L21 3v8.5h-9.2V4.2ZM3 12.8h7.5v7.1L3 18.8v-6Zm8.8 0H21V21l-9.2-1.3v-6.9Z" />
            </svg>
            <span>Windows</span>
          </span>
          <span class="plat">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="6" y="3" width="12" height="18" rx="2.5" />
              <path d="M10.5 17.5h3" />
            </svg>
            <span>Android</span>
          </span>
          <span class="plat">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="4" y="5" width="16" height="5.5" rx="1.5" />
              <rect x="4" y="13.5" width="16" height="5.5" rx="1.5" />
              <circle cx="7.5" cy="7.75" r="0.8" />
              <circle cx="7.5" cy="16.25" r="0.8" />
            </svg>
            <span>Waluna Server</span>
          </span>
        </div>
      </div>

      <figure class="hero-stage anim-stage">
        <img
          :src="withBase('/screenshots/stage-home.png')"
          :alt="t.heroAlt"
          class="hero-window-img"
          width="1600"
          height="960"
        />
      </figure>
    </section>

    <!-- 5 UNIQUE WINDOWED CINEMA SCENES (ZERO REPEATED SCREENSHOTS) -->
    <section class="scenes">
      <article v-for="scene in t.scenes" :key="scene.id" class="cinema-scene">
        <header class="scene-head">
          <span class="scene-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <template v-if="scene.icon === 'player'">
                <polygon points="7 5 19 12 7 19 7 5" />
              </template>
              <template v-else-if="scene.icon === 'continue'">
                <circle cx="12" cy="12" r="9" />
                <polyline points="12 7 12 12 15.5 14" />
              </template>
              <template v-else-if="scene.icon === 'info'">
                <rect x="3" y="4" width="18" height="16" rx="2.5" />
                <path d="M8 9h8" />
                <path d="M8 13h5" />
              </template>
              <template v-else-if="scene.icon === 'library'">
                <rect x="3" y="3" width="7" height="7" rx="1.5" />
                <rect x="14" y="3" width="7" height="7" rx="1.5" />
                <rect x="3" y="14" width="7" height="7" rx="1.5" />
                <rect x="14" y="14" width="7" height="7" rx="1.5" />
              </template>
              <template v-else>
                <path d="m8 8-4 4 4 4" />
                <path d="m16 8 4 4-4 4" />
                <path d="m13.5 5-3 14" />
              </template>
            </svg>
          </span>
          <h2>{{ scene.title }}</h2>
          <p>{{ scene.caption }}</p>
        </header>

        <div class="scene-frame">
          <img
            :src="withBase(scene.src)"
            :alt="scene.alt"
            loading="lazy"
            width="1600"
            height="960"
          />
        </div>
      </article>
    </section>

    <!-- ULTRA-MINIMAL CENTERED FOOTER -->
    <footer class="minimal-footer">
      <nav class="footer-links" aria-label="Links">
        <a href="https://github.com/kyl8/waluna" target="_blank" rel="noreferrer">GitHub</a>
        <a href="https://github.com/kyl8/waluna-extensions" target="_blank" rel="noreferrer">{{ t.footer.extensions }}</a>
        <a :href="withBase('/guide/getting-started.html')">{{ t.footer.wiki }}</a>
        <a :href="release.url" target="_blank" rel="noreferrer">{{ t.footer.releases }}</a>
        <a :href="withBase('/llms.txt')" target="_blank">llms.txt</a>
      </nav>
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
  font-family: var(--w-font-sans);
  overflow-x: clip;
}

.lang-switch {
  position: fixed;
  top: 20px;
  right: 24px;
  z-index: 30;
  display: inline-flex;
  gap: 2px;
  padding: 3px;
  border-radius: 999px;
  background: var(--w-surface);
}

.lang-btn {
  border: 0;
  background: transparent;
  color: var(--w-ink-subtle);
  font-family: var(--w-font-display);
  font-size: 11.5px;
  font-weight: 600;
  padding: 5px 10px;
  border-radius: 999px;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease;
}

.lang-btn:hover {
  color: var(--w-ink);
}

.lang-btn.active {
  background: var(--w-surface-active);
  color: var(--w-ink);
}

/* HERO */
.hero {
  position: relative;
  width: 100%;
  max-width: 1220px;
  margin: 0 auto;
  padding: clamp(64px, 10vh, 112px) 24px 0;
}

.hero-ambient {
  position: absolute;
  top: -120px;
  left: 50%;
  transform: translateX(-50%);
  width: min(820px, 90%);
  height: 420px;
  background: radial-gradient(
    ellipse at center,
    rgba(244, 244, 245, 0.05) 0%,
    rgba(244, 244, 245, 0.01) 48%,
    transparent 74%
  );
  pointer-events: none;
}

.hero-center {
  position: relative;
  z-index: 1;
  max-width: 600px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}

.brand-mark {
  display: inline-flex;
  justify-content: center;
  text-decoration: none;
  margin-bottom: clamp(26px, 4vh, 40px);
}

.brand-mark img {
  display: block;
  width: clamp(176px, 22vw, 242px);
  height: auto;
}

.hero-title {
  margin: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  font-family: var(--w-font-display);
  font-size: clamp(2.15rem, 4.6vw, 3.45rem);
  font-weight: 600;
  line-height: 1.08;
  letter-spacing: -0.035em;
  color: var(--w-ink);
  overflow-wrap: break-word;
  min-width: 0;
}

.hero-title-muted {
  color: var(--w-ink-muted);
}

.hero-actions {
  margin-top: 28px;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
}

.cta-primary,
.cta-secondary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  height: 46px;
  padding: 0 24px;
  border-radius: 10px;
  font-family: var(--w-font-display);
  font-size: 14px;
  font-weight: 500;
  text-decoration: none !important;
  transition: background-color 150ms ease, transform 150ms ease, color 150ms ease;
}

.cta-primary {
  background: var(--w-cta-bg);
  color: var(--w-cta-ink) !important;
  font-weight: 600;
}

.cta-primary:hover {
  background: var(--w-cta-hover);
  transform: translateY(-1px);
}

.cta-secondary {
  background: var(--w-surface);
  color: var(--w-ink) !important;
}

.cta-secondary:hover {
  background: var(--w-surface-hover);
  transform: translateY(-1px);
}

.cta-primary svg,
.cta-secondary svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.9;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.platform-icons {
  margin-top: 26px;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 22px;
}

.plat {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 13px;
  color: var(--w-ink-subtle);
}

.plat svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.plat:first-child svg {
  fill: currentColor;
  stroke: none;
}

.hero-stage {
  margin: clamp(36px, 6vh, 64px) auto 0;
  max-width: 1140px;
}

.hero-window-img {
  display: block;
  width: 100%;
  height: auto;
  border-radius: 14px;
}

/* UNIQUE CINEMA SCENES */
.scenes {
  max-width: 1140px;
  margin: clamp(84px, 12vh, 148px) auto 0;
  padding: 0 24px;
  display: flex;
  flex-direction: column;
  gap: clamp(92px, 13vh, 152px);
}

.cinema-scene {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 26px;
}

.scene-head {
  max-width: 480px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.scene-icon {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 10px;
  background: var(--w-surface);
  color: var(--w-ink);
  margin-bottom: 4px;
}

.scene-icon svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.scene-head h2 {
  margin: 0;
  font-family: var(--w-font-display);
  font-size: clamp(1.45rem, 2.7vw, 2rem);
  font-weight: 600;
  letter-spacing: -0.03em;
  line-height: 1.15;
  color: var(--w-ink);
}

.scene-head p {
  margin: 0;
  font-size: 14.5px;
  line-height: 1.6;
  color: var(--w-ink-muted);
}

.scene-frame {
  width: 100%;
}

.scene-frame img {
  display: block;
  width: 100%;
  height: auto;
  border-radius: 14px;
}

/* ULTRA-MINIMAL FOOTER */
.minimal-footer {
  max-width: 960px;
  margin: clamp(80px, 11vh, 128px) auto 0;
  padding: 24px 24px 48px;
  text-align: center;
}

.footer-links {
  display: inline-flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 22px;
  font-size: 13px;
}

.footer-links a {
  color: var(--w-ink-subtle);
  text-decoration: none;
  transition: color 140ms ease;
}

.footer-links a:hover {
  color: var(--w-ink);
}

@media (max-width: 720px) {
  .lang-switch {
    top: 14px;
    right: 16px;
  }

  .hero {
    padding: 64px 16px 0;
  }

  .hero-actions {
    flex-direction: column;
    width: 100%;
    max-width: 280px;
  }

  .cta-primary,
  .cta-secondary {
    width: 100%;
  }

  .scenes {
    padding: 0 16px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .lang-btn,
  .cta-primary,
  .cta-secondary,
  .footer-links a {
    transition: none;
  }
}
</style>
