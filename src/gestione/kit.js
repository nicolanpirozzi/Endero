// I mattoni della pagina del backoffice (proprietario, 2026-12-08: «semplice e intuitivo da utilizzare, non troppi
// passaggi, no spiegazioni didascaliche lunghe»). Ogni sezione (src/gestione/sezioni/) li usa per le sue schermate:
// così tutte si somigliano, e si toccano con il dito come con il mouse.
//
// Regole per chi scrive una sezione:
// - il testo arriva sempre come testo (h() non interpreta mai l'HTML): i dati del database li scrivono anche i clienti;
// - una frase sola dove serve, niente spiegazioni lunghe;
// - ogni attesa più lunga di un terzo di secondo ha la rotella «filo che cuce» (attesa());
// - dopo «Salva» si dice «Salvato» (avviso()), e un errore sta sotto la sua casella (modulo()).

import { ROTELLA } from '../configuratore/rotella.mjs';

// ------------------------------------------------------------------ elementi

/**
 * Crea un elemento. `attr`: attributi (class, on<evento>: funzione, hidden: booleano, dataset: oggetto, style: testo);
 * i figli possono essere testo, numeri, elementi, null/false (saltati) o elenchi di questi.
 */
export function h(tag, attr = {}, ...figli) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attr || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'html') throw new Error('h(): l\'HTML non si scrive così');
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  aggiungi(el, figli);
  return el;
}
function aggiungi(el, figli) {
  for (const f of figli.flat(Infinity)) {
    if (f === null || f === undefined || f === false || f === '') continue;
    el.append(f instanceof Node ? f : document.createTextNode(String(f)));
  }
}
/** Svuota `dove` e ci mette `figli`. */
export function metti(dove, ...figli) {
  dove.replaceChildren();
  aggiungi(dove, figli);
  return dove;
}
/** Un'icona dal disegno in SVG scritto qui (solo nostre: mai da dati). */
export function icona(svg) {
  const t = document.createElement('template');
  t.innerHTML = svg;
  return t.content.firstElementChild;
}

// ------------------------------------------------------------------ numeri e date

// (con il punto anche da 1.000 a 9.999: in italiano Intl lo mette solo dalle 10.000 in su)
const EURO = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' });
const NUMERO = new Intl.NumberFormat('it-IT', { useGrouping: 'always' });
/** Un numero all'italiana, con il punto delle migliaia: 9288 → «9.288». */
export const numero = (n) => NUMERO.format(n);
/** Centesimi in euro scritti all'italiana: 8000 → «80,00 €» (i tondi senza decimali: «80 €»), 928800 → «9.288 €». */
export function euro(c) {
  if (c === null || c === undefined || c === '') return '';
  const n = Number(c) / 100;
  return Number.isInteger(n) ? EURO.format(n).replace(/,00(?=\s?€)/, '') : EURO.format(n);
}
/** Centesimi in euro per una casella: 8050 → «80,50», 8000 → «80». */
export const euroCasella = (c) => (c === null || c === undefined || c === '' ? '' : (Number(c) / 100).toFixed(2).replace('.', ',').replace(/,00$/, ''));
const GIORNO = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Rome' });
const ORA = new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' });
/** Una data ISO all'italiana: «8 dic 2026, 18:40» (senza ora se `ora` è falso). Oggi e ieri si dicono così. */
export function data(iso, { ora = true } = {}) {
  if (!iso) return '';
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso + 'T12:00:00Z' : iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const g = GIORNO.format(d), oggi = GIORNO.format(new Date()), ieri = GIORNO.format(new Date(Date.now() - 864e5));
  const giorno = g === oggi ? 'Oggi' : g === ieri ? 'Ieri' : g;
  return ora && !/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${giorno}, ${ORA.format(d)}` : giorno;
}

// ------------------------------------------------------------------ API

export class ErroreApi extends Error {
  // (`errori`: { campo: frase } quando il Worker dice tutte le caselle che non vanno, non solo la prima; `dati`: tutta la
  // risposta del Worker, per chi deve sapere di più: `cambiato` quando un'altra scheda ha appena cambiato la stessa cosa)
  constructor(frase, stato, campo, errori = null, dati = null) {
    super(frase); this.frase = frase; this.stato = stato; this.campo = campo || ''; this.errori = errori && typeof errori === 'object' ? errori : null;
    this.dati = dati && typeof dati === 'object' ? dati : {};
  }
}
let suUscita = () => {};
let chiSono = () => '';
/**
 * Chi chiamare quando la sessione non c'è più (la pagina torna all'accesso), e chi è entrato (`email()`: per entrare
 * di nuovo senza lasciare la schermata, quando la sessione finisce mentre si salva).
 */
export const quandoEsce = (f, email = () => '') => { suUscita = f; chiSono = email; };

/**
 * Chiama un'API del backoffice: api('ordini/12') → GET /gestione/api/ordini/12. Con `corpo` è un POST (o il `metodo`
 * dato) con il JSON. Risponde il JSON; un errore diventa ErroreApi con la frase da mostrare.
 */
export async function api(percorso, { metodo, corpo, segnale } = {}) {
  let r;
  try {
    r = await fetch(`/gestione/api/${percorso}`, {
      method: metodo || (corpo === undefined ? 'GET' : 'POST'),
      headers: { 'X-Gestione': '1', Accept: 'application/json', ...(corpo instanceof Blob || corpo instanceof FormData ? {} : corpo === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: corpo === undefined ? undefined : corpo instanceof Blob || corpo instanceof FormData ? corpo : JSON.stringify(corpo),
      credentials: 'same-origin',
      signal: segnale,
    });
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    throw new ErroreApi('Nessuna connessione. Riprova.', 0);
  }
  // (se si cambia schermata mentre arriva la risposta, la lettura si ferma con AbortError: deve restare un AbortError,
  // non diventare una risposta vuota che la schermata di prima prova a disegnare)
  const x = await r.json().catch((e) => { if (e?.name === 'AbortError' || segnale?.aborted) throw e; return {}; });
  if (segnale?.aborted) throw Object.assign(new Error('annullato'), { name: 'AbortError' });
  if (r.status === 401) {
    // Sessione finita mentre si lavora. Se si stava salvando, o c'è qualcosa di scritto, si entra di nuovo in una
    // finestra sopra la schermata e la richiesta riparte da sola: niente di ciò che è scritto si perde. Altrimenti la
    // pagina torna all'accesso.
    const salva = (metodo || (corpo === undefined ? 'GET' : 'POST')) !== 'GET';
    if (!percorso.startsWith('accesso/') && chiSono() && (salva || nonSalvato())) {
      if (await rientra()) return api(percorso, { metodo, corpo, segnale });
      throw new ErroreApi('Non salvato: entra di nuovo e premi Salva.', 401);
    }
    chiudiFinestre();
    suUscita();
    throw new ErroreApi(x.errore || 'Entra con la tua email.', 401);
  }
  if (!r.ok || x.ok === false) throw new ErroreApi(x.errore || 'Qualcosa non ha funzionato. Riprova.', r.status, x.campo, x.errori, x);
  return x;
}

let rientro = null;
let ultimoCodice = 0;
/**
 * La finestra per entrare di nuovo con il codice, sopra la schermata. Risolve vero quando si è dentro. Il codice parte
 * da solo, ma non due volte in un minuto (chiusa e riaperta, vale quello appena arrivato).
 */
function rientra() {
  rientro ||= new Promise((fatto) => {
    const email = chiSono();
    let dentro = false;
    const frase = h('p', { class: 'g-rientra__frase', role: 'status' }, `Ti mandiamo un codice a ${email}. Ciò che hai scritto resta.`);
    const codice = h('input', { id: 'rientra-codice', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9]*', maxlength: 6, placeholder: '000000', class: 'g-codice', 'aria-describedby': 'rientra-errore' });
    const sbaglio = h('p', { class: 'g-campo__errore', id: 'rientra-errore', role: 'alert', hidden: true });
    const entra = h('button', { type: 'submit', class: 'g-tasto g-tasto--largo' }, 'Entra');
    const ancora = h('button', { type: 'button', class: 'g-link' }, 'Mandami un altro codice');
    const di = (t) => { sbaglio.textContent = t; sbaglio.hidden = !t; };
    const chiedi = async () => {
      di('');
      try {
        await api('accesso/codice', { corpo: { email } });
        ultimoCodice = Date.now();
        frase.textContent = `Ti abbiamo mandato un codice a ${email}: scrivilo qui. Ciò che hai scritto resta.`;
      } catch (e) { di(e?.frase || 'Qualcosa non ha funzionato. Riprova.'); }
    };
    const modulo = h('form', { class: 'g-rientra', novalidate: true },
      frase, h('div', { class: 'g-campo' }, h('label', { for: 'rientra-codice', class: 'g-campo__etichetta' }, 'Codice'), codice), sbaglio, entra, ancora);
    // il codice incollato o scritto per intero entra da solo
    codice.addEventListener('input', () => { codice.value = codice.value.replace(/\D/g, '').slice(0, 6); di(''); if (codice.value.length === 6) modulo.requestSubmit(); });
    ancora.addEventListener('click', async () => {
      if (ancora.disabled) return;
      ancora.disabled = true;
      await chiedi();
      ancora.disabled = false;
      codice.focus();
    });
    modulo.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (entra.disabled) return;
      if (codice.value.length !== 6) { di('Il codice ha 6 cifre.'); codice.focus(); return; }
      entra.disabled = true;
      try {
        await api('accesso/entra', { corpo: { email, codice: codice.value } });
        dentro = true;
        f.chiudi();
      } catch (err) { di(err?.frase || 'Qualcosa non ha funzionato. Riprova.'); codice.select(); } finally { entra.disabled = false; }
    });
    const f = finestra('Entra di nuovo per salvare', modulo, { quandoChiude: () => { rientro = null; fatto(dentro); } });
    codice.focus();
    if (Date.now() - ultimoCodice < 60000) frase.textContent = `Scrivi il codice che ti abbiamo appena mandato a ${email}. Ciò che hai scritto resta.`;
    else chiedi();
  });
  return rientro;
}

// ------------------------------------------------------------------ attese, avvisi, conferme

let ricarica = () => location.reload();
/** Chi rifà la schermata quando si preme «Riprova» su un caricamento andato male. */
export const quandoRiprova = (f) => { ricarica = f; };

/** Il riquadro di un caricamento andato male, con «Riprova» (di partenza rifà la schermata). */
export function nonCaricato(riprova = () => ricarica()) {
  const t = tasto('Riprova', async () => {
    if (t.disabled || !(await lasciare())) return;
    t.disabled = true;
    riprova();
  }, { tipo: 'chiaro' });
  return h('div', { class: 'g-vuoto g-non-caricato', role: 'alert' }, h('p', {}, 'Non si è caricato.'), t);
}

/**
 * La rotella «filo che cuce» dentro `dove` mentre `lavoro` (una promessa) va avanti, se dura più di un terzo di
 * secondo. Restituisce il risultato del lavoro. Se il lavoro va male e `dove` è ancora vuoto (era il primo
 * caricamento di una schermata), al suo posto resta il riquadro «Non si è caricato.» con «Riprova»: l'errore esce con
 * `mostrato`, e errore() non ripete l'avviso.
 */
export async function attesa(dove, lavoro, frase = 'Un attimo…') {
  let rotella = null;
  const t = setTimeout(() => {
    rotella = h('div', { class: 'g-attesa', role: 'status' });
    rotella.innerHTML = ROTELLA;
    rotella.querySelector('p').textContent = frase;
    dove.append(rotella);
  }, 350);
  try { return await lavoro; } catch (e) {
    clearTimeout(t); rotella?.remove();
    // (non per «non c'è» né per «entra»: lì Riprova non serve)
    const inutile = e?.name === 'AbortError' || (e instanceof ErroreApi && (e.stato === 401 || e.stato === 404));
    if (!inutile && dove.isConnected && !dove.children.length && e && typeof e === 'object') {
      dove.append(nonCaricato());
      e.mostrato = true;
    }
    throw e;
  } finally { clearTimeout(t); rotella?.remove(); }
}

let zonaAvvisi = null;
/** Un avviso breve in basso («Salvato»), che se ne va da solo. `tipo`: 'ok' o 'errore'. */
export function avviso(frase, tipo = 'ok') {
  if (!zonaAvvisi) { zonaAvvisi = h('div', { class: 'g-avvisi', 'aria-live': 'polite', popover: 'manual' }); document.body.append(zonaAvvisi); }
  const a = h('div', { class: `g-avviso g-avviso--${tipo}`, role: tipo === 'errore' ? 'alert' : 'status', dataset: { quando: String(Date.now()) } }, frase);
  zonaAvvisi.append(a);
  // sopra le finestre aperte: una finestra sta nel livello in cima della pagina, e sul telefono copriva l'avviso (che
  // spariva senza essere visto: riprova del 2026-12-09). Rimesso in cima a ogni avviso, sopra l'ultima finestra aperta;
  // dove il browser non conosce i popover resta com'era
  if (typeof zonaAvvisi.showPopover === 'function') {
    try { if (zonaAvvisi.matches(':popover-open')) zonaAvvisi.hidePopover(); zonaAvvisi.showPopover(); } catch { /* com'era */ }
  }
  setTimeout(() => { a.classList.add('g-avviso--via'); setTimeout(() => a.remove(), 300); }, tipo === 'errore' ? 5000 : 2200);
}
/**
 * Cambiando schermata: via gli avvisi d'errore rimasti dalla schermata di prima (non quelli appena nati, che spiegano
 * proprio il cambio: «Prima crea una categoria.»).
 */
export function togliErrori() {
  const ora = Date.now();
  for (const a of zonaAvvisi?.querySelectorAll('.g-avviso--errore') || []) if (ora - Number(a.dataset.quando) > 500) a.remove();
}
/** Mostra l'errore di un'API (o di altro) con un avviso (se non l'ha già detto il riquadro di attesa()). */
export function errore(e) {
  if (e?.name === 'AbortError') return;
  if (!(e instanceof ErroreApi)) console.error(e);
  if (!e?.mostrato) avviso(e?.frase || 'Qualcosa non ha funzionato. Riprova.', 'errore');
}

// ------------------------------------------------------------------ modifiche non salvate

// Un modulo toccato (scritto, scelto, acceso o spento) resta «toccato» finché non si salva. Cambiando schermata, scheda
// o filtro, con «Indietro», chiudendo una finestra o la pagina, prima si chiede.
const toccati = new Set();
// com'era ogni modulo quando si è cominciato a seguirlo, o all'ultimo Salva: un modulo toccato e rimesso com'era
// (scritto e cancellato, spento e riacceso, «Annulla» a una conferma) non chiede niente
const com_era = new WeakMap();
const fotografia = (form) => JSON.stringify([...form.elements].filter((e) => !/^(button|submit|reset|fieldset|output)$/.test(e.type) && e.tagName !== 'BUTTON')
  .map((e) => (e.type === 'checkbox' || e.type === 'radio' ? e.checked : e.value)));
/** Segue un modulo fatto a mano (modulo() lo fa da sé): `salvato(form)` dopo che si è salvato. */
export function seguiModifiche(form) {
  const tocca = () => toccati.add(form);
  form.addEventListener('input', tocca);
  form.addEventListener('change', tocca);
  com_era.set(form, fotografia(form));
  return form;
}
/**
 * Il modulo è salvato (o non c'era niente da salvare): non si chiede più niente. Con un pezzo di pagina vale per tutti
 * i moduli che contiene (un prodotto appena tolto: ciò che c'era scritto non serve più).
 */
export const salvato = (dove) => { for (const f of [...toccati]) if (dove.contains(f)) { toccati.delete(f); com_era.set(f, fotografia(f)); } };
/** C'è un modulo toccato e non salvato (dentro `dove`, se dato)? */
export function nonSalvato(dove = null) {
  let si = false;
  for (const f of toccati) {
    // (una finestra appena chiusa resta nella pagina fino all'evento close: il suo modulo non conta più)
    if (!f.isConnected || f.closest('dialog:not([open])')) toccati.delete(f);
    else if (com_era.get(f) === fotografia(f)) toccati.delete(f);
    else if (!dove || dove.contains(f)) si = true;
  }
  return si;
}
/**
 * Prima di lasciare la schermata (o la finestra `dove`): se c'è qualcosa di non salvato chiede «Uscire senza
 * salvare?». Risolve vero se si può andare (e ciò che era scritto non conta più).
 */
export async function lasciare(dove = null) {
  if (!nonSalvato(dove)) return true;
  const via = await conferma('Hai modifiche non salvate. Uscire senza salvare?', { si: 'Esci', no: 'Resta' });
  if (via) for (const f of [...toccati]) if (!dove || dove.contains(f)) toccati.delete(f);
  return via;
}
// ricaricare o chiudere la pagina: la domanda è quella del browser
addEventListener('beforeunload', (e) => { if (nonSalvato()) { e.preventDefault(); e.returnValue = ''; } });

// ------------------------------------------------------------------ finestre e tasto Indietro

// Ogni finestra aperta ha una voce nella cronologia, con lo stesso indirizzo: il tasto Indietro del telefono (o del
// browser) chiude la finestra in cima e non cambia schermata. Le voci si mettono e si tolgono in fila (history.back()
// arriva dopo): una finestra che si chiude e un cambio di schermata subito dopo non si pestano i piedi. allinea()
// riporta le voci al numero di finestre aperte, guardando com'è la cronologia quando tocca a lei.
const aperte = [];
let fila = Promise.resolve();
let ritorno = null;
const inFila = (lavoro) => (fila = fila.then(lavoro).catch((e) => console.error(e)));
const livello = () => Number(history.state?.gLivello) || 0;
const quante = () => aperte.filter((v) => v.d.open).length;
function allinea() {
  return inFila(async () => {
    while (livello() < quante()) history.pushState({ gLivello: livello() + 1 }, '');
    const via = livello() - quante();
    if (via > 0) {
      await new Promise((fatto) => {
        const t = setTimeout(() => { ritorno = null; fatto(); }, 1000);
        ritorno = () => { clearTimeout(t); ritorno = null; fatto(); };
        history.go(-via);
      });
    }
  });
}
addEventListener('popstate', () => {
  if (ritorno) { ritorno(); return; }
  // Indietro: si chiudono le finestre sopra la voce dove si è tornati; una con qualcosa di scritto prima chiede
  const n = livello();
  for (let i = aperte.length - 1; i >= 0 && quante() > n; i--) {
    const v = aperte[i];
    if (!v.d.open) continue;
    if (nonSalvato(v.d)) { v.chiediChiudi(); break; }
    v.d.close();
  }
  allinea();
});
// (pagina ricaricata con una finestra aperta: la sua voce non vale più; tornarci indietro ricaricherebbe la pagina)
if (livello()) history.replaceState(null, '');
// Il dito che chiude una finestra non tocca ciò che c'era sotto: con un doppio tocco su «Salva» il primo salva e chiude,
// il secondo, nello stesso punto (entro 20 px) e subito dopo (entro 0,6 s dal primo), cadrebbe sulla barra in fondo e
// cambierebbe schermata. Si perde; un tocco voluto su ciò che c'era sotto arriva più tardi, o altrove, e passa.
// (anche prima che arrivi l'avviso «close»: la finestra è già chiusa ma ancora in elenco)
let fantasma = null;
addEventListener('click', (e) => {
  if (!e.detail || e.target.closest?.('dialog[open]')) return;
  const vicino = (t) => t && performance.now() < t.t + 600 && Math.hypot(e.clientX - t.x, e.clientY - t.y) <= 20;
  if (!vicino(fantasma) && !aperte.some((v) => !v.d.open && vicino(v.tocco))) return;
  e.preventDefault();
  e.stopPropagation();
}, true);

/**
 * Apre un <dialog> come finestra: in cima a tutto, con la sua voce nella cronologia. Toccando fuori, con Esc o con
 * Indietro si chiude, ma se dentro c'è qualcosa di scritto prima chiede. Restituisce { chiudi, chiediChiudi }.
 */
export function apri(d, { quandoChiude = () => {}, fuori = true } = {}) {
  const v = { d };
  v.chiediChiudi = async () => { if (d.open && (await lasciare(d))) d.close(); allinea(); };
  if (fuori) d.addEventListener('click', (e) => { if (e.target === d) v.chiediChiudi(); });
  d.addEventListener('cancel', (e) => { if (nonSalvato(d)) { e.preventDefault(); v.chiediChiudi(); } });
  d.addEventListener('pointerdown', (e) => { v.tocco = { x: e.clientX, y: e.clientY, t: performance.now() }; }, true);
  d.addEventListener('close', () => {
    if (v.tocco) fantasma = v.tocco;
    const i = aperte.indexOf(v);
    if (i >= 0) aperte.splice(i, 1);
    d.remove();
    allinea();
    quandoChiude();
  });
  document.body.append(d);
  d.showModal();
  aperte.push(v);
  allinea();
  return { chiudi: () => d.close(), chiediChiudi: v.chiediChiudi };
}
/** Chiude tutte le finestre aperte, senza chiedere (cambiando schermata). */
export function chiudiFinestre() {
  for (const v of [...aperte].reverse()) if (v.d.open) v.d.close();
  allinea();
}
/** L'indirizzo di prima, rimesso senza cambiare schermata («Resta» dopo Indietro). */
export const rimetti = (hash) => inFila(() => history.pushState(null, '', hash || location.pathname + location.search));
/**
 * Cambia schermata (`dove`: 'ordini/12'): prima chiede se c'è qualcosa di non salvato, chiude le finestre, poi cambia
 * l'indirizzo, in fila dopo le voci delle finestre. Risolve vero se è andata.
 */
export async function vai(dove) {
  if (!(await lasciare())) return false;
  chiudiFinestre();
  inFila(() => { location.hash = `#/${dove}`; });
  return true;
}
// i link della pagina (#/…) passano da vai(): prima la domanda, e nessuna finestra resta aperta sopra
document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest?.('a[href^="#/"]');
  if (!a || a.target) return;
  e.preventDefault();
  vai(a.getAttribute('href').replace(/^#\/?/, ''));
}, true);

/**
 * Una domanda prima di un'azione che non si annulla («Eliminare questo prodotto?»). Risolve vero se si conferma.
 * `si`: la scritta del tasto (rosso se `pericolo`). Indietro o Esc: come «no».
 */
/** (`no: null`: un tasto solo, per una spiegazione: «Ho capito».) */
export function conferma(domanda, { si = 'Sì', no = 'Annulla', pericolo = true, dettaglio = '' } = {}) {
  return new Promise((fatto) => {
    const d = h('dialog', { class: 'g-dialogo' },
      h('form', { method: 'dialog', class: 'g-dialogo__dentro' },
        h('p', { class: 'g-dialogo__domanda' }, domanda),
        dettaglio && h('p', { class: 'g-dialogo__dettaglio' }, dettaglio),
        h('div', { class: 'g-dialogo__tasti' },
          no === null ? null : h('button', { class: 'g-tasto g-tasto--chiaro', value: 'no' }, no),
          h('button', { class: `g-tasto ${pericolo ? 'g-tasto--pericolo' : ''}`, value: 'si' }, si))));
    apri(d, { fuori: false, quandoChiude: () => fatto(d.returnValue === 'si') });
  });
}

/**
 * Una finestra con dentro ciò che si vuole (un modulo, un elenco). Restituisce { chiudi, dentro, dialogo }.
 * Si chiude con la X, con Esc, toccando fuori o con Indietro: se dentro c'è qualcosa di scritto, prima chiede. Sul
 * telefono sale dal basso, e con la tastiera aperta resta sopra la tastiera (tasti in fondo compresi).
 */
export function finestra(titolo, contenuto, { larga = false, quandoChiude = () => {} } = {}) {
  const dentro = h('div', { class: 'g-finestra__corpo' }, contenuto);
  let f = null;
  const d = h('dialog', { class: `g-finestra${larga ? ' g-finestra--larga' : ''}`, 'aria-label': titolo },
    h('div', { class: 'g-finestra__testa' },
      h('h2', { class: 'g-finestra__titolo' }, titolo),
      h('button', { class: 'g-x', type: 'button', 'aria-label': 'Chiudi', onclick: () => f.chiediChiudi() }, '×')),
    dentro);
  const via = sopraTastiera(d);
  f = apri(d, { quandoChiude: () => { via(); quandoChiude(); } });
  return { chiudi: f.chiudi, dentro, dialogo: d };
}

/**
 * Sul telefono la tastiera non accorcia la pagina, solo la parte che si vede (visualViewport): la finestra si alza e
 * si accorcia con lei, così il campo e i tasti in fondo restano in vista. Restituisce chi smette di seguirla.
 */
function sopraTastiera(d) {
  const vv = window.visualViewport;
  if (!vv) return () => {};
  const segui = (e) => {
    d.style.setProperty('--tastiera', `${Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop))}px`);
    d.style.setProperty('--visibile', `${Math.round(vv.height)}px`);
    // la tastiera si è appena aperta: il campo dove si scrive resta in vista, sopra i tasti in fondo
    const a = document.activeElement;
    if (e?.type === 'resize' && a && a !== d && d.contains(a) && a.matches('input, textarea, select')) requestAnimationFrame(() => a.scrollIntoView({ block: 'nearest' }));
  };
  vv.addEventListener('resize', segui);
  vv.addEventListener('scroll', segui);
  segui();
  return () => { vv.removeEventListener('resize', segui); vv.removeEventListener('scroll', segui); };
}

// ------------------------------------------------------------------ pezzi di schermata

/** La testa di una schermata: titolo, una riga sotto (facoltativa) e i tasti a destra. */
export function testa(titolo, { sotto = '', tasti = [], indietro = '' } = {}) {
  return h('header', { class: 'g-testa' },
    indietro && h('a', { class: 'g-indietro', href: `#/${indietro}` }, '‹ Indietro'),
    h('div', { class: 'g-testa__riga' },
      h('div', {}, h('h1', { class: 'g-titolo' }, titolo), sotto && h('p', { class: 'g-sotto' }, sotto)),
      tasti.length ? h('div', { class: 'g-testa__tasti' }, tasti) : null));
}
/** Un tasto. `tipo`: '' (pieno blu), 'chiaro', 'pericolo', 'piccolo'. */
export function tasto(scritta, onclick, { tipo = '', titolo = '', disabilitato = false } = {}) {
  return h('button', { type: 'button', class: `g-tasto${tipo ? tipo.split(' ').map((t) => ` g-tasto--${t}`).join('') : ''}`, onclick, title: titolo || null, disabled: disabilitato }, scritta);
}
/** Una pillola di stato («Nuovo», «Spedito»): `colore` tra blu, verde, giallo, grigio, rosso. */
export const pillola = (scritta, colore = 'blu') => h('span', { class: `g-pillola g-pillola--${colore}` }, scritta);
/** Un riquadro bianco con titolo facoltativo. */
export const scheda = (titolo, ...figli) => h('section', { class: 'g-scheda' }, titolo && h('h2', { class: 'g-scheda__titolo' }, titolo), figli);
/** Quando non c'è niente da mostrare: una frase, e un tasto se serve. */
export const vuoto = (frase, azione = null) => h('div', { class: 'g-vuoto' }, h('p', {}, frase), azione);
/** Righe «etichetta: valore» (il riepilogo di un ordine). `righe`: [[etichetta, valore], …]; valori vuoti saltati. */
export const dati = (righe) => h('dl', { class: 'g-dati' }, righe.filter(([, v]) => v !== '' && v !== null && v !== undefined && v !== false)
  .map(([e, v]) => h('div', { class: 'g-dati__riga' }, h('dt', {}, e), h('dd', {}, v))));

/**
 * Un elenco che si tocca: una riga per voce, con titolo, una riga sotto, a destra un valore e una pillola. Sul
 * computer sembra una tabella, sul telefono sono schede. `voci`: [{ titolo, sotto, destra, pillola, href, onclick }].
 */
export function elenco(voci, { vuotoFrase = 'Ancora niente.' } = {}) {
  if (!voci.length) return vuoto(vuotoFrase);
  return h('ul', { class: 'g-elenco' }, voci.map((v) => {
    const dentro = [
      v.immagine ? h('img', { class: 'g-elenco__foto', src: v.immagine, alt: '', loading: 'lazy' }) : null,
      h('span', { class: 'g-elenco__testo' }, h('span', { class: 'g-elenco__titolo' }, v.titolo), v.sotto && h('span', { class: 'g-elenco__sotto' }, v.sotto)),
      h('span', { class: 'g-elenco__destra' }, v.pillola || null, v.destra ? h('span', { class: 'g-elenco__valore' }, v.destra) : null),
    ];
    return h('li', { class: `g-elenco__voce${v.spenta ? ' g-elenco__voce--spenta' : ''}` },
      v.href ? h('a', { class: 'g-elenco__tocca', href: v.href }, dentro)
        : v.onclick ? h('button', { type: 'button', class: 'g-elenco__tocca', onclick: v.onclick }, dentro)
          : h('div', { class: 'g-elenco__tocca' }, dentro));
  }));
}

/**
 * Una fila di scelte (filtri): [{ id, nome, quanti }]; `scelta` l'id acceso; `cambia(id)` al tocco (se c'è qualcosa
 * di non salvato, prima si chiede). Sul telefono la fila scorre di lato: una sfumatura dice che ce n'è ancora, e la
 * scelta accesa resta in vista.
 */
export function filtri(voci, scelta, cambia) {
  const f = h('div', { class: 'g-filtri', role: 'tablist' }, voci.map((v) =>
    h('button', { type: 'button', role: 'tab', class: 'g-filtro', 'aria-selected': v.id === scelta ? 'true' : 'false', onclick: async () => { if (await lasciare()) cambia(v.id); } },
      v.nome, v.quanti !== undefined && v.quanti !== null ? h('span', { class: 'g-filtro__quanti' }, typeof v.quanti === 'number' ? numero(v.quanti) : String(v.quanti)) : null)));
  const sfuma = () => {
    const resto = f.scrollWidth - f.clientWidth - f.scrollLeft;
    f.classList.toggle('g-filtri--destra', resto > 2);
    f.classList.toggle('g-filtri--sinistra', f.scrollLeft > 2);
  };
  f.addEventListener('scroll', sfuma, { passive: true });
  let prima = true;
  const guarda = new ResizeObserver(() => {
    if (!f.isConnected) { guarda.disconnect(); return; }
    if (prima) {
      prima = false;
      const s = f.querySelector('[aria-selected="true"]');
      const oltre = s ? s.getBoundingClientRect().right - f.getBoundingClientRect().right : 0;
      if (oltre > 0) f.scrollLeft += oltre + 32;
    }
    sfuma();
  });
  guarda.observe(f);
  return f;
}

/** Una casella per cercare: chiama `cerca(testo)` mentre si scrive (dopo una breve pausa). */
export function cercatore(segnaposto, cerca, valore = '') {
  let t = 0;
  const i = h('input', { class: 'g-cerca', type: 'search', placeholder: segnaposto, 'aria-label': segnaposto, value: valore, enterkeyhint: 'search' });
  i.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => cerca(i.value.trim()), 250); });
  return i;
}

// ------------------------------------------------------------------ moduli

/**
 * Un modulo che salva. `campi`: [{ nome, etichetta, tipo, … }]; tipi: testo, area, numero, euro (in centesimi nei
 * dati), email, data, scelta (opzioni: [{ valore, nome }]), interruttore (sì/no), sezione (solo un titolo).
 * Facoltativi per campo: aiuto (una riga sotto), obbligatorio, max, min, segnaposto, largo (tutta la riga).
 * `salva(valori)` è una funzione async: se lancia ErroreApi con `campo`, l'errore va sotto quella casella.
 * Toccato, il modulo resta «da salvare» finché `salva` non riesce: lasciandolo prima, si chiede (lasciare()).
 * Restituisce { el, valori(), segna(campo, frase), salvato() } (salvato(): niente da salvare, non chiedere più).
 */
export function modulo(campi, iniziali = {}, { salva, scritta = 'Salva', dopo = 'Salvato', tastiExtra = [] } = {}) {
  const caselle = new Map();
  const errori = new Map();
  const righe = campi.map((c) => {
    if (c.tipo === 'sezione') return h('h3', { class: 'g-modulo__sezione' }, c.etichetta);
    const id = `c-${c.nome}-${Math.random().toString(36).slice(2, 7)}`;
    const v = iniziali[c.nome];
    let casella;
    if (c.tipo === 'area') casella = h('textarea', { id, rows: c.righe || 4, maxlength: c.max || null, placeholder: c.segnaposto || null }, v ?? '');
    else if (c.tipo === 'scelta') {
      casella = h('select', { id }, (c.opzioni || []).map((o) => h('option', { value: o.valore, selected: String(o.valore) === String(v ?? '') }, o.nome)));
    } else if (c.tipo === 'interruttore') {
      casella = h('input', { id, type: 'checkbox', role: 'switch', class: 'g-interruttore', checked: !!v });
    } else {
      const tipo = { numero: 'text', euro: 'text', email: 'email', data: 'date' }[c.tipo] || 'text';
      casella = h('input', { id, type: tipo, value: c.tipo === 'euro' ? euroCasella(v) : v ?? '', maxlength: c.max || null, placeholder: c.segnaposto || null,
        inputmode: c.tipo === 'numero' ? 'numeric' : c.tipo === 'euro' ? 'decimal' : null, autocomplete: 'off', spellcheck: c.tipo === 'testo' || c.tipo === 'area' ? null : 'false' });
    }
    caselle.set(c.nome, { c, casella });
    const err = h('p', { class: 'g-campo__errore', id: `${id}-errore`, hidden: true });
    errori.set(c.nome, err);
    casella.setAttribute('aria-describedby', `${id}-errore`);
    casella.addEventListener('input', () => segna(c.nome, ''));
    if (c.tipo === 'interruttore') {
      return h('div', { class: 'g-campo g-campo--interruttore' + (c.largo ? ' g-campo--largo' : '') },
        h('label', { for: id, class: 'g-campo__etichetta' }, c.etichetta, c.aiuto && h('span', { class: 'g-campo__aiuto' }, c.aiuto)), casella, err);
    }
    return h('div', { class: 'g-campo' + (c.largo || c.tipo === 'area' ? ' g-campo--largo' : '') },
      h('label', { for: id, class: 'g-campo__etichetta' }, c.etichetta, c.tipo === 'euro' ? ' (€)' : ''),
      casella, c.aiuto && h('p', { class: 'g-campo__aiuto' }, c.aiuto), err);
  });
  function segna(nome, frase) {
    const e = errori.get(nome), x = caselle.get(nome);
    if (!e) return false;
    e.textContent = frase; e.hidden = !frase;
    if (frase) x.casella.setAttribute('aria-invalid', 'true'); else x.casella.removeAttribute('aria-invalid');
    return true;
  }
  function valori() {
    const v = {};
    for (const [nome, { c, casella }] of caselle) {
      if (c.tipo === 'interruttore') v[nome] = casella.checked;
      else if (c.tipo === 'numero') v[nome] = casella.value.trim() === '' ? null : Number(casella.value.replace(',', '.'));
      else v[nome] = casella.value.trim();
    }
    return v;
  }
  const bottone = h('button', { type: 'submit', class: 'g-tasto' }, scritta);
  const el = h('form', { class: 'g-modulo', novalidate: true }, h('div', { class: 'g-modulo__campi' }, righe),
    salva ? h('div', { class: 'g-modulo__tasti' }, tastiExtra, bottone) : null);
  if (salva) seguiModifiche(el);
  el.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!salva || bottone.disabled) return;
    // obbligatori: un errore sotto la casella, senza chiamare il Worker
    let primo = null;
    for (const [nome, { c, casella }] of caselle) {
      const vuota = c.tipo !== 'interruttore' && !casella.value.trim();
      if (c.obbligatorio && vuota) { segna(nome, 'Da riempire.'); primo ||= casella; }
    }
    if (primo) { primo.focus(); return; }
    bottone.disabled = true;
    const prima = bottone.textContent;
    bottone.textContent = 'Salvo…';
    try {
      await salva(valori());
      salvato(el);
      avviso(dopo);
    } catch (err) {
      if (err instanceof ErroreApi && err.campo && segna(err.campo, err.frase)) caselle.get(err.campo).casella.focus();
      else errore(err);
    } finally {
      bottone.disabled = false;
      bottone.textContent = prima;
    }
  });
  return { el, valori, segna, caselle, salvato: () => salvato(el) };
}

/** Un interruttore da solo (visibile sì/no in un elenco): `cambia(acceso)` è async; se fallisce torna com'era. */
export function interruttore(acceso, cambia, etichetta) {
  const i = h('input', { type: 'checkbox', role: 'switch', class: 'g-interruttore', checked: !!acceso, 'aria-label': etichetta });
  i.addEventListener('change', async () => {
    i.disabled = true;
    try { await cambia(i.checked); } catch (e) { i.checked = !i.checked; errore(e); } finally { i.disabled = false; }
  });
  return i;
}

/** Scarica un file da un'API (l'esportazione per Excel): il browser lo salva con il suo nome. */
export async function scaricaFile(percorso, nome) {
  const r = await fetch(`/gestione/api/${percorso}`, { headers: { 'X-Gestione': '1' }, credentials: 'same-origin' });
  if (r.status === 401) { chiudiFinestre(); suUscita(); throw new ErroreApi('Entra con la tua email.', 401); }
  if (!r.ok) throw new ErroreApi('Il file non si è scaricato. Riprova.', r.status);
  const url = URL.createObjectURL(await r.blob());
  const a = h('a', { href: url, download: nome });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
