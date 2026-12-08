// La guida alle misure del configuratore (proprietario, 2026-11-21 e 22). Il cliente misura la camicia che gli sta
// meglio, abbottonata e stesa su un tavolo:
// - entrando, ogni volta, una finestra in vetro con i passi; si chiude con «Inizia» e si riapre da «Come misurare»;
// - quando entra in un campo di misura (clic, dito, tasto Tab) la camicia smette di dondolare (leggera.js, `ferma`)
//   e la pagina fa uno zoom sulla zona in cui si misura, dove si disegna un tratteggio blu sottile. Per spalla e
//   lunghezza dietro la camicia prima si gira e mostra il retro (un breve video calcolato con Blender,
//   camicia/guide/retro.py). Passando a un'altra misura lo zoom scivola sulla zona nuova; uscendo dalle misure torna
//   indietro, la camicia si rigira di fronte e risponde di nuovo alla mano. La frase su dove misurare non si vede
//   (proprietario, 2026-11-22: «Non serve»): resta per chi usa un lettore di schermo;
// - dove la camicia non resta accanto ai campi (telefono, tablet, finestre strette) sopra il campo compare un riquadro
//   con lo zoom sulla zona e il tratteggio, che resta in vista anche con la tastiera aperta.
// Le linee sono calcolate sulla camicia vera, in Blender (camicia/guide/linee.py): punti del fotogramma 1800 x 1000,
// lo stesso dell'immagine ferma. Con il movimento ridotto niente giro, zoom animato né linee che si disegnano.
// Lo zoom ha tre misure: il proprietario ha scelto la forte («Mi piace forte», 2026-11-22), che è quella normale;
// ?zoom=a (leggero) e ?zoom=b (di mezzo) restano per confrontarle.
// Dal 2026-11-26 la guida vale solo per le misure: nel passo Camicia non ci sono più zoom né contorni delle parti
// (proprietario: «quando sono nella sezione CAMICIA, non ci sono zoom e evidenziamenti»; per un giorno c'erano stati).
// Nel passo Misure, mentre la guida è aperta, la camicia è quella bianca di riferimento e si fa più trasparente,
// «così i tratteggi si vedono meglio» (parole sue): sopra di lei si stende un velo, che è la parete senza la camicia
// (lo stesso pezzo che usa leggera.js). Quanto: fra tre misure provate il 27 ha scelto la più trasparente («C · Molto
// trasparente»). I pezzi scelti nel passo Camicia (vesti.js: collo, taschino, iniziali) restano sulla camicia
// anche dentro lo zoom, bianchi: la guida dice a vesti.js quanto ingrandisce (`endero:zoom`), quando la camicia è
// girata di spalle (`data-girata` sul palco: i pezzi davanti non si vedono) e dove sta il riquadro del telefono
// (`endero:lente`).
// Dal 2026-12-03 (proprietario: interno collo, interno polso, asola, filato e iniziali si vedono da vicino mentre si
// scelgono) lo zoom del palco serve anche al passo Camicia: lo comanda dettagli.js, con `inquadra` e `lascia`.
// Dal 2026-12-04 nel passo Misure la camicia sta stesa su un tavolo, vista dall'alto, come la misura il cliente
// (proprietario: «compare un tavolo di legno (moderno ed elegante) la camicia si poggia sopra senza gruccia, vista
// dall'alto e da questa vista poi partono i zoom in misura per misura»; le misure sono «retta punto-punto»: «Non c'è
// nessuno dentro la camicia quindi come può prendere misure circolari»). Entrando nel passo un film breve la porta dalla
// gruccia al tavolo (`stendi`), uscendone torna appesa (`appendi`): li chiama scheda.js. Tutto ciò che la guida mostra
// (immagini ferme davanti e dietro, il giro sul tavolo, le viste nitide, le linee) è calcolato su quella scena
// (camicia/tavolo/) e arriva dal palco in `data-tavolo`. Sul tavolo la camicia è quella bianca di riferimento, senza i
// pezzi scelti nel passo Camicia; il velo che la rende più trasparente durante lo zoom è il tavolo vuoto. Ciò che qui
// sopra si dice della camicia appesa (il retro, la parete come velo, i pezzi di vesti.js dentro lo zoom) vale per com'era
// fino al 3 dicembre.

import { finestraAperta, finestraChiusa, voceFinestraTolta } from './cronologia.mjs';
import { ROTELLA, attese } from './rotella.mjs';

const ridotto = matchMedia('(prefers-reduced-motion: reduce)');
/** I campi che aprono la guida: le misure. */
const CAMPO = '.misura[data-guida]';
// Quanto il tavolo vuoto vela la camicia mentre la guida è aperta (0 niente, 1 la camicia sparisce). Sulla parete blu
// il proprietario aveva scelto 0,6 («C · Molto trasparente», 2026-11-27); sul tavolo, provate le tre misure ai loro
// indirizzi (?velo=a niente, ?velo=b leggero, ?velo=c quello della parete), il 2026-12-04 ha scelto di nuovo la più
// forte («Velo forte»; noi avevamo proposto niente velo: non riproporlo). Gli indirizzi restano per i confronti.
const VELI = { a: 0, b: 0.25, c: 0.6 };
const VELO = VELI[new URLSearchParams(location.search).get('velo')] ?? VELI.c;
const SVG = 'http://www.w3.org/2000/svg';

// quanto si ingrandisce al più sul computer, e quanto è grande al minimo la zona inquadrata (punti del fotogramma)
// (stesa sul tavolo la camicia si vede al 92% di quando è appesa, SCALA in camicia/tavolo/tavolo.py: i numeri del
// 22 novembre, 1,6 e 465, 2,2 e 345, 3 e 250, divisi e moltiplicati per 0,92)
const ZOOM = { a: { massimo: 1.75, minimo: 430 }, b: { massimo: 2.4, minimo: 315 }, c: { massimo: 3.25, minimo: 230 } };
const zoom = ZOOM[new URLSearchParams(location.search).get('zoom')] || ZOOM.c;
const ATTORNO = 1.3;           // intorno alla linea, un terzo di camicia in più: le maniche ai lati del torace, il colletto
const DURATA = 1100;           // lo zoom sul palco, in millisecondi (la curva sta nel CSS)
const SCIVOLA = 750;           // lo zoom nel riquadro del telefono
const SFUMA = 450;             // la camicia torna appesa: il tavolo sfuma (lo stesso tempo sta nel CSS)
const ATTESA = 350;            // se si aspetta più di così (la rete) compare la rotella «filo che cuce», come nel passo Camicia
const RETRO = 12000;           // quanto si aspetta la camicia da dietro prima di rinunciare a girarla
// ?rotella: la prova della rotella per chi ha la rete buona (il proprietario le cose le giudica provandole). La prima
// volta che la camicia va sul tavolo, la prima volta che si gira e la prima immagine di ogni lato nel riquadro del
// telefono si fanno aspettare tre secondi, come con la rete lenta.
const PROVA_ROTELLA = new URLSearchParams(location.search).has('rotella') ? 3000 : 0;
// il tratteggio, in punti dello schermo qualunque sia lo zoom: fine come una linea di cartamodello, ma che si vede
// (proprietario, 2026-11-22: «più visibile, leggermente luminosa e 1.5 più spessa»: da 1,5 a 2,25 punti), con un
// alone di luce blu (LUCE: due ombre senza spostamento, una stretta e una larga)
const TRATTO = { largo: 2.25, pieno: 7, vuoto: 5, nascostoLargo: 1.5, nascostoPieno: 3, nascostoVuoto: 5, capo: 3.9, bordoCapo: 1.5 };
const LUCE = [[2.5, 'rgba(110, 165, 255, 0.95)'], [7, 'rgba(45, 105, 255, 0.5)']];

/** Sposta la pagina di `di` punti: lo fa src/sito.js, passando dallo scorrimento morbido (che se no lo annullerebbe). */
const scorri = (di, subito = false) => document.dispatchEvent(new CustomEvent('endero:scorri', { detail: { di, subito } }));

/** Ferma la pagina sotto una finestra: lo scorrimento morbido sta in src/sito.js, che ascolta questo avviso. */
function blocca(si) {
  document.documentElement.classList.toggle('dialogo-aperto', si);
  document.dispatchEvent(new CustomEvent('endero:blocca', { detail: si }));
}

/**
 * La finestra dei passi. Si apre da sola a ogni visita (scelta del proprietario) e si riapre da «Come misurare».
 * Restituisce una promessa che si compie quando la si chiude la prima volta: fino ad allora la camicia non saluta.
 * Con ?senza-passi in fondo all'indirizzo non si apre da sola (per i controlli automatici).
 */
export function passi() {
  const finestra = document.getElementById('come-misurare');
  if (!finestra || typeof finestra.showModal !== 'function') return Promise.resolve();
  const apri = () => {
    if (finestra.open) return;
    finestra.showModal();
    blocca(true);
    // una voce di cronologia: il tasto Indietro del browser (il gesto, sul telefono) chiude la finestra
    finestraAperta();
  };
  finestra.addEventListener('close', () => { blocca(false); finestraChiusa(); });
  addEventListener('popstate', () => { if (finestra.open && voceFinestraTolta()) finestra.close(); });
  for (const b of document.querySelectorAll('[data-apri-passi]')) b.addEventListener('click', apri);
  if (new URLSearchParams(location.search).has('senza-passi')) return Promise.resolve();
  const chiusa = new Promise((fatto) => finestra.addEventListener('close', () => fatto(), { once: true }));
  apri();
  return chiusa;
}

/** Un elemento SVG con i suoi attributi. */
function crea(nome, attributi = {}) {
  const el = document.createElementNS(SVG, nome);
  for (const [k, v] of Object.entries(attributi)) el.setAttribute(k, v);
  return el;
}
/**
 * Il tracciato di un tratto: una curva morbida che passa per tutti i punti (Catmull-Rom, scritta come curve di Bézier),
 * non una spezzata. Così la linea segue il tessuto e le cuciture senza angoli (proprietario, 2026-11-24: la linea era
 * «un po' troppo rigida»).
 */
function tracciato(t) {
  const p = t.punti;
  if (p.length < 3) return p.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('') + (t.chiuso ? 'Z' : '');
  const n = p.length;
  const a = (i) => (t.chiuso ? p[(i + n) % n] : p[Math.min(Math.max(i, 0), n - 1)]);
  const r = (v) => Math.round(v * 10) / 10;
  let d = `M${p[0][0]} ${p[0][1]}`;
  for (let i = 0; i < (t.chiuso ? n : n - 1); i++) {
    const [p0, p1, p2, p3] = [a(i - 1), a(i), a(i + 1), a(i + 2)];
    d += `C${r(p1[0] + (p2[0] - p0[0]) / 6)} ${r(p1[1] + (p2[1] - p0[1]) / 6)} ${r(p2[0] - (p3[0] - p1[0]) / 6)} ${r(p2[1] - (p3[1] - p1[1]) / 6)} ${p2[0]} ${p2[1]}`;
  }
  return d + (t.chiuso ? 'Z' : '');
}
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;

/**
 * La zona da inquadrare intorno alla linea (il suo riquadro, in punti del fotogramma), con la forma `aspetto`
 * (larghezza / altezza): un terzo più grande della linea, mai sotto `zoom.minimo`, dentro il fotogramma.
 * Restituisce [x, y, larghezza, altezza].
 */
function zona([x0, y0, x1, y1], aspetto, minimo = zoom.minimo) {
  let w = Math.max(1, (x1 - x0) * ATTORNO);
  let h = Math.max(1, (y1 - y0) * ATTORNO);
  const grande = Math.max(w, h);
  if (grande < minimo) { w *= minimo / grande; h *= minimo / grande; }
  if (w / h > aspetto) h = w / aspetto; else w = h * aspetto;
  if (w > 1800) { w = 1800; h = w / aspetto; }
  if (h > 1000) { h = 1000; w = h * aspetto; }
  const x = Math.min(Math.max((x0 + x1) / 2 - w / 2, 0), Math.max(0, 1800 - w));
  const y = Math.min(Math.max((y0 + y1) / 2 - h / 2, 0), Math.max(0, 1000 - h));
  return [x, y, w, h];
}

/**
 * Disegna la linea di una misura dentro `svg` (che misura in punti del fotogramma): un tratteggio blu sottile che si
 * disegna dall'inizio alla fine; le parti nascoste (dietro una manica, sul retro) più fini e trasparenti; ai due capi
 * un punto piccolo. `u`: quanti punti del fotogramma fa un punto dello schermo, così il tratto resta sottile a ogni zoom.
 */
function disegnaLinea(svg, misura, chiave, u) {
  svg.replaceChildren();
  const gruppo = crea('g', { class: 'linea' + (ridotto.matches ? '' : ' linea--si-disegna') });
  const defs = crea('defs');
  misura.tratti.forEach((t, i) => {
    const d = tracciato(t);
    // la maschera che scopre il tratteggio un po' alla volta (pathLength 1: la stessa durata per ogni tratto)
    const id = `scopri-${chiave}-${i}`;
    const maschera = crea('mask', { id, maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: 1800, height: 1000 });
    maschera.append(crea('path', { d, pathLength: 1, class: 'linea__scopri', 'stroke-width': r1(16 * u) }));
    defs.append(maschera);
    const [largo, pieno, vuoto] = t.visibile ? [TRATTO.largo, TRATTO.pieno, TRATTO.vuoto] : [TRATTO.nascostoLargo, TRATTO.nascostoPieno, TRATTO.nascostoVuoto];
    gruppo.append(crea('path', {
      d, class: t.visibile ? 'linea__tratto' : 'linea__tratto linea__tratto--nascosto', mask: `url(#${id})`,
      'stroke-width': r2(largo * u), 'stroke-dasharray': `${r2(pieno * u)} ${r2(vuoto * u)}`,
    }));
  });
  for (const [x, y] of misura.capi || []) gruppo.append(crea('circle', { cx: x, cy: y, r: r2(TRATTO.capo * u), 'stroke-width': r2(TRATTO.bordoCapo * u), class: 'linea__capo' }));
  // la luce intorno al tratteggio: le misure del filtro stanno nei punti del fotogramma, come il resto
  gruppo.style.filter = LUCE.map(([raggio, colore]) => `drop-shadow(0 0 ${r2(raggio * u)}px ${colore})`).join(' ');
  svg.append(defs, gruppo);
}

/** Aspetta la fine della transizione della trasformazione di `el` (o al più `ms` millisecondi). */
const finoAllaFine = (el, ms) => new Promise((fatto) => {
  const via = () => { clearTimeout(t); el.removeEventListener('transitionend', fine); fatto(); };
  const fine = (e) => { if (e.target === el && e.propertyName === 'transform') via(); };
  const t = setTimeout(via, ms);
  el.addEventListener('transitionend', fine);
});

/**
 * @param {HTMLElement} palco     il palco della camicia, con i dati della guida (data-guide, data-dietro, …)
 * @param {Promise} camicia       quella di leggera(): si compie con { ferma, riparti }, o niente se la camicia non si muove
 */
export function guida(palco, camicia) {
  if (!document.querySelector(CAMPO)) return null;
  // il riquadro in vetro: lo zoom inquadra la camicia nello spazio libero alla sua sinistra
  const scheda = () => document.querySelector('.configura__scheda') || document.querySelector(CAMPO)?.closest('form') || palco;
  const sulPalco = () => getComputedStyle(palco).position === 'sticky';

  // la camicia stesa sul tavolo (camicia/tavolo/, gli indirizzi li mette il build): senza, la guida non c'è
  let T = null;
  try { T = JSON.parse(palco.dataset.tavolo || 'null'); } catch { T = null; }
  if (!T?.davanti || !T.guide) T = null;
  const sezione = palco.closest('.configura');
  const telefono = matchMedia('(max-width: 599px)');     // dove il palco mostra la fascia verticale del fotogramma
  const risparmio = !!navigator.connection?.saveData;

  // le linee: si scaricano quando la pagina è ferma, o al primo campo (se la rete cade, il campo dopo riprova)
  let dati = null;
  const linee = () => (dati ||= T
    ? fetch(T.guide).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status)))).catch(() => { dati = null; return null; })
    : Promise.resolve(null));
  /** Che cosa mostra un campo: la sua chiave, la vista e la sua linea. */
  const chiave = (m) => m.dataset.guida;
  const versoDi = (m) => (m.dataset.vista === 'dietro' ? 'dietro' : 'davanti');
  const lineaDi = (m) => linee().then((d) => d?.misure?.[m.dataset.guida] || null);
  // il velo: il tavolo senza la camicia, nel suo riquadro del fotogramma ([x0, y0, x1, y1])
  const VUOTO = T?.vuoto && T.vuotoRiquadro?.length === 4 ? T.vuotoRiquadro : null;
  palco.style.setProperty('--velo', VELO);
  if (T?.ombra) sezione?.style.setProperty('--tavolo-in-ombra', T.ombra);
  // le immagini si scaricano prima che servano: quando la pagina è ferma la camicia stesa e il film che ce la porta,
  // poi le viste nitide per lo zoom (queste solo dove la camicia sta accanto ai campi: sul telefono non servono. Un
  // «no» per questo non si ricorda: se la finestra si allarga o il tablet si gira, le si scarica allora)
  const pronte = {};
  const scarica = (indirizzo) => (!indirizzo ? Promise.resolve(false)
    : (pronte[indirizzo] ||= (() => { const im = new Image(); im.src = indirizzo; return im.decode().then(() => im.naturalWidth > 0, () => { delete pronte[indirizzo]; return false; }); })()));
  // (le due immagini nitide del palco prendono l'indirizzo solo qui: con l'indirizzo scritto dalla nascita il browser
  // le scaricava anche sul telefono, dove non servono, e a chi ha chiesto di risparmiare dati; revisione del 2026-12-04)
  const scaricaNitida = (verso = 'davanti') => {
    const indirizzo = verso === 'dietro' ? T?.nitidaDietro : T?.nitida;
    if (!sulPalco() || !indirizzo || !T.riquadro) return Promise.resolve(false);
    return scarica(indirizzo).then((si) => {
      const im = verso === 'dietro' ? nitidaDietro : nitida;
      if (!si || !im) return si;
      if (im.getAttribute('src') !== indirizzo) im.src = indirizzo;
      return im.decode().then(() => true, () => false);
    });
  };
  /** L'immagine della camicia stesa che il palco mostra adesso: la fascia verticale sul telefono, se no il fotogramma. */
  const stesaOra = () => (telefono.matches && T.telefono ? (devicePixelRatio > 1.5 && T.telefono2x) || T.telefono : (devicePixelRatio > 1.2 && T.davanti2x) || T.davanti);
  const filmOra = () => (telefono.matches && T.stendiTelefono ? T.stendiTelefono : T.stendi);
  if (T) (window.requestIdleCallback || ((f) => setTimeout(f, 2500)))(() => {
    // chi ha chiesto al browser di risparmiare dati non scarica niente in anticipo: tutto arriva quando serve, con la rotella
    if (risparmio) return;
    // (qui, fermi sul passo Camicia, solo ciò che serve a «Continua»: le linee, la camicia stesa, il film. Ciò che
    // serve dentro le Misure, viste nitide, camicia da dietro, video del giro, parte quando la camicia va sul tavolo:
    // chi non ci arriva non lo scarica)
    linee();
    scarica(stesaOra()).then(() => { if (!ridotto.matches) preparaFilm(); });
  });
  // la prova della rotella: la prima volta che si passa da `dove`, tre secondi di attesa finta
  const provate = new Set();
  const attesaFinta = (dove) => (PROVA_ROTELLA && !provate.has(dove) ? (provate.add(dove), new Promise((f) => setTimeout(f, PROVA_ROTELLA))) : null);

  // la camicia che si muove arriva quando i suoi pezzi sono scaricati: se intanto una guida è aperta, si ferma subito
  let controllo = null;
  let aperta = null;             // il campo (.misura) della guida in vista
  camicia.then((c) => { controllo = c || null; if (controllo && (sulTavolo || dettaglio || (aperta && sulPalco()))) controllo.ferma(); }, () => {});
  let turno = 0;                 // ogni guida nuova annulla i passi rimasti a quella di prima

  // ------------------------------------------------------------ sul palco (computer: la camicia resta accanto ai campi)
  // Sopra la camicia appesa stanno i livelli del tavolo: la camicia stesa (davanti in su), il film che ce la porta, le
  // sue viste nitide per lo zoom, la camicia girata (dietro in su), il video del giro sul tavolo, il velo e le linee.
  // Si ingrandiscono insieme, con la stessa trasformazione (--zoom, nel CSS). I pezzi che si muovono (leggera.js) e
  // quelli scelti nel passo Camicia (vesti.js) intanto non si vedono.
  let svg = null, inGiro = null, retro = null, nitida = null, nitidaDietro = null, tavola = null, film = null;   // inGiro: il video del giro usato per ultimo
  let vista = 'davanti';
  const ferma = () => palco.querySelector('.configura__ferma');
  const immagine = (classe, indirizzo = '') => {
    const im = Object.assign(document.createElement('img'), { alt: '', className: classe, decoding: 'async', draggable: false });
    im.setAttribute('aria-hidden', 'true');
    im.hidden = true;
    if (indirizzo) im.src = indirizzo;
    return im;
  };
  const preparaPalco = () => {
    if (svg) return;
    svg = crea('svg', { class: 'configura__linee', viewBox: '0 0 1800 1000', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    // la camicia stesa: come l'immagine ferma, il fotogramma intero o, sul telefono, la sua fascia verticale
    const quadro = document.createElement('picture');
    if (T?.telefono) quadro.append(Object.assign(document.createElement('source'), { media: telefono.media, srcset: `${T.telefono} 750w` + (T.telefono2x ? `, ${T.telefono2x} 1500w` : ''), sizes: '100vw' }));
    tavola = immagine('configura__tavola');
    if (T) {
      tavola.sizes = ferma()?.sizes || '100vw';
      tavola.srcset = `${T.davanti} 1800w` + (T.davanti2x ? `, ${T.davanti2x} 3600w` : '');
      tavola.src = T.davanti;
    }
    quadro.append(tavola);
    // la camicia a grandezza quadrupla nel suo riquadro (camicia/tavolo/produci.py), davanti e dietro
    if (T?.riquadro?.length === 4) {
      const [x0, y0, x1, y1] = T.riquadro;
      palco.style.setProperty('--nx', x0 / 1800); palco.style.setProperty('--ny', y0 / 1000);
      palco.style.setProperty('--nw', (x1 - x0) / 1800); palco.style.setProperty('--nh', (y1 - y0) / 1000);
    }
    // (con l'indirizzo solo se è già stata scaricata: se no lo mette `scaricaNitida` quando serve)
    nitida = immagine('configura__nitida configura__nitida--ritaglio', T?.riquadro && pronte[T.nitida] ? T.nitida : '');
    nitidaDietro = T?.riquadro && T.nitidaDietro ? immagine('configura__nitida configura__nitida--ritaglio', pronte[T.nitidaDietro] ? T.nitidaDietro : '') : null;
    // il velo sopra la camicia, sotto le linee: il tavolo vuoto, stesso posto e stesso zoom della camicia stesa
    let velo = null;
    if (VUOTO) {
      velo = Object.assign(document.createElement('div'), { className: 'configura__velo' });
      velo.setAttribute('aria-hidden', 'true');
      const im = Object.assign(document.createElement('img'), { alt: '', decoding: 'async', draggable: false, src: T.vuoto });
      Object.assign(im.style, { left: `${VUOTO[0] / 18}%`, top: `${VUOTO[1] / 10}%`, width: `${(VUOTO[2] - VUOTO[0]) / 18}%`, height: `${(VUOTO[3] - VUOTO[1]) / 10}%` });
      velo.append(im);
    }
    palco.querySelector('.configura__invito').before(...[quadro, nitida, nitidaDietro, velo, svg].filter(Boolean));
  };
  /** Il film della camicia che si stende: l'elemento c'è prima che serva, così il browser lo scarica. */
  function preparaFilm() {
    if (!T?.stendi) return null;
    preparaPalco();
    if (!film) {
      film = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto', className: 'configura__stendi', hidden: true });
      film.setAttribute('aria-hidden', 'true');
      film.disablePictureInPicture = true;
      tavola.closest('picture').after(film);
    }
    const indirizzo = filmOra();
    if (!film.src.endsWith(indirizzo)) { film.src = indirizzo; film.load(); }
    return film;
  }
  /** Un video del giro, sopra la camicia, con le misure dell'immagine ferma: parte quando è pronto, finisce e basta.
   *  `parte` si chiama quando il primo fotogramma è sullo schermo (o quando si rinuncia al video). */
  // (uno per indirizzo, il giro e il ritorno: così tutti e due si scaricano prima che servano, e nessuno dei due si
  // butta via quando parte l'altro)
  const filmati = {};
  const filmato = (indirizzo) => (filmati[indirizzo] ||= (() => {
    const v = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto', className: 'configura__giro', hidden: true });
    v.setAttribute('aria-hidden', 'true');
    v.src = indirizzo;
    return v;
  })());
  // (spento, un video torna al primo fotogramma: la volta dopo riparte da lì, senza far vedere per un attimo l'ultimo)
  const spegni = (v) => { v.pause(); v.hidden = true; try { if (v.currentTime) v.currentTime = 0; } catch { /* non ancora pronto */ } };
  const spegniFilmati = () => Object.values(filmati).forEach(spegni);
  const retroOra = () => (devicePixelRatio > 1.2 && T.dietro2x) || T.dietro;
  /** Ciò che serve per girare la camicia si scarica appena il resto è arrivato: così al primo campo di spalle non c'è
   *  da aspettare (proprietario, 2026-12-04: aspettava proprio lì). Con il risparmio dati no: c'è la rotella. */
  function anticipa() {
    if (!T?.dietro || risparmio) return;
    // sul telefono servono solo le due immagini del riquadro sopra il campo (quella davanti è il fotogramma intero,
    // non la fascia verticale che il palco ha già scaricato: senza questo il primo campo toccato aspettava)
    if (!sulPalco()) { scarica(T.davanti).then(() => scarica(T.dietro)); return; }
    scarica(retroOra());
    if (!ridotto.matches) for (const f of [T.giro, T.ritorno]) if (f) filmato(f);
  }
  const suona = (indirizzo, parte = () => {}) => new Promise((fatto) => {
    const video = filmato(indirizzo);
    for (const v of Object.values(filmati)) if (v !== video) spegni(v);
    if (!video.isConnected) svg.before(video);
    inGiro = video;
    let partito = false;
    // se il video non parte (rete, risparmio energetico), dopo tre secondi si va avanti senza; partito, si aspetta
    // la sua fine (con mezzo secondo di riserva, se 'ended' non arrivasse)
    let scaduto = setTimeout(() => finito(), 3000);
    const via = () => {
      if (partito) return;
      partito = true;
      clearTimeout(scaduto);
      scaduto = setTimeout(() => finito(), ((video.duration || 1) - video.currentTime) * 1000 + 500);
      video.style.opacity = '';
      parte();
    };
    const finito = () => { clearTimeout(scaduto); video.removeEventListener('ended', finito); video.removeEventListener('playing', via); via(); clearTimeout(scaduto); fatto(); };
    video.addEventListener('ended', finito);
    video.addEventListener('playing', via, { once: true });
    try { if (video.currentTime) video.currentTime = 0; } catch { /* non ancora pronto: parte dall'inizio comunque */ }
    video.style.opacity = '0';                  // in pagina ma invisibile finché il primo fotogramma non c'è
    video.hidden = false;
    video.play().catch(finito);
  });
  const fotoRetro = () => {
    if (!retro) {
      retro = immagine('configura__retro', retroOra());
      nitida.after(retro);                     // sopra la camicia nitida davanti, sotto quella dietro
    }
    // vero se la camicia da dietro è pronta; se non arriva in tempo (rete lenta) o non c'è, la camicia non si gira.
    // Dal 2026-12-04 intanto c'è la rotella, quindi si aspetta di più (prima tre secondi, e poi niente: chi aveva
    // toccato «Spalla» con la rete lenta non vedeva succedere nulla)
    // (un'immagine che non si è potuta scaricare si butta: il prossimo campo di spalle la chiede di nuovo)
    const questa = retro;
    const pronta = questa.decode().then(() => questa.naturalWidth > 0, () => { if (retro === questa) { questa.remove(); retro = null; } return false; });
    return Promise.race([pronta, new Promise((fatto) => setTimeout(() => fatto(false), RETRO))]);
  };
  // La camicia si gira un giro alla volta, verso la vista chiesta per ultima: chi passa in fretta da un campo all'altro
  // non la lascia mai a metà né di spalle sotto la linea di una misura davanti. Un giro cominciato finisce; poi, se
  // intanto è stata chiesta l'altra vista, si gira di nuovo. Si gira sempre senza zoom.
  let desiderata = 'davanti';
  let girando = null;
  let ruota = false;             // la camicia si sta girando davvero (non solo aspetta l'immagine del retro)
  // ogni volta che la camicia lascia il tavolo o ci torna, i giri di prima non contano più: un giro cominciato allora,
  // quando il suo video finisce, non tocca niente (revisione del 2026-12-04: «Indietro» e subito «Continua» mentre la
  // camicia si girava la lasciavano di spalle sopra il film, o facevano partire il ritorno sopra il film)
  let giri = 0;                  // (lo fa avanzare `sparecchia`, più sotto)
  async function ciclo() {
    const mio = giri;
    while (vista !== desiderata) {
      if (desiderata === 'dietro') {
        if (!T?.dietro) return;
        const [pronta] = await Promise.all([fotoRetro(), attesaFinta('giro')]);
        if (mio !== giri) return;
        if (desiderata !== 'dietro') continue;
        if (!pronta) return;
        ruota = true;
        palco.dataset.girata = '';
        // (la rotella, se c'era, se ne va al primo fotogramma del giro)
        if (!ridotto.matches && T.giro) await suona(T.giro, () => bastaGiro?.());
        if (mio !== giri) return;
        spegniFilmati();
        if (!sulPalco() || !sulTavolo) { ruota = false; return; }  // nel frattempo la finestra è passata al riquadro, o la camicia è tornata appesa
        // il giro è finito di spalle: il retro resta, e se intanto è stata chiesta la vista davanti il giro dopo la
        // riporta indietro con il video del ritorno (niente scatto)
        retro.hidden = false;
        vista = 'dietro';
      } else {
        ruota = true;
        // la camicia di spalle resta finché il video del ritorno non è sullo schermo: niente lampo della camicia davanti
        if (!ridotto.matches && T?.ritorno && sulTavolo) await suona(T.ritorno, () => { bastaGiro?.(); if (mio === giri && retro) retro.hidden = true; });
        if (mio !== giri) return;
        if (retro) retro.hidden = true;
        spegniFilmati();
        vista = 'davanti';
        delete palco.dataset.girata;
      }
      ruota = false;
    }
  }
  /** Gira la camicia verso `verso`. Vero se alla fine è girata così; falso se nel frattempo è stata chiesta l'altra
   *  vista, o se il retro non c'è. */
  let bastaGiro = null;          // chi toglie la rotella dell'ultimo giro chiesto
  async function gira(verso) {
    desiderata = verso;
    bastaGiro?.();                             // l'attesa del giro chiesto prima non conta più
    // già girata così e ferma: niente da aspettare (un giro che stava solo scaricando il retro se ne accorge da sé)
    if (vista === verso && !ruota) return true;
    // finché la camicia non comincia a girarsi (il retro che si scarica, il video che deve partire) c'è la rotella
    const basta = bastaGiro = attesaPalco.da();
    try {
      while (girando) await girando;           // il giro in corso vede da sé la vista nuova
      if (desiderata !== verso) return false;
      if (vista !== verso) {
        const questo = girando = ciclo();
        try { await questo; } finally { if (girando === questo) girando = null; }
      }
      return vista === verso;
    } finally { basta(); }
  }

  // --- lo zoom
  let scala = 1;                 // l'ingrandimento di adesso (1: niente zoom)
  /** Dove sta l'immagine ferma nel palco, senza zoom (in punti dello schermo). */
  const base = () => { const f = ferma(); return { x: f.offsetLeft, y: f.offsetTop, w: f.offsetWidth, h: f.offsetHeight }; };
  /** La parte del palco in cui si guarda la camicia: quella nello schermo, a sinistra del riquadro in vetro. */
  function area() {
    const p = palco.getBoundingClientRect();
    const s = scheda().getBoundingClientRect();
    const sinistra = Math.max(p.left, 0) + 24;
    const destra = (s.left > sinistra + 240 ? s.left : Math.min(p.right, innerWidth)) - 24;
    const su = Math.max(p.top, 0) + 64;          // sopra può tornare la testata
    const giu = Math.min(p.bottom, innerHeight) - 24;
    return { x: sinistra - p.left, y: su - p.top, w: Math.max(80, destra - sinistra), h: Math.max(80, giu - su) };
  }
  /** Lo zoom sulla zona `z` del fotogramma ([x, y, w, h]); si compie a zoom finito. `massimo`: fin dove può ingrandire. */
  async function zoomSu(z, massimo = zoom.massimo) {
    const B = base(), A = area(), k = B.w / 1800;
    let s = Math.min(A.w / (z[2] * k), A.h / (z[3] * k));
    s = Math.max(1, Math.min(massimo, s));
    const cx = z[0] + z[2] / 2, cy = z[1] + z[3] / 2;
    let tx = A.x + A.w / 2 - B.x - s * k * cx;
    let ty = A.y + A.h / 2 - B.y - s * k * cy;
    // l'immagine ingrandita copre sempre almeno quello che copriva prima: niente bordi vuoti
    tx = Math.max((1 - s) * B.w, Math.min(tx, Math.max(0, -B.x)));
    ty = Math.max((1 - s) * B.h, Math.min(ty, Math.max(0, -B.y)));
    scala = s;
    const dopo = `translate(${r1(tx)}px, ${r1(ty)}px) scale(${Math.round(s * 1000) / 1000})`;
    if (palco.style.getPropertyValue('--zoom') === dopo) return;
    // vesti.js prende i pezzi scelti nella grandezza giusta per lo zoom, prima che cominci (sul tavolo non si vedono)
    if (!sulTavolo) palco.dispatchEvent(new CustomEvent('endero:zoom', { detail: { scala: s } }));
    palco.style.setProperty('--zoom', dopo);
    if (!ridotto.matches) await finoAllaFine(ferma(), DURATA + 150);
  }
  async function zoomVia() {
    scala = 1;
    if (!palco.style.getPropertyValue('--zoom')) return;
    palco.dispatchEvent(new CustomEvent('endero:zoom', { detail: { scala: 1 } }));
    palco.style.removeProperty('--zoom');
    if (!ridotto.matches) await finoAllaFine(ferma(), DURATA + 150);
  }

  const pausa = (ms) => new Promise((fatto) => setTimeout(fatto, ms));
  const dueFotogrammi = () => new Promise((fatto) => requestAnimationFrame(() => requestAnimationFrame(fatto)));

  // ------------------------------------------------------------ la rotella
  // Proprietario, 2026-12-04: «quando il software ha bisogno di tempo per completare delle operazione (ad esempio,
  // girare la camicia), voglio un caricatore altrimenti l'utente non sa se aspettarsi qualcosa o meno». Nel passo
  // Misure si aspetta la rete in quattro punti: l'immagine della camicia stesa e il film che ce la porta, le linee, la
  // camicia da dietro e il video del giro; e, nel riquadro del telefono, l'immagine da mostrare. È la rotella «filo
  // che cuce» del passo Camicia, con la sua frase: sul palco sta al centro dello spazio libero, fuori dallo zoom.
  // Compare solo se niente si sta muovendo: con un film o un giro sullo schermo si vede già che cosa succede.
  let rotella = null, mosso = 0;
  const inScena = (v) => !!v && !v.hidden && !v.paused && !v.ended && v.currentTime > 0;
  const attesaPalco = attese(() => {
    // (fra un video e il successivo, il giro e poi il ritorno, c'è un attimo vuoto: non è un'attesa)
    const ora = performance.now();
    if (inScena(film) || inScena(inGiro)) { mosso = ora; return false; }
    if (ora - mosso < ATTESA) return false;
    if (!rotella) {
      rotella = Object.assign(document.createElement('div'), { className: 'configura__cucitura guida__attesa' });
      rotella.setAttribute('role', 'status');
      rotella.innerHTML = ROTELLA;
      rotella.querySelector('p').textContent = palco.dataset.cucitura || '';
      palco.append(rotella);
    }
    const A = area();
    Object.assign(rotella.style, { left: `${Math.round(A.x + A.w / 2)}px`, top: `${Math.round(A.y + A.h / 2)}px` });
    rotella.hidden = false;
    return true;
  }, () => { if (rotella) rotella.hidden = true; }, ATTESA);

  // ------------------------------------------------------------ il tavolo
  // Entrando nel passo Misure la camicia lascia la gruccia e si stende sul tavolo (`stendi`, chiamata da scheda.js);
  // uscendone torna appesa (`appendi`). Il film parte dall'immagine ferma della camicia appesa e finisce identico alla
  // camicia stesa (camicia/tavolo/produci.py, `monta`): comparendo sfuma sopra la camicia com'è stata scelta, che
  // intanto si spegne (CSS, data-sul-tavolo). Niente film con il movimento ridotto, con il risparmio dati, se non
  // parte in tempo o dove il palco non è in vista: la camicia stesa prende il posto di quella appesa in dissolvenza.
  let sulTavolo = false;         // la camicia è stesa sul tavolo, o ci sta andando
  let mossa = 0;                 // ogni cambio (stendi, appendi) annulla i passi rimasti a quello di prima
  let arrivo = Promise.resolve(false);     // si compie quando la camicia è stesa (vero), o se non può esserlo (falso)
  const segna = (si) => { for (const el of [palco, sezione]) { if (!el) continue; if (si) el.dataset.sulTavolo = ''; else delete el.dataset.sulTavolo; } };
  const compare = (el, ms) => { if (!ridotto.matches) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms, easing: 'ease-out' }); };
  /** Il palco in cima allo schermo (telefono: il film si guarda lì), con lo scorrimento morbido: si compie da fermo. */
  const palcoInVista = async () => {
    const su = () => palco.getBoundingClientRect().top;
    if (Math.abs(su()) < 2) return;
    scorri(su());
    const fine = performance.now() + 1400;
    let prima = su(), fermo = 0;
    while (performance.now() < fine && fermo < 4) {
      await pausa(50);
      const ora = su();
      fermo = Math.abs(ora - prima) < 0.5 ? fermo + 1 : 0;
      prima = ora;
    }
  };
  /** Il film, dall'inizio. Vero se è andato fino in fondo; falso se non è partito in tempo (rete, risparmio energetico). */
  let tagliaFilm = null;         // smette il film in corso: la camicia stesa compare in dissolvenza, come senza film
  const suonaFilm = (parte = () => {}) => new Promise((fatto) => {
    const v = preparaFilm();
    if (!v) { fatto(false); return; }
    let partito = false;
    tagliaFilm = () => { partito = false; finito(); };
    let scaduto = setTimeout(() => finito(), 1800);
    const via = () => {
      if (partito) return;
      partito = true;
      clearTimeout(scaduto);
      scaduto = setTimeout(() => finito(), ((v.duration || 2.2) - v.currentTime) * 1000 + 600);
      v.style.opacity = '';
      compare(v, 220);
      parte();
    };
    const finito = () => { clearTimeout(scaduto); tagliaFilm = null; v.removeEventListener('ended', finito); v.removeEventListener('playing', via); fatto(partito); };
    v.addEventListener('ended', finito);
    v.addEventListener('playing', via);
    try { v.currentTime = 0; } catch { /* non ancora pronto: parte dall'inizio comunque */ }
    v.style.opacity = '0';                      // in pagina ma invisibile finché il primo fotogramma non c'è
    v.hidden = false;
    v.play().catch(finito);
  });
  /**
   * La camicia va sul tavolo. `film`: con il film (se no compare già stesa); `zitta`: senza rotella sul palco (la chiede
   * un campo del telefono, che ha la sua nel riquadro); `mostra`: dove il palco non resta accanto
   * ai campi (telefono) la pagina sale fino al palco per far vedere il film, se no lì non lo si mostra.
   * @returns {{ fine: Promise<boolean>, palco: boolean }} `fine` si compie a camicia stesa; `palco`: la pagina è stata
   *   portata sul palco (scheda.js riporta il riquadro in vista dopo)
   */
  function stendi({ film: conFilm = true, mostra = false, zitta = false } = {}) {
    if (!T) return { fine: Promise.resolve(false), palco: false };
    if (sulTavolo) return { fine: arrivo, palco: false };
    sulTavolo = true;
    const mio = ++mossa;
    // il tavolo riparte da capo: se si è tornati qui prima che finisse di sfumare, la camicia stesa (o girata) della
    // volta prima non deve vedersi sotto il film, e sul tavolo si arriva sempre davanti in su
    sparecchia();
    turno++;                                    // un dettaglio del passo Camicia che stava tornando indietro si ferma qui
    dettaglio = false;
    delete palco.dataset.dettaglio;
    const accanto = sulPalco();
    const proietta = conFilm && !ridotto.matches && !risparmio && !!T.stendi && !document.hidden && (accanto || mostra);
    const guarda = proietta && !accanto;
    arrivo = (async () => {
      preparaPalco();
      delete palco.dataset.viaDalTavolo;
      const pronta = Promise.race([scarica(stesaOra()), pausa(4000).then(() => false)]);
      await Promise.all([controllo ? controllo.ferma() : null, guarda ? palcoInVista() : null]);
      if (mio !== mossa) return false;
      palco.dataset.guidaFerma = '';             // via i pezzi che si muovono: resta l'immagine ferma, che è la stessa
      // da qui la camicia è ferma e si aspetta la rete (l'immagine della camicia stesa, il film): oltre un attimo c'è
      // la rotella, che se ne va al primo fotogramma del film o quando la camicia stesa compare
      const basta = zitta ? () => {} : attesaPalco.da();
      try {
        const [arrivata] = await Promise.all([pronta, zitta ? null : attesaFinta('stendi')]);
        if (!arrivata) {
          // la camicia stesa non è arrivata (rete): resta appesa, e la guida non si apre
          if (mio === mossa) { sulTavolo = false; delete palco.dataset.guidaFerma; controllo?.riparti(); }
          return false;
        }
        if (mio !== mossa) return false;
        segna(true);
        // da qui servono le viste per lo zoom e la camicia da dietro: partono ora, mentre il film va e la finestra dei
        // passi si legge. Prima la vista nitida davanti (il primo zoom), poi ciò che fa aspettare il primo giro, poi la
        // nitida da dietro. Con il risparmio dati solo la prima: il resto quando un campo lo chiede
        scaricaNitida('davanti').then(() => { if (risparmio) return null; anticipa(); return scaricaNitida('dietro'); });
        const visto = proietta && await suonaFilm(basta);
        if (mio !== mossa) return false;
        basta();
        tavola.hidden = false;
        if (visto) await dueFotogrammi(); else compare(tavola, SFUMA);
        if (film) { film.pause(); film.hidden = true; }
        return mio === mossa;
      } finally { basta(); }
    })();
    return { fine: arrivo, palco: guarda };
  }
  /** I livelli del tavolo come prima che la camicia ci andasse (lo zoom lo toglie chi chiama). */
  function sparecchia() {
    giri++;                                      // un giro di prima, se sta ancora andando, non tocca più niente
    girando = null;
    if (svg) svg.replaceChildren();
    for (const el of [tavola, nitida, nitidaDietro, retro]) if (el) el.hidden = true;
    spegniFilmati();
    if (film) { film.pause(); film.hidden = true; }
    vista = desiderata = 'davanti';
    ruota = false;
    delete palco.dataset.girata;
    delete palco.dataset.viaDalTavolo;
  }
  /** La camicia torna appesa: il tavolo sfuma, sotto c'è già lei com'è stata scelta, e riprende a rispondere alla mano. */
  async function appendi() {
    if (!sulTavolo) return;
    sulTavolo = false;
    const mio = ++mossa;
    giri++;                                      // un giro in corso finisce il suo video e non tocca altro
    turno++;
    aperta = null;
    attesaPalco.via();                           // ciò che si aspettava sul tavolo non serve più
    if (carta && !carta.hidden) chiudiCarta();
    delete palco.dataset.guidaAperta;
    delete palco.dataset.guidaBianca;
    segna(false);
    if (!svg) return;
    palco.dataset.viaDalTavolo = '';             // i livelli del tavolo sfumano (CSS), e intanto lo zoom torna indietro
    await Promise.all([zoomVia(), ridotto.matches ? null : pausa(SFUMA + 30)]);
    if (mio !== mossa) return;
    sparecchia();
    if (dettaglio || aperta) return;             // intanto il palco è di un dettaglio del passo Camicia
    delete palco.dataset.guidaFerma;
    controllo?.riparti();
  }

  let bastaLinea = null;         // chi toglie la rotella delle linee dell'ultimo campo aperto
  async function apriPalco(m) {
    preparaPalco();
    // la camicia si misura stesa: se non è ancora sul tavolo (un campo raggiunto senza passare dal passo, o l'immagine
    // del tavolo che la prima volta non è arrivata) ci va ora. Prima di prendere il turno: `stendi` ne apre uno suo
    if (!sulTavolo) stendi({ film: false });
    const mio = ++turno;
    aperta = m;
    dettaglio = false;
    delete palco.dataset.dettaglio;
    svg.replaceChildren();
    // (se il film della camicia che si stende sta ancora andando, lo zoom lo aspetta; se sono le linee a non essere
    // ancora arrivate, intanto c'è la rotella: la sua attesa finisce con loro, o quando si passa a un altro campo)
    bastaLinea?.();
    const basta = bastaLinea = attesaPalco.da();
    const [misura, stesa] = await Promise.all([lineaDi(m).finally(basta), arrivo]);
    if (mio !== turno || !stesa) return;
    if (!misura) {
      // le linee non sono arrivate (rete: il campo dopo riprova). La camicia resta com'è: senza velo, senza giro e
      // senza zoom, perché ingrigita e girata per non mostrare niente sembra un guasto (revisione del 2026-12-04)
      delete palco.dataset.guidaAperta;
      delete palco.dataset.guidaBianca;
      await zoomVia();
      return;
    }
    palco.dataset.guidaAperta = chiave(m);
    palco.dataset.guidaBianca = '';            // sopra la camicia si stende il velo: i tratteggi si vedono meglio
    const verso = versoDi(m);
    scaricaNitida(verso);                        // se manca ancora, arriva mentre la camicia si gira
    // la camicia si gira senza zoom: prima si torna indietro, poi si gira, poi lo zoom sulla zona nuova. La vista si
    // chiede sempre, anche quando la camicia è già da quel lato: un giro che stava ancora scaricando il retro per la
    // misura di prima così lo sa, e non si gira più
    if (verso !== vista || ruota) {
      await zoomVia();
      if (mio !== turno) return;
      nitida.hidden = true;
      if (nitidaDietro) nitidaDietro.hidden = true;
    }
    const girata = await gira(verso);
    if (mio !== turno) return;
    if (!girata) {
      // la camicia da dietro non è arrivata (rete): niente linea su una camicia vista dall'altra parte, e via il velo,
      // che senza linea farebbe solo sembrare la camicia ingrigita (revisione del 2026-12-04). Il campo si compila lo stesso
      delete palco.dataset.guidaAperta;
      delete palco.dataset.guidaBianca;
      return;
    }
    // la vista nitida (davanti o dietro): solo se è già pronta prima dello zoom, mai a metà, quando comparirebbe di
    // colpo già ingrandita
    const quella = verso === 'dietro' ? nitidaDietro : nitida;
    const pronta = (quella?.complete && quella.naturalWidth > 0) || await Promise.race([scaricaNitida(verso), new Promise((f) => setTimeout(() => f(false), 60))]);
    if (mio !== turno) return;
    nitida.hidden = true;
    if (nitidaDietro) nitidaDietro.hidden = true;
    if (quella && pronta && quella.complete && quella.naturalWidth) quella.hidden = false;
    const A = area();
    const fine = zoomSu(zona(misura.riquadro, A.w / A.h));
    // la linea si disegna mentre lo zoom finisce (lo spessore è per l'ingrandimento finale, già calcolato)
    setTimeout(() => { if (mio === turno) disegnaLinea(svg, misura, 'palco', 1800 / (base().w * scala)); }, ridotto.matches ? 0 : DURATA * 0.55);
    await fine;
    // la vista nitida che non era pronta (rete lenta, risparmio dati, un tablet appena girato) arriva a zoom finito, in
    // dissolvenza: è la stessa camicia, più definita, e così non compare di colpo a metà del movimento
    if (mio === turno && quella && quella.hidden && await scaricaNitida(verso) && mio === turno && quella.naturalWidth) {
      quella.hidden = false;
      compare(quella, 260);
    }
  }
  async function chiudiPalco() {
    const mio = ++turno;
    bastaLinea?.();
    aperta = null;
    delete palco.dataset.guidaAperta;
    delete palco.dataset.guidaBianca;
    if (svg) svg.replaceChildren();
    await zoomVia();
    if (mio !== turno) return;
    if (nitida) nitida.hidden = true;
    if (nitidaDietro) nitidaDietro.hidden = true;
    // la camicia resta sul tavolo, davanti in su (se intanto è tornata appesa ci ha già pensato `appendi`)
    if (sulTavolo) await gira('davanti');
  }

  /** Il palco come senza guida, subito (la finestra è passata al riquadro sopra il campo). Sul tavolo la camicia
   *  resta stesa, davanti in su. */
  function azzeraPalco() {
    turno++;
    attesaPalco.via();
    scala = 1;
    dettaglio = false;
    delete palco.dataset.dettaglio;
    palco.style.removeProperty('--zoom');
    delete palco.dataset.guidaAperta;
    delete palco.dataset.guidaBianca;
    if (svg) svg.replaceChildren();
    if (nitida) nitida.hidden = true;
    if (nitidaDietro) nitidaDietro.hidden = true;
    if (retro) retro.hidden = true;
    spegniFilmati();
    vista = desiderata = 'davanti';
    delete palco.dataset.girata;
    ruota = false;
    if (sulTavolo) return;
    delete palco.dataset.guidaFerma;
    controllo?.riparti();
  }

  // ------------------------------------------------------------ i dettagli del passo Camicia (dettagli.js)
  // Lo stesso zoom, su una parte della camicia tinta: niente camicia bianca, velo né linee. La camicia si ferma, lo
  // zoom va sul riquadro chiesto (molto più da vicino delle misure: un bottone è largo un centimetro) e ci resta
  // finché dettagli.js non lo lascia. Una guida alle misure che si apre intanto prende il suo posto.
  let dettaglio = false;
  /** Inquadra `r` ([x0, y0, x1, y1] nel fotogramma). Vero quando lo zoom è arrivato ed è ancora quello chiesto. */
  async function inquadra(r, massimo = 24) {
    if (!sulPalco() || !ferma() || sulTavolo) return false;
    preparaPalco();
    const mio = ++turno;
    dettaglio = true;
    aperta = null;
    palco.dataset.dettaglio = '';
    delete palco.dataset.guidaAperta;
    delete palco.dataset.guidaBianca;
    svg.replaceChildren();
    await (controllo ? controllo.ferma() : null);
    if (mio !== turno) return false;
    palco.dataset.guidaFerma = '';
    nitida.hidden = true;
    if (nitidaDietro) nitidaDietro.hidden = true;
    if (vista !== 'davanti' || ruota) { await zoomVia(); if (mio !== turno) return false; await gira('davanti'); if (mio !== turno) return false; }
    await zoomSu([r[0], r[1], r[2] - r[0], r[3] - r[1]], massimo);
    return mio === turno;
  }
  /** Lascia il dettaglio: lo zoom torna indietro e la camicia riprende a muoversi. */
  async function lascia() {
    if (!dettaglio) return;
    dettaglio = false;
    delete palco.dataset.dettaglio;
    if (aperta || sulTavolo) return;           // intanto si è aperta una guida alle misure, o la camicia va sul tavolo: il palco è loro
    const mio = ++turno;
    await zoomVia();
    if (mio !== turno || sulTavolo) return;
    delete palco.dataset.guidaFerma;
    controllo?.riparti();
  }

  // ------------------------------------------------------------ sopra il campo (telefono, tablet, finestre strette)
  // Un riquadro con la camicia: si apre sull'insieme e scivola con uno zoom sulla zona della misura, poi si disegna il
  // tratteggio. Sta sopra il campo, sulle righe di prima, senza spostare niente nel modulo.
  let carta = null, svgC = null, foto = null, fotoNitida = null, sopra = null, cuce = null, veloCarta = null;
  let quadro = null;             // la zona inquadrata adesso (viewBox)
  // la rotella dentro il riquadro, finché l'immagine da mostrare (davanti, o dietro per spalla e lunghezza) non c'è
  const attesaCarta = attese(() => { if (cuce && carta && !carta.hidden) cuce.hidden = false; }, () => { if (cuce) cuce.hidden = true; }, ATTESA);
  let scivola = 0;
  const preparaCarta = () => {
    if (carta) return;
    carta = Object.assign(document.createElement('div'), { className: 'misura-lente' });
    carta.hidden = true;
    // toccare il riquadro lo chiude e scopre i campi che copre; la scrittura resta nel campo aperto (non finisce in un
    // campo nascosto sotto). Si riapre entrando in un altro campo, o toccando di nuovo questo
    for (const tipo of ['pointerdown', 'mousedown']) carta.addEventListener(tipo, (e) => e.preventDefault());
    carta.addEventListener('click', () => chiudiCarta());
    // (il disegno è solo per chi guarda: la frase del campo dice già dove misurare. La rotella invece si sente)
    svgC = crea('svg', { class: 'misura-lente__camicia', preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'true' });
    foto = crea('image', { x: 0, y: 0, width: 1800, height: 1000, preserveAspectRatio: 'none' });
    // sopra, nel suo riquadro, la camicia a grandezza quadrupla: arriva dopo, e lo zoom resta definito
    const [nx0, ny0, nx1, ny1] = T?.riquadro?.length === 4 ? T.riquadro : [0, 0, 0, 0];
    fotoNitida = crea('image', { x: nx0, y: ny0, width: nx1 - nx0, height: ny1 - ny0, preserveAspectRatio: 'none' });
    sopra = crea('svg', { viewBox: '0 0 1800 1000', x: 0, y: 0, width: 1800, height: 1000, overflow: 'visible' });
    // il velo: il tavolo vuoto sopra la camicia, sotto la linea
    // (finché sotto non c'è la camicia non si vede: nel riquadro ancora vuoto ne spuntava un angolo)
    veloCarta = VUOTO && VELO > 0 ? crea('image', { href: T.vuoto, x: VUOTO[0], y: VUOTO[1], width: VUOTO[2] - VUOTO[0], height: VUOTO[3] - VUOTO[1], preserveAspectRatio: 'none', opacity: VELO, display: 'none' }) : null;
    svgC.append(...[foto, fotoNitida, veloCarta, sopra].filter(Boolean));
    cuce = Object.assign(document.createElement('div'), { className: 'dettaglio-lente__attesa misura-lente__attesa' });
    cuce.setAttribute('role', 'status');
    cuce.innerHTML = ROTELLA;
    cuce.querySelector('p').textContent = palco.dataset.cucitura || '';
    cuce.hidden = true;
    carta.append(svgC, cuce);
  };
  const mettiQuadro = (q) => { quadro = q; svgC.setAttribute('viewBox', q.map(r1).join(' ')); };
  /** Il riquadro scivola dalla zona di adesso a `verso`, in SCIVOLA millisecondi. */
  const scivolaSu = (verso) => new Promise((fatto) => {
    cancelAnimationFrame(scivola);
    const da = quadro;
    if (!da || ridotto.matches) { mettiQuadro(verso); fatto(); return; }
    const t0 = performance.now();
    const passo = (ora) => {
      const t = Math.min(1, (ora - t0) / SCIVOLA);
      const e = 1 - Math.pow(1 - t, 3);
      mettiQuadro(da.map((v, i) => v + (verso[i] - v) * e));
      if (t < 1) scivola = requestAnimationFrame(passo); else fatto();
    };
    scivola = requestAnimationFrame(passo);
  });
  /** La parte dello schermo libera: sotto la testata e sopra la tastiera (visualViewport). Il posto della testata si
   *  lascia anche quando è nascosta: torna appena la pagina sale (anche quando il browser porta in vista il campo). */
  function libero() {
    const vv = window.visualViewport;
    const testata = document.querySelector('[data-testata]');
    // sopra la testata c'è la barra della promozione, se c'è (src/parti/telaio.mjs): anche il suo posto resta libero
    const promo = document.querySelector('[data-promo-barra]');
    const alta = (testata ? testata.offsetHeight : 0) + (promo ? promo.offsetHeight : 0);
    // (in basso ci si ferma alla barra con il prezzo e i tasti, che sta sempre in fondo allo schermo)
    const barra = document.querySelector('[data-fondo]');
    // (la barra sta attaccata al fondo dello schermo, `sticky`, finché il modulo continua sotto: in fondo al modulo sta
    // più su e scende con la pagina. Si conta dove sta quando è attaccata, perché il campo, che le sta sopra, scendendo
    // la pagina non la raggiunge prima: prova delle misure del 2026-12-08, Lunghezza davanti con la pagina in fondo)
    const sopraBarra = barra && barra.getClientRects().length ? Math.max(barra.getBoundingClientRect().top, innerHeight - barra.offsetHeight) : Infinity;
    const cima = vv ? vv.offsetTop : 0;
    return { su: cima + alta + 8, giu: Math.min(vv ? vv.offsetTop + vv.height : innerHeight, sopraBarra) - 8 };
  }
  /** Il fondo del campo, sullo schermo: la casella in cui si scrive e, se c'è, il suo avviso («Scrivi un numero tra…»),
   *  che resta in vista sopra la tastiera e la barra in fondo come la casella (revisione del 2026-12-08: con la tastiera
   *  aperta, dopo «Continua», l'avviso finiva sotto la barra). */
  const fondoCampo = (m) => {
    const casella = (m.querySelector('input') || m).getBoundingClientRect().bottom;
    const avviso = m.querySelector('[id$="-errore"]');
    if (!avviso?.textContent.trim() || !avviso.getClientRects().length) return casella;
    // dove arriva, non dove sta entrando: l'animazione `avviso-entra` (sito.css) lo tiene 3 punti più su per 180 ms, e
    // misurato lì la pagina saliva 3 punti meno del dovuto e poi, scrivendo, sobbalzava (verifica del 2026-12-08)
    let entra = 0;
    try {
      const t = getComputedStyle(avviso).transform;
      if (t && t !== 'none' && window.DOMMatrixReadOnly) entra = new DOMMatrixReadOnly(t).m42 || 0;
    } catch { /* senza la traslazione si misura dov'è */ }
    return Math.max(casella, avviso.getBoundingClientRect().bottom - entra);
  };
  /** Il riquadro va sopra il campo `m`, più stretto del modulo: sopra il campo, non in mezzo. Le misure si prendono
   *  dallo schermo, così vale qualunque sia l'elemento che contiene il campo. */
  function posaCarta(m, alto, largo) {
    const dentro = carta.offsetParent || carta.parentElement;
    const ro = dentro.getBoundingClientRect(), rc = carta.parentElement.getBoundingClientRect(), rm = m.getBoundingClientRect();
    const x0 = ro.left + dentro.clientLeft, y0 = ro.top + dentro.clientTop;
    // il contenitore del riquadro, nelle coordinate di chi lo posiziona
    const sx = rc.left + carta.parentElement.clientLeft - x0, largoTutto = carta.parentElement.clientWidth;
    const centro = rm.left - x0 + rm.width / 2;
    carta.style.left = `${Math.round(Math.min(Math.max(centro - largo / 2, sx), sx + largoTutto - largo))}px`;
    carta.style.top = `${Math.round(rm.top - y0 - alto - 10)}px`;
  }
  /** Il riquadro e il campo in vista insieme, anche con la tastiera aperta. Il riquadro si misura dove
   *  arriva (dal campo), non dove sta ancora scivolando. */
  function inVista(m, subito = true) {
    if (!carta || carta.hidden) return;
    const { su, giu } = libero();
    const cima = m.getBoundingClientRect().top - parseFloat(carta.style.height) - 10;
    const fondo = fondoCampo(m);
    let di = 0;
    // il campo (con il suo avviso) sotto la tastiera o la barra: la pagina sale, anche portando il riquadro nel posto
    // della testata, che salendo la pagina si nasconde. Se non c'è posto per tutto (tastiera aperta su un telefono
    // basso), vince sempre il campo con il suo avviso, da qualunque parte arrivi: il riquadro può finire con la cima
    // sotto la barra della promozione. Una regola sola, la stessa di `vaiAlCampo` in scheda.js (verifiche del 2026-12-08:
    // con due regole il risultato cambiava a seconda di chi scorreva per ultimo e da dove arrivava il campo)
    if (fondo > giu) di = fondo - giu;
    else if (cima < su) di = -Math.min(su - cima, giu - fondo);              // la pagina scende, il campo non va sotto la tastiera
    if (Math.abs(di) > 1) scorri(di, subito);
  }
  /** Per scheda.js («Continua» che porta al campo sbagliato): sul telefono, con il riquadro aperto su quel campo, lo
   *  scorrimento lo fa `inVista`, morbido, così riquadro, campo e avviso restano in vista con una regola sola. */
  const tieniInVista = (m) => {
    if (!carta || carta.hidden || aperta !== m || sulPalco()) return false;
    inVista(m, false);
    return true;
  };
  // l'avviso che compare sotto il campo in cui si sta scrivendo (dopo «Continua», con la tastiera già aperta: nessun
  // fuoco nuovo e nessun cambio di misura della tastiera) allunga il campo: il campo con il suo avviso resta in vista.
  // Solo quando compare o cresce: quando sparisce (si scrive il numero giusto) la pagina resta ferma. E l'avviso del
  // campo appena lasciato, nella riga sopra, che compare un attimo dopo il passaggio al campo nuovo («successivo» sulla
  // tastiera) e lo spinge giù: il riquadro torna sopra il campo e il campo torna in vista (si guarda per questo anche
  // l'elenco dei campi). Lo scorrimento è morbido: dopo «Continua» non interrompe con un salto quello già partito
  // (verifiche del 2026-12-08)
  let avvisoAperto = null, altoAvviso = 0;
  const cresce = window.ResizeObserver ? new ResizeObserver(() => {
    if (!avvisoAperto) return;
    const h = avvisoAperto.textContent.trim() ? avvisoAperto.getBoundingClientRect().height : 0;
    const prima = altoAvviso;
    altoAvviso = h;
    if (!aperta || !carta || carta.hidden || sulPalco()) return;
    const era = carta.style.top;
    posaCarta(aperta, parseFloat(carta.style.height), parseFloat(carta.style.width));
    if ((carta.style.top !== era || h > prima + 1) && aperta.contains(document.activeElement)) inVista(aperta, false);
  }) : null;
  const seguiAvviso = (m) => {
    const a = m ? m.querySelector('[id$="-errore"]') : null;
    if (!cresce || a === avvisoAperto) return;
    cresce.disconnect();
    avvisoAperto = a;
    altoAvviso = a && a.textContent.trim() ? a.getBoundingClientRect().height : 0;
    if (a) { cresce.observe(a); if (m.parentElement) cresce.observe(m.parentElement); }
  };
  async function apriCarta(m) {
    preparaCarta();
    // anche sul palco, più su nella pagina, la camicia è stesa (se un campo è stato raggiunto senza passare dal passo,
    // o se l'immagine del tavolo la prima volta non è arrivata). Prima di prendere il turno, come in `apriPalco`:
    // `stendi` ne apre uno suo, e il campo si crederebbe superato lasciando il riquadro vuoto (revisione del
    // 2026-12-04). Senza rotella sul palco: lì non sta guardando nessuno, quella che conta è nel riquadro
    if (!sulTavolo) stendi({ film: false, zitta: true });
    const mio = ++turno;
    // lo stesso campo che si rifà (la tastiera del telefono che si apre un attimo dopo il tocco): ciò che si stava
    // aspettando è lo stesso, e la rotella non si spegne per riaccendersi (revisione del 2026-12-04)
    const stesso = aperta === m && !carta.hidden;
    aperta = m;
    seguiAvviso(m);
    const contenitore = m.parentElement;
    const compare = carta.hidden || carta.parentElement !== contenitore;
    if (carta.parentElement !== contenitore) { contenitore.append(carta); quadro = null; }
    // grande quanto c'è posto: fra la testata e la tastiera ci stanno il riquadro e il campo. Mai più
    // largo di 1,8 volte l'alto: le misure lunghe (le lunghezze totali) ci stanno intere, con i loro capi
    const { su, giu } = libero();
    const blocco = fondoCampo(m) - m.getBoundingClientRect().top;
    const largoTutto = contenitore.clientWidth;
    const alto = Math.round(Math.max(110, Math.min(240, largoTutto * 0.62, giu - su - blocco - 10)));
    const largo = Math.min(largoTutto, Math.round(alto * 1.8));
    carta.style.width = `${largo}px`;
    carta.style.height = `${alto}px`;
    if (carta.hidden) quadro = null;
    // comparendo va al suo posto in un colpo: non ci scivola dal posto in cui era stato aperto prima
    if (compare) carta.style.transition = 'none';
    carta.hidden = false;
    posaCarta(m, alto, largo);
    if (compare) { void carta.offsetHeight; carta.style.transition = ''; }
    sopra.replaceChildren();
    inVista(m);
    // finché le linee e l'immagine da mostrare non ci sono, nel riquadro c'è la rotella (quella del campo di prima non
    // conta più)
    if (!stesso) attesaCarta.via();
    const basta = attesaCarta.da();
    let d, misura, dietro, aspetto;
    try {
      [d, misura] = await Promise.all([linee(), lineaDi(m)]);
      if (mio !== turno) return;
      dietro = versoDi(m) === 'dietro';
      const indirizzo = dietro ? T?.dietro : T?.davanti;
      if (!misura || !indirizzo) { chiudiCarta(); return; }
      aspetto = largo / alto;
      // l'immagine (davanti o dietro): se cambia, il riquadro riparte dall'insieme della camicia
      if (foto.getAttribute('href') !== indirizzo) {
        const [caricata] = await Promise.all([scarica(indirizzo), attesaFinta(indirizzo)]);
        if (mio !== turno) return;
        if (!caricata) { chiudiCarta(); return; }
        foto.setAttribute('href', indirizzo);
        fotoNitida.removeAttribute('href');
        veloCarta?.removeAttribute('display');
        quadro = null;
        // la vista nitida arriva quando arriva: stessa camicia, più definita
        const fine = dietro ? T.nitidaDietro : T.nitida;
        if (fine && T.riquadro) scarica(fine).then((si) => { if (si && foto.getAttribute('href') === indirizzo) fotoNitida.setAttribute('href', fine); });
      }
    } finally { basta(); }
    if (!quadro) mettiQuadro(zona(d?.viste?.[dietro ? 'dietro' : 'davanti']?.sagoma || [350, 280, 1075, 865], aspetto));
    const z = zona(misura.riquadro, aspetto);
    await scivolaSu(z);
    if (mio !== turno) return;
    disegnaLinea(sopra, misura, 'carta', z[2] / largo);
  }
  function chiudiCarta() {
    turno++;
    aperta = null;
    seguiAvviso(null);
    attesaCarta.via();
    cancelAnimationFrame(scivola);
    if (carta) { carta.hidden = true; sopra.replaceChildren(); quadro = null; }
  }

  // ------------------------------------------------------------ i campi
  const apri = (m) => (sulPalco() ? apriPalco(m) : apriCarta(m));
  // (sul tavolo la camicia è sempre ferma: lì una guida è aperta solo se c'è il suo zoom)
  const palcoInGuida = () => !!(palco.dataset.guidaAperta || palco.style.getPropertyValue('--zoom') || (!sulTavolo && 'guidaFerma' in palco.dataset));
  function chiudi() {
    if (carta && !carta.hidden) chiudiCarta();
    // (un dettaglio del passo Camicia lo chiude dettagli.js. Si chiude anche la guida che sta ancora aspettando le
    // linee o la camicia stesa: se no si aprirebbe più tardi su un campo già lasciato, e la rotella resterebbe lì)
    if ((palcoInGuida() || (aperta && sulPalco())) && !dettaglio) chiudiPalco();
    aperta = null;
  }
  let uscita = 0;
  const campoDi = (el) => el?.closest?.(CAMPO) || null;
  document.addEventListener('focusin', (e) => {
    const m = campoDi(e.target);
    if (!m) return;
    clearTimeout(uscita);
    if (aperta !== m) apri(m);
  });
  document.addEventListener('focusout', (e) => {
    if (!campoDi(e.target) || campoDi(e.relatedTarget)) return;    // si passa a un altro campo (o dentro lo stesso): ci pensa focusin
    // Se se ne va tutta la finestra (un'altra scheda del browser) la guida resta com'è; se no si chiude, dopo un attimo.
    // Una finestra che si apre sopra la pagina (i tessuti) prende il fuoco: la guida si chiude, e quando la finestra si
    // chiude il fuoco torna al campo che l'ha aperta, che la riapre
    clearTimeout(uscita);
    uscita = setTimeout(() => {
      if (!document.hasFocus()) return;
      if (campoDi(document.activeElement)) return;
      chiudi();
    }, 120);
  });
  // Esc mentre si scrive: la guida si chiude e il campo resta com'è; un clic sul campo la riapre
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && aperta && campoDi(e.target)) chiudi();
  });
  // la guida chiusa (con Esc, o toccando il riquadro) si riapre con un clic sul suo campo
  document.addEventListener('click', (e) => {
    const m = campoDi(e.target);
    if (m && !aperta && m.contains(document.activeElement)) apri(m);
  });
  // con la tastiera del telefono che si apre o si chiude il riquadro cambia misura e resta in vista con il campo
  let tastiera = 0;
  const conLaTastiera = () => {
    clearTimeout(tastiera);
    tastiera = setTimeout(() => { if (aperta && carta && !carta.hidden && !sulPalco()) apriCarta(aperta); }, 150);
  };
  window.visualViewport?.addEventListener('resize', conLaTastiera);
  // se la finestra cambia forma con una guida aperta, la guida si rifà nel modo giusto (palco o riquadro) e con le misure nuove
  let cambio = 0;
  addEventListener('resize', () => {
    // (la camicia ora può stare accanto ai campi: le viste nitide per lo zoom servono, e prima non si erano scaricate)
    if (sulTavolo && sulPalco()) scaricaNitida('davanti').then(() => (risparmio ? null : scaricaNitida('dietro')));
    if (!aperta) return;
    clearTimeout(cambio);
    cambio = setTimeout(() => {
      const m = aperta;
      if (!m) return;
      if (sulPalco()) {
        if (carta && !carta.hidden) chiudiCarta();
        apriPalco(m);
        // (la pagina è cambiata sotto il campo: che resti sullo schermo, fra la testata e la barra in fondo)
        const { su, giu } = libero(), r = m.getBoundingClientRect();
        const di = r.top < su ? r.top - su : r.bottom > giu ? r.bottom - giu : 0;
        if (Math.abs(di) > 1) scorri(di, true);
      }
      else { if (palcoInGuida()) azzeraPalco(); apriCarta(m); }
    }, 200);
  });
  // se il telefono si gira o la finestra cambia forma, il film (non ancora visto) è quello del formato nuovo
  // (a film in corso quello che sta andando è del formato di prima, e nel formato nuovo si vedrebbe ingrandito e
  // tagliato: smette, e la camicia stesa compare in dissolvenza; revisione del 2026-12-04)
  telefono.addEventListener?.('change', () => {
    if (!film) return;
    if (!film.hidden) tagliaFilm?.();
    setTimeout(() => { if (film.hidden) preparaFilm(); }, 0);
  });
  // per dettagli.js: lo zoom su una parte nel passo Camicia; per scheda.js: la camicia sul tavolo nel passo Misure
  return { sulPalco, area, inquadra, lascia, azzera: () => { if (dettaglio) azzeraPalco(); }, libero, stendi, appendi, tieniInVista };
}
