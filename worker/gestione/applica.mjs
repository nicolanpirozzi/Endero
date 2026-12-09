// Ciò che il backoffice ha salvato nel database, applicato alle pagine del sito (worker/pagine.mjs). Ogni sezione ha
// il suo pezzo (applica-<sezione>.mjs); qui si leggono i dati una volta sola e si passano a tutti.
import { applica as applicaSito } from './applica-sito.mjs';
import { applica as applicaSezioni } from './applica-sezioni.mjs';
import { applica as applicaConfiguratore } from './applica-configuratore.mjs';
import { applica as applicaCatalogo } from './applica-catalogo.mjs';

const leggi = (x) => { try { return JSON.parse(x); } catch { return null; } };

/** Tutto ciò che serve alle pagine: impostazioni ({ chiave: valore }), categorie, prodotti, foto e foto delle sezioni. */
export async function leggiDati(env) {
  const [imp, cat, prod, foto] = await env.DB.batch([
    env.DB.prepare('SELECT chiave, valore FROM impostazioni'),
    env.DB.prepare('SELECT * FROM categorie ORDER BY ordine, nome'),
    env.DB.prepare('SELECT * FROM prodotti ORDER BY ordine, creato'),
    env.DB.prepare('SELECT * FROM foto'),
  ]);
  return {
    impostazioni: Object.fromEntries(imp.results.map((r) => [r.chiave, leggi(r.valore)])),
    categorie: cat.results,
    prodotti: prod.results.map((p) => ({ ...p, taglie: leggi(p.taglie) || [], colori: leggi(p.colori) || [], foto: leggi(p.foto) || [] })),
    foto: foto.results.map((f) => ({ ...f, formati: leggi(f.formati) || [] })),
    fotoSezioni: await fotoSezioni(env),
  };
}

// le foto caricate per le sezioni (db/foto-sezioni.sql): senza la tabella (migrazione non ancora lanciata) nessuna, e
// le pagine si fanno lo stesso con le foto di partenza
async function fotoSezioni(env) {
  try {
    const { results } = await env.DB.prepare('SELECT id, formati FROM foto_sezioni').all();
    return results.map((f) => ({ ...f, formati: leggi(f.formati) || [] }));
  } catch (e) {
    if (!/no such table/i.test(String(e?.message || e))) throw e;
    return [];
  }
}

/** Il contesto delle pagine con i dati del database, e un ritocco dell'HTML finito (per pagina). */
export function applica(contesto, dati) {
  const c = structuredClone(contesto);
  const ritocchi = [];
  // (prima il sito: azienda, orari, testi; poi le sezioni (foto, sezioni nascoste), sui testi già cambiati; poi il
  // configuratore; per ultimo il catalogo, che usa i testi già cambiati)
  for (const f of [applicaSito, applicaSezioni, applicaConfiguratore, applicaCatalogo]) {
    const x = f(c, dati);
    if (typeof x?.ritocca === 'function') ritocchi.push(x.ritocca);
  }
  return { contesto: c, ritocca: (percorso, html) => ritocchi.reduce((h, f) => f(percorso, h), html) };
}
