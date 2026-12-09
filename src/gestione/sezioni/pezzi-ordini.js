// Backoffice, parte «ordini»: i pezzi in comune fra Ordini, Richieste e Vendite (src/gestione/sezioni/).
import { h, api, avviso, errore, data, scaricaFile, tasto, pillola, metti, seguiModifiche, salvato } from '../kit.js';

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
 * Le note interne di un ordine o di una richiesta: l'elenco (chi e quando) e la casella per aggiungerne una.
 * `percorso`: l'API delle note (ordini/<id>/note). Il cliente non le vede mai. `segnaposto`: la frase nella casella
 * vuota (per una richiesta parla della richiesta, non dell'ordine).
 */
export function noteInterne(percorso, iniziali = [], { segnaposto = 'Scrivi una nota per chi lavora all\'ordine…' } = {}) {
  const elencoNote = h('ul', { class: 'go-note' });
  const disegna = (note) => metti(elencoNote, note.length ? note.map((n) => h('li', { class: 'go-nota' },
    h('p', { class: 'go-nota__testo' }, n.testo),
    h('p', { class: 'go-nota__chi' }, `${n.nome || n.email} · ${data(n.quando)}`))) : h('li', { class: 'go-note__vuoto' }, 'Nessuna nota.'));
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
  return h('div', { class: 'go-note__tutto' }, h('p', { class: 'go-note__solo' }, 'Solo per voi: il cliente non le vede.'), elencoNote, modulo);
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
