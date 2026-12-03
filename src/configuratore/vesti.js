// La camicia che cambia con le scelte del riquadro (proprietario, 2026-11-25 e 26; docs/direzione-creativa.md, punto 16):
// il tessuto scelto la colora, e il collo, il taschino e le iniziali compaiono mentre si configura.
//
// Il riquadro avvisa all'avvio e a ogni cambio:
//   document.dispatchEvent(new CustomEvent('endero:camicia', { detail: { collo: 'francese', taschino: true,
//     iniziali: { posizione: 'polso' | 'collo' | 'cuore', lettere: 'NP' } | null,
//     tessuto: 't0515', taschino_tessuto: '', polsino_tessuto: '' } }))
//
// Senza tessuto la camicia è quella bianca calcolata da Blender, e collo e taschino sono pezzi che le si sovrappongono
// (public/camicia/opzioni/, fatti da camicia/opzioni/ sulla stessa scena: stessa luce, sovrapposti non si vedono
// giunte). Con un tessuto la camicia si compone tutta insieme (bianca, con il suo collo e il suo taschino) e si tinge
// in un colpo (tinta.js): una tela sola, senza pezzi con una grana diversa. Polsini e taschino possono avere un
// tessuto loro. Le iniziali sono lettere disegnate nel punto scelto, come un ricamo piccolo e fine.
// La camicia sta su più livelli, sempre negli stessi punti del fotogramma 1800 x 1000:
// - sull'immagine ferma (`.configura__vesti`): i pezzi bianchi e, sopra, la camicia tinta con la sua parete. Durante
//   la guida alle misure (zoom e tratteggi) la tinta si toglie e resta la camicia bianca di riferimento, con i pezzi
//   nella grandezza quadrupla quando serve;
// - sulla camicia che dondola (leggera.js: un elemento con la sua stessa trasformazione);
// - dentro il tessuto che ondeggia (onda.js: la tela composta, rifatta solo quando le scelte cambiano);
// - nel riquadro con lo zoom del telefono (guida.js, solo nel passo Misure: i pezzi bianchi).
// Un pezzo nuovo compare con una dissolvenza breve sopra il vecchio, che va via dopo: mai un lampo di camicia senza
// collo. Se un file manca la camicia resta com'era. Finché non si sceglie nulla non si scarica nulla. Quando una
// scelta chiede un lavoro più lungo compare la rotella «filo che cuce» (parole del proprietario).

const ridotto = matchMedia('(prefers-reduced-motion: reduce)');
const SVG = 'http://www.w3.org/2000/svg';
const DISSOLVE = 200;                  // millisecondi: la comparsa di un pezzo nuovo (la stessa durata è nel CSS)
const FILO = '#0f285e';                // il blu del logo: il filo delle iniziali finché il cliente non ne sceglie uno
const POSTI = ['polso', 'collo', 'cuore'];
const SLOT = ['collo', 'taschino', 'stoffa', 'fili', 'iniziali'];        // dal basso in alto: la camicia tinta copre i pezzi bianchi
const ATTESA = 350;                    // millisecondi: oltre, compare la rotella «filo che cuce»

// ---------------------------------------------------------------------------------------------- le scelte

/** Le scelte del riquadro, pulite: un collo (un nome), il taschino sì o no, al più tre lettere maiuscole in un posto
 *  con il colore del filo (#rrggbb, o niente), i tessuti (della camicia, del taschino, dei polsini: il nome di un
 *  tessuto o niente). */
function pulisci(d) {
  const ini = d?.iniziali;
  const lettere = typeof ini?.lettere === 'string' ? ini.lettere.toLocaleUpperCase('it').replace(/[^\p{Lu}]/gu, '').slice(0, 3) : '';
  const nome = (v) => (typeof v === 'string' && /^[a-z0-9_-]{1,32}$/.test(v) ? v : '');
  const tinta = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : '');
  return {
    collo: typeof d?.collo === 'string' ? d.collo : 'italiano',
    taschino: d?.taschino === true,
    iniziali: lettere && POSTI.includes(ini.posizione) ? { posizione: ini.posizione, lettere, colore: /^#[0-9a-f]{6}$/i.test(ini.colore || '') ? ini.colore.toLowerCase() : FILO } : null,
    tessuto: nome(d?.tessuto), taschino_tessuto: nome(d?.taschino_tessuto), polsino_tessuto: nome(d?.polsino_tessuto),
    // dal 2026-12-03: il fintone e l'interno del collo sulla camicia intera, l'interno del polso nel suo primo piano,
    // i colori dei fili di asola e bottoni (segni piccoli sulla camicia, e il primo piano del bottone)
    fintone_tessuto: nome(d?.fintone_tessuto), interno_collo_tessuto: nome(d?.interno_collo_tessuto), interno_polso_tessuto: nome(d?.interno_polso_tessuto),
    asola_colore: tinta(d?.asola_colore), filato_colore: tinta(d?.filato_colore),
    // dove andranno le iniziali, anche prima di scriverle: lo zoom ci va appena si sceglie il posto
    posto: POSTI.includes(d?.iniziali_posto) ? d.iniziali_posto : '',
  };
}
// L'ultima scelta si ricorda da subito, anche se arriva prima che la camicia sia pronta
let ultima = null;
// chi fotografa la camicia com'è adesso (lo mette vesti()): serve alla miniatura dell'email dell'ordine (miniatura.js)
let fotografo = null;
/**
 * La camicia come si vede ora sull'immagine ferma, con il tessuto, il collo, il taschino e le iniziali scelti, in un
 * ritaglio del fotogramma (proprietario, 2026-11-27: la miniatura nell'email dell'ordine). Aspetta che la scelta sia
 * sulla camicia. null se non si può o se la camicia non è proprio quella: una foto con un altro colore, un altro collo
 * o senza il taschino direbbe il falso, e l'email mette la sua foto di sempre.
 * @param {object} o
 * @param {number[]} o.riquadro  il ritaglio [x, y, larghezza, altezza] in punti del fotogramma (1800 x 1000)
 * @param {number} o.scala       quanti punti della tela per punto del fotogramma
 * @param {object} o.scelta      la scelta dell'ordine (lo stesso avviso `endero:camicia`): la foto deve essere di quella
 * @param {object} [o.lente]     { lato, scala }: anche il dettaglio delle iniziali, un quadrato di `lato` punti del
 *                               fotogramma intorno a loro
 * @returns {Promise<{ scena: HTMLCanvasElement, lente: HTMLCanvasElement|null, iniziali: number[]|null }|null>}
 */
export const fotografaCamicia = (o) => (fotografo ? fotografo(o).catch(() => null) : Promise.resolve(null));
const ascolta = new Set();
document.addEventListener('endero:camicia', (e) => { ultima = pulisci(e.detail); for (const f of ascolta) f(ultima); });

// ---------------------------------------------------------------------------------------------- i file

const opzioni = new Map();
/** opzioni.json (l'indirizzo sta nel palco), una volta sola; null se manca. Serve anche a guida.js, per le parti. */
export function leggiOpzioni(palco) {
  const indirizzo = palco?.dataset.opzioni;
  if (!indirizzo) return Promise.resolve(null);
  if (!opzioni.has(indirizzo)) {
    opzioni.set(indirizzo, fetch(indirizzo).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((D) => {
      if (!D) { opzioni.delete(indirizzo); return null; }                 // la rete è caduta: la prossima volta si riprova
      // dove stanno i pezzi e la loro versione (quella dell'indirizzo, messa dal build; se no quella del file)
      const u = new URL(indirizzo, location.href);
      const v = u.searchParams.get('v') || (D.versione != null ? String(D.versione) : '');
      const cartella = u.pathname.slice(0, u.pathname.lastIndexOf('/') + 1);
      D.taglie = (Array.isArray(D.taglie) && D.taglie.length ? D.taglie : [1, 2, 4]).slice().sort((a, b) => a - b);
      D.indirizzo = (file, t) => `${cartella}${file}-${String(t).replace('.', '')}.webp${v ? '?v=' + encodeURIComponent(v) : ''}`;
      D.file = (nome) => `${cartella}${nome}${v ? '?v=' + encodeURIComponent(v) : ''}`;      // un file con il suo nome intero (i primi piani)
      return D;
    }));
  }
  return opzioni.get(indirizzo);
}

const immagini = new Map(), pronte = new Map();
/** Quanto si aspetta un file prima di darlo per perso (una rete che si è fermata non risponde né sì né no). */
const PAZIENZA = 20000;
/** Un'immagine scaricata e pronta da disegnare, una volta sola; null se manca o non arriva (senza errori). */
function immagine(indirizzo) {
  if (!immagini.has(indirizzo)) {
    immagini.set(indirizzo, new Promise((fatto) => {
      const im = new Image();
      let chiuso = false;
      // (se manca o non arriva, la prossima volta si riprova)
      const manca = () => { if (chiuso) return; chiuso = true; clearTimeout(attesa); immagini.delete(indirizzo); fatto(null); };
      const attesa = setTimeout(() => { manca(); im.src = ''; }, PAZIENZA);
      im.decoding = 'async';
      im.onload = () => (im.decode ? im.decode() : Promise.resolve()).catch(() => {}).then(() => {
        if (chiuso) return;
        if (!im.naturalWidth) { manca(); return; }
        chiuso = true; clearTimeout(attesa);
        pronte.set(indirizzo, im);
        fatto(im);
      });
      im.onerror = manca;
      im.src = indirizzo;
    }));
  }
  return immagini.get(indirizzo);
}

// ---------------------------------------------------------------------------------------------- il tessuto

let trame = null, senzaTinta = false;
/** Ciò che serve a tingere, una volta sola: trame.json (i riquadri e i campioni), i pezzi della camicia che dondola
 *  (la sua immagine ritagliata è la base da tingere) e la macchina che tinge. null se manca qualcosa: allora la
 *  camicia resta bianca. Se è la rete a mancare, la prossima scelta riprova; se è la scheda grafica a non bastare non
 *  si riprova più (ogni tentativo aprirebbe un contesto grafico in più: i browser ne tengono pochi, e a farne le spese
 *  sarebbe il tessuto che ondeggia). */
function leggiTrame(palco) {
  if (trame) return trame;
  const indirizzo = palco.dataset.trame, dove = palco.dataset.leggera || '';
  if (!indirizzo || !dove || senzaTinta) return (trame = Promise.resolve(null));
  const u = new URL(indirizzo, location.href);
  const qui = u.pathname.slice(0, u.pathname.lastIndexOf('/') + 1);
  const v = palco.dataset.leggeraV ? '?v=' + palco.dataset.leggeraV : '';
  const leggi = (x) => {
    const basta = new AbortController(), attesa = setTimeout(() => basta.abort(), PAZIENZA);
    return fetch(x, { signal: basta.signal }).then((r) => (r.ok ? r.json() : null)).catch(() => null).finally(() => clearTimeout(attesa));
  };
  trame = Promise.all([leggi(indirizzo), leggi(dove + 'leggera.json' + v), import('./tinta.js').catch(() => null)]).then(([T, L, m]) => {
    if (!T || !L?.pezzi || !m) return null;
    // la macchina che tinge: se la scheda grafica se la riprende (telefono in secondo piano) se ne fa un'altra, poche volte
    let tingi = m.creaTinta(), rifatte = 0;
    if (!tingi) { senzaTinta = true; return null; }
    const vt = T.versione ? '?v=' + T.versione : u.search;
    return Object.assign(T, {
      pezzi: L.pezzi,
      macchina: () => { if (tingi?.persa() && rifatte++ < 6) tingi = m.creaTinta(); return tingi && !tingi.persa() ? tingi : null; },
      file: (nome) => qui + nome + vt,                                        // trama-*.png, accanto a trame.json
      stoffa: (id) => `${qui}../stoffe/${id}.webp${vt}`,                      // il campione ripetibile di un tessuto
      camicia: (nome) => `${dove}${nome}-2.webp${v}`,                         // camicia, parete, ombra: i pezzi di leggera.js
    });
  });
  trame.then((T) => { if (!T) trame = senzaTinta ? Promise.resolve(null) : null; });
  return trame;
}
/** Quali tessuti vanno su corpo, polsini e taschino, o null se la camicia resta bianca. Un tessuto che non ha il suo
 *  campione non colora nulla; polsini e taschino senza un tessuto loro prendono quello della camicia. */
function stoffe(sc, T) {
  const c = T.tessuti?.[sc.tessuto] ? sc.tessuto : '';
  const p = T.tessuti?.[sc.polsino_tessuto] ? sc.polsino_tessuto : c;
  const k = sc.taschino && T.tessuti?.[sc.taschino_tessuto] ? sc.taschino_tessuto : c;
  // il fintone e l'interno del collo: solo se hanno un tessuto loro (se no restano della camicia)
  const f = T.tessuti?.[sc.fintone_tessuto] ? sc.fintone_tessuto : '';
  const ic = T.tessuti?.[sc.interno_collo_tessuto] ? sc.interno_collo_tessuto : '';
  // l'interno del polso si vede solo nel suo primo piano: senza un tessuto suo è quello del polsino
  const ip = T.tessuti?.[sc.interno_polso_tessuto] ? sc.interno_polso_tessuto : p;
  return c || p || k || f || ic ? { corpo: c, polsino: p, taschino: k, fintone: f, internoCollo: ic, internoPolso: ip } : (ip ? { corpo: '', polsino: '', taschino: '', fintone: '', internoCollo: '', internoPolso: ip, soloPolso: true } : null);
}
/** Una tessera per la macchina che tinge: il campione di un tessuto, o null. */
const tessera = (id, img, T) => (id && img ? { img, cm: T.tessuti[id], specchio: !!T.tessuti[id][2] } : null);
/** Una tinta unita come tessera (i fili): `colore` '#rrggbb', o un'immagine di cui prendere il colore medio. */
function tintaUnita(colore) {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const g = c.getContext('2d');
  if (typeof colore === 'string') { g.fillStyle = colore; g.fillRect(0, 0, 1, 1); } else g.drawImage(colore, 0, 0, 1, 1);
  return { img: c, cm: [1, 1], specchio: true };
}
const medie = new Map();
/** Il colore medio di un campione di tessuto ('#rrggbb'): il filo dell'asola quando non ha un colore suo. */
function coloreMedio(id, img) {
  if (medie.has(id)) return medie.get(id);
  const c = document.createElement('canvas');
  c.width = c.height = 24;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, 24, 24);
  let r = 0, v = 0, b = 0;
  try {
    const d = g.getImageData(0, 0, 24, 24).data;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; v += d[i + 1]; b += d[i + 2]; }
  } catch { return null; }
  const n = 24 * 24, h = (x) => Math.round(x / n).toString(16).padStart(2, '0');
  const colore = `#${h(r)}${h(v)}${h(b)}`;
  medie.set(id, colore);
  return colore;
}
// il filo dei bottoni quando non ha un colore suo: bianco, come il bottone
const FILO_BOTTONE = '#f6f3ec';
// Le parti che si guardano da vicino prese dalla camicia intera: quanto è larga la finestra (punti del fotogramma;
// `vicino`: sul telefono, dove il riquadro è piccolo, si va più sotto)
const FINESTRE = { interno_collo: { largo: 150, vicino: 118 }, iniziali: { largo: 136, vicino: 68 } };
// Dove guardare in un primo piano quando il riquadro che lo mostra lo ritaglia (telefono): frazioni della foto
const FUOCO = { polsino: [0.42, 0.46], bottone: [0.5, 0.52] };
// E dove guardare all'inizio del film del polsino: chiuso pende più in basso di quando è risvoltato, e il riquadro lo segue
const FUOCO_FILM = { polsino: [0.42, 0.76] };
const MARGINE = 24;
/** Il riquadro della camicia tinta sull'immagine ferma: quello della camicia ritagliata più un margine di parete. */
const riquadroFermo = (T) => { const [x, y, w, h] = T.pezzi.camicia; return [x - MARGINE, Math.max(0, y - MARGINE), x + w + MARGINE, Math.min(1000, y + h + MARGINE)]; };
/** Ciò che serve a tingere la camicia com'è scelta (trama, maschera, pezzi, campioni, zone in più): tutto tranne la
 *  foto. null se qualcosa manca. */
async function perTingere(sc, st, bianchi, T) {
  const tramaDi = { collo: T.colli?.[sc.collo], taschino: sc.taschino ? T.taschino : null };
  const tr = ['collo', 'taschino'].map((n) => (bianchi[n] ? tramaDi[n] : null)).filter(Boolean);
  const tessere = [st.corpo, st.polsino, st.taschino];
  // le zone in più (fintone, interno del collo): la loro immagine e quelle dei pezzi che la cambiano (il collo)
  const inPiu = [st.fintone, st.internoCollo, ''];
  const conZone = !!T.base.zone && inPiu.some(Boolean);
  const trZone = conZone ? tr.filter((p) => p.zone) : [];
  const [base, maschera, tramePezzi, maschere, campioni, zonaBase, zonePezzi, campioniInPiu] = await Promise.all([
    immagine(T.file(T.base.file)), immagine(T.file(T.base.maschera)),
    Promise.all(tr.map((p) => immagine(T.file(p.file)))), Promise.all(tr.map((p) => immagine(T.file(p.maschera)))),
    Promise.all(tessere.map((id) => (id ? immagine(T.stoffa(id)) : null))),
    conZone ? immagine(T.file(T.base.zone)) : null, Promise.all(trZone.map((p) => immagine(T.file(p.zone)))),
    Promise.all(inPiu.map((id) => (conZone && id ? immagine(T.stoffa(id)) : null))),
  ]);
  if (!base || !maschera || [...tramePezzi, ...maschere].some((p) => !p) || tessere.some((id, k) => id && !campioni[k])) return null;
  if (conZone && (!zonaBase || zonePezzi.some((p) => !p) || inPiu.some((id, k) => id && !campioniInPiu[k]))) return null;
  return {
    base, maschera, chiave: tr.map((p) => p.file).join('|'),
    pezzi: tr.map((p, k) => ({ img: tramePezzi[k], maschera: maschere[k], x: p.riquadro[0] - T.base.riquadro[0], y: p.riquadro[1] - T.base.riquadro[1] })),
    tessere: tessere.map((id, k) => tessera(id, campioni[k], T)),
    alMetroUv: T.al_metro_uv, alMetro: T.al_metro,
    zone: conZone ? {
      base: zonaBase, tessere: inPiu.map((id, k) => tessera(id, campioniInPiu[k], T)),
      pezzi: trZone.map((p, k) => ({ img: zonePezzi[k], x: (p.riquadro[0] - T.base.riquadro[0]) * 2, y: (p.riquadro[1] - T.base.riquadro[1]) * 2 })),
    } : null,
  };
}
/** Lo stesso per una finestra calcolata a parte (trame.json, `finestre`): la sua trama, la sua maschera, le sue zone.
 *  Lì il collo e il taschino ci sono già: nessun pezzo da metterle sopra. */
async function perFinestra(PF, chi, st, T) {
  const tessere = [st.corpo, st.polsino, st.taschino];
  const inPiu = [st.fintone, st.internoCollo, ''];
  const conZone = !!PF.zone && inPiu.some(Boolean);
  const [base, maschera, zona, campioni, campioniInPiu] = await Promise.all([
    immagine(T.file(PF.trama)), immagine(T.file(PF.maschera)), conZone ? immagine(T.file(PF.zone)) : null,
    Promise.all(tessere.map((id) => (id ? immagine(T.stoffa(id)) : null))),
    Promise.all(inPiu.map((id) => (conZone && id ? immagine(T.stoffa(id)) : null))),
  ]);
  if (!base || !maschera || tessere.some((id, k) => id && !campioni[k])) return null;
  if (conZone && (!zona || inPiu.some((id, k) => id && !campioniInPiu[k]))) return null;
  return {
    base, maschera, chiave: 'finestra:' + chi, pezzi: [], continua: true,
    tessere: tessere.map((id, k) => tessera(id, campioni[k], T)),
    alMetroUv: T.al_metro_uv, alMetro: (T.al_metro * PF.volte) / 2,
    zone: conZone ? { base: zona, pezzi: [], tessere: inPiu.map((id, k) => tessera(id, campioniInPiu[k], T)) } : null,
  };
}
/**
 * La camicia composta e tinta: `tela` è la camicia ritagliata (grandezza doppia), `ferma` la stessa sulla sua parete,
 * opaca, per l'immagine ferma (sopra la camicia bianca una camicia ritagliata lascerebbe un filo bianco sui bordi).
 * null se qualcosa manca.
 */
async function tingiCamicia(sc, st, bianchi, T, D) {
  const [x, y, w, h] = T.pezzi.camicia, K = 2;
  const pezzi = ['collo', 'taschino'].map((n) => bianchi[n]).filter(Boolean);
  const [foto, parete, ombra, fotoPezzi, come] = await Promise.all([
    immagine(T.camicia('camicia')), immagine(T.camicia('parete')), immagine(T.camicia('ombra')),
    Promise.all(pezzi.map((p) => immagine(D.indirizzo(p.file, K)))), perTingere(sc, st, bianchi, T),
  ]);
  if (!foto || !parete || !ombra || fotoPezzi.some((p) => !p) || !come) return null;
  const tingi = T.macchina();
  if (!tingi) return null;
  // la camicia bianca com'è adesso: con il suo collo e il suo taschino
  const bianca = document.createElement('canvas');
  bianca.width = w * K; bianca.height = h * K;
  const g = bianca.getContext('2d');
  g.drawImage(foto, 0, 0, bianca.width, bianca.height);
  pezzi.forEach((p, k) => { const [x0, y0, x1, y1] = p.riquadro; g.drawImage(fotoPezzi[k], (x0 - x) * K, (y0 - y) * K, (x1 - x0) * K, (y1 - y0) * K); });
  const tela = tingi({ foto: bianca, ...come });
  bianca.width = 0;
  if (!tela) return null;
  // sull'immagine ferma: parete e ombra (gli stessi pezzi della camicia che dondola) e sopra la camicia tinta. I bordi,
  // di sola parete, sfumano (tranne dove sono il bordo del fotogramma): nessuna giunta con l'immagine sotto
  const [fx0, fy0, fx1, fy1] = riquadroFermo(T), W = (fx1 - fx0) * K, H = (fy1 - fy0) * K;
  const ferma = document.createElement('canvas');
  ferma.width = W; ferma.height = H;
  const f = ferma.getContext('2d');
  for (const [im, nome] of [[parete, 'parete'], [ombra, 'ombra'], [tela, 'camicia']]) { const [px, py, pw, ph] = T.pezzi[nome]; f.drawImage(im, (px - fx0) * K, (py - fy0) * K, pw * K, ph * K); }
  f.globalCompositeOperation = 'destination-in';
  const s = MARGINE * K * 0.75;
  const sfuma = (ax, ay, bx, by) => { const gr = f.createLinearGradient(ax, ay, bx, by); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, '#000'); f.fillStyle = gr; f.fillRect(0, 0, W, H); };
  sfuma(0, 0, s, 0); sfuma(W, 0, W - s, 0);
  if (fy0 > 0) sfuma(0, 0, 0, s);
  if (fy1 < 1000) sfuma(0, H, 0, H - s);
  return { tela, ferma, riquadro: [x, y, x + w, y + h], riquadroFermo: [fx0, fy0, fx1, fy1] };
}
/** Una tela che non serve più: la sua memoria si libera subito. */
const butta = (...tele) => { for (const c of tele) if (c && c.tagName === 'CANVAS') c.width = c.height = 0; };

/** La grandezza del file che basta per `scala` punti dello schermo per punto del fotogramma (come leggera.js). */
const tagliaPer = (D, scala) => D.taglie.find((t) => t >= scala * 0.92) || D.taglie[D.taglie.length - 1];

/**
 * Da ciò che si è scelto a ciò che si mette sulla camicia: i pezzi con il loro riquadro, le lettere con il loro posto.
 * Un collo può portare con sé il posto delle iniziali «collo» (`colli[id].iniziali`: sul coreano non c'è la punta del
 * colletto); un collo senza `file` (l'italiano, che è la camicia com'è) non ha pezzi da sovrapporre.
 */
function risolvi(sc, D) {
  const collo = D.colli?.[sc.collo];
  const tasca = sc.taschino && D.taschino;
  const pos = sc.iniziali?.posizione;
  const posto = pos && ((pos === 'collo' && collo?.iniziali) || D.iniziali?.[pos]);
  return {
    collo: collo?.file && collo.riquadro ? { chiave: 'collo:' + sc.collo, file: collo.file, riquadro: collo.riquadro } : null,
    taschino: tasca?.file && tasca.riquadro ? { chiave: 'taschino', file: tasca.file, riquadro: tasca.riquadro } : null,
    stoffa: null,                                                             // la mette `applica`, quando l'ha tinta
    // i segni piccoli di asola e filo sui bottoni del davanti (opzioni.json dice dove stanno)
    fili: (sc.asola_colore || sc.filato_colore) && D.bottoni?.centri ? { chiave: `fili:${sc.asola_colore}:${sc.filato_colore}`, asola: sc.asola_colore, filato: sc.filato_colore } : null,
    // (nella chiave anche il posto e il colore del filo: cambiando collo le iniziali sul collo si spostano)
    iniziali: posto?.centro ? { chiave: `iniziali:${pos}:${sc.iniziali.lettere}:${sc.iniziali.colore}:${posto.centro}:${posto.gradi}:${posto.alta}`, lettere: sc.iniziali.lettere, colore: sc.iniziali.colore, centro: posto.centro, gradi: +posto.gradi || 0, alta: +posto.alta || 7 } : null,
  };
}
const vuoto = (s) => !s.stoffa && !s.collo && !s.taschino && !s.iniziali && !s.fili;
const NIENTE = { stoffa: null, collo: null, taschino: null, fili: null, iniziali: null };

// ---------------------------------------------------------------------------------------------- le iniziali

// Il carattere delle iniziali (proprietario, 2026-11-26: «Le iniziali le voglio in un font più elegante»; fra tre
// provati il 27 ha scelto il corsivo inglese). Petit Formal Script con le sole maiuscole, ospitato sul sito
// (public/font/, licenza in licenze.txt).
const CARATTERE = { famiglia: 'Endero Iniziali Inglese', file: 'iniziali-inglese.woff2', stile: 'normal', peso: 400, spazio: 0.02 };
const FONT = (corpo) => `${CARATTERE.stile} ${CARATTERE.peso} ${corpo}px "${CARATTERE.famiglia}", Georgia, serif`;
// l'altezza delle maiuscole, in frazione del corpo: si misura appena il carattere c'è
let capo = 0.66;
let carattere = null;
const caratterePronto = () => (carattere ||= (async () => {
  try {
    // la faccia è dichiarata in sito.css (@font-face), che c'è in tutte le pagine: si carica quella, così nella pagina
    // ce n'è una sola. Se il foglio non la avesse (una copia vecchia rimasta nel browser) la si aggiunge come prima
    const pronte = await document.fonts.load(FONT(100), 'EDR');
    if (!pronte.length) {
      const f = new FontFace(CARATTERE.famiglia, `url(/font/${CARATTERE.file})`, { style: CARATTERE.stile, weight: String(CARATTERE.peso) });
      document.fonts.add(await f.load());
    }
  } catch { /* resta il carattere di riserva */ }
  const g = document.createElement('canvas').getContext('2d');
  if (!g) return;
  g.font = FONT(100);
  const a = g.measureText('H').actualBoundingBoxAscent;
  if (a > 30 && a < 100) capo = a / 100;
})());
/** Lo spessore del rilievo del ricamo (mezzo punto alle grandezze del fotogramma, in proporzione alle lettere). */
const rilievo = (alta) => Math.max(0.3, alta * 0.07);
// un'ombra chiara sotto e una scura sopra, di mezzo punto: il filo appena in rilievo sul tessuto, niente di più
const LUCE_SOTTO = 'rgba(255, 255, 255, 0.7)', OMBRA_SOPRA = 'rgba(4, 16, 54, 0.35)';

const crea = (nome, attributi = {}) => {
  const el = document.createElementNS(SVG, nome);
  for (const [k, v] of Object.entries(attributi)) el.setAttribute(k, v);
  return el;
};
const r2 = (v) => Math.round(v * 100) / 100;
/** Le iniziali come SVG, nei punti del fotogramma: nitide a ogni zoom. */
function ricamo(ini) {
  const [cx, cy] = ini.centro, corpo = ini.alta / capo, d = rilievo(ini.alta);
  const g = crea('g', {
    class: 'vesti__iniziali', transform: `rotate(${ini.gradi} ${cx} ${cy})`, 'font-family': `"${CARATTERE.famiglia}", Georgia, serif`,
    'font-style': CARATTERE.stile, 'font-weight': CARATTERE.peso, 'font-size': r2(corpo), 'letter-spacing': r2(corpo * CARATTERE.spazio), 'text-anchor': 'middle',
  });
  const riga = (dy, colore) => { const t = crea('text', { x: cx, y: r2(cy + ini.alta / 2 + dy), fill: colore }); t.textContent = ini.lettere; return t; };
  g.append(riga(d, LUCE_SOTTO), riga(-d, OMBRA_SOPRA), riga(0, ini.colore || FILO));
  return g;
}
/** Le stesse iniziali su una tela (la stoffa): `s` punti della tela per punto del fotogramma, (ox, oy) l'origine. */
function ricamaTela(g, ini, s, ox, oy) {
  const [cx, cy] = ini.centro, d = rilievo(ini.alta);
  g.save();
  g.translate((cx - ox) * s, (cy - oy) * s);
  g.rotate(ini.gradi * Math.PI / 180);
  g.scale(s, s);
  g.font = FONT(ini.alta / capo);
  if ('letterSpacing' in g) g.letterSpacing = `${(ini.alta / capo) * CARATTERE.spazio}px`;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  for (const [dy, colore] of [[d, LUCE_SOTTO], [-d, OMBRA_SOPRA], [0, ini.colore || FILO]]) { g.fillStyle = colore; g.fillText(ini.lettere, 0, ini.alta / 2 + dy); }
  g.restore();
}

// ---------------------------------------------------------------------------------------------- asola e filo

/** I segni piccoli sui bottoni del davanti, come SVG nei punti del fotogramma: sotto ogni bottone la sua asola nel
 *  colore scelto, e sul bottone il filo a zampa di gallina (tre punti dal foro in basso agli altri tre). Sulla camicia
 *  intera sono grandi pochi punti: da vicino si vedono nel primo piano del bottone. */
function segni(f, D) {
  const g = crea('g', { class: 'vesti__fili' });
  const B = D.bottoni, A = D.asola;
  for (const [cx, cy] of B.centri) {
    if (f.asola && A) {
      g.append(crea('rect', { x: r2(cx - A.mezza), y: r2(cy + A.da), width: r2(A.mezza * 2), height: r2(A.a - A.da), rx: r2(A.mezza * 0.45), fill: f.asola }));
      g.append(crea('rect', { x: r2(cx - A.mezza * 0.13), y: r2(cy + A.da), width: r2(A.mezza * 0.26), height: r2(A.a - A.da - A.mezza * 0.8), fill: 'rgba(4, 16, 54, 0.38)' }));
    }
    if (f.filato && B.fori) {
      const h = B.fori;
      g.append(crea('path', { d: `M${r2(cx)} ${r2(cy + h)}L${r2(cx - h)} ${r2(cy)}M${r2(cx)} ${r2(cy + h)}L${r2(cx)} ${r2(cy - h)}M${r2(cx)} ${r2(cy + h)}L${r2(cx + h)} ${r2(cy)}`, stroke: f.filato, 'stroke-width': r2(h * 0.55), 'stroke-linecap': 'round', fill: 'none' }));
    }
  }
  return g;
}
/** Gli stessi segni su una tela: `s` punti della tela per punto del fotogramma, (ox, oy) l'origine. */
function segnaTela(g, f, D, s, ox, oy) {
  const B = D.bottoni, A = D.asola;
  if (!B?.centri) return;
  g.save();
  g.scale(s, s); g.translate(-ox, -oy);
  for (const [cx, cy] of B.centri) {
    if (f.asola && A) {
      g.fillStyle = f.asola;
      g.beginPath();
      if (g.roundRect) g.roundRect(cx - A.mezza, cy + A.da, A.mezza * 2, A.a - A.da, A.mezza * 0.45); else g.rect(cx - A.mezza, cy + A.da, A.mezza * 2, A.a - A.da);
      g.fill();
      g.fillStyle = 'rgba(4, 16, 54, 0.38)';
      g.fillRect(cx - A.mezza * 0.13, cy + A.da, A.mezza * 0.26, A.a - A.da - A.mezza * 0.8);
    }
    if (f.filato && B.fori) {
      const h = B.fori;
      g.strokeStyle = f.filato; g.lineWidth = h * 0.55; g.lineCap = 'round';
      g.beginPath();
      for (const [x, y] of [[cx - h, cy], [cx, cy - h], [cx + h, cy]]) { g.moveTo(cx, cy + h); g.lineTo(x, y); }
      g.stroke();
    }
  }
  g.restore();
}

// ---------------------------------------------------------------------------------------------- un livello

/**
 * Un livello della camicia su cui stanno i pezzi: uno per posto (collo, taschino, la camicia tinta, iniziali), dal
 * basso in alto.
 * @param {Element} radice  dove metterli: un div (html) o un <g> di un SVG nei punti del fotogramma
 * @param {object} o        { svg: è un SVG (lì la camicia tinta non va: è la guida alle misure), box: [x, y, w, h] del
 *                          fotogramma coperto dal div, scala: () => punti fisici dello schermo per punto del
 *                          fotogramma, D: opzioni.json, opaco: la camicia tinta con la sua parete (immagine ferma) o
 *                          ritagliata (camicia che dondola) }
 */
function livello(radice, { svg = false, box = [0, 0, 1800, 1000], scala, D, opaco = true }) {
  const [bx, by, bw, bh] = box;
  const posti = {}, turni = {}, cosa = {};
  for (const nome of SLOT) {
    posti[nome] = svg ? crea('g') : Object.assign(document.createElement('div'), { className: `vesti__posto vesti__posto--${nome}` });
    turni[nome] = 0; cosa[nome] = null;
    radice.append(posti[nome]);
  }
  const pc = (v, tutto) => `${(v / tutto) * 100}%`;
  const posa = (el, [x0, y0, x1, y1]) => Object.assign(el.style, { left: pc(x0 - bx, bw), top: pc(y0 - by, bh), width: pc(x1 - x0, bw), height: pc(y1 - y0, bh) });
  /** Un pezzo (collo, taschino) nella grandezza `t`. */
  function pezzo(p, indirizzo) {
    const [x0, y0, x1, y1] = p.riquadro;
    if (svg) return crea('image', { href: indirizzo, x: x0, y: y0, width: x1 - x0, height: y1 - y0, preserveAspectRatio: 'none', class: 'vesti__pezzo' });
    const im = Object.assign(document.createElement('img'), { alt: '', className: 'vesti__pezzo', decoding: 'async', draggable: false, src: indirizzo });
    posa(im, p.riquadro);
    return im;
  }
  /** La camicia tinta: una tela sua per ogni livello (una tela non può stare in due posti). */
  function tinta(v) {
    const da = opaco ? v.ferma : v.tela;
    const c = Object.assign(document.createElement('canvas'), { className: 'vesti__pezzo vesti__tinta', width: da.width, height: da.height });
    c.getContext('2d').drawImage(da, 0, 0);
    posa(c, opaco ? v.riquadroFermo : v.riquadro);
    return c;
  }
  /** Un disegno nei punti del fotogramma (le iniziali, i segni di asola e filo): nitido a ogni zoom. */
  function vettore(g) {
    if (svg) { g.classList.add('vesti__pezzo'); return g; }
    const s = crea('svg', { class: 'vesti__pezzo vesti__lettere', viewBox: `${bx} ${by} ${bw} ${bh}`, preserveAspectRatio: 'none', overflow: 'visible', 'aria-hidden': 'true' });
    s.append(g);
    return s;
  }
  const lettere = (ini) => vettore(ricamo(ini));
  const via = (el) => { el.remove(); butta(el); };
  const togli = (el, subito) => {
    if (subito || ridotto.matches) { via(el); return; }
    el.style.opacity = '0';
    setTimeout(() => via(el), DISSOLVE + 60);
  };
  /** Cambia un posto: il pezzo nuovo compare sopra il vecchio, che va via quando l'altro è del tutto comparso. */
  async function cambia(nome, voluto, subito) {
    const mio = ++turni[nome];
    let el = null, t = 0;
    if (nome === 'stoffa') { if (svg) return; if (voluto) el = tinta(voluto); }
    else if (voluto && nome === 'iniziali') el = lettere(voluto);
    else if (voluto && nome === 'fili') el = vettore(segni(voluto, D));
    else if (voluto) {
      t = tagliaPer(D, scala());
      const indirizzo = D.indirizzo(voluto.file, t);
      // la grandezza giusta; se non c'è, una qualunque già scaricata; se manca anche quella, resta il pezzo di prima
      let im = await immagine(indirizzo);
      if (!im) { const altra = D.taglie.map((x) => D.indirizzo(voluto.file, x)).find((u) => pronte.has(u)); if (altra) { im = pronte.get(altra); t = 0; } }
      if (mio !== turni[nome]) return;
      if (!im) return;
      el = pezzo(voluto, im.src);
    }
    const vecchio = cosa[nome];
    cosa[nome] = voluto ? { chiave: voluto.chiave, voluto, el, t } : null;
    if (el) {
      const piano = subito || ridotto.matches;
      if (!piano) el.style.opacity = '0';
      posti[nome].append(el);
      if (!piano) { getComputedStyle(el).opacity; el.style.opacity = ''; }
    }
    if (vecchio) {
      // le lettere si incrociano (le vecchie non sono coperte dalle nuove); un pezzo sotto il nuovo resta finché serve
      if (el && nome !== 'iniziali' && nome !== 'fili' && !subito && !ridotto.matches) setTimeout(() => via(vecchio.el), DISSOLVE + 60);
      else togli(vecchio.el, subito);
    }
    // (con la camicia tinta sopra, i pezzi bianchi di questo livello non devono spuntare dai bordi: vedi vesti.css)
    if (nome === 'stoffa' && !svg) radice.classList.toggle('vesti--tinta', !!voluto);
  }
  return {
    /** Mostra lo stato (`subito`: senza dissolvenza, per un livello che compare adesso). */
    mostra(stato, subito = false) {
      for (const nome of SLOT) if ((stato[nome]?.chiave || null) !== (cosa[nome]?.chiave || null)) cambia(nome, stato[nome], subito);
    },
    /** Se ora servono file più grandi (finestra più grande, zoom), li prende e li sostituisce; mai più piccoli. */
    ingrandisci() {
      const t = tagliaPer(D, scala());
      for (const nome of ['collo', 'taschino']) {
        const c = cosa[nome];
        if (!c || c.t >= t) continue;
        const indirizzo = D.indirizzo(c.voluto.file, t);
        c.t = t;
        immagine(indirizzo).then((im) => {
          if (!im || cosa[nome] !== c) return;
          if (svg) c.el.setAttribute('href', indirizzo); else c.el.src = indirizzo;
        });
      }
    },
  };
}

// ---------------------------------------------------------------------------------------------- la camicia

/**
 * @param {HTMLElement} palco    il palco della camicia (data-opzioni: l'indirizzo di opzioni.json; data-trame: quello
 *                               di trame.json; data-cucitura: la frase della rotella)
 * @param {Promise} camicia      quella di leggera(): { ferma, riparti, veste } o niente (immagine ferma soltanto)
 */
export function vesti(palco, camicia) {
  if (!palco?.dataset.opzioni) return null;
  const fitto = () => window.devicePixelRatio || 1;
  let D = null;
  let stato = NIENTE;                  // ciò che c'è adesso sulla camicia
  let zoom = 1;                        // l'ingrandimento della guida alle misure (guida.js, `endero:zoom`)
  let ferma = null, sullaFerma = null; // il livello sull'immagine ferma
  let veste = null, addosso = null;    // la camicia che dondola (leggera.js) e il suo livello
  const lenti = new Map();             // il riquadro del telefono (guida.js): il suo <g> e il suo livello
  let giro = 0;

  /** Quanti punti fisici dello schermo fa un punto del fotogramma sull'immagine ferma (senza zoom: la si misura dal posto). */
  const scalaFerma = () => ((sullaFerma?.offsetWidth || palco.querySelector('.configura__ferma')?.offsetWidth || 1800) / 1800) * fitto();
  const prepara = () => {
    if (ferma) return;
    sullaFerma = Object.assign(document.createElement('div'), { className: 'configura__vesti' });
    sullaFerma.setAttribute('aria-hidden', 'true');
    palco.querySelector('.configura__ferma')?.closest('picture')?.after(sullaFerma);
    ferma = livello(sullaFerma, { D, scala: () => scalaFerma() * zoom });
    new ResizeObserver(() => { ferma.ingrandisci(); addosso?.ingrandisci(); }).observe(sullaFerma);
  };
  const preparaAddosso = () => {
    if (!addosso && veste && D) addosso = livello(veste.strato, { D, box: veste.riquadro, scala: veste.scala, opaco: false });
  };

  // --- la rotella «filo che cuce» (proprietario, 2026-11-26): compare se una scelta fa aspettare più di un attimo
  // Segue solo l'ultima scelta: una scelta di prima rimasta appesa a un file che non arriva non la tiene accesa
  // (con un conto dei lavori in corso restava a girare per sempre, anche sopra la camicia già tinta: revisione del 26).
  let rotella = null, attesaRotella = 0, lavori = false;
  function cucendo(si) {
    lavori = si;
    clearTimeout(attesaRotella);
    if (!lavori) { if (rotella) rotella.hidden = true; return; }
    attesaRotella = setTimeout(function mostra() {
      if (!lavori) return;
      // (sta nel livello dell'immagine ferma, che ha il posto e la misura del fotogramma: se non c'è ancora, fra un attimo)
      if (!sullaFerma) { attesaRotella = setTimeout(mostra, 200); return; }
      if (!rotella) {
        rotella = Object.assign(document.createElement('div'), { className: 'configura__cucitura' });
        rotella.setAttribute('role', 'status');
        rotella.innerHTML = '<svg class="cucitura__filo" viewBox="0 0 56 56" aria-hidden="true" focusable="false"><circle class="cucitura__giro" cx="28" cy="28" r="21"/><g class="cucitura__ago"><path d="M39.5 6.5 29 31"/><circle cx="37.6" cy="11" r="1.1"/></g></svg><p></p>';
        rotella.querySelector('p').textContent = palco.dataset.cucitura || '';
        sullaFerma.append(rotella);
      }
      rotella.hidden = false;
    }, ATTESA);
  }

  // --- la stoffa (onda.js): una tela composta, solo quando le scelte cambiano
  let telaOra = null, giroStoffa = 0;
  /** La camicia con ciò che si è scelto: quella tinta (se c'è) o la foto con i pezzi dipinti sopra, e le iniziali. */
  function componi(foto, s) {
    const [x, y, w] = veste.riquadro, k = foto.naturalWidth / w;
    const tela = document.createElement('canvas');
    tela.width = foto.naturalWidth; tela.height = foto.naturalHeight;
    const g = tela.getContext('2d', { willReadFrequently: true });
    if (s.stoffa) g.drawImage(s.stoffa.tela, 0, 0, tela.width, tela.height);
    else {
      g.drawImage(foto, 0, 0);
      for (const nome of ['collo', 'taschino']) {
        const p = s[nome];
        if (!p) continue;
        // la grandezza giusta se è già qui, se no la più grande già scaricata
        const voluta = D.indirizzo(p.file, tagliaPer(D, k));
        const im = pronte.get(voluta) || D.taglie.slice().reverse().map((t) => pronte.get(D.indirizzo(p.file, t))).find(Boolean);
        if (!im) continue;
        const [x0, y0, x1, y1] = p.riquadro;
        g.drawImage(im, (x0 - x) * k, (y0 - y) * k, (x1 - x0) * k, (y1 - y0) * k);
      }
    }
    if (s.fili) segnaTela(g, s.fili, D, k, x, y);
    if (s.iniziali) ricamaTela(g, s.iniziali, k, x, y);
    return tela;
  }
  async function stoffa() {
    if (!veste?.conStoffa()) { telaOra = null; return; }
    const mio = ++giroStoffa;
    const foto = veste.foto(), k = foto.naturalWidth / veste.riquadro[2];
    if (!vuoto(stato) && !stato.stoffa) await Promise.all(['collo', 'taschino'].map((n) => stato[n] && immagine(D.indirizzo(stato[n].file, tagliaPer(D, k)))));
    if (mio !== giroStoffa || !veste.conStoffa()) return;
    const da = telaOra || foto, nuova = vuoto(stato) ? null : componi(foto, stato), a = nuova || foto;
    const vecchia = telaOra;
    telaOra = nuova;
    if (da === a) return;
    // tre passi in un quinto di secondo: la stoffa non rifà la tela a ogni fotogramma
    const mista = document.createElement('canvas');
    mista.width = a.naturalWidth || a.width; mista.height = a.naturalHeight || a.height;
    const g = mista.getContext('2d', { willReadFrequently: true });
    [1 / 3, 2 / 3].forEach((t, i) => setTimeout(() => {
      if (mio !== giroStoffa) return;
      g.globalAlpha = 1; g.clearRect(0, 0, mista.width, mista.height); g.drawImage(da, 0, 0, mista.width, mista.height);
      g.globalAlpha = t; g.drawImage(a, 0, 0, mista.width, mista.height);
      veste.tessuto(mista);
    }, i * (DISSOLVE / 3)));
    setTimeout(() => { if (mio === giroStoffa) { veste.tessuto(a); butta(mista, vecchia); } }, DISSOLVE);
  }

  /** Dove la camicia che dondola è un'immagine, quella bianca resta sotto la tinta e sui bordi le lascerebbe un filo
   *  chiaro: la si toglie quando la tinta è comparsa, e torna subito quando la tinta va via. */
  let attesaSotto = 0;
  function sottoLaTinta() {
    const bianca = veste?.strato.previousElementSibling;
    if (!bianca || bianca.tagName !== 'IMG') return;
    clearTimeout(attesaSotto);
    if (!stato.stoffa) bianca.style.opacity = '';
    else attesaSotto = setTimeout(() => { if (stato.stoffa) bianca.style.opacity = '0'; }, DISSOLVE + 80);
  }

  let riprova = 0;
  // l'ultima scelta portata sulla camicia, e se la camicia la mostra per intero (`esatta`: con un tessuto scelto, la
  // camicia tinta proprio con quei tessuti e quel collo); e il lavoro in corso, che la fotografia aspetta
  let applicata = null, inCorso = null;
  const parti = (sc, prova) => { const p = applica(sc, prova); inCorso = p; p.finally(() => { if (inCorso === p) inCorso = null; }); return p; };
  /** Porta sulla camicia la scelta `sc` (`prova`: quante volte si è già riprovato a tingere, dopo un file non arrivato). */
  async function applica(sc, prova = 0) {
    const mio = ++giro;
    clearTimeout(riprova);
    const conTessuto = !!(sc.tessuto || sc.polsino_tessuto || (sc.taschino && sc.taschino_tessuto) || sc.fintone_tessuto || sc.interno_collo_tessuto);
    cucendo(true);
    try {
      if (sc.collo === 'italiano' && !sc.taschino && !sc.iniziali && !conTessuto && !sc.asola_colore && !sc.filato_colore && vuoto(stato)) { applicata = { sc, esatta: true }; return; }   // niente da scaricare
      D ||= await leggiOpzioni(palco);
      if (!D || mio !== giro) return;
      const voluto = risolvi(sc, D);
      const T = conTessuto ? await leggiTrame(palco) : null;
      if (mio !== giro) return;
      const tutte = T ? stoffe(sc, T) : null;
      const st = tutte && !tutte.soloPolso ? tutte : null;         // (l'interno del polso da solo non cambia la camicia intera)
      if (vuoto(voluto) && !st && vuoto(stato)) { applicata = { sc, esatta: !conTessuto }; return; }
      prepara();
      // i file ci sono? Se un pezzo manca, al suo posto resta quello di prima
      const nuovo = { ...voluto }, t = tagliaPer(D, scalaFerma() * zoom);
      await Promise.all(['collo', 'taschino'].map(async (n) => {
        const p = voluto[n];
        if (p && p.chiave !== stato[n]?.chiave && !(await immagine(D.indirizzo(p.file, t)))) nuovo[n] = stato[n];
      }));
      // la camicia è proprio la scelta se i pezzi sono quelli voluti (un collo o un taschino il cui file non è arrivato
      // resta quello di prima: revisione del 2026-11-27) e, con un tessuto, se la camicia è tinta con quei tessuti
      const pezziGiusti = ['collo', 'taschino'].every((n) => (nuovo[n]?.chiave || null) === (voluto[n]?.chiave || null));
      let esatta = !conTessuto && pezziGiusti;
      if (st) {
        // La camicia tinta: si rifà se cambiano il collo, il taschino o un tessuto. Se non riesce (un file non arriva,
        // la scheda grafica si è persa): con gli stessi tessuti resta quella di prima; con un tessuto nuovo la camicia
        // torna bianca, perché non mostri un tessuto diverso da quello scritto nel riquadro. E fra poco si riprova.
        const tessuti = `${st.corpo}|${st.polsino}|${st.taschino}|${st.fintone}|${st.internoCollo}`;
        const chiave = `stoffa:${nuovo.collo?.chiave || ''}|${nuovo.taschino ? 1 : 0}|${tessuti}`;
        if (stato.stoffa?.chiave === chiave) nuovo.stoffa = stato.stoffa;
        else {
          const fatta = await tingiCamicia(sc, st, nuovo, T, D).catch(() => null);
          if (mio !== giro) { if (fatta) butta(fatta.tela, fatta.ferma); return; }
          nuovo.stoffa = fatta ? { chiave, ...fatta } : stato.stoffa?.chiave.endsWith('|' + tessuti) ? stato.stoffa : null;
          if (!fatta && prova < 2) riprova = setTimeout(() => { if (mio === giro) parti(sc, prova + 1); }, 2500 * (prova + 1));
        }
        esatta = pezziGiusti && nuovo.stoffa?.chiave === chiave;
      }
      if (nuovo.iniziali) await caratterePronto();
      if (mio !== giro) { if (nuovo.stoffa && nuovo.stoffa !== stato.stoffa) butta(nuovo.stoffa.tela, nuovo.stoffa.ferma); return; }
      const prima = stato.stoffa;
      stato = nuovo;
      applicata = { sc, esatta };
      ferma.mostra(stato);
      preparaAddosso();                    // (la camicia che dondola può essere arrivata mentre si scaricava)
      addosso?.mostra(stato);
      sottoLaTinta();
      for (const [gruppo, l] of lenti) if (l.livello) l.livello.mostra(stato); else lente(gruppo, l);
      stoffa();
      // (le tele di prima servono ancora un attimo alla dissolvenza della stoffa)
      if (prima && prima !== stato.stoffa) setTimeout(() => butta(prima.tela, prima.ferma), DISSOLVE * 3);
    } finally {
      if (mio === giro) cucendo(false);
    }
  }
  ascolta.add((sc) => parti(sc));
  if (ultima) parti(ultima);

  // la fotografia della camicia com'è adesso (vedi fotografaCamicia in cima): l'immagine ferma più grande, sopra la
  // camicia tinta (o i pezzi bianchi) e le iniziali, come sulla pagina
  fotografo = async ({ riquadro, scala, scelta, lente = null }) => {
    const voluta = JSON.stringify(pulisci(scelta));
    // si aspetta il lavoro in corso, che può averne avviato un altro (una scelta arrivata intanto)
    for (let i = 0; i < 8 && inCorso; i++) await inCorso.catch(() => {});
    // la foto è della scelta dell'ordine, non dell'ultima arrivata alla camicia (revisione del 2026-11-27)
    if (!applicata?.esatta || JSON.stringify(applicata.sc) !== voluta) return null;
    const qui = stato;
    // la camicia tinta deve esserci davvero: una tela che il telefono ha svuotato (memoria, scheda grafica ripartita)
    // darebbe la camicia bianca con il nome di un tessuto colorato
    if (qui.stoffa) {
      const t = qui.stoffa.ferma;
      let piena = false;
      try {
        const g = t.getContext('2d');
        for (const [fx, fy] of [[0.5, 0.45], [0.5, 0.65], [0.35, 0.55], [0.65, 0.55]]) {
          if (g.getImageData(Math.floor(t.width * fx), Math.floor(t.height * fy), 1, 1).data[3] > 0) { piena = true; break; }
        }
      } catch { piena = false; }
      if (!t.width || !piena) return null;
    }
    const img = palco.querySelector('img.configura__ferma');
    const voci = (img?.getAttribute('srcset') || '').split(',').map((v) => v.trim().split(/\s+/)).filter((v) => v[0]);
    const grande = voci.sort((a, b) => (parseInt(b[1], 10) || 0) - (parseInt(a[1], 10) || 0))[0]?.[0] || img?.getAttribute('src');
    const fondo = grande ? await immagine(new URL(grande, location.href).href) : null;
    if (!fondo) return null;
    const pezzi = {};
    if (!qui.stoffa) {
      for (const nome of ['collo', 'taschino']) {
        if (!qui[nome]) continue;
        pezzi[nome] = await immagine(D.indirizzo(qui[nome].file, D.taglie[D.taglie.length - 1]));
        if (!pezzi[nome]) return null;
      }
    }
    if (qui.iniziali) await caratterePronto();
    const k = fondo.naturalWidth / 1800;
    /** Un ritaglio [x, y, w, h] del fotogramma, `s` punti di tela per punto. */
    const disegna = ([x, y, w, h], s) => {
      const tela = document.createElement('canvas');
      tela.width = Math.round(w * s); tela.height = Math.round(h * s);
      const g = tela.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(fondo, x * k, y * k, w * k, h * k, 0, 0, tela.width, tela.height);
      const metti = (im, [a, b, c2, d]) => g.drawImage(im, (a - x) * s, (b - y) * s, (c2 - a) * s, (d - b) * s);
      if (qui.stoffa) metti(qui.stoffa.ferma, qui.stoffa.riquadroFermo);
      else for (const nome of ['collo', 'taschino']) if (pezzi[nome]) metti(pezzi[nome], qui[nome].riquadro);
      if (qui.fili) segnaTela(g, qui.fili, D, s, x, y);
      if (qui.iniziali) ricamaTela(g, qui.iniziali, s, x, y);
      return tela;
    };
    const scena = disegna(riquadro, scala);
    let dettaglio = null;
    if (lente && qui.iniziali) {
      const [cx, cy] = qui.iniziali.centro, l = lente.lato;
      dettaglio = disegna([cx - l / 2, cy - l / 2, l, l], lente.scala);
    }
    // (se intanto la scelta è cambiata, questa foto è già vecchia)
    if (stato !== qui) { scena.width = scena.height = 0; return null; }
    return { scena, lente: dettaglio, iniziali: qui.iniziali ? qui.iniziali.centro.slice() : null };
  };

  // la camicia che dondola: arriva quando i suoi pezzi sono scaricati
  // (il suo livello si fa alla prima scelta: finché non si sceglie nulla, la camicia è quella di sempre)
  camicia?.then((c) => {
    if (!c?.veste) return;
    veste = c.veste;
    // con una foto più grande (la finestra è cresciuta) la tela si rifà subito, senza dissolvenza
    veste.vestito((foto) => (telaOra = vuoto(stato) ? null : componi(foto, stato)));
    if (vuoto(stato)) return;
    preparaAddosso();
    addosso.mostra(stato, true);
    sottoLaTinta();
    stoffa();
  }, () => {});

  // lo zoom della guida: servono pezzi più grandi (sul computer, la camicia nitida è quattro volte l'immagine ferma)
  palco.addEventListener('endero:zoom', (e) => { zoom = Math.max(1, +e.detail?.scala || 1); ferma?.ingrandisci(); });
  // il riquadro con lo zoom del telefono: anche lì i pezzi, nella grandezza giusta per il suo zoom
  // (finché non si è scelto nulla lo si ricorda soltanto: il suo livello si fa con la prima scelta, in `lente`)
  document.addEventListener('endero:lente', (e) => {
    const { gruppo, scala } = e.detail || {};
    if (!gruppo) return;
    const l = lenti.get(gruppo) || { scala, livello: null };
    l.scala = scala;
    lenti.set(gruppo, l);
    if (l.livello) l.livello.ingrandisci(); else lente(gruppo, l);
  });
  function lente(gruppo, l) {
    if (l.livello || !D || vuoto(stato)) return;
    l.livello = livello(gruppo, { svg: true, D, scala: () => l.scala });
    l.livello.mostra(stato, true);
  }
  // --- i dettagli da vicino (dettagli.js; proprietario, 2026-12-03): la vista di una parte, tinta come la camicia
  const nessuna = { corpo: '', polsino: '', taschino: '', fintone: '', internoCollo: '', internoPolso: '' };
  const copia = (im) => {
    const c = document.createElement('canvas');
    c.width = im.naturalWidth || im.width; c.height = im.naturalHeight || im.height;
    c.getContext('2d').drawImage(im, 0, 0);
    return c;
  };
  /** Il centro di una parte presa dalla camicia intera, in punti del fotogramma (null: non c'è niente da inquadrare). */
  function centroDi(parte, sc) {
    if (parte === 'interno_collo') return D.interno_collo?.centro || [718.8, 268];
    // (le iniziali: dove si è scelto di metterle, anche prima di scriverle; senza un posto non c'è niente da inquadrare)
    const pos = sc.iniziali?.posizione || sc.posto;
    if (!pos) return null;
    return ((pos === 'collo' && D.colli?.[sc.collo]?.iniziali) || D.iniziali?.[pos])?.centro || null;
  }
  /** La finestra del fotogramma [x0, y0, x1, y1] intorno a una parte: della forma `aspetto`, dentro la camicia nitida
   *  (e dentro la trama, che è un po' più stretta). */
  /** Quale finestra calcolata a parte copre la parte (trame.json, `finestre`): il collo con il collo scelto, il petto
   *  con o senza taschino, il polso. */
  function qualeFinestra(parte, sc) {
    const pos = parte === 'interno_collo' ? 'collo' : sc.iniziali?.posizione || sc.posto;
    if (pos === 'collo') return 'collo-' + (sc.collo && D.colli?.[sc.collo] !== undefined ? sc.collo : D.base?.collo || 'italiano');
    if (pos === 'cuore') return sc.taschino ? 'cuore-taschino' : 'cuore';
    return 'polso';
  }
  /** Fin dove può arrivare la vista di una parte: dentro la camicia nitida (e la trama, un po' più stretta) e dentro la
   *  finestra calcolata a parte, che è poco più grande di ciò che serve. */
  function limiti(parte, sc) {
    const N = (palco.dataset.nitidaRiquadro || '').split(' ').map(Number);
    if (N.length !== 4 || !palco.dataset.nitida) return null;
    const lim = [Math.max(N[0], 452), Math.max(N[1], 0), Math.min(N[2], 961), Math.min(N[3], 944)];
    const P = D.finestre?.[qualeFinestra(parte, sc)];
    if (P) { lim[0] = Math.max(lim[0], P[0]); lim[1] = Math.max(lim[1], P[1]); lim[2] = Math.min(lim[2], P[2]); lim[3] = Math.min(lim[3], P[3]); }
    return lim;
  }
  function finestraDi(parte, sc, o) {
    const c = centroDi(parte, sc), F = FINESTRE[parte], lim = limiti(parte, sc);
    if (!c || !F || !lim) return null;
    const aspetto = Math.min(3, Math.max(0.6, +o.aspetto || 1.3));
    const w = Math.min(o.vicino ? F.vicino : F.largo, lim[2] - lim[0]), h = Math.min(w / aspetto, lim[3] - lim[1]);
    const x0 = Math.round(Math.min(Math.max(c[0] - w / 2, lim[0]), lim[2] - w)), y0 = Math.round(Math.min(Math.max(c[1] - h / 2, lim[1]), lim[3] - h));
    return [x0, y0, Math.round(x0 + w), Math.round(y0 + h)];
  }
  /** Il riquadro che la vista di `parte` inquadra (serve prima della vista: lo zoom parte subito). */
  async function riquadroDi(parte, o = {}) {
    D ||= await leggiOpzioni(palco);
    if (!D) return null;
    const sc = ultima || pulisci(null);
    if (await restaBianca(parte, sc)) return null;
    if (parte === 'interno_polso') return D.primi?.polsino?.riquadro || null;
    if (parte === 'asola' || parte === 'filato') return strettoSu(D.primi?.bottone?.riquadro, o);
    return finestraDi(parte, sc, o);
  }
  /** C'è un tessuto o un colore da mostrare sui primi piani calcolati a parte (polsino, bottone)? */
  const conColore = (sc) => !!(sc.tessuto || sc.polsino_tessuto || sc.fintone_tessuto || sc.interno_polso_tessuto || sc.asola_colore || sc.filato_colore);
  /** La vista di `parte` resterebbe bianca: c'è un tessuto o un colore da mostrare ma non si può tingere (la scheda
   *  grafica non c'è, o le trame non arrivano). Allora niente vista e niente zoom: ingrandita trenta volte, la camicia
   *  bianca è una macchia sfocata (revisione del 2026-12-03). Le iniziali no: sono ricamate sopra, e si vedono. */
  async function restaBianca(parte, sc) {
    if (parte === 'iniziali') return false;
    const serve = parte === 'interno_collo'
      ? !!(sc.tessuto || sc.polsino_tessuto || (sc.taschino && sc.taschino_tessuto) || sc.fintone_tessuto || sc.interno_collo_tessuto)
      : conColore(sc);
    if (!serve) return false;
    const T = await leggiTrame(palco);
    return !T?.macchina();
  }
  /** Ciò che lo zoom inquadra del primo piano del bottone: meno del suo riquadro, con la forma dello spazio in cui si
   *  guarda. Così la vista copre tutto il palco e i suoi bordi sfumati cadono fuori dallo schermo: sotto c'è la
   *  camicia ingrandita venti volte, sgranata, e con un rigato ai lati della vista si vedeva. */
  function strettoSu(r, o) {
    if (!r) return null;
    const aspetto = +o.aspetto || 1, lato = Math.max(r[2] - r[0], r[3] - r[1]) * 0.72;
    const w = aspetto >= 1 ? lato : lato * aspetto, h = aspetto >= 1 ? lato / aspetto : lato;
    const cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2;
    return [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
  }
  /** Un primo piano calcolato a parte (il polsino risvoltato, il bottone con asola e filo), tinto con le scelte. */
  async function vistaPrimo(nome, sc) {
    const P = D.primi?.[nome];
    const foto = P && await immagine(D.file(P.foto));
    if (!foto) return null;
    const colore = conColore(sc);
    const T = colore ? await leggiTrame(palco) : null;
    const PT = T?.primi?.[nome];
    let tela = null;
    if (PT) {
      const st = stoffe(sc, T) || nessuna;
      const delFintone = st.fintone || st.corpo;
      const ids = nome === 'polsino' ? [st.corpo, st.polsino, st.internoPolso] : [st.corpo, delFintone, ''];
      const [base, maschera, zona, campioni] = await Promise.all([
        immagine(T.file(PT.trama)), immagine(T.file(PT.maschera)), PT.zone ? immagine(T.file(PT.zone)) : null,
        Promise.all(ids.map((id) => (id ? immagine(T.stoffa(id)) : null))),
      ]);
      const tingi = T.macchina();
      if (tingi && base && maschera && !ids.some((id, k) => id && !campioni[k])) {
        let zone = null;
        if (nome === 'bottone' && zona) {
          // i fili: l'asola nel suo colore (o tono su tono con il tessuto), il filo del bottone nel suo (o bianco)
          const asola = sc.asola_colore || (delFintone ? coloreMedio(delFintone, campioni[1]) : null);
          zone = { base: zona, pezzi: [], tessere: [asola ? tintaUnita(asola) : null, tintaUnita(sc.filato_colore || FILO_BOTTONE), null] };
        }
        tela = tingi({
          foto, chiave: 'primo:' + nome, base, maschera, pezzi: [], tessere: ids.map((id, k) => tessera(id, campioni[k], T)),
          alMetroUv: T.al_metro_uv, alMetro: (T.al_metro * P.volte) / 2, zone, continua: nome === 'polsino',
        });
      }
    }
    // (con un tessuto o un colore scelti, una foto bianca direbbe il falso: meglio niente, e resta lo zoom sulla
    // camicia com'è. Vale anche dove la scheda grafica non c'è e le trame non si leggono)
    if (colore && !tela) return null;
    return { tela: tela || copia(foto), riquadro: P.riquadro.slice(), fuoco: FUOCO[nome] || [0.5, 0.5] };
  }
  /** Una finestra della camicia intera, da vicino: la camicia nitida (quattro volte l'immagine ferma) con il suo collo
   *  e il suo taschino, tinta lì dentro alla grandezza che serve, e sopra i segni di asola e filo e le iniziali. */
  async function vistaFinestra(parte, sc, o) {
    const Z = finestraDi(parte, sc, o);
    if (!Z) return null;
    const N = palco.dataset.nitidaRiquadro.split(' ').map(Number);
    // Sul palco la vista è più larga di ciò che lo zoom inquadra: i suoi bordi sfumati cadono fuori dallo schermo, o
    // sotto il riquadro del modulo, e la camicia ingrandita che sta sotto (meno fitta) non si vede
    const lim = limiti(parte, sc), mx = o.vicino ? 0 : Math.round((Z[2] - Z[0]) * 0.3), my = o.vicino ? 0 : Math.round((Z[3] - Z[1]) * 0.3);
    const R = [Math.max(lim[0], Z[0] - mx), Math.max(lim[1], Z[1] - my), Math.min(lim[2], Z[2] + mx), Math.min(lim[3], Z[3] + my)];
    const [x0, y0, x1, y1] = R, w = x1 - x0, h = y1 - y0;
    const conTessuto = !!(sc.tessuto || sc.polsino_tessuto || (sc.taschino && sc.taschino_tessuto) || sc.fintone_tessuto || sc.interno_collo_tessuto);
    const T = conTessuto ? await leggiTrame(palco) : null;
    const st = T ? stoffe(sc, T) : null;
    const voluto = risolvi(sc, D);
    const pezzi = ['collo', 'taschino'].map((n) => voluto[n]).filter(Boolean);
    const grande = D.taglie[D.taglie.length - 1];
    // (la trama: quella della finestra calcolata a parte, più fitta; se manca, quella della camicia intera)
    const PF = T?.finestre?.[qualeFinestra(parte, sc)];
    const [nitida, fotoPezzi, come] = await Promise.all([
      immagine(palco.dataset.nitida), Promise.all(pezzi.map((p) => immagine(D.indirizzo(p.file, grande)))),
      st && !st.soloPolso ? (PF ? perFinestra(PF, qualeFinestra(parte, sc), st, T) : perTingere(sc, st, voluto, T)) : null,
    ]);
    if (!nitida || fotoPezzi.some((p) => !p)) return null;
    if (conTessuto && st && !st.soloPolso && !come) return null;
    // quanti punti della tela per punto del fotogramma: quanti ne chiede lo schermo, fra 4 (la camicia nitida) e 20
    const s = Math.min(20, Math.max(4, (+o.punti || 900) / (Z[2] - Z[0])), 2600 / Math.max(w, h));
    const k = nitida.naturalWidth / (N[2] - N[0]);
    const bianca = document.createElement('canvas');
    bianca.width = Math.round(w * s); bianca.height = Math.round(h * s);
    const g = bianca.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(nitida, (x0 - N[0]) * k, (y0 - N[1]) * k, w * k, h * k, 0, 0, bianca.width, bianca.height);
    pezzi.forEach((p, i) => { const [a, b, c, d] = p.riquadro; g.drawImage(fotoPezzi[i], (a - x0) * s, (b - y0) * s, (c - a) * s, (d - b) * s); });
    let tela = bianca;
    if (come) {
      const tingi = T.macchina();
      // (in punti della trama: quella della finestra è `volte / 2` volte il fotogramma)
      const B = PF ? PF.riquadro : T.base.riquadro, m = PF ? PF.volte / 2 : 1;
      tela = tingi ? tingi({ foto: bianca, ...come, finestra: [(x0 - B[0]) * m, (y0 - B[1]) * m, (x1 - B[0]) * m, (y1 - B[1]) * m] }) : null;
      bianca.width = 0;
      if (!tela) return null;
    }
    const sopra = tela.getContext('2d');
    if (voluto.fili) segnaTela(sopra, voluto.fili, D, s, x0, y0);
    if (voluto.iniziali) { await caratterePronto(); ricamaTela(sopra, voluto.iniziali, s, x0, y0); }
    return { tela, riquadro: R, fuoco: [0.5, 0.5] };
  }
  /**
   * La vista da vicino di una parte, com'è con le scelte di adesso.
   * @param {string} parte   'interno_collo' | 'interno_polso' | 'asola' | 'filato' | 'iniziali'
   * @param {object} o       { aspetto: larghezza / altezza del posto in cui si mostra, punti: quanti punti fisici è
   *                         largo, vicino: il posto è piccolo (telefono) }
   * @returns {Promise<{ tela: HTMLCanvasElement, riquadro: number[], fuoco: number[] }|null>}
   */
  async function vista(parte, o = {}) {
    try {
      D ||= await leggiOpzioni(palco);
      if (!D) return null;
      const sc = ultima || pulisci(null);
      if (await restaBianca(parte, sc)) return null;
      if (parte === 'interno_polso') return await vistaPrimo('polsino', sc);
      if (parte === 'asola' || parte === 'filato') return await vistaPrimo('bottone', sc);
      if (parte === 'interno_collo' || parte === 'iniziali') return await vistaFinestra(parte, sc, o);
    } catch (e) { console.error(e); }
    return null;
  }
  /**
   * Il film di una parte: il polsino che si apre e si risvolta (proprietario, 2026-12-03: «un'animazione che fa aprire
   * il polso e lo risvolta così da far capire che stiamo guardando l'interno»). Sono fotogrammi calcolati con Blender
   * (camicia/opzioni/dettagli.py polsino-film), a tempi uguali: il primo è il polsino chiuso com'è sulla camicia,
   * l'ultimo è il primo piano fermo. Ognuno si tinge come il primo piano, con le scelte di adesso.
   * Risponde appena è pronto il primo fotogramma: gli altri arrivano uno dopo l'altro, senza fermare la pagina.
   * @param {string} parte        'interno_polso' (le altre parti non hanno un film)
   * @param {() => boolean} vivo  falso quando il film non serve più: si smette di tingere
   * @returns {Promise<{ n: number, larga: number, alta: number, fotogrammi: Array, tutti: Promise<boolean>, butta: () => void, fuoco: number[] }|null>}
   *          `fotogrammi[i]`: { img, x, y, w, h } da disegnare; `tutti`: vero quando ci sono tutti; `fuoco`: dove
   *          guardare all'inizio, dove il riquadro lo ritaglia
   */
  async function film(parte, vivo = () => true) {
    try {
      if (parte !== 'interno_polso' || ridotto.matches) return null;
      D ||= await leggiOpzioni(palco);
      const F = D?.primi?.polsino?.film;
      if (!F) return null;
      const sc = ultima || pulisci(null);
      // (la stessa regola del primo piano fermo: con una scelta qualunque di colore si tinge, anche di bianco)
      const colore = conColore(sc);
      const T = colore ? await leggiTrame(palco) : null;
      const PT = T?.primi?.polsino?.film;
      if (colore && !PT) return null;
      const st = (T && stoffe(sc, T)) || nessuna;
      const ids = [st.corpo, st.polsino, st.internoPolso];
      const [fogli, base, maschera, campioni] = await Promise.all([
        Promise.all(F.foto.map((f) => immagine(D.file(f)))),
        PT ? immagine(T.file(PT.trama)) : null, PT ? immagine(T.file(PT.maschera)) : null,
        Promise.all(ids.map((id) => (PT && id ? immagine(T.stoffa(id)) : null))),
      ]);
      if (fogli.some((x) => !x) || !vivo()) return null;
      /** Dove sta il fotogramma `i` nei fogli della foto bianca. */
      const bianco = (i) => {
        const k = i % F.per_foglio;
        return { img: fogli[Math.floor(i / F.per_foglio)], x: (k % F.colonne_foto) * F.larga, y: Math.floor(k / F.colonne_foto) * F.alta, w: F.larga, h: F.alta };
      };
      const fotogrammi = [];
      let buttato = false;
      const butta = () => { buttato = true; for (const f of fotogrammi) if (f.img.tagName === 'CANVAS') f.img.width = f.img.height = 0; fotogrammi.length = 0; };
      if (!PT) {
        for (let i = 0; i < F.n; i++) fotogrammi.push(bianco(i));
        return { n: F.n, larga: F.larga, alta: F.alta, fotogrammi, tutti: Promise.resolve(true), butta, fuoco: FUOCO_FILM.polsino };
      }
      const tingi = T.macchina();
      if (!tingi || !base || !maschera || ids.some((id, k) => id && !campioni[k])) return null;
      const tessere = ids.map((id, k) => tessera(id, campioni[k], T));
      const R = D.primi.polsino.riquadro;
      const [cw, ch] = PT.cella, lato = cw + 2 * PT.bordo, alto = ch + 2 * PT.bordo;
      const uno = document.createElement('canvas');
      uno.width = F.larga; uno.height = F.alta;
      const g = uno.getContext('2d');
      /** Tinge il fotogramma `i`: falso se non si può. */
      const tinto = (i) => {
        const b = bianco(i);
        g.drawImage(b.img, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h);
        // (la sua casella nel foglio della trama, in punti della trama)
        const x0 = (i % PT.colonne) * lato + PT.bordo, y0 = Math.floor(i / PT.colonne) * alto + PT.bordo;
        const tela = tingi({
          foto: uno, chiave: 'film:polsino', base, maschera, pezzi: [], tessere, alMetroUv: T.al_metro_uv, alMetro: (T.al_metro * cw) / (R[2] - R[0]),
          finestra: [x0, y0, x0 + cw, y0 + ch], continua: true,
        });
        if (!tela) return false;
        fotogrammi.push({ img: tela, x: 0, y: 0, w: tela.width, h: tela.height });
        return true;
      };
      if (!tinto(0)) return null;
      const tutti = (async () => {
        for (let i = 1; i < F.n; i++) {
          // (due per volta, poi la pagina respira: il primo fotogramma è già sullo schermo)
          if (i % 2) await new Promise((fatto) => setTimeout(fatto, 0));
          if (buttato || !vivo() || !tinto(i)) { uno.width = uno.height = 0; return false; }
        }
        uno.width = uno.height = 0;
        return true;
      })();
      return { n: F.n, larga: F.larga, alta: F.alta, fotogrammi, tutti, butta, fuoco: FUOCO_FILM.polsino };
    } catch (e) { console.error(e); }
    return null;
  }
  /** Scarica in anticipo ciò che serve al polsino che si risvolta: il primo piano fermo, i fotogrammi del film e, se
   *  la camicia ha già un tessuto, trama e maschera del film (le trame a quel punto sono già lette). Il film deve
   *  essere pronto entrando nella voce; dettagli.js lo chiede quando la voce «Interno polso» si avvicina allo schermo. */
  async function prepara0() {
    D ||= await leggiOpzioni(palco);
    const P = D?.primi?.polsino;
    if (!P) return;
    immagine(D.file(P.foto));
    if (!P.film || ridotto.matches) return;
    for (const f of P.film.foto) immagine(D.file(f));
    const sc = ultima || pulisci(null);
    if (!(sc.tessuto || sc.polsino_tessuto || sc.interno_polso_tessuto)) return;
    const T = await leggiTrame(palco);
    const PT = T?.primi?.polsino?.film;
    if (PT) { immagine(T.file(PT.trama)); immagine(T.file(PT.maschera)); }
  }

  // per i controlli (tools/prova-vesti.js)
  if (new URLSearchParams(location.search).has('manuale')) window.__vesti = { get stato() { return stato; }, get zoom() { return zoom; }, get cucendo() { return lavori ? 1 : 0; } };
  return { vista, riquadroDi, film, anticipa: prepara0 };
}
