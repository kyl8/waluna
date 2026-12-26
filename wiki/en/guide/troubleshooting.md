---
title: Troubleshooting
description: Quick fixes for Cloudflare, local network discovery, occupied ports, and cache.
---

# Troubleshooting

## Cloudflare-protected sites fail to load

On Desktop, open **Settings -> Browser** and confirm Chrome, Edge, or Brave is selected and enabled. After the first verification, the session is cached for that site.

## Phone cannot find your PC

- Confirm **Local Network Access (LAN)** is enabled on Desktop.
- Make sure both devices are on the same Wi-Fi network (avoid guest networks).
- Allow Waluna through Windows Firewall for private networks.
- If needed, add the IP manually in **Settings -> Servers** (e.g. `http://192.168.1.3:8080`).

## Port 8080 already in use

Change the port in Desktop network settings or via the settings button in **Waluna Server** (e.g. `8081`).

## Source missing episodes or broken artwork

1. Update the extension in **Extensions -> Installed**.
2. If it requires an account, disconnect and sign in again.
3. Clear the image cache in **Settings -> Storage**.
