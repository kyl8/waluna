# Waluna Frontend

Interface React/TanStack do Waluna Desktop, executada no WebView2 pelo Tauri.

## Comandos

```powershell
npm install
npm run dev
npm run check
npx tsc --noEmit
npm test
npm run build
npm run desktop:dev
npm run desktop:build
```

`src/routeTree.gen.ts` é gerado pelo TanStack Router e não deve ser editado manualmente. Os arquivos em `public/subtitle-octopus` são carregados em runtime por URL pelo motor de legendas.
