# Translating Waluna / Traduzindo o Waluna

Waluna uses a self-discovering, community-driven localization system inspired by Mihon.
Adding a new language or improving an existing one requires **only a single JSON file** — no code changes needed — and your name/GitHub profile is automatically credited inside **Settings -> Language**.

---

## How to add a new language (3 steps)

1. **Copy the reference file** [`apps/desktop/ui/src/locales/pt-BR.json`](../apps/desktop/ui/src/locales/pt-BR.json) (or [`en-US.json`](../apps/desktop/ui/src/locales/en-US.json)) to a new file named `<BCP-47-code>.json` in the same folder — for example:
   - `es-ES.json` (Español)
   - `es-MX.json` (Español - México)
   - `ja-JP.json` (日本語)
   - `fr-FR.json` (Français)
   - `de-DE.json` (Deutsch)
   - `pt-PT.json` (Português - Portugal)

2. **Fill in `_meta` (including your translator credits!)** at the top of the file:
   ```json
   {
     "_meta": {
       "code": "es-ES",
       "name": "Spanish (Spain)",
       "nativeName": "Español",
       "flagCode": "ES",
       "direction": "ltr",
       "translators": [
         {
           "name": "Your Name",
           "github": "your-github-username"
         }
       ]
     },
     "strings": {
       "common.play": "Reproducir"
     }
   }
   ```
   - `flagCode`: ISO 3166-1 alpha-2 country code (`BR`, `US`, `GB`, `PT`, `ES`, `MX`, `AR`, `JP`, `KR`, `FR`, `DE`, `IT`, `RU`, `UA`, `PL`, `NL`, `TR`, `ID`, `VN`, `CN`, `TW`, etc.).
   - `translators`: Every contributor listed here automatically receives clickable credit in the language picker inside Waluna!
   - Keep placeholders like `{count}`, `{number}`, `{name}`, `{mb}` intact inside translated strings.

3. **Validate your translation & open a Pull Request**:
   ```bash
   cd apps/desktop/ui
   bun run i18n:check
   ```
   Open a PR with your new/updated `apps/desktop/ui/src/locales/<code-here>.json` file. As soon as it is merged, Waluna automatically displays the new language with its country flag, completion percentage, and your credits!

---

## Como contribuir com traduções (Português)

1. Copie [`apps/desktop/ui/src/locales/pt-BR.json`](../apps/desktop/ui/src/locales/pt-BR.json) para `<codigo-idioma>.json` (ex.: `es-ES.json`, `ja-JP.json`).
2. Atualize `_meta` com o nome do idioma, o `flagCode` do país e seu nome/GitHub em `translators` para aparecer nos créditos dentro do app.
3. Traduza as chaves em `strings` preservando variáveis entre chaves (como `{count}`, `{name}`).
4. Rode `bun run i18n:check` em `apps/desktop/ui` e abra um Pull Request no repositório!
