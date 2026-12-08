// Backoffice, «Camicia su misura» e «Promo e barra»: come le impostazioni salvate (worker/gestione/configuratore.mjs)
// cambiano le pagine del sito (worker/pagine.mjs). `c` è il contesto delle pagine (già copiato: si può cambiare),
// `dati` ciò che è nel database (worker/gestione/applica.mjs, leggiDati).
//   - il configuratore: prezzi, spedizioni, scelte e colli accesi, tessuti accesi (src/configuratore/impostazioni.mjs);
//     le impostazioni vanno anche nella pagina, in un blocco di dati (#impostazioni-configuratore), così i conti della
//     pagina sono quelli del Worker (src/configuratore/ordine.mjs);
//   - la promo e la sua barra in cima a ogni pagina;
//   - il «A partire da 80 €» della pagina del su misura, se è ancora la cifra dei file (le altre frasi con i prezzi sono
//     scritte a mano: condizioni di vendita, barra della promo, e si cambiano da lì).
// Senza impostazioni del configuratore non cambia niente.
import contestoBuild from '../generato/contesto.json';
import { conImpostazioni, prezziDi } from '../../src/configuratore/impostazioni.mjs';

// La promo dei file, presa prima di ogni cambio. Quella in vigore va anche nel contesto del build, che worker/pagine.mjs
// guarda (senza rifare le pagine) per sapere quando la barra deve comparire o sparire (promoInCima): senza, una promo
// con le date nuove non cambierebbe le pagine al suo inizio e alla sua fine.
const PROMO_FILE = contestoBuild.promo;
const TESTI_FILE = contestoBuild.testiConfiguratore;

export function applica(c, dati) {
  const imp = Object.fromEntries(Object.entries(dati?.impostazioni || {}).filter(([k, v]) => k.startsWith('configuratore.') && v !== null));
  // (i testi: quelli già passati da applica-sito.mjs, che viene prima, con i dati dell'azienda, i testi e le domande
  // cambiati dal backoffice: partendo da quelli dei file si perderebbero. La promo: quella dei file, perché il contesto
  // del build qui sotto prende la promo in vigore, e ripartire da lì vorrebbe dire ripartire dalla promo di prima)
  const e = conImpostazioni(c.testiConfiguratore || TESTI_FILE, PROMO_FILE, imp);
  contestoBuild.promo = e.promo;
  if (!Object.keys(imp).length) return null;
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
