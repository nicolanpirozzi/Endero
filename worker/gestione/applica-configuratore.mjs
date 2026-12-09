// Backoffice, «Camicia su misura» e «Promo e barra»: come le impostazioni salvate (worker/gestione/configuratore.mjs)
// cambiano le pagine del sito (worker/pagine.mjs). `c` è il contesto delle pagine (già copiato: si può cambiare),
// `dati` ciò che è nel database (worker/gestione/applica.mjs, leggiDati).
//   - il configuratore: prezzi, spedizioni, scelte e colli accesi, tessuti accesi (src/configuratore/impostazioni.mjs);
//     le impostazioni vanno anche nella pagina, in un blocco di dati (#impostazioni-configuratore), così i conti della
//     pagina sono quelli del Worker (src/configuratore/ordine.mjs);
//   - la promo e la sua barra in cima a ogni pagina;
//   - il «A partire da 80 €» della pagina del su misura, se è ancora la cifra dei file, e nelle domande frequenti
//     cambiate dal backoffice la cifra del prezzo di partenza, che nel database è un segnaposto (PREZZO, sotto);
//   - la riga sotto il numero dei colli in pagina iniziale, se nomina un collo spento;
//   - le frasi delle condizioni di vendita con prezzi, sconti, promo, massimo e spedizioni (build/pagine.mjs le rifà con
//     i numeri in vigore, src/pagine/condizioni.mjs: qui si lascia nel contesto da quali numeri sono scritte).
// I testi della barra della promo li scrive il proprietario, con la promo.
// Senza impostazioni del configuratore cambia solo il segnaposto delle domande (con il prezzo dei file).
import contestoBuild from '../generato/contesto.json';
import { conImpostazioni, prezziDi } from '../../src/configuratore/impostazioni.mjs';
import { DOMANDE, PARTI } from './sito-testi.mjs';

// I testi dei file, per riconoscere le cifre che sono ancora quelle di partenza. Il contesto del build non si cambia mai:
// la promo in vigore la tiene worker/pagine.mjs (per sapere quando la barra deve comparire o sparire, promoInCima).
const TESTI_FILE = contestoBuild.testiConfiguratore;

/**
 * Il prezzo di partenza nelle risposte delle domande frequenti (revisione dal telefono del 2026-12-09: cambiato il
 * prezzo, una risposta ritoccata dal backoffice diceva per sempre quello di prima, anche a Google). Nel database la
 * cifra scritta dopo «A partire da» è questo segnaposto (worker/gestione/sito.mjs lo mette salvando e lo toglie per
 * mostrarla); nelle pagine diventa il prezzo in vigore.
 */
export const PREZZO = '{prezzo}';
/** La risposta con il segnaposto al posto delle cifre `prezzi` scritte dopo «A partire da» («A partire da 85 €»). */
export function conSegnaposto(risposta, prezzi) {
  const cifre = [...new Set(prezzi.filter((n) => Number.isInteger(n) && n > 0).flatMap((n) => [String(n), n.toLocaleString('it-IT', { useGrouping: 'always' })]))];
  if (typeof risposta !== 'string' || !cifre.length) return risposta;
  return risposta.replace(new RegExp(`(a partire da\\s+)(${cifre.map((x) => x.replace('.', '\\.')).join('|')})(?=\\s*(€|euro\\b))`, 'gi'), `$1${PREZZO}`);
}
/** La risposta con il prezzo `prezzo` al posto del segnaposto. */
export const conPrezzo = (risposta, prezzo) => (typeof risposta === 'string' ? risposta.split(PREZZO).join(String(prezzo)) : risposta);

/**
 * I colli nominati in una frase (ids), dai loro nomi come parole intere, senza badare alle maiuscole: prima i nomi più
 * lunghi, così «Mezzo francese» non conta anche come «Francese».
 */
export function colliNominati(frase, opzioni) {
  let resto = String(frase || '').toLowerCase();
  const nominati = [];
  for (const o of [...opzioni].sort((a, b) => b.nome.length - a.nome.length)) {
    const nome = String(o.nome || '').toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!nome) continue;
    const parola = new RegExp(`(^|[^\\p{L}])${nome}(?![\\p{L}])`, 'gu');
    if (parola.test(resto)) { nominati.push(o.id); resto = resto.replace(parola, '$1 '); }
  }
  return nominati;
}

export function applica(c, dati) {
  const imp = Object.fromEntries(Object.entries(dati?.impostazioni || {}).filter(([k, v]) => k.startsWith('configuratore.') && v !== null));
  if (Object.keys(imp).length) conLeImpostazioni(c, imp);
  // il segnaposto delle domande frequenti: il prezzo di partenza in vigore (o quello dei file)
  const base = prezziDi(c.testiConfiguratore || TESTI_FILE).base;
  for (const d of DOMANDE) {
    const dove = PARTI[d.parte]?.(c)?.domande;
    if (Array.isArray(dove?.voci) && dove.voci.some((v) => v?.risposta?.includes?.(PREZZO))) dove.voci = dove.voci.map((v) => ({ ...v, risposta: conPrezzo(v.risposta, base) }));
  }
  return null;
}

/** Le impostazioni del configuratore (`imp`: { chiave: valore }) nel contesto `c`. */
function conLeImpostazioni(c, imp) {
  // (testi e promo: quelli già passati da applica-sito.mjs, che viene prima, con i dati dell'azienda, i testi e le domande
  // cambiati dal backoffice: partendo da quelli dei file si perderebbero; revisione del 2026-12-09)
  const e = conImpostazioni(c.testiConfiguratore || TESTI_FILE, c.promo || contestoBuild.promo, imp);
  c.venditaFile = { testi: c.testiConfiguratore || TESTI_FILE, promo: c.promo || contestoBuild.promo };
  c.testiConfiguratore = e.testi;
  c.promo = e.promo;
  if (e.tessutiSpenti.size) {
    c.tessuti = { ...c.tessuti, tessuti: c.tessuti.tessuti.filter((t) => !e.tessutiSpenti.has(t.id)) };
    // (e i campioni della scheda del su misura in pagina iniziale: un tessuto spento non si mostra)
    if (Array.isArray(c.camicia?.campioni)) c.camicia.campioni = c.camicia.campioni.filter((x) => ![...e.tessutiSpenti].some((id) => String(x.src).includes(`/mini/${id}.`)));
  }
  // la riga sotto il numero dei colli, nella scheda del su misura in pagina iniziale («Dal francese al coreano»): se
  // nomina un collo spento non si mostra (src/parti/sezioni.mjs, portaSuMisura); il numero lo conta già il build
  const colli = c.testiHome?.porta_su_misura?.scelte?.colli;
  if (e.colliSpenti.size && colli?.dettaglio) {
    const opzioni = (TESTI_FILE.scheda.camicia.campi.find((x) => x.nome === 'collo')?.opzioni || []);
    if (colliNominati(colli.dettaglio, opzioni).some((id) => e.colliSpenti.has(id))) colli.dettaglio = '';
  }
  // (src/pagine/configuratore.mjs lo scrive nella pagina come dati, non come script)
  c.impostazioniConfiguratore = imp;
  // il prezzo «a partire da» della pagina del su misura, dove dice ancora quello dei file (le domande cambiate dal
  // backoffice hanno il segnaposto: applica, sopra)
  const prima = prezziDi(TESTI_FILE).base, dopo = e.testi.scheda.prezzi.base;
  if (prima !== dopo && c.testi?.suMisura) {
    const m = c.testi.suMisura;
    if (m.prezzo?.cifra === `${prima} €`) m.prezzo.cifra = `${dopo} €`;
    for (const q of m.domande?.voci || []) if (q?.risposta === `A partire da ${prima} €.`) q.risposta = `A partire da ${dopo} €.`;
  }
}
