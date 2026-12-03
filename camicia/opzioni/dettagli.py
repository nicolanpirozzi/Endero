"""I dettagli che si vedono da vicino nel configuratore (proprietario, 2026-12-03: «vorrei far vedere quando cambio
tessuto… interno collo, interno polsino e fintone bottoni», e come cambiano colore asola e filato dei bottoni).

    <venv>/bin/python -I camicia/opzioni/dettagli.py zone    <file .blend comprato> <cartella di lavoro> [--solo italiano,coreano]
    <venv>/bin/python -I camicia/opzioni/dettagli.py polsino <file .blend comprato> <cartella di lavoro> [--volte 8] [--campioni 96]
    <venv>/bin/python -I camicia/opzioni/dettagli.py polsino-film <file .blend comprato> <cartella di lavoro> [--fotogrammi 30] [--volte 4] [--campioni 48]
    <venv>/bin/python -I camicia/opzioni/dettagli.py bottone <file .blend comprato> <cartella di lavoro> [--volte 36] [--campioni 96]

`zone` non calcola la luce: per ogni collo scrive mappa2-<collo>.png, il fotogramma a grandezza doppia con un colore
per parte come `parti.py mappa`, ma con l'interno del collo (la fascetta dietro la nuca, quella che si vede a camicia
appesa: scelta del proprietario) in un colore suo. Con il cannoncino («fintone»: la striscia davanti con i bottoni) dà
le zone che `trame.py` scrive per il browser.

`polsino` e `bottone` sono primi piani dalla stessa camera dell'immagine ferma (un riquadro del fotogramma, molte volte
più grande), ciascuno in tre passate: <nome>-luce.png (la camicia bianca con la sua luce, Cycles), <nome>-trama.png (dove
sta ogni punto nel cartamodello, 16 bit) e <nome>-mappa.png (un colore per parte). Li monta `trame.py`.
  polsino  il polsino di destra sbottonato e «risvoltato all'insù» (parole sue): si vede il suo interno;
  bottone  un bottone del petto con la sua asola (sotto il bottone, come su una camicia appesa: il bottone poggia in
           cima all'asola) e il filo cucito «a zampa di gallina» (scelta sua): tre punti da un foro agli altri tre.
Tutto è fatto di stoffa e filo bianchi: il colore lo mette il browser (src/configuratore/tinta.js).
"""
import argparse
import json
import math
import os
import sys

QUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, QUI)
sys.path.insert(0, os.path.join(QUI, '..', 'film'))
sys.path.insert(0, os.path.join(QUI, '..', 'guide'))
import colli  # noqa: E402
import parti  # noqa: E402

LARGA, ALTA = colli.LARGA, colli.ALTA
# i riquadri dei primi piani, in punti del fotogramma (x0, y0, x1, y1)
RIQUADRI = {'polsino': (846, 716, 1006, 906), 'bottone': (693, 441, 741, 489)}
QUALE_BOTTONE = 2                      # il terzo dall'alto: in mezzo al petto, lontano dall'ombra del colletto
# i colori della mappa: quelli di parti.py, più le parti nuove
COLORI = dict(parti.COLORI, interno_collo=(0.5, 0, 1), risvolto=(0, 0.5, 1), asola=(1, 0, 0.5), filo=(0.5, 1, 0))
# quanto sta indietro (verso la schiena, in metri nel file) la parte della fascetta che si vede dentro il collo
DIETRO_LA_NUCA = -0.012

# ---------------------------------------------------------------------------------------------- la camicia a pezzi


def classifica(scena, np, camicia, riposo, tasca=()):
    """Dove stanno i punti nel file, i pezzi del cartamodello e chi sono (`tasca`: i punti del taschino, se c'è)."""
    me = camicia.data
    co = np.array([v.co[:] for v in me.vertices]) @ np.array(riposo.to_3x3()).T
    isole = scena._pezzi(me)
    uvl = me.uv_layers.active.data
    somma = np.zeros((len(me.vertices), 2)); quante = np.zeros(len(me.vertices))
    for l in me.loops:
        somma[l.vertex_index] += uvl[l.index].uv[:]; quante[l.vertex_index] += 1
    uv_punto = somma / np.maximum(quante, 1)[:, None]
    uv_medio = {p[0]: uv_punto[p].mean(0) for p in isole}
    tipi = {p[0]: parti.tipo_del_pezzo(p, co, uv_medio, tasca) for p in isole}
    return co, isole, tipi, uv_punto


# ---------------------------------------------------------------------------------------------- il polsino risvoltato


# Il risvolto: quanto è tondo il giro della piega (il polsino ha l'interno rigido: non fa uno spigolo), di quanto si
# allarga in fondo il polsino sbottonato, di quanto è svasato verso l'alto una volta risvoltato (la manica lì è più
# larga del polso), quanto gioco resta fra il risvolto e la manica, quanto resta sotto l'altro il lembo di sotto una
# volta sbottonato, e quante volte si infittisce la maglia del polsino
ROVESCIO = {'polsino_a': 'risvolto', 'polsino_b': 'risvolto'}      # nella mappa: l'interno dei polsini ha un colore suo
RISVOLTO = {'giro': 0.0022, 'campana': 0.008, 'svaso': 0.006, 'gioco': 0.0025, 'lembo': 0.0012, 'tagli': 1}


def _morbido(x):
    x = min(1.0, max(0.0, x))
    return x * x * (3 - 2 * x)


def _morbidi(x, np):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def polsino_mobile(pezzi, scena, bpy, bmesh, np, lato='polsino_b'):
    """Il polsino che si apre e si risvolta (proprietario, 2026-12-03: «un'animazione che fa aprire il polso e lo
    risvolta così da far capire che stiamo guardando l'interno»). Prepara la camicia (infittisce la maglia del polsino,
    toglie la linguetta nascosta fra i suoi due lembi) e restituisce `posa(quanto)`, che mette polsino, manica e
    bottone com'è a `quanto` del movimento: 0 è il polsino chiuso, com'è sulla camicia; poi si sbottona e si allarga
    a campana verso la mano; poi il bordo libero gira in fuori e sale, e la piega risale fino alla cucitura; a 1 il
    polsino è tutto sopra la cucitura, intorno alla manica, con l'interno in vista.

    Il polsino è una striscia: ogni suo punto ha un posto lungo la striscia e una distanza dalla cucitura (li dice il
    cartamodello). La stoffa non si allunga: un punto che si allontana dall'asse scorre lungo il giro verso il mezzo
    della striscia, che sta dalla parte opposta allo spacco, e così allo spacco i due lembi si aprono da soli."""
    camicia = pezzi['camicia']
    me = camicia.data
    riposo = pezzi['a_riposo']['camicia']
    M = np.array(riposo.to_3x3()); Mi = np.linalg.inv(M)
    co, isole, tipi, uv_punto = classifica(scena, np, camicia, riposo)
    polso = next(p for p in isole if tipi[p[0]] == lato)
    c = co[polso].mean(0)
    nel_cartamodello = uv_punto[polso].mean(0)
    # via la linguetta (un pezzetto di venti punti fra i due lembi del polsino, che non si vede), e la maglia più fitta:
    # la piega ha tre millimetri di raggio, e le file del polsino distano quasi altrettanto
    via = [i for p in isole if len(p) < 40 for i in p if np.linalg.norm(co[p].mean(0) - c) < 0.09]
    bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    suoi = [bm.verts[i] for i in polso]; da_togliere = [bm.verts[i] for i in set(via)]
    if da_togliere:
        bmesh.ops.delete(bm, geom=da_togliere, context='VERTS')
    if RISVOLTO['tagli']:
        bmesh.ops.subdivide_edges(bm, edges=list({e for v in suoi for e in v.link_edges}), cuts=RISVOLTO['tagli'], use_grid_fill=True)
    bm.to_mesh(me); bm.free(); me.update()
    bpy.context.view_layer.update()
    co, isole, tipi, uv_punto = classifica(scena, np, camicia, riposo)
    # (infittito, il polsino non si riconosce più dal numero dei punti: si ritrova dal suo posto nel cartamodello)
    polso = np.array(min(isole, key=lambda p: np.abs(uv_punto[p].mean(0) - nel_cartamodello).sum()))
    q = co[polso]
    c = q.mean(0)
    # l'asse del polsino: la direzione in cui è più stretto (è un anello largo e basso), girata verso l'alto
    _, _, vt = np.linalg.svd(q - c, full_matrices=False)
    a = vt[2] if abs(vt[2][2]) > abs(vt[1][2]) else vt[1]
    a = a / np.linalg.norm(a)
    if a[2] < 0:
        a = -a
    e1 = np.cross(a, [0, 1, 0]); e1 /= np.linalg.norm(e1); e2 = np.cross(a, e1)

    def cilindriche(punti):
        d = punti - c
        tt = d @ a
        r = d - np.outer(tt, a)
        return tt, np.hypot(r @ e1, r @ e2), np.arctan2(r @ e2, r @ e1)

    def dritte(tt, rr, ang):
        return c + np.outer(tt, a) + np.outer(rr * np.cos(ang), e1) + np.outer(rr * np.sin(ang), e2)

    giro_ = lambda x: (x + math.pi) % (2 * math.pi) - math.pi
    t, r, ang = cilindriche(q)
    uv = uv_punto[polso]
    # nel cartamodello: una coordinata va dalla cucitura al bordo libero, l'altra lungo la striscia
    alta = 0 if abs(np.corrcoef(t, uv[:, 0])[0, 1]) > abs(np.corrcoef(t, uv[:, 1])[0, 1]) else 1
    pend = np.polyfit(uv[:, alta], t, 1)[0]                     # metri per unità del cartamodello (col segno)
    metri = abs(pend)
    cucitura = uv[:, alta].max() if pend > 0 else uv[:, alta].min()
    s = np.abs(cucitura - uv[:, alta]) * metri                 # quanto dista dalla cucitura, lungo la stoffa
    alto = float(s.max())
    lungo = uv[:, 1 - alta] * metri
    # lo spacco: dove stanno i due capi della striscia; il mezzo della striscia gli sta di fronte
    capo = lambda m: math.atan2(np.sin(ang[m]).mean(), np.cos(ang[m]).mean())
    orlo = 0.03 * np.ptp(lungo)
    c1, c2 = capo(lungo < lungo.min() + orlo), capo(lungo > lungo.max() - orlo)
    spacco = math.atan2(math.sin(c1) + math.sin(c2), math.cos(c1) + math.cos(c2))
    fermo = spacco + math.pi
    da_fermo = giro_(ang - fermo)
    vicini = np.abs(da_fermo) < 0.12
    mezzo = float(np.median(lungo[vicini]))
    davanti = np.abs(da_fermo) < math.pi / 2
    verso = 1.0 if np.polyfit(lungo[davanti] - mezzo, da_fermo[davanti], 1)[0] > 0 else -1.0
    arco = verso * (lungo - mezzo)                              # quanto dista dal mezzo della striscia, lungo il giro
    # la forma del giro (è schiacciato: non è un cerchio): il raggio per ogni direzione, sul lembo di fuori
    spicchi = 72
    raggi = np.zeros(spicchi)
    for k in range(spicchi):
        m = np.abs(giro_(da_fermo - (-math.pi + (k + 0.5) * 2 * math.pi / spicchi))) < 1.5 * math.pi / spicchi
        raggi[k] = np.percentile(r[m], 80) if m.any() else np.percentile(r, 80)
    for _ in range(3):
        raggi = (np.roll(raggi, 1) + 2 * raggi + np.roll(raggi, -1)) / 4
    griglia = np.linspace(-2 * math.pi, 2 * math.pi, 2 * 1440 + 1)       # angoli dal mezzo: due giri, per i lembi che si sovrappongono
    forma_g = np.interp(giro_(griglia), -math.pi + (np.arange(spicchi + 2) - 0.5) * 2 * math.pi / spicchi, np.concatenate([raggi[-1:], raggi, raggi[:1]]))
    passo = griglia[1] - griglia[0]
    integrale = np.concatenate([[0], np.cumsum((forma_g[1:] + forma_g[:-1]) / 2 * passo)])
    integrale -= np.interp(0.0, griglia, integrale)
    forma = lambda f: np.interp(f, griglia, forma_g)

    def angolo_di(lungo_il_giro, fuori):
        """A quale angolo (dal mezzo) sta un punto che dista `lungo_il_giro` dal mezzo, su un giro più largo di `fuori`."""
        f = lungo_il_giro / (raggi.mean() + fuori)
        for _ in range(8):
            f = f - (np.interp(f, griglia, integrale) + fuori * f - lungo_il_giro) / (forma(f) + fuori)
        return f

    a_riposo = angolo_di(arco, np.zeros(len(arco)))
    # Abbottonato, il lembo di sotto sta infilato un centimetro dentro l'altro. Sbottonato si rilascia e gli resta
    # appena sotto (se no, risvoltato, starebbe dentro il polso e da sotto se ne vedrebbe il fuori); vicino alla
    # cucitura no: lì lo tiene la manica
    scarto = r - forma(a_riposo)
    rilascio = _morbidi(s / 0.015, np)
    # dove sta la cucitura, per ogni direzione (il bordo del polsino non è in piano)
    in_cima = s < 0.15 * alto
    cuci = np.zeros(spicchi)
    for k in range(spicchi):
        m = in_cima & (np.abs(giro_(da_fermo - (-math.pi + (k + 0.5) * 2 * math.pi / spicchi))) < 1.5 * math.pi / spicchi)
        cuci[k] = (t[m] + s[m]).mean() if m.any() else (t[in_cima] + s[in_cima]).mean()
    cucitura_a = lambda f: np.interp(giro_(f), -math.pi + (np.arange(spicchi + 2) - 0.5) * 2 * math.pi / spicchi, np.concatenate([cuci[-1:], cuci, cuci[:1]]))
    # la manica di quel lato (e ciò che le sta attaccato): sotto il risvolto si stringe quel tanto che serve
    lato_x = 1.0 if c[0] > 0 else -1.0
    altri = np.array([i for p in isole if not np.isin(p[0], polso) and (co[p][:, 0] * lato_x).min() > 0.14 for i in p])
    ta, ra, aa = cilindriche(co[altri])
    fa = giro_(aa - fermo)
    vicina = ra < 1.9 * r.max()
    # il bottone del polsino (con i suoi fili): segue il punto del polsino a cui è cucito
    bottoni = pezzi['bottoni']
    Wb = np.array(bottoni.matrix_world); Wc = np.array(camicia.matrix_world)
    al_riposo = lambda mondo: (np.linalg.inv(Wc) @ np.c_[mondo, np.ones(len(mondo))].T).T[:, :3] @ M.T
    al_bottone = lambda rip: (np.linalg.inv(Wb) @ Wc @ np.c_[rip @ Mi.T, np.ones(len(rip))].T).T[:, :3]
    bco = (Wb @ np.c_[np.array([v.co[:] for v in bottoni.data.vertices]), np.ones(len(bottoni.data.vertices))].T).T[:, :3]
    brip = al_riposo(bco)
    suo_bottone = np.array([i for p in scena._pezzi(bottoni.data) for i in p if np.linalg.norm(brip[p].mean(0) - c) < 0.09], dtype=int)
    terna = None
    if len(suo_bottone):
        cb = brip[suo_bottone].mean(0)
        p0 = int(np.argmin(np.linalg.norm(q - cb, axis=1)))
        rad = q[p0] - c; rad -= (rad @ a) * a; rad /= np.linalg.norm(rad)
        tang = np.cross(a, rad)
        p1 = int(np.argmin(np.linalg.norm(q - (q[p0] + 0.006 * a), axis=1)))
        p2 = int(np.argmin(np.linalg.norm(q - (q[p0] + 0.006 * tang), axis=1)))
        terna = (p0, p1, p2)

    def base(P):
        o = P.mean(0)
        x = P[1] - P[0]; x /= np.linalg.norm(x)
        n = np.cross(x, P[2] - P[0]); n /= np.linalg.norm(n)
        return o, np.stack([x, np.cross(n, x), n], 1)

    G = RISVOLTO
    co0 = co.copy()
    print(f'polsino: {len(polso)} punti, alto {alto * 100:.1f} cm, lungo {np.ptp(lungo) * 100:.1f} cm, giro {integrale[np.searchsorted(griglia, math.pi)] * 200:.1f} cm; '
          f'spacco a {math.degrees(spacco):.0f}°; manica: {int(vicina.sum())} punti; bottone: {len(suo_bottone)} punti; tolti {len(via)} punti di linguetta', flush=True)

    def posa(quanto):
        apre, piega = _morbido(quanto / 0.34), _morbido((quanto - 0.14) / 0.86)
        d = alto * (1 - piega)                                  # fin dove il polsino è ancora dritto, dalla cucitura
        g = G['giro']
        campana = lambda x: G['campana'] * apre * (np.clip(x / alto, 0, 1) ** 1.7)
        svaso = lambda h: G['svaso'] * np.clip(h / alto, 0, 1)
        oltre = np.maximum(s - d, 0)
        fi = np.clip(oltre / g, 0, math.pi)
        su = np.maximum(oltre - math.pi * g, 0)
        t_n = np.where(s <= d, t, t + (s - d) - g * np.sin(fi) + su)
        sopra = t_n - (t + s)                                   # quanto sta sopra la cucitura
        fuori = np.where(s <= d, campana(s), campana(d) + g * (1 - np.cos(fi)) + svaso(sopra))
        f = angolo_di(arco, fuori)
        nuovo = co0.copy()
        sciolto = np.where(scarto < -G['lembo'], scarto + apre * rilascio * (-G['lembo'] - scarto), scarto)
        nuovo[polso] = dritte(t_n, forma(f) + fuori + sciolto, ang + (f - a_riposo))
        # la manica: dentro il risvolto non può stare più in fuori di lui (le sue pieghe si stringono senza salire una
        # sull'altra: chi stava più in fuori resta più in fuori); alla cucitura sta dentro la piega; sopra il bordo
        # libero esce morbida. Il suo capo, che stava dentro il polsino, sale: sotto la piega non deve spuntare
        cima = alto - 2 * d - math.pi * g                       # fin dove arriva il bordo libero, sopra la cucitura
        ha = ta - cucitura_a(fa)
        sotto = vicina & (ha > -0.016) & (ha < max(cima, 0) + 0.03)
        hs, rs = ha[sotto], ra[sotto]
        conta = _morbido(cima / 0.006)
        dentro = forma(fa[sotto]) - 0.001 + _morbidi(hs / (2 * g), np) * (campana(d) + 2 * g - G['gioco'] + 0.001) + svaso(np.maximum(hs, 0))
        limite = dentro + _morbidi((hs - cima - 0.002) / 0.022, np) * 0.03
        k = 0.82
        stretto = np.where(rs <= k * limite, rs, k * limite + (1 - k) * limite * (1 - np.exp(-(rs - k * limite) / ((1 - k) * limite))))
        sale = np.where(hs < 0, -hs * 0.9 * _morbido((piega - 0.3) / 0.7), 0.0)
        nuovo[altri[sotto]] = dritte(ta[sotto] + sale, rs + conta * (stretto - rs), aa[sotto])
        for i in range(len(me.vertices)):
            me.vertices[i].co = (nuovo[i] @ Mi.T).tolist()
        me.update()
        if terna is not None:
            o0, B0 = base(co0[polso[list(terna)]]); o1, B1 = base(nuovo[polso[list(terna)]])
            mossi = o1 + (brip[suo_bottone] - o0) @ (B1 @ B0.T).T
            for i, v in zip(suo_bottone, al_bottone(mossi)):
                bottoni.data.vertices[int(i)].co = v.tolist()
            bottoni.data.update()
        bpy.context.view_layer.update()

    return posa


# ---------------------------------------------------------------------------------------------- il bottone, il filo, l'asola


def _materiale(bpy, nome, colore, ruvido=0.8):
    m = bpy.data.materials.new(nome); m.use_nodes = True
    p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = (*colore, 1)
    p.inputs['Roughness'].default_value = ruvido
    return m


def _filo_cucito(bpy, passo_mm=4.5):
    """Il filo di un'asola: bianco, opaco, con i punti fitti di traverso (un rilievo a righe lungo l'asola)."""
    m = _materiale(bpy, 'filo-asola', (0.86, 0.86, 0.85), 0.72)
    nt = m.node_tree; p = nt.nodes['Principled BSDF']
    p.inputs['Sheen Weight'].default_value = 0.25
    uv = nt.nodes.new('ShaderNodeUVMap')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    per = nt.nodes.new('ShaderNodeMath'); per.operation = 'MULTIPLY'; per.inputs[1].default_value = 2 * math.pi * passo_mm
    seno = nt.nodes.new('ShaderNodeMath'); seno.operation = 'SINE'
    rilievo = nt.nodes.new('ShaderNodeBump'); rilievo.inputs['Strength'].default_value = 0.22; rilievo.inputs['Distance'].default_value = 0.00005
    nt.links.new(uv.outputs['UV'], sep.inputs[0]); nt.links.new(sep.outputs['Y'], per.inputs[0]); nt.links.new(per.outputs[0], seno.inputs[0])
    nt.links.new(seno.outputs[0], rilievo.inputs['Height']); nt.links.new(rilievo.outputs['Normal'], p.inputs['Normal'])
    return m


def _tubo(bm, punti, raggio, lato, lati=8):
    """Un tubo lungo i `punti` (mondo); `lato`: un versore che non sia mai parallelo al percorso."""
    from mathutils import Vector
    anelli = []
    for i, p in enumerate(punti):
        tg = (punti[min(i + 1, len(punti) - 1)] - punti[max(i - 1, 0)]).normalized()
        s = tg.cross(lato).normalized(); u = s.cross(tg).normalized()
        anelli.append([bm.verts.new(p + (s * math.cos(2 * math.pi * k / lati) + u * math.sin(2 * math.pi * k / lati)) * raggio) for k in range(lati)])
    for a, b in zip(anelli, anelli[1:]):
        for k in range(lati):
            bm.faces.new((a[k], a[(k + 1) % lati], b[(k + 1) % lati], b[k]))
    bm.faces.new(anelli[0][::-1]); bm.faces.new(anelli[-1])


def _morbida(punti, passi=6):
    """Una curva morbida per i punti (Catmull-Rom)."""
    n = len(punti); via = []
    g = lambda i: punti[min(max(i, 0), n - 1)]
    for i in range(n - 1):
        p0, p1, p2, p3 = g(i - 1), g(i), g(i + 1), g(i + 2)
        for k in range(passi):
            t = k / passi
            via.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t))
    via.append(punti[-1])
    return via


def bottoni_davanti(pezzi, scena, bpy, np):
    """I bottoni lungo l'abbottonatura, dall'alto in basso: per ognuno i punti del disco e dei suoi fili, il centro, la
    direzione verso chi guarda e i due assi sul suo piano (a destra di chi guarda, in alto), nel mondo."""
    from mathutils import Vector
    bottoni = pezzi['bottoni']
    W = bottoni.matrix_world
    mondo = np.array([(W @ v.co)[:] for v in bottoni.data.vertices])
    riposo = pezzi['a_riposo']['bottoni']
    file = np.array([(riposo @ v.co)[:] for v in bottoni.data.vertices])
    isole = scena._pezzi(bottoni.data)
    dischi = [p for p in isole if len(p) > 300 and abs(file[p][:, 0].mean()) < 0.03]
    cam = np.array(bpy.context.scene.camera.matrix_world.translation)
    lista = []
    for d in sorted(dischi, key=lambda p: -mondo[p][:, 2].mean()):
        c = mondo[d].mean(0)
        _, _, vt = np.linalg.svd(mondo[d] - c, full_matrices=False)
        n = vt[2] / np.linalg.norm(vt[2])
        if n @ (cam - c) < 0:
            n = -n
        su = np.array([0, 0, 1.0]) - n * n[2]; su /= np.linalg.norm(su)
        destra = np.cross(su, n)
        fili = [p for p in isole if len(p) < 300 and np.linalg.norm(mondo[p].mean(0) - c) < 0.004]
        lista.append({'disco': d, 'fili': fili, 'c': c, 'n': n, 'su': su, 'destra': destra})
    return lista, mondo


def zampa_di_gallina(pezzi, scena, bpy, bmesh, np):
    """Il filo dei bottoni «a zampa di gallina»: ogni bottone si gira perché i quattro fori facciano un rombo, e tre
    punti di filo vanno dal foro in basso agli altri tre. I fili a croce del file si tolgono. Restituisce l'oggetto dei
    fili nuovi e, per ogni bottone, il centro e gli assi (servono all'asola)."""
    from mathutils import Vector
    bottoni = pezzi['bottoni']
    lista, mondo = bottoni_davanti(pezzi, scena, bpy, np)
    W = np.array(bottoni.matrix_world); Wi = np.linalg.inv(W)
    nuovi = mondo.copy()
    via = []
    bm = bmesh.new()
    for b in lista:
        c, n, su, destra = b['c'], b['n'], b['su'], b['destra']
        piano = lambda P: np.stack([(P - c) @ destra, (P - c) @ su, (P - c) @ n], -1)
        # i fori: i capi dei due fili a croce
        fori = []
        for f in b['fili']:
            xy = piano(mondo[f])[:, :2]
            m = xy.mean(0)
            _, _, vt = np.linalg.svd(xy - m, full_matrices=False)
            s = (xy - m) @ vt[0]
            fori += [m + vt[0] * s.min() * 0.82, m + vt[0] * s.max() * 0.82]
            via += list(f)
        if len(fori) < 4:
            continue
        fori = np.array(fori)
        h = float(np.hypot(fori[:, 0], fori[:, 1]).mean())
        # di quanto girare il disco perché un foro stia in basso (un rombo): l'angolo più piccolo
        ang = math.atan2(fori[0][1], fori[0][0])
        giro = ((-math.pi / 2 - ang + math.pi / 4) % (math.pi / 2)) - math.pi / 4
        P = piano(mondo[b['disco']])
        cs, sn = math.cos(giro), math.sin(giro)
        x, y = P[:, 0] * cs - P[:, 1] * sn, P[:, 0] * sn + P[:, 1] * cs
        nuovi[b['disco']] = c + np.outer(x, destra) + np.outer(y, su) + np.outer(P[:, 2], n)
        # la superficie del bottone intorno ai fori
        vicino = np.hypot(P[:, 0], P[:, 1]) < h * 1.7
        w0 = float(P[vicino, 2].max())
        basso, altri = np.array([0.0, -h]), [np.array([-h, 0.0]), np.array([0.0, h]), np.array([h, 0.0])]
        V = lambda xy, w: Vector((c + destra * xy[0] + su * xy[1] + n * w).tolist())
        for q in altri:
            d = (q - basso) / np.linalg.norm(q - basso)
            fianco = np.array([-d[1], d[0]])
            for scarto in (-0.00019, 0.00019):                 # due capi di filo affiancati: un punto ripassato
                o = fianco * scarto
                percorso = [V(basso + o * 0.4, w0 - 0.0007), V(basso + o * 0.6, w0 + 0.00002), V(basso + d * 0.00035 + o, w0 + 0.00024),
                            V((basso + q) / 2 + o, w0 + 0.00030), V(q - d * 0.00035 + o, w0 + 0.00024), V(q + o * 0.6, w0 + 0.00002), V(q + o * 0.4, w0 - 0.0007)]
                _tubo(bm, _morbida(percorso), 0.000195, Vector(n.tolist()))
        b['foro'] = h
    for i in range(len(bottoni.data.vertices)):
        bottoni.data.vertices[i].co = (Wi @ np.append(nuovi[i], 1.0))[:3].tolist()
    if via:
        bb = bmesh.new(); bb.from_mesh(bottoni.data); bb.verts.ensure_lookup_table()
        bmesh.ops.delete(bb, geom=[bb.verts[i] for i in set(via)], context='VERTS')
        bb.to_mesh(bottoni.data); bb.free(); bottoni.data.update()
    me = bpy.data.meshes.new('filo'); bm.to_mesh(me); bm.free()
    for f in me.polygons:
        f.use_smooth = True
    m = _materiale(bpy, 'filo-bottone', (0.86, 0.86, 0.85), 0.7)
    m.node_tree.nodes['Principled BSDF'].inputs['Sheen Weight'].default_value = 0.3
    me.materials.append(m)
    filo = bpy.data.objects.new('filo', me)
    bpy.context.scene.collection.objects.link(filo)
    bpy.context.view_layer.update()
    print(f'zampa di gallina su {len(lista)} bottoni (fori a {lista[0].get("foro", 0) * 1000:.2f} mm dal centro)', flush=True)
    return filo, lista


# l'asola, in millimetri sul piano del bottone (x a destra, y in alto; il bottone ha il centro in 0, 0)
ASOLA = {'cima': 2.0, 'lunga': 13.5, 'taglio': 0.32, 'cordone': 1.2, 'travetta': 1.0, 'rilievo': 0.3}


def asole(pezzi, lista, bpy, bmesh, np):
    """Le asole lungo l'abbottonatura: ognuna è un taglio verticale con due cordoni di punti fitti ai lati e una
    travetta a ogni capo. Su una camicia appesa il bottone poggia in cima all'asola: il resto si vede sotto di lui.
    I pezzi si posano sulla stoffa (un raggio da davanti per ogni punto). Restituisce (cordoni, tagli)."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    camicia = pezzi['camicia']
    albero = BVHTree.FromObject(camicia, bpy.context.evaluated_depsgraph_get())
    Wc = camicia.matrix_world; Wci = Wc.inverted()
    A = ASOLA
    cord, tagl = bmesh.new(), bmesh.new()
    cord.loops.layers.uv.new('UVMap')
    mm = 0.001
    for b in lista:
        c, n, su, destra = (Vector(b[k].tolist()) for k in ('c', 'n', 'su', 'destra'))

        def posa(x, y, sopra):
            """Il punto (x, y) millimetri sul piano del bottone, posato sulla stoffa e sollevato di `sopra` millimetri."""
            o = c + destra * (x * mm) + su * (y * mm) + n * 0.03
            colpo = albero.ray_cast(Wci @ o, (Wci.to_3x3() @ (-n)).normalized(), 0.08)
            if colpo[0] is None:
                return None
            return Wc @ colpo[0] + n * (sopra * mm)

        def striscia(bm, x0, x1, y0, y1, passo, tondo, uv=None):
            """Una striscia posata sulla stoffa fra x0-x1 e y0-y1, con il profilo tondo di un cordone (`tondo`: quanto
            si alza in mezzo) o piatta."""
            nx = 9 if tondo else 2
            ny = max(2, int(round(abs(y1 - y0) / passo)) + 1)
            griglia = []
            for j in range(ny):
                y = y0 + (y1 - y0) * j / (ny - 1)
                riga = []
                for i in range(nx):
                    f = i / (nx - 1)
                    p = posa(x0 + (x1 - x0) * f, y, 0.05 + tondo * math.sin(math.pi * f) ** 0.7 if tondo else 0.04)
                    riga.append(bm.verts.new(p) if p is not None else None)
                griglia.append(riga)
            for j in range(ny - 1):
                for i in range(nx - 1):
                    q = (griglia[j][i], griglia[j][i + 1], griglia[j + 1][i + 1], griglia[j + 1][i])
                    if all(v is not None for v in q):
                        f = bm.faces.new(q); f.smooth = True
                        if uv is not None:
                            for l, (ii, jj) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                                yy = y0 + (y1 - y0) * jj / (ny - 1)
                                xx = x0 + (x1 - x0) * ii / (nx - 1)
                                l[bm.loops.layers.uv.verify()].uv = uv(xx, yy)

        cima, fondo = A['cima'], A['cima'] - A['lunga']
        t2, cw = A['taglio'] / 2, A['cordone']
        # i due cordoni ai lati del taglio: i punti corrono di traverso, fitti lungo l'asola
        lungo = lambda x, y: (x, y)
        striscia(cord, t2, t2 + cw, fondo, cima, 0.5, A['rilievo'], lungo)
        striscia(cord, -t2 - cw, -t2, fondo, cima, 0.5, A['rilievo'], lungo)
        # le travette ai capi: i punti corrono nell'altro verso
        traverso = lambda x, y: (y, x)
        striscia(cord, -t2 - cw, t2 + cw, cima, cima + A['travetta'], 0.5, A['rilievo'] * 0.9, traverso)
        striscia(cord, -t2 - cw, t2 + cw, fondo - A['travetta'], fondo, 0.5, A['rilievo'] * 0.9, traverso)
        # il taglio: la stoffa di sotto, in ombra
        striscia(tagl, -t2, t2, fondo, cima, 0.5, 0)
    oggetti = []
    for nome, bm, mat in (('asola', cord, _filo_cucito(bpy)), ('taglio', tagl, _materiale(bpy, 'taglio', (0.16, 0.16, 0.17), 1.0))):
        me = bpy.data.meshes.new(nome); bm.to_mesh(me); bm.free()
        me.materials.append(mat)
        o = bpy.data.objects.new(nome, me)
        bpy.context.scene.collection.objects.link(o)
        oggetti.append(o)
    bpy.context.view_layer.update()
    print(f'{len(lista)} asole, lunghe {A["lunga"]} mm', flush=True)
    return oggetti


# ---------------------------------------------------------------------------------------------- le passate


def _piatta(bpy, pezzi, campioni):
    """Niente luce: ogni cosa emette il suo colore, così com'è."""
    for o in bpy.context.scene.objects:
        if o.type == 'LIGHT' or o == pezzi.get('finestra'):
            o.hide_render = True
    sc = bpy.context.scene
    sc.world.use_nodes = True
    for n in sc.world.node_tree.nodes:
        if n.type == 'BACKGROUND':
            n.inputs['Strength'].default_value = 0
    sc.cycles.samples = campioni; sc.cycles.use_denoising = False; sc.cycles.use_adaptive_sampling = False
    sc.cycles.pixel_filter_type = 'BOX'; sc.cycles.filter_width = 0.01
    sc.view_settings.view_transform = 'Raw'; sc.view_settings.look = 'None'
    sc.view_settings.exposure = 0; sc.view_settings.gamma = 1
    sc.render.dither_intensity = 0


def _tinta_unita(o, materiale):
    o.data.materials.clear(); o.data.materials.append(materiale)
    for f in o.data.polygons:
        f.material_index = 0


def chi_era(np, isole, tipi, uv_punto):
    """Per ritrovare i pezzi dopo che la camicia è stata mossa (un pezzo si riconosce da dove sta nello spazio: il
    polsino risvoltato non sarebbe più un polsino): il tipo di ognuno, con il suo posto nel cartamodello, che non cambia."""
    return [(uv_punto[p].mean(0), tipi[p[0]]) for p in isole]


def passa_mappa(bpy, scena, np, pezzi, extra, speciali=None, prima=None, tasca=(), rovescio=None):
    """Un colore per parte. `extra`: {nome del colore: oggetto} per i pezzi nuovi (filo, asola…); `speciali`: una
    funzione chiamata con (faccia, co, tipo) che dà il nome del colore di quella faccia, o None; `prima`: i tipi dei
    pezzi presi prima di muovere la camicia (`chi_era`); `rovescio`: {tipo: nome del colore} per le parti che dalla
    parte di dentro hanno un colore loro (il polsino: il suo interno è un'altra stoffa)."""
    camicia = pezzi['camicia']
    me = camicia.data
    co, isole, tipi, uv_punto = classifica(scena, np, camicia, pezzi['a_riposo']['camicia'], tasca)
    if prima:
        dove = np.array([u for u, _ in prima])
        for p in isole:
            tipi[p[0]] = prima[int(np.abs(dove - uv_punto[p].mean(0)).sum(1).argmin())][1]
    nomi = list(COLORI)
    me.materials.clear()
    for k in nomi:
        me.materials.append(parti._emissione(bpy, k, COLORI[k]))
    # (lo spessore della stoffa lo dà un modificatore, che le fa una seconda pelle dalla parte di dentro: quella
    # pelle prende i colori che seguono, uguali a quelli di fuori tranne dove il rovescio ha il suo)
    for k in nomi:
        me.materials.append(parti._emissione(bpy, k + '-dentro', COLORI[(rovescio or {}).get(k, k)]))
    for m in camicia.modifiers:
        if m.type == 'SOLIDIFY':
            m.material_offset = len(nomi) if rovescio else 0
    di_chi = {}
    for p in isole:
        for i in p:
            di_chi[i] = tipi[p[0]]
    for f in me.polygons:
        k = di_chi[f.vertices[0]]
        if speciali:
            k = speciali(f, co, k) or k
        f.material_index = nomi.index(k)
    _tinta_unita(pezzi['bottoni'], parti._emissione(bpy, 'bottoni', COLORI['bottoni']))
    for o in (pezzi['gruccia'], pezzi['nastro'], pezzi['parete']):
        _tinta_unita(o, parti._emissione(bpy, 'altro', COLORI['altro']))
    for k, o in (extra or {}).items():
        _tinta_unita(o, parti._emissione(bpy, k, COLORI[k]))
    _piatta(bpy, pezzi, 4)
    sc = bpy.context.scene
    sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGB'; sc.render.image_settings.color_depth = '8'


def passa_trama(bpy, scena, np, pezzi, extra):
    """Ogni punto di stoffa emette dove sta nel cartamodello (più 1 nel blu); `extra`: {oggetto: (u, v)} per i fili,
    che sono «stoffa» in un punto solo del cartamodello (li colora il browser, in tinta unita)."""
    camicia = pezzi['camicia']
    m = bpy.data.materials.new('trama'); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    uv = nt.nodes.new('ShaderNodeUVMap')
    piu = nt.nodes.new('ShaderNodeVectorMath'); piu.operation = 'ADD'; piu.inputs[1].default_value = (0, 0, 1)
    e = nt.nodes.new('ShaderNodeEmission'); u = nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(uv.outputs['UV'], piu.inputs[0]); nt.links.new(piu.outputs['Vector'], e.inputs['Color']); nt.links.new(e.outputs[0], u.inputs['Surface'])
    _tinta_unita(camicia, m)
    for mod in camicia.modifiers:
        if mod.type == 'SOLIDIFY':
            mod.material_offset = 0
    for o in (pezzi['bottoni'], pezzi['gruccia'], pezzi['nastro']):
        _tinta_unita(o, parti._emissione(bpy, 'ferro', (0, 0, 0.5)))
    _tinta_unita(pezzi['parete'], parti._emissione(bpy, 'altro', (0, 0, 0)))
    for o, (uu, vv) in (extra or {}).items():
        _tinta_unita(o, parti._emissione(bpy, 'filo-' + o.name, (uu, vv, 1)))
    _piatta(bpy, pezzi, 1)
    sc = bpy.context.scene
    sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGB'; sc.render.image_settings.color_depth = '16'


def _interno_collo(f, co, k):
    """La fascetta del collo dietro la nuca: del listino, la parte che sta verso la schiena."""
    if k != 'listino':
        return None
    return 'interno_collo' if min(co[i][1] for i in f.vertices) > DIETRO_LA_NUCA else None


def zone(a):
    """mappa2-<collo>.png per ogni collo: come la mappa di parti.py, con l'interno del collo in un colore suo."""
    import importlib
    import retro
    quali = [x for x in a.solo.split(',') if x] or colli.COLLI
    for nome in quali:
        file = os.path.join(a.uscita, f'mappa2-{nome}.png')
        if os.path.exists(file) and not a.rifai:
            print(f'{file}: già fatto', flush=True)
            continue
        import scena
        importlib.reload(scena)
        a.volte, a.campioni = 2, 1
        _, bpy, pezzi = colli.prepara(nome, a)
        import numpy as np
        passa_mappa(bpy, scena, np, pezzi, None, _interno_collo)
        bpy.context.scene.render.use_border = False
        print(f'mappa2-{nome}.png in {retro.calcola(bpy, file):.0f} s', flush=True)
        bpy.ops.wm.read_factory_settings(use_empty=True)


def primo_piano(a):
    """Le tre passate di un primo piano (`a.comando`: polsino o bottone)."""
    import importlib
    import retro
    nome = a.comando
    riquadro = RIQUADRI[nome]
    passate = [x for x in a.passate.split(',') if x]
    for passata in passate:
        file = os.path.join(a.uscita, f'{nome}-{passata}.png')
        if os.path.exists(file) and not a.rifai:
            print(f'{file}: già fatto', flush=True)
            continue
        import scena
        importlib.reload(scena)
        _, bpy, pezzi = colli.prepara('italiano', a)
        import bmesh
        import numpy as np
        camicia = pezzi['camicia']
        co, isole, tipi, uv_punto = classifica(scena, np, camicia, pezzi['a_riposo']['camicia'])
        nuovi, fili_uv = {}, {}
        speciali = rovescio = None
        prima = chi_era(np, isole, tipi, uv_punto)
        if nome == 'polsino':
            # (il polsino a movimento finito: lo stesso dell'ultimo fotogramma di `polsino-film`)
            polsino_mobile(pezzi, scena, bpy, bmesh, np)(1.0)
            rovescio = ROVESCIO
        else:
            filo, lista = zampa_di_gallina(pezzi, scena, bpy, bmesh, np)
            cordoni, tagli = asole(pezzi, lista, bpy, bmesh, np)
            nuovi = {'filo': filo, 'asola': cordoni, 'cannoncino': tagli}
            # nel cartamodello i fili stanno in un punto solo, vicino al cannoncino ma abbastanza lontano da non
            # confondersi con la stoffa (tinta.js: due punti sono la stessa stoffa se distano meno di 0,02)
            uc, vc = uv_punto[next(p for p in isole if tipi[p[0]] == 'cannoncino')].mean(0)
            fili_uv = {cordoni: (min(uc + 0.06, 0.99), vc), filo: (min(uc + 0.06, 0.99), max(vc - 0.08, 0.01)), tagli: (uc, vc)}
        colli.inquadra(bpy, riquadro)
        if passata == 'mappa':
            passa_mappa(bpy, scena, np, pezzi, nuovi, speciali, prima, rovescio=rovescio)
        elif passata == 'trama':
            passa_trama(bpy, scena, np, pezzi, fili_uv)
        print(f'{nome}-{passata}.png in {retro.calcola(bpy, file):.0f} s', flush=True)
        if passata == 'luce':
            from bpy_extras.object_utils import world_to_camera_view
            sc = bpy.context.scene
            dati = {'riquadro': list(riquadro), 'volte': a.volte}
            if nome == 'bottone':
                dati['bottoni'] = [[round(v, 2) for v in (lambda q: (q.x * LARGA, (1 - q.y) * ALTA))(world_to_camera_view(sc, sc.camera, __import__('mathutils').Vector(b['c'].tolist())))] for b in lista]
                dati['asola'] = ASOLA; dati['quale'] = QUALE_BOTTONE
            with open(os.path.join(a.uscita, f'{nome}.json'), 'w') as f:
                json.dump(dati, f, indent=1)
        bpy.ops.wm.read_factory_settings(use_empty=True)


def film_polsino(a):
    """I fotogrammi del polsino che si apre e si risvolta: film-polsino-<n>-luce.png, -trama.png, -mappa.png, a
    grandezza `a.volte`. La scena si apre una volta sola: prima la luce di tutti i fotogrammi (con i materiali veri),
    poi la trama di tutti, poi la mappa. I fotogrammi sono a tempi uguali: il primo è il polsino chiuso, com'è sulla
    camicia, l'ultimo quello del primo piano fermo (`polsino`)."""
    import retro
    import scena
    _, bpy, pezzi = colli.prepara('italiano', a)
    import bmesh
    import numpy as np
    camicia = pezzi['camicia']
    co, isole, tipi, uv_punto = classifica(scena, np, camicia, pezzi['a_riposo']['camicia'])
    prima = chi_era(np, isole, tipi, uv_punto)
    posa = polsino_mobile(pezzi, scena, bpy, bmesh, np)
    colli.inquadra(bpy, RIQUADRI['polsino'])
    quanti = [i / (a.fotogrammi - 1) for i in range(a.fotogrammi)]
    passate = [x for x in a.passate.split(',') if x]
    for passata in ('luce', 'trama', 'mappa'):
        if passata not in passate:
            continue
        mancano = [(i, q) for i, q in enumerate(quanti) if a.rifai or not os.path.exists(os.path.join(a.uscita, f'film-polsino-{i:02d}-{passata}.png'))]
        if not mancano:
            print(f'{passata}: già fatta', flush=True)
            continue
        if passata == 'trama':
            passa_trama(bpy, scena, np, pezzi, None)
        elif passata == 'mappa':
            passa_mappa(bpy, scena, np, pezzi, None, None, prima, rovescio=ROVESCIO)
        for i, q in mancano:
            posa(q)
            print(f'film-polsino-{i:02d}-{passata}.png in {retro.calcola(bpy, os.path.join(a.uscita, f"film-polsino-{i:02d}-{passata}.png")):.0f} s', flush=True)
    with open(os.path.join(a.uscita, 'film-polsino.json'), 'w') as f:
        json.dump({'riquadro': list(RIQUADRI['polsino']), 'volte': a.volte, 'quanti': [round(q, 4) for q in quanti]}, f, indent=1)


# Le finestre della camicia intera che si guardano da vicino (l'interno del collo, le iniziali nei loro tre posti): lì
# la trama della camicia intera, grande quanto il fotogramma, non basta (ingrandita otto volte le righe del tessuto
# vengono mosse). Riquadri del fotogramma, larghi abbastanza da contenere lo zoom a ogni forma di schermo.
FINESTRE = {'collo': (624, 180, 814, 350), 'cuore': (747, 394, 887, 534), 'polso': (851, 781, 991, 921)}


def finestre(a):
    """finestra-<chi>-trama.png e -mappa.png, a grandezza `a.volte`: il collo per ogni collo, il petto dal lato del
    cuore con e senza taschino, il polso. La luce no: è quella della camicia nitida."""
    import importlib
    import retro
    quali = [x for x in a.solo.split(',') if x]
    lista = [(f'collo-{n}', n, False, 'collo') for n in colli.COLLI]
    lista += [('cuore', 'italiano', False, 'cuore'), ('cuore-taschino', 'italiano', True, 'cuore'), ('polso', 'italiano', False, 'polso')]
    passate = [x for x in a.passate.split(',') if x in ('trama', 'mappa', 'luce')]
    for chi, collo, con_tasca, dove in lista:
        if quali and chi not in quali:
            continue
        for passata in passate:
            file = os.path.join(a.uscita, f'finestra-{chi}-{passata}.png')
            if os.path.exists(file) and not a.rifai:
                print(f'{file}: già fatto', flush=True)
                continue
            import scena
            importlib.reload(scena)
            _, bpy, pezzi = colli.prepara(collo, a)
            import bmesh
            import numpy as np
            tasca = set(parti.metti_taschino(pezzi['camicia'], scena, bmesh, np, pezzi['a_riposo']['camicia'])) if con_tasca else set()
            bpy.context.view_layer.update()
            colli.inquadra(bpy, FINESTRE[dove])
            if passata == 'mappa':
                passa_mappa(bpy, scena, np, pezzi, None, _interno_collo, None, tasca)
            elif passata == 'trama':
                passa_trama(bpy, scena, np, pezzi, None)
            print(f'finestra-{chi}-{passata}.png in {retro.calcola(bpy, file):.0f} s', flush=True)
            bpy.ops.wm.read_factory_settings(use_empty=True)
        with open(os.path.join(a.uscita, f'finestra-{chi}.json'), 'w') as f:
            json.dump({'riquadro': list(FINESTRE[dove]), 'volte': a.volte, 'collo': collo, 'taschino': con_tasca, 'dove': dove}, f, indent=1)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('comando', choices=('zone', 'polsino', 'polsino-film', 'bottone', 'finestre'))
    ap.add_argument('blend'); ap.add_argument('uscita')
    ap.add_argument('--solo', default='')
    ap.add_argument('--passate', default='luce,trama,mappa')
    ap.add_argument('--campioni', type=int, default=96)
    ap.add_argument('--volte', type=int, default=0)
    ap.add_argument('--fotogrammi', type=int, default=30)
    ap.add_argument('--rifai', action='store_true')
    a = ap.parse_args()
    a.blend = os.path.abspath(a.blend); a.uscita = os.path.abspath(a.uscita)
    os.makedirs(a.uscita, exist_ok=True)
    if a.comando == 'zone':
        zone(a)
    elif a.comando == 'finestre':
        a.volte = a.volte or 8
        if a.passate == 'luce,trama,mappa':
            a.passate = 'trama,mappa'
        finestre(a)
    elif a.comando == 'polsino-film':
        a.volte = a.volte or 4
        film_polsino(a)
    else:
        a.volte = a.volte or (8 if a.comando == 'polsino' else 36)
        primo_piano(a)


if __name__ == '__main__':
    main()
