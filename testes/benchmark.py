import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from nucleo.agente import *
import statistics as st, json
def free(grid): return [[1 if v==1 else 0 for v in r] for r in grid]
res={}; bf={}
for n in range(4,11):
    grid,pts,_=city_map(n+1,100+n); D,_=dist_matrix(grid,pts)
    t0=time.perf_counter(); brute_force(D); bf[n]=time.perf_counter()-t0
res['bf_time']=bf
gnn,g2,t2,det=[],[],[],[]
for s in range(30):
    grid,pts,_=city_map(9,s); D,_=dist_matrix(grid,pts)
    opt=tour_len(D,brute_force(D))
    a=time.perf_counter(); nn=nearest_neighbor(D); o2=two_opt(D,nn); t2.append(time.perf_counter()-a)
    gnn.append(100*(tour_len(D,nn)/opt-1)); g2.append(100*(tour_len(D,o2)/opt-1))
    F,_=dist_matrix(free(grid),pts); det.append(100*(opt/tour_len(F,brute_force(F))-1))
res['n8']=dict(gap_nn=st.mean(gnn),gap_2opt=st.mean(g2),opt2_hits=sum(g<1e-6 for g in g2),
               t_2opt_ms=1000*max(t2),detour=st.mean(det),detour_max=max(det))
print(json.dumps(res,indent=1)); json.dump(res,open(os.path.join(os.path.dirname(__file__),'resultados_execucao.json'),'w'))
