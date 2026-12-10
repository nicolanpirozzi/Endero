// I suggerimenti di indirizzo nel passo Spedizione del configuratore (proprietario, 2026-12-10): mentre il cliente
// scrive «Via e numero civico» la pagina (src/configuratore/indirizzo.js) chiede qui gli indirizzi che somigliano, e
// quando ne sceglie uno chiede qui il dettaglio, che riempie via e civico, CAP, città e provincia.
//
// Google si chiama solo da qui (Places API New): la pagina non parla con Google, e la CSP del sito resta com'è
// (connect-src 'self'). A Google vanno solo il testo scritto in quel campo, il Paese, la lingua e il gettone della
// sessione: niente indirizzo IP, cookie, User-Agent, nome, email o telefono del cliente (la richiesta a Google si
// costruisce da zero, non si inoltra quella del browser). Nei registri non va mai il testo del cliente: solo lo stato
// delle risposte di Google. Nell'ordine non entra niente di qui (né l'elenco, né l'id del luogo, né le coordinate, che
// del resto non si chiedono): solo ciò che resta scritto nei campi (src/configuratore/ordine.mjs, ordinePulito).
//
// Acceso solo con SUGGERIMENTI_INDIRIZZO = "1" nelle variabili del Worker e il segreto GOOGLE_PLACES_KEY: sul sito di
// prova (wrangler.prova.toml) la variabile c'è; su endero.men no, finché il proprietario non li prova e il consulente
// non dà l'ok. Spento, risponde { spento: true } e la pagina smette di chiedere.
//
//   POST /api/indirizzo  { azione: 'suggerimenti', testo, paese, sessione }
//                         → { suggerimenti: [{ id, testo, principale, secondario }] }   (al più 5)
//   POST /api/indirizzo  { azione: 'dettagli', id, paese, sessione }
//                         → { indirizzo: { via, civico, riga, cap, citta, provincia, paese, numeroPrima } | null }
// Ogni guasto di Google (chiave sbagliata, servizio spento, quota finita, errore, risposta illeggibile, più di 1,8
// secondi) diventa «nessun suggerimento» con stato 200: la pagina resta com'è, senza errori. Dopo un 403 o un 429 Google
// non si chiama per cinque minuti (in questo isolate).
//
// Protezioni: solo POST dallo stesso sito (Origin, o Sec-Fetch-Site), corpo piccolo, testo da 3 a 120 caratteri, Paese
// tra quelli dove si spedisce, sessione UUID v4, id del luogo di forma plausibile; un limite per rete (30 richieste al
// minuto, per suggerimenti e per dettagli) con il limitatore di Cloudflare (LIMITE_INDIRIZZO, [[ratelimits]] in
// wrangler) e, se manca, uno in memoria: non la tabella `tentativi` del database, che conta gli accessi al backoffice e
// le prove dei codici sconto e lì farebbe una scrittura a ogni tasto; e un contatore giornaliero nostro (tabella
// `indirizzo_conti`, db/indirizzo.sql) sotto la soglia gratuita di Google: 10.000 chiamate al mese per metodo, cioè 322
// al giorno (10.000 diviso 31), contate nel giorno di Google (ora del Pacifico, quando si azzerano le sue quote). Il
// contatore scrive una riga sola, e solo per le chiamate che vanno davvero a Google; senza database Google non si
// chiama.

import { PAESI_TUTTI, provincia } from '../src/configuratore/ordine.mjs';
import { senzaInvisibili } from '../src/controlli.mjs';
import { reteDi } from './codici.mjs';

const GOOGLE = 'https://places.googleapis.com/v1';
const TEMPO = 1800;                      // ms: oltre, nessun suggerimento
const PAUSA = 5 * 60 * 1000;             // dopo un 403 o un 429
const AL_GIORNO = 322;                   // per metodo: 10.000 al mese / 31
const PER_MINUTO = 30;                   // per rete e per azione, quando manca il limitatore di Cloudflare
const PESO = 1024;                       // byte del corpo, al più
const MASSIMO = 5;                       // suggerimenti
const TIPI = ['street_address', 'premise', 'subpremise', 'route'];
// solo campi «Essentials» per il dettaglio (mai displayName o altri campi Pro); per i suggerimenti solo ciò che si mostra
const CAMPI_DETTAGLI = 'addressComponents,postalAddress';
const CAMPI_SUGGERIMENTI = 'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text,suggestions.placePrediction.structuredFormat';
const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ID_LUOGO = /^[A-Za-z0-9_-]{10,400}$/;
// dove il numero civico va prima della via («12 Rue de Rivoli»)
const NUMERO_PRIMA = new Set(['FR', 'LU', 'IE', 'MT']);
const BASE = { 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' };
const risposta = (dati, status = 200) => Response.json(dati, { status, headers: BASE });
const NESSUNO = { suggerimenti: [] };

// lo stato di questo isolate: Google fermo dopo un 403/429, metodi finiti per oggi, il limite per rete di riserva
let fermoFino = 0;
const finiti = new Map();
const finestre = new Map();

/** Acceso: l'interruttore e la chiave di Google. */
export const suggerimentiAccesi = (env) => String(env?.SUGGERIMENTI_INDIRIZZO || '') === '1' && !!env?.GOOGLE_PLACES_KEY;

/** Il giorno di Google: le sue quote giornaliere si azzerano a mezzanotte, ora del Pacifico. */
function giornoDiGoogle(adesso) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(adesso);
}

/** Vero se la richiesta viene da una pagina del sito stesso. */
function dalSito(request) {
  const origine = request.headers.get('Origin');
  if (origine) return origine === new URL(request.url).origin;
  return request.headers.get('Sec-Fetch-Site') === 'same-origin';
}

/** Vero se questa rete ha chiesto troppo nell'ultimo minuto (e conta questa richiesta). */
async function troppe(env, request, azione, adesso) {
  const rete = reteDi(request.headers.get('CF-Connecting-IP') || '');
  if (!rete) return false;
  const chiave = `${azione}:${rete}`;
  if (env.LIMITE_INDIRIZZO?.limit) {
    try {
      const { success } = await env.LIMITE_INDIRIZZO.limit({ key: chiave });
      return !success;
    } catch {
      // (il limitatore non risponde: quello in memoria)
    }
  }
  const f = finestre.get(chiave);
  if (!f || adesso - f.inizio >= 60_000) {
    if (finestre.size > 5000) for (const [k, x] of finestre) if (adesso - x.inizio >= 60_000) finestre.delete(k);
    finestre.set(chiave, { inizio: adesso, n: 1 });
    return false;
  }
  f.n += 1;
  return f.n > PER_MINUTO;
}

/** Conta una chiamata a Google per oggi; falso se il conto di oggi è finito o non si può contare. */
async function contaOggi(env, metodo, adesso) {
  const giorno = giornoDiGoogle(adesso);
  if (finiti.get(metodo) === giorno) return false;
  if (!env.DB) return false;
  try {
    const r = await env.DB.prepare(
      'INSERT INTO indirizzo_conti (giorno, metodo, n) VALUES (?, ?, 1) ON CONFLICT (giorno, metodo) DO UPDATE SET n = n + 1 RETURNING n'
    ).bind(giorno, metodo).first();
    if (Number(r?.n || 0) > AL_GIORNO) {
      finiti.set(metodo, giorno);
      console.warn(`indirizzo: ${metodo}, finite le ${AL_GIORNO} chiamate di oggi`);
      return false;
    }
    return true;
  } catch (errore) {
    // senza la tabella (db/indirizzo.sql non lanciato) Google non si chiama
    console.error('indirizzo: contatore non disponibile', String(errore?.message || errore).slice(0, 200));
    return false;
  }
}

/** Chiama Google; la risposta letta, o null con un guasto qualsiasi (nei registri solo stato e motivo, mai il testo). */
async function chiedi(url, opzioni, metodo, adesso) {
  let r;
  try {
    r = await fetch(url, { ...opzioni, signal: AbortSignal.timeout(TEMPO) });
  } catch (errore) {
    console.warn(`indirizzo: ${metodo}, Google non ha risposto (${errore?.name === 'TimeoutError' || errore?.name === 'AbortError' ? 'tempo scaduto' : 'rete'})`);
    return null;
  }
  if (!r.ok) {
    let motivo = '';
    try {
      const e = (await r.json())?.error;
      const dettagli = Array.isArray(e?.details) ? e.details : [];
      motivo = [e?.status, ...dettagli.map((d) => d?.reason)].filter((x) => typeof x === 'string' && /^[A-Z_]{2,60}$/.test(x)).join(' ');
      // (con la quota finita, quale quota: per trovarla nella console di Google)
      const quota = dettagli.flatMap((d) => [d?.metadata?.quota_metric, d?.metadata?.quota_limit]).filter((x) => typeof x === 'string' && /^[\w./-]{1,120}$/.test(x));
      if (quota.length) motivo += ` (${quota.join(' ')})`;
    } catch { /* corpo illeggibile */ }
    if (r.status === 403 || r.status === 429) fermoFino = adesso + PAUSA;
    console.warn(`indirizzo: ${metodo}, Google ha risposto ${r.status}${motivo ? ` ${motivo}` : ''}`);
    return null;
  }
  try {
    return await r.json();
  } catch {
    console.warn(`indirizzo: ${metodo}, risposta di Google illeggibile`);
    return null;
  }
}

const testoDi = (v, max = 200) => (typeof v === 'string' ? senzaInvisibili(v).replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** I suggerimenti dalla risposta di Autocomplete. */
function suggerimentiDa(dati) {
  const out = [];
  for (const s of Array.isArray(dati?.suggestions) ? dati.suggestions : []) {
    const p = s?.placePrediction;
    const id = typeof p?.placeId === 'string' && ID_LUOGO.test(p.placeId) ? p.placeId : '';
    const testo = testoDi(p?.text?.text);
    if (!id || !testo) continue;
    out.push({ id, testo, principale: testoDi(p?.structuredFormat?.mainText?.text) || testo, secondario: testoDi(p?.structuredFormat?.secondaryText?.text) });
    if (out.length === MASSIMO) break;
  }
  return out;
}

/** L'indirizzo dal dettaglio del luogo (solo addressComponents e postalAddress), per il Paese `paese`; null se il
 *  luogo è in un altro Paese o non ha né via né CAP. */
function indirizzoDa(luogo, paese) {
  const parti = Array.isArray(luogo?.addressComponents) ? luogo.addressComponents : [];
  const di = (tipo) => parti.find((c) => Array.isArray(c?.types) && c.types.includes(tipo)) || null;
  const lungo = (tipo) => testoDi(di(tipo)?.longText, 120);
  const corto = (tipo) => testoDi(di(tipo)?.shortText, 120);
  const posta = luogo?.postalAddress || {};
  const nazione = (corto('country') || testoDi(posta.regionCode, 4)).toUpperCase();
  if (nazione !== paese) return { altroPaese: true };
  const via = lungo('route');
  const civico = lungo('street_number');
  const cap = lungo('postal_code') || testoDi(posta.postalCode, 12);
  const citta = lungo('locality') || lungo('postal_town') || lungo('administrative_area_level_3') || testoDi(posta.locality, 80);
  const sigla = paese === 'IT' ? (provincia(corto('administrative_area_level_2')) || provincia(testoDi(posta.administrativeArea, 60)) || provincia(lungo('administrative_area_level_2'))) : '';
  const numeroPrima = NUMERO_PRIMA.has(paese);
  // la riga di «Via e numero civico»: «Via Roma, 12» in Italia, «Hauptstraße 12», «12 Rue de Rivoli»
  const riga = !via ? '' : !civico ? via : numeroPrima ? `${civico} ${via}` : paese === 'IT' ? `${via}, ${civico}` : `${via} ${civico}`;
  if (!riga && !cap) return null;
  return { via, civico, riga, cap, citta, provincia: sigla, paese, numeroPrima };
}

/** POST /api/indirizzo */
export async function indirizzo(request, env, { adesso = Date.now() } = {}) {
  if (request.method !== 'POST') return new Response('Metodo non consentito', { status: 405, headers: { ...BASE, Allow: 'POST' } });
  if (!dalSito(request)) return risposta({ errore: 'non_valido' }, 403);
  if (!suggerimentiAccesi(env)) return risposta({ ...NESSUNO, spento: true });
  if (Number(request.headers.get('Content-Length') || 0) > PESO) return risposta({ errore: 'non_valido' }, 413);
  let corpo;
  try {
    const grezzo = await request.text();
    if (grezzo.length > PESO) return risposta({ errore: 'non_valido' }, 413);
    corpo = JSON.parse(grezzo);
    if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) throw new Error('non è un oggetto');
  } catch {
    return risposta({ errore: 'non_valido' }, 400);
  }
  const azione = corpo.azione === 'dettagli' ? 'dettagli' : corpo.azione === 'suggerimenti' ? 'suggerimenti' : '';
  const paese = typeof corpo.paese === 'string' ? corpo.paese.trim().toUpperCase() : '';
  const sessione = typeof corpo.sessione === 'string' ? corpo.sessione.trim().toLowerCase() : '';
  if (!azione || !PAESI_TUTTI.some((p) => p.id === paese) || !UUID4.test(sessione)) return risposta({ errore: 'non_valido' }, 400);
  const regione = paese.toLowerCase();

  if (azione === 'suggerimenti') {
    const testo = typeof corpo.testo === 'string' ? senzaInvisibili(corpo.testo).replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ').trim() : '';
    const quanti = [...testo].length;
    if (quanti < 3 || quanti > 120) return risposta({ errore: 'non_valido' }, 400);
    if (await troppe(env, request, azione, adesso)) return risposta({ ...NESSUNO, troppe: true }, 429);
    if (adesso < fermoFino || !(await contaOggi(env, azione, adesso))) return risposta(NESSUNO);
    const dati = await chiedi(`${GOOGLE}/places:autocomplete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': env.GOOGLE_PLACES_KEY, 'X-Goog-FieldMask': CAMPI_SUGGERIMENTI },
      body: JSON.stringify({ input: testo, includedRegionCodes: [regione], regionCode: regione, languageCode: 'it', includedPrimaryTypes: TIPI, sessionToken: sessione }),
    }, azione, adesso);
    return risposta({ suggerimenti: dati ? suggerimentiDa(dati) : [] });
  }

  const id = typeof corpo.id === 'string' ? corpo.id.trim() : '';
  if (!ID_LUOGO.test(id)) return risposta({ errore: 'non_valido' }, 400);
  if (await troppe(env, request, azione, adesso)) return risposta({ indirizzo: null, troppe: true }, 429);
  if (adesso < fermoFino || !(await contaOggi(env, azione, adesso))) return risposta({ indirizzo: null });
  const q = new URLSearchParams({ languageCode: 'it', regionCode: regione, sessionToken: sessione });
  const dati = await chiedi(`${GOOGLE}/places/${encodeURIComponent(id)}?${q}`, {
    method: 'GET',
    headers: { 'X-Goog-Api-Key': env.GOOGLE_PLACES_KEY, 'X-Goog-FieldMask': CAMPI_DETTAGLI },
  }, azione, adesso);
  const x = dati ? indirizzoDa(dati, paese) : null;
  if (x?.altroPaese) return risposta({ indirizzo: null, altroPaese: true });
  return risposta({ indirizzo: x });
}
