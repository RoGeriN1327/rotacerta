"""Agente baseado em objetivos do RotaCerta (Russell & Norvig).

Ciclo:  perceber (estado do mapa)  →  planejar (busca: A* + caixeiro-viajante)  →  agir (comandos para os veículos).
Quando o ambiente muda (rua bloqueada, entrega nova), a interface chama o ciclo de novo e o agente replaneja.
"""
import math, time

from .agente import (brute_force, brute_force_path, dist_matrix, nearest_neighbor,
                     nearest_neighbor_path, tour_len, two_opt)


class CenarioInvalido(ValueError):
    pass


def _ms(t0):
    return 1000 * (time.perf_counter() - t0)


class AgenteEntregas:
    ESTRATEGIAS = ('vizinho', '2opt', 'exaustiva')

    def __init__(self, metros_por_celula=10, max_exaustiva=9, max_entregas=25):
        self.M = metros_por_celula
        self.max_exaustiva = max_exaustiva
        self.max_entregas = max_entregas

    def ciclo(self, **percepcao):
        return self.agir(self.planejar(self.perceber(**percepcao)))

    # ---------------- 1. Percepção ----------------
    def perceber(self, grade, deposito, entregas=(), bloqueios=(), veiculos=None):
        """Valida o que o agente recebeu e monta o estado do ambiente."""
        grid = [list(r) for r in grade]
        H = len(grid)
        W = len(grid[0]) if H else 0
        if not H or any(len(r) != W for r in grid):
            raise CenarioInvalido("Grade inválida.")
        for x, y in bloqueios:
            if 0 <= x < W and 0 <= y < H and grid[y][x] == 0:
                grid[y][x] = 2
        if deposito is None:
            raise CenarioInvalido("Marque o depósito no mapa antes de planejar.")
        if len(entregas) > self.max_entregas:
            raise CenarioInvalido(f"Máximo de {self.max_entregas} entregas.")
        pts = [tuple(deposito)] + [tuple(p) for p in entregas]
        for i, (x, y) in enumerate(pts):
            nome = "O depósito" if i == 0 else f"A entrega em ({x}, {y})"
            if not (0 <= x < W and 0 <= y < H):
                raise CenarioInvalido(f"{nome} está fora do mapa.")
            if grid[y][x] == 1:
                raise CenarioInvalido(f"{nome} está sobre um quarteirão; os pontos precisam ficar na rua.")
            if grid[y][x] != 0:
                raise CenarioInvalido(f"{nome} está sobre uma rua bloqueada.")
        if len(set(pts)) != len(pts):
            raise CenarioInvalido("Há pontos repetidos no mesmo lugar.")
        vs = {}
        for k, v in (veiculos or {}).items():  # simulação: onde cada veículo está e o que falta entregar
            x, y = v["pos"]
            if k not in self.ESTRATEGIAS or not (0 <= x < W and 0 <= y < H) or grid[y][x] == 1:
                raise CenarioInvalido("Posição de veículo inválida.")
            if any(not 0 <= i < len(entregas) for i in v["restantes"]):
                raise CenarioInvalido("Entrega restante inválida.")
            vs[k] = ((x, y), sorted(set(v["restantes"])))
        return {"grid": grid, "deposito": pts[0], "entregas": pts[1:], "veiculos": vs}

    # ---------------- 2. Planejamento ----------------
    def planejar(self, estado):
        grid, dep, ent = estado["grid"], estado["deposito"], estado["entregas"]
        plano = {"entregas": len(ent), "simulacao": bool(estado["veiculos"]), "estrategias": {},
                 "inacessiveis": set(), "tempo_astar_ms": 0.0, "sem_bloqueios": None}
        if estado["veiculos"]:  # cada veículo replaneja de onde está, só com o que falta, e volta ao depósito
            for k, (pos, rest) in estado["veiculos"].items():
                self._resolver(plano, grid, pos, rest, ent, dep, [k])
        elif ent:
            self._resolver(plano, grid, dep, list(range(len(ent))), ent, None, self.ESTRATEGIAS)
            plano["sem_bloqueios"] = self._sem_bloqueios(grid, dep, ent, plano)
        return plano

    def _resolver(self, plano, grid, inicio, idxs, ent, fim, quais):
        """Formula o problema (A* entre todos os pontos) e roda as estratégias pedidas.
        fim=None: rota fechada (volta ao início). Senão, rota aberta de `inicio` até `fim`."""
        pts = [inicio] + [ent[i] for i in idxs] + ([fim] if fim else [])
        t0 = time.perf_counter()
        E = {}
        D, P = dist_matrix(grid, pts, E)
        plano["tempo_astar_ms"] += _ms(t0)
        meio = range(1, len(idxs) + 1)
        plano["inacessiveis"].update(idxs[j - 1] for j in meio if D[0][j] == math.inf)
        est = plano["estrategias"]
        if fim and D[0][-1] == math.inf:
            for k in quais:
                est[k] = {"preso": True, "motivo": "Um veículo ficou cercado por bloqueios e não consegue voltar ao depósito."}
            return
        K = [0] + [j for j in meio if D[0][j] < math.inf] + ([len(pts) - 1] if fim else [])
        if len(K) == 1:
            return
        Dk = [[D[a][b] for b in K] for a in K]
        ctx = {"idxs": idxs, "K": K, "D": Dk, "P": P, "E": E}
        aberta = fim is not None
        m = len(K) - (2 if aberta else 1)  # entregas alcançáveis

        t0 = time.perf_counter()
        nn = (nearest_neighbor_path if aberta else nearest_neighbor)(Dk)
        t_nn = _ms(t0)
        if "vizinho" in quais:
            est["vizinho"] = {"tour": nn, "tempo_ms": t_nn, "ctx": ctx}
        if "2opt" in quais:  # parte da rota do vizinho mais próximo e a melhora
            passos = [nn[:]]
            t0 = time.perf_counter()
            o2 = two_opt(Dk, nn, passos)
            est["2opt"] = {"tour": o2, "tempo_ms": t_nn + _ms(t0), "passos": passos, "ctx": ctx}
        if "exaustiva" in quais:
            if m <= self.max_exaustiva:
                t0 = time.perf_counter()
                bf = (brute_force_path if aberta else brute_force)(Dk)
                est["exaustiva"] = {"tour": bf, "tempo_ms": _ms(t0), "ctx": ctx}
            else:
                rotas = f"{math.factorial(m):,}".replace(",", ".")
                est["exaustiva"] = {"pulada": True, "motivo": (
                    f"Com {m} entregas seriam {rotas} rotas possíveis. A busca exaustiva só roda "
                    f"até {self.max_exaustiva} entregas (cada entrega a mais ≈ 10× mais tempo).")}

    def _sem_bloqueios(self, grid, dep, ent, plano):
        """Planeja as mesmas entregas numa cidade sem bloqueios, para medir quanto eles custam."""
        est = plano["estrategias"]
        if plano["inacessiveis"] or "2opt" not in est:
            return None
        ref = "exaustiva" if "tour" in est.get("exaustiva", {}) and len(ent) <= 8 else "2opt"
        livre = [[1 if v == 1 else 0 for v in r] for r in grid]
        D, _ = dist_matrix(livre, [dep] + list(ent))
        t = brute_force(D) if ref == "exaustiva" else two_opt(D, nearest_neighbor(D))
        com = tour_len(est[ref]["ctx"]["D"], est[ref]["tour"]) * self.M
        sem = tour_len(D, t) * self.M
        return {"com_m": com, "sem_m": sem, "acrescimo_pct": max(0.0, 100 * (com / sem - 1)) if sem else 0.0}

    # ---------------- 3. Ação ----------------
    def agir(self, plano):
        """Transforma o plano em comandos para a interface: ordem de visita e células que cada veículo percorre."""
        resp = {"metros_por_celula": self.M, "entregas": plano["entregas"], "simulacao": plano["simulacao"],
                "inacessiveis": sorted(plano["inacessiveis"]), "tempo_astar_ms": plano["tempo_astar_ms"],
                "sem_bloqueios": plano["sem_bloqueios"], "avisos": [], "estrategias": {}}
        for k, e in plano["estrategias"].items():
            if "tour" not in e:
                resp["estrategias"][k] = e
                continue
            out = self._comando(e["ctx"], e["tour"])
            out["tempo_ms"] = e["tempo_ms"]
            if len(e.get("passos", [])) > 1:
                out["passos"] = [self._comando(e["ctx"], t, explorados=False) for t in e["passos"]]
            resp["estrategias"][k] = out
        ot = resp["estrategias"].get("exaustiva", {}).get("distancia_m")
        if ot is not None and not plano["simulacao"]:
            for e in resp["estrategias"].values():
                if "distancia_m" in e:
                    e["acima_otima_pct"] = 100 * (e["distancia_m"] / ot - 1) if ot else 0.0
        q = len(resp["inacessiveis"])
        if q:
            s = q > 1
            resp["avisos"].append(
                f"{q} entrega{'s' if s else ''} inacessíve{'is' if s else 'l'} por causa dos bloqueios "
                f"(marcada{'s' if s else ''} com ✕). O agente planejou só as alcançáveis.")
        if not plano["entregas"]:
            resp["avisos"].append("Adicione pontos de entrega para o agente planejar.")
        return resp

    def _comando(self, ctx, tour, explorados=True):
        K, P, E, idxs = ctx["K"], ctx["P"], ctx["E"], ctx["idxs"]
        cam, exp = [], set()
        for a, b in zip(tour, tour[1:]):
            seg = P[(K[a], K[b])]
            cam += seg if not cam else seg[1:]
            if explorados:
                exp.update(E[(K[a], K[b])])
        out = {"ordem": [idxs[K[t] - 1] for t in tour if 0 < K[t] <= len(idxs)],  # índices em `entregas`
               "caminho": [list(c) for c in cam],
               "distancia_m": tour_len(ctx["D"], tour) * self.M}
        if explorados:
            out["explorados"] = [list(c) for c in sorted(exp)]  # células que o A* examinou nesses trechos
        return out
