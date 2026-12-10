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
//     civico il cursore resta nel campo, dopo la via («Via Roma, »; prima, « Rue de Rivoli», dove il numero va davanti),
//     con l'invito ad aggiungerlo, e «Continua» si ferma una volta (scheda.js, `civicoMancante`); uscendo dal campo
//     senza aggiungere niente la via resta senza la virgola in fondo; se il luogo è in un altro Paese non si riempie
//     niente;
//   - il dettaglio che arriva quando il cliente è già andato avanti non scrive sopra ciò che ha scritto lui in CAP, città
//     o provincia, e non gli riporta il cursore nella via; «Continua» lo aspetta (`inArrivo`) invece di segnare in rosso
//     i campi che stanno per riempirsi (revisione del 2026-12-10);
//   - una «sessione» (UUID v4) per giro di scrittura: dal primo tasto all'uscita dal campo o al dettaglio che la chiude
//     (per Google una sessione va dal primo tasto alla scelta; Esc chiude l'elenco ma non il giro);
//   - se il dettaglio tarda più di un terzo di secondo compare la rotella «filo che cuce» (rotella.mjs, regola del
//     2026-12-04);
//   - l'elenco sta tutto nello schermo libero, fra la testata (e la barra della promozione) e la tastiera del telefono
//     (visualViewport) o la barra in fondo: la pagina sale una volta per fargli posto, poi si apre dove c'è più posto,
//     e se nemmeno così le voci ci stanno scorre lui, con il logo sempre in vista (revisione del 2026-12-10: su un
//     iPhone SE le prime voci finivano sotto la promozione, o le ultime e il logo sotto la tastiera). Solo quando scorre
//     l'elenco si prende la rotella e il dito (`data-lenis-prevent`); se no scorrono la pagina.
// Il logo «Google Maps» sta nello stesso riquadro dei suggerimenti, in fondo (regole di Google per i suoi contenuti
// mostrati senza una mappa: alto tra 16 e 19 px, 10 px liberi a sinistra, a destra e sopra, 5 sotto).
//
// Il logo si scarica entrando nel campo, non all'apertura della pagina.
//
// Per le prove: il riquadro è `[data-suggerimenti-box]`, le voci `[role="option"]`; il modulo ha
// `data-suggerimenti-spenti` quando il Worker risponde che sono spenti o finiti per oggi.

import { TESTI, paeseDi } from './ordine.mjs';
import { ROTELLA, attese } from './rotella.mjs';

const T = TESTI.scheda.spedizione.indirizzo.suggerimenti || {};
const ATTESA_TASTI = 250;
const MINIMO = 3;
const MASSIMO = 120;
// i modi di scrivere che sono tasti veri (non l'autocompilazione, che arriva senza inputType o come «sostituzione»)
const SCRITTURA = /^(insert(Text|CompositionText|FromPaste|FromDrop|LineBreak)|delete)/;
// i campi che il dettaglio riempie oltre alla via: quelli che il cliente scrive mentre aspetta restano suoi
const RIEMPITI = ['cap', 'citta', 'provincia'];
// quanto «Continua» aspetta il dettaglio, al più (il Worker risponde entro due secondi: questo è il caso della rete persa)
const ATTESA_MASSIMA = 5000;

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
  const lista = document.createElement('ul');
  lista.className = 'suggerimenti__elenco';
  lista.id = 'campo-indirizzo-suggerimenti';
  lista.setAttribute('role', 'listbox');
  lista.setAttribute('aria-label', T.elenco || 'Indirizzi suggeriti');
  const marchio = document.createElement('p');
  marchio.className = 'suggerimenti__marchio';
  // (senza `src`: il logo si scarica solo entrando nel campo, `caricaLogo`)
  const img = Object.assign(document.createElement('img'), { alt: T.marchio || 'Google Maps', width: 98, height: 18, decoding: 'async' });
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
  let attesa = null;           // il dettaglio scelto e non ancora arrivato: { promessa, fatto }
  const toccati = new Set();   // i campi scritti dal cliente mentre il dettaglio arrivava
  let segnaposto = null;       // la via scelta senza civico: { pieno: 'Via Roma, ', pulito: 'Via Roma', cursore }
  let civicoFermato = false;   // «Continua» si è già fermato una volta per il civico
  const aspetta = attese(() => { rotella.hidden = false; }, () => { rotella.hidden = true; }, 333);
  const ridotto = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  const aperto = () => !box.hidden;
  function caricaLogo() {
    if (!img.getAttribute('src')) img.src = logo;
  }
  /** Il dettaglio non è più atteso: arrivato, lasciato o fallito. */
  function finisciAttesa() {
    attesa?.fatto();
    attesa = null;
  }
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
    finisciAttesa();
  }
  function chiudi() {
    if (!aperto() && !voci.length) return;
    box.hidden = true;
    box.classList.remove('suggerimenti--sopra');
    lista.style.maxHeight = '';
    lista.removeAttribute('data-lenis-prevent');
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
    segnaposto = null;
    const n = invito();
    if (!n) return;
    n.remove();
    const ids = (campo.getAttribute('aria-describedby') || '').split(/\s+/).filter((x) => x && x !== 'campo-indirizzo-civico');
    if (ids.length) campo.setAttribute('aria-describedby', ids.join(' ')); else campo.removeAttribute('aria-describedby');
  }

  // ------------------------------------------------------------------ l'elenco
  /** La voce `i` in vista dentro l'elenco, quando l'elenco scorre (senza spostare la pagina, come farebbe
   *  scrollIntoView). */
  function mettiInVista(i) {
    const li = lista.children[i];
    if (!li) return;
    if (li.offsetTop < lista.scrollTop) lista.scrollTop = li.offsetTop;
    else if (li.offsetTop + li.offsetHeight > lista.scrollTop + lista.clientHeight) lista.scrollTop = li.offsetTop + li.offsetHeight - lista.clientHeight;
  }
  function evidenzia(i) {
    attiva = i;
    lista.querySelectorAll('[role="option"]').forEach((li, k) => li.setAttribute('aria-selected', k === i ? 'true' : 'false'));
    if (i >= 0) {
      campo.setAttribute('aria-activedescendant', lista.children[i].id);
      mettiInVista(i);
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
    caricaLogo();
    const primaVolta = box.hidden;
    box.hidden = false;
    lista.scrollTop = 0;
    campo.setAttribute('aria-expanded', 'true');
    campo.removeAttribute('aria-activedescendant');
    // (le frecce solo a chi ha mouse e tastiera: con il lettore di schermo del telefono si scorre col dito)
    const quante = voci.length === 1 ? (T.trovato || '') : (T.trovati || '').replace('{n}', voci.length);
    voce.textContent = [quante, matchMedia('(pointer: fine)').matches ? T.frecce : ''].filter(Boolean).join(' ');
    if (primaVolta) sistemato = false;
    sistema();
  }

  /** L'altezza dell'elenco che scorre, al più `h`, tagliata a metà di una voce: così si vede che sotto ce ne sono altre
   *  (su iOS la barra di scorrimento non c'è finché non si scorre), e l'elenco scorre solo di un tratto che si vede, mai
   *  di pochi punti (controllo del 2026-12-10: tagliato fra due voci, o 10 px di troppo che fermavano la rotella). */
  function taglio(h) {
    const cima = lista.getBoundingClientRect().top;
    const voci = [...lista.children].map((li) => { const r = li.getBoundingClientRect(); return { su: r.top - cima, alta: r.height }; });
    const i = voci.findIndex((v) => h < v.su + v.alta);
    if (i < 0) return h;
    const v = voci[i];
    if (h - v.su > v.alta * 0.65) return v.su + v.alta / 2;
    if (h - v.su < v.alta * 0.35 && i > 0) return voci[i - 1].su + voci[i - 1].alta / 2;
    return h;
  }

  /** L'elenco in vista, tutto: sotto la testata e la barra della promozione, sopra la barra in fondo e sopra la tastiera
   *  del telefono (che su iPhone accorcia solo `visualViewport`). La prima volta che compare la pagina sale quanto serve
   *  perché ci stia sotto il campo, al più fino a portare il campo sotto la testata (con la stessa strada degli altri
   *  scorrimenti del sito, `endero:scorri`); poi l'elenco si apre dove c'è più posto, e se le voci non ci stanno l'elenco
   *  scorre, con il logo sempre in vista. `scorri: false` per i ricontrolli (la pagina si è mossa, la tastiera pure). */
  function sistema({ scorri = true } = {}) {
    if (!aperto()) return;
    const vv = window.visualViewport;
    const alto = (sel) => document.querySelector(sel)?.getBoundingClientRect().bottom || 0;
    const su = Math.max(alto('[data-testata]'), alto('[data-promo-barra]'), vv ? vv.offsetTop : 0, 0) + 8;
    const fondo = form.querySelector('[data-fondo]')?.getBoundingClientRect().top ?? innerHeight;
    const giu = Math.min(fondo, vv ? vv.offsetTop + vv.height : innerHeight) - 8;
    // il riquadro com'è, con tutte le voci, attaccato sotto la casella (il blocco del campo ha sotto anche l'avviso)
    lista.style.maxHeight = '';
    box.classList.remove('suggerimenti--sopra');
    box.style.bottom = '';
    const b = blocco.getBoundingClientRect();
    const c = campo.getBoundingClientRect();
    box.style.top = `${Math.round(c.bottom - b.top + 6)}px`;
    const intero = box.offsetHeight;
    let { top, bottom } = c;
    if (scorri && !sistemato) {
      sistemato = true;
      const di = Math.min(bottom + 6 + intero - giu, top - su);
      if (di > 1) {
        document.dispatchEvent(new CustomEvent('endero:scorri', { detail: { di, subito: ridotto() } }));
        // (dove sarà il campo a pagina ferma; se la pagina non può salire tanto, lo corregge il ricontrollo)
        top -= di;
        bottom -= di;
      }
    }
    const sotto = giu - bottom - 6;
    const sopra = top - 6 - su;
    const dovesopra = intero > sotto && sopra > sotto;
    const spazio = dovesopra ? sopra : sotto;
    if (intero > spazio) lista.style.maxHeight = `${Math.max(Math.floor(taglio(spazio - (intero - lista.offsetHeight))), 96)}px`;
    if (dovesopra) {
      box.classList.add('suggerimenti--sopra');
      box.style.top = '';
      box.style.bottom = `${Math.round(b.bottom - c.top + 6)}px`;
    }
    // l'elenco che scorre da sé si prende la rotella e il dito (Lenis lo lascia stare); se no scorrono la pagina
    lista.toggleAttribute('data-lenis-prevent', lista.scrollHeight > lista.clientHeight + 1);
    if (attiva >= 0) mettiInVista(attiva);
  }
  // la pagina o la tastiera si sono mosse (lo scorrimento chiesto qui sopra è finito, il cliente scorre, la tastiera si
  // apre): l'elenco si risistema, senza far scorrere di nuovo la pagina
  let ricontrollo = 0;
  const risistema = () => {
    if (!aperto()) return;
    clearTimeout(ricontrollo);
    ricontrollo = setTimeout(() => sistema({ scorri: false }), 120);
  };
  addEventListener('scroll', risistema, { passive: true });
  addEventListener('resize', risistema);
  window.visualViewport?.addEventListener('resize', risistema);
  window.visualViewport?.addEventListener('scroll', risistema);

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
    // spenti, o finiti per oggi (tetto del giorno, Google fermo): la pagina smette di chiedere per tutta la visita
    if (j?.spento || j?.finiti) { spegni(); return; }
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

  /** La via scelta senza civico, lasciata com'era: senza la virgola (o lo spazio) messa per il numero. */
  function pulisciSegnaposto() {
    if (!segnaposto || campo.value !== segnaposto.pieno) return;
    riempiendo = true;
    try { scrivi('indirizzo', segnaposto.pulito); } finally { riempiendo = false; }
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
    toccati.clear();
    let fatto;
    const mia = { promessa: new Promise((r) => { fatto = r; }), fatto: () => fatto() };
    attesa = mia;
    const fine = aspetta.da();
    try {
      const j = await chiediAlServer(url, { azione: 'dettagli', id: v.id, paese: p, sessione: s }, ctrl.signal);
      // (la sessione è chiusa dal dettaglio: il prossimo giro di scrittura ne apre una nuova)
      if (sessione === s) sessione = null;
      if (ctrl.signal.aborted || dettaglio !== ctrl) return;
      dettaglio = null;
      if (j?.spento || j?.finiti) { spegni(); return; }
      const x = j?.indirizzo;
      // un altro Paese (o nessun indirizzo): non si riempie niente, resta ciò che il cliente ha scritto
      if (!x || x.paese !== paese()) return;
      // il cliente, intanto, è andato in un altro campo: il cursore resta dov'è
      const qui = document.activeElement;
      const fuocoQui = !qui || qui === document.body || qui === campo || box.contains(qui);
      togliInvito();
      riempiendo = true;
      try {
        let riga = x.civico ? x.riga : '';
        if (!x.civico && x.via) {
          // senza civico, lo spazio per il numero: «Via Roma, |», «Hauptstraße |», «| Rue de Rivoli»
          const pieno = x.numeroPrima ? ` ${x.via}` : `${x.via}${p === 'IT' ? ', ' : ' '}`;
          segnaposto = { pieno, pulito: x.via, cursore: x.numeroPrima ? 0 : pieno.length };
          civicoFermato = false;
          riga = pieno;
        }
        if (riga) scrivi('indirizzo', riga);
        // (CAP, città e provincia scritti dal cliente mentre il dettaglio arrivava restano i suoi)
        if (x.cap && !toccati.has('cap')) scrivi('cap', x.cap);
        if (x.citta && !toccati.has('citta')) scrivi('citta', x.citta);
        if (p === 'IT' && x.provincia && !toccati.has('provincia')) scrivi('provincia', x.provincia);
      } finally {
        riempiendo = false;
      }
      if (segnaposto) {
        // senza civico: il cursore resta nel campo, nello spazio per il numero, e un invito breve
        const nota = document.createElement('p');
        nota.className = 'campo__forse campo__forse--civico';
        nota.id = 'campo-indirizzo-civico';
        nota.textContent = T.civico || '';
        (document.getElementById('campo-indirizzo-errore') || campo).after(nota);
        campo.setAttribute('aria-describedby', [campo.getAttribute('aria-describedby'), nota.id].filter(Boolean).join(' '));
        voce.textContent = T.civico || '';
        if (fuocoQui) {
          campo.focus({ preventScroll: true });
          campo.setSelectionRange(segnaposto.cursore, segnaposto.cursore);
        } else pulisciSegnaposto();
      } else if (fuocoQui) {
        campo.focus({ preventScroll: true });
        campo.setSelectionRange(campo.value.length, campo.value.length);
      }
    } finally {
      fine();
      if (attesa === mia) finisciAttesa();
    }
  }

  /** Per «Continua» (scheda.js): l'indirizzo scelto senza civico, con l'invito in vista e la via com'era. La prima
   *  volta il cursore torna nel campo, nello spazio per il numero, e si restituisce l'invito da portare in vista; le
   *  altre volte si va avanti, con la via senza la virgola in fondo. null se non manca niente. */
  function civicoMancante() {
    const nota = invito();
    if (!nota || !segnaposto || (campo.value !== segnaposto.pieno && campo.value !== segnaposto.pulito)) return null;
    if (civicoFermato) { pulisciSegnaposto(); return null; }
    civicoFermato = true;
    riempiendo = true;
    try { scrivi('indirizzo', segnaposto.pieno); } finally { riempiendo = false; }
    campo.focus({ preventScroll: true });
    campo.setSelectionRange(segnaposto.cursore, segnaposto.cursore);
    return nota;
  }

  /** Per «Continua» (scheda.js): il dettaglio scelto e non ancora arrivato, da aspettare (al più ATTESA_MASSIMA); null
   *  se non c'è niente in arrivo. */
  function inArrivo() {
    if (!attesa) return null;
    return Promise.race([attesa.promessa, new Promise((r) => { setTimeout(r, ATTESA_MASSIMA); })]);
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
    // (CAP, città o provincia scritti dal cliente mentre il dettaglio arriva: il dettaglio non li riscrive)
    if (attesa && e.isTrusted && RIEMPITI.includes(e.target.name)) toccati.add(e.target.name);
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
  campo.addEventListener('focus', caricaLogo);
  campo.addEventListener('focusout', (e) => {
    if (box.contains(e.relatedTarget)) return;
    interrompi();
    chiudi();
    // il giro di scrittura finisce qui: tornando nel campo se ne apre uno nuovo (revisione del 2026-12-10)
    sessione = null;
    pulisciSegnaposto();
  });

  // mouse e dito: il clic su una voce la sceglie; il fuoco resta nel campo (niente tastiera che si chiude e si riapre)
  let tocco = null;
  box.addEventListener('mousedown', (e) => e.preventDefault());
  box.addEventListener('pointerdown', (e) => { tocco = { x: e.clientX, y: e.clientY, y0: scrollY, s0: lista.scrollTop, mosso: false }; });
  box.addEventListener('pointermove', (e) => {
    if (tocco && (Math.abs(e.clientX - tocco.x) > 10 || Math.abs(e.clientY - tocco.y) > 10)) tocco.mosso = true;
  });
  box.addEventListener('pointercancel', () => { if (tocco) tocco.mosso = true; });
  box.addEventListener('click', (e) => {
    const li = e.target.closest('[role="option"]');
    // una strisciata (il dito che scorre la pagina) non è una scelta
    const strisciata = tocco && (tocco.mosso || Math.abs(scrollY - tocco.y0) > 2 || Math.abs(lista.scrollTop - tocco.s0) > 2);
    tocco = null;
    if (!li || strisciata) return;
    scegli(Number(li.dataset.indice));
  });
  lista.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const li = e.target.closest('[role="option"]');
    if (li && Number(li.dataset.indice) !== attiva) evidenzia(Number(li.dataset.indice));
  });

  return { chiudi, spegni, inArrivo, civicoMancante };
}
