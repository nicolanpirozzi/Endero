"""La camicia stesa sul tavolo: le immagini ferme, i due film e le viste nitide per lo zoom.

Tutto esce dalla scena di `tavolo.py`. I comandi con Blender vogliono il suo Python (vedi CLAUDE.md, "Problemi già
incontrati"); `monta` basta python3 con numpy e Pillow, e ffmpeg.

    <venv>/bin/python camicia/tavolo/produci.py ferme  <file .blend comprato> <cartella> [--campioni 96] [--volte 1]
        davanti.png e dietro.png (1800 x 1000 per `volte`): la camicia stesa, davanti in su e dietro in su; e
        vuoto.png, il tavolo senza la camicia (il velo della guida). Per la versione definitiva: prima `--volte 2`,
        poi `--volte 1`, che allora calcola solo il tavolo vuoto (davanti.png e dietro.png li ricava `monta` da quelli
        a grandezza doppia).

    <venv>/bin/python camicia/tavolo/produci.py stendi <blend> <cartella> [--fotogrammi 66] [--campioni 32] [--larga 1800 --alta 1000]
        stendi/0000.png …: dalla camicia appesa (com'è nell'immagine ferma del configuratore) alla camicia stesa.

    <venv>/bin/python camicia/tavolo/produci.py giro   <blend> <cartella> [--fotogrammi 30] [--campioni 32] [--larga … --alta …]
        giro/0000.png …: la camicia si alza dal tavolo, si gira e si posa con il dietro in su.

    <venv>/bin/python camicia/tavolo/produci.py nitide <blend> <cartella> [--campioni 96] [--volte 4]
        davanti-4x.png e dietro-4x.png: solo il riquadro della camicia (RIQUADRO), a grandezza quadrupla, per lo zoom.

    python3 camicia/tavolo/produci.py monta <cartella> public/camicia/ferma.webp public/camicia/tavolo
        Le WebP delle due immagini ferme (anche per il telefono e a grandezza doppia, se c'è), stendi.mp4, giro.mp4 e
        ritorno.mp4 (il giro al contrario), le viste nitide e tavolo.json per la pagina. I film partono e arrivano
        identici alle immagini ferme: i primi fotogrammi di `stendi` si accordano con l'immagine appesa del sito, gli
        ultimi con davanti.png; il giro parte da davanti.png e arriva a dietro.png.

Ogni comando salta ciò che ha già fatto: se si interrompe, si rilancia (un comando in background dura al più due ore).
Per la prova da far vedere al proprietario: film a 900 x 500 con 16 campioni, ferme con 48, nitide `--volte 2`.
"""
import argparse
import json
import os
import subprocess
import sys
import time

QUI = os.path.dirname(os.path.abspath(__file__))
LARGA, ALTA = 1800, 1000
AL_SECONDO = 30
FOTOGRAMMI = {'stendi': 66, 'giro': 30}      # 2,2 secondi per stendere la camicia, uno per girarla
RIQUADRO = (311, 222, 1112, 938)             # x0, y0, x1, y1 nel fotogramma: le due sagome (davanti e dietro) con 40 punti di margine
TELEFONO = {'x': 336, 'largo': 750}          # la fascia verticale del telefono, come camicia/film/monta.py
ACCORDO = {'inizio': 6, 'fine': 8}           # in quanti fotogrammi il film si accorda con le immagini ferme
QUALITA_VIDEO = 20                           # crf di ffmpeg


def _scena(a, larga, alta):
    sys.path.insert(0, QUI)
    import tavolo
    import bpy
    pezzi = tavolo.costruisci(a.blend, larga, alta, a.campioni)
    return tavolo, bpy, pezzi


def _calcola(bpy, file):
    sc = bpy.context.scene
    provvisorio = file + '.parte.png'
    sc.render.filepath = provvisorio
    t = time.time()
    bpy.ops.render.render(write_still=True)
    os.replace(provvisorio, file)
    return time.time() - t


def ferme(a):
    os.makedirs(a.cartella, exist_ok=True)
    # (il tavolo vuoto serve solo a grandezza semplice: è il velo steso sopra la camicia durante lo zoom)
    # (e a grandezza semplice davanti e dietro non si calcolano se ci sono già a grandezza doppia: `monta` li ricava da lì)
    c_e = lambda n, coda: os.path.exists(os.path.join(a.cartella, n + coda + '.png'))     # noqa: E731
    da_fare = [(n, d) for n, d in (('davanti', False), ('dietro', True)) + ((('vuoto', False),) if a.volte == 1 else ())
               if not c_e(n, '' if a.volte == 1 else f'-{a.volte}x') and not (a.volte == 1 and n != 'vuoto' and c_e(n, '-2x'))]
    if not da_fare:
        print('ferme: già fatte'); return
    tavolo, bpy, pezzi = _scena(a, LARGA * a.volte, ALTA * a.volte)
    for nome, dietro in da_fare:
        tavolo.a_tavola(pezzi, dietro, vuoto=nome == 'vuoto')
        file = os.path.join(os.path.abspath(a.cartella), nome + ('' if a.volte == 1 else f'-{a.volte}x') + '.png')
        print(f'{os.path.basename(file)} in {_calcola(bpy, file):.0f} s', flush=True)


def film(a):
    cartella = os.path.join(os.path.abspath(a.cartella), a.comando)
    os.makedirs(cartella, exist_ok=True)
    n = a.fotogrammi or FOTOGRAMMI[a.comando]
    da_fare = [k for k in range(n) if not os.path.exists(os.path.join(cartella, f'{k:04d}.png'))]
    if not da_fare:
        print(a.comando + ': già fatto'); return
    tavolo, bpy, pezzi = _scena(a, a.larga, a.alta)
    for k in da_fare:
        t = k / (n - 1)
        if a.comando == 'stendi':
            tavolo.momento(pezzi, t)
        else:
            tavolo.a_tavola(pezzi, giro=t)
        print(f'{a.comando} {k:04d} in {_calcola(bpy, os.path.join(cartella, f"{k:04d}.png")):.0f} s', flush=True)


def nitide(a):
    os.makedirs(a.cartella, exist_ok=True)
    for nome, dietro in (('davanti', False), ('dietro', True)):
        file = os.path.join(os.path.abspath(a.cartella), f'{nome}-nitida-{a.volte}x.png')
        if os.path.exists(file):
            print(f'{file}: già fatto', flush=True); continue
        tavolo, bpy, pezzi = _scena(a, LARGA * a.volte, ALTA * a.volte)
        tavolo.a_tavola(pezzi, dietro)
        sc = bpy.context.scene
        x0, y0, x1, y1 = RIQUADRO
        sc.render.use_border = True; sc.render.use_crop_to_border = True
        sc.render.border_min_x, sc.render.border_max_x = x0 / LARGA, x1 / LARGA
        sc.render.border_min_y, sc.render.border_max_y = 1 - y1 / ALTA, 1 - y0 / ALTA     # in Blender y va in su
        print(f'{os.path.basename(file)} in {_calcola(bpy, file):.0f} s', flush=True)
        bpy.ops.wm.read_factory_settings(use_empty=True)


def monta(a):
    import numpy as np
    from PIL import Image
    lavoro, uscita = os.path.abspath(a.cartella), os.path.abspath(a.uscita)
    os.makedirs(uscita, exist_ok=True)
    apri = lambda f: np.asarray(Image.open(f).convert('RGB').resize((LARGA, ALTA), Image.LANCZOS), dtype=np.float32)     # noqa: E731
    file, x_tel, largo_tel = {}, TELEFONO['x'], TELEFONO['largo']
    ferme_ = {}
    for nome in ('davanti', 'dietro'):
        f = os.path.join(lavoro, nome + '.png')
        if not os.path.exists(f) and os.path.exists(os.path.join(lavoro, nome + '-2x.png')):
            # l'immagine semplice è quella a grandezza doppia rimpicciolita: la stessa, più pulita, e un calcolo in meno
            Image.open(os.path.join(lavoro, nome + '-2x.png')).resize((LARGA, ALTA), Image.LANCZOS).save(f, compress_level=3)
        if not os.path.exists(f):
            continue
        im = Image.open(f).convert('RGB')
        ferme_[nome] = np.asarray(im, dtype=np.float32)
        im.save(os.path.join(uscita, nome + '.webp'), quality=95, method=6)
        file[nome] = nome + '.webp'
        # la fascia verticale del telefono solo per il davanti: sul telefono la camicia non si gira sul palco (da
        # dietro la mostra il riquadro sopra il campo, che usa il fotogramma intero)
        stretta = nome == 'davanti'
        if stretta:
            im.crop((x_tel, 0, x_tel + largo_tel, ALTA)).save(os.path.join(uscita, nome + '-telefono.webp'), quality=95, method=6)
            file[nome + '-telefono'] = nome + '-telefono.webp'
        grande = os.path.join(lavoro, nome + '-2x.png')
        if os.path.exists(grande):
            g = Image.open(grande).convert('RGB')
            g.save(os.path.join(uscita, nome + '-2x.webp'), quality=90, method=6)
            file[nome + '-2x'] = nome + '-2x.webp'
            if stretta:
                g.crop((x_tel * 2, 0, (x_tel + largo_tel) * 2, ALTA * 2)).save(os.path.join(uscita, nome + '-telefono-2x.webp'), quality=90, method=6)
                file[nome + '-telefono-2x'] = nome + '-telefono-2x.webp'
    # il tavolo senza la camicia, solo intorno a lei: il velo che la guida stende sopra la camicia durante lo zoom
    vuoto = None
    if os.path.exists(os.path.join(lavoro, 'vuoto.png')):
        x0, y0, x1, y1 = max(0, RIQUADRO[0] - 30), max(0, RIQUADRO[1] - 30), min(LARGA, RIQUADRO[2] + 30), min(ALTA, RIQUADRO[3] + 30)
        Image.open(os.path.join(lavoro, 'vuoto.png')).convert('RGB').crop((x0, y0, x1, y1)).save(os.path.join(uscita, 'vuoto.webp'), quality=88, method=6)
        vuoto = {'file': 'vuoto.webp', 'riquadro': [x0, y0, x1, y1]}
    nitida = {}
    for nome in ('davanti', 'dietro'):
        sorgente = next((os.path.join(lavoro, f) for f in sorted(os.listdir(lavoro), reverse=True) if f.startswith(nome + '-nitida-') and f.endswith('x.png')), None)
        if sorgente:
            im = Image.open(sorgente).convert('RGB')
            im.save(os.path.join(uscita, nome + '-nitida.webp'), 'WEBP', quality=86, method=6)
            nitida[nome] = nome + '-nitida.webp'
            print(f'{nome}-nitida.webp: {im.size[0]} x {im.size[1]}, {os.path.getsize(os.path.join(uscita, nome + "-nitida.webp")) // 1024} KB')

    def video(nome, fotogrammi, parte, arriva, stretto=False):
        """`fotogrammi`: i file in ordine; `parte` e `arriva`: le immagini con cui il film si accorda ai due capi;
        `stretto`: anche la fascia verticale del telefono (solo il film della camicia che si stende: lì il giro non c'è)."""
        montati = os.path.join(lavoro, 'montati-' + nome); os.makedirs(montati, exist_ok=True)
        n = len(fotogrammi)
        primo, ultimo = apri(fotogrammi[0]), apri(fotogrammi[-1])
        for k, f in enumerate(fotogrammi):
            im = apri(f)
            p = max(0.0, 1 - k / ACCORDO['inizio']); u = max(0.0, 1 - (n - 1 - k) / ACCORDO['fine'])
            p, u = p * p * (3 - 2 * p), u * u * (3 - 2 * u)
            if parte is not None and p > 0:
                im = im + (parte - primo) * p
            if arriva is not None and u > 0:
                im = im + (arriva - ultimo) * u
            Image.fromarray(np.clip(im + 0.5, 0, 255).astype(np.uint8)).save(os.path.join(montati, f'{k:04d}.png'), compress_level=1)
        for suffisso, filtro in (('', None), ('-telefono', f'crop={largo_tel}:{ALTA}:{x_tel}:0'))[:2 if stretto else 1]:
            dest = os.path.join(uscita, nome + suffisso + '.mp4')
            comando = ['ffmpeg', '-y', '-loglevel', 'error', '-framerate', str(AL_SECONDO), '-i', os.path.join(montati, '%04d.png')]
            if filtro:
                comando += ['-vf', filtro]
            comando += ['-c:v', 'libx264', '-preset', 'veryslow', '-crf', str(QUALITA_VIDEO), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', dest]
            subprocess.run(comando, check=True)
            file[nome + suffisso] = nome + suffisso + '.mp4'
            print(f'{nome}{suffisso}.mp4: {n} fotogrammi, {os.path.getsize(dest) // 1024} KB')
        return n

    # il colore del legno in ombra al bordo destro dell'immagine: lì, sugli schermi larghi, il tavolo sfuma nella pagina
    ombra = None
    if 'davanti' in ferme_:
        r, g, b = (int(round(v)) for v in ferme_['davanti'][:, -90:].reshape(-1, 3).mean(axis=0))
        ombra = f'#{r:02x}{g:02x}{b:02x}'
    durate = {}
    lista = lambda c: [os.path.join(lavoro, c, f) for f in sorted(os.listdir(os.path.join(lavoro, c))) if f.endswith('.png') and 'parte' not in f] if os.path.isdir(os.path.join(lavoro, c)) else []     # noqa: E731
    stendi, giro = lista('stendi'), lista('giro')
    if len(stendi) >= 2:
        appesa = apri(a.ferma) if a.ferma and os.path.exists(a.ferma) else None
        durate['stendi'] = video('stendi', stendi, appesa, ferme_.get('davanti'), stretto=True) / AL_SECONDO
    if len(giro) >= 2:
        durate['giro'] = video('giro', giro, ferme_.get('davanti'), ferme_.get('dietro')) / AL_SECONDO
        durate['ritorno'] = video('ritorno', giro[::-1], ferme_.get('dietro'), ferme_.get('davanti')) / AL_SECONDO
    with open(os.path.join(uscita, 'tavolo.json'), 'w') as f:
        json.dump({'fotogramma': [LARGA, ALTA], 'al_secondo': AL_SECONDO, 'durate': durate, 'telefono': TELEFONO,
                   'riquadro': list(RIQUADRO), 'file': file, 'nitide': nitida, 'vuoto': vuoto,
                   'ombra': ombra}, f)
        f.write('\n')
    print('tavolo.json scritto')


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('comando', choices=('ferme', 'stendi', 'giro', 'nitide', 'monta'))
    if len(sys.argv) > 1 and sys.argv[1] == 'monta':
        ap.add_argument('cartella'); ap.add_argument('ferma'); ap.add_argument('uscita')
        return monta(ap.parse_args())
    ap.add_argument('blend'); ap.add_argument('cartella')
    ap.add_argument('--campioni', type=int, default=None); ap.add_argument('--volte', type=int, default=None)
    ap.add_argument('--fotogrammi', type=int, default=None)
    ap.add_argument('--larga', type=int, default=LARGA); ap.add_argument('--alta', type=int, default=ALTA)
    a = ap.parse_args()
    if a.comando == 'ferme':
        a.campioni, a.volte = a.campioni or 96, a.volte or 1; ferme(a)
    elif a.comando == 'nitide':
        a.campioni, a.volte = a.campioni or 96, a.volte or 4; nitide(a)
    else:
        a.campioni = a.campioni or 32; film(a)


if __name__ == '__main__':
    main()
