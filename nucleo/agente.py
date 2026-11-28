import heapq, math, itertools, random, time

def astar(grid, start, goal, explored=None):  # explored: lista opcional que recebe as células expandidas
    H, W = len(grid), len(grid[0])
    def h(p):  # distância octil
        dx, dy = abs(p[0]-goal[0]), abs(p[1]-goal[1])
        return (dx+dy) + (math.sqrt(2)-2)*min(dx, dy)
    openq = [(h(start), 0.0, start)]
    g = {start: 0.0}; came = {}
    while openq:
        _, gc, cur = heapq.heappop(openq)
        if cur == goal:
            path = [cur]
            while cur in came: cur = came[cur]; path.append(cur)
            return gc, path[::-1]
        if gc > g[cur]: continue
        if explored is not None: explored.append(cur)
        for dx in (-1,0,1):
            for dy in (-1,0,1):
                if dx == dy == 0: continue
                nx, ny = cur[0]+dx, cur[1]+dy
                if not (0 <= nx < W and 0 <= ny < H) or grid[ny][nx]: continue
                if dx and dy and (grid[cur[1]][nx] or grid[ny][cur[0]]): continue  # sem cortar quinas
                ng = gc + (math.sqrt(2) if dx and dy else 1)
                if ng < g.get((nx,ny), 1e18):
                    g[(nx,ny)] = ng; came[(nx,ny)] = cur
                    heapq.heappush(openq, (ng+h((nx,ny)), ng, (nx,ny)))
    return math.inf, []

def dist_matrix(grid, pts, E=None):  # E: dicionário opcional que recebe as células expandidas por par
    n = len(pts); D = [[0]*n for _ in range(n)]; P = {}
    for i in range(n):
        for j in range(i+1, n):
            ex = [] if E is not None else None
            d, p = astar(grid, pts[i], pts[j], ex)
            if E is not None: E[(i,j)] = E[(j,i)] = ex
            D[i][j] = D[j][i] = d; P[(i,j)] = p; P[(j,i)] = p[::-1]
    return D, P

def tour_len(D, t): return sum(D[t[k]][t[k+1]] for k in range(len(t)-1))

def brute_force(D):
    n = len(D); best, bt = math.inf, None
    for perm in itertools.permutations(range(1, n)):
        t = (0,)+perm+(0,); L = tour_len(D, t)
        if L < best: best, bt = L, t
    return list(bt)

def nearest_neighbor(D):
    n = len(D); t = [0]; left = set(range(1, n))
    while left:
        nxt = min(left, key=lambda j: D[t[-1]][j]); t.append(nxt); left.remove(nxt)
    return t+[0]

def two_opt(D, t, passos=None):  # passos: lista opcional que recebe a rota após cada melhoria
    t = t[:]; improved = True
    while improved:
        improved = False
        for i in range(1, len(t)-2):
            for j in range(i+1, len(t)-1):
                a, b, c, d = t[i-1], t[i], t[j], t[j+1]
                if D[a][c] + D[b][d] < D[a][b] + D[c][d] - 1e-9:
                    t[i:j+1] = t[i:j+1][::-1]; improved = True
                    if passos is not None: passos.append(t[:])
    return t

# Versões de rota aberta (simulação): começa em 0 (posição do veículo) e termina em n-1 (depósito).
# O two_opt já serve para rota aberta, pois nunca mexe na primeira nem na última posição.
def brute_force_path(D):
    n = len(D); best, bt = math.inf, None
    for perm in itertools.permutations(range(1, n-1)):
        t = (0,)+perm+(n-1,); L = tour_len(D, t)
        if L < best: best, bt = L, t
    return list(bt)

def nearest_neighbor_path(D):
    n = len(D); t = [0]; left = set(range(1, n-1))
    while left:
        nxt = min(left, key=lambda j: D[t[-1]][j]); t.append(nxt); left.remove(nxt)
    return t+[n-1]

def random_map(W, H, n, seed, walls=True):
    rnd = random.Random(seed)
    grid = [[0]*W for _ in range(H)]
    if walls:
        for _ in range(7):  # paredes / ruas bloqueadas
            if rnd.random() < .5:
                y = rnd.randrange(3, H-3); x0 = rnd.randrange(0, W-12); L = rnd.randrange(8, 16)
                for x in range(x0, min(W, x0+L)): grid[y][x] = 1
            else:
                x = rnd.randrange(3, W-3); y0 = rnd.randrange(0, H-12); L = rnd.randrange(8, 16)
                for y in range(y0, min(H, y0+L)): grid[y][x] = 1
    pts = []
    while len(pts) < n:
        p = (rnd.randrange(W), rnd.randrange(H))
        if not grid[p[1]][p[0]] and p not in pts: pts.append(p)
    return grid, pts

def city_map(n, seed, blocks_x=8, blocks_y=6, bs=4, n_blocked=14):
    """Cidade em grade: quarteirões (1) e ruas (0). Algumas ruas são bloqueadas (2)."""
    rnd = random.Random(seed)
    W, H = blocks_x*(bs+1)+1, blocks_y*(bs+1)+1
    for _ in range(200):
        grid = [[0 if (x % (bs+1) == 0 or y % (bs+1) == 0) else 1 for x in range(W)] for y in range(H)]
        blocked = []
        for _ in range(n_blocked):  # bloqueia um trecho de rua entre dois cruzamentos
            if rnd.random() < .5:
                y = (bs+1)*rnd.randrange(0, blocks_y+1); bx = rnd.randrange(blocks_x)
                cells = [((bs+1)*bx+k, y) for k in range(1, bs+1)]
            else:
                x = (bs+1)*rnd.randrange(0, blocks_x+1); by = rnd.randrange(blocks_y)
                cells = [(x, (bs+1)*by+k) for k in range(1, bs+1)]
            for (cx, cy) in cells: grid[cy][cx] = 2
            blocked.append(cells)
        street = [(x, y) for y in range(H) for x in range(W) if grid[y][x] == 0 and not (x % (bs+1) == 0 and y % (bs+1) == 0)]
        pts = rnd.sample(street, n)
        ok = all(astar(grid, pts[0], p)[0] < math.inf for p in pts[1:])
        if ok: return grid, pts, blocked
    raise RuntimeError('sem mapa conexo')
