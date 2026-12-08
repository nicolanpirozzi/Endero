// Ciò che il backoffice ha salvato nel database, applicato alle pagine del sito (worker/pagine.mjs). Ogni sezione ha
// il suo pezzo (applica-<sezione>.mjs); qui si leggono i dati una volta sola e si passano a tutti.
import { applica as applicaSito } from './applica-sito.mjs';
import { applica as applicaConfiguratore } from './applica-configuratore.mjs';
import { applica as applicaCatalogo } from './applica-catalogo.mjs';

const leggi = (x) => { try { return JSON.parse(x); } catch { return null; } };

/** Tutto ciò che serve alle pagine: impostazioni ({ chiave: valore }), categorie, prodotti e foto. */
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
  };
}

/** Il contesto delle pagine con i dati del database, e un ritocco dell'HTML finito (per pagina). */
export function applica(contesto, dati) {
  const c = structuredClone(contesto);
  const ritocchi = [];
  // (prima il sito: azienda, orari, testi; poi il configuratore; per ultimo il catalogo, che usa i testi già cambiati)
  for (const f of [applicaSito, applicaConfiguratore, applicaCatalogo]) {
    const x = f(c, dati);
    if (typeof x?.ritocca === 'function') ritocchi.push(x.ritocca);
  }
  return { contesto: c, ritocca: (percorso, html) => ritocchi.reduce((h, f) => f(percorso, h), html) };
}
