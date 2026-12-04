"""La camicia del configuratore stesa su un tavolo, vista dall'alto: la scena.

Nel passo Misure il cliente misura una camicia stesa su un tavolo, con un metro: niente giri intorno a un braccio, solo
linee dritte da un punto all'altro (proprietario, 2026-12-04: «comprare un tavolo di legno (moderno ed elegante) la
camicia si poggia sopra senza gruccia, vista dall'alto e da questa vista poi partono i zoom in misura per misura»;
tavolo: «Noce scuro»). Qui la camicia comprata, la stessa delle immagini appese (`camicia/film/scena.py`), viene stesa:
  - senza gruccia e senza nastro, non più girata di lato;
  - schiacciata verso il piano del tavolo: lo spessore di una camicia appesa (17 cm) diventa quello di una camicia
    appoggiata (2 cm e mezzo), le pieghe restano come pieghe basse. Il colletto, abbottonato, resta un po' in piedi;
  - con le maniche stese dritte, a 26 gradi dal corpo, come le mette chi la stende per misurarla: ogni manica è il
    suo cartamodello piegato a metà, una striscia piatta dalla spalla al polsino, con i due bordi dritti e il polsino
    squadrato (proprietario, 2026-12-04, sulla prima prova, dove le maniche erano quelle appese, solo girate:
    «devono essere dritte e pulite»). Della manica appesa, con le sue pieghe e la sua torsione, sul tavolo non
    arriva niente;
  - di dietro: la stessa camicia girata sul tavolo.

La camera guarda sempre nello stesso verso: una camicia appesa davanti a una parete, vista di fronte, e una camicia
stesa su un tavolo, vista dall'alto, stanno nello stesso punto dell'immagine. A cambiare è la stanza, che gira di un
quarto di giro intorno a un asse orizzontale: la parete sale e sparisce sopra l'inquadratura, il tavolo (che all'inizio
sta sotto, in piano, fuori dall'inquadratura) sale dietro la camicia. Per chi guarda è come alzarsi sopra il tavolo
mentre la camicia ci si posa. Intanto la camera si allontana un po' (SCALA): con le maniche aperte la camicia è più
larga, e deve stare nella fascia del fotogramma che vede il telefono. L'asse passa sotto l'orlo, più avanti della
camicia: così il piano del tavolo, girando, non la taglia mai (vedi `costruisci`). Sole e finestra a sbarre restano dove
sono: la luce continua sul legno. La gruccia, con il suo nastro, si sfila verso l'alto all'inizio.

Si usa da `prova.py`, `produci.py` (immagini ferme e fotogrammi dei film) e `linee.py` (le linee delle misure).
Blender come modulo Python: vedi CLAUDE.md, "Problemi già incontrati".
"""
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'film'))
import scena  # noqa: E402  (importa bpy, per primo)
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from scipy import ndimage  # noqa: E402
from scipy.spatial import cKDTree  # noqa: E402

SPESSA = 0.15            # quanto resta dello spessore della camicia appesa, una volta stesa (17 cm → 2,5 cm)
COLLETTO = 0.36          # il colletto abbottonato resta in piedi: lì lo spessore si riduce meno (11 cm → 4 cm)
VICINO_AL_COLLETTO = 0.07    # entro 7 cm dal colletto la stoffa sale verso di lui
SOLLEVATA = 0.0012       # la stoffa più bassa sta a poco più di un millimetro dal legno (c'è lo spessore del tessuto)
MANICHE = math.radians(26)   # l'asse della manica stesa, rispetto alla verticale della camicia
PIEGA_MANICA = 0.10      # la manica stesa si accorda con la cucitura del giromanica nei 10 cm lì intorno
MANICA_SPESSA = 0.042    # la manica stesa è un tubo schiacciato: mezzo spessore prima di `schiaccia` (stesa: 6 mm)
POLSINO_SPESSO = 0.030   # il polsino è più rigido e più basso (stesa: 4,5 mm)
POLSINO_LARGO = 0.060    # mezza larghezza del polsino abbottonato e steso (12 cm da bordo a bordo)
AL_POLSINO = 0.20        # negli ultimi 20 cm la stoffa della manica si raccoglie verso il polsino (le pieghe del fondo)
SOTTO_L_ASCELLA = 0.30   # la stoffa raccolta sotto l'ascella si distende nei primi 30 cm di manica
RILIEVO_MANICA = 0.015   # dove due strati si sovrappongono (il polsino abbottonato) restano staccati, al più così (stesa: 2 mm)
CAPI_DEL_POLSINO = 4     # i due capi del polsino, uno sull'altro: lo scarto che hanno appesi (1 mm), per quattro
STACCO_STRISCE = 0.003   # il fessino e le altre strisce cucite sopra la manica stanno staccati dalla stoffa (stesa: mezzo mm)
COLLO = (4, 5)           # i pezzi del colletto (scena._pezzi): piede e vela
MANICA = {'dx': (23, 6, 8, 14, 26), 'sx': (22, 7, 9, 2, 27)}       # manica, polsino, strisce sotto la manica, fessino
POLSINO = {'dx': 6, 'sx': 7}
GIROMANICA = {'dx': (24,), 'sx': (21, 25)}
# noce scuro oliato: fondo, tono medio, fibra chiara (colori lineari; al sole della scena il legno rende quasi il doppio)
NOCE_SCURO = ((0.034, 0.016, 0.009), (0.078, 0.037, 0.019), (0.125, 0.064, 0.034))
DOGA = 0.17              # il piano è fatto di doghe larghe 17 cm, che corrono lungo il tavolo
TAVOLO_SPESSO = 0.045
SOTTO_L_ORLO = 0.04      # l'asse intorno a cui gira la stanza passa 4 cm sotto l'orlo della camicia
SOPRA = 0.07             # a giro finito la parete sta 7 cm sopra il bordo alto dell'inquadratura
SCALA = 0.92             # stesa, con le maniche aperte, la camicia è larga: la camera sale e la si vede al 92%,
                         # così sta tutta nella fascia del fotogramma che mostra il telefono (da 336 a 1086)
SFILA = 1.7              # la gruccia e il nastro salgono di 1,7 m (nella stanza: lungo la parete)
# i tempi del film, da 0 a 1: quando si sfila la gruccia, quando gira la stanza, quando si stende la camicia
T_GRUCCIA, T_STANZA, T_CAMICIA = (0.0, 0.40), (0.05, 1.0), (0.20, 0.94)
# i tempi del giro sul tavolo (davanti in su → dietro in su): la camicia si alza, gira intorno al suo asse, si posa
STACCO = 0.02            # mentre gira, il punto più basso della camicia sta ad almeno 2 cm dal legno


def liscio(a, b, x):
    t = np.clip((np.asarray(x, dtype=float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


class Camicia:
    """La camicia e i bottoni del file comprato, come nuvole di punti che si possono rimettere dove si vuole."""

    def __init__(self, pezzi):
        self.ob, self.bottoni, self.perno = pezzi['camicia'], pezzi['bottoni'], pezzi['perno']
        self.perno.rotation_euler = (0, 0, 0)
        bpy.context.view_layer.update()
        self.M, self.Mb = np.array(self.ob.matrix_world), np.array(self.bottoni.matrix_world)
        self.dritta = scena._mondo(self.ob)                    # i punti, con la camicia non girata
        self.dritta_b = scena._mondo(self.bottoni)
        self.n = len(self.dritta)
        self.asse = np.array(self.perno.matrix_world.translation)
        self.etichetta = np.zeros(self.n, dtype=int)
        for k, lista in enumerate(scena._pezzi(self.ob.data)):
            self.etichetta[lista] = k
        self.isole = [np.array(l) for l in scena._pezzi(self.bottoni.data)]
        self._albero = cKDTree(self.dritta)
        # ogni bottone segue il punto di stoffa a cui è cucito: il più vicino al suo centro
        self.cucito = np.array([self._albero.query(self.dritta_b[i].mean(axis=0))[1] for i in self.isole])
        self._aperta, self._maniche = {}, {}
        # nel file c'è anche un pezzetto di filo (dieci punti) un centimetro dentro la camicia, dietro un bottone:
        # appesa non si vede, stesa e girata spuntava dalla schiena. Sta sul suo punto di stoffa, senza spessore
        for isola, i in zip(self.isole, self.cucito):
            if len(isola) < 50:
                self.dritta_b[isola] = self.dritta[i]
        # i bottoni dei polsini girano con la loro stoffa (la manica cambia verso e forma): i punti di stoffa intorno
        vicini = self._albero.query(np.array([self.dritta_b[i].mean(axis=0) for i in self.isole]), k=24)[1]
        di_manica = np.isin(self.etichetta[self.cucito], MANICA['dx'] + MANICA['sx'])
        self.intorno = [v if m else None for v, m in zip(vicini, di_manica)]
        self.in_mezzo = 0.0                                    # la x a cui si centra la camicia stesa (la dice `costruisci`)

    # --- le pose -------------------------------------------------------------------------------------------------
    def gira(self, punti, angolo):
        """Intorno alla verticale del gancio (il perno), come fa la scena appesa."""
        c, s = math.cos(angolo), math.sin(angolo)
        q = punti - self.asse
        return np.stack([q[:, 0] * c - q[:, 1] * s, q[:, 0] * s + q[:, 1] * c, q[:, 2]], axis=1) + self.asse

    def appesa(self):
        """Com'è nelle immagini appese: girata di RIPOSO."""
        return self.gira(self.dritta, scena.RIPOSO)

    def _manica(self, lato, verso):
        """La manica appesa, letta come un tubo intorno alla sua linea di mezzo: per ogni punto quanto è lontano
        dalla spalla lungo il tubo (`lungo`), a che angolo sta intorno (`giro`: 0 il bordo esterno, pi quello verso il
        fianco, in mezzo il sopra e il sotto), di quanto esce dal tubo liscio (`piega`), quanto dista dalla cucitura
        del giromanica (`dista`). Alla manica stesa serve per il polsino (dove si piega, quale capo sta sopra) e per
        le strisce cucite sopra; la stoffa della manica si stende dal cartamodello (`_cartamodello`, che aggiunge i
        suoi dati a questi)."""
        if lato in self._maniche:
            return self._maniche[lato]
        co = self.dritta
        seam = co[np.isin(self.etichetta, GIROMANICA[lato])]
        spalla, ascella = seam[seam[:, 2].argmax()], seam[seam[:, 2].argmin()]
        m = np.where(np.isin(self.etichetta, MANICA[lato]))[0]
        q = co[m]
        c0 = q.mean(axis=0)
        asse = np.linalg.svd(q - c0, full_matrices=False)[2][0]
        asse = -asse if asse[2] > 0 else asse                              # dalla spalla verso il polsino
        fuori = np.array([float(verso), 0.0, 0.0])
        e1 = fuori - asse * (fuori @ asse); e1 /= np.linalg.norm(e1)
        e2 = np.cross(asse, e1); e2 = -e2 if e2[1] < 0 else e2
        t = (q - c0) @ asse
        # la linea di mezzo: sotto l'ascella i centri delle fette del tubo; sopra, dove il tubo è tagliato di sbieco
        # dal giromanica, il centro dell'anello della cucitura (visto lungo l'asse). Così anche lassù ogni punto di
        # stoffa sta a un raggio vero dalla linea, e l'angolo intorno al tubo ha senso
        passo, t_asc = 0.015, float((ascella - c0) @ asse)
        us, ws, ts = (seam - c0) @ e1, (seam - c0) @ e2, (seam - c0) @ asse
        tt = list(np.arange(ts.min(), t_asc + 1e-6, passo))
        c1, c2 = [(us.min() + us.max()) / 2] * len(tt), [(ws.min() + ws.max()) / 2] * len(tt)
        for a0 in np.arange(t_asc + 0.03, t.max() - 0.005, passo):
            f = (t >= a0) & (t < a0 + passo)
            if f.sum() < 20:
                continue
            u, w = (q[f] - c0) @ e1, (q[f] - c0) @ e2
            tt.append(a0 + passo / 2); c1.append((u.min() + u.max()) / 2); c2.append((w.min() + w.max()) / 2)
        p1, p2 = np.polyfit(tt, c1, 5), np.polyfit(tt, c2, 5)
        d1, d2 = np.polyder(p1), np.polyder(p2)
        t0 = tt[0]

        def linea(x):
            x = np.asarray(x, dtype=float); dentro, sopra = np.maximum(x, t0), np.minimum(x - t0, 0)
            a = np.polyval(p1, dentro) + np.polyval(d1, t0) * sopra
            b = np.polyval(p2, dentro) + np.polyval(d2, t0) * sopra
            da, db = np.polyval(d1, dentro), np.polyval(d2, dentro)
            C = c0 + np.outer(x, asse) + np.outer(a, e1) + np.outer(b, e2)
            T = asse + np.outer(da, e1) + np.outer(db, e2)
            return C, T

        def lungo_la_linea(punti):
            x = (punti - c0) @ asse
            for _ in range(5):                                             # il punto della linea più vicino a ognuno
                C, T = linea(x)
                x = x + ((punti - C) * T).sum(axis=1) / (T * T).sum(axis=1)
            return x
        campioni = np.linspace(t.min() - 0.1, t.max() + 0.1, 600)
        passi = np.linalg.norm(np.diff(linea(campioni)[0], axis=0), axis=1)
        metri = np.concatenate([[0.0], np.cumsum(passi)])
        zero = float(np.interp(lungo_la_linea(spalla[None])[0], campioni, metri))

        def nel_tubo(punti):
            x = lungo_la_linea(punti)
            C, T = linea(x)
            T /= np.linalg.norm(T, axis=1)[:, None]
            N = fuori - T * (T @ fuori)[:, None]; N /= np.linalg.norm(N, axis=1)[:, None]
            Bn = np.cross(T, N); Bn *= np.sign(Bn[:, 1])[:, None]
            u, w = ((punti - C) * N).sum(axis=1), ((punti - C) * Bn).sum(axis=1)
            return np.interp(x, campioni, metri) - zero, np.arctan2(w, u), np.hypot(u, w)
        lungo, giro, raggio = nel_tubo(q)
        # il tubo liscio: il raggio medio per tratto di manica e per angolo, ammorbidito; il resto sono le pieghe
        nl, ng = max(4, int((lungo.max() - lungo.min()) / 0.02)), 24
        il = np.clip(((lungo - lungo.min()) / (lungo.max() - lungo.min()) * nl).astype(int), 0, nl - 1)
        ig = np.clip(((giro + math.pi) / (2 * math.pi) * ng).astype(int), 0, ng - 1)
        somma = np.zeros((nl, ng)); quanti = np.zeros((nl, ng))
        np.add.at(somma, (il, ig), raggio); np.add.at(quanti, (il, ig), 1)
        medio = np.where(quanti > 0, somma / np.maximum(quanti, 1), np.nan)
        for g in range(ng):                                                # dove non c'è stoffa: dal tratto più vicino
            ok = ~np.isnan(medio[:, g])
            medio[:, g] = np.interp(np.arange(nl), np.where(ok)[0], medio[ok, g]) if ok.any() else np.nanmean(medio)
        medio = ndimage.gaussian_filter(medio, (1.5, 1.5), mode=('nearest', 'wrap'))
        medio = np.pad(medio, ((0, 0), (1, 1)), mode='wrap')
        da, a = float(lungo.min()), float(lungo.max())

        def liscia(l, g):
            return ndimage.map_coordinates(medio, [(l - da) / (a - da) * nl - 0.5, (g + math.pi) / (2 * math.pi) * ng + 0.5], order=1, mode='nearest')
        # i punti della manica cuciti al giromanica: stanno proprio sopra quelli della cucitura
        dista = cKDTree(seam).query(q)[0]
        dati = dict(m=m, spalla=spalla, ascella=ascella, lungo=lungo, giro=giro, piega=raggio - liscia(lungo, giro), dista=dista)
        dati.update(self._cartamodello(lato, dati))
        self._maniche[lato] = dati
        return dati

    def _cartamodello(self, lato, d):
        """La manica sul suo cartamodello (le UV del pezzo): una campana, con la testa che si cuce al giromanica in
        alto e i due lati lunghi che si cuciono insieme sotto il braccio. Stesa su un tavolo la manica è il
        cartamodello piegato a metà lungo la riga di mezzo: la piega è il bordo esterno, i due lati lunghi, uno
        sull'altro, quello interno. Per ogni punto: `lungo_carta`, quanto dista dalla testa lungo la riga di mezzo, e
        `lato_carta`, da -1 a 1, dov'è tra la riga di mezzo (0) e il lato lungo della sua metà (negativo: la metà
        davanti). Sopra l'ascella vale la larghezza all'ascella: così la testa disegna la sua curva, dalla spalla
        all'ascella. Lassù la manica appesa non è un tubo (pende dalla spalla con una piega): il cartamodello sì."""
        co = self.dritta; me = self.ob.data
        if not hasattr(self, '_uv'):
            me.calc_loop_triangles()
            lt = me.loop_triangles
            tv = np.empty(len(lt) * 3, np.int32); lt.foreach_get('vertices', tv)
            tl = np.empty(len(lt) * 3, np.int32); lt.foreach_get('loops', tl)
            uv = np.empty(len(me.loops) * 2, np.float32); me.uv_layers['UVMap'].data.foreach_get('uv', uv)
            self._tri = tv.reshape(-1, 3)
            self._uv = np.zeros((self.n, 2)); self._uv[tv] = uv.reshape(-1, 2).astype(float)[tl]
        k = MANICA[lato][0]
        qui = np.where(self.etichetta[d['m']] == k)[0]                     # la manica, tra i punti di `d`
        tri = self._tri[self.etichetta[self._tri[:, 0]] == k]
        lati = np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]])
        metri = np.median(np.linalg.norm(co[lati[:, 0]] - co[lati[:, 1]], axis=1)
                          / np.maximum(np.linalg.norm(self._uv[lati[:, 0]] - self._uv[lati[:, 1]], axis=1), 1e-9))
        P = self._uv[d['m'][qui]] * metri
        # il bordo del pezzo: i lati che stanno in un triangolo solo
        ordinati = np.sort(lati, axis=1)
        unici, quante = np.unique(ordinati, axis=0, return_counts=True)
        sul_bordo = np.zeros(self.n, bool); sul_bordo[unici[quante == 1].ravel()] = True
        sul_bordo = sul_bordo[d['m'][qui]]
        cucito = d['dista'][qui] < 1e-4                                    # la testa: il bordo cucito al giromanica
        testa = P[np.where(cucito)[0][np.linalg.norm(co[d['m'][qui]][cucito] - d['spalla'], axis=1).argmin()]]
        giu = np.array([0.0, -1.0])
        giu = giu if np.corrcoef((P - testa) @ giu, d['lungo'][qui])[0, 1] > 0 else -giu
        for _ in range(2):                                                 # la riga di mezzo: dalla testa al mezzo del fondo
            di_lato = np.array([giu[1], -giu[0]])
            a, b = (P - testa) @ giu, (P - testa) @ di_lato
            basso = a > a.max() * 0.6
            fette = np.linspace(a.max() * 0.6, a.max() * 0.92, 9)
            mezzi = np.array([[(a0 + a1) / 2, (b[(a >= a0) & (a < a1)].min() + b[(a >= a0) & (a < a1)].max()) / 2] for a0, a1 in zip(fette[:-1], fette[1:])])
            giu = giu + di_lato * float((mezzi[:, 0] * mezzi[:, 1]).sum() / (mezzi[:, 0] ** 2).sum())
            giu /= np.linalg.norm(giu)
        di_lato = np.array([giu[1], -giu[0]])
        a, b = (P - testa) @ giu, (P - testa) @ di_lato
        # la metà davanti è quella che, appesa, viene verso chi guarda
        if co[d['m'][qui]][b > 0][:, 1].mean() < co[d['m'][qui]][b < 0][:, 1].mean():
            b = -b
        lato_carta, ascelle = np.zeros(len(b)), []
        for segno in (-1, 1):
            meta = segno * b > 0
            angolo = np.where(cucito & meta)[0][(segno * b[cucito & meta]).argmax()]       # l'angolo dell'ascella
            alta = float(a[angolo])
            bordo = np.where(sul_bordo & meta & ~cucito & (a >= alta))[0]
            fette = np.arange(alta, a.max() + 0.015, 0.015)
            larga = np.array([(segno * b[bordo[(a[bordo] >= a0 - 0.0075) & (a[bordo] < a0 + 0.0075)]]).max(initial=0.0) for a0 in fette])
            larga[0] = segno * b[angolo]
            ok = larga > 0.5 * larga.max()                                 # (nelle fette senza bordo, o con il solo fessino: dalle vicine)
            larga = np.interp(fette, fette[ok], larga[ok])
            lato_carta[meta] = segno * np.clip(np.abs(b[meta]) / np.interp(np.maximum(a[meta], alta), fette, larga), 0, 1)
            ascelle.append(alta)
        # il fondo, dove si cuce il polsino: per ogni fetta del cartamodello a che altezza finisce (è quasi dritto)
        fette = np.linspace(-1, 1, 25)
        fondi = np.array([a[(lato_carta >= b0) & (lato_carta <= b1)].max() for b0, b1 in zip(fette[:-1], fette[1:])])
        fondo_carta = np.interp(lato_carta, (fette[:-1] + fette[1:]) / 2, ndimage.gaussian_filter1d(fondi, 1.0, mode='nearest'))
        # il polsino è una striscia dritta chiusa ad anello, con i due capi uno sull'altro dove si abbottona. La
        # manica gli arriva più larga: nel modello due tratti del fondo non sono cuciti (le pieghe) e uno ha lo spacco.
        # Per ogni punto del fondo della manica, a che punto del giro del polsino è cucito (`intorno`): cresce da un
        # lato lungo all'altro, e resta fermo dove c'è una piega. Steso, il polsino si piega in due come la manica:
        # la cucitura sotto il braccio sul bordo interno (pi e -pi), il resto in proporzione
        pol = np.where(self.etichetta[d['m']] == POLSINO[lato])[0]
        vicino, j = cKDTree(co[d['m'][pol]]).query(co[d['m'][qui]])
        al_polso = np.where(vicino < 1e-4)[0]
        al_polso = al_polso[np.argsort(lato_carta[al_polso])]
        intorno = np.maximum.accumulate(np.unwrap(d['giro'][pol][j[al_polso]]))
        da, tutto = intorno[0], min(intorno[-1] - intorno[0], 2 * math.pi)
        steso = lambda giro: -math.pi + 2 * math.pi * np.clip(giro / tutto, 0, 1)      # noqa: E731
        basso = np.interp(lato_carta, lato_carta[al_polso] + np.arange(len(al_polso)) * 1e-9, steso(intorno - da))
        uv = self._uv[d['m'][pol]]
        lungo_uv = int(abs(np.corrcoef(uv[:, 1], d['lungo'][pol])[0, 1]) > abs(np.corrcoef(uv[:, 0], d['lungo'][pol])[0, 1]))
        lungo_polso = np.abs(uv[:, lungo_uv] - np.median(uv[j[al_polso], lungo_uv])) * metri
        # tutto il resto (le strisce cucite sotto la manica, il fessino, il rinforzo del bottone) va con il punto di
        # manica o di polsino più vicino
        altre = np.where(~np.isin(self.etichetta[d['m']], (k, POLSINO[lato])))[0]
        fermi = np.concatenate([qui, pol])
        return dict(carta=qui, lungo_carta=a, lato_carta=lato_carta, ascelle_carta=tuple(ascelle), cucito=qui[cucito],
                    fondo=float(np.median(fondi)), fondo_carta=fondo_carta, basso_carta=basso,
                    polso=pol, lungo_polso=lungo_polso, giro_polso=steso((d['giro'][pol] - da) % (2 * math.pi)),
                    altre=altre, con=fermi[cKDTree(co[d['m'][fermi]]).query(co[d['m'][altre]])[1]],
                    carta_altre=self._uv[d['m'][altre]] * metri, pezzo_altre=self.etichetta[d['m'][altre]])

    def aperta(self, dietro=False, quanto=MANICHE):
        """Non girata, con le maniche stese come le mette chi stende la camicia per misurarla: dritte, piatte, a
        `quanto` dalla verticale. Stesa, la manica è il suo cartamodello piegato a metà (`_cartamodello`): la riga di
        mezzo è il bordo esterno, che parte dritto dal punto spalla; i due lati lunghi, uno sull'altro, sono il bordo
        interno, che parte dritto dall'ascella; in fondo il polsino abbottonato, un rettangolo. Niente della manica
        appesa (pieghe, torsione) arriva sul tavolo: solo, alla cucitura del giromanica, la manica resta attaccata
        al corpo (PIEGA_MANICA). Posa sul legno: con `dietro` dalla parte del davanti, perché poi si gira."""
        chiave = (bool(dietro), quanto)
        if chiave in self._aperta:
            return self._aperta[chiave]
        co = self.dritta; out = co.copy()
        sotto = co[:, 1].min() if dietro else co[:, 1].max()               # il lato della camicia che tocca il legno
        giro_tondo = 2 * math.pi
        for lato, verso in (('dx', 1), ('sx', -1)):
            d = self._manica(lato, verso)
            spalla, ascella = d['spalla'], d['ascella']
            D = np.array([verso * math.sin(quanto), 0.0, -math.cos(quanto)])       # lungo la manica stesa
            Np = np.array([verso * math.cos(quanto), 0.0, math.sin(quanto)])       # di traverso, verso fuori
            fondo = d['fondo']                                             # quanto è lunga la manica, fino al polsino
            a_asc, n_asc = float((ascella - spalla) @ D), float((ascella - spalla) @ Np)
            # i due bordi: dritti, uno dalla spalla e uno dall'ascella, uguali intorno all'asse, fino al polsino
            k = a_asc / fondo
            mezzo = (n_asc + POLSINO_LARGO * k) / (2 - k)                  # dove passa l'asse, di traverso, dalla spalla
            s, g, rilievo = (np.zeros(len(d['m'])) for _ in range(3))
            # 1. la manica: lungo, quanto dice il cartamodello (il fondo arriva dritto al polsino); sul bordo interno
            # la stoffa parte dall'ascella, non dalla spalla: lì scorre di quanto serve perché l'ascella cada al suo
            # posto, e più giù (SOTTO_L_ASCELLA) torna dov'era. Intorno: 0 il bordo esterno, pi e -pi quello interno,
            # negativo il davanti; verso il polsino (AL_POLSINO) la stoffa si raccoglie dove lui la cuce
            c, beta = d['carta'], d['lato_carta']
            lungo = d['lungo_carta'] + (fondo - d['fondo_carta']) * liscio(min(d['ascelle_carta']), d['fondo_carta'], d['lungo_carta'])
            ascella_qui = np.where(beta < 0, *d['ascelle_carta'])
            s[c] = lungo - np.abs(beta) * (ascella_qui - a_asc) * (1 - liscio(ascella_qui, ascella_qui + SOTTO_L_ASCELLA, lungo))
            g[c] = math.pi * beta + (d['basso_carta'] - math.pi * beta) * liscio(fondo - AL_POLSINO, fondo, lungo)
            # 2. il polsino: un rettangolo, piegato in due dove vuole la manica; i due capi sovrapposti restano staccati
            p = d['polso']
            s[p], g[p] = fondo + d['lungo_polso'], d['giro_polso']
            rilievo[p] = np.clip(d['piega'][p] * CAPI_DEL_POLSINO, -RILIEVO_MANICA, RILIEVO_MANICA)
            # 3. le strisce cucite sopra (quelle lungo la cucitura sotto il braccio, il fessino, il rinforzo del
            # bottone): dove sta la stoffa a cui sono cucite, staccate di poco, tutte dalla stessa parte. Quelle che
            # non stanno a cavallo di un bordo si posano intere, con la forma del loro cartamodello (seguendo punto
            # per punto la stoffa sotto, il fessino usciva frastagliato)
            largo_a = lambda s: -mezzo + (POLSINO_LARGO + mezzo) * np.clip(s, None, fondo) / fondo      # noqa: E731
            e, con = d['altre'], d['con']
            s[e], g[e] = s[con], g[con]
            for pezzo in np.unique(d['pezzo_altre']):
                f = d['pezzo_altre'] == pezzo
                i = e[f]
                fuori = float(np.median(d['piega'][i] - d['piega'][con[f]]))
                rilievo[i] = rilievo[con[f]] + math.copysign(min(max(abs(fuori), STACCO_STRISCE), RILIEVO_MANICA / 2), fuori)
                di_traverso = 1 - 2 * np.abs(g[i]) / math.pi
                if np.abs(di_traverso).max() > 0.85:
                    continue
                P, Q = d['carta_altre'][f], np.stack([s[i], di_traverso * largo_a(s[i])], axis=1)
                U, _, Vt = np.linalg.svd((P - P.mean(axis=0)).T @ (Q - Q.mean(axis=0)))
                Q = (P - P.mean(axis=0)) @ (U @ Vt) + Q.mean(axis=0)
                s[i] = Q[:, 0]
                g[i] = np.sign(np.median(g[i])) * (1 - np.clip(Q[:, 1] / largo_a(s[i]), -1, 1)) * math.pi / 2
            # 4. stesa: larga e spessa quanto serve lì. Di traverso la stoffa è distribuita uguale da un bordo
            # all'altro; in altezza i due strati fanno un cuscino basso, con le pieghe dei bordi arrotondate
            larga = largo_a(s)
            spessa = MANICA_SPESSA + (POLSINO_SPESSO - MANICA_SPESSA) * liscio(fondo - 0.05, fondo, s)
            traverso = 1 - 2 * np.abs(g) / math.pi                         # 1 il bordo esterno, -1 quello interno
            alto = np.sign(g) * np.sqrt(np.clip(1 - traverso ** 2, 0, 1))  # -1 lo strato davanti, 1 quello dietro
            in_fondo = sotto + (spessa if dietro else -spessa) + alto * (spessa + rilievo)
            stesa = spalla + np.outer(s, D) + np.outer(mezzo + traverso * larga, Np)
            stesa[:, 1] = np.maximum(in_fondo, sotto) if dietro else np.minimum(in_fondo, sotto)       # il legno non cede
            # 5. alla cucitura la manica resta attaccata al corpo. Giro per giro, lo scarto tra dov'è il punto cucito
            # e dove lo metterebbe la manica stesa si aggiunge alla stoffa sotto di lui, sempre meno scendendo lungo
            # la manica (PIEGA_MANICA): il sopra segue la cucitura davanti, il sotto quella dietro
            b = d['cucito'][np.argsort(g[d['cucito']])]
            angoli = (np.arange(72) + 0.5) / 72 * giro_tondo - math.pi
            per_angolo = lambda v: ndimage.gaussian_filter1d(np.interp(angoli, g[b], v, period=giro_tondo), 1.0, mode='wrap')      # noqa: E731
            sotto_la_cucitura = s - np.interp(g, angoli, per_angolo(s[b]), period=giro_tondo)
            via = co[d['m'][b]] - stesa[b]
            via = np.stack([np.interp(g, angoli, per_angolo(via[:, k]), period=giro_tondo) for k in range(3)], axis=1)
            stesa += via * (1 - liscio(0.0, PIEGA_MANICA, sotto_la_cucitura))[:, None]
            # e proprio sulla cucitura (l'ultimo centimetro) non si sposta di un capello
            out[d['m']] = stesa + (co[d['m']] - stesa) * (1 - liscio(0.0, 0.012, d['dista']))[:, None]
        self._aperta[chiave] = out
        return out

    def stesa(self, piano, dietro=False):
        """Stesa sul piano y = `piano` (il legno), davanti in su; con `dietro` girata, dietro in su."""
        co = self.aperta(dietro)
        if dietro:
            co = self.gira(co, math.pi)
        co = self.schiaccia(co, piano)
        # in mezzo alla fascia del fotogramma che mostra il telefono: chi la stende la mette dritta davanti a sé
        co[:, 0] += self.in_mezzo - (co[:, 0].min() + co[:, 0].max()) / 2
        return co

    def schiaccia(self, co, piano, quanto=1.0):
        """Porta la stoffa verso il piano: resta `SPESSA` dello spessore (di più vicino al colletto). Con `quanto`
        tra 0 e 1 si schiaccia in parte. Quanto resta dipende solo da dove si è sul tavolo, non dal pezzo: così tutti
        gli strati di stoffa uno sopra l'altro si abbassano insieme e nessuno passa attraverso un altro (misurando la
        distanza dal colletto nello spazio, da dietro le vele del colletto spuntavano attraverso la schiena)."""
        collo = co[np.isin(self.etichetta, COLLO)]
        vicino = 1 - liscio(0.0, VICINO_AL_COLLETTO, cKDTree(collo[:, (0, 2)]).query(co[:, (0, 2)])[0])
        k = SPESSA + (COLLETTO - SPESSA) * vicino
        k = 1 + (k - 1) * quanto
        fondo = co[:, 1].max()
        return np.stack([co[:, 0], piano - SOLLEVATA - (fondo - co[:, 1]) * k, co[:, 2]], axis=1)

    def girando(self, piano, w):
        """Il giro sul tavolo, w da 0 (davanti in su) a 1 (dietro in su): la camicia gira intorno alla sua verticale
        restando stesa, e si alza dal legno quel tanto che serve per non toccarlo."""
        a, b = self.stesa(piano), self.gira(self.stesa(piano, dietro=True), -math.pi)      # le due stese, viste da ferma
        s = float(liscio(0, 1, w))
        co = self.gira(a + (b - a) * s, math.pi * s)
        alza = co[:, 1].max() - (piano - SOLLEVATA - STACCO * math.sin(math.pi * s))
        co[:, 1] -= alza
        return co

    # --- nella scena ---------------------------------------------------------------------------------------------
    def metti(self, co):
        """Porta la camicia nei punti dati (nel mondo); ogni bottone va dietro al suo punto di stoffa, intero."""
        cb = self.dritta_b.copy()
        for isola, i in zip(self.isole, self.cucito):
            q = self.dritta_b[isola] - self.dritta[i]
            cb[isola] = co[i] + q
        # un bottone gira con la stoffa solo quando la camicia gira tutta (il giro sul tavolo): l'angolo si legge
        # da due punti lontani della stoffa
        i, j = self._lontani
        v0, v1 = self.dritta[j] - self.dritta[i], co[j] - co[i]
        ang = math.atan2(v1[1], v1[0]) - math.atan2(v0[1], v0[0])
        if abs(ang) > 1e-4:
            c, s = math.cos(ang), math.sin(ang)
            for isola, i in zip(self.isole, self.cucito):
                q = self.dritta_b[isola] - self.dritta[i]
                cb[isola] = co[i] + np.stack([q[:, 0] * c - q[:, 1] * s, q[:, 0] * s + q[:, 1] * c, q[:, 2]], axis=1)
        # i bottoni dei polsini: girano come la stoffa che hanno intorno (la rotazione che meglio la porta dov'è ora)
        for isola, vicini in zip(self.isole, self.intorno):
            if vicini is None:
                continue
            P, Q = self.dritta[vicini], co[vicini]
            cp, cq = P.mean(axis=0), Q.mean(axis=0)
            U, _, Vt = np.linalg.svd((P - cp).T @ (Q - cq))
            R = (U @ np.diag([1.0, 1.0, np.sign(np.linalg.det(U @ Vt))]) @ Vt).T
            cb[isola] = (self.dritta_b[isola] - cp) @ R.T + cq
        for ob, M, q in ((self.ob, self.M, co), (self.bottoni, self.Mb, cb)):
            locali = np.c_[q, np.ones(len(q))] @ np.linalg.inv(M).T
            ob.data.vertices.foreach_set('co', np.ascontiguousarray(locali[:, :3], dtype=np.float32).ravel())
            ob.data.update()
        self.adesso = co
        return cb

    @property
    def _lontani(self):
        """Due punti del corpo alla stessa altezza, uno per fianco: dicono di quanto è girata la camicia."""
        if not hasattr(self, '_coppia'):
            corpo = np.where(np.isin(self.etichetta, (3,)))[0]
            z = self.dritta[corpo, 2]; meta = corpo[np.abs(z - np.median(z)) < 0.02]
            self._coppia = (meta[self.dritta[meta, 0].argmin()], meta[self.dritta[meta, 0].argmax()])
        return self._coppia

    def porta(self, punti, co=None):
        """Dove finiscono dei punti presi sulla camicia non girata (`dritta`), quando la camicia è in `co` (di norma
        la posa di adesso): ognuno segue il punto di stoffa più vicino. Serve alle linee delle misure."""
        co = self.adesso if co is None else co
        punti = np.atleast_2d(punti)
        _, i = self._albero.query(punti)
        return punti + (co[i] - self.dritta[i])


def noce():
    """Noce scuro oliato, a doghe: fibra lunga e fitta lungo il tavolo, ogni doga con il suo tono, poco lucido."""
    m, N, L, p = scena._principled('noce')

    def nodo(tipo, **dati):
        n = N.new(tipo)
        for k, v in dati.items():
            if k in n.inputs:
                n.inputs[k].default_value = v
            else:
                setattr(n, k, v)
        return n

    def conto(op, a=None, b=None, **dati):
        n = nodo('ShaderNodeMath', operation=op, **dati)
        for k, v in ((0, a), (1, b)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                n.inputs[k].default_value = v
            else:
                L.new(v, n.inputs[k])
        return n.outputs[0]

    dove = nodo('ShaderNodeTexCoord')
    xyz = nodo('ShaderNodeSeparateXYZ'); L.new(dove.outputs['Object'], xyz.inputs[0])
    x, y, z = xyz.outputs
    # le doghe: una ogni DOGA metri di profondità; ognuna ha un numero a caso, che le dà tono e fibra suoi
    quale = conto('FLOOR', conto('DIVIDE', y, DOGA))
    caso = nodo('ShaderNodeTexWhiteNoise', noise_dimensions='1D'); L.new(quale, caso.inputs['W'])
    dentro = conto('FRACT', conto('DIVIDE', y, DOGA))                     # da 0 a 1 attraverso la doga
    # la fibra lunga: un rumore stirato quaranta volte lungo il tavolo, spostato da doga a doga
    def fibra(sx, sy, sposta, **dati):
        v = nodo('ShaderNodeCombineXYZ')
        L.new(conto('ADD', conto('MULTIPLY', x, sx), conto('MULTIPLY', caso.outputs['Value'], sposta)), v.inputs[0])
        L.new(conto('ADD', conto('MULTIPLY', y, sy), conto('MULTIPLY', caso.outputs['Value'], sposta * 0.37)), v.inputs[1])
        L.new(conto('MULTIPLY', z, sy), v.inputs[2])
        n = nodo('ShaderNodeTexNoise', Scale=1.0, **dati); L.new(v.outputs[0], n.inputs['Vector'])
        return n.outputs['Fac']
    lunga = fibra(0.75, 30.0, 53.0, Detail=5.0, Roughness=0.62, Distortion=0.35)
    fitta = fibra(5.0, 330.0, 91.0, Detail=3.0, Roughness=0.6)
    pori = fibra(38.0, 1500.0, 17.0, Detail=1.0)
    venatura = conto('ADD', conto('MULTIPLY', lunga, 0.66), conto('MULTIPLY', fitta, 0.34))
    rampa = nodo('ShaderNodeValToRGB')
    e = rampa.color_ramp.elements
    e[0].position = 0.36; e[0].color = (*NOCE_SCURO[0], 1); e[1].position = 0.70; e[1].color = (*NOCE_SCURO[2], 1)
    mezzo = rampa.color_ramp.elements.new(0.52); mezzo.color = (*NOCE_SCURO[1], 1)
    L.new(venatura, rampa.inputs['Fac'])
    # il tono della doga (da 0,80 a 1,18), i pori scuri, e la fuga tra una doga e l'altra (un millimetro e mezzo)
    tono = conto('ADD', conto('MULTIPLY', caso.outputs['Value'], 0.38), 0.80)
    poro = nodo('ShaderNodeMapRange'); poro.inputs['From Min'].default_value = 0.62; poro.inputs['From Max'].default_value = 0.78
    poro.inputs['To Min'].default_value = 1.0; poro.inputs['To Max'].default_value = 0.62; L.new(pori, poro.inputs['Value'])
    larga_fuga = 0.0016 / DOGA
    fuga = conto('MINIMUM', conto('DIVIDE', dentro, larga_fuga), conto('DIVIDE', conto('SUBTRACT', 1.0, dentro), larga_fuga))
    fuga = conto('MINIMUM', fuga, 1.0)                                    # 0 nella fuga, 1 sul legno
    scuro = conto('ADD', conto('MULTIPLY', fuga, 0.72), 0.28)
    per = conto('MULTIPLY', conto('MULTIPLY', tono, poro.outputs['Result']), scuro)
    colore = nodo('ShaderNodeVectorMath', operation='SCALE'); L.new(rampa.outputs['Color'], colore.inputs[0]); L.new(per, colore.inputs['Scale'])
    L.new(colore.outputs['Vector'], p.inputs['Base Color'])
    alto = conto('ADD', conto('MULTIPLY', fitta, 0.5), conto('MULTIPLY', fuga, 3.0))
    rilievo = nodo('ShaderNodeBump', Strength=0.10, Distance=0.0004); L.new(alto, rilievo.inputs['Height'])
    L.new(rilievo.outputs['Normal'], p.inputs['Normal'])
    ruvido = nodo('ShaderNodeMapRange'); ruvido.inputs['To Min'].default_value = 0.40; ruvido.inputs['To Max'].default_value = 0.58
    L.new(venatura, ruvido.inputs['Value']); L.new(ruvido.outputs['Result'], p.inputs['Roughness'])
    p.inputs['Specular IOR Level'].default_value = 0.38
    p.inputs['Coat Weight'].default_value = 0.05; p.inputs['Coat Roughness'].default_value = 0.4
    return m


def costruisci(file_blend, larga=scena.LARGA, alta=scena.ALTA, campioni=64, fuori_asse=scena.FUORI_ASSE, pezzi=None):
    """La scena appesa, più il tavolo e la stanza che gira. Restituisce i pezzi di `scena.costruisci` e in più:
    'veste' (la Camicia), 'tavolo', 'stanza' (l'asse intorno a cui girano parete, tavolo, gruccia e nastro), 'gancio'
    (ciò che si sfila verso l'alto: gruccia e nastro), 'piano' (la quota y del legno a tavolo arrivato).
    Con `pezzi` (quelli di `scena.costruisci`, con la camicia ancora a riposo) parte dalla scena già aperta."""
    pezzi = pezzi or scena.costruisci(file_blend, larga, alta, campioni, fuori_asse)
    pezzi['perno'].rotation_euler = (0, 0, scena.RIPOSO)
    sc = bpy.context.scene
    bpy.context.view_layer.update()
    appesi = {nome: pezzi[nome].matrix_world.copy() for nome in ('gruccia', 'nastro')}      # girati di RIPOSO
    veste = Camicia(pezzi)
    cam = pezzi['camera']
    appesa = veste.appesa()
    # il legno arriva dove sta il punto più arretrato della camicia, appesa o stesa: così non la taglia mai
    piano = float(max(appesa[:, 1].max(), veste.aperta()[:, 1].max())) + SOLLEVATA
    orlo = float(min(appesa[:, 2].min(), veste.aperta()[:, 2].min()))
    lontano = -cam.location.y
    apre = (36 / 85) / 2 * (alta / larga)                            # metà altezza dell'inquadratura, per metro di distanza
    # a camicia stesa la camera è salita: sta a lontano / SCALA. Il bordo alto dell'inquadratura, sul legno, lì:
    in_alto = cam.location.z + apre * (lontano / SCALA + piano)
    # la camera guarda x = 0, che nel fotogramma cade a metà meno `fuori_asse`; la camicia sta al 39,5% (scena.py,
    # film/monta.py: il centro della fascia del telefono). Stesa, la si centra lì: tanti metri a sinistra di x = 0
    veste.in_mezzo = (0.395 - (0.5 + fuori_asse)) * (36 / 85) * (lontano / SCALA + piano)
    # L'asse della stanza, parallelo a X, passa per (yp, zp). Il piano del tavolo gli gira intorno a distanza
    # r = piano - yp: parte in piano a quota zp - r, arriva in piedi a y = piano. Un punto della camicia (sempre sopra
    # l'asse e mai più indietro del piano) non ne viene mai superato. La parete (y = PARETE) arriva a quota
    # zp + PARETE - yp: la si vuole SOPRA dall'inquadratura, e questo dice quanto avanti sta l'asse.
    zp = orlo - SOTTO_L_ORLO
    yp = scena.PARETE - (in_alto + SOPRA - zp)
    stanza = bpy.data.objects.new('stanza', None); sc.collection.objects.link(stanza)
    stanza.location = (0, yp, zp)
    gancio = bpy.data.objects.new('gancio', None); sc.collection.objects.link(gancio)
    gancio.parent = stanza
    zt = zp - (piano - yp)                                            # il piano del tavolo, all'inizio
    vicino, in_fondo, L_ = yp - 0.9, scena.PARETE + 0.01, 3.2
    me = bpy.data.meshes.new('tavolo')
    v = [(x, y, z) for z in (zt - TAVOLO_SPESSO, zt) for x, y in ((-L_, vicino), (L_, vicino), (L_, in_fondo), (-L_, in_fondo))]
    me.from_pydata(v, [], [(4, 5, 6, 7), (0, 3, 2, 1), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)])
    me.materials.append(noce())
    tavolo = bpy.data.objects.new('tavolo', me); sc.collection.objects.link(tavolo)
    bpy.context.view_layer.update()
    for o, padre in ((tavolo, stanza), (pezzi['parete'], stanza), (pezzi['gruccia'], gancio), (pezzi['nastro'], gancio)):
        mondo = next((m for k, m in appesi.items() if pezzi[k] is o), None) or o.matrix_world.copy()
        o.parent = padre; o.matrix_parent_inverse = padre.matrix_world.inverted(); o.matrix_world = mondo
    pezzi['parete'].visible_shadow = False                           # girando passa sopra la scena: non deve fare ombra
    pezzi.update(veste=veste, tavolo=tavolo, stanza=stanza, gancio=gancio, piano=piano, appesa=appesa, lontano=lontano)
    return pezzi


def momento(pezzi, t):
    """Il film dalla camicia appesa (t = 0) alla camicia stesa sul tavolo (t = 1)."""
    v = pezzi['veste']
    gira = float(liscio(*T_STANZA, t))
    pezzi['stanza'].rotation_euler = (gira * math.pi / 2, 0, 0)
    pezzi['camera'].location.y = -pezzi['lontano'] / (1 + (SCALA - 1) * gira)      # la camera sale insieme al giro
    su = float(np.clip((t - T_GRUCCIA[0]) / (T_GRUCCIA[1] - T_GRUCCIA[0]), 0, 1))
    pezzi['gancio'].location = (0, 0, SFILA * su ** 2.4)             # parte piano e accelera
    via = t > T_GRUCCIA[1]
    for nome in ('gruccia', 'nastro'):
        pezzi[nome].hide_render = via
    w = float(liscio(*T_CAMICIA, t))
    a, b = pezzi['appesa'], v.stesa(pezzi['piano'])
    v.metti(a + (b - a) * w)
    bpy.context.view_layer.update()


def a_tavola(pezzi, dietro=False, giro=None, vuoto=False):
    """La scena ferma: stanza girata, camicia stesa, niente gruccia. Con `giro` (da 0 a 1) la camicia a metà del giro
    sul tavolo, da davanti in su a dietro in su. Con `vuoto` il tavolo senza la camicia (il velo della guida)."""
    momento(pezzi, 1.0)
    v = pezzi['veste']
    v.ob.hide_render = v.bottoni.hide_render = vuoto
    if giro is not None:
        v.metti(v.girando(pezzi['piano'], giro))
    elif dietro:
        v.metti(v.stesa(pezzi['piano'], dietro=True))
    bpy.context.view_layer.update()
