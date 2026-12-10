// Worker del sito chiuso a Google: stesse pagine e stesso modulo del sito, ma i file arrivano dall'archivio KV, e
// ogni risposta dice ai motori di ricerca di non indicizzare. Lo usano l'anteprima su workers.dev
// (wrangler.anteprima.toml: senza database, il modulo avvisa che non salva) ed endero.men finché non si apre a Google
// (wrangler.sito.toml: con il database, le email e la pulizia di ogni notte).
import { getAssetFromKV, mapRequestToAsset, NotFoundError, MethodNotAllowedError } from '@cloudflare/kv-asset-handler';
import manifestJSON from '__STATIC_CONTENT_MANIFEST';
import { contatto } from './index.js';
import { ordine, stripe, pagamentoProva, miniaturaCamicia, giroDelCron } from './ordine.mjs';
import { provaCodice } from './codici.mjs';
import { indirizzo } from './indirizzo.mjs';
import { INTESTAZIONI, CSP_GESTIONE } from './intestazioni.mjs';
import { apiGestione, intestazioniGestione } from './gestione/index.mjs';
import { puliziaAccessi } from './gestione/accesso.mjs';
import { paginaDinamica } from './pagine.mjs';
import { fotoCaricata, mappaDelSito } from './gestione/catalogo.mjs';
import { fotoSezione } from './gestione/foto-sezioni.mjs';
import { destinazione } from './reindirizzamenti.mjs';
// il servizio di posta per il sito di prova del backoffice (worker/posta.mjs): solo per gli altri Worker, mai da internet
export { Posta } from './posta.mjs';

const manifest = JSON.parse(manifestJSON);

function durata(percorso) {
  // le immagini delle email hanno la versione nel nome e non cambiano più (tools/immagini-email.js)
  if (['/risorse/', '/font/', '/email/'].some((c) => percorso.startsWith(c))) return 'public, max-age=31536000, immutable';
  if (['/film/', '/camicia/', '/foto/', '/video/', '/dati/', '/marchi/'].some((c) => percorso.startsWith(c))) return 'public, max-age=604800';
  return 'no-cache';
}

function conIntestazioni(risposta, percorso, stato) {
  const r = new Response(risposta.body, { status: stato || risposta.status, headers: risposta.headers });
  r.headers.set('Cache-Control', durata(percorso));
  r.headers.set('X-Robots-Tag', 'noindex, nofollow');
  for (const [nome, valore] of Object.entries(INTESTAZIONI)) r.headers.set(nome, valore);
  return r;
}

/**
 * Safari chiede i video a pezzi (intestazione Range) e non li fa partire se il server risponde con il file intero.
 * L'archivio KV risponde a pezzi solo quando il file è già nella cache di Cloudflare: la prima volta no. Qui si
 * ritaglia a mano il pezzo chiesto. I file sono piccoli (un video pesa al massimo due o tre megabyte), si possono leggere interi.
 */
async function aPezzi(request, risposta) {
  const chiesto = /^bytes=(\d*)-(\d*)$/.exec((request.headers.get('Range') || '').trim());
  if (risposta.status !== 200) return risposta;
  if (!chiesto || (chiesto[1] === '' && chiesto[2] === '')) {
    // nessun pezzo chiesto, o una richiesta che non si sa ritagliare (più intervalli): il file intero, che è lecito
    const tutta = new Response(risposta.body, risposta);
    tutta.headers.set('Accept-Ranges', 'bytes');
    return tutta;
  }
  const tutto = await risposta.arrayBuffer(), n = tutto.byteLength;
  let da, a;
  if (chiesto[1] === '') { da = Math.max(0, n - Number(chiesto[2])); a = n - 1; }            // "gli ultimi N byte"
  else { da = Number(chiesto[1]); a = chiesto[2] === '' ? n - 1 : Math.min(Number(chiesto[2]), n - 1); }
  const intestazioni = new Headers(risposta.headers);
  intestazioni.set('Accept-Ranges', 'bytes');
  if (da >= n || da > a) {
    intestazioni.set('Content-Range', `bytes */${n}`);
    intestazioni.delete('Content-Length');
    return new Response(null, { status: 416, headers: intestazioni });
  }
  intestazioni.set('Content-Range', `bytes ${da}-${a}/${n}`);
  intestazioni.set('Content-Length', String(a - da + 1));
  return new Response(tutto.slice(da, a + 1), { status: 206, headers: intestazioni });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // un indirizzo solo: www.endero.men porta a endero.men
    if (url.hostname.startsWith('www.')) {
      url.hostname = url.hostname.slice(4);
      return new Response(null, { status: 301, headers: { Location: url.toString(), 'X-Robots-Tag': 'noindex, nofollow' } });
    }
    if (url.pathname === '/api/contatto') {
      if (request.method !== 'POST') return new Response('Metodo non consentito', { status: 405, headers: { Allow: 'POST' } });
      const risposta = await contatto(request, env, ctx);
      // le risposte del modulo non passano dalle pagine: almeno queste due intestazioni le portano sempre
      const r = new Response(risposta.body, risposta);
      r.headers.set('X-Robots-Tag', 'noindex, nofollow');
      r.headers.set('X-Content-Type-Options', 'nosniff');
      return r;
    }
    // l'ordine del configuratore e l'avviso di pagamento di Stripe (worker/ordine.mjs). Nell'anteprima non ci sono né
    // il database né la chiave di Stripe: l'ordine si controlla tutto e la risposta è «pagamento non attivo», senza
    // salvare né mandare nulla. Su endero.men lo stesso, finché le chiavi di Stripe non ci sono.
    // (e le miniature delle camicie, che la pagina manda subito dopo l'ordine)
    if (url.pathname === '/api/ordine' || url.pathname === '/api/stripe' || url.pathname === '/api/miniatura') {
      if (request.method !== 'POST') return new Response('Metodo non consentito', { status: 405, headers: { Allow: 'POST' } });
      const risposta = url.pathname === '/api/ordine' ? await ordine(request, env, ctx)
        : url.pathname === '/api/miniatura' ? await miniaturaCamicia(request, env) : await stripe(request, env, ctx);
      // le risposte del modulo non passano dalle pagine: almeno queste due intestazioni le portano sempre
      const r = new Response(risposta.body, risposta);
      r.headers.set('X-Robots-Tag', 'noindex, nofollow');
      r.headers.set('X-Content-Type-Options', 'nosniff');
      return r;
    }
    // il codice sconto provato al passo Pagamento (worker/codici.mjs). Nell'anteprima, senza database, nessun codice vale
    if (url.pathname === '/api/codice') {
      const risposta = await provaCodice(request, env);
      const r = new Response(risposta.body, risposta);
      r.headers.set('X-Robots-Tag', 'noindex, nofollow');
      r.headers.set('X-Content-Type-Options', 'nosniff');
      return r;
    }
    // i suggerimenti di indirizzo di Google al passo Spedizione (worker/indirizzo.mjs): spenti senza
    // SUGGERIMENTI_INDIRIZZO = "1" e senza il segreto GOOGLE_PLACES_KEY (su endero.men lo sono, per ora)
    if (url.pathname === '/api/indirizzo') return indirizzo(request, env);
    // il pagamento di prova (worker/ordine.mjs): la sua pagina e il suo tasto
    if (url.pathname === '/api/pagamento-prova') {
      const risposta = await pagamentoProva(request, env, ctx);
      const r = new Response(risposta.body, risposta);
      r.headers.set('X-Robots-Tag', 'noindex, nofollow');
      r.headers.set('X-Content-Type-Options', 'nosniff');
      r.headers.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
      return r;
    }
    // il backoffice (worker/gestione/): le sue API, e la sua pagina solo dove c'è il database
    if (url.pathname === '/gestione') return new Response(null, { status: 301, headers: { Location: '/gestione/', 'X-Robots-Tag': 'noindex, nofollow' } });
    if (url.pathname.startsWith('/gestione/api/')) return apiGestione(request, env, ctx);
    const inGestione = url.pathname.startsWith('/gestione/');
    if (inGestione && !env.DB) return new Response('Pagina non trovata', { status: 404, headers: { 'X-Robots-Tag': 'noindex, nofollow' } });
    // le foto caricate dal backoffice, dall'archivio FOTO (worker/gestione/catalogo.mjs): non cambiano mai, ma una foto
    // tolta non deve restare nei browser per un anno: al più un giorno (revisione del 2026-12-09)
    // (e quelle dei riquadri delle sezioni, worker/gestione/foto-sezioni.mjs: stesso trattamento)
    const foto = (await fotoCaricata(request, env)) || (await fotoSezione(request, env));
    if (foto) {
      const r = conIntestazioni(foto, url.pathname);
      r.headers.set('Cache-Control', 'public, max-age=86400');
      return r;
    }
    // _redirects qui non viene caricato (vedi wrangler.anteprima.toml): gli stessi reindirizzamenti li fa il Worker. Prima
    // delle pagine fatte dal Worker, che per un indirizzo che non è una pagina danno «non trovata» (revisione del
    // 2026-12-09: dopo il primo salvataggio dal backoffice /storia dava 404 invece di portare a /chi-siamo/)
    const altrove = destinazione(request.url);
    if (altrove) return new Response(null, { status: 301, headers: { Location: altrove, 'X-Robots-Tag': 'noindex, nofollow' } });
    // le pagine rifatte dal Worker dopo un salvataggio del backoffice (worker/pagine.mjs); se no, quelle del build
    if (!inGestione) {
      const fatta = await paginaDinamica(request, env).catch((e) => { console.error('pagina non fatta', String(e?.stack || e)); return null; });
      if (fatta?.vai) return new Response(null, { status: fatta.stato, headers: { Location: fatta.vai, 'X-Robots-Tag': 'noindex, nofollow' } });
      if (fatta) {
        const r = new Response(request.method === 'HEAD' ? null : fatta.html, { status: fatta.stato, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
        return conIntestazioni(r, url.pathname, fatta.stato);
      }
    }
    // all'archivio si chiede sempre il file intero: il pezzo lo ritaglia aPezzi, uguale con e senza cache
    const intera = new Request(request);
    intera.headers.delete('Range');
    const evento = { request: intera, waitUntil: ctx.waitUntil.bind(ctx) };
    const opzioni = { ASSET_NAMESPACE: env.__STATIC_CONTENT, ASSET_MANIFEST: manifest, cacheControl: { bypassCache: false, edgeTTL: 3600, browserTTL: null } };
    try {
      if (inGestione) {
        // (la pagina del backoffice: mai in cache, chiusa ai motori, con la sua Content-Security-Policy)
        const r = intestazioniGestione(new Response((await getAssetFromKV(evento, opzioni)).body, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
        r.headers.set('Content-Security-Policy', CSP_GESTIONE);
        return r;
      }
      // la mappa del sito: quando le pagine le fa il Worker, solo quelle che ci sono (worker/gestione/catalogo.mjs)
      if (url.pathname === '/sitemap.xml') return conIntestazioni(await mappaDelSito(request, env, await getAssetFromKV(evento, opzioni)), url.pathname);
      return conIntestazioni(await aPezzi(request, await getAssetFromKV(evento, opzioni)), url.pathname);
    } catch (errore) {
      if (errore instanceof MethodNotAllowedError) return new Response('Metodo non consentito', { status: 405, headers: { Allow: 'GET, HEAD' } });
      if (!(errore instanceof NotFoundError)) return new Response('Errore del server', { status: 500 });
      try {
        const nonTrovata = await getAssetFromKV(evento, { ...opzioni, mapRequestToAsset: (req) => new Request(new URL('/404.html', req.url).toString(), req) });
        return conIntestazioni(nonTrovata, '/404.html', 404);
      } catch {
        return new Response('Pagina non trovata', { status: 404 });
      }
    }
  },
  // dove c'è il database (endero.men), un cron ogni quarto d'ora (wrangler.sito.toml): gli ordini pagati che non sono
  // arrivati a Endero si rimandano (worker/ordine.mjs, rimandaOrdini); una volta al giorno, nel giro delle 3:15, anche
  // via le richieste più vecchie di 24 mesi dall'ultima, come dice l'informativa privacy (worker/conservazione.mjs).
  // Ogni lavoro fino in fondo, anche se un altro fallisce (giroDelCron)
  async scheduled(evento, env, ctx) {
    if (env.DB) ctx.waitUntil(giroDelCron(evento, env));
    // il backoffice: via sessioni e codici scaduti (dove le sue tabelle non ci sono ancora, non fa niente)
    if (env.DB) ctx.waitUntil(puliziaAccessi(env).catch(() => {}));
  },
};
