// Backoffice, «Camicia su misura» e «Promo e barra»: come le impostazioni salvate (worker/gestione/configuratore.mjs)
// cambiano le pagine del sito (worker/pagine.mjs). `c` è il contesto delle pagine (già copiato: si può cambiare),
// `dati` ciò che è nel database (worker/gestione/applica.mjs, leggiDati).
//   - il configuratore: prezzi, spedizioni, scelte e colli accesi, tessuti accesi (src/configuratore/impostazioni.mjs);
//     le impostazioni vanno anche nella pagina, in un blocco di dati (#impostazioni-configuratore), così i conti della
//     pagina sono quelli del Worker (src/configuratore/ordine.mjs);
//   - la promo e la sua barra in cima a ogni pagina;
//   - il «A partire da 80 €» della pagina del su misura, se è ancora la cifra dei file;
//   - le frasi delle condizioni di vendita con prezzi, sconti, promo, massimo e spedizioni (build/pagine.mjs le rifà con
//     i numeri in vigore, src/pagine/condizioni.mjs: qui si lascia nel contesto da quali numeri sono scritte).
// I testi della barra della promo li scrive il proprietario, con la promo.
// Senza impostazioni del configuratore non cambia niente.
import contestoBuild from '../generato/contesto.json';
import { conImpostazioni, prezziDi } from '../../src/configuratore/impostazioni.mjs';

// I testi dei file, per riconoscere le cifre che sono ancora quelle di partenza. Il contesto del build non si cambia mai:
// la promo in vigore la tiene worker/pagine.mjs (per sapere quando la barra deve comparire o sparire, promoInCima).
const TESTI_FILE = contestoBuild.testiConfiguratore;

export function applica(c, dati) {
  const imp = Object.fromEntries(Object.entries(dati?.impostazioni || {}).filter(([k, v]) => k.startsWith('configuratore.') && v !== null));
  if (!Object.keys(imp).length) return null;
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
  // (src/pagine/configuratore.mjs lo scrive nella pagina come dati, non come script)
  c.impostazioniConfiguratore = imp;
  // il prezzo «a partire da» della pagina del su misura, dove dice ancora quello dei file
  const prima = prezziDi(TESTI_FILE).base, dopo = e.testi.scheda.prezzi.base;
  if (prima !== dopo && c.testi?.suMisura) {
    const m = c.testi.suMisura;
    if (m.prezzo?.cifra === `${prima} €`) m.prezzo.cifra = `${dopo} €`;
    for (const q of m.domande?.voci || []) if (q?.risposta === `A partire da ${prima} €.`) q.risposta = `A partire da ${dopo} €.`;
  }
  return null;
}
