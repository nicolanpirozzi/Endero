// Backoffice, sezione «configuratore»: come ciò che è salvato nel database cambia le pagine del sito (worker/pagine.mjs).
// `c` è il contesto delle pagine (build/pagine.mjs, già copiato: si può cambiare), `dati` ciò che è nel database
// (worker/gestione/applica.mjs, leggiDati). Può restituire { ritocca(percorso, html) } per ritoccare l'HTML finito.
export function applica(c, dati) {
  return null;
}
