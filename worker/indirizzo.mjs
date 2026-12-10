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
// Con Google si entra con una chiave API e non con OAuth, che Google consiglia per i server (verifica, M7): OAuth dal
// Worker vorrebbe un account di servizio con la sua chiave privata e la firma dei gettoni, e più passi per il
// proprietario; al posto della limitazione per indirizzo IP della chiave valgono le protezioni qui sotto.
//
// Acceso solo se tre cose dicono di sì (revisione del 2026-12-10: prima bastavano le due del Worker, e l'endpoint poteva
// restare acceso senza pagine né informativa che ne parlassero): il build fatto con SUGGERIMENTI_INDIRIZZO=1 (la pagina
// che li usa e l'informativa che li dice: worker/generato/contesto.json, `base.suggerimenti`), SUGGERIMENTI_INDIRIZZO =
// "1" nelle variabili del Worker e il segreto GOOGLE_PLACES_KEY. Sul sito di prova (wrangler.prova.toml) la variabile
// c'è; su endero.men no, finché il proprietario non li prova e il consulente non dà l'ok. Spento, risponde
// { spento: true } e la pagina smette di chiedere.
//
//   POST /api/indirizzo  { azione: 'suggerimenti', testo, paese, sessione }
//                         → { suggerimenti: [{ id, testo, principale, secondario }] }   (al più 5)
//   POST /api/indirizzo  { azione: 'dettagli', id, paese, sessione }
//                         → { indirizzo: { via, civico, riga, cap, citta, provincia, paese, numeroPrima } | null }
// Ogni guasto di Google (chiave sbagliata, servizio spento, quota finita, errore, risposta illeggibile, più di 1,8
// secondi) diventa «nessun suggerimento» con stato 200: la pagina resta com'è, senza errori. Dopo un 403 o un 429 Google
// non si chiama per cinque minuti (in questo isolate); un 429 della quota di un giorno chiude quel giorno. Quando per
// oggi non si chiama più (tetto, rete, pausa) la risposta ha `finiti: true` e la pagina smette di chiedere per tutta la
// visita, come con `spento`.
//
// Protezioni (verifica M6, revisione del 2026-12-10): solo POST dallo stesso sito (Origin, o Sec-Fetch-Site), corpo
// piccolo, testo da 3 a 120 caratteri, Paese tra quelli dove si spedisce, sessione UUID v4, id del luogo di forma
// plausibile; e tre conti:
//   1. al minuto, per rete (30 richieste, per suggerimenti e per dettagli), con il limitatore di Cloudflare
//      (LIMITE_INDIRIZZO, [[ratelimits]] in wrangler) e, se manca, uno in memoria;
//   2. al giorno, per rete: 60 suggerimenti e 15 dettagli (un cliente scrive uno o due indirizzi). Senza questo, con il
//      solo limite al minuto, da una rete sola si finivano in pochi minuti le chiamate del giorno di tutti. La rete si
//      conta con un'impronta (HMAC con un segreto del Worker, worker/codici.mjs) che cambia ogni giorno, mai con
//      l'indirizzo in chiaro, nella tabella `indirizzo_reti`. In IPv6 una linea di casa riceve un /56 (256 reti /64) o
//      un /48: al giorno si conta il /56 con il tetto per rete e, in più, il /48 con tre volte quel tetto, così una
//      linea sola non finisce le chiamate di tutti (controllo del 2026-12-10; il limite al minuto resta sul /64);
//   3. al giorno, per tutto il Worker (tabella `indirizzo_conti`): mai più dei tetti messi nella console di Google
//      (passi del proprietario, 6.3–6.6: 300 suggerimenti e 100 dettagli al giorno, per progetto), che stanno sotto la
//      parte gratuita (10.000 al mese per metodo: 322 al giorno, «diviso 31»). Quanta parte tocca a questo Worker lo
//      dicono le sue variabili INDIRIZZO_AL_GIORNO_SUGGERIMENTI e INDIRIZZO_AL_GIORNO_DETTAGLI: la parte gratuita è
//      di tutto l'account di fatturazione e i tetti della console di tutto il progetto, quindi la somma dei Worker
//      accesi (sito di prova e endero.men) resta entro 300 e 100 (wrangler.prova.toml 60 e 20, wrangler.sito.toml 240 e
//      80). Senza variabile vale la parte più piccola. Quando i dettagli di oggi sono finiti si fermano anche i
//      suggerimenti: proporre indirizzi che poi non si possono riempire non serve (revisione del 2026-12-10).
// I conti 2 e 3 non usano la tabella `tentativi` del database, che conta gli accessi al backoffice e le prove dei
// codici sconto; si scrivono insieme, in un giro solo al database (D1 batch), e solo per le chiamate che vanno davvero a
// Google, non a ogni tasto (la pagina aspetta 250 ms dall'ultimo). Una rete oltre il suo tetto non tocca il conto di
// tutti. Senza database, o senza le tabelle (db/indirizzo.sql non lanciato), Google non si chiama.

import contesto from './generato/contesto.json';
import { PAESI_TUTTI, provincia } from '../src/configuratore/ordine.mjs';
import { senzaInvisibili } from '../src/controlli.mjs';
import { reteDi, impronta } from './codici.mjs';

const GOOGLE = 'https://places.googleapis.com/v1';
const TEMPO = 1800;                      // ms: oltre, nessun suggerimento
const PAUSA = 5 * 60 * 1000;             // dopo un 403 o un 429
// al giorno, per tutto il Worker: mai più dei tetti della console di Google; senza variabile, la parte più piccola
const TETTO = { suggerimenti: 300, dettagli: 100 };
const DI_SERIE = { suggerimenti: 60, dettagli: 20 };
const VARIABILE = { suggerimenti: 'INDIRIZZO_AL_GIORNO_SUGGERIMENTI', dettagli: 'INDIRIZZO_AL_GIORNO_DETTAGLI' };
const PER_RETE = { suggerimenti: 60, dettagli: 15 };   // al giorno, per rete (IPv4, o il /56 in IPv6)
const PER_48 = 3;                        // in IPv6, il /48 al giorno: tre volte il tetto per rete
const PER_MINUTO = 30;                   // per rete e per azione, quando manca il limitatore di Cloudflare
const TIENI_CONTI = 400;                 // giorni: i conti di tutto il Worker più vecchi si cancellano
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

// lo stato di questo isolate: Google fermo dopo un 403/429, metodi finiti per oggi, il limite per rete di riserva, il
// giorno in cui si sono tolti i conti vecchi
let fermoFino = 0;
const finiti = new Map();
const finestre = new Map();
let pulitoIl = '';

/** Acceso: il build con i suggerimenti (`base` del contesto), l'interruttore del Worker e la chiave di Google. */
export const suggerimentiAccesi = (env, base = contesto?.base) => !!base?.suggerimenti && String(env?.SUGGERIMENTI_INDIRIZZO || '') === '1' && !!env?.GOOGLE_PLACES_KEY;

/** Il tetto di oggi per un metodo, per questo Worker (le sue variabili, al più il tetto della console). */
export function tettoDi(env, metodo) {
  const v = String(env?.[VARIABILE[metodo]] ?? '').trim();
  return /^\d{1,6}$/.test(v) ? Math.min(Number(v), TETTO[metodo]) : DI_SERIE[metodo];
}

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

/** Un giorno di Google di `quanti` giorni prima. */
const giorniPrima = (adesso, quanti) => giornoDiGoogle(adesso - quanti * 86_400_000);

/** I metodi di oggi finiti: in questo isolate e, per gli altri, nel database (il conto portato al tetto). */
async function chiudiOggi(env, metodi, giorno, perche) {
  for (const m of metodi) {
    if (finiti.get(m) === giorno) continue;
    finiti.set(m, giorno);
    console.warn(`indirizzo: ${m}, niente più chiamate a Google oggi (${perche})`);
  }
  if (perche !== 'tetto' && env.DB) {
    try {
      await env.DB.batch(metodi.map((m) => env.DB.prepare(
        'INSERT INTO indirizzo_conti (giorno, metodo, n) VALUES (?1, ?2, ?3) ON CONFLICT (giorno, metodo) DO UPDATE SET n = MAX(n, ?3)'
      ).bind(giorno, m, tettoDi(env, m))));
    } catch { /* resta il conto in memoria */ }
  }
}

/** Le otto parti di un indirizzo IPv6, di quattro cifre ciascuna; null se non è IPv6 scritto per esteso o con «::». */
function parti6(ip) {
  const x = String(ip || '').trim().toLowerCase().split('%')[0];
  if (!x.includes(':') || x.includes('.') || (x.match(/::/g) || []).length > 1) return null;
  const [testa, coda = ''] = x.split('::');
  const a = testa ? testa.split(':') : [];
  const b = coda ? coda.split(':') : [];
  const tutte = x.includes('::') ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : a;
  if (tutte.length !== 8 || !tutte.every((p) => /^[0-9a-f]{1,4}$/.test(p))) return null;
  return tutte.map((p) => p.padStart(4, '0'));
}

/**
 * Le reti che contano al giorno per chi chiede, ognuna con il suo tetto: in IPv4 l'indirizzo; in IPv6 il /56 (tetto per
 * rete) e il /48 (tre volte). Vuoto se l'indirizzo manca.
 */
export function retiDelGiorno(ip, metodo) {
  const tetto = PER_RETE[metodo];
  const p = parti6(ip);
  if (p) {
    const testa = p.slice(0, 3).join(':');
    return [{ rete: `${testa}:${p[3].slice(0, 2)}00::/56`, tetto }, { rete: `${testa}::/48`, tetto: tetto * PER_48 }];
  }
  const rete = reteDi(ip);
  return rete ? [{ rete, tetto }] : [];
}

/**
 * Conta una chiamata a Google per oggi, per la rete di chi chiede e per tutto il Worker, in un giro solo al database.
 * @returns {Promise<''|'rete'|'finiti'>} '' se si può chiamare; 'rete' se questa rete ha finito le sue di oggi; 'finiti'
 *   se le chiamate di oggi sono finite per tutti (o non si possono contare)
 */
async function contaOggi(env, request, metodo, adesso) {
  const giorno = giornoDiGoogle(adesso);
  if (finiti.get(metodo) === giorno) return 'finiti';
  if (!env.DB) return 'finiti';
  const reti = retiDelGiorno(request.headers.get('CF-Connecting-IP') || '', metodo);
  // (su Cloudflare l'indirizzo c'è sempre: senza, non si sa chi conta, e Google non si chiama)
  if (!reti.length) return 'rete';
  const tetto = tettoDi(env, metodo);
  try {
    const chiavi = await Promise.all(reti.map((r) => impronta(env, `indirizzo:${giorno}:${r.rete}`)));
    const passi = [
      ...chiavi.map((chiave) => env.DB.prepare(
        'INSERT INTO indirizzo_reti (giorno, chiave, metodo, n) VALUES (?1, ?2, ?3, 1) ON CONFLICT (giorno, chiave, metodo) DO UPDATE SET n = n + 1 RETURNING n'
      ).bind(giorno, chiave, metodo)),
      // il conto di tutti cresce solo se ogni rete di chi chiede è dentro il suo tetto e, per i suggerimenti, se i
      // dettagli di oggi non sono finiti
      env.DB.prepare(
        `INSERT INTO indirizzo_conti (giorno, metodo, n) SELECT ?1, ?2, 1
         WHERE ${chiavi.map((_, i) => `(SELECT n FROM indirizzo_reti WHERE giorno = ?1 AND chiave = ?${4 + 2 * i} AND metodo = ?2) <= ?${5 + 2 * i}`).join(' AND ')}
           AND (?2 = 'dettagli' OR NOT EXISTS (SELECT 1 FROM indirizzo_conti WHERE giorno = ?1 AND metodo = 'dettagli' AND n >= ?3))
         ON CONFLICT (giorno, metodo) DO UPDATE SET n = n + 1 RETURNING n`
      ).bind(giorno, metodo, tettoDi(env, 'dettagli'), ...chiavi.flatMap((chiave, i) => [chiave, reti[i].tetto])),
    ];
    // una volta al giorno (per isolate) via i conti vecchi: quelli per rete valgono solo oggi
    if (pulitoIl !== giorno) {
      passi.push(env.DB.prepare('DELETE FROM indirizzo_reti WHERE giorno < ?1').bind(giorno));
      passi.push(env.DB.prepare('DELETE FROM indirizzo_conti WHERE giorno < ?1').bind(giorniPrima(adesso, TIENI_CONTI)));
    }
    const esiti = await env.DB.batch(passi);
    pulitoIl = giorno;
    const nReti = reti.map((_, i) => Number(esiti[i]?.results?.[0]?.n || 0));
    const nTutti = esiti[reti.length]?.results?.[0]?.n;
    const oltre = reti.findIndex((r, i) => nReti[i] > r.tetto);
    if (oltre >= 0) {
      if (nReti[oltre] === reti[oltre].tetto + 1) console.warn(`indirizzo: ${metodo}, una rete ha finito le sue ${reti[oltre].tetto} chiamate di oggi`);
      return 'rete';
    }
    if (nTutti === undefined || nTutti === null) {
      // (la rete è dentro, quindi sono i dettagli a essere finiti: si fermano anche i suggerimenti)
      await chiudiOggi(env, ['suggerimenti'], giorno, 'tetto');
      return 'finiti';
    }
    if (Number(nTutti) > tetto) {
      await chiudiOggi(env, metodo === 'dettagli' ? ['dettagli', 'suggerimenti'] : [metodo], giorno, 'tetto');
      return 'finiti';
    }
    return '';
  } catch (errore) {
    // senza le tabelle (db/indirizzo.sql non lanciato) Google non si chiama
    console.error('indirizzo: contatore non disponibile', String(errore?.message || errore).slice(0, 200));
    return 'finiti';
  }
}

/** Chiama Google; la risposta letta, o null con un guasto qualsiasi (nei registri solo stato e motivo, mai il testo). */
async function chiedi(env, url, opzioni, metodo, adesso) {
  let r;
  try {
    r = await fetch(url, { ...opzioni, signal: AbortSignal.timeout(TEMPO) });
  } catch (errore) {
    console.warn(`indirizzo: ${metodo}, Google non ha risposto (${errore?.name === 'TimeoutError' || errore?.name === 'AbortError' ? 'tempo scaduto' : 'rete'})`);
    return null;
  }
  if (!r.ok) {
    let motivo = '';
    let delGiorno = false;
    try {
      const e = (await r.json())?.error;
      const dettagli = Array.isArray(e?.details) ? e.details : [];
      motivo = [e?.status, ...dettagli.map((d) => d?.reason)].filter((x) => typeof x === 'string' && /^[A-Z_]{2,60}$/.test(x)).join(' ');
      // (con la quota finita, quale quota: per trovarla nella console di Google)
      const quota = dettagli.flatMap((d) => [d?.metadata?.quota_metric, d?.metadata?.quota_limit]).filter((x) => typeof x === 'string' && /^[\w./-]{1,120}$/.test(x));
      if (quota.length) motivo += ` (${quota.join(' ')})`;
      delGiorno = quota.some((x) => /per.?day|daily/i.test(x));
    } catch { /* corpo illeggibile */ }
    if (r.status === 403 || r.status === 429) fermoFino = adesso + PAUSA;
    console.warn(`indirizzo: ${metodo}, Google ha risposto ${r.status}${motivo ? ` ${motivo}` : ''}`);
    // la quota di un giorno finita in Google: quel giorno è chiuso per tutti (finiti i dettagli, anche i suggerimenti)
    if (r.status === 429 && delGiorno) await chiudiOggi(env, metodo === 'dettagli' ? ['dettagli', 'suggerimenti'] : [metodo], giornoDiGoogle(adesso), 'quota di Google');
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
    if (adesso < fermoFino) return risposta({ ...NESSUNO, finiti: true });
    const conto = await contaOggi(env, request, azione, adesso);
    if (conto) return risposta({ ...NESSUNO, finiti: true });
    const dati = await chiedi(env, `${GOOGLE}/places:autocomplete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': env.GOOGLE_PLACES_KEY, 'X-Goog-FieldMask': CAMPI_SUGGERIMENTI },
      body: JSON.stringify({ input: testo, includedRegionCodes: [regione], regionCode: regione, languageCode: 'it', includedPrimaryTypes: TIPI, sessionToken: sessione }),
    }, azione, adesso);
    // (Google fermato da un 403 o da un 429: la pagina smette di chiedere)
    if (!dati && adesso < fermoFino) return risposta({ ...NESSUNO, finiti: true });
    return risposta({ suggerimenti: dati ? suggerimentiDa(dati) : [] });
  }

  const id = typeof corpo.id === 'string' ? corpo.id.trim() : '';
  if (!ID_LUOGO.test(id)) return risposta({ errore: 'non_valido' }, 400);
  if (await troppe(env, request, azione, adesso)) return risposta({ indirizzo: null, troppe: true }, 429);
  if (adesso < fermoFino) return risposta({ indirizzo: null, finiti: true });
  const conto = await contaOggi(env, request, azione, adesso);
  if (conto) return risposta({ indirizzo: null, finiti: true });
  const q = new URLSearchParams({ languageCode: 'it', regionCode: regione, sessionToken: sessione });
  const dati = await chiedi(env, `${GOOGLE}/places/${encodeURIComponent(id)}?${q}`, {
    method: 'GET',
    headers: { 'X-Goog-Api-Key': env.GOOGLE_PLACES_KEY, 'X-Goog-FieldMask': CAMPI_DETTAGLI },
  }, azione, adesso);
  if (!dati && adesso < fermoFino) return risposta({ indirizzo: null, finiti: true });
  const x = dati ? indirizzoDa(dati, paese) : null;
  if (x?.altroPaese) return risposta({ indirizzo: null, altroPaese: true });
  return risposta({ indirizzo: x });
}
