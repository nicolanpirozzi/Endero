// Il backoffice su /gestione (proprietario, 2026-12-08). La pagina (dist/gestione/index.html, fatta dal build con
// src/gestione/) la serve l'archivio come le altre, chiusa ai motori di ricerca e mai in cache; i dati arrivano da
// /gestione/api/<sezione>/…, solo a chi è entrato (worker/gestione/accesso.mjs).
//
// Contro le richieste partite da altri siti: il cookie è SameSite=Strict, e ogni richiesta alle API deve portare
// l'intestazione X-Gestione (un altro sito non può aggiungerla senza un permesso che qui non si dà mai).
import { errore, registra, tocca } from './base.mjs';
import { apiAccesso, sessione, cookieSessione } from './accesso.mjs';
import * as utenti from './utenti.mjs';
import * as registro from './registro.mjs';
import * as ordini from './ordini.mjs';
import * as richieste from './richieste.mjs';
import * as numeri from './numeri.mjs';
import * as codici from './codici.mjs';
import * as catalogo from './catalogo.mjs';
import * as configuratore from './configuratore.mjs';
import * as sito from './sito.mjs';
import * as sezioni from './sezioni.mjs';

/** Le sezioni delle API: /gestione/api/<nome>/… va a `api(r)` del suo modulo. */
export const SEZIONI = { utenti, registro, ordini, richieste, numeri, codici, catalogo, configuratore, sito, sezioni };

/** Le intestazioni della pagina e delle API del backoffice. */
export function intestazioniGestione(r) {
  r.headers.set('Cache-Control', 'no-store');
  r.headers.set('X-Robots-Tag', 'noindex, nofollow');
  r.headers.set('X-Content-Type-Options', 'nosniff');
  r.headers.set('Referrer-Policy', 'same-origin');
  r.headers.set('X-Frame-Options', 'DENY');
  return r;
}

/**
 * Le API del backoffice. Restituisce una risposta, o null se l'indirizzo non è delle API (la pagina la serve l'archivio).
 */
export async function apiGestione(request, env, ctx) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/gestione/api/')) return null;
  let rinnovo = '';
  const risposta = await (async () => {
    if (!env.DB) return errore('Qui la gestione non c\'è.', 404);
    if (request.headers.get('X-Gestione') !== '1') return errore('Richiesta non valida.', 403);
    const origine = request.headers.get('Origin');
    if (origine && origine !== url.origin) return errore('Richiesta non valida.', 403);
    const [nome, ...parti] = url.pathname.slice('/gestione/api/'.length).split('/').filter(Boolean).map((x) => decodeURIComponent(x));
    if (nome === 'accesso') return apiAccesso(request, env, parti[0] || '', ctx);
    const sezione = SEZIONI[nome];
    if (!sezione?.api) return errore('Non trovato.', 404);
    const io = await sessione(request, env);
    if (!io) return errore('Entra con la tua email.', 401);
    // (la sessione si è appena allungata a 30 giorni da oggi: anche il cookie)
    if (io.rinnovata) rinnovo = cookieSessione(request, io);
    return sezione.api({
      request, env, ctx, url, parti, metodo: request.method, gestore: io,
      registra: (voce) => registra(env, io.email, voce),
      tocca: () => tocca(env),
    });
  })().catch((e) => {
    console.error('gestione', url.pathname, String(e?.stack || e?.message || e));
    return errore('Qualcosa non ha funzionato. Riprova.', 500);
  });
  const r = new Response(risposta.body, risposta);
  if (rinnovo && !r.headers.has('Set-Cookie')) r.headers.set('Set-Cookie', rinnovo);
  return intestazioniGestione(r);
}
