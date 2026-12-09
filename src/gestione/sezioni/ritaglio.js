// Ritaglio e compressione delle foto nel browser (canvas), in comune tra «Prodotti» (prodotti.js: un ritaglio verticale
// 2:3) e «Pagine del sito» (sezioni-foto.js: le foto delle sezioni, in uno o due ritagli, «Schermi larghi» e
// «Telefono», con la forma del loro riquadro). Al Worker arrivano solo i file pronti.
import { h, attesa, finestra, tasto, errore } from '../kit.js';

/**
 * La finestra del ritaglio: la foto dentro una cornice della forma del passo, che si sposta trascinandola (dito o mouse,
 * o con le frecce della tastiera) e si ingrandisce. Un passo per ritaglio («1 · Schermi larghi», «2 · Telefono»), e in
 * fondo, se c'è `descrizione`, il campo «Cosa si vede nella foto».
 *
 * @param {HTMLImageElement} img  la foto, già decodificata
 * @param {string} url            il suo indirizzo blob: (si libera alla chiusura)
 * @param {(tagli: object[], testo: string) => Promise} invia  fa il lavoro (con la rotella); i tagli { sx, sy, sw, sh }, uno per passo
 * @param {() => void} fatto      dopo, a finestra chiusa
 * @param {object} o.passi        [{ forma, nome?, dove?, minima, massima? }]: larghezza su altezza; dove si vede («sul telefono»,
 *                                per l'avviso della foto piccola: senza, «sugli schermi grandi»); la larghezza più piccola e
 *                                più grande del ritaglio
 * @param {number} o.zoomMassimo
 * @param {object} o.descrizione  { etichetta, aiuto, max } per l'ultimo passo, o null
 */
export function ritaglia(img, url, invia, fatto, { passi, zoomMassimo = 3, descrizione = null, titolo = 'Ritaglia la foto' }) {
  const W = img.naturalWidth, H = img.naturalHeight;
  img.className = 'c-ritaglio__foto';
  img.alt = '';
  img.draggable = false;
  const tagli = passi.map(() => null);
  const quanti = passi.length + (descrizione ? 1 : 0);
  let n = 0;
  const quadro = h('div', { class: 'c-ritaglio', tabindex: '0', role: 'group', 'aria-label': 'La parte della foto che resta: trascinala per spostarla' }, img, h('span', { class: 'c-ritaglio__righe', 'aria-hidden': 'true' }));
  let fw = 0, fh = 0, base = 1, zoom = 1, x = 0, y = 0;
  const forma = () => passi[Math.min(n, passi.length - 1)].forma;
  // non si ingrandisce oltre il punto in cui la foto avrebbe meno della larghezza più piccola
  const zoomMax = () => Math.max(1, Math.min(zoomMassimo, fw / base / passi[Math.min(n, passi.length - 1)].minima));
  const scala = () => base * zoom;
  function blocca() {
    const s = scala();
    x = Math.min(0, Math.max(fw - W * s, x));
    y = Math.min(0, Math.max(fh - H * s, y));
    img.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
  }
  function misura(primaVolta) {
    const cx = fw ? (fw / 2 - x) / scala() : W / 2, cy = fh ? (fh / 2 - y) / scala() : H / 2;
    fw = quadro.clientWidth; fh = quadro.clientHeight;
    if (!fw || !fh) return;
    base = Math.max(fw / W, fh / H);
    lente.max = String(zoomMax());
    zoom = Math.min(zoom, Number(lente.max));
    lente.value = String(zoom);
    x = fw / 2 - cx * scala(); y = fh / 2 - cy * scala();
    if (primaVolta) { x = (fw - W * scala()) / 2; y = (fh - H * scala()) / 2; }
    blocca();
  }
  const lente = h('input', { type: 'range', min: '1', max: '1', step: '0.01', value: '1', class: 'c-ritaglio__lente', 'aria-label': 'Ingrandisci' });
  lente.addEventListener('input', () => {
    const cx = (fw / 2 - x) / scala(), cy = (fh / 2 - y) / scala();
    zoom = Number(lente.value);
    x = fw / 2 - cx * scala(); y = fh / 2 - cy * scala();
    blocca();
  });
  // trascinare: il puntatore resta alla cornice anche se esce (così il clic finale non chiude la finestra)
  // `lasciato`: quando è finito l'ultimo trascinamento. Con il mouse subito dopo arriva un clic, che non deve chiudere la
  // finestra; con il dito quel clic non arriva, e il tocco dopo (sulla X o fuori) deve chiuderla al primo colpo
  // (verifica del 2026-12-09: serviva un secondo tocco)
  let presa = null, trascinato = false, lasciato = -Infinity;
  quadro.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    presa = { id: e.pointerId, px: e.clientX, py: e.clientY, x, y };
    trascinato = false;
    quadro.setPointerCapture(e.pointerId);
    quadro.classList.add('c-ritaglio--presa');
  });
  quadro.addEventListener('pointermove', (e) => {
    if (!presa || e.pointerId !== presa.id) return;
    const dx = e.clientX - presa.px, dy = e.clientY - presa.py;
    if (Math.abs(dx) + Math.abs(dy) > 3) trascinato = true;
    x = presa.x + dx; y = presa.y + dy;
    blocca();
  });
  const lascia = (e) => {
    if (!presa || e.pointerId !== presa.id) return;
    presa = null;
    quadro.classList.remove('c-ritaglio--presa');
    // solo il mouse manda un clic dopo un trascinamento: con il dito il tocco dopo è già quello vero (riprova del 2026-12-09)
    if (trascinato && e.pointerType === 'mouse') lasciato = performance.now();
    trascinato = false;
  };
  quadro.addEventListener('pointerup', lascia);
  quadro.addEventListener('pointercancel', lascia);
  quadro.addEventListener('keydown', (e) => {
    const passo = e.shiftKey ? 40 : 10;
    const mosse = { ArrowLeft: [passo, 0], ArrowRight: [-passo, 0], ArrowUp: [0, passo], ArrowDown: [0, -passo] }[e.key];
    if (!mosse) return;
    e.preventDefault();
    x += mosse[0]; y += mosse[1];
    blocca();
  });
  // il taglio di ora, nei punti della foto
  const taglio = () => { const s = scala(); return { sx: Math.max(0, -x / s), sy: Math.max(0, -y / s), sw: Math.min(W, fw / s), sh: Math.min(H, fh / s) }; };

  // ---- i passi
  const frase = h('p', { class: 'c-frase' }, 'Trascina la foto per scegliere la parte da tenere.');
  const passoNome = h('p', { class: 'c-ritaglio__passo', hidden: quanti < 2 });
  const avvisoNitida = h('p', { class: 'c-ritaglio__nota', hidden: true });
  const zoomRiga = h('label', { class: 'c-ritaglio__zoom' }, h('span', {}, 'Ingrandisci'), lente);
  const scrivi = descrizione ? h('textarea', { id: `descrizione-${Math.random().toString(36).slice(2, 8)}`, class: 'c-ritaglio__descrizione', rows: '3', maxlength: String(descrizione.max || 250), autocomplete: 'off', spellcheck: 'true' }) : null;
  const errDescrizione = h('p', { class: 'g-campo__errore', role: 'alert', hidden: true }, 'Scrivi cosa si vede nella foto: serve a chi non la vede e a Google.');
  const blocco = descrizione ? h('div', { class: 'g-campo g-campo--largo c-ritaglio__ultimo', hidden: true },
    h('label', { class: 'g-campo__etichetta', for: scrivi.id }, descrizione.etichetta || 'Cosa si vede nella foto'),
    scrivi, errDescrizione, descrizione.aiuto ? h('p', { class: 'g-campo__aiuto' }, descrizione.aiuto) : null) : null;
  scrivi?.addEventListener('input', () => { errDescrizione.hidden = true; scrivi.removeAttribute('aria-invalid'); });
  let occupata = false;
  const avanti = tasto('Avanti', () => vaiA(n + 1));
  const indietro = tasto('Indietro', () => vaiA(n - 1), { tipo: 'chiaro' });
  const annulla = tasto('Annulla', () => f.chiudi(), { tipo: 'chiaro' });
  const usa = tasto(descrizione ? 'Carica la foto' : 'Usa questa foto', async () => {
    if (usa.disabled) return;
    if (n < passi.length) tagli[n] = { taglio: taglio() };
    const testo = scrivi ? scrivi.value.replace(/\s+/g, ' ').trim() : '';
    if (scrivi && testo.length < 3) { errDescrizione.hidden = false; scrivi.setAttribute('aria-invalid', 'true'); scrivi.focus(); return; }
    for (const t of [usa, annulla, indietro, lente]) t.disabled = true;
    occupata = true;
    try {
      await attesa(f.dentro, invia(tagli.map((x) => x.taglio), testo), 'Preparo e carico la foto…');
      occupata = false;
      f.chiudi();
      fatto();
    } catch (e) {
      occupata = false;
      for (const t of [usa, annulla, indietro, lente]) t.disabled = false;
      errore(e);
    }
  });
  const tasti = h('div', { class: 'g-modulo__tasti' });
  function vaiA(i) {
    if (i < 0 || i >= quanti) return;
    // (il taglio del passo che si lascia resta: tornando indietro la foto è dove la si era lasciata)
    if (n < passi.length && fw) tagli[n] = { taglio: taglio(), zoom, x, y, fw, fh };
    n = i;
    const ritaglio = n < passi.length;
    quadro.hidden = !ritaglio; zoomRiga.hidden = !ritaglio; frase.hidden = !ritaglio;
    if (blocco) blocco.hidden = ritaglio;
    if (quanti > 1) passoNome.textContent = `${n + 1} di ${quanti} · ${ritaglio ? passi[n].nome || 'Ritaglio' : 'Descrizione'}`;
    if (ritaglio) {
      const p = passi[n];
      quadro.style.setProperty('--forma', String(p.forma));
      quadro.classList.toggle('c-ritaglio--larga', p.forma > 1);
      // la parte più grande della foto con questa forma: se è più stretta del ritaglio più grande, sarà meno nitida
      avvisoNitida.hidden = !(p.massima && Math.min(W, H * p.forma) < p.massima);
      avvisoNitida.textContent = `La foto è piccola: ${p.dove || 'sugli schermi grandi'} sarà un po' meno nitida.`;
      const prima = tagli[n];
      fw = 0; fh = 0;
      if (prima?.fw) {
        misura(false);
        // (la cornice ha le stesse misure di prima, se la finestra non è cambiata: si rimette la foto dov'era)
        if (Math.abs(prima.fw - fw) < 1 && Math.abs(prima.fh - fh) < 1) { zoom = prima.zoom; lente.value = String(zoom); x = prima.x; y = prima.y; blocca(); }
      } else { zoom = 1; lente.value = '1'; misura(true); }
    } else avvisoNitida.hidden = true;
    metti(tasti, n === 0 ? annulla : indietro, n === quanti - 1 ? usa : avanti);
    if (ritaglio) quadro.focus({ preventScroll: true });
    else scrivi?.focus({ preventScroll: true });
  }
  const f = finestra(titolo, h('div', { class: 'c-ritaglio__dentro' }, passoNome, frase, quadro, avvisoNitida, zoomRiga, blocco, tasti),
    { larga: passi.some((p) => p.forma > 1), quandoChiude: () => { osserva.disconnect(); URL.revokeObjectURL(url); } });
  // mentre la foto parte non si chiude (Esc, la X o un tocco fuori)
  f.dialogo.addEventListener('cancel', (e) => { if (occupata) e.preventDefault(); });
  f.dialogo.addEventListener('click', (e) => {
    const dopoTrascinato = performance.now() - lasciato < 400;
    if (dopoTrascinato || occupata) { if (e.target === f.dialogo || e.target.closest?.('.g-x')) e.stopImmediatePropagation(); lasciato = -Infinity; }
  }, true);
  const osserva = new ResizeObserver(() => { if (n < passi.length) misura(false); });
  vaiA(0);
  osserva.observe(quadro);
}

const metti = (dove, ...figli) => dove.replaceChildren(...figli);

/** Una tela con il ritaglio, larga `w` e alta `w / forma`, disegnata da `fonte`. */
function tela(fonte, sx, sy, sw, sh, w, forma) {
  const c = document.createElement('canvas');
  c.width = w; c.height = Math.round(w / forma);
  const g = c.getContext('2d', { alpha: false });
  // (sotto, il fondo chiaro del sito: senza, le parti trasparenti di un PNG diventano nere; è lo stesso --carta che si
  // vede sotto la foto nella finestra del ritaglio, .c-ritaglio in catalogo.css)
  g.fillStyle = '#faf9f7';
  g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(fonte, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c;
}
const comeBlob = (c, tipo, qualita) => new Promise((fatto) => c.toBlob((b) => fatto(b), tipo, qualita));

/**
 * Il ritaglio nelle larghezze che la foto regge, in AVIF dove il browser lo sa fare e in WebP o JPEG (dove il WebP non
 * c'è: Safari sull'iPhone), aggiunto al modulo da mandare al Worker con i nomi «<prefisso><larghezza>.<formato>».
 *
 * @param {object} o.forma       larghezza su altezza
 * @param {number[]} o.larghezze le larghezze, dalla più piccola
 * @param {FormData} o.modulo    dove aggiungere i file (uno nuovo se manca)
 * @param {string} o.prefisso    davanti al nome dei file ('o-', 'v-' per le foto delle sezioni)
 * @param {boolean} o.misure     aggiunge i campi «larghezza» e «altezza» della più grande (le foto dei prodotti)
 * @param {object} o.jpeg        { qualita, fino }: con il solo JPEG la qualità e la larghezza più grande
 * @param {number} o.peso        byte: un file più pesante si rifà con meno qualità (due volte al più)
 */
export async function comprimi(img, { sx, sy, sw, sh }, { forma, larghezze, modulo = new FormData(), prefisso = '', misure = false, jpeg = { qualita: 0.86, fino: Infinity }, peso = Infinity }) {
  // (un file troppo pesante per il Worker si rifà con meno qualità)
  const leggero = async (c, tipo, q) => {
    let b = await comeBlob(c, tipo, q);
    for (const meno of [0.12, 0.24]) { if (!b || b.type !== tipo || b.size <= peso) break; b = await comeBlob(c, tipo, q - meno); }
    return b;
  };
  let larghe = larghezze.filter((w) => w <= Math.floor(sw + 0.5));
  if (!larghe.length) larghe = [larghezze[0]];
  // il primo giro, alla larghezza più grande, dice che cosa sa fare il browser: AVIF, WebP o solo JPEG
  let avif = null, comune = null;
  const fatti = [];
  let fonte = null;
  for (const w of [...larghe].reverse()) {
    const c = fonte ? tela(fonte, 0, 0, fonte.width, fonte.height, w, forma) : tela(img, sx, sy, sw, sh, w, forma);
    fonte = c;
    if (avif !== false) {
      const b = await leggero(c, 'image/avif', 0.6);
      avif = b?.type === 'image/avif';
      if (avif) fatti.push([b, w, 'avif']);
    }
    if (comune !== 'jpg') {
      const b = await leggero(c, 'image/webp', 0.82);
      if (b?.type === 'image/webp') { comune = 'webp'; fatti.push([b, w, 'webp']); continue; }
      comune = 'jpg';
    }
    // (con il solo JPEG, che pesa circa il doppio, le larghezze oltre `fino` non si fanno)
    if (w > jpeg.fino && larghe.some((x) => x <= jpeg.fino)) continue;
    const j = await leggero(c, 'image/jpeg', jpeg.qualita);
    if (!j) throw new Error('canvas');
    fatti.push([j, w, 'jpg']);
  }
  // le larghezze vere: quelle che hanno il formato che va ovunque
  const vere = fatti.filter(([, , t]) => t !== 'avif').map(([, w]) => w);
  const massima = Math.max(...vere);
  if (misure) {
    modulo.append('larghezza', String(massima));
    modulo.append('altezza', String(Math.round(massima / forma)));
  }
  for (const [b, w, t] of fatti) if (vere.includes(w)) modulo.append('file', b, `${prefisso}${w}.${t}`);
  return modulo;
}
