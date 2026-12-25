<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { withBase } from "vitepress";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

type Lang = "pt" | "en";
type ShotId = "player" | "continue" | "home" | "library" | "catalog" | "marketplace";

interface ReleaseInfo {
  tag: string;
  url: string;
  windowsUrl: string | null;
  androidUrl: string | null;
}

interface CopyBundle {
  headlinePrimary: string;
  headlineSecondary: string;
  subtitle: string;
  downloadWin: string;
  downloadAndroid: string;
  downloadDefault: string;
  docsCta: string;
  shots: Record<ShotId, { label: string; alt: string }>;
  scenes: {
    playerTitle: string;
    playerDesc: string;
    continueTitle: string;
    continueDesc: string;
    ecosystemTitle: string;
    ecosystemDesc: string;
  };
  icons: {
    mpv: string;
    anilist: string;
    skip: string;
    mobile: string;
    sources: string;
    plugins: string;
  };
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
    subtitle: "Player nativo, biblioteca sincronizada e extensões abertas.",
    downloadWin: "Baixar para Windows",
    downloadAndroid: "Baixar para Android",
    downloadDefault: "Baixar Waluna",
    docsCta: "Wiki",
    shots: {
      player: { label: "Player", alt: "Player nativo libmpv do Waluna em tela limpa" },
      continue: { label: "Continuar", alt: "Seção Continuar Assistindo do Waluna" },
      home: { label: "Início", alt: "Tela inicial do Waluna com destaque da temporada" },
      library: { label: "Biblioteca", alt: "Biblioteca sincronizada com AniList no Waluna" },
      catalog: { label: "Catálogo", alt: "Catálogo de animes em alta no Waluna" },
      marketplace: { label: "Extensões", alt: "Marketplace de sources e plugins do Waluna" },
    },
    scenes: {
      playerTitle: "Cinema nativo com libmpv",
      playerDesc: "Miniplayer arrastável, legendas ASS nítidas e pulo automático de abertura.",
      continueTitle: "Sempre de onde você parou",
      continueDesc: "Progresso local e sincronização bidirecional automática com sua conta AniList.",
      ecosystemTitle: "Aberto para suas extensões",
      ecosystemDesc: "Sources em QuickJS, plugins em Lua 5.4 e servidor local direto no Android.",
    },
    icons: {
      mpv: "libmpv nativo",
      anilist: "Sync AniList",
      skip: "Pulo de abertura",
      mobile: "Android e Server",
      sources: "Sources JS",
      plugins: "Plugins Lua",
    },
    footer: {
      extensions: "Extensões",
      wiki: "Wiki",
      releases: "Releases",
    },
  },
  en: {
    headlinePrimary: "Your anime.",
    headlineSecondary: "Your way.",
    subtitle: "Native player, synced library, and open extensions.",
    downloadWin: "Download for Windows",
    downloadAndroid: "Download for Android",
    downloadDefault: "Download Waluna",
    docsCta: "Docs",
    shots: {
      player: { label: "Player", alt: "Waluna native libmpv player interface" },
      continue: { label: "Continue", alt: "Waluna Continue Watching row" },
      home: { label: "Home", alt: "Waluna home screen with featured seasonal banner" },
      library: { label: "Library", alt: "Waluna AniList synced library" },
      catalog: { label: "Catalog", alt: "Waluna trending anime catalog" },
      marketplace: { label: "Extensions", alt: "Waluna sources and plugins marketplace" },
    },
    scenes: {
      playerTitle: "Native cinema with libmpv",
      playerDesc: "Draggable miniplayer, crisp ASS subtitles, and automatic intro skipping.",
      continueTitle: "Right where you left off",
      continueDesc: "Local progress tracking with automatic two way AniList sync.",
      ecosystemTitle: "Built to be extended",
      ecosystemDesc: "QuickJS sources, Lua 5.4 plugins, and standalone Android server.",
    },
    icons: {
      mpv: "Native libmpv",
      anilist: "AniList Sync",
      skip: "Intro Skip",
      mobile: "Android & Server",
      sources: "JS Sources",
      plugins: "Lua Plugins",
    },
    footer: {
      extensions: "Extensions",
      wiki: "Docs",
      releases: "Releases",
    },
  },
};

const rootRef = ref<HTMLElement | null>(null);
const lang = ref<Lang>("pt");
const activeShot = ref<ShotId>("player");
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

const shotOrder: ReadonlyArray<{ id: ShotId; src: string }> = [
  { id: "player", src: "/screenshots/player.png" },
  { id: "continue", src: "/screenshots/continue.png" },
  { id: "home", src: "/screenshots/home.png" },
  { id: "library", src: "/screenshots/library.png" },
  { id: "catalog", src: "/screenshots/catalog.png" },
  { id: "marketplace", src: "/screenshots/marketplace.png" },
];

const currentShotSrc = computed(
  () => shotOrder.find((s) => s.id === activeShot.value)?.src ?? "/screenshots/player.png",
);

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
          .from(".anim-title", { y: 16, opacity: 0, duration: 0.45 }, "-=0.32")
          .from(".anim-sub", { y: 12, opacity: 0, duration: 0.4 }, "-=0.32")
          .from(".anim-actions", { y: 12, opacity: 0, duration: 0.4 }, "-=0.3")
          .from(".anim-stage", { y: 24, scale: 0.975, opacity: 0, duration: 0.6 }, "-=0.28");

        gsap.to(".stage-parallax", {
          y: -16,
          scale: 1.012,
          ease: "none",
          scrollTrigger: {
            trigger: ".anim-stage",
            start: "top 85%",
            end: "bottom 15%",
            scrub: 0.5,
            invalidateOnRefresh: true,
          },
        });

        gsap.utils.toArray<HTMLElement>(".cinema-scene").forEach((scene) => {
          const media = scene.querySelector(".scene-media");
          const caption = scene.querySelector(".scene-caption");
          if (caption) {
            gsap.from(caption, {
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
          if (media) {
            gsap.from(media, {
              y: 28,
              scale: 0.97,
              opacity: 0,
              duration: 0.7,
              ease: "power3.out",
              clearProps: "transform,opacity",
              scrollTrigger: {
                trigger: scene,
                start: "top 85%",
                once: true,
              },
            });
          }
        });

        gsap.from(".icon-pill", {
          y: 14,
          opacity: 0,
          duration: 0.45,
          stagger: 0.05,
          ease: "power3.out",
          clearProps: "transform,opacity",
          scrollTrigger: {
            trigger: ".icon-strip",
            start: "top 90%",
            once: true,
          },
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
    <!-- MINIMAL FLOATING LANG SWITCHER ONLY (NO NAVBAR) -->
    <div class="lang-switch" role="group" aria-label="Idioma / Language">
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

    <!-- HERO: CENTERED WALUNA LOGO + PURE MONOCHROME FOCUS -->
    <section class="hero">
      <div class="hero-ambient" aria-hidden="true" />

      <div class="hero-center">
        <a :href="withBase('/')" class="brand-mark anim-logo" aria-label="Waluna">
          <img :src="withBase('/logo.svg')" alt="Waluna" width="240" height="96" />
        </a>

        <h1 class="hero-title anim-title">
          <span>{{ t.headlinePrimary }}</span>
          <span class="hero-title-muted">{{ t.headlineSecondary }}</span>
        </h1>

        <p class="hero-subtitle anim-sub">
          {{ t.subtitle }}
        </p>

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
            <span>{{ t.docsCta }}</span>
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

      <!-- INTERACTIVE REAL WINDOWED STAGE -->
      <figure class="stage anim-stage">
        <div class="stage-frame stage-parallax">
          <img
            :key="activeShot"
            :src="withBase(currentShotSrc)"
            :alt="t.shots[activeShot].alt"
            class="stage-img"
            width="1600"
            height="900"
          />
        </div>

        <nav class="shot-bar" aria-label="Telas do Waluna">
          <button
            v-for="item in shotOrder"
            :key="item.id"
            type="button"
            class="shot-btn"
            :class="{ active: activeShot === item.id }"
            :aria-pressed="activeShot === item.id"
            @click="activeShot = item.id"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <template v-if="item.id === 'player'">
                <polygon points="7 5 19 12 7 19 7 5" />
              </template>
              <template v-else-if="item.id === 'continue'">
                <circle cx="12" cy="12" r="9" />
                <polyline points="12 7 12 12 15.5 14" />
              </template>
              <template v-else-if="item.id === 'home'">
                <path d="M3 10.5 12 3l9 7.5" />
                <path d="M5 9.5V20h14V9.5" />
              </template>
              <template v-else-if="item.id === 'info'">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 16v-4" />
                <path d="M12 8h.01" />
              </template>
              <template v-else-if="item.id === 'library'">
                <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
              </template>
              <template v-else-if="item.id === 'catalog'">
                <rect x="3" y="3" width="7" height="7" rx="1.5" />
                <rect x="14" y="3" width="7" height="7" rx="1.5" />
                <rect x="3" y="14" width="7" height="7" rx="1.5" />
                <rect x="14" y="14" width="7" height="7" rx="1.5" />
              </template>
              <template v-else>
                <path d="M12 3v4a2 2 0 1 0 2 2h4" />
                <path d="M4 7a2 2 0 0 1 2-2h4v3a2 2 0 1 0 2 2v9H6a2 2 0 0 1-2-2V7Z" />
                <path d="M13 19h5a2 2 0 0 0 2-2v-5h-3a2 2 0 1 1-2-2" />
              </template>
            </svg>
            <span>{{ t.shots[item.id].label }}</span>
          </button>
        </nav>
      </figure>
    </section>

    <!-- CINEMA SCROLL SCENES -->
    <section class="scenes">
      <article class="cinema-scene">
        <header class="scene-caption">
          <span class="scene-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <polygon points="7 5 19 12 7 19 7 5" />
            </svg>
          </span>
          <h2>{{ t.scenes.playerTitle }}</h2>
          <p>{{ t.scenes.playerDesc }}</p>
        </header>
        <div class="scene-media">
          <img
            :src="withBase('/screenshots/player.png')"
            :alt="t.shots.player.alt"
            loading="lazy"
            width="1600"
            height="900"
          />
        </div>
      </article>

      <article class="cinema-scene">
        <header class="scene-caption">
          <span class="scene-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="9" />
              <polyline points="12 7 12 12 15.5 14" />
            </svg>
          </span>
          <h2>{{ t.scenes.continueTitle }}</h2>
          <p>{{ t.scenes.continueDesc }}</p>
        </header>
        <div class="scene-media">
          <img
            :src="withBase('/screenshots/continue.png')"
            :alt="t.shots.continue.alt"
            loading="lazy"
            width="1600"
            height="900"
          />
        </div>
      </article>

      <article class="cinema-scene">
        <header class="scene-caption">
          <span class="scene-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="m8 8-4 4 4 4" />
              <path d="m16 8 4 4-4 4" />
              <path d="m13.5 5-3 14" />
            </svg>
          </span>
          <h2>{{ t.scenes.ecosystemTitle }}</h2>
          <p>{{ t.scenes.ecosystemDesc }}</p>
        </header>
        <div class="scene-media">
          <img
            :src="withBase('/screenshots/marketplace.png')"
            :alt="t.shots.marketplace.alt"
            loading="lazy"
            width="1600"
            height="900"
          />
        </div>
      </article>
    </section>

    <!-- ICON-DRIVEN CAPABILITY STRIP (ZERO CARDS, ZERO BORDERS) -->
    <section class="icon-strip" aria-label="Recursos">
      <div class="icon-grid">
        <div class="icon-pill">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="2.5" y="4.5" width="19" height="15" rx="2.5" />
            <polygon points="10 9 15.5 12 10 15 10 9" />
          </svg>
          <span>{{ t.icons.mpv }}</span>
        </div>

        <div class="icon-pill">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M21 12a9 9 0 0 1-15.5 6.3L3 16" />
            <path d="M3 12a9 9 0 0 1 15.5-6.3L21 8" />
            <path d="M3 20v-4h4" />
            <path d="M21 4v4h-4" />
          </svg>
          <span>{{ t.icons.anilist }}</span>
        </div>

        <div class="icon-pill">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <polygon points="5 6 13 12 5 18 5 6" />
            <polygon points="13 6 21 12 13 18 13 6" />
          </svg>
          <span>{{ t.icons.skip }}</span>
        </div>

        <div class="icon-pill">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="6" y="3" width="12" height="18" rx="2.5" />
            <path d="M10.5 17.5h3" />
          </svg>
          <span>{{ t.icons.mobile }}</span>
        </div>

        <a :href="withBase('/sources/guide.html')" class="icon-pill icon-link">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M3 12h18" />
            <path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18Z" />
          </svg>
          <span>{{ t.icons.sources }}</span>
        </a>

        <a :href="withBase('/plugins/overview.html')" class="icon-pill icon-link">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m8 8-4 4 4 4" />
            <path d="m16 8 4 4-4 4" />
            <path d="m13.5 5-3 14" />
          </svg>
          <span>{{ t.icons.plugins }}</span>
        </a>
      </div>
    </section>

    <!-- ULTRA-MINIMALIST CENTERED FOOTER -->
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
  overflow-x: clip;
}

/* FLOATING LANGUAGE TOGGLE (NO NAVBAR) */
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
  max-width: 1180px;
  margin: 0 auto;
  padding: clamp(64px, 11vh, 118px) 24px 0;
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
    rgba(244, 244, 245, 0.055) 0%,
    rgba(244, 244, 245, 0.012) 48%,
    transparent 74%
  );
  pointer-events: none;
}

.hero-center {
  position: relative;
  z-index: 1;
  max-width: 620px;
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
  margin-bottom: clamp(28px, 4.5vh, 44px);
}

.brand-mark img {
  display: block;
  width: clamp(168px, 22vw, 232px);
  height: auto;
}

.hero-title {
  margin: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  font-family: var(--w-font-sans);
  font-size: clamp(2.15rem, 4.8vw, 3.55rem);
  font-weight: 700;
  line-height: 1.06;
  letter-spacing: -0.04em;
  color: var(--w-ink);
  overflow-wrap: break-word;
  min-width: 0;
}

.hero-title-muted {
  color: var(--w-ink-muted);
}

.hero-subtitle {
  margin: 18px auto 0;
  max-width: 44ch;
  font-size: clamp(0.98rem, 1.4vw, 1.08rem);
  line-height: 1.55;
  color: var(--w-ink-subtle);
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
  font-size: 14.5px;
  font-weight: 600;
  text-decoration: none !important;
  transition: background-color 150ms ease, transform 150ms ease, color 150ms ease;
}

.cta-primary {
  background: var(--w-cta-bg);
  color: var(--w-cta-ink) !important;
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
  width: 17px;
  height: 17px;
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

/* INTERACTIVE SCREENSHOT STAGE */
.stage {
  margin: clamp(44px, 7vh, 72px) auto 0;
  max-width: 1080px;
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
  animation: shotSwap 260ms cubic-bezier(0.22, 1, 0.36, 1);
}

@keyframes shotSwap {
  from {
    opacity: 0.4;
    transform: translateY(4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.shot-bar {
  margin-top: 22px;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 6px;
}

.shot-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  border: 0;
  background: transparent;
  color: var(--w-ink-subtle);
  font-size: 13px;
  font-weight: 500;
  padding: 8px 14px;
  border-radius: 999px;
  cursor: pointer;
  transition: background-color 150ms ease, color 150ms ease;
}

.shot-btn svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.shot-btn:hover {
  color: var(--w-ink);
}

.shot-btn.active {
  background: var(--w-surface-hover);
  color: var(--w-ink);
}

/* CINEMA SCROLL SCENES */
.scenes {
  max-width: 1080px;
  margin: clamp(96px, 14vh, 160px) auto 0;
  padding: 0 24px;
  display: flex;
  flex-direction: column;
  gap: clamp(96px, 14vh, 160px);
}

.cinema-scene {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 32px;
}

.scene-caption {
  max-width: 520px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.scene-icon {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  background: var(--w-surface);
  color: var(--w-ink);
  margin-bottom: 4px;
}

.scene-icon svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.scene-caption h2 {
  margin: 0;
  font-size: clamp(1.5rem, 3vw, 2.1rem);
  font-weight: 700;
  letter-spacing: -0.03em;
  line-height: 1.15;
  color: var(--w-ink);
}

.scene-caption p {
  margin: 0;
  font-size: 15px;
  line-height: 1.6;
  color: var(--w-ink-muted);
}

.scene-media {
  width: 100%;
  border-radius: 16px;
  overflow: hidden;
  background: var(--w-surface);
  box-shadow: var(--w-shadow-cinema);
}

.scene-media img {
  display: block;
  width: 100%;
  height: auto;
}

/* ICON CAPABILITY STRIP */
.icon-strip {
  max-width: 820px;
  margin: clamp(88px, 12vh, 140px) auto 0;
  padding: 0 24px;
}

.icon-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
}

.icon-pill {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 16px 18px;
  border-radius: 12px;
  background: var(--w-surface);
  font-size: 13.5px;
  font-weight: 500;
  color: var(--w-ink-muted);
  text-decoration: none !important;
  transition: background-color 150ms ease, color 150ms ease;
}

.icon-pill svg {
  width: 17px;
  height: 17px;
  flex-shrink: 0;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.75;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.icon-link:hover {
  background: var(--w-surface-hover);
  color: var(--w-ink);
}

/* ULTRA-MINIMAL FOOTER */
.minimal-footer {
  max-width: 960px;
  margin: clamp(80px, 11vh, 128px) auto 0;
  padding: 28px 24px 48px;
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
    padding: 68px 18px 0;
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

  .stage-frame,
  .scene-media {
    border-radius: 12px;
  }

  .scenes {
    padding: 0 18px;
  }

  .icon-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (prefers-reduced-motion: reduce) {
  .stage-img {
    animation: none;
  }

  .lang-btn,
  .cta-primary,
  .cta-secondary,
  .shot-btn,
  .icon-pill,
  .footer-links a {
    transition: none;
  }
}
</style>
