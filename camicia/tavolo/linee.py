"""Le linee delle misure sulla camicia stesa sul tavolo: da dove parte e dove finisce ogni misura.

Chi ordina misura con un metro una camicia stesa su un tavolo: ogni misura è una linea dritta da un punto all'altro
(proprietario, 2026-12-04: «braccio, avambraccio e polso… è da prende come misura retta punto-punto… Non c'è nessun
dentro la camicia quindi come puo prendere misure circolari»). Solo il colletto resta un giro, com'era («colo linea
rotonda come è oggi»). Dove partono e dove finiscono, dalle sue correzioni in rosso sulle schermate e dalle risposte:
  - giro collo: il giro del colletto abbottonato, a metà altezza (come prima);
  - spalla (di dietro): dritta, da una cucitura della manica all'altra;
  - spallina: dal colletto alla cucitura della manica, lungo la spalla;
  - torace: da un'ascella all'altra (dove la manica si attacca al fianco);
  - pancia: da un fianco all'altro al 3° bottone dal fondo («Al 3° bottone dal fondo»); bacino: al 1°;
  - lunghezza manica: dalla cucitura della spalla alla fine del polsino;
  - braccio: di traverso alla manica, da bordo a bordo, 10 cm sotto l'ascella; avambraccio: 15 cm sopra il polsino;
  - polso: di traverso al polsino abbottonato, a metà altezza, «linea dritta da bordo a bordo»;
  - lunghezza davanti: lungo i bottoni, dalla base del colletto al fondo;
  - lunghezza dietro: al centro del dietro, dalla base del colletto al fondo.
I punti di partenza (collo, spalla, bottoni, centro dietro, giro del colletto) sono quelli che `camicia/guide/linee.py`
trova sul cartamodello della camicia comprata; qui si portano sulla camicia stesa (`tavolo.py`) e si proiettano con la
camera della scena. I bordi (fianchi, manica, polsino) si prendono tagliando la stoffa stesa con un piano.

Il file che esce ha la forma di `public/camicia/guide.json` (vedi `camicia/guide/linee.py`), così la pagina lo legge
allo stesso modo: fotogramma 1800 x 1000, per ogni misura la vista, i tratti, i due capi, il centro e il riquadro.

    <venv>/bin/python camicia/tavolo/linee.py <file .blend comprato> public/camicia/tavolo/guide.json
        [--controllo <file.json>] [--anteprime <cartella con davanti.png e dietro.png> <cartella di uscita>]

Con `--anteprime` disegna le linee sulle immagini ferme, una per misura più due d'insieme: si guardano prima di
mandarle sul sito. Non calcola immagini: mezzo minuto. Il Python con Blender: vedi CLAUDE.md.
"""
import argparse
import json
import math
import os
import sys

QUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, QUI)
sys.path.insert(0, os.path.join(QUI, '..', 'guide'))
import tavolo  # noqa: E402  (importa scena e bpy)
import linee as appese  # noqa: E402  (camicia/guide/linee.py: i punti sul cartamodello)
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Vector  # noqa: E402

scena = tavolo.scena
L, A = scena.LARGA, scena.ALTA
LATO = appese.LATO
MARGINE = 40             # intorno alla linea, nel riquadro per l'ingrandimento
BRACCIO = 0.10           # il braccio 10 cm sotto l'ascella, lungo la manica
AVAMBRACCIO = 0.15       # l'avambraccio 15 cm sopra il polsino
DENTRO = 0.004           # la linea del torace passa 4 mm sotto il punto più basso del giromanica
CORPO = appese.CORPO_DAVANTI + appese.CORPO_DIETRO
POLSINO = {'dx': 6, 'sx': 7}
MISURE = appese.MISURE


class Vista:
    """La camicia stesa, com'è adesso nella scena, vista dalla camera: proiezione e cosa si vede."""
    proietta = appese.Vista.proietta
    sulla_camicia = appese.Vista.sulla_camicia
    si_vede = appese.Vista.si_vede

    def __init__(self, p):
        cam = p['camera']
        dg = bpy.context.evaluated_depsgraph_get()
        self.PV = np.array(cam.calc_matrix_camera(dg, x=L, y=A)) @ np.linalg.inv(np.array(cam.matrix_world))
        self.occhio = Vector(cam.matrix_world.translation)
        c1, t1 = appese.calcolata(p['camicia']); c2, t2 = appese.calcolata(p['bottoni'])
        tutte = np.concatenate([c1, c2])
        self.ostacoli = self.stoffa = appese.albero(tutte, np.concatenate([t1, t2 + len(c1)]))
        self.inversa = np.linalg.inv(self.PV)
        s = self.proietta(tutte)
        self.sagoma = [float(s[:, 0].min()), float(s[:, 1].min()), float(s[:, 0].max()), float(s[:, 1].max())]


def taglio(co, tri, punto, normale):
    """Dove un piano taglia dei triangoli: i punti del taglio (nel mondo)."""
    d = (co - punto) @ np.asarray(normale, float)
    d[d == 0] = 1e-12
    t = tri[(d[tri].min(axis=1) < 0) & (d[tri].max(axis=1) > 0)]
    punti = []
    for i, j in ((0, 1), (1, 2), (2, 0)):
        a, b = t[:, i], t[:, j]
        x = d[a] * d[b] < 0
        s = d[a[x]] / (d[a[x]] - d[b[x]])
        punti.append(co[a[x]] + (co[b[x]] - co[a[x]]) * s[:, None])
    return np.concatenate(punti)


def da_bordo_a_bordo(co, tri, punto, lungo, verso):
    """Taglia la stoffa con il piano per `punto` perpendicolare a `lungo`, e del taglio dà i due punti estremi nella
    direzione `verso`: i due bordi della stoffa stesa, lì."""
    q = taglio(co, tri, punto, lungo)
    assert len(q) > 3, 'il piano non taglia la stoffa'
    s = (q - punto) @ np.asarray(verso, float)
    return q[s.argmin()], q[s.argmax()]


def dritta(vista, a, b, nome_vista):
    """La scheda di una linea dritta dal punto `a` al punto `b` (nel mondo)."""
    q = vista.proietta(np.array([a, b]))
    r1 = lambda v: round(float(v), 1)   # noqa: E731
    punti = [[r1(q[0, 0]), r1(q[0, 1])], [r1(q[1, 0]), r1(q[1, 1])]]
    s = vista.sagoma
    x0, y0 = q.min(axis=0) - MARGINE; x1, y1 = q.max(axis=0) + MARGINE
    return {'vista': nome_vista, 'tratti': [{'punti': punti, 'visibile': True, 'chiuso': False}], 'capi': punti,
            'centro': [r1(q[:, 0].mean()), r1(q[:, 1].mean())],
            'riquadro': [r1(max(x0, s[0] - MARGINE)), r1(max(y0, s[1] - MARGINE)), r1(min(x1, s[2] + MARGINE)), r1(min(y1, s[3] + MARGINE))]}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('blend'); ap.add_argument('uscita')
    ap.add_argument('--controllo', help='file JSON con i punti 3D e le lunghezze in cm di ogni linea')
    ap.add_argument('--anteprime', nargs=2, metavar=('FERME', 'USCITA'), help='disegna le linee sulle immagini ferme')
    a = ap.parse_args()

    # 1. i punti sul cartamodello, sulla camicia appesa a riposo (camicia/guide/linee.py)
    p = scena.costruisci(a.blend)
    bpy.context.view_layer.update()
    cam = appese.Camicia(p)
    _, tri, _ = appese.base(p['camicia'])
    print('punti sul cartamodello (camicia appesa)')
    vecchie, _ = appese.misure_3d(cam)
    # 2. la scena del tavolo, sulla stessa camicia; ogni punto si riporta sulla camicia non girata
    p = tavolo.costruisci(a.blend, pezzi=p)
    v = p['veste']
    assert np.abs(v.gira(cam.co, -scena.RIPOSO) - v.dritta).max() < 1e-4, 'la camicia a riposo non è quella non girata, girata di RIPOSO'
    raddrizza = lambda q: v.gira(np.atleast_2d(np.asarray(q, float)), -scena.RIPOSO)      # noqa: E731
    P = vecchie['_punti']
    et = v.etichetta
    tri_di = lambda pezzi: tri[np.isin(et[tri[:, 0]], pezzi)]                              # noqa: E731

    dati = {'fotogramma': [L, A], 'telefono': appese.TELEFONO, 'viste': {}, 'misure': {}}
    controllo = {}

    def segna(nome, scheda, a3, b3):
        dati['misure'][nome] = scheda
        cm = float(np.linalg.norm(np.asarray(b3) - np.asarray(a3)) * 100) if a3 is not None else None
        controllo[nome] = {'cm': None if cm is None else round(cm, 1), 'da': None if a3 is None else np.round(a3, 4).tolist(),
                           'a': None if b3 is None else np.round(b3, 4).tolist()}
        print(f'  {nome:18} {scheda["vista"]:8}' + ('' if cm is None else f' {cm:6.1f} cm') + f'  riquadro {scheda["riquadro"]}')

    # ---------------------------------------------------------------------------------------------- davanti in su
    tavolo.a_tavola(p)
    co = v.adesso
    davanti = Vista(p)
    dati['viste']['davanti'] = {'sagoma': [round(x, 1) for x in davanti.sagoma]}
    porta = lambda q: v.porta(raddrizza(q), co)                                            # noqa: E731
    print('davanti in su')

    # giro collo: il giro di prima, portato sul colletto della camicia stesa
    giro = porta(vecchie['giro_collo']['punti'])
    s, _ = appese.scheda(davanti, dict(punti=giro, vista='davanti'), True, 'giro_collo')
    segna('giro_collo', s, None, None)
    controllo['giro_collo']['cm'] = round(appese.lunghezza(raddrizza(vecchie['giro_collo']['punti']), True) * 100, 1)

    # spallina: dal colletto alla cucitura della manica
    collo, spalla = porta(P['collo'])[0], porta(P['spalla'])[0]
    segna('spallina', dritta(davanti, collo, spalla, 'davanti'), collo, spalla)

    # torace: da un'ascella all'altra. L'ascella è il punto più basso della cucitura del giromanica, per lato
    ascelle = []
    for lato in ('sx', 'dx'):
        q = co[np.isin(et, tavolo.GIROMANICA[lato])]
        ascelle.append(q[q[:, 2].argmin()])
    z = min(q[2] for q in ascelle) - DENTRO
    centro = co[np.isin(et, CORPO)].mean(axis=0)
    corpo = tri_di(CORPO)
    x_, z_ = np.array([1.0, 0, 0]), np.array([0, 0, 1.0])
    a3, b3 = da_bordo_a_bordo(co, corpo, np.array([centro[0], centro[1], z]), z_, x_)
    segna('torace', dritta(davanti, a3, b3, 'davanti'), a3, b3)

    # pancia e bacino: da un fianco all'altro, al 3° e al 1° bottone dal fondo
    fila = raddrizza(P['bottoni'])
    for nome, bottone in (('pancia', fila[2]), ('bacino', fila[0])):
        a3, b3 = da_bordo_a_bordo(co, corpo, np.array([centro[0], centro[1], bottone[2]]), z_, x_)
        segna(nome, dritta(davanti, a3, b3, 'davanti'), a3, b3)

    # la manica: l'asse, dal punto spalla al mezzo del polsino, nel piano del tavolo
    k_polsino = POLSINO[LATO]
    polsino = co[et == k_polsino]
    asse = polsino.mean(axis=0) - spalla; asse[1] = 0; asse /= np.linalg.norm(asse)
    traverso = np.array([asse[2], 0.0, -asse[0]])
    lungo_asse = lambda q: (np.atleast_2d(q) - spalla) @ asse                              # noqa: E731
    stoffa_manica = tri_di((appese.PEZZI['manica_' + LATO][0],) + appese.SOTTO_MANICA[LATO])
    ascella = ascelle[1] if LATO == 'dx' else ascelle[0]

    def di_traverso(s, triangoli):
        """Il taglio della manica a `s` metri dal punto spalla lungo l'asse, perpendicolare alla manica lì: l'asse
        si corregge con i centri dei tagli 4 cm sopra e sotto (la manica stesa non è dritta del tutto)."""
        m = lambda t: np.mean(da_bordo_a_bordo(co, stoffa_manica, spalla + asse * t, asse, traverso), axis=0)      # noqa: E731
        qui = asse
        if triangoli is stoffa_manica:
            qui = m(s + 0.04) - m(s - 0.04); qui[1] = 0; qui /= np.linalg.norm(qui)
        return da_bordo_a_bordo(co, triangoli, np.mean(da_bordo_a_bordo(co, triangoli, spalla + asse * s, asse, traverso), axis=0),
                                qui, np.array([qui[2], 0.0, -qui[0]]))

    s_braccio = float(lungo_asse(ascella)[0]) + BRACCIO
    s_avambraccio = float(lungo_asse(polsino).min()) - AVAMBRACCIO
    s_polso = float((lungo_asse(polsino).min() + lungo_asse(polsino).max()) / 2)
    for nome, s, triangoli in (('braccio', s_braccio, stoffa_manica), ('avambraccio', s_avambraccio, stoffa_manica), ('polso', s_polso, tri_di((k_polsino,)))):
        a3, b3 = di_traverso(s, triangoli)
        segna(nome, dritta(davanti, a3, b3, 'davanti'), a3, b3)

    # lunghezza manica: dal punto spalla alla fine del polsino (dove arrivava la linea di prima)
    fine = porta(vecchie['lunghezza_manica']['punti'][-1])[0]
    segna('lunghezza_manica', dritta(davanti, spalla, fine, 'davanti'), spalla, fine)

    # lunghezza davanti: lungo i bottoni, dalla base del colletto al fondo (i due capi dell'abbottonatura)
    k = appese.PEZZI['abbottonatura'][0]
    striscia = co[et == k]
    alto, basso = striscia[:, 2].max(), striscia[:, 2].min()
    a3 = striscia[striscia[:, 2] > alto - 0.004].mean(axis=0); b3 = striscia[striscia[:, 2] < basso + 0.004].mean(axis=0)
    segna('lunghezza_davanti', dritta(davanti, a3, b3, 'davanti'), a3, b3)

    # ---------------------------------------------------------------------------------------------- dietro in su
    tavolo.a_tavola(p, dietro=True)
    co = v.adesso
    dietro = Vista(p)
    dati['viste']['dietro'] = {'sagoma': [round(x, 1) for x in dietro.sagoma]}
    print('dietro in su')
    for nome in ('spalla', 'lunghezza_dietro'):
        q = vecchie[nome]['punti']
        a3, b3 = porta(q[0])[0], porta(q[-1])[0]
        segna(nome, dritta(dietro, a3, b3, 'dietro'), a3, b3)

    dati['misure'] = {n: dati['misure'][n] for n in MISURE}
    os.makedirs(os.path.dirname(os.path.abspath(a.uscita)), exist_ok=True)
    with open(a.uscita, 'w') as f:
        json.dump(dati, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    print(f'{a.uscita}: {os.path.getsize(a.uscita)} byte')
    if a.controllo:
        with open(a.controllo, 'w') as f:
            json.dump(controllo, f, ensure_ascii=False, indent=1)
    if a.anteprime:
        anteprime(dati, *a.anteprime)


def anteprime(dati, ferme, uscita):
    """Le linee disegnate sulle immagini ferme: una per misura (ingrandita sul riquadro) e una d'insieme per vista."""
    from PIL import Image, ImageDraw
    os.makedirs(uscita, exist_ok=True)
    blu = (42, 99, 245)
    base = {}
    for vista in ('davanti', 'dietro'):
        f = os.path.join(ferme, vista + '.png')
        if os.path.exists(f):
            base[vista] = Image.open(f).convert('RGB').resize((L * 2, A * 2), Image.LANCZOS)

    def disegna(im, m):
        d = ImageDraw.Draw(im)
        for t in m['tratti']:
            q = [(x * 2, y * 2) for x, y in t['punti']]
            if t['chiuso']:
                q.append(q[0])
            d.line(q, fill=blu if t['visibile'] else (150, 180, 255), width=5 if t['visibile'] else 2)
        for x, y in m['capi']:
            d.ellipse((x * 2 - 8, y * 2 - 8, x * 2 + 8, y * 2 + 8), fill=(255, 255, 255), outline=blu, width=3)

    for vista, im in base.items():
        tutte = im.copy()
        for nome, m in dati['misure'].items():
            if m['vista'] != vista:
                continue
            disegna(tutte, m)
            una = im.copy(); disegna(una, m)
            x0, y0, x1, y1 = m['riquadro']
            lato = max(x1 - x0, y1 - y0, 250) * 1.3
            cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
            una.crop((int((cx - lato / 2) * 2), int((cy - lato / 2) * 2), int((cx + lato / 2) * 2), int((cy + lato / 2) * 2))).resize((700, 700), Image.LANCZOS).save(os.path.join(uscita, f'{nome}.jpg'), quality=90)
        s = dati['viste'][vista]['sagoma']
        tutte.crop((int(s[0] - 60) * 2, int(s[1] - 60) * 2, int(s[2] + 60) * 2, int(s[3] + 60) * 2)).save(os.path.join(uscita, f'insieme-{vista}.jpg'), quality=90)
    print('anteprime in', uscita)


if __name__ == '__main__':
    main()
