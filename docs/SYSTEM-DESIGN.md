# ÓRBITA — System Design

## 1. Visão geral
SPA estática (Vite + React + TypeScript) hospedada na Vercel. **Sem backend, sem chaves,
sem variáveis de ambiente.** Todo cálculo roda no navegador; os únicos serviços externos são
públicos e gratuitos:

| Serviço | Uso | Custo/limite |
|---|---|---|
| OpenFreeMap (`tiles.openfreemap.org`) | tiles vetoriais (schema OpenMapTiles) + glyphs | gratuito, sem chave, sem limite de views |
| OSRM demo (`router.project-osrm.org`) | matriz de tempos (Table) e geometria pelas ruas (Route) | gratuito, uso leve (~1 req/s) |

```
            ┌──────────────── navegador ───────────────────────────────────────┐
 UI React ──┤ store (zustand) ──► planner ──► osrm.ts ──fetch──► OSRM público   │
 (painéis)  │      ▲                 │  ▲        └─ cache mem + localStorage    │
            │      │                 ▼  │                                       │
            │      │           vrp.worker.ts (solver VRP + geometria isócronas) │
            │      │                 │                                          │
            │   simClock ◄──── engine.ts (rAF 60 Hz) ──► MapLibre GL 5 ◄─ OpenFreeMap
            │                        └──► deck.gl 9 (MapboxOverlay intercalado)  │
            └──────────────────────────────────────────────────────────────────┘
 public/data/<cidade>.json  ← scripts/bake.mjs (pré-cálculo offline das demos)
```

## 2. Módulos
| Arquivo | Responsabilidade |
|---|---|
| `src/core/osrm.ts` | cliente OSRM: fila com espaçamento 260ms, timeout 3,5s, circuit-breaker (3 falhas → 20s), cache em memória + localStorage, fallback de estimativa (haversine × 1,32 a 24 km/h) |
| `src/core/planner.ts` | pipeline matriz → solver → pernas → trips; cache de pernas por par de coordenadas; descarta resultados obsoletos (`planSeq`) |
| `src/core/solver.ts` | VRP capacitado, multi-depósito, frota fixa (ver §4) |
| `src/core/isochrone.ts` | amostragem radial + contornos (ver §5) |
| `src/core/vrp.worker.ts` | Web Worker: solver e geometria fora da main thread |
| `src/core/sim.ts` | monta trajetórias temporais (`Float64Array` XY + `Float32Array` timestamps), posição/rumo por busca binária, relógio de simulação fora do React |
| `src/map/engine.ts` | MapLibre + deck.gl, câmera (intro, seguir veículo, órbita), pinos arrastáveis, toque longo, camadas por quadro |
| `src/map/style.ts` | estilo do mapa construído em código |
| `scripts/bake.mjs` | gera os dados embarcados das cidades-demo |

## 3. Dados embarcados (resiliência da demo)
Para cada cidade, o `bake` faz ~9 chamadas ao OSRM e grava:
1. clientes candidatos determinísticos (seed) com **snap na via** (descarta snap > 110 m);
2. matriz N×N real;
3. **todas** as N·(N−1) pernas i→j pelas ruas — obtidas com poucas chamadas Route
   percorrendo um **circuito euleriano** do dígrafo completo (cada arco aparece uma vez);
4. o campo de amostras das isócronas de cada CD.

Resultado: qualquer solução do VRP para o cenário-demo é desenhada sem rede. Mover/adicionar
pinos consulta o OSRM ao vivo; se cair, o HUD mostra `ESTIMATIVA` e tudo continua funcionando.

## 4. Otimização da frota
**Problema:** CVRP multi-depósito com K veículos (veículo v sai do CD v mod |CDs|), tempo de
serviço 150 s por parada e fator de congestionamento (1,0 / 1,3 / 1,75).
**Objetivo:** `f = makespan + 0,25·Σ tempos + 3600·excesso_de_carga`. Minimizar o makespan
(quando o último veículo volta) espalha o trabalho por toda a frota — é o que a operação sente.

**Algoritmo** (orçamento 80–120 ms no worker):
1. Construção por inserção mais barata, clientes mais distantes primeiro; ou **warm-start** com
   as rotas anteriores (arrastar um pino não embaralha a solução inteira).
2. Simulated annealing com relocate (45%), swap (30%) e 2-opt (25%), resfriamento geométrico
   e reaquecimento leve; guarda a melhor solução.
3. Polimento 2-opt determinístico por rota.

**Baseline** ("despacho manual"): clientes na ordem de cadastro em lotes iguais. A economia
exibida no medidor compara distância percorrida pelas ruas contra esse baseline.

**Por que não HiGHS/MILP?** A formulação de fluxo do VRP tem O(N²·K) binárias e restrições de
eliminação de subciclo; o tempo de resolução é imprevisível e o requisito de UX é recalcular
em < 100 ms enquanto o usuário interage. A heurística entrega soluções boas e estáveis dentro
do orçamento. HiGHS-JS continua sendo uma extensão possível para um modo "ótimo provado"
com N pequeno.

## 5. Isócronas reais sem API paga
28 rumos × 7 raios (0,45–8,4 km) = 196 pontos por CD → **2 chamadas Table** (`sources=0`,
≤ 100 coordenadas). Amostras com snap > 320 m (rio, mata) viram parede. Para T minutos, em
cada rumo interpola-se onde o tempo real cruza T; aplica-se mediana circular de 3 + média
ponderada e spline Catmull-Rom fechada. Como o campo de tempos fica guardado, mudar o
trânsito ou as bandas **recalcula só a geometria** (no worker), sem rede.

Divergência intencional da proposta original: em vez de `turf.concave` sobre pontos
alcançáveis (que gera buracos e arestas espúrias com poucas amostras), a amostragem radial
produz contornos estáveis, e as curvas de nível a cada 1,25 min dão a estética topográfica.

## 6. Renderização e desempenho
- deck.gl em modo **intercalado** com o MapLibre (um só contexto WebGL, oclusão correta pelos prédios).
- Trajetórias como arrays tipados (`positionFormat: 'XY'`) → zero objetos por vértice.
- Camadas recriadas por quadro (padrão do deck.gl; os buffers só são reenviados quando o dado muda).
- Relógio da simulação fora do React; a UI assina a 10 Hz.
- Mobile: `pixelRatio ≤ 1,75`, sem MSAA, prédios 3D só a partir do zoom 13,6.
- Globo no intro; troca para mercator ao pousar (a diferença é invisível no zoom 15+).
- Chunks separados para `maplibre` e `deck`; dados das cidades sob demanda com cache de 1 dia.

### Anti-piscada (regras que corrigiram o "blinking")
- A lista de camadas do deck é **sempre a mesma**: liga/desliga só por `visible`. Entrar/sair camadas intercaladas força o MapLibre a refazer a pilha e pisca.
- Camadas de chão (isócronas, trilhos, anéis, halos) usam `parameters: { depthWriteEnabled: false, depthCompare: 'always' }` — coplanares com profundidade dão z-fighting.
- `fadeDuration: 0` nos rótulos do mapa; pulsos lentos (1 anel por CD, ~4,5 s); sem `animation: blink` em CSS.
- A simulação **para no fim** (`playing=false`) em vez de reiniciar do zero de repente; o play reinicia.
- Diagnóstico: `node scripts/blank-check.mjs` amostra o canvas a cada render e conta quadros escuros.

### Celular: teclado virtual e iPhone
- iOS (e Chrome Android por padrão, `interactive-widget=resizes-visual`) **não redimensiona o layout** quando o teclado abre — só o *visual viewport*. O Safari não suporta `interactive-widget`.
- Por isso a gaveta tem um **modo digitação** (`Sheet.tsx`): ao focar qualquer campo, ela vira `position: fixed` com `top = visualViewport.offsetTop` e `height = visualViewport.height` (CSS vars `--vv-top`/`--vv-h`, atualizadas em `resize`/`scroll` do `visualViewport`), esconde KPIs/linha do tempo/abas/botão Otimizar, rola o campo para o topo e mostra "Concluído". Ao fechar: `window.scrollTo(0,0)` (o iOS às vezes não zera o deslocamento).
- Campos com fonte **≥ 16 px** em telas de toque (senão o iOS dá zoom); `touch-action: manipulation` em botões/campos.
- Antes da 1ª otimização no plano próprio a gaveta fica "enxuta" (sem KPIs zerados), senão o botão fixo "Otimizar" cobria os campos em iPhones baixos.
- Tela inicial: nada de `align-items: flex-end` num contêiner com rolagem (corta o topo sem permitir rolar); usar `margin-top: auto` no conteúdo e `env(safe-area-inset-*)` (há `viewport-fit=cover`).
- Teste: `node scripts/mobile-kbd.mjs <url> <dir> 375 553` (iPhone SE/mini com barra do Safari) e `393 852`.

## 7. Modo "Criar minha rota" (plano real do usuário)
Fluxo em 5 passos (`src/ui/Planner.tsx`): **Cidade → Hub → Veículos → Pedidos → Horário** → Otimizar.
- **Cidade**: Photon com `layer=city`; o `extent` vira `bbox` e a busca de endereços é feita primeiro dentro dela (com margem), depois livre; o Nominatim (fallback, 1 req/s) recebe "endereço, cidade".
- **Veículos**: frota heterogênea (`fleet: {name, capacity}[]`); o solver recebe `capacities[]` e penaliza excesso por veículo.
- **Pedidos**: endereço + quantidade; colar lista aceita `endereço; qtd`, `endereço | qtd`, TAB, e `lat, lng`.
- Sem replanejar até o 1º "Otimizar" (`optimized`); depois, toda mudança replaneja (warm start).
- **Saída por veículo**: roteiro com horários (`startMin` + chegada simulada), link do **Google Maps** com paradas (`/maps/dir/?api=1`, até 9 waypoints por link → partes), link do **Waze** por parada (o Waze não aceita múltiplas paradas num link), WhatsApp, copiar, CSV e "link do plano" (`#plano=` base64url, nada vai a servidor).
- Linha de base do ganho no modo personalizado: ordem digitada dividida em lotes iguais. Se o ganho de km for < 1%, o medidor mostra o ganho de tempo (o objetivo prioriza o makespan).

## 8. Limites conhecidos
- O servidor demo do OSRM não tem trânsito em tempo real; o "trânsito" é um multiplicador explícito.
- O OSRM demo pode limitar rajadas; a fila + cache + circuit-breaker mitigam e o HUD mostra a origem dos números.
- Plano personalizado: até **300 pedidos, 30 veículos e 10 hubs** (`LIMITS` em `src/actions.ts`). A Table do servidor demo aceita 100 coordenadas: `matrixFor()` (`src/core/osrm.ts`) monta a matriz em blocos (união de blocos de 50 → 100 coords, os dois sentidos por chamada) com cache por par; acrescentar 1 pedido consulta só as linhas novas. Medido: 152 pontos = 6 chamadas, 8,9 s ponta a ponta; 300 pontos = 15 chamadas, 13 s.
- Orçamento do solver: `min(2,5 s, 80 ms + 5 ms·pedido + 10 ms·veículo)`; polimento 2-opt com teto de tempo.
- Rotas pelas ruas em janelas de 50 waypoints por chamada `/route`.
- Sem múltiplas viagens por veículo: se a soma dos volumes passa da capacidade da frota, o plano sai com aviso de excesso.
- Demo: 3 CDs.
