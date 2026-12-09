// Backoffice, sezione «sito»: come ciò che è salvato nel database cambia le pagine del sito (worker/pagine.mjs).
// `c` è il contesto delle pagine (build/pagine.mjs, già copiato: si può cambiare), `dati` ciò che è nel database
// (worker/gestione/applica.mjs, leggiDati). Può restituire { ritocca(percorso, html) } per ritoccare l'HTML finito.
//
// Nell'ordine: i testi e le domande frequenti scritti a mano (sito-testi.mjs), sui testi dei file; poi i dati
// dell'azienda (che cambiano anche i testi che li nominano), gli orari e le chiusure della sede.
// Ciò che non è nel database resta com'è nei testi del sito (contenuti/it).
import { applicaAzienda } from './azienda.mjs';
import { applicaTesti } from './sito-testi.mjs';
import { orariPerSito, scriviOrari, chiusureDa, giornoInItalia } from '../../src/parti/orari.mjs';

/** Gli orari (impostazione «orari»: { settimana }) nel contesto: dati per Google, piè di pagina, Dove siamo. */
export function applicaOrari(c, orari) {
  const s = orari?.settimana;
  if (!s || typeof s !== 'object') return;
  c.sito.orari = orariPerSito(s);
  const piede = c.sito.piede?.sede;
  // (la parola davanti, «Orari:», resta quella dei testi)
  if (piede) piede.orari = `${(String(piede.orari || '').match(/^[^:\d]*:\s*/) || [''])[0]}${scriviOrari(s, { breve: true })}`;
  const pannello = c.testi?.doveSiamo?.sede?.pannello;
  if (pannello) pannello.orari = scriviOrari(s);
}

export function applica(c, dati) {
  const imp = dati?.impostazioni || {};
  // prima i testi e le domande scritti a mano, sui testi dei file: i loro percorsi (anche con il numero di una voce, come
  // i link del piè di pagina) sono quelli dei file, e il testo di partenza salvato si confronta con quello dei file. Poi
  // i dati dell'azienda, che si sostituiscono anche nei testi scritti a mano (come quando si salvano: sito.mjs)
  applicaTesti(c, imp.testi, imp.domande);
  if (imp.azienda && typeof imp.azienda === 'object') applicaAzienda(c, imp.azienda);
  applicaOrari(c, imp.orari);
  // le chiusure non ancora finite, guardando il giorno di Roma: le pagine si rifanno a ogni giorno nuovo (worker/pagine.mjs),
  // così una chiusura passata sparisce da sola (src/parti/sede.mjs e sezioni.mjs le mostrano)
  if (Array.isArray(imp.chiusure)) {
    const oggi = giornoInItalia();
    Object.assign(c.sito, { oggi, chiusure: chiusureDa(imp.chiusure, oggi) });
  }
  return null;
}
