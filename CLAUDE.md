# ÓRBITA — guia para agentes

Simulador 3D de logística urbana (VRP + isócronas + simulação) — Vite + React + TS, 100% client-side.
Leia `docs/SYSTEM-DESIGN.md` (arquitetura), `docs/DESIGN-SYSTEM.md` (visual) e `docs/REQUIREMENTS.md` (GORE + fontes).

## Comandos
- `npm run dev` · `npm run build` (saída em `dist/`) · `npm run preview`
- `npm run bake [presetId]` — regenera `public/data/*.json` a partir do OSRM público (respeita 1 req/s)
- `node scripts/shot.mjs <url> <out.png> [desktop|mobile] <espera-ms...>` — screenshots com o Chrome local
- `node scripts/interact.mjs <url> <dir>` — teste de interação (seguir, trânsito, adicionar, trocar cidade)
- `node scripts/custom-flow.mjs <url> <dir> [desktop|mobile]` — ponta a ponta do "Criar minha rota" (cidade → hub → frota → pedidos → roteiro)
- `node scripts/blank-check.mjs <url> [w] [h] [s]` — conta quadros escuros do canvas (detector de piscada)
- `DEMO=1 node scripts/shot.mjs ...` — clica "Ver demonstração" antes das capturas (o app abre na tela inicial)

## Regras
- Zero segredos/env vars. Só serviços públicos sem chave (OpenFreeMap, OSRM demo).
- Coordenadas sempre `[lng, lat]`.
- Cálculo pesado vai para `src/core/vrp.worker.ts`; o loop de animação fica em `src/map/engine.ts`.
- O relógio da simulação (`simClock`) fica fora do React — não coloque o tempo no store.
- Cidades novas: adicione em `src/core/presets-data.json` e rode `npm run bake <id>`.
- Manter atribuições de OpenFreeMap / OpenMapTiles / OpenStreetMap / OSRM visíveis.
- Windows PowerShell 5.1 lê UTF-8 sem BOM como ANSI: edite arquivos com ferramentas de edição, não com `Get-Content | Set-Content`.
