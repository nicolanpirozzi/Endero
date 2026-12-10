// Controlla i suggerimenti di indirizzo del Worker (worker/indirizzo.mjs, POST /api/indirizzo) con un Google finto:
// nessuna chiamata vera, nessuna chiave vera. Risposte buone (Italia e altri Paesi dell'Unione), via senza civico,
// Paese diverso da quello scelto, ogni errore di Google (tabella del §6 delle note tecniche), tempo scaduto, richieste
// da un altro sito, testo troppo corto o lungo, sessione che non è un UUID v4, limite per rete, contatore giornaliero,
// interruttore spento e chiave assente, niente testo del cliente nei registri, niente intestazioni del cliente a Google,
// solo i campi «Essentials» nel dettaglio. In più: la strada c'è nei due Worker (worker/index.js e worker/anteprima.js)
// ed è spenta senza variabile e segreto.
//
//   node tools/prova-indirizzo.mjs
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync, copyFileSync } from 'node:fs';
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
const uscita = join(cartella, 'indirizzo.mjs');
await build({ entryPoints: [join(RADICE, 'worker/indirizzo.mjs')], bundle: true, format: 'esm', platform: 'neutral', outfile: uscita, logLevel: 'silent' });
// ogni gruppo di prove con un modulo nuovo: lo stato in memoria (Google fermo, conto finito, limite per rete) riparte
let copie = 0;
async function modulo() {
  const f = join(cartella, `indirizzo-${++copie}.mjs`);
  copyFileSync(uscita, f);
  return import(pathToFileURL(f).href);
}

// un database come D1, con lo schema del sito
function nuovoDb({ senzaTabella = false } = {}) {
  const db = new DatabaseSync(':memory:');
  if (!senzaTabella) db.exec(readFileSync(join(RADICE, 'db/indirizzo.sql'), 'utf8'));
  const d1 = {
    prepare: (sql) => {
      let valori = [];
      const s = () => db.prepare(sql);
      const passo = {
        bind: (...v) => { valori = v; return passo; },
        run: async () => ({ meta: { changes: Number(s().run(...valori).changes) } }),
        first: async () => s().get(...valori) ?? null,
        all: async () => ({ results: s().all(...valori) }),
      };
      return passo;
    },
  };
  return { db, d1 };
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
    ['429 RESOURCE_EXHAUSTED RATE_LIMIT_EXCEEDED', erroreGoogle(429, 'RESOURCE_EXHAUSTED', 'RATE_LIMIT_EXCEEDED', { quota_metric: 'places.googleapis.com/autocomplete_requests', quota_limit: 'AutocompleteRequestsPerDay' }), true],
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
        controlla(`${nome}, ${azione}: per cinque minuti Google non si chiama più`, chiamate.length === 1 && (azione === 'suggerimenti' ? dopo.corpo.suggerimenti.length === 0 : dopo.corpo.indirizzo === null));
        const ripresa = await leggi(await M.indirizzo(domanda(corpo), ENV(d1), { adesso: t0 + 5 * 60_000 + 1000 }));
        controlla(`${nome}, ${azione}: dopo cinque minuti si riprova`, chiamate.length === 2 && (azione === 'suggerimenti' ? ripresa.corpo.suggerimenti.length === 1 : !!ripresa.corpo.indirizzo), JSON.stringify(ripresa.corpo));
      } else {
        controlla(`${nome}, ${azione}: alla richiesta dopo Google si richiama`, chiamate.length === 2 && (azione === 'suggerimenti' ? dopo.corpo.suggerimenti.length === 1 : !!dopo.corpo.indirizzo), JSON.stringify(dopo.corpo));
      }
    }
  }
  const conQuota = registro.find((x) => x.includes('AutocompleteRequestsPerDay'));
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
  db.prepare("INSERT INTO indirizzo_conti (giorno, metodo, n) VALUES ('2026-12-10', 'suggerimenti', 321)").run();
  googleFinto(json({ suggestions: [predizione(1)] }));
  const a = await leggi(await M.indirizzo(domanda(sugg('Via Roma'), { ip: '192.0.2.1' }), ENV(d1), { adesso: t0 }));
  const b = await leggi(await M.indirizzo(domanda(sugg('Via Roma'), { ip: '192.0.2.2' }), ENV(d1), { adesso: t0 }));
  const c = await leggi(await M.indirizzo(domanda(sugg('Via Roma'), { ip: '192.0.2.3' }), ENV(d1), { adesso: t0 }));
  controlla('la 322ª chiamata del giorno va a Google, la 323ª no (risposta vuota, 200)', a.corpo.suggerimenti.length === 1 && b.corpo.suggerimenti.length === 0 && c.corpo.suggerimenti.length === 0 && chiamate.length === 1, `${chiamate.length}`);
  controlla('finito il conto, il database non si tocca più per oggi', db.prepare("SELECT n FROM indirizzo_conti WHERE metodo = 'suggerimenti'").get().n === 323);
  const d = await leggi(await M.indirizzo(domanda(dett(ID)), ENV(d1), { adesso: t0 }));
  googleFinto(json(luogoNapoli()));
  const d2 = await leggi(await M.indirizzo(domanda(dett(ID)), ENV(d1), { adesso: t0 }));
  controlla('i dettagli hanno il loro conto', d2.corpo.indirizzo?.cap === '80134', JSON.stringify(d.corpo));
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
  controlla('database senza la tabella (db/indirizzo.sql non lanciato): Google non si chiama, nessun crollo', st.status === 200 && st.corpo.suggerimenti.length === 0 && chiamate.length === 0);
  controlla('db/schema.sql ha la tabella del contatore', readFileSync(join(RADICE, 'db/schema.sql'), 'utf8').includes('CREATE TABLE IF NOT EXISTS indirizzo_conti'));
}

console.log('Registri e due Worker');
{
  const trovato = registro.filter((x) => x.includes('Zanzibar') || x.includes('Toledo 256') || x.includes('Hauptstraße 12'));
  controlla('nei registri mai il testo scritto dal cliente', registro.length > 0 && trovato.length === 0, trovato.slice(0, 2).join(' | '));
  controlla('nei registri mai la chiave di Google', !registro.some((x) => x.includes('chiave-finta-di-prova')));

  // i due Worker: la strada c'è ed è spenta senza variabile e segreto (endero.men oggi)
  const dove = join(cartella, 'worker.mjs');
  await build({ entryPoints: [join(RADICE, 'worker/index.js')], bundle: true, format: 'esm', platform: 'neutral', outfile: dove, logLevel: 'silent' });
  const vero = await import(pathToFileURL(dove).href);
  const lavoro = join(cartella, 'anteprima.mjs');
  await build({ entryPoints: [join(RADICE, 'worker/anteprima.js')], bundle: true, format: 'esm', platform: 'neutral', outfile: lavoro, logLevel: 'silent', mainFields: ['module', 'main'],
    plugins: [{ name: 'manifesto', setup(b) { b.onResolve({ filter: /^__STATIC_CONTENT_MANIFEST$/ }, () => ({ path: 'm', namespace: 'm' })); b.onLoad({ filter: /.*/, namespace: 'm' }, () => ({ contents: 'export default "{}"' })); } },
      { name: 'cloudflare', setup(b) { b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: 'w', namespace: 'cf' })); b.onLoad({ filter: /.*/, namespace: 'cf' }, () => ({ contents: 'export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }' })); } }] });
  const anteprima = await import(pathToFileURL(lavoro).href);
  for (const [nome, w] of [['worker/index.js', vero], ['worker/anteprima.js (endero.men e sito di prova)', anteprima]]) {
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
