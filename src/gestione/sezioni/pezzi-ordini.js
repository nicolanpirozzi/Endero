// Backoffice, parte «ordini»: i pezzi in comune fra Ordini, Richieste e Vendite (src/gestione/sezioni/).
import { h, api, avviso, errore, data, scaricaFile, tasto, pillola, metti, seguiModifiche, salvato, modulo, finestra, conferma, ErroreApi } from '../kit.js';
import { NIENTE, lascia } from './comune.js';

/** La pillola PROVA, ben visibile: un ordine di prova non va cucito. */
export const provaPillola = () => h('span', { class: 'g-pillola go-prova', title: 'Ordine di prova: nessun addebito' }, 'PROVA');

/** I tasti per scrivere al cliente: WhatsApp (solo i cellulari), Chiama, Email. Il primo che c'è è pieno. */
export function tastiContatto({ whatsapp = '', chiama = '', scrivi = '' }) {
  const voci = [[whatsapp, 'WhatsApp', true], [chiama, 'Chiama', false], [scrivi, 'Email', true]].filter(([href]) => href);
  if (!voci.length) return null;
  return h('div', { class: 'go-contatti' }, voci.map(([href, scritta, fuori], i) =>
    h('a', { class: `g-tasto${i ? ' g-tasto--chiaro' : ''}`, href, ...(fuori && href.startsWith('http') ? { target: '_blank', rel: 'noopener' } : {}) }, scritta)));
}

/** Il tasto «Esporta in Excel»: scarica il CSV dell'elenco che si sta guardando. `percorso()` dice quale. */
export function tastoEsporta(percorso, nome) {
  const t = tasto('Esporta in Excel', async () => {
    if (t.disabled) return;
    t.disabled = true;
    try { await scaricaFile(percorso(), nome()); } catch (e) { errore(e); } finally { t.disabled = false; }
  }, { tipo: 'chiaro' });
  return t;
}

/**
 * La testa di una scheda con «Modifica» a destra (solo se c'è `azione`): un tasto per correggere ciò che la scheda mostra.
 */
export const titoloConModifica = (titolo, azione) => h('div', { class: 'go-scheda-testa' },
  h('h2', { class: 'g-scheda__titolo' }, titolo),
  azione ? h('button', { type: 'button', class: 'g-link go-modifica', onclick: azione, 'aria-label': `Modifica: ${titolo}` }, 'Modifica') : null);

/**
 * Una finestra «Modifica» (proprietario, 2026-12-09: tutto si corregge dal backoffice). `campi`: le caselle di modulo()
 * (in più: `inputmode`, la tastiera del telefono); `valori`: quelli di adesso; `invia(valori)` salva e risponde con la
 * frase da dire ('' se non c'era niente da salvare). Il Worker dice tutte le caselle che non vanno (ErroreApi.errori):
 * ogni frase va sotto la sua; `nomeDi(campo)` porta il nome del Worker a quello della casella. `frase`: una riga in cima.
 * Se un'altra scheda ha appena cambiato la stessa cosa (409: verifica del 2026-12-09), la finestra si chiude, l'avviso
 * dice di ricontrollare e `dopoConflitto()` ricarica la scheda: chi corregge vede i dati nuovi prima di riprovare.
 */
export function finestraModifica(titolo, campi, valori, invia, { frase = '', nomeDi = (k) => k, dopoConflitto = null } = {}) {
  let f = null;
  const m = modulo(campi, valori, {
    salva: async (v) => {
      let detto;
      try { detto = await invia(v); } catch (e) {
        if (dopoConflitto && e instanceof ErroreApi && e.stato === 409) {
          m.salvato();
          f.chiudi();
          avviso(e.frase, 'errore');
          await dopoConflitto(e);
          throw lascia();
        }
        if (e instanceof ErroreApi && e.errori) for (const [k, t] of Object.entries(e.errori)) m.segna(nomeDi(k), t);
        if (e instanceof ErroreApi && e.campo) e.campo = nomeDi(e.campo);
        throw e;
      }
      // salvato (o niente da salvare): la finestra si chiude e si dice com'è andata, una volta sola
      m.salvato();
      f.chiudi();
      avviso(detto || NIENTE);
      throw lascia();
    },
  });
  for (const c of campi) if (c.inputmode) m.caselle.get(c.nome)?.casella.setAttribute('inputmode', c.inputmode);
  f = finestra(titolo, h('div', { class: 'go-modifica__corpo' }, frase ? h('p', { class: 'go-email go-modifica__frase' }, frase) : null, m.el));
  // la prima casella pronta per scrivere (sul telefono la tastiera si apre solo toccandola)
  if (matchMedia('(hover: hover)').matches) m.el.querySelector('input, textarea, select')?.focus();
  return { modulo: m, finestra: f };
}

/** Il tasto per cancellare in fondo a una scheda (ordine, richiesta): `cancella()` chiede e cancella. */
export function tastoCancella(scritta, cancella) {
  const t = tasto(scritta, async () => {
    if (t.disabled) return;
    t.disabled = true;
    try { await cancella(); } finally { t.disabled = false; }
  }, { tipo: 'chiaro' });
  t.classList.add('go-cancella');
  return h('div', { class: 'go-fondo' }, t);
}

/**
 * Le note interne di un ordine o di una richiesta: l'elenco (chi e quando, «Cambia» e «Togli») e la casella per
 * aggiungerne una. `percorso`: l'API delle note (ordini/<id>/note). Il cliente non le vede mai. `segnaposto`: la frase
 * nella casella vuota (per una richiesta parla della richiesta, non dell'ordine). Una nota la cambia o la toglie
 * chiunque sia entrato (2026-12-09): sotto resta chi l'ha scritta. «Cambia» e «Togli» portano il testo che si vedeva: se
 * un'altra scheda l'ha appena cambiato (409) o tolto (404), l'elenco si rilegge e lo si dice. L'elemento restituito ha
 * `aggiorna(note)`, per ridisegnare l'elenco quando la scheda si ricarica (ciò che si sta scrivendo resta).
 */
export function noteInterne(percorso, iniziali = [], { segnaposto = 'Scrivi una nota per chi lavora all\'ordine…' } = {}) {
  const elencoNote = h('ul', { class: 'go-note' });
  // le note di adesso, dalla scheda dell'ordine o della richiesta (ordini/<id>/note → ordini/<id>)
  const rileggi = async () => {
    try { disegna((await api(percorso.replace(/\/note$/, ''))).note || []); } catch (e) { if (!(e instanceof ErroreApi && e.stato === 404)) errore(e); }
  };
  const cambia = (n) => finestraModifica('Cambia la nota', [{ nome: 'testo', etichetta: 'Nota', tipo: 'area', max: 2000, obbligatorio: true, righe: 4 }], { testo: n.testo },
    async (v) => {
      let r;
      try { r = await api(`${percorso}/${n.id}`, { metodo: 'PATCH', corpo: { testo: v.testo, prima: n.testo } }); } catch (e) {
        if (e instanceof ErroreApi && e.stato === 404) e.stato = 409;   // tolta da un'altra scheda: come cambiata
        throw e;
      }
      disegna(r.note);
      return r.cambiato === false ? '' : 'Nota cambiata';
    }, { dopoConflitto: rileggi });
  const togli = async (n, t) => {
    if (!(await conferma('Togliere questa nota?', { si: 'Togli', dettaglio: 'Non si può annullare.' }))) return;
    t.disabled = true;
    try {
      const r = await api(`${percorso}/${n.id}`, { metodo: 'DELETE', corpo: { prima: n.testo } });
      disegna(r.note);
      avviso('Nota tolta');
    } catch (e) {
      errore(e);
      t.disabled = false;
      // cambiata o già tolta da un'altra scheda: l'elenco di adesso
      if (e instanceof ErroreApi && (e.stato === 409 || e.stato === 404)) await rileggi();
    }
  };
  const disegna = (note) => metti(elencoNote, note.length ? note.map((n) => h('li', { class: 'go-nota' },
    h('p', { class: 'go-nota__testo' }, n.testo),
    h('div', { class: 'go-nota__piede' },
      h('p', { class: 'go-nota__chi' }, `${n.nome || n.email} · ${data(n.quando)}`),
      h('div', { class: 'go-nota__tasti' },
        h('button', { type: 'button', class: 'g-link', 'aria-label': `Cambia la nota «${n.testo.slice(0, 40)}»`, onclick: () => cambia(n) }, 'Cambia'),
        h('button', { type: 'button', class: 'g-link', 'aria-label': `Togli la nota «${n.testo.slice(0, 40)}»`, onclick: (e) => togli(n, e.currentTarget) }, 'Togli'))))) : h('li', { class: 'go-note__vuoto' }, 'Nessuna nota.'));
  disegna(iniziali);
  const casella = h('textarea', { id: `nota-${Math.random().toString(36).slice(2, 7)}`, rows: 2, maxlength: 2000, placeholder: segnaposto, 'aria-label': 'Nuova nota' });
  const sbaglio = h('p', { class: 'g-campo__errore', role: 'alert', hidden: true });
  const salva = h('button', { type: 'submit', class: 'g-tasto g-tasto--piccolo' }, 'Aggiungi nota');
  casella.addEventListener('input', () => { sbaglio.hidden = true; casella.removeAttribute('aria-invalid'); });
  const modulo = seguiModifiche(h('form', { class: 'go-note__nuova g-campo', novalidate: true }, casella, sbaglio, h('div', { class: 'go-note__tasti' }, salva)));
  modulo.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (salva.disabled) return;
    if (!casella.value.trim()) { sbaglio.textContent = 'Scrivi la nota.'; sbaglio.hidden = false; casella.setAttribute('aria-invalid', 'true'); casella.focus(); return; }
    salva.disabled = true;
    salva.textContent = 'Salvo…';
    try {
      const r = await api(percorso, { corpo: { testo: casella.value } });
      casella.value = '';
      salvato(modulo);
      disegna(r.note);
      avviso('Nota aggiunta');
    } catch (err) { errore(err); } finally {
      salva.disabled = false;
      salva.textContent = 'Aggiungi nota';
    }
  });
  const tutto = h('div', { class: 'go-note__tutto' }, h('p', { class: 'go-note__solo' }, 'Solo per voi: il cliente non le vede.'), elencoNote, modulo);
  tutto.aggiorna = disegna;
  return tutto;
}

/** Lo stato di un ordine come pillola. */
export function pillolaStato(o) {
  if (o.stato === 'da_pagare') return pillola('Da pagare', 'grigio');
  if (o.stato === 'annullato') return pillola('Annullato', 'rosso');
  const x = {
    nuovo: ['Nuovo', 'blu'], lavorazione: ['In lavorazione', 'giallo'], spedito: ['Spedito', 'verde'], pronta: ['Pronta da ritirare', 'verde'],
    consegnato: ['Consegnato', 'grigio'], ritirato: ['Ritirato', 'grigio'],
  }[o.avanzamento] || ['Nuovo', 'blu'];
  return pillola(...x);
}

/**
 * «Anche gli ordini di prova» negli Ordini, ricordato dal browser (revisione del 2026-12-09: ordini di prova e veri «non
 * mescolati»). Acceso finché non lo si spegne: oggi su endero.men gli ordini sono tutti di prova.
 */
const PROVE = 'endero-gestione-ordini-prove';
export function proveOrdini(acceso) {
  try {
    if (acceso === undefined) return localStorage.getItem(PROVE) !== '0';
    localStorage.setItem(PROVE, acceso ? '1' : '0');
  } catch { /* (navigazione privata: vale fino alla chiusura della pagina) */ }
  return acceso ?? true;
}

/** Lo stato dell'elenco (filtro, ricerca), che resta tornando dalla scheda. */
export const ricordo = { ordini: { filtro: 'tutti', cerca: '', prove: proveOrdini() }, richieste: { filtro: 'da_gestire', cerca: '' }, numeri: { periodo: '30', prove: false } };
