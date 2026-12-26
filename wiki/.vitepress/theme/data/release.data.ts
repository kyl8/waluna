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
  tag: "v0.1.14-beta",
  name: "Waluna v0.1.14-beta",
  publishedAt: "2026-12-25T09:45:44Z",
  url: "https://github.com/kyl8/waluna/releases/tag/v0.1.14-beta",
  body: `**Modo Standalone Mobile e Multi-Servidor**
- Novo APK separado **Waluna Server** rodando o núcleo nativo direto no celular com serviço em segundo plano e logs humanos.
- App Android descobre automaticamente o servidor local do celular e servidores na rede local escolhendo o de menor latência.
- Login de sources no celular via Chrome Custom Tabs (OAuth/PKCE) e WebView autenticada.

**Android Fluido e Desktop Polido**
- Preload de biblioteca, Continuar Assistindo e catálogo com transições suaves, seletor de episódios e pulo de abertura.
- Playground multi-arquivo no Desktop com rascunhos seguros para editar Plugins Lua e Sources JS instalados direto no app.
- Modais de Personagens, Dubladores, Criadores, Estúdios e Relacionados no \`/info/\`.`,
  prerelease: true,
  windowsSetupUrl:
    "https://github.com/kyl8/waluna/releases/download/v0.1.14-beta/Waluna_0.1.14_x64-setup.exe",
  windowsPortableUrl:
    "https://github.com/kyl8/waluna/releases/download/v0.1.14-beta/Waluna-0.1.14-Windows-x64-Portable.zip",
  androidUrl: null,
  androidServerUrl: null,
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
