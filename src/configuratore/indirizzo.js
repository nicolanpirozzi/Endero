// I suggerimenti di indirizzo nel passo Spedizione (proprietario, 2026-12-10): mentre si scrive «Via e numero civico»
// compaiono sotto il campo fino a cinque indirizzi di Google; sceglierne uno riempie via e civico, CAP, città e
// provincia. Solo dove sono accesi: il build mette sul modulo `data-suggerimenti` (l'indirizzo della nostra API) e
// `data-google-logo` solo con SUGGERIMENTI_INDIRIZZO=1 (build/costruisci.mjs); senza, e senza script, il campo è quello
// di sempre. Google lo chiama solo il Worker (worker/indirizzo.mjs): la pagina parla solo con il nostro sito.
//
// Come si usa (combobox ARIA, schema «lista con selezione manuale»):
//   - si apre dopo 250 ms dall'ultimo tasto, con almeno 3 caratteri; la richiesta di prima si interrompe;
//   - frecce su e giù per muoversi, Invio per scegliere, Esc per chiudere; Tab chiude senza scegliere (scelta nostra:
//     chi scrive l'indirizzo per intero non si ritrova un indirizzo che non ha scelto);
//   - mouse e dito: si sceglie con il clic; una strisciata del dito sull'elenco non sceglie;
//   - l'autocompilazione del browser (che riempie tutti i campi insieme) non apre l'elenco;
//   - i campi si riempiono sempre con il dettaglio chiesto al Worker, mai con il testo del suggerimento; se manca il
//     civico il cursore resta nel campo, dopo la via, con l'invito ad aggiungerlo; se il luogo è in un altro Paese non
//     si riempie niente;
//   - una «sessione» (UUID v4) per giro di scrittura, mandata con ogni richiesta e con il dettaglio che la chiude;
//   - se il dettaglio tarda più di un terzo di secondo compare la rotella «filo che cuce» (rotella.mjs, regola del
//     2026-12-04);
//   - sul telefono l'elenco non resta sotto la tastiera (visualViewport) né sotto la barra in fondo.
// Il logo «Google Maps» sta nello stesso riquadro dei suggerimenti, in fondo (regole di Google per i suoi contenuti
// mostrati senza una mappa: alto tra 16 e 19 px, 10 px liberi a sinistra, a destra e sopra, 5 sotto).
//
// Per le prove: il riquadro è `[data-suggerimenti-box]`, le voci `[role="option"]`; il modulo ha
// `data-suggerimenti-spenti` quando il Worker risponde che sono spenti.

import { TESTI, paeseDi } from './ordine.mjs';
import { ROTELLA, attese } from './rotella.mjs';

const T = TESTI.scheda.spedizione.indirizzo.suggerimenti || {};
const ATTESA_TASTI = 250;
const MINIMO = 3;
const MASSIMO = 120;
// i modi di scrivere che sono tasti veri (non l'autocompilazione, che arriva senza inputType o come «sostituzione»)
const SCRITTURA = /^(insert(Text|CompositionText|FromPaste|FromDrop|LineBreak)|delete)/;

/** Un UUID v4 (crypto.randomUUID dove c'è; Safari prima della 15.4 no). */
function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Tutto ciò che va al server passa da qui, e solo da qui. Se il consulente dicesse che il cliente deve parlare con Google
 * direttamente (senza passare dal nostro Worker), si cambia solo questa funzione.
 * @returns {Promise<object|null>} la risposta letta, o null (rete, risposta non buona)
 */
async function chiediAlServer(url, corpo, segnale) {
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), credentials: 'same-origin', signal: segnale });
    const j = await r.json().catch(() => null);
    return j && typeof j === 'object' ? j : null;
  } catch {
    return null;
  }
}

/** Accende i suggerimenti sul campo «indirizzo» del modulo, se il modulo li prevede. */
export function suggerimentiIndirizzo(form) {
  const url = form.dataset.suggerimenti;
  const logo = form.dataset.googleLogo;
  const campo = form.elements.indirizzo;
  if (!url || !logo || !campo || !(campo instanceof HTMLInputElement)) return null;
  const blocco = campo.closest('.misura');
  const el = (n) => form.elements[n];

  // ------------------------------------------------------------------ il riquadro
  const box = document.createElement('div');
  box.className = 'suggerimenti';
  box.dataset.suggerimentiBox = '';
  box.hidden = true;
  // (Lenis non deve prendersi le strisciate sul riquadro)
  box.setAttribute('data-lenis-prevent', '');
  const lista = document.createElement('ul');
  lista.className = 'suggerimenti__elenco';
  lista.id = 'campo-indirizzo-suggerimenti';
  lista.setAttribute('role', 'listbox');
  lista.setAttribute('aria-label', T.elenco || 'Indirizzi suggeriti');
  const marchio = document.createElement('p');
  marchio.className = 'suggerimenti__marchio';
  const img = Object.assign(document.createElement('img'), { src: logo, alt: T.marchio || 'Google Maps', width: 98, height: 18, decoding: 'async' });
  img.setAttribute('translate', 'no');
  marchio.append(img);
  box.append(lista, marchio);
  const voce = document.createElement('p');
  voce.className = 'nascosto';
  voce.setAttribute('aria-live', 'polite');
  // l'attesa del dettaglio: la rotella piccola accanto al campo
  const rotella = document.createElement('div');
  rotella.className = 'suggerimenti__attesa';
  rotella.hidden = true;
  rotella.setAttribute('role', 'status');
  rotella.innerHTML = ROTELLA;
  rotella.querySelector('p').textContent = T.attesa || '';
  blocco.classList.add('misura--suggerimenti');
  blocco.append(box, rotella, voce);

  campo.setAttribute('role', 'combobox');
  campo.setAttribute('aria-autocomplete', 'list');
  campo.setAttribute('aria-expanded', 'false');
  campo.setAttribute('aria-controls', lista.id);

  // ------------------------------------------------------------------ stato
  let spento = false;
  let sessione = null;         // il giro di scrittura in corso (UUID v4), finché un dettaglio non lo chiude
  let voci = [];               // i suggerimenti in vista: { id, testo, principale, secondario }
  let attiva = -1;
  let timer = 0;
  let richiesta = null;        // AbortController della richiesta di suggerimenti in corso
  let dettaglio = null;        // AbortController del dettaglio in corso (non lo ferma l'uscita dal campo)
  let giro = 0;                // ogni richiesta nuova (o un cambio) rende vecchie le risposte di prima
  let riempiendo = false;      // i campi li sta scrivendo la pagina: i loro avvisi «input» non sono tasti
  let sistemato = false;       // lo scorrimento per far vedere l'elenco si fa una volta, quando compare
  const aspetta = attese(() => { rotella.hidden = false; }, () => { rotella.hidden = true; }, 333);

  const aperto = () => !box.hidden;
  function interrompi() {
    clearTimeout(timer);
    timer = 0;
    giro++;
    richiesta?.abort();
    richiesta = null;
  }
  /** Il dettaglio scelto non serve più: il cliente ha ripreso a scrivere, o ha cambiato Paese. */
  function lasciaDettaglio() {
    dettaglio?.abort();
    dettaglio = null;
    aspetta.via();
  }
  function chiudi() {
    if (!aperto() && !voci.length) return;
    box.hidden = true;
    box.classList.remove('suggerimenti--sopra');
    voci = [];
    attiva = -1;
    lista.replaceChildren();
    campo.setAttribute('aria-expanded', 'false');
    campo.removeAttribute('aria-activedescendant');
  }
  /** Spento dal Worker: il campo torna quello di sempre, per tutta la visita. */
  function spegni() {
    spento = true;
    interrompi();
    chiudi();
    for (const a of ['role', 'aria-autocomplete', 'aria-expanded', 'aria-controls', 'aria-activedescendant']) campo.removeAttribute(a);
    box.remove();
    form.dataset.suggerimentiSpenti = '';
  }
  const invito = () => blocco.querySelector('.campo__forse--civico');
  function togliInvito() {
    const n = invito();
    if (!n) return;
    n.remove();
    const ids = (campo.getAttribute('aria-describedby') || '').split(/\s+/).filter((x) => x && x !== 'campo-indirizzo-civico');
    if (ids.length) campo.setAttribute('aria-describedby', ids.join(' ')); else campo.removeAttribute('aria-describedby');
  }

  // ------------------------------------------------------------------ l'elenco
  function evidenzia(i) {
    attiva = i;
    lista.querySelectorAll('[role="option"]').forEach((li, k) => li.setAttribute('aria-selected', k === i ? 'true' : 'false'));
    if (i >= 0) {
      const li = lista.children[i];
      campo.setAttribute('aria-activedescendant', li.id);
      li.scrollIntoView?.({ block: 'nearest' });
    } else campo.removeAttribute('aria-activedescendant');
  }
  function mostra(nuove) {
    voci = nuove.slice(0, 5);
    attiva = -1;
    lista.replaceChildren(...voci.map((v, i) => {
      const li = document.createElement('li');
      li.id = `campo-indirizzo-suggerimento-${i}`;
      li.className = 'suggerimenti__voce';
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      li.dataset.indice = String(i);
      const p = document.createElement('span');
      p.className = 'suggerimenti__principale';
      p.textContent = v.principale || v.testo;
      li.append(p);
      if (v.secondario) {
        const s = document.createElement('span');
        s.className = 'suggerimenti__secondario';
        s.textContent = v.secondario;
        li.append(' ', s);
      }
      return li;
    }));
    if (!voci.length) { chiudi(); return; }
    const primaVolta = box.hidden;
    box.hidden = false;
    campo.setAttribute('aria-expanded', 'true');
    campo.removeAttribute('aria-activedescendant');
    voce.textContent = voci.length === 1 ? (T.trovato || '') : (T.trovati || '').replace('{n}', voci.length);
    if (primaVolta) sistemato = false;
    sistema();
  }

  /** L'elenco in vista: sopra la barra in fondo e sopra la tastiera del telefono (che su iPhone accorcia solo
   *  `visualViewport`). Se non ci sta sotto il campo, la pagina sale una volta (con la stessa strada degli altri
   *  scorrimenti del sito, `endero:scorri`); se nemmeno così, l'elenco si apre sopra il campo. */
  function sistema() {
    if (!aperto()) return;
    // sotto la casella, attaccato (il blocco del campo ha sotto anche l'avviso)
    const b = blocco.getBoundingClientRect();
    const c0 = campo.getBoundingClientRect();
    box.classList.remove('suggerimenti--sopra');
    box.style.top = `${Math.round(c0.bottom - b.top + 6)}px`;
    box.style.bottom = '';
    const vv = window.visualViewport;
    const fondo = form.querySelector('[data-fondo]')?.getBoundingClientRect().top ?? innerHeight;
    const giu = Math.min(fondo, vv ? vv.offsetTop + vv.height : innerHeight) - 8;
    const su = Math.max(document.querySelector('[data-testata]')?.getBoundingClientRect().bottom || 0, vv ? vv.offsetTop : 0, 0) + 8;
    const c = campo.getBoundingClientRect();
    const r = box.getBoundingClientRect();
    if (r.bottom <= giu) return;
    const serve = r.bottom - giu;
    const posso = c.top - su;
    if (!sistemato && posso >= serve) {
      sistemato = true;
      document.dispatchEvent(new CustomEvent('endero:scorri', { detail: { di: serve, subito: matchMedia('(prefers-reduced-motion: reduce)').matches } }));
      return;
    }
    // sopra il campo, se lì c'è più posto
    if (c.top - su > giu - c.bottom) {
      box.classList.add('suggerimenti--sopra');
      box.style.top = '';
      box.style.bottom = `${Math.round(b.bottom - c.top + 6)}px`;
    }
  }
  window.visualViewport?.addEventListener('resize', () => { if (aperto()) sistema(); });

  // ------------------------------------------------------------------ le richieste
  function paese() {
    return paeseDi({ paese: el('paese')?.value })?.id || '';
  }
  async function cerca() {
    timer = 0;
    const testo = campo.value.replace(/\s+/g, ' ').trim();
    const p = paese();
    if (spento || !p || [...testo].length < MINIMO || [...testo].length > MASSIMO || document.activeElement !== campo) { chiudi(); return; }
    sessione ||= uuid();
    richiesta?.abort();
    const mio = ++giro;
    const ctrl = new AbortController();
    richiesta = ctrl;
    const j = await chiediAlServer(url, { azione: 'suggerimenti', testo, paese: p, sessione }, ctrl.signal);
    if (mio !== giro || ctrl.signal.aborted) return;
    richiesta = null;
    if (j?.spento) { spegni(); return; }
    // (il campo è cambiato intanto, o non ha più il fuoco: niente elenco)
    if (document.activeElement !== campo) return;
    mostra(Array.isArray(j?.suggerimenti) ? j.suggerimenti.filter((v) => v && typeof v.id === 'string' && typeof v.testo === 'string') : []);
  }

  /** Scrive un campo come se lo scrivesse il cliente: gli altri script (controlli, conti, salvataggio) se ne accorgono. */
  function scrivi(nome, valore) {
    const x = el(nome);
    if (!x || x.disabled || x.value === valore) return;
    x.value = valore;
    x.dispatchEvent(new Event('input', { bubbles: true }));
    x.dispatchEvent(new Event('change', { bubbles: true }));
  }

  async function scegli(i) {
    const v = voci[i];
    if (!v) return;
    const p = paese();
    const s = sessione;
    interrompi();
    chiudi();
    if (!p || !s) return;
    lasciaDettaglio();
    const ctrl = new AbortController();
    dettaglio = ctrl;
    const fine = aspetta.da();
    const j = await chiediAlServer(url, { azione: 'dettagli', id: v.id, paese: p, sessione: s }, ctrl.signal);
    fine();
    // (la sessione è chiusa dal dettaglio: il prossimo giro di scrittura ne apre una nuova)
    if (sessione === s) sessione = null;
    if (ctrl.signal.aborted || dettaglio !== ctrl) return;
    dettaglio = null;
    if (j?.spento) { spegni(); return; }
    const x = j?.indirizzo;
    // un altro Paese (o nessun indirizzo): non si riempie niente, resta ciò che il cliente ha scritto
    if (!x || x.paese !== paese()) return;
    riempiendo = true;
    try {
      const riga = x.civico ? x.riga : x.via ? (x.numeroPrima ? x.via : `${x.via}${p === 'IT' ? ', ' : ' '}`) : '';
      if (riga) scrivi('indirizzo', riga);
      if (x.cap) scrivi('cap', x.cap);
      if (x.citta) scrivi('citta', x.citta);
      if (p === 'IT' && x.provincia) scrivi('provincia', x.provincia);
    } finally {
      riempiendo = false;
    }
    togliInvito();
    if (!x.civico && x.via) {
      // senza civico: il cursore resta nel campo, dopo la via (o prima, dove il numero va davanti), e un invito breve
      const nota = document.createElement('p');
      nota.className = 'campo__forse campo__forse--civico';
      nota.id = 'campo-indirizzo-civico';
      nota.textContent = T.civico || '';
      (document.getElementById('campo-indirizzo-errore') || campo).after(nota);
      campo.setAttribute('aria-describedby', [campo.getAttribute('aria-describedby'), nota.id].filter(Boolean).join(' '));
      campo.focus({ preventScroll: true });
      const dove = x.numeroPrima ? 0 : campo.value.length;
      campo.setSelectionRange(dove, dove);
      voce.textContent = T.civico || '';
    } else {
      campo.focus({ preventScroll: true });
      campo.setSelectionRange(campo.value.length, campo.value.length);
    }
  }

  // ------------------------------------------------------------------ gli eventi
  campo.addEventListener('input', (e) => {
    if (spento || riempiendo) return;
    togliInvito();
    lasciaDettaglio();
    // solo i tasti veri: l'autocompilazione del browser arriva senza inputType (Chrome, Firefox) o come
    // «insertReplacementText» (Safari), e non deve aprire l'elenco
    if (!(e instanceof InputEvent) || !SCRITTURA.test(e.inputType || '')) { interrompi(); chiudi(); return; }
    clearTimeout(timer);
    // (mentre si aspetta, i suggerimenti in vista non sono più di questo testo: via la richiesta vecchia)
    richiesta?.abort();
    giro++;
    timer = setTimeout(cerca, ATTESA_TASTI);
  });
  // l'autocompilazione riempie anche gli altri campi dell'indirizzo, senza il fuoco: niente elenco
  form.addEventListener('input', (e) => {
    if (riempiendo || e.target === campo || !e.target.closest?.('.indirizzo')) return;
    if (document.activeElement !== e.target) { interrompi(); chiudi(); }
  });
  // un altro Paese: un giro nuovo
  el('paese')?.addEventListener('change', () => { interrompi(); lasciaDettaglio(); chiudi(); sessione = null; });

  campo.addEventListener('keydown', (e) => {
    if (spento || e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!aperto() || !voci.length) return;
      e.preventDefault();
      const n = voci.length;
      evidenzia(e.key === 'ArrowDown' ? (attiva + 1) % n : attiva <= 0 ? n - 1 : attiva - 1);
    } else if (e.key === 'Enter') {
      if (!aperto() || attiva < 0) return;
      // (non passa al modulo: lì Invio porta al campo dopo)
      e.preventDefault();
      e.stopPropagation();
      scegli(attiva);
    } else if (e.key === 'Escape') {
      if (!aperto()) return;
      e.preventDefault();
      e.stopPropagation();
      interrompi();
      chiudi();
    } else if (e.key === 'Tab') {
      interrompi();
      chiudi();
    }
  });
  campo.addEventListener('focusout', (e) => {
    if (box.contains(e.relatedTarget)) return;
    interrompi();
    chiudi();
  });

  // mouse e dito: il clic su una voce la sceglie; il fuoco resta nel campo (niente tastiera che si chiude e si riapre)
  let tocco = null;
  box.addEventListener('mousedown', (e) => e.preventDefault());
  box.addEventListener('pointerdown', (e) => { tocco = { x: e.clientX, y: e.clientY, y0: scrollY, mosso: false }; });
  box.addEventListener('pointermove', (e) => {
    if (tocco && (Math.abs(e.clientX - tocco.x) > 10 || Math.abs(e.clientY - tocco.y) > 10)) tocco.mosso = true;
  });
  box.addEventListener('pointercancel', () => { if (tocco) tocco.mosso = true; });
  box.addEventListener('click', (e) => {
    const li = e.target.closest('[role="option"]');
    // una strisciata (il dito che scorre la pagina) non è una scelta
    const strisciata = tocco && (tocco.mosso || Math.abs(scrollY - tocco.y0) > 2);
    tocco = null;
    if (!li || strisciata) return;
    scegli(Number(li.dataset.indice));
  });
  lista.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const li = e.target.closest('[role="option"]');
    if (li && Number(li.dataset.indice) !== attiva) evidenzia(Number(li.dataset.indice));
  });

  return { chiudi, spegni };
}
