"""Un'immagine sola della camicia sul tavolo, per guardarla prima dei calcoli lunghi.

    <venv>/bin/python camicia/tavolo/prova.py <file .blend comprato> <uscita.png> [--dietro | --giro 0.5 | --t 0.4 ...]
        [--larga 900 --alta 500 --campioni 16]

Con più valori di `--t` (i momenti del film, da 0 a 1) o di `--giro` scrive un'immagine per valore: <uscita>-040.png.
"""
import argparse
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tavolo  # noqa: E402  (importa bpy)
import bpy  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument('blend'); ap.add_argument('uscita'); ap.add_argument('--dietro', action='store_true')
ap.add_argument('--t', type=float, nargs='*'); ap.add_argument('--giro', type=float, nargs='*')
ap.add_argument('--larga', type=int, default=900); ap.add_argument('--alta', type=int, default=500); ap.add_argument('--campioni', type=int, default=16)
a = ap.parse_args()
pezzi = tavolo.costruisci(a.blend, a.larga, a.alta, a.campioni)
sc = bpy.context.scene
base = os.path.splitext(os.path.abspath(a.uscita))[0]
lavori = [('t', x) for x in (a.t or [])] + [('giro', x) for x in (a.giro or [])] or [('ferma', None)]
for cosa, x in lavori:
    if cosa == 't':
        tavolo.momento(pezzi, x)
    elif cosa == 'giro':
        tavolo.a_tavola(pezzi, giro=x)
    else:
        tavolo.a_tavola(pezzi, a.dietro)
    sc.render.filepath = base + ('' if x is None else '-%s%03d' % (cosa[0], round(x * 100))) + '.png'
    t = time.time()
    bpy.ops.render.render(write_still=True)
    print('calcolata in', round(time.time() - t), 'secondi →', sc.render.filepath, flush=True)
