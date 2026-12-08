// Le pagine del sito fatte dal Worker, quando dal backoffice è cambiato qualcosa (proprietario, 2026-12-08: le
// modifiche vanno sul sito «Subito, appena premi Salva»). Finché il database non ha una «versione» (nessun salvataggio
// dal backoffice) le pagine sono quelle del build, dall'archivio. Dopo, ogni pagina si fa qui: con le stesse funzioni
// del build (build/pagine.mjs), lo stesso contesto (worker/generato/contesto.json, scritto dal build) e i dati del
// database (worker/gestione/applica.mjs). Si fanno tutte insieme e si tengono in memoria finché la versione non cambia.
import contesto from './generato/contesto.json';
import { pagineDelSito, promoInCima } from '../build/pagine.mjs';
import { leggiDati, applica } from './gestione/applica.mjs';
import { giornoInItalia } from '../src/parti/orari.mjs';

const RILEGGI = 3000;          // ms: ogni quanto si guarda se la versione è cambiata
let vista = { versione: null, quando: 0 };
let fatte = null;              // { chiave, pagine: Map(percorso → html), introvabile }

/** La versione salvata dal backoffice, o null se non c'è (letta al più ogni tre secondi). */
async function versione(env, ora) {
  if (ora - vista.quando < RILEGGI) return vista.versione;
  const r = await env.DB.prepare("SELECT valore FROM impostazioni WHERE chiave = 'versione'").first();
  vista = { versione: r?.valore || null, quando: ora };
  return vista.versione;
}

/** Il percorso di una pagina ('/collezione/'), o '' se l'indirizzo non è di una pagina (file, API, gestione). */
export function percorsoPagina(pathname) {
  if (pathname.startsWith('/api/') || pathname === '/gestione' || pathname.startsWith('/gestione/')) return '';
  const ultimo = pathname.split('/').pop();
  if (ultimo.includes('.')) return pathname === '/index.html' ? '/' : '';
  return pathname.endsWith('/') ? pathname : pathname + '/';
}

/**
 * La pagina fatta dal Worker: { html, stato } (stato 404 per le pagine che non ci sono più), o null se le pagine sono
 * ancora quelle del build (o l'indirizzo non è di una pagina).
 */
export async function paginaDinamica(request, env, ora = Date.now()) {
  if (!env.DB || !['GET', 'HEAD'].includes(request.method)) return null;
  const percorso = percorsoPagina(new URL(request.url).pathname);
  if (!percorso) return null;
  let v;
  try { v = await versione(env, ora); } catch (e) {
    // (un database senza le tabelle del backoffice: le pagine del build, e si riprova tra tre secondi)
    vista = { versione: null, quando: ora };
    return null;
  }
  if (!v) return null;
  // (la barra della promo dipende dall'ora: con la promo finita le pagine si rifanno)
  // (e le chiusure della sede dal giorno: passata una chiusura, a mezzanotte di Roma le pagine si rifanno senza)
  const chiave = `${v}:${promoInCima(contesto.promo, ora) ? 1 : 0}:${giornoInItalia(ora)}`;
  if (fatte?.chiave !== chiave) {
    const dati = await leggiDati(env);
    const { contesto: c, ritocca } = applica(contesto, dati);
    // (nel contesto le misure delle immagini sono una tabella; le pagine le chiedono con una funzione, come nel build)
    const misure = c.base?.misure;
    if (misure && typeof misure === 'object') c.base = { ...c.base, misure: (indirizzo) => misure[indirizzo] || null };
    const elenco = pagineDelSito(c, ora);
    const pagine = new Map(elenco.filter((p) => p.percorso !== '/404').map((p) => [p.percorso, ritocca(p.percorso, p.html)]));
    const introvabile = ritocca('/404', elenco.find((p) => p.percorso === '/404')?.html || '');
    fatte = { chiave, pagine, introvabile, elenco: elenco.filter((p) => p.mappa).map((p) => p.percorso) };
  }
  const html = fatte.pagine.get(percorso);
  return html ? { html, stato: 200 } : { html: fatte.introvabile, stato: 404 };
}

/** Le pagine che vanno nella mappa del sito, quando le fa il Worker (per worker/gestione: sitemap). */
export const pagineInMappa = () => fatte?.elenco || null;
