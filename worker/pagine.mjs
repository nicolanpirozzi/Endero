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
let fatte = null;              // { chiave, pagine: Map(percorso → html), introvabile, promo, prodotti: Map(id → percorso), vai }
// la pagina di un prodotto: /collezione/<categoria>/<id>/ (src/catalogo.mjs, indirizzoProdotto)
const PRODOTTO = /^\/collezione\/[a-z0-9-]+\/([a-z0-9]+(?:-[a-z0-9]+)*)\/$/;

/** 0 promo spenta, finita o nessuna; 1 non ancora cominciata; 2 in corso. */
const statoPromo = (p, ora) => (!p || p.attiva === false || !(ora < Date.parse(p.fine)) ? 0 : ora < Date.parse(p.inizio) ? 1 : 2);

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
 * La pagina fatta dal Worker: { html, stato } (stato 404 per le pagine che non ci sono più), { vai, stato: 301 } per un
 * prodotto spostato in un'altra categoria o per una categoria o un prodotto tolti, o null se le pagine sono ancora quelle
 * del build (o l'indirizzo non è di una pagina).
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
  // (la barra della promo dipende dall'ora: con la promo finita, o appena cominciata, le pagine si rifanno. Si guarda la
  // promo in vigore, quella con cui si sono fatte le pagine: cambiata dal backoffice, cambia anche la versione)
  // (e le chiusure della sede dal giorno: passata una chiusura, a mezzanotte di Roma le pagine si rifanno senza)
  // (e le condizioni di vendita, che dicono la promo solo se vale o varrà: anche senza barra, al suo inizio e alla sua
  // fine le pagine si rifanno)
  const chiaveDi = (promo) => `${v}:${promoInCima(promo, ora) ? 1 : 0}:${statoPromo(promo, ora)}:${giornoInItalia(ora)}`;
  if (fatte?.chiave !== chiaveDi(fatte?.promo || contesto.promo)) {
    const dati = await leggiDati(env);
    const { contesto: c, ritocca, vai } = applica(contesto, dati);
    // (nel contesto le misure delle immagini sono una tabella; le pagine le chiedono con una funzione, come nel build)
    const misure = c.base?.misure;
    if (misure && typeof misure === 'object') c.base = { ...c.base, misure: (indirizzo) => misure[indirizzo] || null };
    const elenco = pagineDelSito(c, ora);
    const pagine = new Map(elenco.filter((p) => p.percorso !== '/404').map((p) => [p.percorso, ritocca(p.percorso, p.html)]));
    const introvabile = ritocca('/404', elenco.find((p) => p.percorso === '/404')?.html || '');
    const prodotti = new Map(elenco.map((p) => [PRODOTTO.exec(p.percorso)?.[1], p.percorso]).filter(([id]) => id));
    fatte = { chiave: chiaveDi(c.promo), promo: c.promo, pagine, introvabile, prodotti, vai, elenco: elenco.filter((p) => p.mappa).map((p) => p.percorso) };
  }
  const html = fatte.pagine.get(percorso);
  if (html) return { html, stato: 200 };
  // un prodotto spostato in un'altra categoria: il suo indirizzo di prima (risultati di Google, link mandati su WhatsApp)
  // porta a quello nuovo. Una categoria o un prodotto tolti portano alla collezione (o alla categoria del prodotto:
  // worker/gestione/applica-catalogo.mjs). Un prodotto o una categoria nascosti restano «non trovato» (revisione del
  // 2026-12-09)
  const altrove = fatte.prodotti.get(PRODOTTO.exec(percorso)?.[1]) || fatte.vai?.(percorso);
  return altrove && altrove !== percorso ? { vai: altrove, stato: 301 } : { html: fatte.introvabile, stato: 404 };
}

/** Le pagine che vanno nella mappa del sito, quando le fa il Worker (per worker/gestione: sitemap). */
export const pagineInMappa = () => fatte?.elenco || null;
