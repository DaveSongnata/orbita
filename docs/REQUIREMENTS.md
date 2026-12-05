# Especificação de Requisitos Orientada a Objetivos (GORE)

**Projeto:** ÓRBITA — Simulador 3D de logística urbana, roteirização de frota (VRP) e isócronas
**Arquitetura:** 100% client-side · zero backend · hospedagem estática (Vercel)
**Método:** GORE — objetivos estratégicos decompostos em sub-objetivos, requisitos operacionais
e restrições (van Lamsweerde, 2001). Cada requisito traz status e onde foi implementado.

## 1. Árvore de objetivos

### G0 — Objetivo estratégico
Demonstrar, com custo operacional zero, uma plataforma de visualização geoespacial 3D e
otimização logística com estética cinematográfica e fluidez em celular e desktop.

### G1 — Infraestrutura de mapa e roteirização sem custo
| ID | Requisito operacional | Status / onde |
|---|---|---|
| REQ-01 | Mapa vetorial com prédios 3D e inclinação sem chave: MapLibre GL JS + tiles OpenFreeMap, `fill-extrusion` por `render_height`, pitch 60–70° | ✅ `src/map/style.ts` |
| REQ-02 | Matriz N×N real (OSRM **Table**, `annotations=duration,distance`) e geometria pelas ruas (OSRM **Route**, `steps=true&geometries=geojson`) | ✅ `src/core/osrm.ts` |
| REQ-03 | Resiliência: timeout 3,5s, cache local, dataset embarcado por cidade, fallback de estimativa com indicação visível da origem dos dados | ✅ `osrm.ts`, `scripts/bake.mjs`, chip no `TopBar` |

### G2 — Inteligência logística local
| ID | Requisito operacional | Status / onde |
|---|---|---|
| REQ-04 | VRP com K veículos e capacidade, fora da main thread, < 100 ms para recalcular ao arrastar pinos | ✅ `src/core/solver.ts` + `vrp.worker.ts` (heurística; justificativa em SYSTEM-DESIGN §4) |
| REQ-05 | Isócronas reais 5/10/15/20 min a partir de cada CD usando tempos do OSRM Table em lote | ✅ `src/core/isochrone.ts` (amostragem radial; SYSTEM-DESIGN §5) |
| REQ-05b | Efeito do congestionamento (livre/normal/pico) sobre rotas e isócronas | ✅ fator aplicado à matriz e ao campo de tempos |

### G3 — Visualização 3D cinematográfica
| ID | Requisito operacional | Status / onde |
|---|---|---|
| REQ-06 | deck.gl intercalado ao MapLibre: `TripsLayer` (rastros neon), `ColumnLayer` (clientes/CDs, altura = carga), polígonos e contornos das isócronas | ✅ `src/map/engine.ts` |
| REQ-07 | Transições: GSAP nos números e entradas; `flyTo`/`easeTo` na câmera; modo **Seguir veículo** em 3ª pessoa; intro globo → cidade | ✅ `engine.ts`, `ui/common.tsx`, `ui/Boot.tsx` |
| REQ-07b | Ao mover um pino, a rota antiga dá lugar à nova com animação de redesenho | ✅ `route-track` com revelação de 1,6s |

### G4 — Desempenho e ergonomia mobile-first
| ID | Requisito operacional | Status / onde |
|---|---|---|
| REQ-08 | 60 FPS: DPR limitado, arrays tipados para a GPU, prédios 3D com zoom mínimo maior no mobile | ✅ `engine.ts`, `sim.ts`, `style.ts` |
| REQ-09 | Mobile: mapa em `100dvh`, controles em bottom sheet, toque longo adiciona cliente, arrastar pinos com o dedo | ✅ `ui/Sheet.tsx`, `engine.ts` |

## 2. Restrições
1. Nenhuma variável de ambiente, token ou segredo para build ou execução.
2. Cálculos pesados (VRP, geometria) fora da main thread.
3. Coordenadas sempre `[longitude, latitude]` (GeoJSON, OSRM, MapLibre, deck.gl).
4. Atribuição visível: OpenFreeMap, © OpenMapTiles, © OpenStreetMap contributors, OSRM.
5. Respeitar a política de uso do servidor demo do OSRM (tráfego leve, cache, sem rajadas).

## 3. Fontes
**Mapa e tiles**
- MapLibre GL JS — documentação: https://maplibre.org/maplibre-gl-js/docs/
- MapLibre Style Spec (fill-extrusion, sky, projection/globe): https://maplibre.org/maplibre-style-spec/
- OpenFreeMap — quick start e estilos: https://openfreemap.org/quick_start/
- Schema OpenMapTiles (camadas `building`, `transportation`, `water`…): https://openmaptiles.org/schema/
- Licença dos dados OSM: https://www.openstreetmap.org/copyright

**Roteirização**
- OSRM HTTP API v5 (Route, Table, Nearest): https://project-osrm.org/docs/v5.24.0/api/
- Política do servidor demo do OSRM: https://github.com/Project-OSRM/osrm-backend/wiki/Demo-server

**Visualização**
- deck.gl `MapboxOverlay` (modo intercalado, funciona com MapLibre): https://deck.gl/docs/api-reference/mapbox/mapbox-overlay
- deck.gl `TripsLayer`: https://deck.gl/docs/api-reference/geo-layers/trips-layer
- deck.gl `ColumnLayer`: https://deck.gl/docs/api-reference/layers/column-layer
- GSAP: https://gsap.com/docs/v3/

**Otimização**
- Clarke, G.; Wright, J. W. (1964). *Scheduling of Vehicles from a Central Depot to a Number of Delivery Points.* Operations Research 12(4).
- Kirkpatrick, S.; Gelatt, C.; Vecchi, M. (1983). *Optimization by Simulated Annealing.* Science 220(4598).
- Toth, P.; Vigo, D. (2014). *Vehicle Routing: Problems, Methods, and Applications.* SIAM.
- HiGHS (solver LP/MILP) para WebAssembly: https://github.com/lovasoa/highs-js

**Método**
- van Lamsweerde, A. (2001). *Goal-Oriented Requirements Engineering: A Guided Tour.* RE'01, IEEE.
