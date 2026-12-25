<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { withBase } from "vitepress";

type ShowcaseTab = "desktop" | "mobile" | "roku";

interface ReleaseInfo {
  tag: string;
  url: string;
  publishedAt?: string;
}

const activeTab = ref<ShowcaseTab>("desktop");
const copiedSnippet = ref(false);
const release = ref<ReleaseInfo>({
  tag: "v0.1.14",
  url: "https://github.com/kyl8/waluna/releases/latest",
});

const downloadUrl = computed(() => release.value.url);

onMounted(async () => {
  try {
    const res = await fetch(
      "https://api.github.com/repos/kyl8/waluna/releases/latest",
      { headers: { Accept: "application/vnd.github+json" } },
    );
    if (!res.ok) return;
    const data = await res.json();
    if (data?.tag_name && data?.html_url) {
      release.value = {
        tag: String(data.tag_name),
        url: String(data.html_url),
        publishedAt: data.published_at,
      };
    }
  } catch {
    // Fallback to /releases/latest
  }
});

const devSnippet = `export default {
  id: "meu-catalogo",

  async search(query, ctx) {
    const res = ctx.http.get("https://site.exemplo/busca?q=" + encodeURIComponent(query));
    const doc = waluna.html.parse(res.text);

    return doc.select("article.anime-card").map((card) => {
      const link = card.first("a");
      const meta = waluna.media.parseTitle(card.first("h3")?.text() || "");
      return {
        id: link?.attr("href") || "",
        title: meta.title || card.first("h3")?.text()?.trim() || "",
        url: link?.attr("href") || "",
        image: card.first("img")?.attr("src") || null,
      };
    });
  },
};`;

async function copySnippet() {
  try {
    await navigator.clipboard.writeText(devSnippet);
    copiedSnippet.value = true;
    setTimeout(() => {
      copiedSnippet.value = false;
    }, 1800);
  } catch {
    // Ignore clipboard failure
  }
}

const platforms = [
  { label: "Windows", detail: "Instalador & Portátil" },
  { label: "Android", detail: "App nativo Compose" },
  { label: "Waluna Server", detail: "Standalone no celular" },
  { label: "Roku TV", detail: "Waluna Receiver" },
];

const showcaseTabs: { id: ShowcaseTab; label: string; caption: string }[] = [
  {
    id: "desktop",
    label: "Desktop",
    caption: "Player nativo libmpv, miniplayer arrastável, catálogo e perfis em uma interface silenciosa.",
  },
  {
    id: "mobile",
    label: "Mobile & Server",
    caption: "Conecta ao PC pela LAN ou roda 100% standalone no celular escolhendo automaticamente o menor ping.",
  },
  {
    id: "roku",
    label: "Roku TV",
    caption: "Descoberta automática na rede local para assistir sua biblioteca direto no controle remoto.",
  },
];

const bentoCards = [
  {
    tag: "REPRODUÇÃO",
    title: "Player nativo (libmpv / libVLC)",
    description:
      "Miniplayer arrastável, PiP automático, curva de volume exponencial, skip de abertura/encerramento e filtros de filler.",
  },
  {
    tag: "EXTENSÍVEL",
    title: "Ecossistema aberto (waluna.*)",
    description:
      "Marketplace conectado ao waluna-extensions, Sources JS em QuickJS e Plugins Lua 5.4 com permissões granulares.",
  },
  {
    tag: "IDENTIDADE",
    title: "Perfis & Sync Bidirecional AniList",
    description:
      "Múltiplos perfis locais, estatísticas, heatmap de atividade, cartão exportável PNG/GIF e resolução automática de conflitos.",
  },
  {
    tag: "MULTI-TELA",
    title: "Em qualquer tela",
    description:
      "Desktop, Android conectado ao PC ou 100% standalone com o Waluna Server, além do Waluna Receiver na Roku TV.",
  },
];
</script>

<template>
  <div class="waluna-home">
    <div class="home-glow" aria-hidden="true" />

    <!-- HERO -->
    <section class="hero-section">
      <div class="hero-inner">
        <a
          class="release-pill"
          :href="downloadUrl"
          target="_blank"
          rel="noreferrer"
        >
          <span class="release-dot" aria-hidden="true" />
          <span class="release-tag">{{ release.tag }}</span>
          <span class="release-sep">·</span>
          <span class="release-text">Última versão disponível</span>
          <span class="release-arrow" aria-hidden="true">→</span>
        </a>

        <div class="hero-brand">
          <img
            class="hero-mascot"
            :src="withBase('/mascot.gif')"
            alt="Mascote do Waluna"
            width="52"
            height="52"
          />
          <img
            class="hero-wordmark"
            :src="withBase('/logo.svg')"
            alt="Waluna"
            width="160"
            height="64"
          />
        </div>

        <h1 class="hero-title">
          Seus animes, no seu ritmo.<br />
          <span class="hero-title-muted">Rápido, local e extensível.</span>
        </h1>

        <p class="hero-subtitle">
          Player nativo, biblioteca sincronizada com o AniList e um ecossistema aberto
          de Sources e Plugins — no PC, no celular e na TV.
        </p>

        <div class="hero-actions">
          <a
            class="btn-primary"
            :href="downloadUrl"
            target="_blank"
            rel="noreferrer"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 3v12" />
              <path d="m7 10 5 5 5-5" />
              <path d="M4 19h16" />
            </svg>
            <span>Baixar Waluna</span>
          </a>
          <a class="btn-secondary" :href="withBase('/guide/getting-started.html')">
            <span>Ler documentação</span>
          </a>
        </div>

        <div class="platform-strip" aria-label="Plataformas suportadas">
          <div v-for="p in platforms" :key="p.label" class="platform-pill">
            <span class="platform-name">{{ p.label }}</span>
            <span class="platform-detail">{{ p.detail }}</span>
          </div>
        </div>
      </div>
    </section>

    <!-- VISUAL SHOWCASE -->
    <section class="showcase-section" aria-label="Prévia do aplicativo">
      <div class="section-shell">
        <div class="showcase-header">
          <div class="showcase-tabs" role="tablist">
            <button
              v-for="tab in showcaseTabs"
              :key="tab.id"
              role="tab"
              type="button"
              class="showcase-tab"
              :class="{ active: activeTab === tab.id }"
              :aria-selected="activeTab === tab.id"
              @click="activeTab = tab.id"
            >
              {{ tab.label }}
            </button>
          </div>
          <p class="showcase-caption">
            {{ showcaseTabs.find((t) => t.id === activeTab)?.caption }}
          </p>
        </div>

        <div class="showcase-stage">
          <!-- DESKTOP PREVIEW -->
          <div v-if="activeTab === 'desktop'" class="mock-desktop">
            <div class="mock-topbar">
              <div class="mock-dots">
                <span /><span /><span />
              </div>
              <div class="mock-url">waluna · libmpv · 127.0.0.1:8080</div>
              <div class="mock-status-chip">
                <span class="dot-ok" /> AniList sincronizado
              </div>
            </div>

            <div class="mock-desktop-body">
              <aside class="mock-rail">
                <span class="rail-item active">Início</span>
                <span class="rail-item">Catálogo</span>
                <span class="rail-item">Biblioteca</span>
                <span class="rail-item">Extensões</span>
                <span class="rail-item">Perfil</span>
              </aside>

              <div class="mock-canvas">
                <div class="mock-hero-card">
                  <div class="mock-hero-meta">
                    <span class="mock-badge">CONTINUAR ASSISTINDO</span>
                    <h3>Sousou no Frieren</h3>
                    <p>Episódio 12 · 1080p HLS · Skip OP disponível</p>
                    <div class="mock-btn-row">
                      <span class="mock-play-btn">▶ Retomar 14:22</span>
                      <span class="mock-ghost-btn">Detalhes</span>
                    </div>
                  </div>
                  <div class="mock-miniplayer">
                    <div class="mini-head">
                      <span>Miniplayer · libmpv</span>
                      <span>85s skip</span>
                    </div>
                    <div class="mini-progress">
                      <div class="mini-bar" />
                    </div>
                  </div>
                </div>

                <div class="mock-row-cards">
                  <div class="mock-poster">
                    <div class="poster-art poster-1" />
                    <span>Diários de uma Apotecária</span>
                    <small>Ep. 18 / 24</small>
                  </div>
                  <div class="mock-poster">
                    <div class="poster-art poster-2" />
                    <span>Serial Experiments Lain</span>
                    <small>Completo · ★ 10</small>
                  </div>
                  <div class="mock-poster">
                    <div class="poster-art poster-3" />
                    <span>Vinland Saga</span>
                    <small>Ep. 9 / 24</small>
                  </div>
                  <div class="mock-poster">
                    <div class="poster-art poster-4" />
                    <span>Monster</span>
                    <small>Planejado</small>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- MOBILE & SERVER PREVIEW -->
          <div v-else-if="activeTab === 'mobile'" class="mock-mobile-duo">
            <div class="phone-frame">
              <div class="phone-notch" />
              <div class="phone-header">
                <strong>Waluna</strong>
                <span class="ping-pill"><i class="dot-ok" /> Celular · 2ms</span>
              </div>
              <div class="phone-card">
                <span class="mock-badge">MULTISSERVIDOR AUTOMÁTICO</span>
                <h4>Menor latência ativa</h4>
                <p>Alterna automaticamente entre Waluna Server local e seu Desktop na LAN.</p>
              </div>
              <div class="phone-list">
                <div class="phone-row active">
                  <div>
                    <strong>Waluna Mobile</strong>
                    <small>Este celular · 127.0.0.1:8080</small>
                  </div>
                  <span class="ms-val">2 ms</span>
                </div>
                <div class="phone-row">
                  <div>
                    <strong>Waluna Desktop</strong>
                    <small>Desktop · 192.168.1.10:8080</small>
                  </div>
                  <span class="ms-val">11 ms</span>
                </div>
              </div>
            </div>

            <div class="phone-frame">
              <div class="phone-notch" />
              <div class="phone-header">
                <strong>Waluna Server</strong>
                <span class="ping-pill"><i class="dot-ok" /> Online</span>
              </div>
              <div class="server-pills">
                <span>:8080</span>
                <span>127.0.0.1</span>
                <span>LAN ativa</span>
              </div>
              <div class="server-logs">
                <div><em class="tag-ok">[OK]</em> 20:14 - Servidor iniciado na porta 8080</div>
                <div><em class="tag-net">[NET]</em> 20:14 - Cliente conectado (127.0.0.1)</div>
                <div><em class="tag-src">[SRC]</em> 20:15 - Busca em AniBunker concluída (140ms)</div>
                <div><em class="tag-info">[INFO]</em> 20:16 - Sessão OAuth renovada</div>
              </div>
            </div>
          </div>

          <!-- ROKU TV PREVIEW -->
          <div v-else class="mock-roku">
            <div class="roku-bezel">
              <div class="roku-top">
                <span class="roku-brand">WALUNA RECEIVER</span>
                <span class="roku-net"><i class="dot-ok" /> Conectado a Waluna Desktop (192.168.1.10)</span>
              </div>
              <div class="roku-stage">
                <div class="roku-focus">
                  <span class="mock-badge">SALA DE ESTAR · 1080P</span>
                  <h3>Sousou no Frieren — Episódio 12</h3>
                  <p>Use o controle remoto para navegar pela biblioteca, alternar legendas e pular a abertura.</p>
                  <div class="roku-controls">
                    <span class="roku-key active">OK · Assistir</span>
                    <span class="roku-key">Episódios</span>
                    <span class="roku-key">Legendas PT-BR</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- BENTO GRID -->
    <section class="bento-section" aria-label="Destaques">
      <div class="section-shell">
        <div class="section-heading">
          <span class="eyebrow">FEITO PARA QUEM ASSISTE</span>
          <h2>Tudo o que importa, sem ruído visual.</h2>
        </div>

        <div class="bento-grid">
          <article v-for="card in bentoCards" :key="card.title" class="bento-card">
            <span class="bento-tag">{{ card.tag }}</span>
            <h3>{{ card.title }}</h3>
            <p>{{ card.description }}</p>
          </article>
        </div>
      </div>
    </section>

    <!-- DEVELOPERS SECTION -->
    <section class="dev-section" aria-label="Para desenvolvedores">
      <div class="section-shell dev-grid">
        <div class="dev-copy">
          <span class="eyebrow">PARA DESENVOLVEDORES</span>
          <h2>Escreva uma Source em minutos com <code class="inline-api">waluna.*</code></h2>
          <p>
            Parser HTML nativo em Rust, criptografia AES/HMAC, unpacker seguro,
            resolução de IDs e armazenamento isolado já vêm prontos no runtime QuickJS
            e Lua 5.4 — com documentação completa otimizada também para agentes de IA.
          </p>

          <div class="dev-links">
            <a class="btn-primary" :href="withBase('/sources/guide.html')">
              <span>API de Sources JS</span>
            </a>
            <a class="btn-secondary" :href="withBase('/plugins/overview.html')">
              <span>API de Plugins Lua</span>
            </a>
            <a class="btn-ghost-link" :href="withBase('/llms.txt')" target="_blank">
              <span>/llms.txt ↗</span>
            </a>
          </div>
        </div>

        <div class="dev-code-card">
          <div class="code-card-head">
            <span>meu-catalogo.js · QuickJS</span>
            <button type="button" class="copy-btn" @click="copySnippet">
              {{ copiedSnippet ? "Copiado" : "Copiar" }}
            </button>
          </div>
          <pre class="code-card-pre"><code>{{ devSnippet }}</code></pre>
        </div>
      </div>
    </section>

    <!-- FOOTER -->
    <footer class="clean-footer">
      <div class="section-shell footer-inner">
        <div class="footer-brand">
          <img :src="withBase('/app-icon.svg')" alt="Waluna" width="22" height="22" />
          <span>Waluna</span>
        </div>
        <nav class="footer-links" aria-label="Links úteis">
          <a href="https://github.com/kyl8/waluna" target="_blank" rel="noreferrer">GitHub</a>
          <a href="https://github.com/kyl8/waluna-extensions" target="_blank" rel="noreferrer">waluna-extensions</a>
          <a :href="withBase('/guide/getting-started.html')">Wiki</a>
          <a href="https://github.com/kyl8/waluna/releases" target="_blank" rel="noreferrer">Releases</a>
          <a :href="withBase('/llms.txt')" target="_blank">llms.txt</a>
          <a :href="withBase('/llms-full.txt')" target="_blank">llms-full.txt</a>
        </nav>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.waluna-home {
  position: relative;
  overflow-x: clip;
  background: #09090b;
  color: #fafafa;
}

.home-glow {
  position: absolute;
  top: -180px;
  left: 50%;
  transform: translateX(-50%);
  width: min(920px, 95vw);
  height: 440px;
  background: radial-gradient(
    ellipse at center,
    rgba(255, 255, 255, 0.085) 0%,
    rgba(255, 255, 255, 0.02) 45%,
    transparent 72%
  );
  pointer-events: none;
}

.section-shell {
  width: min(1120px, 100%);
  margin: 0 auto;
  padding: 0 24px;
}

/* HERO */
.hero-section {
  position: relative;
  padding: clamp(56px, 9vh, 108px) 24px 56px;
  text-align: center;
}

.hero-inner {
  max-width: 780px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.release-pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 14px;
  border-radius: 999px;
  border: 1px solid #26262b;
  background: rgba(20, 20, 24, 0.85);
  color: #d4d4d8;
  font-size: 12.5px;
  text-decoration: none !important;
  transition: border-color 160ms ease, background-color 160ms ease;
}

.release-pill:hover {
  border-color: #3f3f46;
  background: #18181d;
  color: #fafafa;
}

.release-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: #4ade80;
  box-shadow: 0 0 10px rgba(74, 222, 128, 0.7);
}

.release-tag {
  font-family: var(--vp-font-family-mono);
  font-weight: 600;
  color: #fafafa;
}

.release-sep {
  color: #52525b;
}

.hero-brand {
  margin-top: 28px;
  display: inline-flex;
  align-items: center;
  gap: 14px;
}

.hero-mascot {
  width: 50px;
  height: 50px;
  border-radius: 14px;
  object-fit: contain;
  background: #111114;
  border: 1px solid #242429;
  padding: 4px;
}

.hero-wordmark {
  height: 44px;
  width: auto;
  display: block;
}

.hero-title {
  margin: 24px 0 0;
  font-size: clamp(2.2rem, 5.2vw, 3.75rem);
  font-weight: 700;
  line-height: 1.08;
  letter-spacing: -0.035em;
  color: #fafafa;
}

.hero-title-muted {
  color: #8f8f9b;
}

.hero-subtitle {
  margin: 20px 0 0;
  max-width: 600px;
  font-size: clamp(1rem, 1.8vw, 1.125rem);
  line-height: 1.65;
  color: #a1a1aa;
}

.hero-actions {
  margin-top: 32px;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 12px;
}

.btn-primary,
.btn-secondary {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 44px;
  padding: 0 22px;
  border-radius: 10px;
  font-size: 14px;
  font-weight: 600;
  text-decoration: none !important;
  transition: transform 150ms ease, background-color 150ms ease, border-color 150ms ease;
}

.btn-primary {
  background: #fafafa;
  color: #09090b !important;
  border: 1px solid #fafafa;
}

.btn-primary:hover {
  background: #e4e4e7;
  transform: translateY(-1px);
}

.btn-primary svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.btn-secondary {
  background: #121216;
  color: #e4e4e7 !important;
  border: 1px solid #27272c;
}

.btn-secondary:hover {
  background: #1a1a20;
  border-color: #3f3f46;
  color: #fafafa !important;
  transform: translateY(-1px);
}

.platform-strip {
  margin-top: 34px;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
}

.platform-pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border-radius: 8px;
  border: 1px solid #1f1f24;
  background: #0e0e11;
  font-size: 12px;
}

.platform-name {
  font-weight: 600;
  color: #e4e4e7;
}

.platform-detail {
  color: #71717a;
}

/* SHOWCASE */
.showcase-section {
  padding: 20px 0 88px;
}

.showcase-header {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  margin-bottom: 24px;
}

.showcase-tabs {
  display: inline-flex;
  padding: 4px;
  border-radius: 12px;
  border: 1px solid #232329;
  background: #101014;
  gap: 4px;
}

.showcase-tab {
  border: 0;
  background: transparent;
  color: #9b9ba6;
  font-size: 13px;
  font-weight: 500;
  padding: 8px 16px;
  border-radius: 8px;
  cursor: pointer;
  transition: background-color 150ms ease, color 150ms ease;
}

.showcase-tab.active {
  background: #fafafa;
  color: #09090b;
  font-weight: 600;
}

.showcase-caption {
  margin: 0;
  font-size: 13.5px;
  color: #8f8f9b;
  text-align: center;
}

.showcase-stage {
  border-radius: 18px;
  border: 1px solid #222228;
  background: linear-gradient(180deg, #111115 0%, #0b0b0e 100%);
  padding: 20px;
  box-shadow: 0 32px 80px -40px rgba(0, 0, 0, 0.9);
}

.mock-desktop {
  border-radius: 12px;
  border: 1px solid #232329;
  background: #09090b;
  overflow: hidden;
}

.mock-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  border-bottom: 1px solid #1c1c21;
  background: #0d0d10;
  font-size: 11.5px;
  color: #71717a;
}

.mock-dots {
  display: flex;
  gap: 6px;
}

.mock-dots span {
  width: 9px;
  height: 9px;
  border-radius: 999px;
  background: #27272d;
}

.mock-url {
  font-family: var(--vp-font-family-mono);
  color: #8f8f9b;
}

.mock-status-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #d4d4d8;
}

.dot-ok {
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: #4ade80;
}

.mock-desktop-body {
  display: grid;
  grid-template-columns: 152px 1fr;
  min-height: 330px;
}

.mock-rail {
  border-right: 1px solid #1a1a1f;
  padding: 14px 10px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.rail-item {
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 12.5px;
  color: #71717a;
}

.rail-item.active {
  background: #18181d;
  color: #fafafa;
  font-weight: 600;
}

.mock-canvas {
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.mock-hero-card {
  display: grid;
  grid-template-columns: 1.35fr 1fr;
  gap: 16px;
  padding: 18px;
  border-radius: 12px;
  border: 1px solid #222228;
  background: radial-gradient(circle at top right, rgba(255, 255, 255, 0.06), transparent 60%), #101014;
}

.mock-badge {
  display: inline-block;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.08em;
  color: #a1a1aa;
}

.mock-hero-meta h3 {
  margin: 6px 0 4px;
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: #fafafa;
}

.mock-hero-meta p {
  margin: 0;
  font-size: 12.5px;
  color: #9b9ba6;
}

.mock-btn-row {
  margin-top: 14px;
  display: flex;
  gap: 8px;
}

.mock-play-btn {
  padding: 7px 14px;
  border-radius: 8px;
  background: #fafafa;
  color: #09090b;
  font-size: 12px;
  font-weight: 600;
}

.mock-ghost-btn {
  padding: 7px 14px;
  border-radius: 8px;
  border: 1px solid #2a2a31;
  color: #d4d4d8;
  font-size: 12px;
}

.mock-miniplayer {
  align-self: end;
  border-radius: 10px;
  border: 1px solid #27272e;
  background: #09090c;
  padding: 12px;
}

.mini-head {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: #a1a1aa;
  margin-bottom: 10px;
}

.mini-progress {
  height: 4px;
  border-radius: 999px;
  background: #23232a;
  overflow: hidden;
}

.mini-bar {
  width: 62%;
  height: 100%;
  background: #fafafa;
}

.mock-row-cards {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

.mock-poster {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.poster-art {
  aspect-ratio: 16 / 10;
  border-radius: 9px;
  border: 1px solid #222228;
}

.poster-1 { background: linear-gradient(135deg, #1d1d24, #101014); }
.poster-2 { background: linear-gradient(135deg, #22222a, #0e0e12); }
.poster-3 { background: linear-gradient(135deg, #1a1a21, #0d0d10); }
.poster-4 { background: linear-gradient(135deg, #25252d, #111115); }

.mock-poster span {
  font-size: 12px;
  font-weight: 600;
  color: #e4e4e7;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mock-poster small {
  font-size: 11px;
  color: #71717a;
}

/* MOBILE DUO */
.mock-mobile-duo {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 320px));
  justify-content: center;
  gap: 24px;
  padding: 8px 0;
}

.phone-frame {
  border-radius: 24px;
  border: 1px solid #27272f;
  background: #09090b;
  padding: 14px 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.phone-notch {
  width: 64px;
  height: 5px;
  border-radius: 999px;
  background: #232329;
  margin: 0 auto 2px;
}

.phone-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 14px;
}

.ping-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid #24242b;
  background: #121216;
  font-size: 11px;
  color: #d4d4d8;
}

.phone-card {
  padding: 14px;
  border-radius: 12px;
  border: 1px solid #222228;
  background: #111115;
}

.phone-card h4 {
  margin: 4px 0;
  font-size: 15px;
  color: #fafafa;
}

.phone-card p {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: #9b9ba6;
}

.phone-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.phone-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid #1e1e24;
  background: #0e0e12;
}

.phone-row.active {
  border-color: #3f3f48;
  background: #141419;
}

.phone-row strong {
  display: block;
  font-size: 12.5px;
  color: #fafafa;
}

.phone-row small {
  font-size: 11px;
  color: #71717a;
}

.ms-val {
  font-family: var(--vp-font-family-mono);
  font-size: 11.5px;
  color: #a1a1aa;
}

.server-pills {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.server-pills span {
  padding: 4px 9px;
  border-radius: 999px;
  background: #141419;
  border: 1px solid #23232a;
  font-family: var(--vp-font-family-mono);
  font-size: 11px;
  color: #d4d4d8;
}

.server-logs {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border-radius: 10px;
  background: #0d0d11;
  border: 1px solid #1e1e24;
  font-family: var(--vp-font-family-mono);
  font-size: 10.5px;
  line-height: 1.5;
  color: #a1a1aa;
}

.server-logs em {
  font-style: normal;
  font-weight: 700;
}

.tag-ok { color: #4ade80; }
.tag-net { color: #818cf8; }
.tag-src { color: #fbbf24; }
.tag-info { color: #38bdf8; }

/* ROKU */
.roku-bezel {
  border-radius: 14px;
  border: 1px solid #27272f;
  background: #09090b;
  padding: 24px;
  min-height: 310px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.roku-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  color: #8f8f9b;
}

.roku-brand {
  font-weight: 700;
  letter-spacing: 0.14em;
  color: #fafafa;
}

.roku-net {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.roku-stage {
  padding: 28px 0 8px;
}

.roku-focus h3 {
  margin: 8px 0 8px;
  font-size: 24px;
  letter-spacing: -0.02em;
}

.roku-focus p {
  margin: 0;
  max-width: 520px;
  font-size: 14px;
  color: #a1a1aa;
}

.roku-controls {
  margin-top: 22px;
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}

.roku-key {
  padding: 9px 16px;
  border-radius: 10px;
  border: 1px solid #27272f;
  background: #121216;
  font-size: 13px;
  color: #d4d4d8;
}

.roku-key.active {
  background: #fafafa;
  color: #09090b;
  border-color: #fafafa;
  font-weight: 600;
}

/* BENTO */
.bento-section {
  padding: 40px 0 88px;
}

.section-heading {
  margin-bottom: 28px;
}

.eyebrow {
  display: inline-block;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.12em;
  color: #71717a;
}

.section-heading h2,
.dev-copy h2 {
  margin: 10px 0 0;
  font-size: clamp(1.6rem, 3vw, 2.25rem);
  font-weight: 700;
  letter-spacing: -0.03em;
  line-height: 1.15;
  color: #fafafa;
}

.bento-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.bento-card {
  padding: 28px;
  border-radius: 16px;
  border: 1px solid #202026;
  background: #0e0e12;
  transition: border-color 160ms ease, background-color 160ms ease;
}

.bento-card:hover {
  border-color: #34343e;
  background: #121217;
}

.bento-tag {
  font-family: var(--vp-font-family-mono);
  font-size: 10.5px;
  letter-spacing: 0.1em;
  color: #71717a;
}

.bento-card h3 {
  margin: 12px 0 8px;
  font-size: 18px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: #fafafa;
}

.bento-card p {
  margin: 0;
  font-size: 14px;
  line-height: 1.65;
  color: #9b9ba6;
}

/* DEV SECTION */
.dev-section {
  padding: 20px 0 96px;
}

.dev-grid {
  display: grid;
  grid-template-columns: 1fr 1.15fr;
  gap: 32px;
  align-items: center;
}

.inline-api {
  font-family: var(--vp-font-family-mono);
  font-size: 0.88em;
  padding: 2px 8px;
  border-radius: 8px;
  background: #15151a;
  border: 1px solid #26262e;
  color: #fafafa;
}

.dev-copy p {
  margin: 16px 0 0;
  font-size: 14.5px;
  line-height: 1.7;
  color: #a1a1aa;
}

.dev-links {
  margin-top: 24px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.btn-ghost-link {
  padding: 0 10px;
  font-family: var(--vp-font-family-mono);
  font-size: 13px;
  color: #a1a1aa !important;
  text-decoration: none !important;
}

.btn-ghost-link:hover {
  color: #fafafa !important;
}

.dev-code-card {
  border-radius: 14px;
  border: 1px solid #222228;
  background: #0d0d11;
  overflow: hidden;
}

.code-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  border-bottom: 1px solid #1d1d23;
  background: #111116;
  font-family: var(--vp-font-family-mono);
  font-size: 12px;
  color: #8f8f9b;
}

.copy-btn {
  border: 1px solid #2a2a32;
  background: #17171d;
  color: #e4e4e7;
  font-size: 11.5px;
  padding: 4px 10px;
  border-radius: 6px;
  cursor: pointer;
}

.copy-btn:hover {
  border-color: #3f3f4a;
  color: #fafafa;
}

.code-card-pre {
  margin: 0;
  padding: 16px;
  overflow-x: auto;
  font-family: var(--vp-font-family-mono);
  font-size: 12.5px;
  line-height: 1.65;
  color: #d4d4d8;
}

/* FOOTER */
.clean-footer {
  border-top: 1px solid #1c1c22;
  padding: 28px 0 40px;
}

.footer-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 16px;
}

.footer-brand {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  font-weight: 600;
  color: #e4e4e7;
}

.footer-links {
  display: flex;
  flex-wrap: wrap;
  gap: 18px;
  font-size: 13px;
}

.footer-links a {
  color: #8f8f9b;
  text-decoration: none;
  transition: color 140ms ease;
}

.footer-links a:hover {
  color: #fafafa;
}

@media (max-width: 900px) {
  .mock-desktop-body {
    grid-template-columns: 1fr;
  }

  .mock-rail {
    display: none;
  }

  .mock-hero-card {
    grid-template-columns: 1fr;
  }

  .mock-row-cards {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .mock-mobile-duo,
  .bento-grid,
  .dev-grid {
    grid-template-columns: 1fr;
  }
}
</style>
