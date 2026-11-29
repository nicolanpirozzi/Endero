"""I nove colli del configuratore, sulla camicia comprata (proprietario, 2026-11-25: «Collo: menu a tendina per
selezionare una delle tipologie di colli (Italiano, Francese, Mezzo Francese, Small, Botton Down, Coreano, Diplomatico,
Club)… ogni volta che seleziono anche nel 3d deve cambiare il collo»; il 26 ha tolto Small e Club, il 28 li ha
rimessi con un collo in più: «Aggiungere 3 colli a quelli attuali (Club che è un collo francese ma con i bordi
arrotondati, Small che sarebbe un collo italiano ma piu corto, Small Bottondown che sarebbe un collo bottondown ma piu
corto)»).

Il colletto del file è una striscia di stoffa ripiegata sul listino: il suo cartamodello sta nelle coordinate UV. Gli
altri colli si ottengono RITAGLIANDO quel cartamodello, come farebbe un sarto con le forbici, senza toccare come la
stoffa cade (che è la parte difficile, ed è già giusta nel file):
  italiano           il colletto del file, com'è (è l'immagine approvata);
  button down        lo stesso, con i due bottoncini sulle punte che il file aveva e che avevamo tolto;
  mezzo francese     il davanti tagliato via di un angolo: le punte si aprono;
  francese           lo stesso, di più: punte larghe;
  small              l'italiano più corto: via una striscia lungo il bordo esterno, larga 1,7 cm alle punte e meno
                     dietro il collo; il lato cucito al listino resta, le punte si accorciano;
  small button down  lo small con i bottoncini del button down, spostati sulle punte nuove (stessa distanza dai bordi);
  club               il francese con le punte arrotondate;
  diplomatico        restano solo due alette davanti, ripiegate dal listino;
  coreano            niente colletto: resta il listino.
Il taglio segue una forma disegnata nel piano del cartamodello (shapely); la maglia si divide lungo quella linea.

    <venv>/bin/python camicia/opzioni/colli.py <file .blend comprato> <cartella di lavoro> [--solo francese,coreano]
                                               [--campioni 96] [--volte 4] [--rifai]

Scrive nella cartella di lavoro collo-<nome>-<volte>x.png: il riquadro del collo (RIQUADRO, punti del fotogramma
1800 x 1000) calcolato con la stessa scena e la stessa luce dell'immagine ferma. `camicia/opzioni/monta.py` ne fa i
pezzi da sovrapporre. Il Python con Blender: vedi CLAUDE.md, "Problemi già incontrati".
"""
import argparse
import math
import os
import sys

QUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(QUI, '..', 'film'))
sys.path.insert(0, os.path.join(QUI, '..', 'guide'))

LARGA, ALTA = 1800, 1000
RIQUADRO = (590, 180, 850, 390)      # x0, y0, x1, y1 nel fotogramma: colletto, listino e l'ombra che fanno sul petto
COLLI = ('italiano', 'button_down', 'mezzo_francese', 'francese', 'small', 'small_button_down', 'club', 'diplomatico', 'coreano')
# i colli con i due bottoncini sulle punte (il file li ha: per gli altri si tolgono)
CON_BOTTONCINI = ('button_down', 'small_button_down')
# le misure dei tagli, in metri sul cartamodello (o gradi). Small: `accorcia` (quanto alle punte, quanto ne resta a metà,
# dietro il collo); provati 1,2 e 1,7 cm, e 1,7 uguale dappertutto (si accorcia anche sulle spalle). Il Club del 25 era
# un italiano abbassato con le punte tonde: dal 28 è il francese (stessa apertura) con le punte tonde, e `tonda` è quanto
# la curva si mangia di ciascuno dei due bordi, misurato dalla punta del francese (provati 2,4, 3 e 3,6 cm).
# `abbassa` (lo small del 25 novembre, una striscia tolta lungo i due davanti e il lato cucito) non lo usa più nessuno:
# staccava il colletto dal listino.
TAGLI = {
    'mezzo_francese': {'apre': 24},
    'francese': {'apre': 46},
    'small': {'accorcia': (0.017, 0.4)},
    'small_button_down': {'accorcia': (0.017, 0.4), 'margine': 1.6},
    'club': {'apre': 46, 'tonda': 0.030},
    'diplomatico': {'aletta': (0.050, 0.034, 0.85)},     # base lungo il listino, altezza, dove cade la punta lungo la base
}


def cartamodello(camicia, scena, bmesh, np):
    """Il colletto (il pezzo più in alto della camicia) nel piano del suo cartamodello, in metri."""
    me = camicia.data
    co = scena._mondo(camicia)
    foglia = max(scena._pezzi(me), key=lambda p: co[p][:, 2].max())
    dentro = set(foglia)
    bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    uvl = bm.loops.layers.uv.active
    uv = {}
    for f in bm.faces:
        if f.verts[0].index in dentro:
            for l in f.loops:
                uv[l.vert.index] = (l[uvl].uv.x, l[uvl].uv.y)
    # quanti metri fa un'unità del cartamodello: dal confronto dei lati
    rapporti = []
    for e in bm.edges:
        a, b = e.verts[0].index, e.verts[1].index
        if a in dentro:
            d2 = math.hypot(uv[a][0] - uv[b][0], uv[a][1] - uv[b][1])
            if d2 > 1e-6:
                rapporti.append((e.verts[0].co - e.verts[1].co).length / d2)
    k = float(np.median(rapporti))
    piano = {i: (uv[i][0] * k, uv[i][1] * k) for i in dentro}
    # il bordo, in ordine
    vicini = {}
    for e in bm.edges:
        if e.verts[0].index in dentro and len(e.link_faces) == 1:
            a, b = e.verts[0].index, e.verts[1].index
            vicini.setdefault(a, []).append(b); vicini.setdefault(b, []).append(a)
    primo = next(iter(vicini)); giro = [primo]; prima = None
    while True:
        dopo = [v for v in vicini[giro[-1]] if v != prima]
        prima = giro[-1]
        if not dopo or dopo[0] == primo:
            break
        giro.append(dopo[0])
    bm.free()
    return dentro, piano, giro


def forma(nome, piano, giro, np, punte=None):
    """La parte di cartamodello che resta per il collo `nome` (un poligono shapely), o None se resta tutto. Se `punte`
    è una lista, ci aggiunge per le due punte la coppia (dov'era la punta, dov'è ora) nel piano del cartamodello."""
    from shapely.geometry import LineString, Point, Polygon
    from shapely.ops import unary_union
    if nome not in TAGLI:
        return None
    t = TAGLI[nome]
    P = np.array([piano[i] for i in giro])
    tutto = Polygon(P)
    if not tutto.is_valid:
        tutto = tutto.buffer(0)
    # i quattro angoli: le due punte (in alto ai lati) e i due attacchi sul davanti del collo (in basso ai lati)
    angolo = {'punta_a': int(np.argmin(P[:, 0] - P[:, 1])), 'punta_b': int(np.argmax(P[:, 0] + P[:, 1])),
              'attacco_a': int(np.argmin(P[:, 0] + P[:, 1])), 'attacco_b': int(np.argmax(P[:, 0] - P[:, 1]))}
    n = len(P)

    def tratto(i, j, lungo_le_punte):
        """Il pezzo di bordo tra due angoli: quello che passa (o non passa) per l'altro lato."""
        avanti = [P[(i + s) % n] for s in range((j - i) % n + 1)]
        indietro = [P[(i - s) % n] for s in range((i - j) % n + 1)]
        return LineString(avanti if (len(avanti) > len(indietro)) == lungo_le_punte else indietro)
    # il bordo libero (da punta a punta, il lato lungo) e quello cucito al listino (da attacco ad attacco).
    # Attenzione: «lungo» qui vuol dire con più punti, e sulla camicia comprata il cammino con più punti da punta a punta
    # è quello che passa per i due davanti e per il lato cucito al listino, non il bordo esterno. Lo small del 25
    # novembre è nato su questo (`abbassa`): toglieva la striscia lungo il lato cucito, e il colletto restava staccato
    # dal listino. Dal 29 lo small si accorcia dal bordo esterno (`accorcia`).
    libero = tratto(angolo['punta_a'], angolo['punta_b'], True)
    cucito = tratto(angolo['attacco_a'], angolo['attacco_b'], True)

    def senza(i, j, evita):
        """Il cammino lungo il bordo da i a j che non passa per l'angolo `evita`."""
        avanti = [(i + s) % n for s in range((j - i) % n + 1)]
        indietro = [(i - s) % n for s in range((i - j) % n + 1)]
        return LineString([P[k] for k in (indietro if evita in avanti else avanti)])
    # il bordo esterno vero, quello che si vede rovesciato sulle spalle: da punta a punta senza passare per gli attacchi
    esterno = senza(angolo['punta_a'], angolo['punta_b'], angolo['attacco_a'])
    centro = np.array(tutto.centroid.coords[0])
    resta = tutto
    estremi = [(P[angolo['attacco_a']], P[angolo['punta_a']]), (P[angolo['attacco_b']], P[angolo['punta_b']])]

    def grande(g):
        return g if g.geom_type == 'Polygon' else max(g.geoms, key=lambda x: x.area)

    def punte_ora():
        """Dove stanno adesso le punte: le estremità di ciò che resta del bordo esterno, la più vicina a ogni punta
        di prima (le schegge che un taglio lascia attaccate alle punte vecchie non contano: le toglie `taglia`)."""
        resto = esterno.intersection(grande(resta).buffer(1e-7))
        capi = [np.array(c) for g in getattr(resto, 'geoms', [resto]) if g.geom_type == 'LineString' and g.length > 0.002
                for c in (g.coords[0], g.coords[-1])]
        return [min(capi, key=lambda c: np.linalg.norm(c - p)) for _, p in estremi]
    # dove sta ora ogni punta: cambia a ogni taglio (l'ordine conta: il club apre il davanti, POI arrotonda le punte)
    ora = [punta.copy() for _, punta in estremi]
    if 'abbassa' in t:
        resta = resta.difference(libero.buffer(t['abbassa'], cap_style=2, join_style=1))
        ora = punte_ora()
    if 'accorcia' in t:
        # Il colletto più corto: via una striscia lungo il bordo esterno, larga `quanto` alle punte e `dietro` volte
        # tanto a metà (dietro il collo, dove non si vede). Il lato cucito al listino non si tocca: il colletto resta
        # attaccato alla camicia (il taglio del 25 novembre, `abbassa`, toglieva la striscia lungo il lato cucito e il
        # colletto sembrava staccato: proprietario, 2026-11-28, «è come se il collo non fosse attaccato alla camicia»).
        from shapely.ops import nearest_points
        quanto, dietro = t['accorcia']
        L = esterno.length
        N = 400
        sopra, sotto = [], []
        for k in range(N + 1):
            s = L * k / N
            p = np.array(esterno.interpolate(s).coords[0])
            q = np.array(esterno.interpolate(min(L, s + L / N)).coords[0]) - np.array(esterno.interpolate(max(0.0, s - L / N)).coords[0])
            q = q / np.linalg.norm(q)
            n_ = np.array([-q[1], q[0]])
            if not tutto.contains(Point(p + n_ * 0.002)):
                n_ = -n_                                    # verso dentro il colletto
            u = abs(k / N - 0.5) * 2                        # 0 a metà, 1 sulle punte
            w = quanto * (dietro + (1 - dietro) * u * u)
            if k == 0:
                sopra.append(p - q * 0.02 - n_ * 0.01); sotto.append(p - q * 0.02 + n_ * w)
            sopra.append(p - n_ * 0.01); sotto.append(p + n_ * w)
            if k == N:
                sopra.append(p + q * 0.02 - n_ * 0.01); sotto.append(p + q * 0.02 + n_ * w)
        striscia = Polygon(sopra + sotto[::-1]).buffer(0)
        resta = grande(resta.difference(striscia))
        # le punte nuove: dove il davanti (dall'attacco alla punta di prima) incontra il taglio. Così un bottoncino che
        # si sposta quanto la sua punta resta alla stessa distanza dai due bordi (il punto più vicino alla punta di
        # prima sta sul taglio, non sul davanti: il bottoncino ci finiva sopra il bordo)
        ora = []
        for (attacco, punta), (ia, ip, evita) in zip(estremi, ((angolo['attacco_a'], angolo['punta_a'], angolo['punta_b']),
                                                              (angolo['attacco_b'], angolo['punta_b'], angolo['punta_a']))):
            davanti = senza(ia, ip, evita)
            resto = davanti.intersection(resta.buffer(1e-7))
            capi = [np.array(c) for g in getattr(resto, 'geoms', [resto]) if g.geom_type == 'LineString' for c in (g.coords[0], g.coords[-1])]
            ora.append(max(capi, key=lambda c: np.linalg.norm(c - attacco)) if capi else
                       np.array(nearest_points(resta.exterior, Point(punta))[0].coords[0]))
    if 'apre' in t:
        for attacco, punta in estremi:
            lungo = (punta - attacco) / np.linalg.norm(punta - attacco)
            # da che parte sta il resto del colletto, rispetto al bordo davanti
            verso = 1.0 if (lungo[0] * (centro - attacco)[1] - lungo[1] * (centro - attacco)[0]) < 0 else -1.0
            a = math.radians(t['apre']) * verso
            nuovo = np.array([lungo[0] * math.cos(a) + lungo[1] * math.sin(a), -lungo[0] * math.sin(a) + lungo[1] * math.cos(a)])
            fuori = np.array([nuovo[1], -nuovo[0]]) * verso        # dal bordo nuovo verso la parte tagliata via
            L = 0.5
            via = Polygon([attacco - nuovo * L, attacco + nuovo * L, attacco + nuovo * L - fuori * L, attacco - nuovo * L - fuori * L])
            resta = resta.difference(via)
        ora = punte_ora()
    if 'tonda' in t:
        # Le punte arrotondate: la curva è un arco di cerchio tangente ai due bordi che si incontrano nella punta (il
        # bordo esterno e il davanti), e li tocca a `tonda` metri dalla punta, come si disegna sul cartamodello con il
        # curvilinee. Si toglie solo ciò che sta fra la punta e l'arco: il resto del bordo e l'attacco al listino
        # non cambiano.
        lato = t['tonda']
        for k in range(2):
            T = ora[k]
            # i due bordi che partono dalla punta, sul contorno di adesso: dove sono a `lato` metri di cammino
            anello = grande(resta).exterior
            s = anello.project(Point(T))
            A = np.array(anello.interpolate((s + lato) % anello.length).coords[0])
            B = np.array(anello.interpolate((s - lato) % anello.length).coords[0])
            e1, e2 = (A - T) / np.linalg.norm(A - T), (B - T) / np.linalg.norm(B - T)
            mezzo = math.acos(float(np.clip(np.dot(e1, e2), -1, 1))) / 2          # metà dell'angolo della punta
            raggio = lato * math.tan(mezzo)
            bisettrice = (e1 + e2) / np.linalg.norm(e1 + e2)
            c = T + bisettrice * (raggio / math.sin(mezzo))
            A, B = T + e1 * lato, T + e2 * lato                                    # dove l'arco tocca i bordi
            # la zona da togliere: fra la corda AB e la punta, allargata verso fuori (i bordi non sono dritti del tutto)
            def fuori_n(e):
                q = np.array([-e[1], e[0]])
                return q if np.dot(q, bisettrice) < 0 else -q
            angolo_via = Polygon([A, A + fuori_n(e1) * 0.004, T - bisettrice * 0.012, B + fuori_n(e2) * 0.004, B])
            resta = resta.difference(angolo_via.difference(Point(c).buffer(raggio, 256)))
            ora[k] = c - bisettrice * raggio
            print(f'  punta {k}: angolo {math.degrees(2 * mezzo):.0f} gradi, raggio della curva {raggio * 100:.1f} cm', flush=True)
    if punte is not None:
        punte.extend((p.copy(), q) for (_, p), q in zip(estremi, ora))
    if 'aletta' in t:
        base, alta, dove = t['aletta']
        alette = []
        for attacco, punta in estremi:
            s = cucito.project(Point(attacco))
            verso = 1.0 if s < cucito.length / 2 else -1.0
            fine = np.array(cucito.interpolate(s + verso * base).coords[0])
            lungo = (fine - attacco) / np.linalg.norm(fine - attacco)
            su = np.array([-lungo[1], lungo[0]])
            if np.dot(su, punta - attacco) < 0:
                su = -su
            cima = attacco + lungo * base * dove + su * alta
            alette.append(Polygon([attacco - lungo * 0.004, fine, cima]).buffer(0.0015, join_style=1))
        resta = resta.intersection(unary_union(alette))
    return resta


def taglia(camicia, dentro, piano, resta, bmesh, np):
    """Ritaglia il colletto lungo il bordo di `resta`: divide i lati che lo attraversano e toglie ciò che sta fuori."""
    from shapely.geometry import Point
    me = camicia.data
    bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    bordo = resta.boundary

    def campo(i):
        p = Point(piano[i])
        d = bordo.distance(p)
        v = d if resta.contains(p) else -d
        return v if abs(v) > 1e-7 else 1e-7
    f = {bm.verts[i]: campo(i) for i in dentro}
    # 1 · un punto nuovo dove ogni lato attraversa il taglio
    nuovi = set()
    for e in [e for e in bm.edges if e.verts[0] in f and e.verts[1] in f]:
        a, b = e.verts
        if f[a] * f[b] < 0:
            _, v = bmesh.utils.edge_split(e, a, f[a] / (f[a] - f[b]))
            f[v] = 0.0; nuovi.add(v)
    # 2 · ogni faccia attraversata si divide in due lungo il taglio
    for faccia in [x for x in bm.faces if sum(1 for v in x.verts if v in nuovi) >= 2 and any(f.get(v, 1) < 0 for v in x.verts)]:
        sul = [v for v in faccia.verts if v in nuovi]
        if len(sul) == 2 and not any(e for e in faccia.edges if sul[0] in e.verts and sul[1] in e.verts):
            bmesh.utils.face_split(faccia, sul[0], sul[1])
    # 3 · via ciò che sta fuori
    via = [v for v, val in f.items() if val < 0 and v.is_valid]
    bmesh.ops.delete(bm, geom=via, context='VERTS')
    # i ritagli minuscoli rimasti staccati dal resto (una scheggia di stoffa sospesa in aria, che fa pure ombra)
    visti, schegge = set(), []
    for v in [v for v in f if v.is_valid]:
        if v in visti:
            continue
        pila, isola = [v], []
        visti.add(v)
        while pila:
            u = pila.pop(); isola.append(u)
            for e in u.link_edges:
                w = e.other_vert(u)
                if w not in visti:
                    visti.add(w); pila.append(w)
        if len(isola) < 14:
            schegge += isola
    if schegge:
        bmesh.ops.delete(bm, geom=schegge, context='VERTS')
        print(f'  tolte {len(schegge)} punte di schegge rimaste staccate', flush=True)
    resti = len([v for v in f if v.is_valid])
    bm.to_mesh(me); bm.free(); me.update()
    return len(via), resti


def sposta_bottoncini(pezzi, scena, dentro, piano, punte, np, resta=None, giro=None, margine=1.0):
    """Small button down: i due bottoncini del file stanno sulle punte dell'italiano; il colletto più corto ha le punte
    più su. Ogni bottoncino scivola sulla stoffa, nel piano del cartamodello, di quanto si è spostata la sua punta (lungo
    il bordo esterno): resta alla stessa distanza dai due bordi, come sul button down. Si posa sulla stoffa dove arriva,
    girato come la stoffa lì (la stessa altezza sopra il tessuto). Va fatto prima del taglio (la stoffa è la stessa).
    Con `resta` e `giro`, se arrivato è più vicino al bordo di `margine` volte quanto lo fosse sul colletto intero, si
    sposta verso l'interno finché ci arriva: sulla punta accorciata, che non sta piatta sul petto come quella lunga e si
    vede più di sbieco, a pari distanza il bottoncino sembrava a filo del bordo."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    from mathutils.geometry import barycentric_transform, intersect_point_tri_2d
    camicia, bottoni = pezzi['camicia'], pezzi['bottoni']
    me = camicia.data
    mw = camicia.matrix_world
    tri = []
    for f in me.polygons:
        if f.vertices[0] in dentro:
            vs = list(f.vertices)
            tri += [(vs[0], vs[k], vs[k + 1]) for k in range(1, len(vs) - 1)]
    W = {i: mw @ me.vertices[i].co for i in dentro}
    Q = {i: Vector((piano[i][0], piano[i][1], 0.0)) for i in dentro}
    indice = {i: n for n, i in enumerate(sorted(dentro))}
    albero = BVHTree.FromPolygons([tuple(W[i]) for i in sorted(dentro)], [tuple(indice[i] for i in t) for t in tri], all_triangles=True)

    def normale(t):
        a, b, c = (W[i] for i in t)
        return (b - a).cross(c - a).normalized()

    def media(punto, raggio, verso):
        """La normale media della stoffa entro `raggio` da `punto`, girata come `verso`."""
        somma = Vector()
        for _, n, _, _ in albero.find_nearest_range(punto, raggio):
            somma += n if n.dot(verso) > 0 else -n
        return somma.normalized() if somma.length > 1e-9 else verso
    # i bottoncini: come li riconosce scena.togli_bottoni_del_colletto, dove stavano nel file prima di appendere la camicia
    riposo = pezzi['a_riposo']['bottoni']
    co = np.array([(riposo @ v.co)[:] for v in bottoni.data.vertices])
    alto = co[:, 2].max()
    loro = [p for p in scena._pezzi(bottoni.data) if abs(co[p][:, 0].mean()) > 0.015 and co[p][:, 2].mean() > alto - 0.06]
    # un bottoncino è fatto di più pezzi (il disco e i fili): si muovono insieme, per non scollarli
    gruppi = []
    for p in loro:
        c = co[p].mean(0)
        g = next((g for g in gruppi if np.linalg.norm(co[g].mean(0) - c) < 0.012), None)
        if g is None:
            gruppi.append(list(p))
        else:
            g += p
    bw = bottoni.matrix_world; bwi = bw.inverted()
    spostati = 0
    for p in gruppi:
        centro = sum((bw @ bottoni.data.vertices[i].co for i in p), Vector()) / len(p)
        dove, _, k, _ = albero.find_nearest(centro)
        if dove is None:
            continue
        t = tri[k]
        nel_piano = barycentric_transform(dove, *(W[i] for i in t), *(Q[i] for i in t))
        # la punta più vicina, e di quanto si è spostata
        vecchia, nuova = min(punte, key=lambda c: (c[0][0] - nel_piano.x) ** 2 + (c[0][1] - nel_piano.y) ** 2)
        arrivo = nel_piano + Vector((nuova[0] - vecchia[0], nuova[1] - vecchia[1], 0.0))
        if resta is not None and giro is not None:
            from shapely.geometry import Point, Polygon
            from shapely.ops import nearest_points
            prima = Polygon([piano[i] for i in giro]).exterior.distance(Point(nel_piano.x, nel_piano.y)) * margine
            for _ in range(40):
                qui_ = Point(arrivo.x, arrivo.y)
                if resta.contains(qui_) and resta.exterior.distance(qui_) >= prima - 1e-5:
                    break
                b = nearest_points(resta.exterior, qui_)[0]
                via = Vector((arrivo.x - b.x, arrivo.y - b.y, 0.0))
                if not resta.contains(qui_):
                    via = -via
                via = via.normalized() if via.length > 1e-9 else Vector((0.0, -1.0, 0.0))
                arrivo = Vector((b.x, b.y, 0.0)) + via * prima
        t2 = next((u for u in tri if intersect_point_tri_2d(arrivo.to_2d(), *(Q[i].to_2d() for i in u))), None)
        if t2 is None:
            print('  un bottoncino non trova stoffa dove andare: resta dov\'era', flush=True)
            continue
        qui = barycentric_transform(arrivo, *(Q[i] for i in t2), *(W[i] for i in t2))
        # la stoffa sotto il bottoncino: la normale media dei triangoli entro il suo raggio, non quella di un triangolo
        # solo (la stoffa è increspata: con un triangolo solo il bottoncino arrivava inclinato, un bordo affondato di
        # 0,6 mm e l'altro alzato di quasi 3, con l'ombra staccata e una zona chiara accanto: revisione del 29 novembre)
        prima = [bw @ bottoni.data.vertices[i].co for i in p]
        raggio = max((w - centro).length for w in prima)
        n1, n2 = media(dove, raggio, normale(t)), media(qui, raggio, normale(t2))
        if n1.dot(n2) < 0:
            n2 = -n2
        gira = n1.rotation_difference(n2).to_matrix()
        sotto = min((w - dove).dot(n1) for w in prima)         # quanto il punto più basso stava sotto la stoffa
        nuovi = [qui + gira @ (w - dove) for w in prima]
        # appoggiato come prima: il punto più basso alla stessa altezza dalla stoffa che ha sotto (misurata lungo la
        # normale di ciascun punto della stoffa più vicino)
        def altezza(w):
            c, n, _, _ = albero.find_nearest(w)
            return (w - c).dot(n if n.dot(n2) > 0 else -n)
        scarto = sotto - min(altezza(w) for w in nuovi)
        for i, w in zip(p, nuovi):
            bottoni.data.vertices[i].co = bwi @ (w + n2 * scarto)
        spostati += 1
        print(f'  bottoncino spostato di {(qui - dove).length * 100:.1f} cm sulla stoffa '
              f'(la punta di {np.hypot(*(nuova - vecchia)) * 100:.1f} cm nel cartamodello)', flush=True)
    bottoni.data.update()
    return spostati


def prepara(nome, a):
    """La scena dell'immagine ferma con il collo `nome`. Restituisce (scena, bpy, pezzi)."""
    import scena
    import bpy
    import bmesh
    import numpy as np
    if nome in CON_BOTTONCINI:
        scena.togli_bottoni_del_colletto = lambda bottoni: 0      # il file li ha: per questi colli restano
    pezzi = scena.costruisci(a.blend, LARGA * a.volte, ALTA * a.volte, a.campioni)
    camicia = pezzi['camicia']
    dentro, piano, giro = cartamodello(camicia, scena, bmesh, np)
    if nome == 'coreano':
        bm = bmesh.new(); bm.from_mesh(camicia.data); bm.verts.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[bm.verts[i] for i in dentro], context='VERTS')
        bm.to_mesh(camicia.data); bm.free(); camicia.data.update()
        print(f'{nome}: tolto il colletto ({len(dentro)} punti)', flush=True)
    else:
        punte = []
        resta = forma(nome, piano, giro, np, punte)
        if resta is not None:
            if nome in CON_BOTTONCINI:
                bpy.context.view_layer.update()
                sposta_bottoncini(pezzi, scena, dentro, piano, punte, np, resta, giro, TAGLI[nome].get('margine', 1.0))
            tolti, rimasti = taglia(camicia, dentro, piano, resta, bmesh, np)
            print(f'{nome}: tagliati via {tolti} punti, ne restano {rimasti}', flush=True)
    bpy.context.view_layer.update()
    return scena, bpy, pezzi


def inquadra(bpy, riquadro):
    sc = bpy.context.scene
    x0, y0, x1, y1 = riquadro
    sc.render.use_border = True
    sc.render.use_crop_to_border = True
    sc.render.border_min_x, sc.render.border_max_x = x0 / LARGA, x1 / LARGA
    sc.render.border_min_y, sc.render.border_max_y = 1 - y1 / ALTA, 1 - y0 / ALTA     # in Blender y va in su


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('blend'); ap.add_argument('uscita')
    ap.add_argument('--solo', default='')
    ap.add_argument('--campioni', type=int, default=96)
    ap.add_argument('--volte', type=int, default=4)
    ap.add_argument('--rifai', action='store_true')
    a = ap.parse_args()
    a.blend = os.path.abspath(a.blend)
    os.makedirs(a.uscita, exist_ok=True)
    import retro
    quali = [x for x in a.solo.split(',') if x] or COLLI
    for nome in quali:
        file = os.path.join(os.path.abspath(a.uscita), f'collo-{nome}-{a.volte}x.png')
        if os.path.exists(file) and not a.rifai:
            print(f'{file}: già fatto', flush=True)
            continue
        import importlib
        import scena
        importlib.reload(scena)                 # il collo button down cambia una funzione: ogni collo riparte pulito
        _, bpy, _ = prepara(nome, a)
        inquadra(bpy, RIQUADRO)
        print(f'collo-{nome}-{a.volte}x.png in {retro.calcola(bpy, file):.0f} s', flush=True)
        bpy.ops.wm.read_factory_settings(use_empty=True)


if __name__ == '__main__':
    main()
