# RotaCerta: Agente Inteligente para Otimização de Rotas de Entrega

Aplicação web interativa em que o visitante assume o papel de uma central de entregas: marca o depósito e os pontos de entrega no mapa e posiciona obstáculos (ruas bloqueadas e áreas interditadas). Um **agente baseado em objetivos** usa o **A\*** para calcular caminhos que desviam dos obstáculos e resolve o **problema do caixeiro-viajante** com três estratégias, exibidas lado a lado com distância total e tempo de processamento:

- **Vizinho mais próximo**: vai sempre para a entrega mais perto;
- **Otimização 2-opt**: melhora a rota trocando 2 trechos por vez;
- **Busca exaustiva**: testa todas as ordens possíveis (rota ótima, até 9 entregas).

Ao adicionar pontos ou obstáculos, inclusive com os veículos em movimento, o agente percebe a mudança e replaneja em tempo real. Tudo roda localmente, sem internet.

Trabalho da disciplina Agentes Inteligentes (FASOFT / UniRV), por Rogger Martins Guimarães e José Henrike Andreatta Fernandes.

## Como rodar

Requer Python 3.10 ou superior.

```bash
pip install -r requirements.txt
uvicorn api.main:app
```

Abra <http://localhost:8000> no navegador (de preferência em tela cheia, F11).

## Como usar

| Ação | Botão | Atalho |
|---|---|---|
| Marcar o depósito | Depósito | D |
| Adicionar ou remover entregas | Entregas (ou botão direito) | E |
| Bloquear/liberar um trecho de rua; clicar num quarteirão interdita a área em volta | Bloquear rua | B |
| Gerar um cenário aleatório / limpar o mapa | Cenário aleatório / Limpar | R / L |
| Planejar manualmente | Planejar | Espaço |
| Simular a entrega com um veículo por estratégia | Iniciar entrega | S |
| Ver o 2-opt melhorando a rota passo a passo | Ver o 2-opt melhorando | O |
| Mostrar as células examinadas pelo A\* | Mostrar busca do A\* | A |
| Ver uma estratégia por vez / lado a lado | Uma por vez / Lado a lado | 1, 2, 3 / 0 |

## Arquitetura

O agente segue o ciclo **percepção → planejamento → ação** (Russell & Norvig):

1. **Interface** (`web/`): HTML5 Canvas e JavaScript puro, sem dependências externas. Recebe os cliques do visitante (sensores) e desenha as rotas e os veículos (atuadores).
2. **Orquestração** (`api/main.py`): FastAPI recebe o cenário e o entrega ao agente.
3. **Agente** (`nucleo/agente_entregas.py`): classe `AgenteEntregas` com `perceber()` (valida e monta o estado do ambiente), `planejar()` (A\* entre todos os pontos + estratégias do caixeiro-viajante) e `agir()` (ordem de visita e caminho célula a célula para cada veículo).
4. **Algoritmos** (`nucleo/agente.py`): A\* com heurística octil, matriz de distâncias, vizinho mais próximo, 2-opt, busca exaustiva e o gerador de cidades `city_map`. Python puro.

## Estrutura

```
api/main.py                 API (POST /planejar, GET /cenario) e servidor da interface
nucleo/agente.py            algoritmos de busca
nucleo/agente_entregas.py   agente baseado em objetivos
web/                        interface (index.html, style.css, app.js)
testes/benchmark.py         experimento com 30 mapas e sementes fixas
testes/resultados.json      resultados oficiais do experimento
```

## Resultados

Experimento com 30 cidades (8 entregas, 14 ruas bloqueadas, sementes 0 a 29), reproduzível com `python testes/benchmark.py`:

| Métrica | Valor |
|---|---|
| Vizinho mais próximo, acima da ótima | +8,6% |
| 2-opt, acima da ótima | +0,7% (ótima em 24 de 30 mapas) |
| Tempo do 2-opt | < 0,1 ms |
| Busca exaustiva | 56 ms (8 entregas), 367 ms (9), 3,8 s (10) |
| Acréscimo dos bloqueios na rota ótima | +7% em média (até 28%) |
