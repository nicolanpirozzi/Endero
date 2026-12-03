"""I dettagli che si vedono da vicino (proprietario, 2026-12-03): i file per il browser.

    <venv>/bin/python -I camicia/opzioni/primi.py <cartella di lavoro dei colli> <cartella di lavoro dei dettagli> public/camicia

Dalla cartella dei colli servono trama-<collo>.png e punti-italiano.json (`parti.py`); da quella dei dettagli
(`dettagli.py`) mappa2-<collo>.png e le tre passate di ogni primo piano. Scrive in public/camicia/opzioni/:
  zone-base.png, zone-collo-<nome>.png
      le zone in più della camicia, a grandezza doppia come la maschera: rosso il fintone (la striscia davanti con i
      bottoni), verde l'interno del collo (la fascetta dietro la nuca). Chi vuole lì un tessuto diverso lo stende
      sopra la camicia già tinta (tinta.js, seconda passata).
  primo-polsino.webp, -trama.png, -maschera.png
      il polsino risvoltato, da vicino: la foto bianca, dove sta ogni punto nel cartamodello, e la maschera in cui la
      zona rossa è il fuori del polsino e la verde il suo interno, risvoltato.
  film-polsino-<k>.webp, -trama.png, -maschera.png
      il polsino che si apre e si risvolta, a fotogrammi (`dettagli.py polsino-film`): la foto bianca a fogli di sedici
      fotogrammi, la trama e la maschera di tutti in un foglio ciascuna (vedi `FILM`). L'ultimo è il primo piano fermo.
  primo-bottone.webp, -trama.png, -maschera.png, -zone.png
      un bottone del petto con asola e filo: nella maschera la zona rossa è il fintone; nelle zone in più il rosso è
      il filo dell'asola e il verde quello del bottone (tinte unite).
  finestra-<chi>-trama.png, -maschera.png, -zone.png
      le finestre della camicia intera che si guardano da vicino (il collo, per ogni collo; il petto dal lato del
      cuore con e senza taschino; il polso): la trama a grandezza quadrupla e la maschera a grandezza ottupla, perché
      ingrandite le righe del tessuto restino dritte. La foto è quella della camicia nitida.
e aggiorna trame.json (dove va ogni file) e opzioni.json (dove stanno i bottoni del davanti e quanto è grande l'asola,
per i segni piccoli che la camicia intera porta quando asola e filo hanno un colore; dove sta l'interno del collo; la
foto e il riquadro di ogni primo piano).
"""
import argparse
import hashlib
import json
import os
import sys
import warnings

import cv2
import numpy as np

QUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, QUI)
import trame as T  # noqa: E402

SOTTO_IL_COLLO = 400           # la riga del fotogramma (su 1000) sotto la quale l'interno del collo non può stare
COLORI = {'cannoncino': (1, 0.5, 0), 'interno_collo': (0.5, 0, 1), 'risvolto': (0, 0.5, 1), 'asola': (1, 0, 0.5), 'filo': (0.5, 1, 0),
          'polsino_a': (0, 0, 1), 'polsino_b': (1, 1, 0)}


def colori(mappa):
    return mappa[..., 2::-1].astype(np.float32) / (65535 if mappa.dtype == np.uint16 else 255)


def dove(rgb, *nomi):
    m = np.zeros(rgb.shape[:2], bool)
    for n in nomi:
        m |= np.abs(rgb - np.array(COLORI[n], np.float32)).sum(-1) < 0.35
    return m


def zone_camicia(mappa2, collo=None):
    """1 sul fintone, 2 sull'interno del collo, 0 altrove. `collo`: la mappa è una finestra, e dice se lì c'è il collo."""
    rgb = colori(mappa2)
    z = np.zeros(rgb.shape[:2], np.uint8)
    z[dove(rgb, 'cannoncino')] = 1
    # (solo intorno al collo: anche un tratto dell'orlo in fondo esce con quel colore, e non c'entra)
    interno = dove(rgb, 'interno_collo')
    if collo is None:
        interno[int(SOTTO_IL_COLLO * rgb.shape[0] / 1000):] = False
    elif not collo:
        interno[:] = False
    z[interno] = 2
    return z


def pannello_zone(trama, z, riquadro, uscita):
    """Le zone `z` (1 e 2) del riquadro, con i bordi fatti come quelli della maschera: è la sua metà di destra."""
    prova = uscita + '.intera.png'
    T.maschera(trama, z, riquadro, prova)
    m = cv2.imread(prova, cv2.IMREAD_UNCHANGED)
    os.remove(prova)
    cv2.imwrite(uscita, m[:, m.shape[1] // 2:], [cv2.IMWRITE_PNG_COMPRESSION, 9])
    return os.path.getsize(uscita)


def camicia_intera(colli_lavoro, dettagli_lavoro, uscita, t):
    """zone-base.png e zone-collo-*.png."""
    U = os.path.join(uscita, 'opzioni')
    trama = lambda nome: cv2.imread(os.path.join(colli_lavoro, f'trama-{nome}.png'), cv2.IMREAD_UNCHANGED)
    mappa = lambda nome: cv2.imread(os.path.join(dettagli_lavoro, f'mappa2-{nome}.png'), cv2.IMREAD_UNCHANGED)
    o = json.load(open(os.path.join(U, 'opzioni.json')))
    zb = zone_camicia(mappa('italiano'))
    peso = pannello_zone(trama('italiano'), zb, [int(v) for v in t['base']['riquadro']], os.path.join(U, 'zone-base.png'))
    t['base']['zone'] = 'zone-base.png'
    print(f'zone-base.png {peso // 1024} KB')
    # dove sta l'interno del collo (punti del fotogramma; la mappa è grande il doppio): lo zoom va lì
    # (il pezzo più grande: qualche punto isolato dello stesso colore non conta)
    n, _, misure, _ = cv2.connectedComponentsWithStats((zb == 2).astype(np.uint8), connectivity=8)
    x, y, w, h, _ = misure[1 + int(np.argmax(misure[1:, cv2.CC_STAT_AREA]))]
    o['interno_collo'] = {'centro': [round(float(x + w / 2) / 2, 1), round(float(y + h / 2) / 2, 1)], 'largo': round(float(w) / 2, 1)}
    with open(os.path.join(U, 'opzioni.json'), 'w') as f:
        json.dump(o, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    print('opzioni.json: interno_collo', o['interno_collo'])
    for nome, voce in o['colli'].items():
        if not (voce and voce.get('file')) or nome not in t.get('colli', {}):
            continue
        if mappa(nome) is None or trama(nome) is None:
            print(f'manca mappa2-{nome}.png o trama-{nome}.png: saltato'); continue
        file = f"zone-{voce['file']}.png"
        peso = pannello_zone(trama(nome), zone_camicia(mappa(nome)), [int(v) for v in voce['riquadro']], os.path.join(U, file))
        t['colli'][nome]['zone'] = file
        print(f'{file} {peso // 1024} KB')


def primo_piano(nome, dettagli_lavoro, uscita):
    """I file di un primo piano. La trama è grande la metà della foto (come per la camicia intera), la maschera quanto lei."""
    U = os.path.join(uscita, 'opzioni')
    info = json.load(open(os.path.join(dettagli_lavoro, f'{nome}.json')))
    apri = lambda passata: cv2.imread(os.path.join(dettagli_lavoro, f'{nome}-{passata}.png'), cv2.IMREAD_UNCHANGED)
    luce, tr, mp = apri('luce'), apri('trama'), apri('mappa')
    assert luce.shape[:2] == tr.shape[:2] == mp.shape[:2], 'le tre passate devono avere la stessa grandezza'
    # (Blender arrotonda il bordo del riquadro: può uscire una riga in più. Si tiene la grandezza attesa, pari)
    r0 = info['riquadro']
    w, h = (r0[2] - r0[0]) * info['volte'], (r0[3] - r0[1]) * info['volte']
    assert luce.shape[0] >= h and luce.shape[1] >= w and h % 2 == 0 and w % 2 == 0, (luce.shape, w, h)
    # (le posizioni nel cartamodello: intorno al bottone la stoffa si stende in piano; il polsino, che è tondo, ha i
    # suoi pezzi resi continui quando lo si impacchetta)
    # (`vicino` di `piana` è in punti del primo piano a 24 volte il fotogramma: più fitto, cresce con lui)
    luce, tr, mp = luce[:h, :w], (piana(tr[:h, :w], vicino=30 * info['volte'] / 24) if nome == 'bottone' else tr[:h, :w]), mp[:h, :w]
    cv2.imwrite(os.path.join(U, f'primo-{nome}.webp'), luce[..., :3], [cv2.IMWRITE_WEBP_QUALITY, 90])
    # (trame.py lavora su un fotogramma: qui il «fotogramma» è il riquadro del primo piano, a metà grandezza)
    larga, alta = T.LARGA, T.ALTA
    T.LARGA, T.ALTA = w // 2, h // 2
    try:
        r = [0, 0, w // 2, h // 2]
        rgb = colori(mp)
        z = np.zeros((h, w), np.uint8)
        voce = {'foto': f'primo-{nome}.webp', 'trama': f'primo-{nome}-trama.png', 'maschera': f'primo-{nome}-maschera.png',
                'riquadro': info['riquadro'], 'volte': info['volte']}
        if nome == 'polsino':
            # il fuori del polsino ha il tessuto dei polsini (rosso), il suo interno risvoltato il tessuto dell'interno (verde)
            z[dove(rgb, 'polsino_a', 'polsino_b')] = 1
            z[dove(rgb, 'risvolto')] = 2
        else:
            z[dove(rgb, 'cannoncino', 'asola', 'filo')] = 1          # asola e filo stanno sul fintone
            z2 = np.zeros((h, w), np.uint8)
            z2[dove(rgb, 'asola')] = 1
            z2[dove(rgb, 'filo')] = 2
            pannello_zone(tr, z2, r, os.path.join(U, f'primo-{nome}-zone.png'))
            voce['zone'] = f'primo-{nome}-zone.png'
            voce['centro'] = info['bottoni'][info.get('quale', 2)]
        if nome == 'polsino':
            a = impacchetta_continua(tr, cv2.medianBlur(z, 5), os.path.join(U, voce['trama']), info['volte'])
        else:
            a = T.impacchetta(tr, r, os.path.join(U, voce['trama']))
        b = T.maschera(tr, z, r, os.path.join(U, voce['maschera']))
    finally:
        T.LARGA, T.ALTA = larga, alta
    print(f"primo-{nome}: foto {os.path.getsize(os.path.join(U, voce['foto'])) // 1024} KB, trama {a // 1024} KB, maschera {b // 1024} KB")
    return voce


def piana(tr, salto=0.004, vicino=30):
    """La trama del primo piano del bottone con ogni pezzo di stoffa steso in piano. Lì si guardano sei centimetri di
    camicia: ogni pezzo è un foglio quasi piatto, e la sua posizione nel cartamodello è una retta. Le pieghine del
    modello, la fossetta sotto il bottone e i punti in cui lo strato di sotto spunta da quello di sopra facevano
    ondeggiare le righe del tessuto e lasciavano un alone intorno al bottone (le pieghe le dà la luce, che resta
    quella calcolata): i pezzetti e i punti incerti prendono la posizione che dà il pezzo grande accanto."""
    f = tr.astype(np.float32) / 65535
    h, w = f.shape[:2]
    stoffa = f[..., 0] > 0.9
    confine = np.zeros(stoffa.shape, bool)
    for asse in (0, 1):
        s = (np.abs(np.diff(f[..., 1], axis=asse)) + np.abs(np.diff(f[..., 2], axis=asse))) > salto
        if asse == 0:
            confine[1:] |= s; confine[:-1] |= s
        else:
            confine[:, 1:] |= s; confine[:, :-1] |= s
    n, etichette, misure, _ = cv2.connectedComponentsWithStats((stoffa & ~confine).astype(np.uint8), connectivity=4)
    grandi = [k for k in range(1, n) if misure[k][cv2.CC_STAT_AREA] >= 0.004 * h * w]
    if not grandi:
        return tr
    di_chi = np.zeros((h, w), np.int32)
    for k in grandi:
        di_chi[etichette == k] = k
    # i punti di stoffa che non stanno in un pezzo grande: del pezzo grande più vicino, se è a pochi punti
    lontano, quale = cv2.distanceTransformWithLabels((di_chi == 0).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    ys, xs = np.nonzero(di_chi)
    del_punto = np.zeros(quale.max() + 1, np.int32); del_punto[quale[ys, xs]] = di_chi[ys, xs]
    accanto = np.where(stoffa & (di_chi == 0) & (lontano <= vicino), del_punto[quale], 0)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    esce = f.copy()
    for k in grandi:
        suo = di_chi == k
        py, px = np.nonzero(suo)
        passo = max(1, len(py) // 40000)
        A = np.stack([px[::passo], py[::passo], np.ones(len(py[::passo]))], 1).astype(np.float64)
        tutti = suo | (accanto == k)
        for c in (1, 2):
            coef, *_ = np.linalg.lstsq(A, f[py[::passo], px[::passo], c].astype(np.float64), rcond=None)
            esce[..., c][tutti] = (coef[0] * xx + coef[1] * yy + coef[2]).astype(np.float32)[tutti]
    return np.clip(esce * 65535 + 0.5, 0, 65535).astype(np.uint16)


def _piu_vicino(sorgenti):
    """Per ogni punto: quanto dista il punto più vicino di `sorgenti`, e quale è (riga e colonna)."""
    d, q = cv2.distanceTransformWithLabels((~sorgenti).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    ys, xs = np.nonzero(sorgenti)
    indice = np.zeros(q.max() + 1, np.int64); indice[q[ys, xs]] = np.arange(len(ys))
    k = indice[q]
    return d, ys[k], xs[k]


SALTO = 0.004                   # due punti vicini (a grandezza ottupla) più lontani di così nel cartamodello: lì c'è una cucitura
STRETTO = 10.0                  # un pezzo è «grande» se da qualche parte è largo almeno il doppio (tre millimetri di camicia)
FUORI = 12.0                    # di quanti punti la trama prosegue oltre la sagoma (la maschera lì vuole una posizione)
LONTANO = 48.0                  # un punto incerto prende il pezzo grande più vicino solo entro questa distanza


def continua(tr, classi, volte=8, liscio=11.0, oltre=2):
    """La trama di una vista da vicino con ogni pezzo di stoffa continuo fino al suo bordo, e oltre.

    Sulla camicia intera, lungo cuciture e contorni, la posizione nel cartamodello è presa così com'è dal punto buono
    più vicino (`impacchetta` in trame.py): a grandezza naturale non si vede, ingrandita dieci volte le righe del
    tessuto fanno una scaletta lungo ogni bordo (proprietario, 2026-12-03: «con lo zoom si vede chiaramente un errore
    sui bordi»). Qui invece:
      - i pezzi sono le zone in cui la posizione cambia senza salti; quelli stretti (i risvolti delle cuciture, la
        stoffa vista di taglio sul contorno: lì le posizioni calcolate ballano) e i punti a cavallo di una cucitura
        non hanno una posizione loro: sono del pezzo grande più vicino che sta sulla stessa parte della camicia
        (`classi`: polsino, taschino, fintone…), come su una camicia vera, dove la stoffa del pezzo gira e prosegue;
      - dentro ogni pezzo grande la posizione è una retta adattata ai punti intorno (i punti sul suo orlo contano
        meno), e quella stessa retta prosegue nei punti che gli sono stati dati e oltre la sagoma: le righe arrivano
        dritte al bordo, con la loro pendenza.
    `tr`: la trama calcolata (16 bit, un campione per punto); `classi`: un numero per parte della camicia, grande
    quanto lei; `oltre`: di quanti punti il campo di ogni pezzo prosegue fuori da lui. Restituisce U, V (dove sta
    ogni punto), l'etichetta del suo pezzo (0 niente, -1 un punto rimasto com'era) e, per ogni pezzo, il suo campo
    proseguito: {etichetta: (y0, x0, u, v)} con NaN dove non arriva."""
    k8 = volte / 8.0
    f = tr.astype(np.float64) / 65535
    h, w = f.shape[:2]
    stoffa = f[..., 0] > 0.9
    U, V = f[..., 2].copy(), f[..., 1].copy()
    confine = np.zeros((h, w), bool)
    for asse in (0, 1):
        s = (np.abs(np.diff(U, axis=asse)) + np.abs(np.diff(V, axis=asse))) > SALTO / k8
        if asse == 0:
            confine[1:] |= s; confine[:-1] |= s
        else:
            confine[:, 1:] |= s; confine[:, :-1] |= s
    dentro = stoffa & ~confine
    n, et, misure, _ = cv2.connectedComponentsWithStats(dentro.astype(np.uint8), connectivity=4)
    dal_bordo = cv2.distanceTransform(dentro.astype(np.uint8), cv2.DIST_L2, 5)
    spesso = np.zeros(n); np.maximum.at(spesso, et.ravel(), dal_bordo.ravel())
    grandi = [k for k in range(1, n) if misure[k][cv2.CC_STAT_AREA] >= 400 * k8 * k8 and spesso[k] >= STRETTO * k8]
    vuoto = lambda: (U, V, np.where(stoffa, -1, 0).astype(np.int32), {})
    if not grandi:
        return vuoto()
    lut = np.zeros(n, np.int32); lut[grandi] = grandi
    G = lut[et]
    # oltre la sagoma: una fascia in cui la posizione prosegue; la sua parte della camicia è quella del punto di stoffa più vicino
    if stoffa.all():
        banda = np.zeros((h, w), bool)
    else:
        d, sy, sx = _piu_vicino(stoffa)
        banda = (~stoffa) & (d <= FUORI * k8)
        classi = np.where(banda, classi[sy, sx], classi)
    valido = stoffa | banda
    # i punti senza un pezzo loro: del pezzo grande più vicino sulla stessa parte della camicia
    L = G.copy()
    da_dare = valido & (G == 0)
    for c in np.unique(classi[da_dare]):
        sorgenti = (G > 0) & (classi == c)
        if not sorgenti.any():
            continue
        d, sy, sx = _piu_vicino(sorgenti)
        m = da_dare & (classi == c) & (d <= LONTANO * k8)
        L[m] = G[sy[m], sx[m]]; da_dare &= ~m
    if da_dare.any():
        d, sy, sx = _piu_vicino(G > 0)
        m = da_dare & (d <= LONTANO * k8)
        L[m] = G[sy[m], sx[m]]; da_dare &= ~m
    L[da_dare] = -1
    if (da_dare & banda).any():                       # (lontano da tutto: la posizione del punto di stoffa più vicino)
        d, sy, sx = _piu_vicino(stoffa)
        m = da_dare & banda
        U[m] = U[sy[m], sx[m]]; V[m] = V[sy[m], sx[m]]
    campi = {}
    nucleo = np.ones((2 * oltre + 1, 2 * oltre + 1), np.uint8)
    for k in grandi:
        suo = G == k
        dominio = cv2.dilate((L == k).astype(np.uint8), nucleo) > 0
        ys, xs = np.nonzero(dominio)
        y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        peso_k = np.clip((cv2.distanceTransform(suo.astype(np.uint8), cv2.DIST_L2, 5) - 1) / 3, 0.02, 1) * suo
        uk = np.full((y1 - y0, x1 - x0), np.nan); vk = uk.copy()
        manca = dominio[y0:y1, x0:x1].copy()
        for s in (liscio * k8, 2 * liscio * k8, 4 * liscio * k8, 8 * liscio * k8):
            if not manca.any():
                break
            # (si lavora nel riquadro dei punti che mancano, allargato di tre volte la sfocatura)
            my, mx = np.nonzero(manca)
            m = int(3 * s) + 2
            a0, a1 = max(0, y0 + my.min() - m), min(h, y0 + my.max() + 1 + m)
            b0, b1 = max(0, x0 + mx.min() - m), min(w, x0 + mx.max() + 1 + m)
            p = peso_k[a0:a1, b0:b1]
            if not p.any():
                continue
            yy, xx = np.mgrid[a0:a1, b0:b1].astype(np.float64)
            yy -= a0; xx -= b0
            sfoca = lambda im: cv2.GaussianBlur(im, (0, 0), s, borderType=cv2.BORDER_CONSTANT)
            m0 = sfoca(p)
            c = np.maximum(m0, 1e-9)
            xm, ym = sfoca(p * xx) / c, sfoca(p * yy) / c
            # (un filo di rigidità: dove i punti stanno quasi in fila la pendenza di traverso non si inventa)
            cxx = sfoca(p * xx * xx) / c - xm * xm + 0.02 * s * s
            cyy = sfoca(p * yy * yy) / c - ym * ym + 0.02 * s * s
            cxy = sfoca(p * xx * yy) / c - xm * ym
            det = cxx * cyy - cxy * cxy
            qui = np.zeros(manca.shape, bool)
            qui_y0, qui_x0 = a0 - y0, b0 - x0             # dove sta il riquadro di lavoro in quello del pezzo
            ry = slice(max(0, qui_y0), min(manca.shape[0], qui_y0 + (a1 - a0)))
            rx = slice(max(0, qui_x0), min(manca.shape[1], qui_x0 + (b1 - b0)))
            ly = slice(ry.start - qui_y0, ry.stop - qui_y0); lx = slice(rx.start - qui_x0, rx.stop - qui_x0)
            qui[ry, rx] = manca[ry, rx] & (m0[ly, lx] > 0.02)
            if not qui.any():
                continue
            for dati, esce in ((U, uk), (V, vk)):
                fm = sfoca(p * dati[a0:a1, b0:b1]) / c
                cfx = sfoca(p * dati[a0:a1, b0:b1] * xx) / c - fm * xm
                cfy = sfoca(p * dati[a0:a1, b0:b1] * yy) / c - fm * ym
                gx, gy = (cyy * cfx - cxy * cfy) / det, (cxx * cfy - cxy * cfx) / det
                val = fm + gx * (xx - xm) + gy * (yy - ym)
                tutto = np.full(manca.shape, np.nan); tutto[ry, rx] = val[ly, lx]
                esce[qui] = tutto[qui]
            manca &= ~qui
        if manca.any():                                # (troppo lontano da tutto il pezzo: la posizione del suo punto più vicino)
            d, sy, sx = _piu_vicino(suo)
            my, mx = np.nonzero(manca)
            uk[my, mx] = U[sy[my + y0, mx + x0], sx[my + y0, mx + x0]]; vk[my, mx] = V[sy[my + y0, mx + x0], sx[my + y0, mx + x0]]
        campi[int(k)] = (int(y0), int(x0), uk, vk)
        qui = (L == k)[y0:y1, x0:x1]
        U[y0:y1, x0:x1][qui] = uk[qui]; V[y0:y1, x0:x1][qui] = vk[qui]
    return np.clip(U, 0, 1), np.clip(V, 0, 1), L, campi


def impacchettata(tr, classi, volte=8, liscio=11.0, passo=2):
    """La trama di una vista da vicino, `passo` volte più piccola di quella calcolata e nel formato di `impacchetta`
    (trame.py), con i pezzi resi continui da `continua`. Ogni punto scritto ne copre passo × passo di quelli
    calcolati: è del pezzo che ne ha di più, e la sua posizione è quella del campo di quel pezzo al centro (anche se
    qualcuno dei suoi punti è già dell'altro pezzo: il campo prosegue). Nel blu 255 dappertutto: sono tutte posizioni
    vere. Restituisce l'immagine (rosso, verde, blu), larga il doppio: i due pannelli affiancati."""
    U, V, L, campi = continua(tr, classi, volte, liscio, max(2, passo))
    h, w = L.shape[0] // passo * passo, L.shape[1] // passo * passo
    blocco = lambda a: np.stack([a[dy:h:passo, dx:w:passo] for dy in range(passo) for dx in range(passo)], -1)
    Lq = blocco(L)
    # il pezzo che ha più punti nel blocco (alla pari, un pezzo vero prima di un punto rimasto com'era)
    voti = ((Lq[..., :, None] == Lq[..., None, :]) & (Lq[..., None, :] != 0)).sum(-1) + (Lq > 0) * 0.5
    voti = np.where(Lq == 0, -1.0, voti)
    scelto = np.take_along_axis(Lq, np.argmax(voti, -1)[..., None], -1)[..., 0]
    pieno = scelto != 0
    u = np.zeros(scelto.shape); v = np.zeros(scelto.shape)
    resto = scelto == -1
    # (la media del blocco si fa su tutta l'immagine, e fuori dal pezzo è una media di niente: l'avviso non serve)
    with warnings.catch_warnings():
        warnings.simplefilter('ignore', RuntimeWarning)
        if resto.any():
            u[resto] = np.nanmean(np.where(Lq == -1, blocco(U), np.nan), -1)[resto]
            v[resto] = np.nanmean(np.where(Lq == -1, blocco(V), np.nan), -1)[resto]
        for k, (y0, x0, uk, vk) in campi.items():
            suo = scelto == k
            if not suo.any():
                continue
            for campo, esce in ((uk, u), (vk, v)):
                intero = np.full(L.shape, np.nan); intero[y0:y0 + campo.shape[0], x0:x0 + campo.shape[1]] = campo
                esce[suo] = np.nanmean(blocco(intero), -1)[suo]
    assert not (np.isnan(u[pieno]).any() or np.isnan(v[pieno]).any()), 'un punto della trama è rimasto senza posizione'
    u16 = np.clip(np.round(np.nan_to_num(u) * 65535), 0, 65535).astype(np.int64)
    v16 = np.clip(np.round(np.nan_to_num(v) * 65535), 0, 65535).astype(np.int64)
    hh, ww = scelto.shape
    rgb = np.zeros((hh, ww * 2, 3), np.uint8)
    rgb[:, :ww, 0] = np.where(pieno, u16 >> 8, 0); rgb[:, :ww, 1] = np.where(pieno, u16 & 255, 0)
    rgb[:, :ww, 2] = np.where(scelto > 0, 255, np.where(pieno, 200, 0))
    rgb[:, ww:, 0] = np.where(pieno, v16 >> 8, 0); rgb[:, ww:, 1] = np.where(pieno, v16 & 255, 0)
    return rgb


def impacchetta_continua(tr, classi, uscita, volte=8, liscio=11.0):
    """Scrive la trama di una vista da vicino, grande la metà di quella calcolata (`impacchettata`)."""
    cv2.imwrite(uscita, impacchettata(tr, classi, volte, liscio)[..., ::-1], [cv2.IMWRITE_PNG_COMPRESSION, 9])
    return os.path.getsize(uscita)


# Il polsino che si apre e si risvolta, a fotogrammi. Stanno tutti in pochi file: la foto bianca a fogli di sedici, e
# trama e maschera in un foglio solo ciascuna, fotogramma per fotogramma in una griglia (dentro ogni pannello: i due
# pannelli restano affiancati). Ogni casella ha intorno un bordo che ripete il suo orlo: chi tinge guarda anche i punti
# accanto, e lì non deve trovare il fotogramma vicino. La trama è grande un quarto del fotogramma (si guarda mentre si
# muove, e i suoi pezzi sono continui: il browser la prosegue), la maschera la metà: così il suo foglio, che è largo
# il doppio, sta nei 4096 punti che ogni scheda grafica accetta.
FILM = {'colonne': 6, 'bordo': 2, 'passo': 4, 'per_foglio': 16, 'colonne_foto': 4, 'qualita': 82}


def film(nome, dettagli_lavoro, uscita):
    """I file del film di un primo piano (`dettagli.py polsino-film`): film-<nome>-<k>.webp, -trama.png, -maschera.png."""
    U = os.path.join(uscita, 'opzioni')
    info = json.load(open(os.path.join(dettagli_lavoro, f'film-{nome}.json')))
    n, r0, volte = len(info['quanti']), info['riquadro'], info['volte']
    w, h = (r0[2] - r0[0]) * volte, (r0[3] - r0[1]) * volte
    passo, b, col = FILM['passo'], FILM['bordo'], FILM['colonne']
    assert w % passo == 0 and h % passo == 0, (w, h)
    cw, ch = w // passo, h // passo
    righe = -(-n // col)
    assert 4 * col * (cw + 2 * b) <= 4096 and 2 * righe * (ch + 2 * b) <= 4096, 'il foglio della maschera non sta in 4096 punti'
    trama = np.zeros((righe * (ch + 2 * b), 2 * col * (cw + 2 * b), 3), np.uint8)
    masch = np.zeros((2 * trama.shape[0], 2 * trama.shape[1], 3), np.uint8)
    per, cf = FILM['per_foglio'], FILM['colonne_foto']
    fogli = [np.zeros((-(-min(per, n - k) // cf) * h, cf * w, 3), np.uint8) for k in range(0, n, per)]

    def giusta(im):
        # (Blender arrotonda il bordo del riquadro: può uscire una riga in più, o una in meno, che si ripete)
        assert im.shape[0] >= h - 2 and im.shape[1] >= w - 2, (im.shape, w, h)
        im = cv2.copyMakeBorder(im, 0, max(0, h - im.shape[0]), 0, max(0, w - im.shape[1]), cv2.BORDER_REPLICATE)
        return im[:h, :w]

    larga, alta = T.LARGA, T.ALTA
    T.LARGA, T.ALTA = w // 2, h // 2
    provvisorio = os.path.join(U, f'film-{nome}-in-corso.png')
    try:
        for i in range(n):
            apri = lambda passata: giusta(cv2.imread(os.path.join(dettagli_lavoro, f'film-{nome}-{i:02d}-{passata}.png'), cv2.IMREAD_UNCHANGED))
            luce, tr, mp = apri('luce'), apri('trama'), apri('mappa')
            rgb = colori(mp)
            z = np.zeros((h, w), np.uint8)
            z[dove(rgb, 'polsino_a', 'polsino_b')] = 1           # il fuori del polsino: il tessuto dei polsini
            z[dove(rgb, 'risvolto')] = 2                         # il suo interno: il tessuto dell'interno
            cella = impacchettata(tr, cv2.medianBlur(z, 3), volte, passo=passo)
            T.maschera(tr, z, [0, 0, w // 2, h // 2], provvisorio)
            m = cv2.imread(provvisorio)[..., ::-1]
            r, c = divmod(i, col)
            for pannello in (0, 1):
                pezzo = np.pad(cella[:, pannello * cw:(pannello + 1) * cw], ((b, b), (b, b), (0, 0)), mode='edge')
                x, y = (pannello * col + c) * (cw + 2 * b), r * (ch + 2 * b)
                trama[y:y + ch + 2 * b, x:x + cw + 2 * b] = pezzo
                meta = cv2.resize(np.ascontiguousarray(m[:, pannello * w:(pannello + 1) * w]), (2 * cw, 2 * ch), interpolation=cv2.INTER_AREA)
                masch[2 * y:2 * (y + ch + 2 * b), 2 * x:2 * (x + cw + 2 * b)] = np.pad(meta, ((2 * b, 2 * b), (2 * b, 2 * b), (0, 0)), mode='edge')
            fr, fc = divmod(i % per, cf)
            fogli[i // per][fr * h:(fr + 1) * h, fc * w:(fc + 1) * w] = luce[..., :3]
    finally:
        T.LARGA, T.ALTA = larga, alta
        if os.path.exists(provvisorio):
            os.remove(provvisorio)
    # (i file di prima: se i fogli sono meno, quelli in più non devono restare)
    for f in os.listdir(U):
        if f.startswith(f'film-{nome}-') and (f.endswith('.webp') or f.endswith('.png')):
            os.remove(os.path.join(U, f))
    voce = {'foto': [], 'per_foglio': per, 'colonne_foto': cf, 'larga': w, 'alta': h, 'n': n,
            'trama': f'film-{nome}-trama.png', 'maschera': f'film-{nome}-maschera.png', 'colonne': col, 'cella': [cw, ch], 'bordo': b}
    peso = 0
    for k, foglio in enumerate(fogli):
        voce['foto'].append(f'film-{nome}-{k}.webp')
        cv2.imwrite(os.path.join(U, voce['foto'][-1]), foglio, [cv2.IMWRITE_WEBP_QUALITY, FILM['qualita']])
        peso += os.path.getsize(os.path.join(U, voce['foto'][-1]))
    cv2.imwrite(os.path.join(U, voce['trama']), trama[..., ::-1], [cv2.IMWRITE_PNG_COMPRESSION, 9])
    cv2.imwrite(os.path.join(U, voce['maschera']), masch[..., ::-1], [cv2.IMWRITE_PNG_COMPRESSION, 9])
    a, bb = os.path.getsize(os.path.join(U, voce['trama'])), os.path.getsize(os.path.join(U, voce['maschera']))
    print(f"film-{nome}: {n} fotogrammi, foto {peso // 1024} KB in {len(fogli)} fogli, trama {a // 1024} KB ({trama.shape[1]}x{trama.shape[0]}), "
          f"maschera {bb // 1024} KB ({masch.shape[1]}x{masch.shape[0]}): {(peso + a + bb) // 1024} KB in tutto")
    return voce


def finestra(chi, dettagli_lavoro, uscita):
    """I file di una finestra della camicia intera (`dettagli.py finestre`): trama, maschera e zone in più."""
    U = os.path.join(uscita, 'opzioni')
    info = json.load(open(os.path.join(dettagli_lavoro, f'finestra-{chi}.json')))
    apri = lambda passata: cv2.imread(os.path.join(dettagli_lavoro, f'finestra-{chi}-{passata}.png'), cv2.IMREAD_UNCHANGED)
    tr, mp = apri('trama'), apri('mappa')
    r0, volte = info['riquadro'], info['volte']
    w, h = (r0[2] - r0[0]) * volte, (r0[3] - r0[1]) * volte
    # (Blender arrotonda il bordo del riquadro: può uscire una riga in più, o una in meno, che si ripete)
    def giusta(im):
        assert im.shape[0] >= h - 2 and im.shape[1] >= w - 2 and h % 2 == 0 and w % 2 == 0, (im.shape, w, h)
        im = cv2.copyMakeBorder(im, 0, max(0, h - im.shape[0]), 0, max(0, w - im.shape[1]), cv2.BORDER_REPLICATE)
        return im[:h, :w]
    tr, mp = giusta(tr), giusta(mp)
    nome = 'finestra-' + chi.replace('_', '-')
    voce = {'trama': f'{nome}-trama.png', 'maschera': f'{nome}-maschera.png', 'riquadro': r0, 'volte': volte}
    larga, alta = T.LARGA, T.ALTA
    T.LARGA, T.ALTA = w // 2, h // 2
    try:
        r = [0, 0, w // 2, h // 2]
        z, z2 = T.zone(mp), zone_camicia(mp, info['dove'] == 'collo')
        # (le parti della camicia: polsini, taschino, fintone, interno del collo. Un punto incerto resta sulla sua)
        a = impacchetta_continua(tr, cv2.medianBlur(z, 5) + 3 * cv2.medianBlur(z2, 5), os.path.join(U, voce['trama']), volte)
        b = T.maschera(tr, z, r, os.path.join(U, voce['maschera']))
        c = 0
        if z2.any():
            voce['zone'] = f'{nome}-zone.png'
            c = pannello_zone(tr, z2, r, os.path.join(U, voce['zone']))
    finally:
        T.LARGA, T.ALTA = larga, alta
    print(f"{nome}: trama {a // 1024} KB, maschera {b // 1024} KB, zone {c // 1024} KB")
    return voce


def segni(colli_lavoro, uscita, asola_mm):
    """In opzioni.json: i bottoni del davanti (centri, in punti del fotogramma) e l'asola come si vede sotto ogni
    bottone (in punti del fotogramma dal centro del bottone), per i segni piccoli sulla camicia intera."""
    file = os.path.join(uscita, 'opzioni', 'opzioni.json')
    o = json.load(open(file))
    punti = json.load(open(os.path.join(colli_lavoro, 'punti-italiano.json')))
    metro = punti['al_metro']
    davanti = [b for b in punti['bottoni'] if abs(b[0] - punti['bottoni'][0][0]) < 20]
    o['bottoni'] = {'centri': [[round(b[0], 1), round(b[1], 1)] for b in davanti], 'raggio': round(metro * 0.0053, 2), 'fori': round(metro * 0.0011, 2)}
    A = asola_mm
    mm = metro / 1000
    # (dal bordo del bottone, che ha 5,3 mm di raggio, fino alla travetta in fondo; largo quanto i due cordoni)
    o['asola'] = {'da': round(5.2 * mm, 2), 'a': round((A['lunga'] - A['cima'] + A['travetta']) * mm, 2), 'mezza': round((A['taglio'] / 2 + A['cordone']) * mm, 2)}
    with open(file, 'w') as f:
        json.dump(o, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    print('opzioni.json: bottoni', o['bottoni'], 'asola', o['asola'])


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('colli_lavoro'); ap.add_argument('dettagli_lavoro'); ap.add_argument('uscita')
    ap.add_argument('--solo', default='zone,polsino,bottone,finestre,film')
    a = ap.parse_args()
    quali = [x for x in a.solo.split(',') if x]
    file = os.path.join(a.uscita, 'opzioni', 'trame.json')
    t = json.load(open(file))
    if 'zone' in quali:
        camicia_intera(a.colli_lavoro, a.dettagli_lavoro, a.uscita, t)
    t.setdefault('primi', {})
    for nome in ('polsino', 'bottone'):
        if nome in quali:
            suo_film = t['primi'].get(nome, {}).get('film')
            t['primi'][nome] = primo_piano(nome, a.dettagli_lavoro, a.uscita)
            if suo_film:
                t['primi'][nome]['film'] = suo_film
    if 'film' in quali and os.path.exists(os.path.join(a.dettagli_lavoro, 'film-polsino.json')):
        t['primi']['polsino']['film'] = film('polsino', a.dettagli_lavoro, a.uscita)
    if 'finestre' in quali:
        t['finestre'] = {}
        for f in sorted(os.listdir(a.dettagli_lavoro)):
            if f.startswith('finestra-') and f.endswith('.json'):
                chi = f[len('finestra-'):-len('.json')]
                t['finestre'][chi] = finestra(chi, a.dettagli_lavoro, a.uscita)
    if 'bottone' in quali:
        segni(a.colli_lavoro, a.uscita, json.load(open(os.path.join(a.dettagli_lavoro, 'bottone.json')))['asola'])
    # i primi piani anche in opzioni.json (la foto e il suo riquadro: servono anche dove la scheda grafica non c'è)
    fo = os.path.join(a.uscita, 'opzioni', 'opzioni.json')
    o = json.load(open(fo))
    o['primi'] = {n: {k: v[k] for k in ('foto', 'riquadro', 'volte', 'centro') if k in v} for n, v in t['primi'].items()}
    # (del film, ciò che serve a mostrarlo bianco: i fogli della foto e come sono fatti)
    for n, v in t['primi'].items():
        if v.get('film'):
            o['primi'][n]['film'] = {k: v['film'][k] for k in ('foto', 'per_foglio', 'colonne_foto', 'larga', 'alta', 'n')}
    # (e il riquadro di ogni finestra: lo zoom ci deve stare dentro)
    o['finestre'] = {n: v['riquadro'] for n, v in t.get('finestre', {}).items()}
    with open(fo, 'w') as f:
        json.dump(o, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    # la versione: cambia quando cambia uno qualunque dei file (come in trame.py, più le foto dei primi piani)
    impronta = hashlib.sha256()
    for cartella, fine in (('opzioni', '.png'), ('stoffe', '.webp')):
        for f in sorted(os.listdir(os.path.join(a.uscita, cartella))):
            if f.endswith(fine):
                impronta.update(f.encode()); impronta.update(open(os.path.join(a.uscita, cartella, f), 'rb').read())
    for f in sorted(os.listdir(os.path.join(a.uscita, 'opzioni'))):
        if (f.startswith('primo-') or f.startswith('film-')) and f.endswith('.webp'):
            impronta.update(f.encode()); impronta.update(open(os.path.join(a.uscita, 'opzioni', f), 'rb').read())
    t['versione'] = impronta.hexdigest()[:10]
    with open(file, 'w') as f:
        f.write(json.dumps(t, ensure_ascii=False, separators=(',', ':'), default=lambda v: v.item()) + '\n')


if __name__ == '__main__':
    main()
