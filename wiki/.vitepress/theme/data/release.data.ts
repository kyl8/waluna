export interface ReleaseAssetItem {
  name: string;
  url: string;
  size: number;
}

export interface WalunaReleaseData {
  tag: string;
  name: string;
  publishedAt: string;
  url: string;
  body: string;
  prerelease: boolean;
  windowsSetupUrl: string | null;
  windowsPortableUrl: string | null;
  androidUrl: string | null;
  androidServerUrl: string | null;
  assets: ReleaseAssetItem[];
}

declare const data: WalunaReleaseData;
export { data };

const FALLBACK_RELEASE: WalunaReleaseData = {
  tag: "v0.1.18-beta",
  name: "Waluna v0.1.18-beta",
  publishedAt: "2026-12-31T08:15:00Z",
  url: "https://github.com/kyl8/waluna/releases/tag/v0.1.18-beta",
  body: `## Waluna v0.1.18-beta

### Perfil e Cosméticos
- **Temas de Perfil (Desktop e Android)**: fundo em gradiente com borda sutil, contraste automático e extração de cores direto do banner.
- **Estilos de Nome e Fontes**: efeitos nativos (\`Solid\`, \`Gradient\`, \`Neon\`, \`Toon\`, \`Pop\`, \`Gummy\`, \`Prism\`, \`Glow\`, \`Rainbow\`, \`Aurora\`, \`Shiny\`, \`Sparkles\`, \`Glitch\`), fontes OFL embutidas e upload de fontes próprias.
- **Efeitos de Perfil, Molduras e Nameplates**: overlays multicamadas, pré-visualização ao vivo, cache local offline e controle mestre nos Ajustes.

### Música e Player
- **Trilhas Sonoras (\`kara.moe\`, Desktop e Android)**: aba condicional *Música* com aberturas, encerramentos e inserts, cache LRU sob demanda, mini-player flutuante arrastável (4 modos) e karaokê sincronizado.
- **Modo Compartilhar Tela (Desktop)**: opção direta no menu \`...\` do player e em Ajustes → Reprodução para transmitir sem tela preta no Meet, Discord ou OBS.
- **AniSkip + Chapters**: fallback ampliado para capítulos do próprio arquivo (incluindo padrões MKV e japonês).

### Experiência e Correções
- **Streak e Atividade**: ofensiva contabilizada por abertura diária do Waluna, separada do mapa de atividade de episódios assistidos.
- **Sincronização Desktop / Navegador**: perfil ativo, plugins, pacotes e aparência compartilhados automaticamente sem reconfiguração.
- **Polimento geral**: correção de alinhamento em cartões de perfil sem tema, melhorias de performance e tradução completa em PT-BR e EN-US.`,
  prerelease: true,
  windowsSetupUrl:
    "https://github.com/kyl8/waluna/releases/download/v0.1.18-beta/Waluna_0.1.18_x64-setup.exe",
  windowsPortableUrl:
    "https://github.com/kyl8/waluna/releases/download/v0.1.18-beta/Waluna-0.1.18-Windows-x64-Portable.zip",
  androidUrl:
    "https://github.com/kyl8/waluna/releases/download/v0.1.18-beta/Waluna-0.1.18-Android-arm64.apk",
  androidServerUrl:
    "https://github.com/kyl8/waluna/releases/download/v0.1.18-beta/Waluna-Server-0.1.18-Android-arm64.apk",
  assets: [],
};

interface GhReleasePayload {
  tag_name?: string;
  name?: string;
  published_at?: string;
  html_url?: string;
  body?: string;
  prerelease?: boolean;
  assets?: Array<{
    name?: string;
    browser_download_url?: string;
    size?: number;
  }>;
}

export function normalizeReleasePayload(raw: GhReleasePayload): WalunaReleaseData {
  const assets: ReleaseAssetItem[] = (raw.assets ?? [])
    .filter((a): a is { name: string; browser_download_url: string; size?: number } =>
      Boolean(a.name && a.browser_download_url),
    )
    .map((a) => ({
      name: a.name,
      url: a.browser_download_url,
      size: a.size ?? 0,
    }));

  const lower = (s: string) => s.toLowerCase();

  const windowsSetup = assets.find(
    (a) =>
      lower(a.name).endsWith("-setup.exe") ||
      lower(a.name).endsWith(".msi") ||
      (lower(a.name).endsWith(".exe") && !lower(a.name).endsWith(".sig")),
  );
  const windowsPortable = assets.find(
    (a) => lower(a.name).includes("windows") && lower(a.name).endsWith(".zip"),
  ) ?? assets.find((a) => lower(a.name).endsWith(".zip"));

  const androidServer = assets.find(
    (a) => lower(a.name).endsWith(".apk") && lower(a.name).includes("server"),
  );
  const androidClient = assets.find(
    (a) => lower(a.name).endsWith(".apk") && !lower(a.name).includes("server"),
  );

  return {
    tag: raw.tag_name?.trim() || FALLBACK_RELEASE.tag,
    name: raw.name?.trim() || `Waluna ${raw.tag_name?.trim() || FALLBACK_RELEASE.tag}`,
    publishedAt: raw.published_at || FALLBACK_RELEASE.publishedAt,
    url: raw.html_url || FALLBACK_RELEASE.url,
    body: raw.body || "",
    prerelease: Boolean(raw.prerelease),
    windowsSetupUrl: windowsSetup?.url ?? null,
    windowsPortableUrl: windowsPortable?.url ?? null,
    androidUrl: androidClient?.url ?? null,
    androidServerUrl: androidServer?.url ?? null,
    assets,
  };
}

export default {
  async load(): Promise<WalunaReleaseData> {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(
        "https://api.github.com/repos/kyl8/waluna/releases?per_page=1",
        {
          headers: {
            Accept: "application/vnd.github+json",
            "User-Agent": "waluna-docs-build",
          },
          signal: controller.signal,
        },
      );
      clearTimeout(timeout);
      if (!res.ok) return FALLBACK_RELEASE;
      const list = (await res.json()) as GhReleasePayload[];
      if (!list?.[0]?.tag_name) return FALLBACK_RELEASE;
      return normalizeReleasePayload(list[0]);
    } catch {
      return FALLBACK_RELEASE;
    }
  },
};
