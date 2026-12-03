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
    # (le posizioni nel cartamodello: lisciate nel polsino, che è tondo; stese in piano intorno al bottone)
    luce, tr, mp = luce[:h, :w], (piana(tr[:h, :w]) if nome == 'bottone' else liscia(tr[:h, :w], sigma=5.0 * info['volte'] / 8)), mp[:h, :w]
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
        a = T.impacchetta(tr, r, os.path.join(U, voce['trama']))
        b = T.maschera(tr, z, r, os.path.join(U, voce['maschera']))
    finally:
        T.LARGA, T.ALTA = larga, alta
    print(f"primo-{nome}: foto {os.path.getsize(os.path.join(U, voce['foto'])) // 1024} KB, trama {a // 1024} KB, maschera {b // 1024} KB")
    return voce


def liscia(tr, sigma=5.0, salto=0.004):
    """La trama di una finestra (16 bit, grandezza ottupla) con le posizioni lisciate dentro ogni pezzo. Dove la stoffa
    si vede quasi di taglio (la schiena guardata da dentro il collo) le facce del modello fanno ballare la posizione
    da una riga alla successiva, e le righe del tessuto, ingrandite, vengono seghettate. Si fa la media con i vicini
    dello stesso pezzo (mai a cavallo di una cucitura, dove la posizione salta), e solo lontano dal suo bordo."""
    f = tr.astype(np.float32) / 65535
    stoffa = f[..., 0] > 0.9
    confine = np.zeros(stoffa.shape, bool)
    for asse in (0, 1):
        d = np.abs(np.diff(f[..., 1], axis=asse)) + np.abs(np.diff(f[..., 2], axis=asse))
        s = d > salto
        if asse == 0:
            confine[1:] |= s; confine[:-1] |= s
        else:
            confine[:, 1:] |= s; confine[:, :-1] |= s
    dentro = stoffa & ~confine
    n, etichette, misure, _ = cv2.connectedComponentsWithStats(dentro.astype(np.uint8), connectivity=4)
    dal_bordo = cv2.distanceTransform(dentro.astype(np.uint8), cv2.DIST_L2, 5)
    quanto = np.clip((dal_bordo - sigma) / sigma, 0, 1)
    esce = f.copy()
    m = int(3 * sigma) + 1
    for k in range(1, n):
        x, y, w, h, area = misure[k]
        if area < 400:
            continue
        ys, xs = slice(max(0, y - m), y + h + m), slice(max(0, x - m), x + w + m)
        suo = (etichette[ys, xs] == k).astype(np.float32)
        peso = np.maximum(cv2.GaussianBlur(suo, (0, 0), sigma), 1e-6)
        for c in (1, 2):
            liscio = cv2.GaussianBlur(f[ys, xs, c] * suo, (0, 0), sigma) / peso
            q = quanto[ys, xs] * suo
            esce[ys, xs, c] = esce[ys, xs, c] * (1 - q) + liscio * q
    return np.clip(esce * 65535 + 0.5, 0, 65535).astype(np.uint16)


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
    tr, mp = liscia(giusta(tr)), giusta(mp)
    nome = 'finestra-' + chi.replace('_', '-')
    voce = {'trama': f'{nome}-trama.png', 'maschera': f'{nome}-maschera.png', 'riquadro': r0, 'volte': volte}
    larga, alta = T.LARGA, T.ALTA
    T.LARGA, T.ALTA = w // 2, h // 2
    try:
        r = [0, 0, w // 2, h // 2]
        a = T.impacchetta(tr, r, os.path.join(U, voce['trama']))
        b = T.maschera(tr, T.zone(mp), r, os.path.join(U, voce['maschera']))
        z2 = zone_camicia(mp, info['dove'] == 'collo')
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
    ap.add_argument('--solo', default='zone,polsino,bottone,finestre')
    a = ap.parse_args()
    quali = [x for x in a.solo.split(',') if x]
    file = os.path.join(a.uscita, 'opzioni', 'trame.json')
    t = json.load(open(file))
    if 'zone' in quali:
        camicia_intera(a.colli_lavoro, a.dettagli_lavoro, a.uscita, t)
    t.setdefault('primi', {})
    for nome in ('polsino', 'bottone'):
        if nome in quali:
            t['primi'][nome] = primo_piano(nome, a.dettagli_lavoro, a.uscita)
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
        if f.startswith('primo-') and f.endswith('.webp'):
            impronta.update(f.encode()); impronta.update(open(os.path.join(a.uscita, 'opzioni', f), 'rb').read())
    t['versione'] = impronta.hexdigest()[:10]
    with open(file, 'w') as f:
        f.write(json.dumps(t, ensure_ascii=False, separators=(',', ':'), default=lambda v: v.item()) + '\n')


if __name__ == '__main__':
    main()
