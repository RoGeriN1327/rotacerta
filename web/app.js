'use strict';
// RotaCerta: interface do agente. Percepção (cliques no mapa) → planejamento (POST /planejar) → ação (rotas e veículos).

const ORDEM = ['vizinho', '2opt', 'exaustiva'];
const COR = { vizinho: '#d1495b', '2opt': '#2a9d5c', exaustiva: '#004aad' };
const NOME = { vizinho: 'Vizinho mais próximo', '2opt': 'Otimização 2-opt', exaustiva: 'Busca exaustiva' };
const BS = 4, P = BS + 1;          // quarteirão de 4 células + 1 de rua (igual ao city_map)
const MAX_ENTREGAS = 25, N_ALEATORIO = 8;
const VEL = 7;                     // velocidade dos veículos na simulação, em células por segundo
const C_FUNDO = '#e9e7e1', C_QUART = '#c9c6bd', C_BLOQ = '#d1495b', C_DEP = '#f2a900';

const st = {
  grid: null, dep: null, ent: [],
  res: null, desatualizado: false, motivo: '',
  modo: 'deposito', vista: 'lado', foco: '2opt',
  hover: null, anim: 1, seq: 0, erro: '',
  sim: null,      // simulação em andamento: um veículo por estratégia
  passo: null,    // animação do 2-opt: { i, lista, id }
};

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const paineis = $$('.painel');

// ---------- utilidades ----------
const num = (v, d) => v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtKm = m => num(m / 1000, 2) + ' km';
const fmtMs = ms => ms >= 1000 ? num(ms / 1000, 1) + ' s' : ms >= 10 ? num(ms, 0) + ' ms' : ms >= 1 ? num(ms, 1) + ' ms' : num(ms, 2) + ' ms';
const fmtPct = p => p < 0.05 ? 'ótima' : '+' + num(p, 1) + '%';
const igual = (a, b) => a && b && a[0] === b[0] && a[1] === b[1];
const chave = p => p.join();
const W = () => st.grid[0].length, H = () => st.grid.length;
const M = () => (st.res && st.res.metros_por_celula) || 10;
const idxEntrega = (x, y) => st.ent.findIndex(p => p[0] === x && p[1] === y);
const temPonto = (x, y) => igual(st.dep, [x, y]) || idxEntrega(x, y) >= 0;
const passo = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

function cidadeVazia(w = 41, h = 31) {
  return Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => (x % P === 0 || y % P === 0) ? 0 : 1));
}

// trecho de rua entre dois cruzamentos que contém (x, y); cruzamento = uma célula; quarteirão = null
function trecho(x, y) {
  const v = x % P === 0, h = y % P === 0;
  if (v && h) return [[x, y]];
  if (h) { const x0 = Math.floor(x / P) * P; return [1, 2, 3, 4].map(k => [x0 + k, y]); }
  if (v) { const y0 = Math.floor(y / P) * P; return [1, 2, 3, 4].map(k => [x, y0 + k]); }
  return null;
}
// área interditada: as quatro ruas em volta de um quarteirão
function areaEmVolta(x, y) {
  const x0 = Math.floor(x / P) * P, y0 = Math.floor(y / P) * P;
  return [...trecho(x0 + 1, y0), ...trecho(x0 + 1, y0 + P), ...trecho(x0, y0 + 1), ...trecho(x0 + P, y0 + 1)];
}

// ---------- percepção: cliques do visitante ----------
function avisar(msg) {
  const d = $('#dica'); d.textContent = msg; d.classList.add('alerta');
  clearTimeout(avisar.t); avisar.t = setTimeout(atualizarDica, 3000);
}

function atualizarDica() {
  const d = $('#dica'); d.classList.remove('alerta');
  if (!st.dep) d.textContent = 'Clique numa rua para marcar o depósito (D).';
  else if (st.sim && st.sim.rodando) d.textContent = 'Os veículos estão saindo! Bloqueie uma rua ou adicione uma entrega e veja o agente replanejar.';
  else if (st.modo === 'deposito') d.textContent = 'Clique numa rua para mudar o depósito de lugar.';
  else if (st.modo === 'entrega') d.textContent = 'Clique numa rua para adicionar uma entrega; clique numa entrega para removê-la.';
  else d.textContent = 'Clique numa rua para bloquear ou liberar o trecho; num quarteirão, para interditar a área em volta.';
}

function alternarBloqueio(cells, nome) {
  if (cells.some(([x, y]) => temPonto(x, y))) return avisar('Tire os pontos deste trecho antes de bloqueá-lo.');
  if (st.sim && Object.values(st.sim.carros).some(c => cells.some(p => igual(p, c.cam[c.i]) || igual(p, c.cam[c.i + 1]))))
    return avisar('Há um veículo neste trecho; bloqueie mais à frente.');
  const bloquear = cells.some(([x, y]) => st.grid[y][x] === 0);
  cells.forEach(([x, y]) => { st.grid[y][x] = bloquear ? 2 : 0; });
  mudou(bloquear ? nome + ' bloqueada' : nome + ' liberada');
}

function clicar(x, y, direito) {
  const v = st.grid[y][x], ie = idxEntrega(x, y), ehDep = igual(st.dep, [x, y]);
  if (direito || (st.modo === 'entrega' && ie >= 0)) {
    if (ie >= 0) {
      const [k] = st.ent.splice(ie, 1).map(chave);
      if (st.sim) for (const c of Object.values(st.sim.carros)) { c.restantes.delete(k); c.ordem = c.ordem.filter(o => o !== k); }
      mudou('entrega removida');
    }
    return;
  }
  if (st.modo === 'bloqueio') {
    return v === 1 ? alternarBloqueio(areaEmVolta(x, y), 'área') : alternarBloqueio(trecho(x, y), 'rua');
  }
  if (v === 1) return avisar('Os pontos precisam ficar na rua, não sobre um quarteirão.');
  if (v === 2) return avisar('Este trecho está bloqueado.');
  if (st.modo === 'deposito') {
    if (st.sim) return avisar('Pare a entrega para mudar o depósito de lugar.');
    if (ie >= 0) return avisar('Já existe uma entrega neste ponto.');
    if (ehDep) return;
    const novo = !st.dep;
    st.dep = [x, y];
    if (novo) setModo('entrega');
    return mudou(novo ? 'depósito marcado' : 'depósito mudou de lugar');
  }
  if (ehDep) return avisar('Este ponto já é o depósito.');
  if (st.ent.length >= MAX_ENTREGAS) return avisar(`Máximo de ${MAX_ENTREGAS} entregas.`);
  st.ent.push([x, y]);
  if (st.sim) for (const c of Object.values(st.sim.carros)) if (!c.parado) { c.restantes.add(chave([x, y])); c.fim = false; }
  mudou('nova entrega');
}

function mudou(motivo) {
  st.desatualizado = true; st.motivo = motivo; st.erro = ''; pararPassos();
  if (st.sim && !st.sim.rodando) encerrarSim();  // simulação já terminou: volta ao planejamento
  ciclo('percepcao');
  clearTimeout(mudou.t);
  if (st.sim) mudou.t = setTimeout(replanejarSim, 120);          // durante a entrega o agente sempre reage
  else if ($('#auto').checked) mudou.t = setTimeout(planejar, 120);
  atualizarDica(); atualizarPainel(); desenhar();
}

// ---------- planejamento: chama o agente na API ----------
async function pedirPlano(corpo) {
  const r = await fetch('/planejar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  const j = await r.json();
  if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : 'Cenário inválido.');
  return j;
}
const SEM_SERVIDOR = 'Sem resposta do servidor local. Ele está rodando (uvicorn api.main:app)?';

async function planejar() {
  if (st.sim) return;
  if (!st.dep) { st.res = null; st.desatualizado = false; atualizarDica(); atualizarPainel(); desenhar(); return; }
  const seq = ++st.seq;
  ciclo('planejamento');
  const foto = { dep: st.dep.slice(), ent: st.ent.map(p => p.slice()) };
  try {
    const j = await pedirPlano({ grade: st.grid, deposito: st.dep, entregas: st.ent });
    if (seq !== st.seq) return;  // chegou resposta de um pedido antigo
    j.foto = foto;
    st.res = j; st.desatualizado = false; st.erro = '';
    ciclo('acao'); registrar(j); animar(); atualizarPainel();
  } catch (e) {
    if (seq !== st.seq) return;
    st.erro = e instanceof TypeError ? SEM_SERVIDOR : e.message;
    ciclo(null); atualizarPainel();
  }
}

function ciclo(fase) { $$('#ciclo li').forEach(li => li.classList.toggle('on', li.dataset.f === fase)); }

function log(txt) {
  const li = document.createElement('li'); li.textContent = `${new Date().toLocaleTimeString('pt-BR')} · ${txt}`;
  $('#log').prepend(li);
  while ($('#log').children.length > 3) $('#log').lastChild.remove();
}

function registrar(j) {
  const e = j.estrategias, ms = j.tempo_astar_ms + Object.values(e).reduce((s, x) => s + (x.tempo_ms || 0), 0);
  if (j.simulacao) return log(`Percebi: ${st.motivo}. Os veículos pararam e replanejaram de onde estavam em ${fmtMs(ms)}.`);
  const n = j.entregas - j.inacessiveis.length;
  if (!e.vizinho) return log(j.entregas ? 'Nenhuma entrega alcançável.' : 'Aguardando entregas.');
  const total = j.tempo_astar_ms + e['2opt'].tempo_ms + (e.exaustiva.tempo_ms || 0);
  log(`Percebi: ${st.motivo || 'cenário novo'}. Replanejei ${n} entrega${n > 1 ? 's' : ''} em ${fmtMs(total)} (A*: ${fmtMs(j.tempo_astar_ms)}).`);
}

// ---------- ação: simulação com um veículo por estratégia ----------
function definirCaminho(c, cam) {
  c.cam = cam; c.i = 0; c.f = 0; c.acum = [0];
  for (let k = 1; k < cam.length; k++) c.acum.push(c.acum[k - 1] + passo(cam[k - 1], cam[k]));
}
const falta = c => c.acum[c.acum.length - 1] - c.acum[c.i] - (c.i < c.cam.length - 1 ? c.f * passo(c.cam[c.i], c.cam[c.i + 1]) : 0);
const posCarro = c => {
  const a = c.cam[c.i], b = c.cam[Math.min(c.i + 1, c.cam.length - 1)];
  return [a[0] + (b[0] - a[0]) * c.f, a[1] + (b[1] - a[1]) * c.f];
};

function chegou(c, p) {
  const k = chave(p);
  c.rastro.push(p);
  if (c.restantes.delete(k)) { c.entregues.add(k); c.ordem = c.ordem.filter(o => o !== k); }
}

function andar(c, d) {
  while (d > 0 && c.i < c.cam.length - 1) {
    const L = passo(c.cam[c.i], c.cam[c.i + 1]), resto = (1 - c.f) * L;
    if (d >= resto) { d -= resto; c.percorrido += resto; c.i++; c.f = 0; chegou(c, c.cam[c.i]); }
    else { c.f += d / L; c.percorrido += d; d = 0; }
  }
  if (c.i >= c.cam.length - 1) c.fim = true;
}

function iniciarSim() {
  if (st.sim) return encerrarSim();
  const r = st.res;
  if (!r || st.desatualizado || !r.estrategias['2opt']) return avisar('Monte um cenário com depósito e entregas e espere o agente planejar.');
  pararPassos();
  const keys = r.foto.ent.map(chave), carros = {};
  for (const k of ORDEM) {
    const e = r.estrategias[k];
    if (!e || !e.caminho) continue;
    const c = { percorrido: 0, rastro: [e.caminho[0]], entregues: new Set(), ordem: e.ordem.map(i => keys[i]),
      explorados: e.explorados, tempo_ms: e.tempo_ms, fim: false, parado: null };
    c.restantes = new Set(c.ordem);
    definirCaminho(c, e.caminho);
    carros[k] = c;
  }
  st.sim = { carros, rodando: true, pensando: false, inac: new Set(r.inacessiveis.map(i => keys[i])), avisos: [], t: 0, tp: 0 };
  $('#simular').textContent = '■ Parar entrega';
  ciclo('acao'); log('Os veículos saíram do depósito. Cada um segue a rota da sua estratégia.');
  atualizarDica(); atualizarPainel();
  requestAnimationFrame(loopSim);
}

function loopSim(t) {
  const s = st.sim;
  if (!s || !s.rodando) return;
  const dt = s.t ? Math.min(0.05, (t - s.t) / 1000) : 0; s.t = t;
  if (!s.pensando) {  // enquanto o agente replaneja, os veículos esperam
    for (const c of Object.values(s.carros)) if (!c.fim && !c.parado) andar(c, VEL * dt);
    if (Object.values(s.carros).every(c => c.fim || c.parado)) terminarSim();
  }
  if (t - s.tp > 150) { s.tp = t; atualizarPainel(); }
  desenhar();
  if (s.rodando) requestAnimationFrame(loopSim);
}

function terminarSim() {
  const s = st.sim; s.rodando = false;
  $('#simular').textContent = '↺ Voltar ao planejamento';
  const tot = ORDEM.filter(k => s.carros[k] && !s.carros[k].parado).map(k => `${NOME[k]} ${fmtKm(s.carros[k].percorrido * M())}`);
  log('Todos voltaram ao depósito: ' + tot.join(' · ') + '.');
  ciclo(null); atualizarDica(); atualizarPainel(); desenhar();
}

function encerrarSim() {
  st.sim = null; $('#simular').textContent = '▶ Iniciar entrega';
  st.motivo = 'fim da entrega';
  atualizarDica(); atualizarPainel(); desenhar();
  planejar();  // o mapa pode ter mudado durante a entrega
}

async function replanejarSim() {
  const s = st.sim;
  if (!s || !s.rodando) return;
  const keys = st.ent.map(chave), veiculos = {};
  for (const [k, c] of Object.entries(s.carros)) {
    if (c.parado) continue;
    if (c.f > 0) { c.percorrido += (1 - c.f) * passo(c.cam[c.i], c.cam[c.i + 1]); c.i++; c.f = 0; chegou(c, c.cam[c.i]); }
    veiculos[k] = { pos: c.cam[c.i], restantes: [...c.restantes].map(x => keys.indexOf(x)).filter(i => i >= 0) };
  }
  if (!Object.keys(veiculos).length) return;
  s.pensando = true;
  const seq = ++st.seq;
  ciclo('planejamento');
  try {
    const j = await pedirPlano({ grade: st.grid, deposito: st.dep, entregas: st.ent, veiculos });
    if (seq !== st.seq || st.sim !== s) return;
    for (const [k, e] of Object.entries(j.estrategias)) {
      const c = s.carros[k];
      if (e.caminho) { definirCaminho(c, e.caminho); c.ordem = e.ordem.map(i => keys[i]); c.explorados = e.explorados; c.tempo_ms = e.tempo_ms; c.fim = false; }
      else c.parado = e.motivo;
    }
    s.inac = new Set(j.inacessiveis.map(i => keys[i]));
    s.avisos = j.avisos;
    st.desatualizado = false; st.erro = '';
    ciclo('acao'); registrar(j);
  } catch (e) {
    if (seq !== st.seq || st.sim !== s) return;
    st.erro = e instanceof TypeError ? SEM_SERVIDOR : e.message;
    ciclo(null);
  }
  s.pensando = false;
  atualizarPainel();
}

// ---------- ação: animação do 2-opt ----------
function verPassos() {
  if (st.sim) return avisar('Pare a entrega primeiro.');
  const e = st.res && !st.desatualizado && st.res.estrategias['2opt'];
  if (!e) return avisar('Espere o agente planejar uma rota.');
  if (!e.passos) return avisar('Neste mapa o 2-opt não precisou melhorar nada: a rota do vizinho mais próximo já era a melhor que ele acharia.');
  pararPassos();
  const p = st.passo = { i: 0, lista: e.passos };
  setFoco('2opt'); setVista('uma');
  p.timer = setInterval(() => {
    if (p.i < p.lista.length - 1) p.i++;
    else { clearInterval(p.timer); p.timer = setTimeout(() => { if (st.passo === p) { st.passo = null; desenhar(); } }, 2500); }
    desenhar();
  }, 1400);
}
function pararPassos() { if (st.passo) { clearInterval(st.passo.timer); clearTimeout(st.passo.timer); st.passo = null; } }

// ---------- painel comparativo ----------
function atualizarPainel() {
  const r = st.res, s = st.sim, tb = $('#tabela tbody');
  tb.innerHTML = '';
  const otSim = s && !s.rodando && s.carros.exaustiva && !s.carros.exaustiva.parado ? s.carros.exaustiva.percorrido : null;
  for (const k of ORDEM) {
    const e = r && r.estrategias[k], c = s && s.carros[k];
    let dist = '—', tempo = '—', pct = '—', resumo = '';
    if (s) {
      if (c) {
        const tot = (c.percorrido + (c.parado ? 0 : falta(c))) * M();
        dist = fmtKm(tot); tempo = fmtMs(c.tempo_ms);
        if (otSim) pct = fmtPct(100 * (c.percorrido / otSim - 1));
        resumo = c.parado ? 'Parado' : c.fim ? `Concluída · ${fmtKm(c.percorrido * M())}`
          : `Percorrido ${fmtKm(c.percorrido * M())} · falta ${fmtKm(falta(c) * M())}`;
      } else resumo = 'Sem veículo';
    } else if (e && e.pulada) { tempo = 'não executada'; resumo = 'Não executada'; }
    else if (e) {
      dist = fmtKm(e.distancia_m); tempo = fmtMs(e.tempo_ms);
      pct = e.acima_otima_pct !== undefined ? fmtPct(e.acima_otima_pct) : 'sem ótima';
      resumo = `${dist} · ${tempo}`;
      if ($('#verAstar').checked && e.explorados) resumo += ` · A*: ${e.explorados.length} células`;
    }
    const tr = document.createElement('tr');
    tr.className = st.desatualizado && !s ? 'velho' : '';
    tr.innerHTML = `<td><span class="cor" style="background:${COR[k]}"></span>${NOME[k]}</td>` +
      `<td class="num">${dist}</td><td class="num">${tempo}</td><td class="num">${pct}</td>`;
    tr.onclick = () => { setFoco(k); if (st.vista === 'lado') setVista('uma'); };
    tb.appendChild(tr);
    const pn = paineis.find(p => p.dataset.e === k).querySelector('.resumo');
    pn.textContent = resumo; pn.style.color = COR[k];
  }
  const av = [];
  if (st.erro) av.push(st.erro);
  else if (s) { av.push(...s.avisos); for (const c of Object.values(s.carros)) if (c.parado && !av.includes(c.parado)) av.push(c.parado); }
  else if (r) {
    av.push(...r.avisos);
    if (r.estrategias.exaustiva && r.estrategias.exaustiva.pulada) av.push(r.estrategias.exaustiva.motivo);
  }
  if (!st.dep) av.length = 0;
  $('#avisos').innerHTML = '';
  for (const a of av) { const p = document.createElement('p'); p.textContent = a; $('#avisos').appendChild(p); }

  const sb = !s && !st.desatualizado && r && r.sem_bloqueios;
  $('#custo').textContent = !sb ? '' : sb.acrescimo_pct < 0.05
    ? `Os bloqueios não aumentaram a rota (${fmtKm(sb.com_m)}).`
    : `Custo dos bloqueios: +${num(sb.acrescimo_pct, 0)}% (${fmtKm(sb.com_m)}; sem eles seria ${fmtKm(sb.sem_m)}).`;
}

// ---------- desenho ----------
function animar() {
  const t0 = performance.now(), dur = 900;
  cancelAnimationFrame(animar.id);
  const quadro = t => {
    st.anim = Math.min(1, (t - t0) / dur);
    desenhar();
    if (st.anim < 1) animar.id = requestAnimationFrame(quadro);
  };
  st.anim = 0; animar.id = requestAnimationFrame(quadro);
}

function geometria(cv) {
  const dpr = window.devicePixelRatio || 1, cw = cv.clientWidth, ch = cv.clientHeight;
  if (cv.width !== Math.round(cw * dpr) || cv.height !== Math.round(ch * dpr)) {
    cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
  }
  // mundo: centros das células em inteiros, de -1 a W (margem de uma célula)
  const s = Math.min(cw / (W() + 1), ch / (H() + 1));
  const ox = (cw - s * (W() + 1)) / 2 + s, oy = (ch - s * (H() + 1)) / 2 + s;
  return { dpr, cw, ch, s, ox, oy };
}

function celulaDoMouse(cv, ev) {
  const g = geometria(cv), r = cv.getBoundingClientRect();
  const x = Math.round((ev.clientX - r.left - g.ox) / g.s), y = Math.round((ev.clientY - r.top - g.oy) / g.s);
  return (x >= 0 && y >= 0 && x < W() && y < H()) ? [x, y] : null;
}

function desenhar() { if (st.grid) paineis.forEach(p => desenharPainel(p.querySelector('canvas'), p.dataset.e)); }

// o que mostrar em cada mapa: rota normal, passo do 2-opt ou veículo da simulação
function cena(k) {
  const r = st.res, e = r && r.estrategias[k];
  if (st.passo && k === '2opt') {
    const p = st.passo, atual = p.lista[p.i], keys = r.foto.ent.map(chave);
    return { cam: atual.caminho, ordem: atual.ordem.map(i => keys[i]), anterior: p.i ? p.lista[p.i - 1].caminho : null,
      rotulo: p.i ? `Passo ${p.i} de ${p.lista.length - 1}: trocou 2 trechos · ${fmtKm(atual.distancia_m)} (−${num(p.lista[p.i - 1].distancia_m - atual.distancia_m, 0)} m)`
        : `Ponto de partida: rota do vizinho mais próximo · ${fmtKm(atual.distancia_m)}` };
  }
  if (st.sim) {
    const c = st.sim.carros[k];
    if (!c) return { semRota: true, inac: st.sim.inac };
    return { cam: c.cam.slice(c.i), ordem: c.ordem, carro: c, explorados: c.explorados, inac: st.sim.inac };
  }
  if (!e || e.pulada) return { pulada: e && e.motivo, inac: r && !st.desatualizado ? new Set(r.inacessiveis.map(i => chave(r.foto.ent[i]))) : null };
  const keys = r.foto.ent.map(chave);
  return { cam: e.caminho, ordem: st.desatualizado ? [] : e.ordem.map(i => keys[i]), explorados: e.explorados,
    inac: st.desatualizado ? null : new Set(r.inacessiveis.map(i => keys[i])), animar: true, setas: true };
}

function desenharPainel(cv, k) {
  if (!cv.clientWidth || !cv.clientHeight) return;
  const g = geometria(cv), ctx = cv.getContext('2d'), s = g.s, cor = COR[k];
  const X = x => g.ox + x * s, Y = y => g.oy + y * s;
  ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
  ctx.clearRect(0, 0, g.cw, g.ch);

  // cidade
  ctx.fillStyle = C_FUNDO; ctx.fillRect(X(-1), Y(-1), (W() + 1) * s, (H() + 1) * s);
  ctx.fillStyle = C_QUART;
  for (let by = 0; by < H() - 1; by += P)
    for (let bx = 0; bx < W() - 1; bx += P) {
      ctx.beginPath(); ctx.roundRect(X(bx + 0.75), Y(by + 0.75), (BS - 0.5) * s, (BS - 0.5) * s, 0.6 * s); ctx.fill();
    }

  const c = cena(k);

  // células examinadas pelo A* (opcional)
  if ($('#verAstar').checked && c.explorados && !st.desatualizado) {
    ctx.save(); ctx.globalAlpha = 0.22; ctx.fillStyle = cor;
    for (const [x, y] of c.explorados) ctx.fillRect(X(x - 0.5), Y(y - 0.5), s, s);
    ctx.restore();
  }

  // bloqueios, agrupados por trecho
  const trechos = new Map();
  for (let y = 0; y < H(); y++) for (let x = 0; x < W(); x++) if (st.grid[y][x] === 2) {
    const t = trecho(x, y), kk = t ? t[0].join() + '|' + t[t.length - 1].join() : x + ',' + y;
    if (!trechos.has(kk)) trechos.set(kk, []);
    trechos.get(kk).push([x, y]);
  }
  for (const cells of trechos.values()) {
    const xs = cells.map(p => p[0]), ys = cells.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const hor = x1 > x0, ver = y1 > y0;
    ctx.fillStyle = C_BLOQ;
    ctx.fillRect(X(x0 - (hor ? 0.5 : 0.42)), Y(y0 - (ver ? 0.5 : 0.42)), (x1 - x0 + (hor ? 1 : 0.84)) * s, (y1 - y0 + (ver ? 1 : 0.84)) * s);
    marcaX(ctx, X((x0 + x1) / 2), Y((y0 + y1) / 2), 0.28 * s, '#fff', Math.max(1.5, 0.16 * s));
  }

  // destaque do cursor
  if (st.hover && st.hover.cv === cv) {
    const [hx, hy] = st.hover.c, v = st.grid[hy][hx];
    let cells = [[hx, hy]];
    if (st.modo === 'bloqueio') cells = v === 1 ? areaEmVolta(hx, hy) : trecho(hx, hy);
    const ok = st.modo === 'bloqueio' || v === 0 || temPonto(hx, hy);
    ctx.strokeStyle = ok ? (st.modo === 'bloqueio' ? C_BLOQ : '#004aad') : '#999';
    ctx.lineWidth = 2;
    for (const [x, y] of cells) ctx.strokeRect(X(x - 0.5) + 1, Y(y - 0.5) + 1, s - 2, s - 2);
  }

  // rota anterior (animação do 2-opt) e rastro já percorrido (simulação)
  const lw = Math.max(2.5, 0.42 * s);
  if (c.anterior) linha(ctx, c.anterior, X, Y, '#555', lw * 0.6, 0.5, [lw, lw]);
  if (c.carro) linha(ctx, c.carro.rastro.concat([posCarro(c.carro)]), X, Y, cor, lw * 0.55, 0.35);

  // rota
  if (c.cam && c.cam.length) {
    const fr = c.animar ? st.anim : 1;
    const cam = c.carro ? [posCarro(c.carro), ...c.cam.slice(1)] : c.cam;
    ctx.save();
    ctx.globalAlpha = st.desatualizado && !st.sim ? 0.3 : 0.9;
    const n = Math.max(1, fr * (cam.length - 1)), ult = Math.floor(n);
    const parte = cam.slice(0, ult + 1);
    if (ult < cam.length - 1) { const f = n - ult, a = cam[ult], b = cam[ult + 1]; parte.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]); }
    linha(ctx, parte, X, Y, cor, lw, 1);
    if (fr >= 1 && c.ordem) setas(ctx, cam, c.ordem, cor, X, Y, s);
    ctx.restore();
  }

  // pontos: numerados pela ordem de visita desta estratégia
  const raio = Math.max(8, 0.95 * s), entregues = c.carro ? c.carro.entregues : new Set();
  st.ent.forEach(([x, y]) => {
    const kk = chave([x, y]);
    ctx.beginPath(); ctx.arc(X(x), Y(y), raio, 0, 2 * Math.PI);
    ctx.lineWidth = Math.max(2, 0.28 * s);
    if (entregues.has(kk)) {
      ctx.fillStyle = cor; ctx.fill(); ctx.strokeStyle = cor; ctx.stroke();
      return texto(ctx, '✓', X(x), Y(y), raio * 1.2, '#fff');
    }
    ctx.fillStyle = '#fff'; ctx.fill();
    if (c.inac && c.inac.has(kk)) {
      ctx.strokeStyle = '#888'; ctx.stroke(); return marcaX(ctx, X(x), Y(y), raio * 0.5, C_BLOQ, Math.max(2, 0.25 * s));
    }
    const n = c.ordem ? c.ordem.indexOf(kk) + 1 : 0;
    ctx.strokeStyle = n ? cor : '#777'; ctx.stroke();
    if (n) texto(ctx, String(n), X(x), Y(y), raio * (n > 9 ? 0.95 : 1.15), cor);
  });
  if (st.dep) {
    const [x, y] = st.dep, l = Math.max(18, 2 * s);
    ctx.fillStyle = C_DEP; ctx.fillRect(X(x) - l / 2, Y(y) - l / 2, l, l);
    ctx.lineWidth = Math.max(1.5, 0.2 * s); ctx.strokeStyle = '#000'; ctx.strokeRect(X(x) - l / 2, Y(y) - l / 2, l, l);
    texto(ctx, 'D', X(x), Y(y), l * 0.62, '#000');
  }

  // veículo
  if (c.carro && !c.carro.fim) {
    const [x, y] = posCarro(c.carro), rr = Math.max(11, 1.25 * s);
    ctx.beginPath(); ctx.arc(X(x), Y(y), rr, 0, 2 * Math.PI);
    ctx.fillStyle = cor; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke();
    texto(ctx, '🚚', X(x), Y(y), rr * 1.15, '#fff');
    if (st.sim.pensando) rotulo(ctx, 'O agente está replanejando…', cor);
    else if (c.carro.parado) rotulo(ctx, 'Veículo parado', C_BLOQ);
  }

  // mensagens sobre o mapa
  if (c.rotulo) rotulo(ctx, c.rotulo, cor);
  if (c.pulada) {
    const m = c.pulada.match(/seriam ([\d.]+) rotas/);
    faixa(ctx, g, ['Busca exaustiva não executada', m ? `seriam ${m[1]} rotas possíveis` : 'entregas demais'], cor);
  } else if (c.semRota) faixa(ctx, g, ['Sem veículo nesta estratégia'], cor);
  else if (!st.dep) faixa(ctx, g, ['Clique numa rua para marcar o depósito'], '#004aad');
}

function linha(ctx, pts, X, Y, cor, lw, alfa, tracejado) {
  if (pts.length < 2) return;
  ctx.save();
  ctx.globalAlpha *= alfa; ctx.strokeStyle = cor; ctx.lineWidth = lw; ctx.lineJoin = ctx.lineCap = 'round';
  if (tracejado) ctx.setLineDash(tracejado);
  ctx.beginPath(); ctx.moveTo(X(pts[0][0]), Y(pts[0][1]));
  for (let i = 1; i < pts.length; i++) ctx.lineTo(X(pts[i][0]), Y(pts[i][1]));
  ctx.stroke(); ctx.restore();
}

function setas(ctx, cam, ordem, cor, X, Y, s) {
  // divide o caminho em trechos (entre paradas) e põe uma seta no meio de cada um
  const paradas = ordem.map(k => k.split(',').map(Number)), trechos = [];
  let atual = [cam[0]], k = 0;
  for (let i = 1; i < cam.length; i++) {
    atual.push(cam[i]);
    if (igual(cam[i], paradas[k])) { trechos.push(atual); atual = [cam[i]]; k++; }
  }
  trechos.push(atual);
  ctx.fillStyle = cor;
  const t = Math.max(5, 0.55 * s);
  for (const tr of trechos) {
    if (tr.length < 4) continue;
    const m = Math.floor(tr.length / 2) - 1, a = tr[m], b = tr[m + 1];
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), cx = X((a[0] + b[0]) / 2), cy = Y((a[1] + b[1]) / 2);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * t, cy + Math.sin(ang) * t);
    ctx.lineTo(cx + Math.cos(ang + 2.4) * t, cy + Math.sin(ang + 2.4) * t);
    ctx.lineTo(cx + Math.cos(ang - 2.4) * t, cy + Math.sin(ang - 2.4) * t);
    ctx.closePath(); ctx.fill();
  }
}

function marcaX(ctx, cx, cy, r, cor, lw) {
  ctx.save(); ctx.strokeStyle = cor; ctx.lineWidth = lw; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(cx - r, cy - r); ctx.lineTo(cx + r, cy + r); ctx.moveTo(cx + r, cy - r); ctx.lineTo(cx - r, cy + r);
  ctx.stroke(); ctx.restore();
}

function texto(ctx, t, x, y, tam, cor) {
  ctx.fillStyle = cor; ctx.font = `bold ${tam}px "DejaVu Sans", "Segoe UI", "Segoe UI Emoji", sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t, x, y + tam * 0.05);
}

function rotulo(ctx, t, cor) {
  const tam = Math.max(14, Math.min(22, ctx.canvas.clientWidth / 34));
  ctx.font = `bold ${tam}px "DejaVu Sans", "Segoe UI", sans-serif`;
  const w = ctx.measureText(t).width + tam * 1.2;
  ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.fillRect(6, 6, w, tam * 1.8);
  ctx.strokeStyle = cor; ctx.lineWidth = 2; ctx.strokeRect(6, 6, w, tam * 1.8);
  ctx.fillStyle = cor; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(t, 6 + tam * 0.6, 6 + tam * 0.95);
}

function faixa(ctx, g, linhas, cor) {
  const tam = Math.max(14, Math.min(26, g.cw / 22)), h = tam * 1.5 * linhas.length + tam;
  ctx.fillStyle = 'rgba(255,255,255,.88)'; ctx.fillRect(0, g.ch / 2 - h / 2, g.cw, h);
  linhas.forEach((l, i) => texto(ctx, l, g.cw / 2, g.ch / 2 - h / 2 + tam + i * tam * 1.5, i ? tam * 0.85 : tam, cor));
}

// ---------- controles ----------
function setModo(m) { st.modo = m; $$('#modos button').forEach(b => b.classList.toggle('on', b.dataset.modo === m)); atualizarDica(); desenhar(); }
function setVista(v) {
  st.vista = v; document.body.classList.toggle('uma', v === 'uma');
  $$('#vistas button').forEach(b => b.classList.toggle('on', b.dataset.vista === v));
  requestAnimationFrame(desenhar);
}
function setFoco(k) {
  st.foco = k;
  paineis.forEach(p => p.classList.toggle('foco', p.dataset.e === k));
  $$('#abas button').forEach(b => b.classList.toggle('on', b.dataset.e === k));
  requestAnimationFrame(desenhar);
}

async function cenarioAleatorio() {
  if (st.sim) encerrarSim();
  pararPassos();
  try {
    const r = await fetch(`/cenario?entregas=${N_ALEATORIO}`);
    const j = await r.json();
    st.grid = j.grade; st.dep = j.deposito; st.ent = j.entregas;
    setModo('entrega');
    mudou('cenário aleatório');
    if (!$('#auto').checked) planejar();
  } catch (e) {
    st.erro = SEM_SERVIDOR;
    if (!st.grid) st.grid = cidadeVazia();
    atualizarPainel(); desenhar();
  }
}

function limpar() {
  if (st.sim) encerrarSim();
  pararPassos();
  st.grid = cidadeVazia(W(), H()); st.dep = null; st.ent = []; st.res = null; st.erro = ''; st.desatualizado = false;
  st.seq++; ciclo(null); setModo('deposito'); atualizarDica(); atualizarPainel(); desenhar();
}

$$('#modos button').forEach(b => b.onclick = () => setModo(b.dataset.modo));
$$('#vistas button').forEach(b => b.onclick = () => setVista(b.dataset.vista));
$$('#abas button').forEach(b => b.onclick = () => setFoco(b.dataset.e));
$('#aleatorio').onclick = cenarioAleatorio;
$('#limpar').onclick = limpar;
$('#planejar').onclick = () => { st.motivo = st.motivo || 'pedido manual'; planejar(); };
$('#simular').onclick = iniciarSim;
$('#passos').onclick = verPassos;
$('#verAstar').onchange = () => { atualizarPainel(); desenhar(); };
$('#auto').onchange = () => { if ($('#auto').checked && st.desatualizado) planejar(); };

for (const p of paineis) {
  const cv = p.querySelector('canvas');
  cv.addEventListener('mousedown', ev => {
    const c = celulaDoMouse(cv, ev);
    if (c && st.grid) clicar(c[0], c[1], ev.button === 2);
  });
  cv.addEventListener('contextmenu', ev => ev.preventDefault());
  cv.addEventListener('mousemove', ev => {
    const c = celulaDoMouse(cv, ev);
    const antes = st.hover && st.hover.c.join();
    st.hover = c ? { cv, c } : null;
    if ((c && c.join()) !== antes && st.anim >= 1 && !(st.sim && st.sim.rodando)) desenhar();
  });
  cv.addEventListener('mouseleave', () => { st.hover = null; desenhar(); });
}

document.addEventListener('keydown', ev => {
  if (ev.target.tagName === 'INPUT' || ev.ctrlKey || ev.altKey || ev.metaKey) return;
  const k = ev.key.toLowerCase();
  if (k === 'd') setModo('deposito');
  else if (k === 'e') setModo('entrega');
  else if (k === 'b') setModo('bloqueio');
  else if (k === 'r') cenarioAleatorio();
  else if (k === 'l') limpar();
  else if (k === 's') iniciarSim();
  else if (k === 'o') verPassos();
  else if (k === 'a') { $('#verAstar').checked = !$('#verAstar').checked; atualizarPainel(); desenhar(); }
  else if (k === ' ') { ev.preventDefault(); planejar(); }
  else if (['1', '2', '3'].includes(k)) { setFoco(ORDEM[+k - 1]); setVista('uma'); }
  else if (k === '0') setVista('lado');
});

new ResizeObserver(desenhar).observe($('#mapas'));
setVista('lado'); setFoco('2opt'); setModo('deposito');
cenarioAleatorio();
