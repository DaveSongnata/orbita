# ÓRBITA — Design System "Neo-Futurist Command"

> Torre de controle logística com estética espacial: azul elétrico + lime neon sobre
> um espaço quase preto, tipografia extendida e ousada, HUD de transmissão e vidro.
> Implementado em `src/styles.css` (UI) e `src/map/style.ts` (mapa).

## 1. Das referências às decisões

| Ref. | O que extraímos | Onde aparece |
|---|---|---|
| **A · Teatro Amazonas à noite** | Rosa da fachada + dourado das luminárias como **acento quente** contra o frio azul; Manaus como cidade-padrão; "1896" do frontão | Cor `--rose` / `--gold`, feixe dourado e callout HUD do marco, cores dos veículos V3/V4, intro mergulha no Teatro |
| **B · S2 Software (HTML)** | Par **azul `#0734d1` + lime `#c5ff00`**, eyebrow com traço, anel orbital, botões lime de alto contraste | Tokens `--blue`/`--lime`, `.boot-eyebrow`, marca com órbita, botão play |
| **C · TechNova** | Tipografia **extendida gigante**, recorte chanfrado nos botões, grade técnica de fundo, números grandes ("124K") | Unbounded 800 no boot, `clip-path` chanfrado em `.city` e `.play`, grade do boot, KPIs em display |
| **D · Prédios monocromáticos 3D** | Massa urbana em **um único matiz** com gradiente por altura, rotas finas por cima | `fill-extrusion` com rampa grafite-azul por `render_height` e `vertical-gradient` |
| **E · Keywords** | Futuristic / Space / Neo-futurism / Bold type / *Blue & Neon Lime* | Paleta inteira, globo no intro, órbitas |
| **F · Colunas extrudadas nas ruas** | Dados como **barras 3D** sobre a malha | `ColumnLayer` hexagonal: altura = volumes do cliente |
| **G · Curvas de nível (kepler)** | Linhas **topográficas** em degradê lime→azul | Isócronas: 16 curvas a cada 1,25 min + bandas 5/10/15/20 |
| **H · Broadcast HUD** | Cantoneiras, réguas, mono caps, callouts com linha, globo | `.hud` (cantos, bússola, HDG), callout do marco, log de boot, globo do intro |
| **I · Syntrix FactoryCore** | Painéis de **vidro escuro**, medidor circular com marcas, barras por unidade com cor própria | `.panel` (blur 18px), `Gauge` de 60 marcas, linhas da frota com barra de carga pontilhada |

## 2. Tokens

### Cor
| Token | Hex | Uso |
|---|---|---|
| `--space` | `#03050d` | fundo absoluto, halos de texto |
| `--navy` / `--deep` | `#070c1f` / `#0a1129` | terra do mapa, superfícies |
| `--blue` | `#1d3cff` | marca, orla dos rios, horizonte |
| `--blue-2` | `#3d6bff` | cliente pendente, 15 min, foco |
| `--lime` | `#c5ff00` | **ação primária**, CDs, 5 min, valores-chave. Nunca para texto longo |
| `--cyan` | `#3df2ff` | 10 min, estado "consultando" |
| `--rose` | `#ff7fa8` | marco da cidade, destrutivo |
| `--gold` | `#ffc14d` | feixe do marco, alerta/fallback |
| `--violet` | `#9b7bff` | 20 min, veículo 5 |
| `--ink` / `--muted` / `--dim` | `#e9edff` / `#8a94c2` / `#4f5a8c` | texto 1º / 2º / 3º nível |

**Veículos (ordem fixa):** lime · ciano · rosa · ouro · violeta · azul. Cada veículo mantém
sua cor em todo lugar: rastro, cabeça, coluna entregue, linha da frota, ticks da timeline.

### Tipografia (auto-hospedada via @fontsource, sem Google Fonts)
| Papel | Família | Exemplo |
|---|---|---|
| Display | **Unbounded** 600–800, extendida | "ÓRBITA", KPIs, títulos de bloco em caixa alta |
| UI | **Space Grotesk** 400–600 | rótulos, botões, texto corrido |
| Dados/HUD | **JetBrains Mono** 500–600, `zero` tabular | relógio, coordenadas, chips, letter-spacing 0.14–0.24em |

### Forma e profundidade
- Raio: 18px painéis · 12px controles · 8px chips. Chanfro de 10px no canto sup. direito de elementos "de comando".
- Vidro: `rgba(6,10,28,.78)` + `blur(18px) saturate(150%)` + borda `rgba(130,150,255,.14)` + highlight interno de 1px.
- Glow só em elementos vivos (lime/veículos); nunca em texto corrido.

### Movimento
- Curva padrão `cubic-bezier(.16,1,.3,1)` (expo-out). Entradas 0,5–1s com stagger 0,06–0,09s (GSAP).
- Números **contam** até o novo valor (GSAP 1,1s, `power3.out`).
- Rotas recalculadas se **redesenham** do CD para fora (TripsLayer, 1,6s) antes de os veículos partirem.
- Câmera: globo → mergulho no marco (6,8s, `flyTo curve 1.9`) → pausa 1,5s → recuo orbital (3,8s).
- `prefers-reduced-motion` desliga órbitas e piscadas.

## 3. Mapa — "Dark Command Center"
Água mais escura que a terra (silhueta), orla com linha azul desfocada, vias principais com
glow azul, rótulos em caixa alta espaçada, céu com horizonte azul elétrico (`sky`),
prédios 3D grafite-azul. Isócronas ficam **sob** os prédios (`beforeId`), rastros e cabeças
dos veículos **sobre tudo** (`depthCompare: always`).

## 4. Componentes
`TopBar` · `OpsPanel` (blocos numerados 01–05) · `Telemetry` (Gauge + 4 KPIs + frota) ·
`Timeline` (play chanfrado, relógio, ticks de chegada coloridos, velocidades) · `SiteCard` ·
`Sheet` (mobile, 3 encaixes) · `HudFrame` · `Boot` · `IntroTitle` · pinos DOM arrastáveis.

## 5. Mobile
Mapa em `100dvh`, controles em gaveta inferior (172px / 52% / 86%), KPIs sempre visíveis
no "peek", FAB para modo de adicionar, toque longo adiciona cliente, alvos ≥ 42px.
