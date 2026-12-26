---
title: Publishing to Marketplace
description: marketplace.json schema, submitting to the official waluna-extensions repo, or hosting your own repository.
---

# Publishing to Marketplace

Waluna's Marketplace reads a <DocChip type="json" label="marketplace" href="#index-structure" /> index hosted on any GitHub repository or HTTPS server.

The official repository comes pre-configured in the app:

<div style="display:flex;flex-wrap:wrap;gap:8px;margin:14px 0 6px;">
  <DocChip type="github" label="kyl8/waluna-extensions" href="https://github.com/kyl8/waluna-extensions" />
  <DocChip type="json" label="marketplace" href="https://github.com/kyl8/waluna-extensions/blob/main/marketplace.json" />
  <DocChip type="copy" label="gh:kyl8/waluna-extensions" />
</div>

## Index structure {#index-structure}

```json
{
  "schemaVersion": 1,
  "name": "Waluna Extensions",
  "updatedAt": "2026-04-20T00:00:00Z",
  "items": [
    {
      "id": "anibunker",
      "kind": "source",
      "name": "AniBunker",
      "version": "1.0.0",
      "minWalunaVersion": "0.1.13",
      "platforms": ["desktop", "mobile"],
      "media": "both",
      "languages": ["pt-BR"],
      "nsfw": false,
      "sourceType": "anime",
      "description": "Subbed and dubbed anime streaming in HD.",
      "author": "kyl8",
      "iconUrl": "https://raw.githubusercontent.com/kyl8/waluna-extensions/main/sources/anibunker/icon.png",
      "manifestUrl": "https://raw.githubusercontent.com/kyl8/waluna-extensions/main/sources/anibunker/source.json",
      "payloadUrl": "https://raw.githubusercontent.com/kyl8/waluna-extensions/main/sources/anibunker/anibunker.js",
      "sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    },
    {
      "id": "discord-rpc",
      "kind": "plugin",
      "name": "Discord Rich Presence",
      "version": "1.0.0",
      "minWalunaVersion": "0.1.13",
      "platforms": ["desktop"],
      "description": "Displays the anime and episode you are watching on Discord.",
      "author": "kyl8",
      "manifestUrl": "https://raw.githubusercontent.com/kyl8/waluna-extensions/main/plugins/discord-rpc/plugin.json",
      "payloadUrl": "https://raw.githubusercontent.com/kyl8/waluna-extensions/main/plugins/discord-rpc/plugin.lua",
      "permissions": ["discord:rpc", "player:read", "log:write"],
      "allow": {
        "domains": [],
        "readPaths": [],
        "writePaths": []
      },
      "unsafeFlags": [],
      "files": [
        {
          "path": "assets/badge.png",
          "url": "https://raw.githubusercontent.com/kyl8/waluna-extensions/main/plugins/discord-rpc/assets/badge.png"
        }
      ]
    }
  ]
}
```

## Key fields

| Field | Required | Description |
| --- | --- | --- |
| `id` | Yes | Stable identifier (`[a-z0-9-_.]`), matching the manifest. |
| `kind` | Yes | `"source"` or `"plugin"`. |
| `version` | Yes | Semantic version (`"1.0.0"`). Bumping it triggers an update in the Marketplace. |
| `manifestUrl` | Yes | Direct URL to `source.json` or `plugin.json`. |
| `payloadUrl` | Yes | Direct URL to the main script (`.js` or `.lua`). |
| `sha256` | Recommended | Hex SHA-256 hash of `payloadUrl` for integrity verification. |
| `files` | Optional | Extra files (helper modules, icons, assets) downloaded into the extension folder. |
| `platforms` | Recommended | `["desktop", "mobile"]` for Sources; `["desktop"]` for Lua Plugins. |
| `permissions` / `allow` | Plugins | Mirrors `plugin.json` permissions for user review before install. |

## How to publish your extension

You have **two ways** to distribute your Source or Plugin: submit to the official catalog or host your own independent repository.

### Official repository

Best when you want your extension to appear automatically for everyone using Waluna.

1. Fork <DocChip type="github" label="kyl8/waluna-extensions" href="https://github.com/kyl8/waluna-extensions" />.
2. Create `sources/<your-id>/` or `plugins/<your-id>/` with the manifest, main script, and icon.
3. Test locally inside the Waluna Desktop **Playground** (verify search, episodes, streams, or hooks with no errors).
4. Add the matching entry in <DocChip type="json" label="marketplace" href="https://github.com/kyl8/waluna-extensions/blob/main/marketplace.json" /> with the updated `sha256`.
5. Open a Pull Request describing what the extension does and which domains or permissions it uses.

### Your own repository

Best for private extensions, quick testing, or independent community catalogs.

1. Create a public GitHub repository (e.g. `your-user/my-extensions`) or any static HTTPS host.
2. Place <DocChip type="json" label="marketplace" href="#index-structure" /> at the root (`main/marketplace.json`) pointing `manifestUrl`, `payloadUrl`, and `iconUrl` to your repository's `raw.githubusercontent.com` URLs.
3. In Waluna, open **Marketplace -> Repositories -> Add** and paste the shortcut `gh:your-user/my-extensions` (or the direct HTTPS URL to your `marketplace.json`).
4. Whenever you bump `version` in your repository, anyone subscribed to your catalog receives the update automatically via the **Update** button.
