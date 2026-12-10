// Controlla i suggerimenti di indirizzo del Worker (worker/indirizzo.mjs, POST /api/indirizzo) con un Google finto:
// nessuna chiamata vera, nessuna chiave vera. Risposte buone (Italia e altri Paesi dell'Unione), via senza civico,
// Paese diverso da quello scelto, ogni errore di Google (tabella del §6 delle note tecniche), tempo scaduto, richieste
// da un altro sito, testo troppo corto o lungo, sessione che non è un UUID v4, limite per rete, contatore giornaliero,
// interruttore spento e chiave assente, niente testo del cliente nei registri, niente intestazioni del cliente a Google,
// solo i campi «Essentials» nel dettaglio. In più: la strada c'è nei due Worker (worker/index.js e worker/anteprima.js)
// ed è spenta senza variabile e segreto, e senza il build con i suggerimenti (worker/generato/contesto.json, qui
// sostituito: acceso o spento). Dalla revisione del 2026-12-10: tetto al giorno per rete, dettagli finiti che fermano
// anche i suggerimenti, quota di un giorno di Google che chiude il giorno, tetti per Worker dalle variabili; e le
// coppie CAP–città–provincia vere e sbagliate dell'avviso sul CAP (src/controlli.mjs, public/dati/cap-it.json).
//
//   node tools/prova-indirizzo.mjs
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync, copyFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const RADICE = join(dirname(fileURLToPath(import.meta.url)), '..');
let passati = 0;
const falliti = [];
const controlla = (nome, vero, dettaglio = '') => {
  if (vero) passati++; else falliti.push(nome + (dettaglio ? ` (${dettaglio})` : ''));
  console.log(`${vero ? '  ok ' : '  NO '} ${nome}${!vero && dettaglio ? ' → ' + dettaglio : ''}`);
};

const cartella = mkdtempSync(join(tmpdir(), 'prova-indirizzo-'));
// il contesto del build (worker/generato/contesto.json, scritto da build/costruisci.mjs): quello vero se c'è, con
// `base.suggerimenti` acceso o spento a scelta della prova
const CONTESTO = join(RADICE, 'worker/generato/contesto.json');
const contestoVero = existsSync(CONTESTO) ? JSON.parse(readFileSync(CONTESTO, 'utf8')) : {};
const contesto = (acceso) => ({ name: 'contesto', setup(b) {
  b.onResolve({ filter: /generato\/contesto\.json$/ }, () => ({ path: 'contesto.json', namespace: 'contesto' }));
  b.onLoad({ filter: /.*/, namespace: 'contesto' }, () => ({ contents: JSON.stringify({ ...contestoVero, base: { ...(contestoVero.base || {}), suggerimenti: acceso } }), loader: 'json' }));
} });
const uscita = join(cartella, 'indirizzo.mjs');
const uscitaSpenta = join(cartella, 'indirizzo-spento.mjs');
await build({ entryPoints: [join(RADICE, 'worker/indirizzo.mjs')], bundle: true, format: 'esm', platform: 'neutral', outfile: uscita, logLevel: 'silent', plugins: [contesto(true)] });
await build({ entryPoints: [join(RADICE, 'worker/indirizzo.mjs')], bundle: true, format: 'esm', platform: 'neutral', outfile: uscitaSpenta, logLevel: 'silent', plugins: [contesto(false)] });
// ogni gruppo di prove con un modulo nuovo: lo stato in memoria (Google fermo, conto finito, limite per rete) riparte
let copie = 0;
async function modulo({ spento = false } = {}) {
  const f = join(cartella, `indirizzo-${++copie}.mjs`);
  copyFileSync(spento ? uscitaSpenta : uscita, f);
  return import(pathToFileURL(f).href);
}

// un database come D1, con lo schema del sito
// (con `batch` come D1: tutti i passi in una transazione, ognuno con i suoi risultati; `scritture` conta i giri)
function nuovoDb({ senzaTabella = false, soloConti = false } = {}) {
  const db = new DatabaseSync(':memory:');
  if (soloConti) db.exec(readFileSync(join(RADICE, 'db/indirizzo.sql'), 'utf8').replace(/CREATE TABLE IF NOT EXISTS indirizzo_reti[\s\S]*?\);/, ''));
  else if (!senzaTabella) db.exec(readFileSync(join(RADICE, 'db/indirizzo.sql'), 'utf8'));
  const giri = { n: 0 };
  const d1 = {
    prepare: (sql) => {
      let valori = [];
      const s = () => db.prepare(sql);
      const passo = {
        bind: (...v) => { valori = v; return passo; },
        run: async () => ({ meta: { changes: Number(s().run(...valori).changes) } }),
        first: async () => s().get(...valori) ?? null,
        all: async () => ({ results: s().all(...valori) }),
        tutti: () => ({ results: s().all(...valori) }),
      };
      return passo;
    },
    batch: async (passi) => {
      giri.n++;
      db.exec('BEGIN');
      try {
        const fuori = passi.map((p) => p.tutti());
        db.exec('COMMIT');
        return fuori;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
  return { db, d1, giri };
}

// ------------------------------------------------------------------ Google finto e registri
const fetchVero = globalThis.fetch;
let chiamate = [];
let risposte = [];          // una funzione per chiamata, in ordine; finite, l'ultima si ripete
function googleFinto(...lista) { risposte = lista; chiamate = []; }
globalThis.fetch = async (url, opzioni = {}) => {
  const u = String(url);
  if (!u.startsWith('https://places.googleapis.com/')) throw new Error(`chiamata inattesa a ${u}`);
  const intestazioni = Object.fromEntries(new Headers(opzioni.headers || {}).entries());
  chiamate.push({ url: u, metodo: opzioni.method || 'GET', intestazioni, corpo: opzioni.body ? JSON.parse(opzioni.body) : null, segnale: opzioni.signal });
  const f = risposte[Math.min(chiamate.length - 1, risposte.length - 1)];
  return f ? f(opzioni) : new Response('{}', { status: 200 });
};
const json = (dati, status = 200) => () => new Response(JSON.stringify(dati), { status, headers: { 'Content-Type': 'application/json' } });
const erroreGoogle = (status, codice, motivo, metadata) => json({ error: { code: status, message: 'messaggio di Google', status: codice, details: motivo ? [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: motivo, domain: 'googleapis.com', ...(metadata ? { metadata } : {}) }] : [] } }, status);

const registro = [];
for (const livello of ['log', 'info', 'warn', 'error', 'debug']) {
  const vero = console[livello].bind(console);
  console[livello] = (...a) => {
    const riga = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ');
    // le righe della prova stessa cominciano con «  ok » o «  NO »
    if (!/^ {2}(ok|NO) /.test(riga) && !/^[A-ZÈ]/.test(riga) && !/^\n?\d+ controlli/.test(riga)) registro.push(riga);
    vero(...a);
  };
}

// ------------------------------------------------------------------ richieste
const SITO = 'https://endero-prova.example.workers.dev';
const SESSIONE = '3f2b8c1e-9a4d-4e6f-8b2a-1c3d5e7f9a0b';
// il testo del cliente: non deve mai finire nei registri
const SEGRETO = 'Via Toledo 256 interno Zanzibar';
const ENV = (db, extra = {}) => ({ SUGGERIMENTI_INDIRIZZO: '1', GOOGLE_PLACES_KEY: 'chiave-finta-di-prova', DB: db, ...extra });
function domanda(corpo, { origine = SITO, ip = '198.51.100.7', metodo = 'POST', intestazioni = {}, grezzo = null } = {}) {
  const h = { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 (cliente)', Cookie: 'sessione=del-cliente', 'CF-Connecting-IP': ip, 'X-Forwarded-For': ip, 'Accept-Language': 'it-IT', ...intestazioni };
  if (origine) h.Origin = origine;
  return new Request(`${SITO}/api/indirizzo`, { method: metodo, headers: h, body: metodo === 'POST' ? (grezzo ?? JSON.stringify(corpo)) : undefined });
}
const sugg = (testo, extra = {}) => ({ azione: 'suggerimenti', testo, paese: 'IT', sessione: SESSIONE, ...extra });
const dett = (id, extra = {}) => ({ azione: 'dettagli', id, paese: 'IT', sessione: SESSIONE, ...extra });
const leggi = async (r) => ({ status: r.status, corpo: await r.json().catch(() => null) });

const ID = 'ChIJ5x0aGQ0IOxMRVd2t2e6kXyA';
const predizione = (n) => ({ placePrediction: { placeId: `${ID}${n}`, text: { text: `Via Toledo ${n}, Napoli, NA, Italia` }, structuredFormat: { mainText: { text: `Via Toledo ${n}` }, secondaryText: { text: 'Napoli, NA, Italia' } } } });
const luogoNapoli = (conCivico = true) => ({
  addressComponents: [
    ...(conCivico ? [{ longText: '256', shortText: '256', types: ['street_number'] }] : []),
    { longText: 'Via Toledo', shortText: 'Via Toledo', types: ['route'] },
    { longText: 'Napoli', shortText: 'Napoli', types: ['locality', 'political'] },
    { longText: 'Napoli', shortText: 'Napoli', types: ['administrative_area_level_3', 'political'] },
    { longText: 'Città Metropolitana di Napoli', shortText: 'NA', types: ['administrative_area_level_2', 'political'] },
    { longText: 'Campania', shortText: 'Campania', types: ['administrative_area_level_1', 'political'] },
    { longText: 'Italia', shortText: 'IT', types: ['country', 'political'] },
    { longText: '80134', shortText: '80134', types: ['postal_code'] },
  ],
  postalAddress: { regionCode: 'IT', languageCode: 'it', postalCode: '80134', administrativeArea: 'NA', locality: 'Napoli', addressLines: ['Via Toledo, 256'] },
});

console.log('Spento');
{
  const M = await modulo();
  const { d1 } = nuovoDb();
  for (const [nome, env] of [['senza variabile né chiave', { DB: d1 }], ['variabile senza chiave', { DB: d1, SUGGERIMENTI_INDIRIZZO: '1' }], ['chiave senza variabile', { DB: d1, GOOGLE_PLACES_KEY: 'x' }], ['variabile diversa da «1»', { DB: d1, SUGGERIMENTI_INDIRIZZO: 'si', GOOGLE_PLACES_KEY: 'x' }]]) {
    googleFinto(json({ suggestions: [predizione(1)] }));
    const r = await leggi(await M.indirizzo(domanda(sugg(SEGRETO)), env));
    controlla(`${nome}: risponde «spento», nessun suggerimento, Google non si chiama`, r.status === 200 && r.corpo?.spento === true && Array.isArray(r.corpo.suggerimenti) && !r.corpo.suggerimenti.length && chiamate.length === 0, JSON.stringify(r));
  }
}

console.log('Suggerimenti in Italia e nell\'Unione');
{
  const M = await modulo();
  const { db, d1 } = nuovoDb();
  googleFinto(json({ suggestions: [1, 2, 3, 4, 5, 6, 7].map(predizione) }));
  const r = await leggi(await M.indirizzo(domanda({ ...sugg(SEGRETO), nome: 'Mario Rossi', email: 'mario@esempio.it', telefono: '3330000001' }), ENV(d1)));
  controlla('Italia: al più 5 suggerimenti, con id, testo, parte principale e secondaria', r.status === 200 && r.corpo.suggerimenti.length === 5 && r.corpo.suggerimenti[0].id === `${ID}1` && r.corpo.suggerimenti[0].principale === 'Via Toledo 1' && r.corpo.suggerimenti[0].secondario === 'Napoli, NA, Italia', JSON.stringify(r.corpo));
  const c = chiamate[0];
  controlla('a Google: POST su places:autocomplete', chiamate.length === 1 && c.url === 'https://places.googleapis.com/v1/places:autocomplete' && c.metodo === 'POST', c?.url);
  controlla('a Google solo le intestazioni nostre (niente Cookie, User-Agent, IP, lingua del browser)', JSON.stringify(Object.keys(c.intestazioni).sort()) === JSON.stringify(['content-type', 'x-goog-api-key', 'x-goog-fieldmask']), Object.keys(c.intestazioni).join());
  controlla('a Google solo testo, Paese, lingua, tipi e sessione (niente nome, email, telefono)', JSON.stringify(Object.keys(c.corpo).sort()) === JSON.stringify(['includedPrimaryTypes', 'includedRegionCodes', 'input', 'languageCode', 'regionCode', 'sessionToken']) && !JSON.stringify(c.corpo).includes('Mario') && !JSON.stringify(c.corpo).includes('esempio.it'), JSON.stringify(c.corpo));
  controlla('Paese scelto solo, in minuscolo (CLDR), lingua «it», tipi di indirizzo', JSON.stringify(c.corpo.includedRegionCodes) === '["it"]' && c.corpo.regionCode === 'it' && c.corpo.languageCode === 'it' && JSON.stringify(c.corpo.includedPrimaryTypes) === JSON.stringify(['street_address', 'premise', 'subpremise', 'route']) && c.corpo.sessionToken === SESSIONE && c.corpo.input === SEGRETO);
  controlla('la chiamata ha un tempo massimo (segnale di interruzione)', c.segnale && typeof c.segnale.aborted === 'boolean');
  controlla('il contatore di oggi conta la chiamata', db.prepare('SELECT metodo, n FROM indirizzo_conti').all().map((x) => `${x.metodo}=${x.n}`).join() === 'suggerimenti=1');
  googleFinto(json({ suggestions: [{ placePrediction: { placeId: 'ChIJu46S-ZZhLxMROG5lkwZ3D7k', text: { text: 'Hauptstraße 12, Berlin, Deutschland' }, structuredFormat: { mainText: { text: 'Hauptstraße 12' }, secondaryText: { text: 'Berlin, Deutschland' } } } }] }));
  const de = await leggi(await M.indirizzo(domanda(sugg('Hauptstraße 12', { paese: 'de' })), ENV(d1)));
  controlla('Germania: Paese «de» a Google, il suggerimento torna', de.status === 200 && de.corpo.suggerimenti.length === 1 && JSON.stringify(chiamate[0].corpo.includedRegionCodes) === '["de"]' && chiamate[0].corpo.regionCode === 'de', JSON.stringify(de));
  googleFinto(json({ suggestions: [{ queryPrediction: { text: { text: 'qualcosa' } } }, { placePrediction: { placeId: 'x', text: { text: 'id troppo corto' } } }] }));
  const strani = await leggi(await M.indirizzo(domanda(sugg('Via Roma')), ENV(d1)));
  controlla('suggerimenti senza un id plausibile o senza testo: scartati', strani.corpo.suggerimenti.length === 0);
}

console.log('Dettaglio');
{
  const M = await modulo();
  const { db, d1 } = nuovoDb();
  googleFinto(json(luogoNapoli()));
  const r = await leggi(await M.indirizzo(domanda(dett(ID)), ENV(d1)));
  const c = chiamate[0];
  controlla('Italia: via e civico, CAP, città, sigla della provincia, Paese', r.status === 200 && JSON.stringify(r.corpo.indirizzo) === JSON.stringify({ via: 'Via Toledo', civico: '256', riga: 'Via Toledo, 256', cap: '80134', citta: 'Napoli', provincia: 'NA', paese: 'IT', numeroPrima: false }), JSON.stringify(r.corpo));
  controlla('a Google: GET places/{id} con lingua, regione e la stessa sessione', c.metodo === 'GET' && c.url.startsWith(`https://places.googleapis.com/v1/places/${ID}?`) && new URL(c.url).searchParams.get('sessionToken') === SESSIONE && new URL(c.url).searchParams.get('languageCode') === 'it' && new URL(c.url).searchParams.get('regionCode') === 'it', c.url);
  controlla('campi chiesti: solo addressComponents e postalAddress (Essentials, niente displayName né altri campi Pro)', c.intestazioni['x-goog-fieldmask'] === 'addressComponents,postalAddress', c.intestazioni['x-goog-fieldmask']);
  controlla('dettaglio: a Google solo chiave e campi (niente intestazioni del cliente)', JSON.stringify(Object.keys(c.intestazioni).sort()) === JSON.stringify(['x-goog-api-key', 'x-goog-fieldmask']), Object.keys(c.intestazioni).join());
  controlla('il contatore dei dettagli è a parte', db.prepare("SELECT n FROM indirizzo_conti WHERE metodo = 'dettagli'").get()?.n === 1);

  googleFinto(json(luogoNapoli(false)));
  const senza = await leggi(await M.indirizzo(domanda(dett(ID)), ENV(d1)));
  controlla('via senza civico: civico vuoto, la riga è la sola via', senza.corpo.indirizzo?.civico === '' && senza.corpo.indirizzo?.riga === 'Via Toledo' && senza.corpo.indirizzo?.cap === '80134', JSON.stringify(senza.corpo));

  googleFinto(json({ addressComponents: [{ longText: '12', types: ['street_number'] }, { longText: 'Rue de Rivoli', types: ['route'] }, { longText: 'Paris', types: ['locality'] }, { longText: '75001', types: ['postal_code'] }, { longText: 'France', shortText: 'FR', types: ['country'] }] }));
  const fr = await leggi(await M.indirizzo(domanda(dett(ID, { paese: 'FR' })), ENV(d1)));
  controlla('Francia: «12 Rue de Rivoli», nessuna provincia', fr.corpo.indirizzo?.riga === '12 Rue de Rivoli' && fr.corpo.indirizzo?.numeroPrima === true && fr.corpo.indirizzo?.provincia === '' && fr.corpo.indirizzo?.citta === 'Paris', JSON.stringify(fr.corpo));

  googleFinto(json({ addressComponents: [{ longText: '12', types: ['street_number'] }, { longText: 'Hauptstraße', types: ['route'] }, { longText: 'Berlin', types: ['locality'] }, { longText: '10115', types: ['postal_code'] }, { longText: 'Deutschland', shortText: 'DE', types: ['country'] }] }));
  const de = await leggi(await M.indirizzo(domanda(dett(ID, { paese: 'DE' })), ENV(d1)));
  controlla('Germania: «Hauptstraße 12»', de.corpo.indirizzo?.riga === 'Hauptstraße 12' && de.corpo.indirizzo?.cap === '10115', JSON.stringify(de.corpo));

  googleFinto(json(luogoNapoli()));
  const altro = await leggi(await M.indirizzo(domanda(dett(ID, { paese: 'FR' })), ENV(d1)));
  controlla('Paese della risposta diverso da quello scelto: nessun indirizzo', altro.status === 200 && altro.corpo.indirizzo === null && altro.corpo.altroPaese === true, JSON.stringify(altro.corpo));

  googleFinto(json({ addressComponents: [{ longText: 'Italia', shortText: 'IT', types: ['country'] }] }));
  const vuoto = await leggi(await M.indirizzo(domanda(dett(ID)), ENV(d1)));
  controlla('luogo senza via né CAP: nessun indirizzo', vuoto.corpo.indirizzo === null, JSON.stringify(vuoto.corpo));
}

console.log('Errori di Google: nessun suggerimento, la pagina resta normale');
{
  const casi = [
    ['400 INVALID_ARGUMENT API_KEY_INVALID (chiave sbagliata)', erroreGoogle(400, 'INVALID_ARGUMENT', 'API_KEY_INVALID'), false],
    ['400 INVALID_ARGUMENT (sessione o parametro)', erroreGoogle(400, 'INVALID_ARGUMENT'), false],
    ['403 PERMISSION_DENIED ACCESS_DENIED (chiave assente)', erroreGoogle(403, 'PERMISSION_DENIED', 'ACCESS_DENIED'), true],
    ['403 PERMISSION_DENIED SERVICE_DISABLED', erroreGoogle(403, 'PERMISSION_DENIED', 'SERVICE_DISABLED'), true],
    ['403 PERMISSION_DENIED BILLING_DISABLED', erroreGoogle(403, 'PERMISSION_DENIED', 'BILLING_DISABLED'), true],
    ['403 PERMISSION_DENIED API_KEY_SERVICE_BLOCKED', erroreGoogle(403, 'PERMISSION_DENIED', 'API_KEY_SERVICE_BLOCKED'), true],
    ['429 RESOURCE_EXHAUSTED RATE_LIMIT_EXCEEDED (quota al minuto)', erroreGoogle(429, 'RESOURCE_EXHAUSTED', 'RATE_LIMIT_EXCEEDED', { quota_metric: 'places.googleapis.com/autocomplete_requests', quota_limit: 'AutocompleteRequestsPerMinutePerProject' }), true],
    ['500 INTERNAL', erroreGoogle(500, 'INTERNAL'), false],
    ['503 UNAVAILABLE', erroreGoogle(503, 'UNAVAILABLE'), false],
    ['200 con un corpo che non è JSON', () => new Response('<html>non json</html>', { status: 200 }), false],
    ['500 con un corpo che non è JSON', () => new Response('guasto', { status: 500 }), false],
    ['rete caduta', () => Promise.reject(new TypeError('fetch failed')), false],
  ];
  for (const [nome, risposta, pausa] of casi) {
    for (const azione of ['suggerimenti', 'dettagli']) {
      const M = await modulo();
      const { d1 } = nuovoDb();
      const t0 = Date.parse('2026-12-10T12:00:00Z');
      googleFinto(risposta, json(azione === 'suggerimenti' ? { suggestions: [predizione(1)] } : luogoNapoli()));
      const corpo = azione === 'suggerimenti' ? sugg(SEGRETO) : dett(ID);
      const r = await leggi(await M.indirizzo(domanda(corpo), ENV(d1), { adesso: t0 }));
      const vuota = azione === 'suggerimenti' ? Array.isArray(r.corpo?.suggerimenti) && !r.corpo.suggerimenti.length : r.corpo?.indirizzo === null;
      const ultimo = registro.at(-1) || '';
      controlla(`${nome}, ${azione}: 200 e risposta vuota; nel registro lo stato`, r.status === 200 && vuota && /indirizzo: /.test(ultimo), `${r.status} ${JSON.stringify(r.corpo)} | ${ultimo}`);
      const dopo = await leggi(await M.indirizzo(domanda(corpo), ENV(d1), { adesso: t0 + 60_000 }));
      if (pausa) {
        controlla(`${nome}, ${azione}: per cinque minuti Google non si chiama più, e la risposta dice «finiti» (la pagina smette di chiedere)`, chiamate.length === 1 && r.corpo?.finiti === true && dopo.corpo?.finiti === true && (azione === 'suggerimenti' ? dopo.corpo.suggerimenti.length === 0 : dopo.corpo.indirizzo === null), `${JSON.stringify(r.corpo)} ${JSON.stringify(dopo.corpo)}`);
        const ripresa = await leggi(await M.indirizzo(domanda(corpo), ENV(d1), { adesso: t0 + 5 * 60_000 + 1000 }));
        controlla(`${nome}, ${azione}: dopo cinque minuti si riprova`, chiamate.length === 2 && (azione === 'suggerimenti' ? ripresa.corpo.suggerimenti.length === 1 : !!ripresa.corpo.indirizzo), JSON.stringify(ripresa.corpo));
      } else {
        controlla(`${nome}, ${azione}: alla richiesta dopo Google si richiama`, chiamate.length === 2 && (azione === 'suggerimenti' ? dopo.corpo.suggerimenti.length === 1 : !!dopo.corpo.indirizzo), JSON.stringify(dopo.corpo));
      }
    }
  }
  const conQuota = registro.find((x) => x.includes('AutocompleteRequestsPerMinutePerProject'));
  controlla('con la quota finita il registro dice quale quota', !!conQuota, registro.filter((x) => x.includes('429')).join(' | '));
  {
    // il tempo massimo vero: Google che non risponde mai
    const M = await modulo();
    const { d1 } = nuovoDb();
    googleFinto((opzioni) => new Promise((_, no) => opzioni.signal.addEventListener('abort', () => no(opzioni.signal.reason))));
    const t = performance.now();
    // (in Node il timer di AbortSignal.timeout non tiene viva la prova: un timer qualsiasi sì)
    const vivo = setTimeout(() => {}, 5000);
    const r = await leggi(await M.indirizzo(domanda(sugg(SEGRETO)), ENV(d1)));
    clearTimeout(vivo);
    const ms = performance.now() - t;
    controlla(`Google che non risponde: nessun suggerimento dopo 1,5–2 s (${Math.round(ms)} ms)`, r.status === 200 && r.corpo.suggerimenti.length === 0 && ms >= 1400 && ms < 2600 && /tempo scaduto/.test(registro.at(-1)), registro.at(-1));
  }
}

console.log('Richieste non buone');
{
  const M = await modulo();
  const { d1 } = nuovoDb();
  googleFinto(json({ suggestions: [predizione(1)] }));
  const prova = async (nome, req, atteso) => {
    const prima = chiamate.length;
    const r = await M.indirizzo(req, ENV(d1));
    controlla(`${nome}: ${atteso}, Google non si chiama`, r.status === atteso && chiamate.length === prima, `${r.status}`);
  };
  await prova('da un altro sito (Origin)', domanda(sugg('Via Roma'), { origine: 'https://altro-sito.example' }), 403);
  await prova('senza Origin e con Sec-Fetch-Site cross-site', domanda(sugg('Via Roma'), { origine: null, intestazioni: { 'Sec-Fetch-Site': 'cross-site' } }), 403);
  await prova('senza Origin e senza Sec-Fetch-Site', domanda(sugg('Via Roma'), { origine: null }), 403);
  await prova('GET', domanda(null, { metodo: 'GET' }), 405);
  await prova('testo di 2 caratteri', domanda(sugg('Vi')), 400);
  await prova('testo di 2 caratteri con spazi intorno', domanda(sugg('   Vi   ')), 400);
  await prova('testo di 121 caratteri', domanda(sugg('a'.repeat(121))), 400);
  await prova('testo che non è una stringa', domanda(sugg(['Via Roma'])), 400);
  await prova('Paese dove non si spedisce (Svizzera)', domanda(sugg('Via Roma', { paese: 'CH' })), 400);
  await prova('Paese mancante', domanda(sugg('Via Roma', { paese: '' })), 400);
  await prova('sessione che non è un UUID', domanda(sugg('Via Roma', { sessione: 'abc' })), 400);
  await prova('sessione UUID v1', domanda(sugg('Via Roma', { sessione: 'a8098c1a-f86e-11da-bd1a-00112444be1e' })), 400);
  await prova('azione sconosciuta', domanda(sugg('Via Roma', { azione: 'cerca' })), 400);
  await prova('id del luogo con caratteri strani', domanda(dett('ChIJ../../places:autocomplete')), 400);
  await prova('id del luogo troppo corto', domanda(dett('abc')), 400);
  await prova('corpo che non è JSON', domanda(null, { grezzo: 'testo=Via Roma' }), 400);
  await prova('corpo troppo grande', domanda(null, { grezzo: JSON.stringify({ ...sugg('Via Roma'), riempi: 'x'.repeat(2000) }) }), 413);
  const ok3 = await leggi(await M.indirizzo(domanda(sugg('Via')), ENV(d1)));
  const ok120 = await leggi(await M.indirizzo(domanda(sugg('a'.repeat(120))), ENV(d1)));
  controlla('3 e 120 caratteri vanno bene', ok3.status === 200 && ok120.status === 200);
  const stesso = await leggi(await M.indirizzo(domanda(sugg('Via Roma'), { origine: null, intestazioni: { 'Sec-Fetch-Site': 'same-origin' } }), ENV(d1)));
  controlla('senza Origin ma con Sec-Fetch-Site same-origin: va bene', stesso.status === 200 && stesso.corpo.suggerimenti.length === 1);
}

console.log('Limite per rete');
{
  const M = await modulo();
  const { d1 } = nuovoDb();
  googleFinto(json({ suggestions: [predizione(1)] }));
  const t0 = Date.parse('2026-12-10T12:00:00Z');
  const stati = [];
  for (let i = 0; i < 31; i++) stati.push((await M.indirizzo(domanda(sugg('Via Roma'), { ip: '198.51.100.20' }), ENV(d1), { adesso: t0 + i })).status);
  controlla('senza il limitatore di Cloudflare: 30 al minuto dalla stessa rete, la 31ª no (429)', stati.slice(0, 30).every((s) => s === 200) && stati[30] === 429 && chiamate.length === 30, stati.join());
  const altra = await M.indirizzo(domanda(sugg('Via Roma'), { ip: '198.51.100.21' }), ENV(d1), { adesso: t0 + 40 });
  controlla('un\'altra rete passa', altra.status === 200);
  const v6 = [];
  for (let i = 0; i < 31; i++) v6.push((await M.indirizzo(domanda(sugg('Via Roma'), { ip: `2001:db8:1:2::${i + 1}` }), ENV(d1), { adesso: t0 + i })).status);
  controlla('IPv6: la stessa rete /64 conta insieme', v6[29] === 200 && v6[30] === 429, v6.join());
  const dopo = await M.indirizzo(domanda(sugg('Via Roma'), { ip: '198.51.100.20' }), ENV(d1), { adesso: t0 + 61_000 });
  controlla('dopo un minuto la stessa rete riparte', dopo.status === 200);
  const d = await M.indirizzo(domanda(dett(ID), { ip: '198.51.100.20' }), ENV(d1), { adesso: t0 + 100 });
  controlla('i dettagli hanno un conto a parte', d.status === 200);
  // con il limitatore di Cloudflare
  const chiavi = [];
  const limitatore = { limit: async ({ key }) => { chiavi.push(key); return { success: chiavi.length <= 2 }; } };
  const a = await M.indirizzo(domanda(sugg('Via Roma'), { ip: '203.0.113.9' }), ENV(d1, { LIMITE_INDIRIZZO: limitatore }));
  await M.indirizzo(domanda(sugg('Via Roma'), { ip: '203.0.113.9' }), ENV(d1, { LIMITE_INDIRIZZO: limitatore }));
  const c = await M.indirizzo(domanda(sugg('Via Roma'), { ip: '203.0.113.9' }), ENV(d1, { LIMITE_INDIRIZZO: limitatore }));
  controlla('con il limitatore di Cloudflare: decide lui (429 quando dice no), la chiave è azione e rete', a.status === 200 && c.status === 429 && chiavi[0] === 'suggerimenti:203.0.113.9', `${a.status} ${c.status} ${chiavi[0]}`);
  const rotto = { limit: async () => { throw new Error('non disponibile'); } };
  const r = await M.indirizzo(domanda(sugg('Via Roma'), { ip: '203.0.113.10' }), ENV(d1, { LIMITE_INDIRIZZO: rotto }));
  controlla('limitatore che non risponde: vale quello in memoria', r.status === 200);
  const limiteSql = readFileSync(join(RADICE, 'worker/indirizzo.mjs'), 'utf8');
  controlla('il limite per rete non usa la tabella `tentativi` (quella del backoffice e dei codici)', !/tentativi/.test(limiteSql.replace(/^\s*\/\/.*$/gm, '')));
}

console.log('Contatore giornaliero');
{
  const M = await modulo();
  const { db, d1 } = nuovoDb();
  const t0 = Date.parse('2026-12-10T12:00:00Z');   // nel Pacifico è il 10 dicembre, le 4 di mattina
  // senza variabili vale la parte più piccola: 60 suggerimenti e 20 dettagli al giorno
  db.prepare("INSERT INTO indirizzo_conti (giorno, metodo, n) VALUES ('2026-12-10', 'suggerimenti', 59)").run();
  googleFinto(json({ suggestions: [predizione(1)] }));
  const a = await leggi(await M.indirizzo(domanda(sugg('Via Roma'), { ip: '192.0.2.1' }), ENV(d1), { adesso: t0 }));
  const b = await leggi(await M.indirizzo(domanda(sugg('Via Roma'), { ip: '192.0.2.2' }), ENV(d1), { adesso: t0 }));
  const c = await leggi(await M.indirizzo(domanda(sugg('Via Roma'), { ip: '192.0.2.3' }), ENV(d1), { adesso: t0 }));
  controlla('senza variabili: la 60ª chiamata del giorno va a Google, la 61ª no (risposta vuota con «finiti», 200)', a.corpo.suggerimenti.length === 1 && b.corpo.suggerimenti.length === 0 && b.corpo.finiti === true && c.corpo.finiti === true && chiamate.length === 1, `${chiamate.length} ${JSON.stringify(b.corpo)}`);
  controlla('finito il conto, il database non si tocca più per oggi', db.prepare("SELECT n FROM indirizzo_conti WHERE metodo = 'suggerimenti'").get().n === 61);
  googleFinto(json(luogoNapoli()));
  const d2 = await leggi(await M.indirizzo(domanda(dett(ID)), ENV(d1), { adesso: t0 }));
  controlla('i dettagli hanno il loro conto', d2.corpo.indirizzo?.cap === '80134', JSON.stringify(d2.corpo));
  // il giorno di Google cambia a mezzanotte del Pacifico (le 8 o le 9 in Italia), non a mezzanotte italiana
  googleFinto(json({ suggestions: [predizione(1)] }));
  const tardi = await leggi(await M.indirizzo(domanda(sugg('Via Roma'), { ip: '192.0.2.4' }), ENV(d1), { adesso: Date.parse('2026-12-11T07:59:00Z') }));
  const nuovo = await leggi(await M.indirizzo(domanda(sugg('Via Roma'), { ip: '192.0.2.5' }), ENV(d1), { adesso: Date.parse('2026-12-11T08:01:00Z') }));
  controlla('alle 8:59 italiane dell\'11 è ancora il 10 per Google; alle 9:01 il conto riparte', tardi.corpo.suggerimenti.length === 0 && nuovo.corpo.suggerimenti.length === 1 && db.prepare("SELECT n FROM indirizzo_conti WHERE giorno = '2026-12-11'").get()?.n === 1);
  const M2 = await modulo();
  googleFinto(json({ suggestions: [predizione(1)] }));
  const senzaDb = await leggi(await M2.indirizzo(domanda(sugg('Via Roma')), { SUGGERIMENTI_INDIRIZZO: '1', GOOGLE_PLACES_KEY: 'x' }));
  controlla('senza database: Google non si chiama', senzaDb.status === 200 && senzaDb.corpo.suggerimenti.length === 0 && chiamate.length === 0);
  const { d1: senzaTabella } = nuovoDb({ senzaTabella: true });
  const st = await leggi(await M2.indirizzo(domanda(sugg('Via Roma')), ENV(senzaTabella)));
  controlla('database senza le tabelle (db/indirizzo.sql non lanciato): Google non si chiama, nessun crollo', st.status === 200 && st.corpo.suggerimenti.length === 0 && chiamate.length === 0);
  const M3 = await modulo();
  const { d1: soloConti } = nuovoDb({ soloConti: true });
  const sc = await leggi(await M3.indirizzo(domanda(sugg('Via Roma')), ENV(soloConti)));
  controlla('database con la sola tabella di prima (manca `indirizzo_reti`: db/indirizzo.sql da rilanciare): Google non si chiama', sc.status === 200 && sc.corpo.suggerimenti.length === 0 && chiamate.length === 0);
  const schema = readFileSync(join(RADICE, 'db/schema.sql'), 'utf8');
  controlla('db/schema.sql ha le tabelle dei conti (di tutti e per rete)', schema.includes('CREATE TABLE IF NOT EXISTS indirizzo_conti') && schema.includes('CREATE TABLE IF NOT EXISTS indirizzo_reti'));
}

console.log('Tetto al giorno per rete (revisione: da una rete sola si finivano le chiamate di tutti)');
{
  const M = await modulo();
  const { db, d1, giri } = nuovoDb();
  // il limitatore di Cloudflare dice sempre sì: conta solo il tetto del giorno
  const ENVL = ENV(d1, { LIMITE_INDIRIZZO: { limit: async () => ({ success: true }) }, TURNSTILE_SECRET: 'segreto-di-prova' });
  const t0 = Date.parse('2026-12-10T12:00:00Z');
  googleFinto(json({ suggestions: [predizione(1)] }));
  const corpi = [];
  for (let i = 0; i < 61; i++) corpi.push((await leggi(await M.indirizzo(domanda(sugg('Via Roma'), { ip: '198.51.100.50' }), ENVL, { adesso: t0 + i * 1000 }))).corpo);
  controlla('una rete: 60 suggerimenti al giorno, il 61º no (risposta vuota con «finiti»), Google chiamato 60 volte', corpi.slice(0, 60).every((x) => x.suggerimenti.length === 1) && corpi[60].suggerimenti.length === 0 && corpi[60].finiti === true && chiamate.length === 60, `${chiamate.length} ${JSON.stringify(corpi[60])}`);
  controlla('la chiamata rifiutata non tocca il conto di tutti', db.prepare("SELECT n FROM indirizzo_conti WHERE metodo = 'suggerimenti'").get()?.n === 60);
  controlla('un giro solo al database per chiamata (rete e conto di tutti insieme)', giri.n === 61, `${giri.n}`);
  const altra = await leggi(await M.indirizzo(domanda(sugg('Via Roma'), { ip: '198.51.100.51' }), ENVL, { adesso: t0 + 70_000 }));
  // (il conto di tutti è a 60, il tetto di serie: il 61º non passa nemmeno da un'altra rete; con il tetto più alto sì)
  const ENVA = { ...ENVL, INDIRIZZO_AL_GIORNO_SUGGERIMENTI: '240' };
  const altra2 = await leggi(await (await modulo()).indirizzo(domanda(sugg('Via Roma'), { ip: '198.51.100.52' }), ENVA, { adesso: t0 + 70_000 }));
  controlla('un\'altra rete: passa se il conto di tutti lo permette', altra.corpo.finiti === true && altra2.corpo.suggerimenti.length === 1, `${JSON.stringify(altra.corpo)} ${JSON.stringify(altra2.corpo)}`);
  const righe = db.prepare('SELECT * FROM indirizzo_reti').all();
  controlla('nella tabella per rete un\'impronta, mai l\'indirizzo in chiaro', righe.length >= 2 && righe.every((x) => /^[0-9a-f]{24}$/.test(x.chiave)) && !JSON.stringify(righe).includes('198.51'), JSON.stringify(righe[0]));
  // i dettagli: 15 per rete
  const M2 = await modulo();
  const { d1: d1b } = nuovoDb();
  const ENVD = ENV(d1b, { LIMITE_INDIRIZZO: { limit: async () => ({ success: true }) } });
  googleFinto(json(luogoNapoli()));
  const det = [];
  for (let i = 0; i < 16; i++) det.push((await leggi(await M2.indirizzo(domanda(dett(ID), { ip: '198.51.100.60' }), ENVD, { adesso: t0 + i * 1000 }))).corpo);
  controlla('una rete: 15 dettagli al giorno, il 16º no', det.slice(0, 15).every((x) => x.indirizzo?.cap === '80134') && det[15].indirizzo === null && det[15].finiti === true && chiamate.length === 15, `${chiamate.length}`);
  // IPv6: la rete /64 conta insieme
  const M3 = await modulo();
  const { d1: d1c } = nuovoDb();
  const ENV6 = ENV(d1c, { LIMITE_INDIRIZZO: { limit: async () => ({ success: true }) } });
  googleFinto(json({ suggestions: [predizione(1)] }));
  const v6 = [];
  for (let i = 0; i < 61; i++) v6.push((await leggi(await M3.indirizzo(domanda(sugg('Via Roma'), { ip: `2001:db8:5:6::${(i + 1).toString(16)}` }), ENV6, { adesso: t0 + i * 1000 }))).corpo);
  controlla('IPv6: la stessa rete /64 ha un tetto solo', v6[59].suggerimenti.length === 1 && v6[60].finiti === true, JSON.stringify(v6[60]));
  // IPv6, controllo del 2026-12-10: una linea di casa ha un /56 (256 reti /64); al giorno conta il /56, e il /48 ha tre
  // volte il tetto, così una linea sola non finisce i dettagli di tutti cambiando /64
  controlla('IPv6: reti del giorno /56 e /48', JSON.stringify(M3.retiDelGiorno('2001:db8:0:1a2::5', 'dettagli')) === JSON.stringify([{ rete: '2001:0db8:0000:0100::/56', tetto: 15 }, { rete: '2001:0db8:0000::/48', tetto: 45 }]) && JSON.stringify(M3.retiDelGiorno('198.51.100.9', 'dettagli')) === JSON.stringify([{ rete: '198.51.100.9', tetto: 15 }]) && M3.retiDelGiorno('', 'dettagli').length === 0, JSON.stringify(M3.retiDelGiorno('2001:db8:0:1a2::5', 'dettagli')));
  const M6 = await modulo();
  const { d1: d1e } = nuovoDb();
  const ENVE = ENV(d1e, { LIMITE_INDIRIZZO: { limit: async () => ({ success: true }) }, INDIRIZZO_AL_GIORNO_DETTAGLI: '80' });
  googleFinto(json(luogoNapoli()));
  let buoni56 = 0;
  for (let r = 1; r <= 6; r++) for (let i = 0; i < 16; i++) {
    const c = (await leggi(await M6.indirizzo(domanda(dett(ID), { ip: `2001:db8:0:${r}::${i + 1}` }), ENVE, { adesso: t0 + (r * 16 + i) * 1000 }))).corpo;
    if (c.indirizzo) buoni56++;
  }
  const nuovo = (await leggi(await M6.indirizzo(domanda(dett(ID), { ip: '198.51.100.7' }), ENVE, { adesso: t0 + 200_000 }))).corpo;
  controlla('IPv6: sei /64 della stessa linea (/56) fanno 15 dettagli in tutto, e un cliente nuovo è servito', buoni56 === 15 && nuovo.indirizzo?.cap === '80134', `${buoni56} ${JSON.stringify(nuovo)}`);
  const M7 = await modulo();
  const { d1: d1f } = nuovoDb();
  const ENVF = ENV(d1f, { LIMITE_INDIRIZZO: { limit: async () => ({ success: true }) }, INDIRIZZO_AL_GIORNO_DETTAGLI: '80' });
  googleFinto(json(luogoNapoli()));
  let buoni48 = 0;
  for (let r = 1; r <= 6; r++) for (let i = 0; i < 16; i++) {
    const c = (await leggi(await M7.indirizzo(domanda(dett(ID), { ip: `2001:db8:0:${r.toString(16)}00::${i + 1}` }), ENVF, { adesso: t0 + (r * 16 + i) * 1000 }))).corpo;
    if (c.indirizzo) buoni48++;
  }
  const fuori48 = (await leggi(await M7.indirizzo(domanda(dett(ID), { ip: '2001:db8:1::9' }), ENVF, { adesso: t0 + 200_000 }))).corpo;
  // (anche le richieste rifiutate dal tetto del /56 contano nel /48: 15 + 15 + 13 = 43)
  controlla('IPv6: sei /56 dello stesso /48 fanno al più 45 dettagli (tre volte il tetto), un altro /48 è servito', buoni48 > 30 && buoni48 <= 45 && fuori48.indirizzo?.cap === '80134', `${buoni48} ${JSON.stringify(fuori48)}`);
  googleFinto(json({ suggestions: [predizione(1)] }));
  // il giorno dopo la rete riparte, e i conti per rete del giorno prima si cancellano
  const M4 = await modulo();
  const domani = Date.parse('2026-12-11T12:00:00Z');
  const ripresa = await leggi(await M4.indirizzo(domanda(sugg('Via Roma'), { ip: '198.51.100.50' }), ENVL, { adesso: domani }));
  const vecchie = db.prepare("SELECT COUNT(*) AS n FROM indirizzo_reti WHERE giorno < '2026-12-11'").get().n;
  controlla('il giorno dopo la stessa rete riparte, e le righe per rete di ieri non ci sono più', ripresa.corpo.suggerimenti.length === 1 && vecchie === 0, `${JSON.stringify(ripresa.corpo)} ${vecchie}`);
  // la stessa rete con un altro segreto del Worker: l'impronta cambia (non si ricava l'indirizzo provando)
  const M5 = await modulo();
  const { db: dbs, d1: d1s } = nuovoDb();
  await M5.indirizzo(domanda(sugg('Via Roma'), { ip: '198.51.100.70' }), ENV(d1s, { TURNSTILE_SECRET: 'uno' }), { adesso: t0 });
  await M5.indirizzo(domanda(sugg('Via Roma'), { ip: '198.51.100.70' }), ENV(d1s, { TURNSTILE_SECRET: 'due' }), { adesso: t0 });
  controlla('l\'impronta della rete dipende dal segreto del Worker', new Set(dbs.prepare('SELECT chiave FROM indirizzo_reti').all().map((x) => x.chiave)).size === 2);
}

console.log('Dettagli finiti: si fermano anche i suggerimenti');
{
  const t0 = Date.parse('2026-12-10T12:00:00Z');
  const M = await modulo();
  const { db, d1 } = nuovoDb();
  db.prepare("INSERT INTO indirizzo_conti (giorno, metodo, n) VALUES ('2026-12-10', 'dettagli', 19)").run();
  googleFinto(json(luogoNapoli()));
  const ultimo = await leggi(await M.indirizzo(domanda(dett(ID), { ip: '192.0.2.10' }), ENV(d1), { adesso: t0 }));
  googleFinto(json({ suggestions: [predizione(1)] }));
  const s1 = await leggi(await M.indirizzo(domanda(sugg('Via Roma'), { ip: '192.0.2.11' }), ENV(d1), { adesso: t0 }));
  controlla('il 20º dettaglio (tetto di serie) passa; dopo, i suggerimenti rispondono «finiti» e Google non si chiama', ultimo.corpo.indirizzo?.cap === '80134' && s1.corpo.finiti === true && s1.corpo.suggerimenti.length === 0 && chiamate.length === 0, `${JSON.stringify(s1.corpo)} ${chiamate.length}`);
  // in un altro isolate (o nell'altro Worker dello stesso database) lo dice il database
  const M2 = await modulo();
  const s2 = await leggi(await M2.indirizzo(domanda(sugg('Via Roma'), { ip: '192.0.2.12' }), ENV(d1), { adesso: t0 }));
  controlla('in un altro isolate: lo stesso, dal database, e il conto dei suggerimenti non cresce', s2.corpo.finiti === true && chiamate.length === 0 && !db.prepare("SELECT n FROM indirizzo_conti WHERE metodo = 'suggerimenti'").get(), JSON.stringify(s2.corpo));
  // la quota di un giorno finita in Google (429 «per day»): il giorno è chiuso per tutti, non solo cinque minuti
  for (const metodo of ['dettagli', 'suggerimenti']) {
    const M3 = await modulo();
    const { db: db3, d1: d13 } = nuovoDb();
    googleFinto(erroreGoogle(429, 'RESOURCE_EXHAUSTED', 'RATE_LIMIT_EXCEEDED', { quota_metric: `places.googleapis.com/${metodo === 'dettagli' ? 'place_details' : 'autocomplete'}_requests`, quota_limit: metodo === 'dettagli' ? 'GetPlaceRequestsPerDayPerProject' : 'AutocompleteRequestsPerDayPerProject' }));
    await M3.indirizzo(domanda(metodo === 'dettagli' ? dett(ID) : sugg('Via Roma'), { ip: '192.0.2.20' }), ENV(d13), { adesso: t0 });
    const conti = Object.fromEntries(db3.prepare("SELECT metodo, n FROM indirizzo_conti WHERE giorno = '2026-12-10'").all().map((x) => [x.metodo, x.n]));
    const attesi = metodo === 'dettagli' ? conti.dettagli >= 20 && conti.suggerimenti >= 60 : conti.suggerimenti >= 60 && !(conti.dettagli >= 20);
    controlla(`429 della quota di un giorno sui ${metodo}: il giorno si chiude nel database (${metodo === 'dettagli' ? 'dettagli e suggerimenti' : 'solo i suggerimenti'})`, attesi, JSON.stringify(conti));
    const M4 = await modulo();
    googleFinto(json({ suggestions: [predizione(1)] }));
    const dopo = await leggi(await M4.indirizzo(domanda(sugg('Via Roma'), { ip: '192.0.2.21' }), ENV(d13), { adesso: t0 + 6 * 60_000 }));
    controlla(`dopo sei minuti, in un altro isolate: i suggerimenti restano fermi (quota di un giorno sui ${metodo})`, dopo.corpo.finiti === true && chiamate.length === 0, JSON.stringify(dopo.corpo));
  }
  {
    // una quota al minuto (429 senza «day») non chiude il giorno
    const M5 = await modulo();
    const { db: db5, d1: d15 } = nuovoDb();
    googleFinto(erroreGoogle(429, 'RESOURCE_EXHAUSTED', 'RATE_LIMIT_EXCEEDED', { quota_metric: 'places.googleapis.com/autocomplete_requests', quota_limit: 'AutocompleteRequestsPerMinutePerProject' }));
    await M5.indirizzo(domanda(sugg('Via Roma'), { ip: '192.0.2.30' }), ENV(d15), { adesso: t0 });
    controlla('429 di una quota al minuto: il giorno non si chiude (solo la pausa di cinque minuti)', (db5.prepare("SELECT n FROM indirizzo_conti WHERE metodo = 'suggerimenti'").get()?.n ?? 0) === 1);
  }
}

console.log('Tetti per Worker dalle variabili (revisione: due Worker con lo stesso tetto ne facevano il doppio)');
{
  const M = await modulo();
  const casi = [[{}, 60, 20], [{ INDIRIZZO_AL_GIORNO_SUGGERIMENTI: '240', INDIRIZZO_AL_GIORNO_DETTAGLI: '80' }, 240, 80], [{ INDIRIZZO_AL_GIORNO_SUGGERIMENTI: '5000', INDIRIZZO_AL_GIORNO_DETTAGLI: '101' }, 300, 100],
    [{ INDIRIZZO_AL_GIORNO_SUGGERIMENTI: 'tanti', INDIRIZZO_AL_GIORNO_DETTAGLI: '-5' }, 60, 20], [{ INDIRIZZO_AL_GIORNO_SUGGERIMENTI: '0', INDIRIZZO_AL_GIORNO_DETTAGLI: ' 7 ' }, 0, 7]];
  for (const [env, s, d] of casi) controlla(`variabili ${JSON.stringify(env)}: ${s} suggerimenti e ${d} dettagli al giorno`, M.tettoDi(env, 'suggerimenti') === s && M.tettoDi(env, 'dettagli') === d, `${M.tettoDi(env, 'suggerimenti')} ${M.tettoDi(env, 'dettagli')}`);
  const { db, d1 } = nuovoDb();
  db.prepare("INSERT INTO indirizzo_conti (giorno, metodo, n) VALUES ('2026-12-10', 'suggerimenti', 239)").run();
  googleFinto(json({ suggestions: [predizione(1)] }));
  const t0 = Date.parse('2026-12-10T12:00:00Z');
  const ENVS = ENV(d1, { INDIRIZZO_AL_GIORNO_SUGGERIMENTI: '240' });
  const a = await leggi(await M.indirizzo(domanda(sugg('Via Roma'), { ip: '192.0.2.40' }), ENVS, { adesso: t0 }));
  const b = await leggi(await M.indirizzo(domanda(sugg('Via Roma'), { ip: '192.0.2.41' }), ENVS, { adesso: t0 }));
  controlla('con 240: la 240ª chiamata passa, la 241ª no', a.corpo.suggerimenti.length === 1 && b.corpo.finiti === true && chiamate.length === 1);
  const prova = readFileSync(join(RADICE, 'wrangler.prova.toml'), 'utf8');
  const sito = readFileSync(join(RADICE, 'wrangler.sito.toml'), 'utf8');
  const v = (testo, nome) => Number((testo.match(new RegExp(`^${nome} = "(\\d+)"$`, 'm')) || [])[1]);
  const ps = v(prova, 'INDIRIZZO_AL_GIORNO_SUGGERIMENTI'), pd = v(prova, 'INDIRIZZO_AL_GIORNO_DETTAGLI');
  const ss = v(sito, 'INDIRIZZO_AL_GIORNO_SUGGERIMENTI'), sd = v(sito, 'INDIRIZZO_AL_GIORNO_DETTAGLI');
  controlla(`i due Worker insieme restano entro i tetti della console (300 e 100): prova ${ps}+${pd}, sito ${ss}+${sd}`, ps + ss <= 300 && pd + sd <= 100 && ps > 0 && pd > 0 && ss > 0 && sd > 0, `${ps} ${pd} ${ss} ${sd}`);
}

console.log('Interruttore del build (revisione: Worker acceso senza pagine né informativa)');
{
  const M = await modulo({ spento: true });
  const { d1 } = nuovoDb();
  googleFinto(json({ suggestions: [predizione(1)] }));
  const r = await leggi(await M.indirizzo(domanda(sugg('Via Roma')), ENV(d1)));
  controlla('build senza suggerimenti: con variabile e chiave risponde «spento», Google non si chiama', r.corpo?.spento === true && chiamate.length === 0, JSON.stringify(r.corpo));
  // il build: con URL_ANTEPRIMA su endero.men i suggerimenti vogliono anche SUGGERIMENTI_SITO_OK=1, e il rifiuto arriva
  // prima di svuotare dist/
  const { spawnSync } = await import('node:child_process');
  const segno = join(RADICE, 'dist/index.html');
  const prima = existsSync(segno) ? readFileSync(segno, 'utf8') : null;
  for (const url of ['https://endero.men', 'https://www.endero.men/']) {
    const r = spawnSync(process.execPath, [join(RADICE, 'build/costruisci.mjs')], { cwd: RADICE, encoding: 'utf8', env: { ...process.env, URL_ANTEPRIMA: url, SUGGERIMENTI_INDIRIZZO: '1', SUGGERIMENTI_SITO_OK: '' } });
    controlla(`build con SUGGERIMENTI_INDIRIZZO=1 e URL_ANTEPRIMA=${url}, senza SUGGERIMENTI_SITO_OK: si ferma, dist/ resta com'era`, r.status !== 0 && /SUGGERIMENTI_SITO_OK/.test(r.stderr) && (prima === null || (existsSync(segno) && readFileSync(segno, 'utf8') === prima)), `${r.status} ${r.stderr.slice(-200)}`);
  }
  {
    // --pubblico è il build di endero.men aperto a Google: si ferma anche senza URL_ANTEPRIMA (controllo del 2026-12-10)
    const { URL_ANTEPRIMA: _, ...senzaUrl } = process.env;
    const r = spawnSync(process.execPath, [join(RADICE, 'build/costruisci.mjs'), '--pubblico'], { cwd: RADICE, encoding: 'utf8', env: { ...senzaUrl, SUGGERIMENTI_INDIRIZZO: '1', SUGGERIMENTI_SITO_OK: '' } });
    controlla('build --pubblico con SUGGERIMENTI_INDIRIZZO=1, senza SUGGERIMENTI_SITO_OK: si ferma, dist/ resta com\'era', r.status !== 0 && /SUGGERIMENTI_SITO_OK/.test(r.stderr) && (prima === null || (existsSync(segno) && readFileSync(segno, 'utf8') === prima)), `${r.status} ${r.stderr.slice(-200)}`);
  }
  controlla('suggerimentiAccesi vuole tutti e tre i sì', M.suggerimentiAccesi(ENV(d1), { suggerimenti: true }) && !M.suggerimentiAccesi(ENV(d1), { suggerimenti: false }) && !M.suggerimentiAccesi(ENV(d1), {}) && !M.suggerimentiAccesi({ SUGGERIMENTI_INDIRIZZO: '1' }, { suggerimenti: true }));
}

console.log('Avviso sul CAP: coppie vere (nessun avviso) e sbagliate (avviso)');
{
  const pacco = join(cartella, 'cap.mjs');
  const entrata = join(cartella, 'entrata-cap.mjs');
  const { writeFileSync } = await import('node:fs');
  writeFileSync(entrata, `export { avvisoCap } from ${JSON.stringify(join(RADICE, 'src/controlli.mjs'))};\nexport { provincia, nomeProvincia } from ${JSON.stringify(join(RADICE, 'src/configuratore/ordine.mjs'))};\n`);
  await build({ entryPoints: [entrata], bundle: true, format: 'esm', platform: 'neutral', outfile: pacco, logLevel: 'silent' });
  const C = await import(pathToFileURL(pacco).href);
  const dati = JSON.parse(readFileSync(join(RADICE, 'public/dati/cap-it.json'), 'utf8'));
  const avviso = (cap, citta, prov) => { const sigla = C.provincia(prov); return C.avvisoCap({ cap, citta, sigla, provincia: C.nomeProvincia(sigla) }, dati); };
  // le coppie della revisione della pagina (2026-12-10): capoluoghi con i CAP del 2009-2010, frazioni con CAP proprio,
  // comuni nati da fusioni, comuni passati di provincia, il 33061 che il prefisso di Udine non prendeva
  const VERE = [
    ['80014', 'Giugliano in Campania', 'NA'], ['80014', 'Giugliano', 'NA'], ['80014', 'Varcaturo', 'NA'], ['80014', 'Lago Patria', 'NA'],
    ['00185', 'Roma', 'RM'], ['00100', 'Roma', 'RM'], ['00121', 'Ostia', 'RM'], ['00122', 'Lido di Ostia', 'RM'], ['00054', 'Fiumicino', 'RM'],
    ['20121', 'Milano', 'MI'], ['20100', 'Milano', 'MI'], ['10121', 'Torino', 'TO'], ['90133', 'Palermo', 'PA'],
    ['09124', 'Cagliari', 'CA'], ['07100', 'Sassari', 'SS'], ['08100', 'Nuoro', 'NU'], ['09170', 'Oristano', 'OR'], ['09013', 'Carbonia', 'SU'], ['07026', 'Olbia', 'SS'], ['09016', 'Iglesias', 'SU'], ['08048', 'Tortolì', 'NU'],
    ['20900', 'Monza', 'MB'], ['20900', 'Monza', 'Monza e Brianza'], ['63900', 'Fermo', 'FM'], ['63900', 'Fermo', 'Fermo'],
    ['76121', 'Barletta', 'BT'], ['76123', 'Andria', 'BT'], ['76125', 'Trani', 'BT'],
    ['39100', 'Bolzano', 'BZ'], ['39100', 'Bozen', 'BZ'], ['38122', 'Trento', 'TN'], ['11100', 'Aosta', 'AO'], ['34121', 'Trieste', 'TS'], ['47921', 'Rimini', 'RN'],
    ['80073', 'Capri', 'NA'], ['80071', 'Anacapri', 'NA'], ['84011', 'Amalfi', 'SA'], ['84059', 'Marina di Camerota', 'SA'], ['84059', 'Camerota', 'SA'],
    ['30172', 'Mestre', 'VE'], ['30171', 'Venezia', 'VE'], ['30173', 'Venezia', 'VE'], ['30174', 'Venezia', 'VE'], ['30175', 'Venezia', 'VE'], ['30126', 'Lido di Venezia', 'VE'], ['30126', 'Lido', 'VE'],
    ['40053', 'Valsamoggia', 'BO'], ['87064', 'Corigliano-Rossano', 'CS'], ['87067', 'Corigliano Rossano', 'CS'], ['10079', 'Mappano', 'TO'], ['83025', 'Montoro', 'AV'],
    ['46034', 'Borgo Virgilio', 'MN'], ['40046', 'Alto Reno Terme', 'BO'], ['50063', 'Figline e Incisa Valdarno', 'FI'], ['50064', 'Figline e Incisa Valdarno', 'FI'],
    ['22016', 'Tremezzina', 'CO'], ['33061', 'Rivignano Teor', 'UD'], ['88046', 'Lamezia Terme', 'CZ'], ['52026', 'Castelfranco Piandiscò', 'AR'], ['42032', 'Ventasso', 'RE'],
    ['32012', 'Val di Zoldo', 'BL'], ['32016', 'Alpago', 'BL'], ['53024', 'Montalcino', 'SI'], ['35020', 'Due Carrare', 'PD'], ['38091', 'Valdaone', 'TN'],
    ['42121', 'Reggio Emilia', 'RE'], ['42121', "Reggio nell'Emilia", 'RE'], ['89121', 'Reggio Calabria', 'RC'], ['89121', 'Reggio di Calabria', 'RC'],
    ['16121', 'Genova', 'GE'], ['40121', 'Bologna', 'BO'], ['50121', 'Firenze', 'FI'], ['70121', 'Bari', 'BA'], ['95121', 'Catania', 'CT'], ['98121', 'Messina', 'ME'],
    ['37121', 'Verona', 'VR'], ['35121', 'Padova', 'PD'], ['25121', 'Brescia', 'BS'], ['24121', 'Bergamo', 'BG'], ['84121', 'Salerno', 'SA'], ['65121', 'Pescara', 'PE'],
    ['80126', 'Pianura', 'NA'], ['80147', 'Ponticelli', 'NA'], ['80125', 'Fuorigrotta', 'NA'], ['80125', 'Napoli', 'NA'], ['80100', 'Napoli', 'NA'],
    ['80078', 'Pozzuoli', 'NA'], ['80078', 'Licola', 'NA'], ['80010', 'Quarto', 'NA'], ['80016', 'Marano di Napoli', 'NA'], ['81031', 'Aversa', 'CE'], ['81100', 'Caserta', 'CE'],
    ['82100', 'Benevento', 'BN'], ['83100', 'Avellino', 'AV'], ['85100', 'Potenza', 'PZ'], ['75100', 'Matera', 'MT'], ['86100', 'Campobasso', 'CB'], ['86170', 'Isernia', 'IS'],
    ['67100', "L'Aquila", 'AQ'], ['67100', 'L’Aquila', 'AQ'], ['67100', 'Aquila', 'AQ'], ['64100', 'Teramo', 'TE'], ['66100', 'Chieti', 'CH'],
    ['13900', 'Biella', 'BI'], ['13100', 'Vercelli', 'VC'], ['28921', 'Verbania', 'VB'], ['28922', 'Verbania', 'VB'], ['12100', 'Cuneo', 'CN'], ['18025', 'Briga Alta', 'CN'], ['18025', 'Mendatica', 'IM'], ['12071', 'Bagnasco', 'CN'], ['12071', 'Massimino', 'SV'],
    ['23100', 'Sondrio', 'SO'], ['23900', 'Lecco', 'LC'], ['26900', 'Lodi', 'LO'], ['26100', 'Cremona', 'CR'], ['27100', 'Pavia', 'PV'], ['21100', 'Varese', 'VA'],
    ['56121', 'Pisa', 'PI'], ['57121', 'Livorno', 'LI'], ['55100', 'Lucca', 'LU'], ['54100', 'Massa', 'MS'], ['54033', 'Carrara', 'MS'], ['59100', 'Prato', 'PO'], ['51100', 'Pistoia', 'PT'],
    ['61121', 'Pesaro', 'PU'], ['61029', 'Urbino', 'PU'], ['62100', 'Macerata', 'MC'], ['63100', 'Ascoli Piceno', 'AP'], ['60121', 'Ancona', 'AN'],
    ['06121', 'Perugia', 'PG'], ['05100', 'Terni', 'TR'], ['01100', 'Viterbo', 'VT'], ['02100', 'Rieti', 'RI'], ['03100', 'Frosinone', 'FR'], ['04100', 'Latina', 'LT'],
    ['92100', 'Agrigento', 'AG'], ['93100', 'Caltanissetta', 'CL'], ['94100', 'Enna', 'EN'], ['97100', 'Ragusa', 'RG'], ['96100', 'Siracusa', 'SR'], ['91100', 'Trapani', 'TP'],
    ['88100', 'Catanzaro', 'CZ'], ['87100', 'Cosenza', 'CS'], ['88900', 'Crotone', 'KR'], ['89900', 'Vibo Valentia', 'VV'],
    ['73100', 'Lecce', 'LE'], ['72100', 'Brindisi', 'BR'], ['74121', 'Taranto', 'TA'], ['71121', 'Foggia', 'FG'],
    ['33100', 'Udine', 'UD'], ['34170', 'Gorizia', 'GO'], ['33170', 'Pordenone', 'PN'], ['31100', 'Treviso', 'TV'], ['36100', 'Vicenza', 'VI'], ['45100', 'Rovigo', 'RO'], ['32100', 'Belluno', 'BL'],
    ['44121', 'Ferrara', 'FE'], ['48121', 'Ravenna', 'RA'], ['48125', 'Ravenna', 'RA'], ['47121', 'Forlì', 'FC'], ['47521', 'Cesena', 'FC'], ['47522', 'Cesena', 'FC'], ['43121', 'Parma', 'PR'], ['29121', 'Piacenza', 'PC'], ['41121', 'Modena', 'MO'], ['41123', 'Modena', 'MO'],
    ['17100', 'Savona', 'SV'], ['18100', 'Imperia', 'IM'], ['19121', 'La Spezia', 'SP'], ['19121', 'Spezia', 'SP'], ['15121', 'Alessandria', 'AL'], ['15122', 'Alessandria', 'AL'], ['14100', 'Asti', 'AT'], ['28100', 'Novara', 'NO'],
    ['22100', 'Como', 'CO'], ['46100', 'Mantova', 'MN'], ['00012', 'Guidonia Montecelio', 'RM'], ['00010', 'Setteville', 'RM'], ['00019', 'Tivoli', 'RM'], ['00042', 'Anzio', 'RM'],
    ['80045', 'Pompei', 'NA'], ['80059', 'Torre del Greco', 'NA'], ['80055', 'Portici', 'NA'], ['80053', 'Castellammare di Stabia', 'NA'], ['80067', 'Sorrento', 'NA'], ['80077', 'Ischia', 'NA'], ['80076', 'Lacco Ameno', 'NA'], ['80070', 'Bacoli', 'NA'], ['80070', 'Monte di Procida', 'NA'], ['80079', 'Procida', 'NA'],
    ['80066', 'Vico Equense', 'NA'], ['80060', 'Vico Equense', 'NA'], ['80064', 'Massa Lubrense', 'NA'],
    ['84013', 'Cava de\' Tirreni', 'SA'], ['84013', 'Cava dei Tirreni', 'SA'], ['82019', "Sant'Agata de' Goti", 'BN'], ['82019', "Sant'Agata dei Goti", 'BN'],
    ['20811', 'Cesano Maderno', 'MB'], ['20831', 'Seregno', 'MB'], ['20861', 'Brugherio', 'MB'], ['20099', 'Sesto San Giovanni', 'MI'], ['20092', 'Cinisello Balsamo', 'MI'],
    ['76012', 'Canosa di Puglia', 'BT'], ['76016', 'Margherita di Savoia', 'BT'], ['76017', 'San Ferdinando di Puglia', 'BT'], ['76013', 'Minervino Murge', 'BT'], ['76011', 'Bisceglie', 'BT'], ['76015', 'Trinitapoli', 'BT'], ['76014', 'Spinazzola', 'BT'],
    ['63822', 'Porto San Giorgio', 'FM'], ['63811', "Sant'Elpidio a Mare", 'FM'], ['63813', 'Monte Urano', 'FM'],
    ['39012', 'Merano', 'BZ'], ['39012', 'Meran', 'BZ'], ['39042', 'Bressanone', 'BZ'], ['39042', 'Brixen', 'BZ'], ['39031', 'Brunico', 'BZ'],
    ['23030', 'Livigno', 'SO'], ['22061', "Campione d'Italia", 'CO'],
    // comuni passati di provincia (Sappada a Udine nel 2017, Sassofeltrio e Montecopiolo a Rimini nel 2021)
    ['32047', 'Sappada', 'UD'], ['61013', 'Sassofeltrio', 'RN'], ['61014', 'Montecopiolo', 'RN'], ['61013', 'Mercatino Conca', 'PU'],
  ];
  const falsi = VERE.map(([cap, citta, prov]) => [cap, citta, prov, avviso(cap, citta, prov)]).filter((x) => x[3]);
  controlla(`${VERE.length} coppie vere: nessun avviso`, falsi.length === 0, falsi.slice(0, 6).map((x) => `${x[0]} ${x[1]} ${x[2]} → «${x[3]}»`).join(' | '));
  const SBAGLIATE = [
    ['80073', 'Milano', 'MI', /è di Capri/], ['80014', 'Roma', 'RM', /CAP 80014/], ['20121', 'Napoli', 'NA', /CAP 20121/], ['00185', 'Milano', 'RM', /CAP 00185/],
    ['80014', 'Giugliano in Campania', 'MI', /provincia di Milano/], ['09124', 'Cagliari', 'NA', /provincia di Napoli/], ['76121', 'Barletta', 'BA', /provincia di Bari/],
    ['63900', 'Fermo', 'AP', /provincia di Ascoli/], ['20900', 'Monza', 'MI', /provincia di Milano/], ['80100', 'Milano', 'MI', /CAP 80100/],
  ];
  for (const [cap, citta, prov, re] of SBAGLIATE) {
    const a = avviso(cap, citta, prov);
    controlla(`sbagliata ${cap} ${citta} ${prov}: avviso`, re.test(a), a || '(nessuno)');
  }
  controlla('una città scritta male (80134 «Napli» NA) non si riconosce: nessun avviso (una città che non c\'è nel file non è un errore)', avviso('80134', 'Napli', 'NA') === '');
  controlla('un CAP che nessuna provincia ha (99999 Roma RM): avviso sulla provincia, non sulla città', /provincia di Roma/.test(avviso('99999', 'Roma', 'RM')));
  controlla('il file dei CAP dice fonti e licenza', /CC|Creative Commons/.test(JSON.stringify(dati._fonti || {})) && /GeoNames/.test(JSON.stringify(dati._fonti)) && /libaddressinput/.test(JSON.stringify(dati._fonti)));
}

console.log('Registri e due Worker');
{
  const trovato = registro.filter((x) => x.includes('Zanzibar') || x.includes('Toledo 256') || x.includes('Hauptstraße 12'));
  controlla('nei registri mai il testo scritto dal cliente', registro.length > 0 && trovato.length === 0, trovato.slice(0, 2).join(' | '));
  controlla('nei registri mai la chiave di Google', !registro.some((x) => x.includes('chiave-finta-di-prova')));

  // i due Worker: la strada c'è ed è spenta senza variabile e segreto (endero.men oggi)
  const dueWorker = async (acceso) => {
    const dove = join(cartella, `worker-${acceso}.mjs`);
    await build({ entryPoints: [join(RADICE, 'worker/index.js')], bundle: true, format: 'esm', platform: 'neutral', outfile: dove, logLevel: 'silent', plugins: [contesto(acceso)] });
    const lavoro = join(cartella, `anteprima-${acceso}.mjs`);
    await build({ entryPoints: [join(RADICE, 'worker/anteprima.js')], bundle: true, format: 'esm', platform: 'neutral', outfile: lavoro, logLevel: 'silent', mainFields: ['module', 'main'],
      plugins: [contesto(acceso), { name: 'manifesto', setup(b) { b.onResolve({ filter: /^__STATIC_CONTENT_MANIFEST$/ }, () => ({ path: 'm', namespace: 'm' })); b.onLoad({ filter: /.*/, namespace: 'm' }, () => ({ contents: 'export default "{}"' })); } },
        { name: 'cloudflare', setup(b) { b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: 'w', namespace: 'cf' })); b.onLoad({ filter: /.*/, namespace: 'cf' }, () => ({ contents: 'export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }' })); } }] });
    return [['worker/index.js', await import(pathToFileURL(dove).href)], ['worker/anteprima.js (endero.men e sito di prova)', await import(pathToFileURL(lavoro).href)]];
  };
  for (const [nome, w] of await dueWorker(false)) {
    googleFinto(json({ suggestions: [predizione(1)] }));
    const r = await w.default.fetch(domanda(sugg('Via Roma')), ENV(nuovoDb().d1), { waitUntil() {} });
    const j = await r.json();
    controlla(`${nome}, build senza suggerimenti (endero.men oggi): con variabile e segreto resta spento`, r.status === 200 && j.spento === true && chiamate.length === 0, `${r.status} ${JSON.stringify(j)}`);
  }
  for (const [nome, w] of await dueWorker(true)) {
    const esportati = Object.entries(w).filter(([k]) => k !== 'default').filter(([, v]) => typeof v !== 'function');
    controlla(`${nome}: esporta solo funzioni`, esportati.length === 0, esportati.map(([k]) => k).join());
    googleFinto(json({ suggestions: [predizione(1)] }));
    const r = await w.default.fetch(domanda(sugg('Via Roma')), { DB: nuovoDb().d1 }, { waitUntil() {} });
    const j = await r.json();
    controlla(`${nome}: /api/indirizzo c'è e senza variabile e segreto è spento`, r.status === 200 && j.spento === true && chiamate.length === 0 && r.headers.get('Cache-Control') === 'no-store', `${r.status} ${JSON.stringify(j)}`);
    const acceso = await w.default.fetch(domanda(sugg('Via Roma')), ENV(nuovoDb().d1), { waitUntil() {} });
    controlla(`${nome}: con variabile e segreto risponde con i suggerimenti`, acceso.status === 200 && (await acceso.json()).suggerimenti.length === 1);
  }
  const prova = readFileSync(join(RADICE, 'wrangler.prova.toml'), 'utf8');
  const sito = readFileSync(join(RADICE, 'wrangler.sito.toml'), 'utf8');
  controlla('wrangler.prova.toml: SUGGERIMENTI_INDIRIZZO = "1"', /^SUGGERIMENTI_INDIRIZZO = "1"$/m.test(prova));
  controlla('wrangler.sito.toml (endero.men): SUGGERIMENTI_INDIRIZZO non c\'è', !/^\s*SUGGERIMENTI_INDIRIZZO\s*=/m.test(sito));
  controlla('nessuna chiave di Google nei file di wrangler', !/GOOGLE_PLACES_KEY\s*=/.test(prova + sito) && !/AIza[0-9A-Za-z_-]{20,}/.test(prova + sito));
}

globalThis.fetch = fetchVero;
rmSync(cartella, { recursive: true, force: true });
console.log(`\n${passati} controlli passati, ${falliti.length} falliti`);
if (falliti.length) { console.log(falliti.map((x) => ' - ' + x).join('\n')); process.exit(1); }
