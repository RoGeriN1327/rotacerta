"""API do RotaCerta: entrega a percepção ao agente e devolve a ação planejada.

Rodar a partir da raiz do projeto:  uvicorn api.main:app
"""
import os, random, sys

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, RAIZ)
from nucleo.agente import city_map  # noqa: E402
from nucleo.agente_entregas import AgenteEntregas, CenarioInvalido  # noqa: E402

MAX_ENTREGAS = 25
agente = AgenteEntregas(metros_por_celula=10, max_exaustiva=9, max_entregas=MAX_ENTREGAS)

app = FastAPI(title="RotaCerta")


class Veiculo(BaseModel):
    pos: list[int]                  # [x, y] atual do veículo
    restantes: list[int] = []       # índices em `entregas` que ele ainda não entregou


class Cenario(BaseModel):
    grade: list[list[int]]          # 0 = rua, 1 = quarteirão, 2 = rua bloqueada
    deposito: list[int] | None      # [x, y]
    entregas: list[list[int]] = []  # [[x, y], ...]
    bloqueios: list[list[int]] = [] # células extras a bloquear, [[x, y], ...]
    veiculos: dict[str, Veiculo] | None = None  # só durante a simulação


@app.post("/planejar")
def planejar(c: Cenario):
    try:
        return agente.ciclo(grade=c.grade, deposito=c.deposito, entregas=c.entregas, bloqueios=c.bloqueios,
                            veiculos={k: v.model_dump() for k, v in (c.veiculos or {}).items()})
    except CenarioInvalido as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.get("/cenario")
def cenario(entregas: int = 8, seed: int | None = None):
    """Cenário aleatório com o mesmo gerador dos testes (city_map, parâmetros padrão)."""
    entregas = max(1, min(entregas, MAX_ENTREGAS))
    seed = random.randrange(10**6) if seed is None else seed
    grid, pts, _ = city_map(entregas + 1, seed)
    return {"seed": seed, "grade": grid, "deposito": list(pts[0]), "entregas": [list(p) for p in pts[1:]]}


WEB = os.path.join(RAIZ, "web")


@app.get("/")
def index():
    return FileResponse(os.path.join(WEB, "index.html"))


app.mount("/", StaticFiles(directory=WEB), name="web")
