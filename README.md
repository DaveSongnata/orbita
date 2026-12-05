<div align="center">

# ÓRBITA

**Roteirizador de entregas com visualização 3D: cadastre o hub, a frota e os pedidos e receba a melhor ordem de entrega para cada veículo, já com o link do Google Maps ou do Waze.**

[![App no ar](https://img.shields.io/badge/app-orbita.souza2.com-c5ff00?style=for-the-badge&labelColor=0b1026)](https://orbita.souza2.com)
[![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-3b82f6?style=for-the-badge&labelColor=0b1026)](LICENSE)

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![React 19](https://img.shields.io/badge/React_19-20232A?logo=react&logoColor=61DAFB)
![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white)
![MapLibre GL](https://img.shields.io/badge/MapLibre_GL-396CB2?logo=maplibre&logoColor=white)
![deck.gl](https://img.shields.io/badge/deck.gl-0b1026)
![Web Workers](https://img.shields.io/badge/Web_Workers-0b1026)
![Vercel](https://img.shields.io/badge/Vercel-000000?logo=vercel&logoColor=white)

[**Abrir o app**](https://orbita.souza2.com) · [Arquitetura](docs/SYSTEM-DESIGN.md) · [Design system](docs/DESIGN-SYSTEM.md)

![Cenário de demonstração em Manaus: três veículos, catorze entregas, isócronas de 5, 10 e 15 minutos e as rotas otimizadas](docs/img/demo.png)

</div>

<!-- Vídeo de demonstração: edite este README no GitHub e arraste o .mp4 para cá; o GitHub gera o player sozinho. -->

## O que ele resolve

Uma distribuidora pequena sai todo dia com alguns veículos e uma lista de entregas. Em geral alguém decide a ordem de cabeça, e os veículos cruzam a cidade mais vezes do que o necessário. O ÓRBITA recebe os dados do dia e devolve um roteiro por veículo:

1. **Cidade:** a busca de endereços passa a priorizar a cidade escolhida.
2. **Hub de distribuição:** um ou mais pontos de saída (até 10).
3. **Veículos:** nome e capacidade de cada um, que podem ser diferentes (até 30).
4. **Pedidos:** endereço e quantidade de volumes (até 300). Dá para digitar um por um ou colar uma lista inteira (`endereço; quantidade`).
5. **Horário:** hora de saída, minutos por entrega, se o veículo volta ao hub e o nível de trânsito.

O que sai, para cada veículo:
- a sequência das paradas com o horário previsto de chegada e a carga levada;
- o link da rota no **Google Maps**, com as paradas;
- o link do **Waze** para cada parada;
- o texto pronto para mandar no WhatsApp, uma planilha CSV e um link que reabre o plano inteiro.

Tudo roda no navegador, sem cadastro.

### Roteiro por veículo

![Plano próprio em Manaus: dois veículos, sete pedidos e o roteiro do primeiro veículo com horários e botões de Google Maps, Waze e WhatsApp](docs/img/roteiro.png)

### No celular

O app foi pensado para quem monta a rota pelo celular. A gaveta inferior se adapta ao teclado virtual, e o link da rota abre direto no app de navegação.

<p align="center">
  <img src="docs/img/mobile-3d.png" width="260" alt="Visão 3D do centro de Manaus no celular, com as rotas e os pontos de entrega">
  &nbsp;
  <img src="docs/img/mobile-plano.png" width="260" alt="Cadastro de veículos e pedidos no celular">
  &nbsp;
  <img src="docs/img/mobile-roteiro.png" width="260" alt="Roteiro do veículo no celular, com horários e botões do Waze">
</p>

### Tela inicial

![Tela inicial com os botões Criar minha rota e Ver demonstração](docs/img/home.png)

## Como funciona

- **Rotas pelas ruas, com tempo aproximado.** Distâncias e tempos vêm da malha viária do OpenStreetMap, calculados pelo servidor público do [OSRM](https://project-osrm.org/), e não da linha reta. O tempo é estimado para rua livre, ajustado pelo nível de trânsito que o usuário escolhe; não há trânsito em tempo real. Esse servidor aceita 100 coordenadas por consulta, então o app monta a matriz em blocos e guarda cada par já consultado. Acrescentar um pedido busca só as linhas novas.
- **Otimização da frota.** O problema é um roteamento de veículos com capacidade, vários hubs e frota de capacidades diferentes:
  - Uma construção inicial por inserção mais barata é melhorada por *simulated annealing* (trocar paradas de veículo, trocar paradas entre si e 2-opt), seguida de um polimento 2-opt em cada rota.
  - O objetivo prioriza a hora em que o último veículo termina, o que distribui o trabalho pela frota, e penaliza o excesso de carga.
  - Roda num Web Worker, com tempo máximo de 2,5 s.
- **Isócronas.** As áreas aproximadas que se alcançam em 5, 10 e 15 minutos a partir de cada hub vêm da amostragem radial de tempos pela malha viária, com contornos suavizados.
- **Visualização 3D.** MapLibre GL com deck.gl no mesmo contexto WebGL, prédios em 3D e a simulação dos veículos percorrendo as rotas no tempo previsto.
- **Sem backend, sem chave de API, sem variável de ambiente.** O app é estático e só usa serviços públicos gratuitos: OpenFreeMap para o mapa, OSRM para as rotas, Photon e Nominatim para os endereços.

Medições com o teste de carga (`scripts/stress.mjs`):

| Cenário | Consultas ao OSRM | Tempo de ponta a ponta |
|---|---|---|
| 150 pedidos, 2 hubs, 11 veículos | 6 | 7,5 s |
| 298 pedidos | 15 | 13,3 s |
| Mais 1 pedido num plano já calculado | só as linhas novas | 3,3 s |

Os detalhes estão em [`docs/SYSTEM-DESIGN.md`](docs/SYSTEM-DESIGN.md): algoritmo, matriz em blocos, isócronas, regras contra piscadas na renderização e o modo de digitação no celular (teclado virtual do iPhone).

## Stack

TypeScript · React 19 · Vite · Zustand · MapLibre GL 5 · deck.gl 9 · GSAP · Web Workers · Puppeteer (testes de ponta a ponta) · Vercel

## Limitações conhecidas

- O trânsito é um multiplicador escolhido pelo usuário (livre, normal ou pico), não um dado em tempo real.
- O Waze não aceita várias paradas num link só. Por isso o app gera um link por parada. O Google Maps aceita até 9 paradas intermediárias por link, e rotas maiores saem divididas em partes.
- Cada veículo faz uma viagem só. Se os volumes passam da capacidade da frota, o plano sai com um aviso.
- O servidor público do OSRM tem limite de uso. O app tem fila, cache e, se o OSRM cair, troca para uma estimativa, marcando isso na tela.

## Rodar localmente

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # gera dist/
```

Os testes de ponta a ponta usam o Chrome instalado na máquina:

```bash
node scripts/custom-flow.mjs http://localhost:4173/ ./saida desktop   # cidade → hub → frota → pedidos → roteiro
node scripts/mobile-kbd.mjs  http://localhost:4173/ ./saida 375 553   # celular com teclado aberto
```

## Como foi feito

Construí o ÓRBITA com desenvolvimento orientado por agentes de IA (Claude Code). Eu defini o produto e os requisitos, testei cada versão como usuário, inclusive no iPhone, e pedi as correções. Os agentes escreveram o código, e os testes automatizados de cada fluxo estão em `scripts/`. O arquivo [`CLAUDE.md`](CLAUDE.md) é o guia que os agentes seguem neste repositório.

## Créditos

Mapa © [OpenFreeMap](https://openfreemap.org/), [OpenMapTiles](https://openmaptiles.org/) e colaboradores do [OpenStreetMap](https://www.openstreetmap.org/copyright). Rotas: [OSRM](https://project-osrm.org/). Endereços: [Photon](https://photon.komoot.io/) (komoot) e [Nominatim](https://nominatim.org/).

## Licença

[MIT](LICENSE)
