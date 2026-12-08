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

const EURO = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
/** Centesimi in euro scritti all'italiana: 8000 → «80,00 €» (i tondi senza decimali: «80 €»). */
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
  constructor(frase, stato, campo) { super(frase); this.frase = frase; this.stato = stato; this.campo = campo || ''; }
}
let suUscita = () => {};
/** Chi chiamare quando la sessione non c'è più (la pagina torna all'accesso). */
export const quandoEsce = (f) => { suUscita = f; };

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
  if (r.status === 401) { suUscita(); throw new ErroreApi(x.errore || 'Entra con la tua email.', 401); }
  if (!r.ok || x.ok === false) throw new ErroreApi(x.errore || 'Qualcosa non ha funzionato. Riprova.', r.status, x.campo);
  return x;
}

// ------------------------------------------------------------------ attese, avvisi, conferme

/**
 * La rotella «filo che cuce» dentro `dove` mentre `lavoro` (una promessa) va avanti, se dura più di un terzo di
 * secondo. Restituisce il risultato del lavoro.
 */
export async function attesa(dove, lavoro, frase = 'Un attimo…') {
  let rotella = null;
  const t = setTimeout(() => {
    rotella = h('div', { class: 'g-attesa', role: 'status' });
    rotella.innerHTML = ROTELLA;
    rotella.querySelector('p').textContent = frase;
    dove.append(rotella);
  }, 350);
  try { return await lavoro; } finally { clearTimeout(t); rotella?.remove(); }
}

let zonaAvvisi = null;
/** Un avviso breve in basso («Salvato»), che se ne va da solo. `tipo`: 'ok' o 'errore'. */
export function avviso(frase, tipo = 'ok') {
  if (!zonaAvvisi) { zonaAvvisi = h('div', { class: 'g-avvisi', 'aria-live': 'polite' }); document.body.append(zonaAvvisi); }
  const a = h('div', { class: `g-avviso g-avviso--${tipo}`, role: tipo === 'errore' ? 'alert' : 'status' }, frase);
  zonaAvvisi.append(a);
  setTimeout(() => { a.classList.add('g-avviso--via'); setTimeout(() => a.remove(), 300); }, tipo === 'errore' ? 5000 : 2200);
}
/** Mostra l'errore di un'API (o di altro) con un avviso. */
export function errore(e) {
  if (e?.name === 'AbortError') return;
  avviso(e?.frase || 'Qualcosa non ha funzionato. Riprova.', 'errore');
  if (!(e instanceof ErroreApi)) console.error(e);
}

/**
 * Una domanda prima di un'azione che non si annulla («Eliminare questo prodotto?»). Risolve vero se si conferma.
 * `si`: la scritta del tasto (rosso se `pericolo`).
 */
export function conferma(domanda, { si = 'Sì', no = 'Annulla', pericolo = true, dettaglio = '' } = {}) {
  return new Promise((fatto) => {
    const d = h('dialog', { class: 'g-dialogo' },
      h('form', { method: 'dialog', class: 'g-dialogo__dentro' },
        h('p', { class: 'g-dialogo__domanda' }, domanda),
        dettaglio && h('p', { class: 'g-dialogo__dettaglio' }, dettaglio),
        h('div', { class: 'g-dialogo__tasti' },
          h('button', { class: 'g-tasto g-tasto--chiaro', value: 'no' }, no),
          h('button', { class: `g-tasto ${pericolo ? 'g-tasto--pericolo' : ''}`, value: 'si' }, si))));
    d.addEventListener('close', () => { d.remove(); fatto(d.returnValue === 'si'); });
    document.body.append(d);
    d.showModal();
  });
}

/**
 * Una finestra con dentro ciò che si vuole (un modulo, un elenco). Restituisce { chiudi, dentro }.
 * Si chiude con la X, con Esc o toccando fuori.
 */
export function finestra(titolo, contenuto, { larga = false, quandoChiude = () => {} } = {}) {
  const dentro = h('div', { class: 'g-finestra__corpo' }, contenuto);
  const d = h('dialog', { class: `g-finestra${larga ? ' g-finestra--larga' : ''}`, 'aria-label': titolo },
    h('div', { class: 'g-finestra__testa' },
      h('h2', { class: 'g-finestra__titolo' }, titolo),
      h('button', { class: 'g-x', type: 'button', 'aria-label': 'Chiudi', onclick: () => d.close() }, '×')),
    dentro);
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  d.addEventListener('close', () => { d.remove(); quandoChiude(); });
  document.body.append(d);
  d.showModal();
  return { chiudi: () => d.close(), dentro, dialogo: d };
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

/** Una fila di scelte (filtri): [{ id, nome, quanti }]; `scelta` l'id acceso; `cambia(id)` al tocco. */
export function filtri(voci, scelta, cambia) {
  return h('div', { class: 'g-filtri', role: 'tablist' }, voci.map((v) =>
    h('button', { type: 'button', role: 'tab', class: 'g-filtro', 'aria-selected': v.id === scelta ? 'true' : 'false', onclick: () => cambia(v.id) },
      v.nome, v.quanti !== undefined && v.quanti !== null ? h('span', { class: 'g-filtro__quanti' }, String(v.quanti)) : null)));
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
 * Restituisce { el, valori(), segna(campo, frase) }.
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
      avviso(dopo);
    } catch (err) {
      if (err instanceof ErroreApi && err.campo && segna(err.campo, err.frase)) caselle.get(err.campo).casella.focus();
      else errore(err);
    } finally {
      bottone.disabled = false;
      bottone.textContent = prima;
    }
  });
  return { el, valori, segna, caselle };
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
  if (r.status === 401) { suUscita(); throw new ErroreApi('Entra con la tua email.', 401); }
  if (!r.ok) throw new ErroreApi('Il file non si è scaricato. Riprova.', r.status);
  const url = URL.createObjectURL(await r.blob());
  const a = h('a', { href: url, download: nome });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
