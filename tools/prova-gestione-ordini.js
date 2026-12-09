// Prova la parte «ordini» del backoffice (Ordini, Richieste, Vendite) nel browser, sul banco con i dati finti di
// tools/banco/ordini.sql: computer 1366×800 e iPhone 14, con gesti veri (clic, tocchi, doppio clic su «Salva»).
//
//   BANCO=/tmp/endero-banco-a node tools/gestione-banco.mjs 8791 --nuovo      (in un altro terminale)
//   BANCO=/tmp/endero-banco-a node tools/prova-gestione-ordini.js [indirizzo]  (di partenza http://127.0.0.1:8791)
//
// Prima di cominciare rimette gli ordini e le richieste che tocca come nei dati finti (con le API), così si può
// rilanciare sullo stesso banco. Le email al cliente sul banco non partono mai (SITO_DI_PROVA, nessuna chiave): si
// controlla la riga nei registri del Worker, letti dall'API locale di wrangler. Come si vede il sito vero (email che
// partono, numero di spedizione corretto) si prova ritoccando le risposte del Worker (page.route) e, per i conti, con
// il Worker in Node su SQLite e le email finte.
const { chromium, devices } = require('playwright');
const { readFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

const BASE = (process.argv[2] || 'http://127.0.0.1:8791').replace(/\/$/, '');
const CARTELLA = process.env.BANCO || join(tmpdir(), 'endero-banco');
const EMAIL = 'prova@esempio.it';
let passati = 0, falliti = 0;
function controlla(nome, ok, dettaglio = '') {
  if (ok) { passati++; console.log(`  ok  ${nome}`); } else { falliti++; console.log(`  NO  ${nome}${dettaglio ? `\n      ${dettaglio}` : ''}`); }
}
const attendi = (ms) => new Promise((f) => setTimeout(f, ms));
const leggiCodice = () => { try { return readFileSync(join(CARTELLA, 'codice.txt'), 'utf8').trim().split(' ')[1]; } catch { return ''; } };
async function codice(primaDi) {
  for (let i = 0; i < 50; i++) {
    const f = join(CARTELLA, 'codice.txt');
    if (existsSync(f)) {
      const [email, c] = readFileSync(f, 'utf8').trim().split(' ');
      if (c && c !== primaDi && email === EMAIL) return c;
    }
    await attendi(100);
  }
  return '';
}
async function entra(page) {
  await page.goto(`${BASE}/gestione/`, { waitUntil: 'networkidle' });
  await page.fill('#accesso-email', EMAIL);
  const prima = leggiCodice();
  await page.click('button[type=submit]');
  await page.waitForSelector('#accesso-codice', { state: 'visible' });
  await page.fill('#accesso-codice', await codice(prima));
  await page.waitForSelector('.g-guscio', { timeout: 8000 });
}

// le API, dalla pagina (il cookie __Host- è «secure»: le richieste di Playwright su http non lo mandano, il browser sì)
const chiama = (page, p, metodo = 'GET', corpo, intestazioni = { 'X-Gestione': '1' }) => page.evaluate(async ([p, metodo, corpo, intestazioni]) => {
  const r = await fetch(`/gestione/api/${p}`, { method: metodo, headers: { ...intestazioni, ...(corpo === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
  return { stato: r.status, x: await r.json().catch(() => ({})) };
}, [p, metodo, corpo, intestazioni]);
const prendi = (page, p) => chiama(page, p);
const cambia = (page, p, data, metodo = 'patch') => chiama(page, p, metodo.toUpperCase(), data);
// i registri del Worker sul banco (l'API locale di wrangler); null se non ci sono (sul sito di prova)
async function registri(page, numero) {
  try {
    const r = await page.request.post(`${BASE}/cdn-cgi/local/explorer/api/local/observability/query`, { data: { sql: `SELECT message FROM logs WHERE message LIKE '%non mandata%' AND message LIKE '%${numero}%'` } });
    if (!r.ok()) return null;
    return (await r.json()).result.rows.map((x) => x[0]);
  } catch { return null; }
}
const senzaStriscia = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const avviso = async (page) => { await page.waitForSelector('.g-avviso:not(.g-avviso--via)', { timeout: 6000 }).catch(() => {}); return (await page.$$eval('.g-avviso', (a) => a.map((x) => x.textContent))).join(' | '); };
const via = (page) => page.evaluate(() => document.querySelectorAll('.g-avviso').forEach((a) => a.remove()));

// i casi del banco (tools/banco/fai-ordini.mjs): per il computer e per il telefono ordini diversi
const CASI = {
  computer: { spedire: 'E-2026-000019', giaAvvisato: 'E-2026-000013', ritirare: 'E-2026-000020', richiesta: 'Laura Testa' },
  telefono: { spedire: 'E-2026-000016', giaAvvisato: null, ritirare: 'E-2026-000015', richiesta: 'Ciro Mancini' },
};
const DA_PAGARE = 'E-2026-000017', DI_PROVA = 'E-2026-000018';

// Un database su cui db/gestione-ordini.sql non è ancora stato lanciato (niente corriere né avvisato): le API degli
// ordini, delle richieste e delle vendite rispondono lo stesso, l'avanzamento si salva e l'email non parte.
async function senzaMigrazione() {
  console.log('\nsenza db/gestione-ordini.sql');
  const { build } = require('esbuild');
  const { DatabaseSync } = require('node:sqlite');
  const { mkdtempSync, rmSync } = require('node:fs');
  const { pathToFileURL } = require('node:url');
  const RADICE = join(__dirname, '..');
  const cartella = mkdtempSync(join(tmpdir(), 'endero-ordini-'));
  const mod = {};
  try {
    for (const n of ['ordini', 'richieste', 'numeri']) {
      await build({ entryPoints: [join(RADICE, `worker/gestione/${n}.mjs`)], bundle: true, format: 'esm', platform: 'neutral', outfile: join(cartella, `${n}.mjs`), logLevel: 'silent', mainFields: ['module', 'main'] });
      mod[n] = await import(pathToFileURL(join(cartella, `${n}.mjs`)));
    }
  } finally { rmSync(cartella, { recursive: true, force: true }); }
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(join(RADICE, 'db/schema.sql'), 'utf8'));
  db.exec(readFileSync(join(RADICE, 'db/gestione.sql'), 'utf8'));
  // i dati finti: quelli che nominano le colonne nuove non entrano
  for (const st of readFileSync(join(RADICE, 'tools/banco/ordini.sql'), 'utf8').split(/;\n/).map((x) => x.replace(/^--.*$/gm, '').trim()).filter(Boolean)) {
    try { db.exec(st); } catch { /* colonna che manca */ }
  }
  const colonne = db.prepare('PRAGMA table_info(ordini)').all().map((c) => c.name);
  controlla('il database di prova non ha corriere né avvisato', !colonne.includes('corriere') && !colonne.includes('avvisato'));
  const passo = (sql) => { let v = []; const p = { bind: (...x) => { v = x; return p; }, run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...v).changes) } }), first: async () => db.prepare(sql).get(...v) ?? null, all: async () => ({ results: db.prepare(sql).all(...v) }) }; return p; };
  const env = { DB: { prepare: passo, batch: (l) => Promise.all(l.map((s) => s.all())) }, SITO_DI_PROVA: '1' };
  const errori = console.error;
  console.error = () => {}; // (le righe «no such column» che il Worker scrive nei registri)
  const api = async (n, metodo, percorso, corpo) => {
    const url = new URL(`http://x/gestione/api/${n}/${percorso}`);
    const r = { env, metodo, parti: url.pathname.split('/').slice(4).filter(Boolean), url, request: new Request(url, { method: metodo, body: corpo ? JSON.stringify(corpo) : undefined }),
      gestore: { email: EMAIL, nome: 'Prova' }, registra: async () => {}, tocca: async () => {} };
    try { const risposta = await mod[n].api(r); return { stato: risposta.status, x: await risposta.clone().json().catch(() => ({})) }; } catch (e) { return { stato: 0, x: { eccezione: String(e.message) } }; }
  };
  try {
    let r = await api('ordini', 'GET', '');
    controlla('elenco degli ordini', r.stato === 200 && r.x.ordini?.length > 0, JSON.stringify(r.x).slice(0, 200));
    r = await api('ordini', 'GET', 'esporta');
    controlla('esportazione degli ordini', r.stato === 200);
    const id = db.prepare("SELECT id FROM ordini WHERE stato = 'pagato' ORDER BY n DESC").get()?.id;
    db.prepare("UPDATE ordini SET avanzamento = 'lavorazione', tracciamento = '' WHERE id = ?").run(id);
    r = await api('ordini', 'GET', id);
    controlla('scheda di un ordine', r.stato === 200 && !!r.x.ordine?.numero, JSON.stringify(r.x).slice(0, 200));
    const ritiro = r.x.ordine?.passi?.some((p) => p.id === 'pronta');
    r = await api('ordini', 'PATCH', id, ritiro ? { avanzamento: 'pronta' } : { avanzamento: 'spedito', corriere: 'BRT', tracciamento: 'ABC123' });
    controlla('avanzamento salvato (il corriere no: manca la colonna)', r.stato === 200 && r.x.ordine?.avanzamento === (ritiro ? 'pronta' : 'spedito'), JSON.stringify(r.x).slice(0, 200));
    controlla('… e l\'email al cliente non parte (non si saprebbe se è già partita)', r.x.email?.esito === 'spenta', JSON.stringify(r.x.email));
    r = await api('richieste', 'GET', '');
    controlla('elenco delle richieste', r.stato === 200 && Array.isArray(r.x.richieste));
    r = await api('numeri', 'GET', '?periodo=anno');
    controlla('vendite dell\'anno', r.stato === 200);
  } finally { console.error = errori; }
}

// ---------------------------------------------------------------- il Worker in Node, su SQLite (email finte)
const RADICE = join(__dirname, '..');
const istruzioni = (file) => readFileSync(join(RADICE, file), 'utf8').split(/;\n/).map((x) => x.replace(/^--.*$/gm, '').trim()).filter(Boolean);
/** I moduli del Worker, impacchettati con esbuild: { nome: file } oppure { nome: { codice } } (un ingresso scritto qui). */
async function costruisci(voci) {
  const { build } = require('esbuild');
  const { mkdtempSync, rmSync } = require('node:fs');
  const { pathToFileURL } = require('node:url');
  const cartella = mkdtempSync(join(tmpdir(), 'endero-ordini-'));
  const mod = {};
  try {
    for (const [n, da] of Object.entries(voci)) {
      const ingresso = typeof da === 'string' ? { entryPoints: [join(RADICE, da)] } : { stdin: { contents: da.codice, resolveDir: RADICE, sourcefile: `${n}.mjs` } };
      await build({ ...ingresso, bundle: true, format: 'esm', platform: 'neutral', outfile: join(cartella, `${n}.mjs`), logLevel: 'silent', mainFields: ['module', 'main'] });
      mod[n] = await import(pathToFileURL(join(cartella, `${n}.mjs`)));
    }
  } finally { rmSync(cartella, { recursive: true, force: true }); }
  return mod;
}
/** Un database come D1 (le stesse chiamate), su SQLite in memoria. */
function d1(db) {
  const passo = (sql) => { let v = []; const p = { bind: (...x) => { v = x; return p; }, run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...v).changes) } }), first: async () => db.prepare(sql).get(...v) ?? null, all: async () => ({ results: db.prepare(sql).all(...v) }) }; return p; };
  return { prepare: passo, batch: (l) => Promise.all(l.map((s) => s.all())) };
}
/** Una chiamata all'API di una sezione, come la fa worker/gestione/index.mjs. `voci`: dove finisce il registro. */
async function chiamaApi(modulo, env, n, metodo, percorso, corpo, voci = []) {
  const url = new URL(`http://x/gestione/api/${n}/${percorso}`);
  const r = { env, metodo, parti: url.pathname.split('/').slice(4).filter(Boolean), url, request: new Request(url, { method: metodo, body: corpo ? JSON.stringify(corpo) : undefined }),
    gestore: { email: EMAIL, nome: 'Prova' }, registra: async (v) => { voci.push(v); }, tocca: async () => {} };
  try {
    const risposta = await modulo.api(r);
    const tipo = risposta.headers.get('Content-Type') || '';
    return { stato: risposta.status, x: /json/.test(tipo) ? await risposta.json() : {}, testo: /json/.test(tipo) ? '' : await risposta.text() };
  } catch (e) { return { stato: 0, x: { eccezione: String(e.message) } }; }
}

// Il numero di spedizione corretto dopo l'email «Spedito» (revisione del 2026-12-09, conti 5): la scheda lo dice, e
// «Manda il numero corretto» rimanda l'email una volta per numero, anche con due tocchi insieme; se non parte, si
// può riprovare. Con le email «vere» finte (una chiave qualsiasi e fetch intercettato): nessuna email esce.
async function numeroCorretto() {
  console.log('\nnumero di spedizione corretto dopo l\'email (Worker in Node, email finte)');
  const { DatabaseSync } = require('node:sqlite');
  const { ordini } = await costruisci({ ordini: 'worker/gestione/ordini.mjs' });
  const nuovoDb = (migrazioni, dati = ['tools/banco/ordini.sql']) => {
    const db = new DatabaseSync(':memory:');
    for (const f of ['db/schema.sql', 'db/gestione.sql', ...migrazioni]) db.exec(readFileSync(join(RADICE, f), 'utf8'));
    for (const f of dati) for (const st of istruzioni(f)) { try { db.exec(st); } catch { /* colonna che manca */ } }
    return db;
  };
  // le email: si contano, e si può far fallire la prossima
  const mandate = [];
  let rompi = false;
  const fetchVero = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith('https://api.resend.com/')) throw new Error(`niente rete nelle prove: ${url}`);
    if (rompi) return new Response('{"errore":"finto"}', { status: 500 });
    mandate.push(JSON.parse(init.body));
    return new Response('{"id":"finta"}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const errori = console.error, log = console.log;
  try {
    console.error = () => {};
    const db = nuovoDb(['db/gestione-ordini.sql', 'db/gestione-spedizione.sql'], ['tools/banco/ordini.sql', 'tools/banco/spedizione.sql']);
    const env = { DB: d1(db), RESEND_API_KEY: 'chiave-finta' };
    const voci = [];
    const api = (metodo, percorso, corpo) => chiamaApi(ordini, env, 'ordini', metodo, percorso, corpo, voci);
    const riga = (id) => db.prepare('SELECT avanzamento, tracciamento, avvisato, avvisato_numero FROM ordini WHERE id = ?').get(id);
    const id = db.prepare("SELECT id FROM ordini WHERE numero = 'E-2026-000019'").get().id;
    db.prepare("UPDATE ordini SET avanzamento = 'lavorazione', tracciamento = '', corriere = '', avvisato = NULL, avvisato_numero = NULL WHERE id = ?").run(id);
    let r = await api('PATCH', id, { avanzamento: 'spedito', corriere: 'BRT', tracciamento: 'NUM-SBAGLIATO-1' });
    controlla('«Spedito» con le email accese: l\'email parte con il numero', r.x.email?.esito === 'partita' && mandate.length === 1 && JSON.stringify(mandate[0]).includes('NUM-SBAGLIATO-1'), JSON.stringify(r.x.email));
    controlla('… e si ricorda il numero mandato', riga(id).avvisato_numero === 'NUM-SBAGLIATO-1' && r.x.ordine.numeroVecchio === '', JSON.stringify(riga(id)));
    r = await api('PATCH', id, { tracciamento: 'NUM-GIUSTO-2' });
    controlla('numero corretto dopo l\'email: nessuna email, la scheda dice «il cliente ha il numero vecchio»', mandate.length === 1 && r.x.email === null && r.x.ordine.numeroVecchio === 'NUM-SBAGLIATO-1', JSON.stringify(r.x.ordine?.numeroVecchio));
    r = await api('GET', id);
    controlla('la scheda riaperta lo dice ancora', r.x.ordine?.numeroVecchio === 'NUM-SBAGLIATO-1' && r.x.ordine?.sitoDiProva === false);
    // due tocchi insieme su «Manda il numero corretto»: un'email sola
    const [a, b] = await Promise.all([api('POST', `${id}/numero`, {}), api('POST', `${id}/numero`, {})]);
    const esiti = [a.x.email?.esito, b.x.email?.esito].sort();
    controlla(`due tocchi insieme: un'email sola (${esiti.join(', ')})`, esiti.join() === 'gia_partita,partita' && mandate.length === 2 && JSON.stringify(mandate[1]).includes('NUM-GIUSTO-2') && !JSON.stringify(mandate[1]).includes('NUM-SBAGLIATO-1'), JSON.stringify(mandate.map((m) => m.subject)));
    controlla('… all\'indirizzo del cliente, e la scheda non lo dice più', mandate[1].to?.[0] && mandate[1].to[0] === mandate[0].to?.[0] && riga(id).avvisato_numero === 'NUM-GIUSTO-2' && (a.x.ordine.numeroVecchio || b.x.ordine.numeroVecchio) === '', JSON.stringify(riga(id)));
    // (dal 2026-12-09 il numero di spedizione non entra nel registro: è un dato della consegna del cliente)
    controlla('registro: «numero di spedizione corretto mandato al cliente», senza il numero né la sua email', voci.some((v) => /numero di spedizione corretto mandato al cliente$/.test(v.frase))
      && !JSON.stringify(voci).includes('NUM-') && !voci.some((v) => /@esempio\.it/.test(v.frase)), voci.map((v) => v.frase).join(' | '));
    r = await api('POST', `${id}/numero`, {});
    controlla('di nuovo: una volta per numero («già partita», nessuna email)', r.x.email?.esito === 'gia_partita' && mandate.length === 2);
    // se l'email non parte, il numero mandato resta quello di prima: si può riprovare
    await api('PATCH', id, { tracciamento: 'NUM-TERZO-3' });
    rompi = true;
    r = await api('POST', `${id}/numero`, {});
    rompi = false;
    controlla('email che non parte: «errore», e la scheda dice ancora il numero vecchio', r.x.email?.esito === 'errore' && riga(id).avvisato_numero === 'NUM-GIUSTO-2' && r.x.ordine.numeroVecchio === 'NUM-GIUSTO-2', JSON.stringify([r.x.email, riga(id)]));
    r = await api('POST', `${id}/numero`, {});
    controlla('riprovata: parte', r.x.email?.esito === 'partita' && mandate.length === 3 && riga(id).avvisato_numero === 'NUM-TERZO-3');
    // tornato al numero che il cliente ha già: niente da mandare
    r = await api('PATCH', id, { tracciamento: 'NUM-TERZO-3' });
    controlla('il numero uguale a quello mandato: la scheda non dice niente', r.x.ordine.numeroVecchio === '');
    // non spedito, o ritiro: niente numero da mandare
    r = await api('PATCH', id, { avanzamento: 'lavorazione' });
    r = await api('POST', `${id}/numero`, {});
    controlla('ordine non spedito: 422', r.stato === 422 && mandate.length === 3);
    const ritiro = db.prepare("SELECT id FROM ordini WHERE numero = 'E-2026-000020'").get().id;
    r = await api('POST', `${ritiro}/numero`, {});
    controlla('ordine da ritirare: 422', r.stato === 422);
    // sul sito di prova: la scheda lo sa, e niente email
    const envProva = { ...env, SITO_DI_PROVA: '1' };
    const apiProva = (metodo, percorso, corpo) => chiamaApi(ordini, envProva, 'ordini', metodo, percorso, corpo, voci);
    await api('PATCH', id, { avanzamento: 'spedito', tracciamento: 'NUM-QUARTO-4' });
    r = await apiProva('POST', `${id}/numero`, {});
    controlla('sito di prova: «spenta», nessuna email, la scheda dice sitoDiProva', r.x.email?.esito === 'spenta' && mandate.length === 3 && riga(id).avvisato_numero === 'NUM-TERZO-3' && r.x.ordine.sitoDiProva === true);
    // un database senza db/gestione-spedizione.sql: l'email «Spedito» parte lo stesso, il numero non si ricorda
    const vecchio = nuovoDb(['db/gestione-ordini.sql']);
    const envV = { DB: d1(vecchio), RESEND_API_KEY: 'chiave-finta' };
    const apiV = (metodo, percorso, corpo) => chiamaApi(ordini, envV, 'ordini', metodo, percorso, corpo, voci);
    vecchio.prepare("UPDATE ordini SET avanzamento = 'lavorazione', tracciamento = '', avvisato = NULL WHERE id = ?").run(id);
    r = await apiV('PATCH', id, { avanzamento: 'spedito', tracciamento: 'NUM-V-1' });
    controlla('senza la colonna nuova: «Spedito» manda l\'email lo stesso', r.x.email?.esito === 'partita' && mandate.length === 4, JSON.stringify(r.x));
    r = await apiV('PATCH', id, { tracciamento: 'NUM-V-2' });
    controlla('… la scheda si apre, senza «numero vecchio»', r.stato === 200 && r.x.ordine.numeroVecchio === '');
    r = await apiV('POST', `${id}/numero`, {});
    controlla('… e «Manda il numero corretto» non manda niente', r.stato === 200 && r.x.email?.esito === 'gia_partita' && mandate.length === 4);

    // conti 9: gli ordini di prova nell'esportazione e nell'elenco
    const csvDi = (t) => t.replace(/^﻿/, '').trim().split('\r\n').map((x) => x.split(';'));
    r = await api('GET', 'esporta?filtro=tutti');
    const [testa, ...righe] = csvDi(r.testo);
    const [iProva, iIncassato] = [testa.indexOf('Prova'), testa.indexOf('Incassato')];
    const diProva = righe.filter((x) => x[iProva] === 'sì'), vere = righe.filter((x) => x[iProva] !== 'sì');
    controlla(`esportazione: «Incassato» vuoto per le ${diProva.length} prove, pieno per i ${vere.length} veri`, iProva > 0 && iIncassato > 0 && diProva.length >= 1 && diProva.every((x) => x[iIncassato] === '') && vere.every((x) => /^\d[\d.]*,\d{2}$/.test(x[iIncassato])), testa.join(';'));
    r = await api('GET', 'esporta?filtro=tutti&prove=0');
    const senza = csvDi(r.testo).slice(1);
    controlla(`esportazione senza le prove: ${senza.length} righe, nessuna di prova`, senza.length === vere.length && senza.every((x) => x[iProva] !== 'sì'));
    const conProve = await api('GET', '?filtro=tutti'), senzaProve = await api('GET', '?filtro=tutti&prove=0');
    const tutti = (x) => x.filtri.find((f) => f.id === 'tutti').quanti;
    controlla(`elenco senza le prove: «Tutti» ${tutti(senzaProve.x)} invece di ${tutti(conProve.x)}, ${senzaProve.x.prove} nascoste`, tutti(conProve.x) - tutti(senzaProve.x) === senzaProve.x.prove && senzaProve.x.prove === diProva.length
      && senzaProve.x.ordini.every((o) => !o.prova) && conProve.x.prove === 0, JSON.stringify(senzaProve.x.filtri));
  } finally {
    globalThis.fetch = fetchVero;
    console.error = errori;
    console.log = log;
  }
}

// Il registro in parole (revisione del 2026-12-09, uso 5): solo ciò che è cambiato, con le etichette dei moduli, mai
// JSON né identificativi; il riferimento è il nome della cosa.
async function registroInParole() {
  console.log('\nregistro in parole (Worker in Node)');
  const { DatabaseSync } = require('node:sqlite');
  const { registro: m } = await costruisci({ registro: { codice: [
    "export { api } from './worker/gestione/registro.mjs';",
    "export { prezziDi, promoDi } from './src/configuratore/impostazioni.mjs';",
    "export { TESTI } from './worker/gestione/sito-testi.mjs';",
    "export { default as testi } from './contenuti/it/configuratore.json';",
    "export { default as promo } from './contenuti/it/promo.json';",
    "export { default as tessuti } from './contenuti/it/tessuti.json';",
  ].join('\n') } });
  const db = new DatabaseSync(':memory:');
  for (const f of ['db/schema.sql', 'db/gestione.sql', 'db/gestione-ordini.sql']) db.exec(readFileSync(join(RADICE, f), 'utf8'));
  for (const st of istruzioni('tools/banco/ordini.sql')) { try { db.exec(st); } catch { /* */ } }
  const env = { DB: d1(db) };
  const voce = async (cosa, rif, prima, dopo, frase = 'Una modifica') => {
    const testo = (v) => (v === undefined ? null : typeof v === 'string' ? v : JSON.stringify(v));
    const { lastInsertRowid } = db.prepare('INSERT INTO registro (email, cosa, rif, frase, prima, dopo) VALUES (?, ?, ?, ?, ?, ?)').run(EMAIL, cosa, rif, frase, testo(prima), testo(dopo));
    const r = await chiamaApi(m, env, 'registro', 'GET', String(lastInsertRowid));
    return r.x.voce || { errore: r };
  };
  const scritte = (v) => (v.righe || []).map((x) => (x.prima === null ? `${x.etichetta}: ${x.dopo}` : x.dopo === null ? `${x.etichetta}: ${x.prima}` : `${x.etichetta}: ${x.prima || '—'} → ${x.dopo || '—'}`));
  const pulite = [];
  const prova = (nome, v, attese, riferimento) => {
    const s = scritte(v);
    pulite.push(...s, v.riferimento || '');
    controlla(`${nome}: ${s.join(' · ') || '(niente)'}`, JSON.stringify(s) === JSON.stringify(attese) && (riferimento === undefined || v.riferimento === riferimento), `atteso ${attese.join(' · ')} · riferimento «${v.riferimento}»`);
  };
  // i prezzi: 40 caselle, una sola cambiata
  const p = m.prezziDi(m.testi);
  prova('prezzi', await voce('configuratore', 'prezzi', p, { ...p, base: p.base + 5 }), [`Prezzo di partenza: ${p.base} € → ${p.base + 5} €`], 'Prezzi');
  // un prodotto: prezzo, sul sito, foto (contate, mai i nomi dei file)
  db.exec("INSERT INTO categorie (id, nome) VALUES ('giacche', 'Giacche'), ('abiti', 'Abiti')");
  db.exec("INSERT INTO prodotti (id, titolo, categoria) VALUES ('giacca-di-prova', 'Giacca di prova', 'giacche')");
  prova('prodotto', await voce('prodotto', 'giacca-di-prova', { categoria: 'giacche', prezzo: 12000, visibile: true, foto: ['foto-aaaaaaaaaa', 'foto-bbbbbbbbbb'] },
    { categoria: 'abiti', prezzo: 135050, visibile: false, foto: ['foto-aaaaaaaaaa', 'foto-bbbbbbbbbb', 'foto-cccccccccc'] }),
  ['Categoria: Giacche → Abiti', 'Prezzo: 120 € → 1.350,50 €', 'Sul sito: sì → no', 'Foto: 2 foto → 3 foto'], 'Giacca di prova');
  prova('categoria (il nome dal database)', await voce('categoria', 'giacche', { nome: 'Giacche', meta: '', visibile: true }, { nome: 'Giacche', meta: 'Giacche su misura a Napoli e provincia.', visibile: true }),
    ['Descrizione per Google: — → Giacche su misura a Napoli e provincia.'], 'Giacche');
  prova('prodotto tolto (nome dal prima)', await voce('prodotto', 'non-c-e-piu', { id: 'non-c-e-piu', titolo: 'Giacca finta', prezzo: null, taglie: ['S', 'M'], visibile: true, grande: false, foto: [] }, null),
    ['Titolo: Giacca finta', 'Prezzo: non si mostra', 'Taglie: S, M', 'Sul sito: sì', 'Foto grande nel lookbook: no', 'Foto: 0 foto'], 'Giacca finta');
  prova('ordine dei prodotti', await voce('prodotto', '', ['Uno', 'Due'], ['Due', 'Uno']), ['Ordine: Uno, Due → Due, Uno'], '');
  prova('codice', await voce('codice', 'NATALE26', { tipo: 'percento', valore: 10, attivo: 1, scadenza: null, usi_massimi: null, spesa_minima: 0, uno_per_cliente: 0, nota: '' },
    { tipo: 'percento', valore: 15, attivo: 1, scadenza: '2027-01-06', usi_massimi: 100, spesa_minima: 10000, uno_per_cliente: 1, nota: '' }),
  ['Sconto: −10% → −15%', 'Vale fino al: non scade → 6 gennaio 2027', 'Usi in tutto: senza limite → 100', 'Spesa minima: nessuna → 100 €', 'Uno per cliente: no → sì'], 'NATALE26');
  const pr = m.promoDi(m.promo);
  prova('promo', await voce('configuratore', 'promo', pr, { ...pr, sconto: pr.sconto + 1, barra: { ...pr.barra, testo: 'Frase nuova' } }),
    [`Sconto (%): ${pr.sconto}% → ${pr.sconto + 1}%`, `Frase: ${pr.barra.testo} → Frase nuova`], 'Promo e barra');
  const pers = m.testi.scheda.camicia.campi.find((c) => c.personalizzazione);
  prova('personalizzazione spenta', await voce('configuratore', 'scelte', { personalizzazioni_spente: [], colli_spenti: [] }, { personalizzazioni_spente: [pers.nome], colli_spenti: [] }), [`${pers.etichetta}: accesa → spenta`], 'Personalizzazioni, colli e consegne');
  prova('consegna spenta e nome sul sito cambiato', await voce('configuratore', 'scelte', { personalizzazioni_spente: [], colli_spenti: [], consegne_spente: [] },
    { personalizzazioni_spente: [], colli_spenti: [], consegne_spente: ['ritiro'], nomi: { personalizzazioni: { [pers.nome]: 'Nome nuovo' }, colli: {} } }),
  [`${pers.etichetta}: nome sul sito: ${pers.etichetta} → Nome nuovo`, 'Consegna: Ritiro in laboratorio: accesa → spenta'], 'Personalizzazioni, colli e consegne');
  const t = m.tessuti.tessuti[0];
  prova('tessuto spento (nome del sito, non il codice)', await voce('configuratore', 'tessuti', { spenti: [] }, { spenti: [t.id] }), [`${t.nome}: acceso → spento`], 'Tessuti');
  prova('tessuto con il nome sul sito nuovo', await voce('configuratore', 'tessuti', { spenti: [], nomi: {} }, { spenti: [], nomi: { [t.id]: 'Tessuto nuovo' } }), [`${t.nome}: nome sul sito: ${t.nome} → Tessuto nuovo`], 'Tessuti');
  const [idTesto, testoInfo] = [...m.TESTI.entries()].find(([, x]) => x.pagina === 'su-misura');
  prova('testo di una pagina', await voce('sito', 'testi', { [idTesto]: 'Prima' }, { [idTesto]: 'Dopo' }), [`Su misura · ${testoInfo.etichetta}: Prima → Dopo`], 'Testi');
  prova('orari', await voce('sito', 'orari', { lun: [], mar: [{ apre: '09:00', chiude: '18:00' }] }, { lun: [{ apre: '09:00', chiude: '13:00' }, { apre: '15:00', chiude: '19:00' }], mar: [{ apre: '09:00', chiude: '18:00' }] }),
    ['Lunedì: chiuso → 09:00–13:00, 15:00–19:00'], 'Orari');
  prova('chiusura aggiunta', await voce('sito', 'chiusure', null, { id: 'abc12345', dal: '2026-12-24', al: '2026-12-26', frase: 'Natale' }), ['Primo giorno: 24 dicembre 2026', 'Ultimo giorno: 26 dicembre 2026', 'Perché: Natale'], 'Chiusure');
  prova('domande', await voce('sito', 'domande:su-misura', [{ domanda: 'Quanto costa?', risposta: 'Poco.' }], [{ domanda: 'Quanto costa?', risposta: 'Il giusto.' }, { domanda: 'Quanto ci vuole?', risposta: 'Una settimana.' }]),
    ['Risposta a «Quanto costa?»: Poco. → Il giusto.', 'Domanda aggiunta: Quanto ci vuole?'], 'Domande frequenti · Su misura');
  prova('azienda', await voce('sito', 'azienda', { partita_iva: '00000000000' }, { partita_iva: '12345678903' }), ['Partita IVA: 00000000000 → 12345678903'], 'Azienda');
  const o = db.prepare("SELECT id, numero FROM ordini WHERE stato = 'pagato' LIMIT 1").get();
  prova('ordine (il numero dall\'id)', await voce('ordine', o.id, { avanzamento: 'lavorazione', tracciamento: '', corriere: '' }, { avanzamento: 'spedito', tracciamento: 'GLS-1', corriere: 'GLS' }),
    ['A che punto è: In lavorazione → Spedito', 'Corriere: — → GLS', 'Numero di spedizione: — → GLS-1'], o.numero);
  prova('nota su un ordine', await voce('ordine', o.id, null, { nota: 'Chiamare prima' }), ['Nota: Chiamare prima'], o.numero);
  const rq = db.prepare('SELECT id, nome, tipo FROM richieste LIMIT 1').get();
  // (il Riferimento: il numero e il tipo, come le frasi, mai il nome del cliente)
  const tipoRq = { 'presa-misure': 'presa misure', rivenditore: 'rivenditore' }[rq?.tipo] || 'messaggio';
  if (rq) prova('richiesta gestita', await voce('richiesta', String(rq.id), { gestita: false }, { gestita: true }), ['Gestita: no → sì'], `Richiesta n. ${rq.id} (${tipoRq})`);
  prova('richiesta che non c\'è più: il numero', await voce('richiesta', '999999', { gestita: false }, { gestita: true }), ['Gestita: no → sì'], 'Richiesta n. 999999');
  prova('utente spento', await voce('utenti', 'secondo@esempio.it', { email: 'secondo@esempio.it', nome: 'Secondo', attivo: 1 }, { email: 'secondo@esempio.it', nome: 'Secondo', attivo: false }), ['Può entrare: sì → no'], 'secondo@esempio.it');
  prova('accesso: niente righe', await voce('accesso', '', null, null, 'È entrato'), [], '');
  prova('un prima che non si legge: niente righe, si apre lo stesso', await voce('configuratore', 'prezzi', '{rotto', '{rotto'), [], 'Prezzi');
  prova('una cosa che non si conosce: niente righe', await voce('altro', 'x', { a: 1 }, { a: 2 }), [], '');
  controlla('nessun JSON, nessun identificativo (foto, tessuti, chiavi tecniche)', !pulite.some((x) => /[{}[\]"]|foto-[a-z0-9]{10}|\bt\d{3,4}\b|_spente|scaglione_|massimo_pezzi|\bbase\b/.test(x)), pulite.filter((x) => /[{}[\]"]|foto-|_/.test(x)).join(' | '));
}

// Le etichette del registro sono quelle dei moduli (se un modulo cambia parola, la prova lo dice).
function etichetteUguali() {
  console.log('\netichette del registro e dei moduli');
  const registro = readFileSync(join(RADICE, 'worker/gestione/registro.mjs'), 'utf8');
  const moduli = {
    'src/gestione/sezioni/prodotti.js': ['Titolo', 'Categoria', 'Prezzo', 'Descrizione', 'Taglie', 'Colori', 'Sul sito', 'Foto grande nel lookbook', 'Nome', 'Titolo della pagina', 'Testo della pagina', 'Descrizione per Google'],
    'src/gestione/sezioni/codici.js': ['Codice', 'Sconto', 'Vale fino al', 'Usi in tutto', 'Spesa minima', 'Uno per cliente', 'Nota (la vedete solo voi)'],
    'src/gestione/sezioni/promo.js': ['Promo accesa', 'Nome', 'Sconto (%)', 'Da quante camicie', 'Dal giorno', 'Fino al giorno (compreso)', 'Barra accesa', 'Etichetta', 'Frase', 'Scadenza', 'Frase corta sul telefono', 'Invito al configuratore', 'Invito corto sul telefono'],
    'src/gestione/sezioni/utenti.js': ['Email', 'Nome'],
    'src/gestione/sezioni/sito.js': ['Primo giorno', 'Ultimo giorno', 'Perché (facoltativo)'],
  };
  for (const [file, etichette] of Object.entries(moduli)) {
    const sorgente = readFileSync(join(RADICE, file), 'utf8');
    const mancano = etichette.filter((e) => !sorgente.includes(`etichetta: '${e.replace(/'/g, "\\'")}'`) || !registro.includes(`'${e.replace(/\s*\(facoltativo\)$/, '')}'`));
    controlla(`${file.split('/').pop()}: ${etichette.length} etichette uguali nel registro`, !mancano.length, mancano.join(', '));
  }
}

(async () => {
  await senzaMigrazione();
  await numeroCorretto();
  await registroInParole();
  etichetteUguali();
  const browser = await chromium.launch();
  for (const [formato, opzioni] of [['computer', { viewport: { width: 1366, height: 800 }, acceptDownloads: true }], ['telefono', { ...devices['iPhone 14'], acceptDownloads: true }]]) {
    console.log(`\n${formato}`);
    const caso = CASI[formato];
    const contesto = await browser.newContext(opzioni);
    contesto.setDefaultTimeout(8000);
    const page = await contesto.newPage();
    const errori = [];
    page.on('pageerror', (e) => errori.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/status of (400|401|403|404|422)/.test(m.text())) errori.push(m.text()); });
    // ogni modifica che parte dalla pagina, per contare i doppi clic
    const modifiche = [];
    page.on('request', (r) => { if (['PATCH', 'POST'].includes(r.method()) && /\/gestione\/api\/(ordini|richieste)\//.test(r.url())) modifiche.push(`${r.method()} ${r.url().replace(BASE, '')}`); });
    // il gesto vero: il dito sul telefono, il mouse sul computer
    const tocca = (l) => (formato === 'telefono' ? l.tap() : l.click());
    const due = async (l) => { if (formato === 'telefono') { await l.tap(); await l.tap({ force: true, timeout: 1000 }).catch(() => {}); } else await l.dblclick(); };
    await entra(page);

    // il sito pubblico prima: nessuna di queste modifiche lo cambia
    const pubbliche = ['/', '/camicie-su-misura/configuratore/'];
    const primaPubbliche = await Promise.all(pubbliche.map(async (u) => (await page.request.get(BASE + u)).text()));

    // si rimettono i casi come nei dati finti (la prova si può rilanciare)
    await cambia(page, `ordini/${caso.spedire}`, { avanzamento: formato === 'computer' ? 'nuovo' : 'lavorazione', tracciamento: '', corriere: '' });
    if (caso.giaAvvisato) await cambia(page, `ordini/${caso.giaAvvisato}`, { avanzamento: 'spedito', tracciamento: '0123456789012', corriere: 'BRT' });
    await cambia(page, `ordini/${caso.ritirare}`, { avanzamento: formato === 'computer' ? 'nuovo' : 'lavorazione' });
    await cambia(page, `ordini/${DI_PROVA}`, { avanzamento: 'nuovo' });
    const tutte = (await prendi(page, 'richieste?filtro=tutte')).x.richieste || [];
    const richiesta = tutte.find((x) => x.nome === caso.richiesta);
    if (richiesta) await cambia(page, `richieste/${richiesta.id}`, { gestita: false });

    // ---------------------------------------------------------------- l'elenco degli ordini
    await page.goto(`${BASE}/gestione/#/ordini`);
    await page.waitForSelector('.g-elenco__voce');
    const filtri = await page.$$eval('.g-filtro', (f) => f.map((x) => x.textContent));
    controlla(`elenco: i filtri (${filtri.length})`, ['Tutti', 'Nuovi', 'In lavorazione', 'Spediti o pronti', 'Consegnati o ritirati', 'Da pagare', 'Annullati'].every((n) => filtri.some((f) => f.startsWith(n))), filtri.join(', '));
    const numeri = await page.$$eval('.g-elenco__voce .go-numero', (v) => v.map((x) => x.textContent));
    controlla('elenco: i più nuovi in cima', numeri.length > 5 && numeri.every((n, i) => !i || n < numeri[i - 1]), numeri.slice(0, 5).join(', '));
    controlla('elenco «Tutti»: solo gli ordini pagati (niente da pagare né annullati)', !(await page.$('.g-elenco .g-pillola--rosso')) && !(await page.textContent('.g-elenco')).includes('Da pagare'));
    controlla('elenco: gli ordini di prova hanno la pillola PROVA', (await page.$$('.g-elenco .go-prova')).length >= 1);
    controlla('elenco: nessuna striscia di lato', await senzaStriscia(page));
    await tocca(page.locator('.g-filtro', { hasText: 'Da pagare' }));
    await page.waitForFunction(() => document.querySelector('.g-filtro[aria-selected="true"]')?.textContent.startsWith('Da pagare'));
    await page.waitForTimeout(300);
    const pillole = await page.$$eval('.g-elenco__voce', (v) => v.map((x) => x.querySelector('.g-pillola:not(.go-prova)')?.textContent));
    controlla(`filtro «Da pagare»: solo ordini da pagare (${pillole.length})`, pillole.length >= 1 && pillole.every((p) => p === 'Da pagare'), pillole.join(', '));
    await tocca(page.locator('.g-filtro', { hasText: 'Annullati' }));
    await page.waitForTimeout(500);
    const annullati = await page.$$eval('.g-elenco__voce .g-pillola', (v) => v.map((x) => x.textContent));
    controlla('filtro «Annullati»: solo annullati', annullati.length >= 1 && annullati.every((p) => p === 'Annullato'), annullati.join(', '));
    // la ricerca: per numero, per nome, e una che non trova niente
    await tocca(page.locator('.g-filtro', { hasText: 'Tutti' }));
    await page.waitForTimeout(400);
    await page.fill('.g-cerca', 'esposito');
    await page.waitForTimeout(900);
    let trovati = await page.$$eval('.g-elenco__voce', (v) => v.map((x) => x.textContent));
    controlla(`ricerca per nome «esposito»: ${trovati.length}`, trovati.length >= 1 && trovati.every((t) => /Esposito/i.test(t)), trovati.join(' | '));
    await page.fill('.g-cerca', caso.spedire);
    await page.waitForTimeout(900);
    trovati = await page.$$eval('.g-elenco__voce', (v) => v.map((x) => x.textContent));
    controlla(`ricerca per numero ${caso.spedire}`, trovati.length === 1 && trovati[0].includes(caso.spedire), trovati.join(' | '));
    await page.fill('.g-cerca', 'nessuno%_così');
    await page.waitForTimeout(900);
    controlla('ricerca senza risultati: lo dice', /Nessun ordine trovato/.test(await page.textContent('.g-schermata')));
    await page.fill('.g-cerca', '');
    await page.waitForTimeout(900);
    // esporta in Excel: il file dell'elenco che si guarda
    const [scaricato] = await Promise.all([page.waitForEvent('download'), tocca(page.locator('button', { hasText: 'Esporta in Excel' }))]);
    const csv = readFileSync(await scaricato.path(), 'utf8');
    const righe = csv.replace(/^﻿/, '').trim().split('\r\n');
    const pagati = Number((await page.textContent('.g-filtro[aria-selected="true"] .g-filtro__quanti')) || 0);
    controlla(`esporta: «${scaricato.suggestedFilename()}», una riga per ordine pagato (${righe.length - 1} su ${pagati})`, /^ordini-endero-\d{4}-\d{2}-\d{2}\.csv$/.test(scaricato.suggestedFilename()) && righe.length - 1 === pagati && /^Numero;Data;Pagamento/.test(righe[0]));
    controlla('esporta: euro con la virgola, separatore «;», segno BOM per gli accenti', csv.startsWith('﻿') && /;\d+,\d{2};/.test(csv));
    const colonne = righe[0].split(';');
    const [iProva, iIncassato] = [colonne.indexOf('Prova'), colonne.indexOf('Incassato')];
    const righeProva = righe.slice(1).map((x) => x.split(';')).filter((x) => x[iProva] === 'sì');
    controlla(`esporta: «Incassato» vuoto per le ${righeProva.length} prove`, righeProva.length >= 1 && righeProva.every((x) => x[iIncassato] === ''), righeProva.map((x) => x[iIncassato]).join(', '));
    // «Anche gli ordini di prova»: spento, l'elenco, i numeri e l'esportazione sono senza; il browser se lo ricorda
    // (la scritta dice che cosa aggiunge: in Vendite lo stesso interruttore dice «Solo ordini di prova»; revisione del 2026-12-09)
    controlla('«Anche gli ordini di prova»: la scritta accanto all\'interruttore', (await page.textContent('.go-prove label.go-interruttore')).trim() === 'Anche gli ordini di prova' && await page.getByRole('switch', { name: 'Anche gli ordini di prova', exact: true }).count() === 1);
    controlla('«Anche gli ordini di prova»: acceso all\'inizio', await page.isChecked('.go-prove input[role=switch]'));
    await tocca(page.locator('.go-prove label.go-interruttore'));
    await page.waitForFunction(() => /nascost/.test(document.querySelector('.go-prove__fuori')?.textContent || ''));
    const nascosti = await page.textContent('.go-prove__fuori');
    const senzaProve = Number(await page.textContent('.g-filtro[aria-selected="true"] .g-filtro__quanti'));
    controlla(`spento: «${nascosti}», «Tutti» ${senzaProve} invece di ${pagati}, nessuna pillola PROVA`, Number(nascosti.match(/\d+/)?.[0]) === righeProva.length && senzaProve === pagati - righeProva.length && !(await page.$('.g-elenco .go-prova')));
    const [scaricato2] = await Promise.all([page.waitForEvent('download'), tocca(page.locator('button', { hasText: 'Esporta in Excel' }))]);
    const righe2 = readFileSync(await scaricato2.path(), 'utf8').replace(/^﻿/, '').trim().split('\r\n').slice(1).map((x) => x.split(';'));
    controlla(`esporta senza le prove: ${righe2.length} righe, nessuna di prova`, righe2.length === senzaProve && righe2.every((x) => x[iProva] !== 'sì'));
    await page.reload();
    await page.waitForSelector('.g-elenco__voce');
    await page.waitForFunction(() => /nascost/.test(document.querySelector('.go-prove__fuori')?.textContent || ''));
    controlla('ricaricata la pagina: resta spento', !(await page.isChecked('.go-prove input[role=switch]')) && !(await page.$('.g-elenco .go-prova')));
    await tocca(page.locator('.go-prove label.go-interruttore'));
    await page.waitForSelector('.g-elenco .go-prova');
    controlla('riacceso: le prove tornano', (await page.textContent('.go-prove__fuori')) === '' && Number(await page.textContent('.g-filtro[aria-selected="true"] .g-filtro__quanti')) === pagati);
    controlla('elenco con l\'interruttore: nessuna striscia di lato', await senzaStriscia(page));

    // ---------------------------------------------------------------- la scheda: spedire
    await page.goto(`${BASE}/gestione/#/ordini/${caso.spedire}`);
    await page.waitForSelector('.go-passi');
    const passi = await page.$$eval('.go-passo__nome', (p) => p.map((x) => x.textContent));
    controlla(`scheda: quattro passi (${passi.join(' · ')})`, passi.join() === 'Nuovo,In lavorazione,Spedito,Consegnato');
    controlla('scheda: taglia per il reparto, camicie con i tessuti e il campione, misure, consegna, importi, note', await page.isVisible('.go-taglia') && (await page.$$('.go-tessuto__campione')).length >= 1
      && /Misure della camicia/.test(await page.textContent('.g-schermata')) && /Importi/.test(await page.textContent('.g-schermata')) && await page.isVisible('.go-note__nuova'));
    const tasti = await page.$$eval('.go-contatti a', (a) => a.map((x) => `${x.textContent} ${x.getAttribute('href')}`));
    controlla('scheda: tasti WhatsApp, Chiama ed Email', tasti.length === 3 && /wa\.me\/\d+/.test(tasti[0]) && /tel:\+\d+/.test(tasti[1]) && /mailto:.+@esempio\.it/.test(tasti[2]), tasti.join(' | '));
    controlla('scheda: nessuna striscia di lato', await senzaStriscia(page));
    if (formato === 'computer') {
      // Nuovo → In lavorazione: un tocco, senza domande
      await via(page);
      await tocca(page.locator('.go-passo__tasto', { hasText: 'In lavorazione' }));
      controlla(`«In lavorazione»: «${await avviso(page)}»`, /Salvato/.test(await avviso(page)) && await page.isVisible('.go-passo--qui >> text=In lavorazione'));
    }
    // il sito vero, imitato: le risposte del Worker ritoccate (sitoDiProva falso), per vedere che lì resta tutto com'era
    const SCHEDA = /\/gestione\/api\/ordini\/E-\d{4}-\d+$/;
    const ritocca = async (cambi) => {
      await page.unroute(SCHEDA);
      if (!cambi) return;
      await page.route(SCHEDA, async (route) => {
        const risposta = await route.fetch();
        const x = await risposta.json();
        if (x.ordine) Object.assign(x.ordine, cambi);
        await route.fulfill({ response: risposta, json: x });
      });
    };
    await ritocca({ sitoDiProva: false });
    await page.reload();
    await page.waitForSelector('.go-passi');
    await tocca(page.locator('.go-passo__tasto', { hasText: 'Spedito' }));
    await page.waitForSelector('dialog.g-finestra .go-spedisci');
    controlla('sito vero: la finestra dice a chi parte l\'email, «Spedito, manda l\'email»', /Parte un'email a .+@esempio\.it/.test(await page.textContent('dialog.g-finestra')) && (await page.textContent('dialog.g-finestra button[type=submit]')) === 'Spedito, manda l\'email', await page.textContent('dialog.g-finestra .go-email'));
    await tocca(page.locator('dialog.g-finestra .g-x'));
    await page.waitForSelector('dialog.g-finestra', { state: 'detached' });
    await ritocca(null);
    await page.reload();
    await page.waitForSelector('.go-passi');
    // «Spedito» sul sito di prova: la finestra con corriere e numero; vuoto → errore sotto la casella, senza chiamare il Worker
    await tocca(page.locator('.go-passo__tasto', { hasText: 'Spedito' }));
    await page.waitForSelector('dialog.g-finestra .go-spedisci');
    controlla('«Spedito» sul sito di prova: «Sito di prova: l\'email non parte.», tasto «Segna come spedito»', /Sito di prova: l'email non parte\./.test(await page.textContent('dialog.g-finestra .go-email')) && (await page.textContent('dialog.g-finestra button[type=submit]')) === 'Segna come spedito', await page.textContent('dialog.g-finestra .go-email'));
    if (formato === 'telefono') {
      const box = await page.locator('dialog.g-finestra').boundingBox();
      controlla('telefono: la finestra sale dal basso', box && box.y + box.height >= page.viewportSize().height - 4 && box.y > 100, JSON.stringify(box));
    }
    const primaVuoto = modifiche.length;
    await tocca(page.locator('dialog.g-finestra button[type=submit]'));
    await page.waitForTimeout(300);
    controlla('numero di spedizione vuoto: «Scrivi il numero di spedizione.», nessun salvataggio', /Scrivi il numero di spedizione/.test(await page.textContent('dialog.g-finestra .g-campo__errore')) && modifiche.length === primaVuoto);
    await page.fill('dialog.g-finestra input[list]', 'GLS');
    await page.fill('dialog.g-finestra input[id^=go-numero]', 'GLS-PROVA-0001');
    const primaDoppio = modifiche.length;
    await via(page);
    await due(page.locator('dialog.g-finestra button[type=submit]'));
    await page.waitForSelector('dialog.g-finestra', { state: 'detached' });
    const frase = await avviso(page);
    await page.waitForTimeout(500);
    controlla(`doppio tocco su «Segna come spedito»: un salvataggio solo (${modifiche.length - primaDoppio})`, modifiche.length - primaDoppio === 1, modifiche.slice(primaDoppio).join(', '));
    controlla(`sul sito di prova non sembra un guasto: «${frase}»`, frase === 'Salvato' && !(await page.$('.g-avviso--errore')));
    controlla('il secondo tocco non apre niente sotto la finestra', !(await page.$('dialog[open]')), await page.evaluate(() => document.querySelector('dialog[open]')?.className || ''));
    controlla('la scheda: «Spedito», corriere e numero', await page.isVisible('.go-passo--qui >> text=Spedito') && /GLS · GLS-PROVA-0001/.test(await page.textContent('.go-spedizione')));
    const log = await registri(page, caso.spedire);
    controlla('nei registri del Worker: l\'email «spedito» non mandata, con l\'indirizzo', log === null || log.some((m) => /spedito/.test(m) && /@esempio\.it/.test(m)), log === null ? 'registri non leggibili qui' : JSON.stringify(log));
    const rigaEmail = await page.textContent('.go-stato .go-email');
    controlla(`la scheda: una riga grigia «${rigaEmail}», niente riquadro rosso né «Manda l'email»`, /^Sul sito vero partirebbe un'email a .+@esempio\.it\.$/.test(rigaEmail) && !(await page.$('.go-email--no')) && !(await page.$('.go-stato button.g-tasto')));
    // il sito vero, imitato: l'email non partita resta in rosso con «Manda l'email»
    await ritocca({ sitoDiProva: false });
    await page.reload();
    await page.waitForSelector('.go-passi');
    controlla('sito vero: l\'email non partita resta in rosso, con «Manda l\'email»', await page.isVisible('.go-email--no') && /Manda l'email/.test(await page.textContent('.go-email--no button')));
    // … e il numero corretto dopo l'email: «Il cliente ha il numero vecchio», «Manda il numero corretto»
    const adesso = (await prendi(page, `ordini/${caso.spedire}`)).x.ordine;
    const avvisato = new Date(Date.now() - 864e5).toISOString();
    await ritocca({ sitoDiProva: false, avvisato, numeroVecchio: 'VECCHIO-0001' });
    const NUMERO = /\/gestione\/api\/ordini\/[0-9a-f]{32}\/numero$/;
    await page.route(NUMERO, (route) => route.fulfill({ json: { ok: true, ordine: { ...adesso, sitoDiProva: false, avvisato, numeroVecchio: '' }, email: { esito: 'partita', a: 'cliente@esempio.it' } } }));
    await page.reload();
    await page.waitForSelector('.go-passi');
    controlla('sito vero, numero cambiato dopo l\'email: «Il cliente ha il numero vecchio: VECCHIO-0001.»', /Il cliente ha il numero vecchio: VECCHIO-0001\./.test(await page.textContent('.go-email--vecchio')) && /Manda il numero corretto/.test(await page.textContent('.go-email--vecchio button')));
    await tocca(page.locator('.go-spedizione .g-link'));
    await page.waitForSelector('dialog.g-finestra .go-spedisci');
    controlla('«Modifica» dopo l\'email: la finestra dice che dopo si manda il numero corretto', /dopo potrai mandargli quello corretto/.test(await page.textContent('dialog.g-finestra .go-email')));
    await tocca(page.locator('dialog.g-finestra .g-x'));
    await page.waitForSelector('dialog.g-finestra', { state: 'detached' });
    const primaNumero = modifiche.length;
    await tocca(page.locator('.go-email--vecchio button'));
    await page.waitForSelector('dialog.g-dialogo');
    controlla('«Manda il numero corretto»: la conferma dice il numero e a chi', new RegExp(`Mandare il numero ${adesso.tracciamento} a .+@esempio\\.it`).test(await page.textContent('dialog.g-dialogo')), await page.textContent('dialog.g-dialogo'));
    await via(page);
    await tocca(page.locator('dialog.g-dialogo button[value=si]'));
    controlla(`mandato: «${await avviso(page)}», la riga sparisce`, /Email mandata a cliente@esempio\.it/.test(await avviso(page)) && !(await page.$('.go-email--vecchio')) && modifiche.slice(primaNumero).some((m) => /\/numero$/.test(m)));
    await page.unroute(NUMERO);
    await ritocca(null);
    await page.reload();
    await page.waitForSelector('.go-passi');
    // il registro: chi ha cambiato che cosa
    const reg = (await prendi(page, 'registro?cosa=ordine')).x.voci || [];
    controlla('registro: «Ordine …: In lavorazione → Spedito, corriere GLS, numero di spedizione cambiato», senza il numero', reg.some((v) => v.frase.includes(caso.spedire) && /→ Spedito/.test(v.frase)
      && /numero di spedizione cambiato/.test(v.frase) && v.email === EMAIL) && !JSON.stringify(reg).includes('GLS-PROVA-0001'), reg.slice(0, 3).map((v) => v.frase).join(' | '));
    await page.goto(`${BASE}/gestione/#/registro`);
    await page.waitForSelector('.g-elenco__voce');
    await tocca(page.locator('.g-filtro', { hasText: /^Ordini/ }));
    await page.waitForFunction(() => document.querySelector('.g-filtro[aria-selected="true"]')?.textContent === 'Ordini'
      && [...document.querySelectorAll('.g-elenco__voce')].length && [...document.querySelectorAll('.g-elenco__voce')].every((v) => /ordine/i.test(v.textContent)));
    await tocca(page.locator('.g-elenco__voce', { hasText: new RegExp(`${caso.spedire}: In lavorazione → Spedito`) }).first());
    await page.waitForSelector('dialog.g-finestra .go-cambi');
    const finestraReg = await page.textContent('dialog.g-finestra');
    const cambiReg = await page.$$eval('dialog.g-finestra .go-cambio', (c) => c.map((x) => x.textContent));
    controlla(`registro, la voce aperta: ${cambiReg.join(' · ')}`, cambiReg.includes('A che punto è: In lavorazione → Spedito') && cambiReg.includes('Corriere: — → GLS') && cambiReg.includes('Numero di spedizione: cambiato') && !finestraReg.includes('GLS-PROVA-0001'), cambiReg.join(' | '));
    controlla('registro: «Che cosa: Ordini», «Riferimento» il numero dell\'ordine, niente JSON', /Che cosaOrdini/.test(finestraReg) && finestraReg.includes(`Riferimento${caso.spedire}`) && !/[{}"]|avanzamento|tracciamento/.test(finestraReg), finestraReg);
    controlla('registro: nessuna striscia di lato', await senzaStriscia(page));
    await tocca(page.locator('dialog.g-finestra .g-x'));
    await page.goto(`${BASE}/gestione/#/ordini/${caso.spedire}`);
    await page.waitForSelector('.go-passi');
    // tornare indietro chiede conferma
    await tocca(page.locator('.go-passo__tasto', { hasText: 'In lavorazione' }));
    await page.waitForSelector('dialog.g-dialogo');
    controlla('tornare indietro: chiede «Tornare a «In lavorazione»?»', /Tornare a «In lavorazione»/.test(await page.textContent('dialog.g-dialogo')));
    await tocca(page.locator('dialog.g-dialogo button[value=no]'));
    await page.waitForTimeout(300);
    controlla('«Annulla»: resta «Spedito»', await page.isVisible('.go-passo--qui >> text=Spedito'));

    // ---------------------------------------------------------------- l'email una volta sola
    if (caso.giaAvvisato) {
      await page.goto(`${BASE}/gestione/#/ordini/${caso.giaAvvisato}`);
      await page.waitForSelector('.go-passi');
      controlla('ordine già avvisato: «Email al cliente mandata …»', /Email al cliente mandata/.test(await page.textContent('.go-stato')));
      await tocca(page.locator('.go-passo__tasto', { hasText: 'In lavorazione' }));
      await page.waitForSelector('dialog.g-dialogo');
      controlla('indietro: la conferma dice che l\'email non parte di nuovo', /non parte di nuovo/.test(await page.textContent('dialog.g-dialogo')));
      await tocca(page.locator('dialog.g-dialogo button[value=si]'));
      await page.waitForTimeout(600);
      await tocca(page.locator('.go-passo__tasto', { hasText: 'Spedito' }));
      await page.waitForSelector('dialog.g-finestra .go-spedisci');
      controlla('di nuovo «Spedito»: la finestra dice che era già partita', /era già partita/.test(await page.textContent('dialog.g-finestra')));
      await via(page);
      await tocca(page.locator('dialog.g-finestra button[type=submit]'));
      controlla(`salvato: «${await avviso(page)}»`, /L'email era già partita/.test(await avviso(page)));
      const l = await registri(page, caso.giaAvvisato);
      controlla('nessuna email tentata di nuovo', l === null || l.length === 0, JSON.stringify(l));
      // il numero cambiato dopo l'email: la scheda lo dice (sul sito di prova senza tasto: l'email non partirebbe)
      await tocca(page.locator('.go-spedizione .g-link'));
      await page.waitForSelector('dialog.g-finestra .go-spedisci');
      await page.fill('dialog.g-finestra input[id^=go-numero]', '0123456789099');
      await via(page);
      await tocca(page.locator('dialog.g-finestra button[type=submit]'));
      await page.waitForSelector('dialog.g-finestra', { state: 'detached' });
      await page.waitForSelector('.go-email--vecchio');
      controlla('numero corretto dopo l\'email: «Il cliente ha il numero vecchio: 0123456789012.» (sul sito di prova senza tasto)', /Il cliente ha il numero vecchio: 0123456789012\./.test(await page.textContent('.go-email--vecchio')) && !(await page.$('.go-email--vecchio button')));
      await cambia(page, `ordini/${caso.giaAvvisato}`, { tracciamento: '0123456789012' });
      await page.reload();
      await page.waitForSelector('.go-passi');
      controlla('tornato al numero mandato: la riga sparisce', !(await page.$('.go-email--vecchio')));
    }

    // ---------------------------------------------------------------- il ritiro: «Pronta da ritirare»
    await page.goto(`${BASE}/gestione/#/ordini/${caso.ritirare}`);
    await page.waitForSelector('.go-passi');
    const passiRitiro = await page.$$eval('.go-passo__nome', (p) => p.map((x) => x.textContent));
    controlla(`ritiro: i suoi passi (${passiRitiro.join(' · ')})`, passiRitiro.join() === 'Nuovo,In lavorazione,Pronta da ritirare,Ritirato');
    await tocca(page.locator('.go-passo__tasto', { hasText: 'Pronta da ritirare' }));
    await page.waitForSelector('dialog.g-dialogo');
    controlla('«Pronta da ritirare» sul sito di prova: la conferma dice che l\'email non parte, «Sì, segna»', /Sito di prova: l'email non parte/.test(await page.textContent('dialog.g-dialogo')) && (await page.textContent('dialog.g-dialogo button[value=si]')) === 'Sì, segna');
    await via(page);
    await tocca(page.locator('dialog.g-dialogo button[value=si]'));
    controlla(`segnata pronta: «${await avviso(page)}»`, (await avviso(page)) === 'Salvato' && await page.isVisible('.go-passo--qui >> text=Pronta da ritirare'));
    controlla('ritiro: una riga grigia «Sul sito vero partirebbe…»', /^Sul sito vero partirebbe un'email a /.test(await page.textContent('.go-stato .go-email')) && !(await page.$('.go-email--no')));
    const logR = await registri(page, caso.ritirare);
    controlla('nei registri: l\'email «pronta» non mandata', logR === null || logR.some((m) => /pronta/.test(m)), JSON.stringify(logR));

    // ---------------------------------------------------------------- da pagare e di prova
    await page.goto(`${BASE}/gestione/#/ordini/${DA_PAGARE}`);
    await page.waitForSelector('.go-passi');
    controlla('da pagare: i passi non si toccano, «Solo gli ordini pagati vanno avanti.»', (await page.$$eval('.go-passo__tasto', (b) => b.every((x) => x.disabled))) && /Solo gli ordini pagati vanno avanti/.test(await page.textContent('.go-stato')) && /Da pagare/.test(await page.textContent('.go-avviso-stato')));
    await page.goto(`${BASE}/gestione/#/ordini/${DI_PROVA}`);
    await page.waitForSelector('.go-passi');
    controlla('di prova: la fascia PROVA in cima con «non va cucito»', await page.isVisible('.go-avviso-prova .go-prova') && /non va cucito/.test(await page.textContent('.go-avviso-prova')));
    await via(page);
    await tocca(page.locator('.go-passo__tasto', { hasText: 'In lavorazione' }));
    controlla('di prova, ma pagato: va avanti', /Salvato/.test(await avviso(page)) && await page.isVisible('.go-passo--qui >> text=In lavorazione'));

    // ---------------------------------------------------------------- note interne
    await page.goto(`${BASE}/gestione/#/ordini/${caso.spedire}`);
    await page.waitForSelector('.go-note__nuova');
    const quanteNote = (await page.$$('.go-nota')).length;
    const primaNota = modifiche.length;
    await tocca(page.locator('.go-note__nuova button[type=submit]'));
    await page.waitForTimeout(300);
    controlla('nota vuota: «Scrivi la nota.», nessun salvataggio', /Scrivi la nota/.test(await page.textContent('.go-note__nuova .g-campo__errore')) && modifiche.length === primaNota);
    await page.fill('.go-note__nuova textarea', `Prova ${formato}: <b>non</b> è HTML`);
    await due(page.locator('.go-note__nuova button[type=submit]'));
    await page.waitForFunction((n) => document.querySelectorAll('.go-nota').length > n, quanteNote);
    await page.waitForTimeout(500);
    const note = await page.$$eval('.go-nota', (n) => n.map((x) => x.textContent));
    controlla(`doppio tocco su «Aggiungi nota»: una nota sola (${note.length - quanteNote})`, note.length - quanteNote === 1, note.join(' | '));
    controlla('la nota: testo com\'è scritto (niente HTML), chi e quando', /<b>non<\/b> è HTML/.test(note.at(-1)) && /Prova · Oggi/.test(note.at(-1)) && !(await page.$('.go-nota b')), note.at(-1));
    controlla('la casella si svuota', (await page.inputValue('.go-note__nuova textarea')) === '');

    // ---------------------------------------------------------------- richieste
    await page.goto(`${BASE}/gestione/#/richieste`);
    await page.waitForSelector('.g-elenco__voce');
    controlla('richieste: si apre su «Da gestire»', /^Da gestire/.test(await page.textContent('.g-filtro[aria-selected="true"]')) && (await page.$$eval('.g-elenco__voce', (v) => v.every((x) => /Da gestire/.test(x.textContent)))));
    controlla('richieste: nessuna striscia di lato', await senzaStriscia(page));
    await tocca(page.locator('.g-filtro', { hasText: 'Rivenditori' }));
    await page.waitForTimeout(600);
    const riv = await page.$$eval('.g-elenco__voce', (v) => v.map((x) => x.textContent));
    controlla(`filtro «Rivenditori»: ${riv.length}`, riv.length >= 1 && riv.every((t) => /Rivenditore/.test(t)), riv.join(' | '));
    const [file] = await Promise.all([page.waitForEvent('download'), tocca(page.locator('button', { hasText: 'Esporta in Excel' }))]);
    const csvR = readFileSync(await file.path(), 'utf8').replace(/^﻿/, '').trim().split('\r\n');
    controlla(`esporta le richieste del filtro: ${csvR.length - 1} righe, con le colonne dei rivenditori`, csvR.length - 1 === riv.length && /Città/.test(csvR[0]) && /^richieste-endero-/.test(file.suggestedFilename()), csvR[0]);
    await page.goto(`${BASE}/gestione/#/richieste/${richiesta?.id}`);
    await page.waitForSelector('.go-gestita');
    const testo = await page.textContent('.g-schermata');
    controlla(`richiesta di ${caso.richiesta}: i dati del modulo`, formato === 'computer' ? /Città/.test(testo) && /Salerno/.test(testo) && /Negozio o brand/.test(testo) : /Giorno preferito/.test(testo) && /Pomeriggio/.test(testo), testo.slice(0, 300));
    const contatti = await page.$$eval('.go-contatti a', (a) => a.map((x) => x.textContent));
    const pagina = formato === 'computer' ? 'Diventa rivenditore' : 'Su misura'; // (i nomi di «Pagine del sito»)
    controlla(`richiesta: «Mandata dalla pagina ${pagina}», «Da dove scrive Italia», niente indirizzi né «Collegato da»`, testo.includes(`Mandata dalla pagina${pagina}`) && testo.includes('Da dove scriveItalia') && !/Collegato da|Pagina del sito|\/camicie-su-misura\/|\/diventa-rivenditore\//.test(testo), testo.slice(-200));
    controlla('richiesta: il segnaposto delle note parla della richiesta', /chi segue la richiesta/.test(await page.getAttribute('.go-note__nuova textarea', 'placeholder')));
    controlla(`richiesta: tasti per rispondere (${contatti.join(', ')})`, formato === 'computer' ? contatti.join() === 'WhatsApp,Chiama,Email' : contatti.join() === 'WhatsApp,Chiama');
    const primaGestita = modifiche.length;
    await via(page);
    await due(page.locator('.go-gestita button'));
    await page.waitForTimeout(800);
    controlla(`doppio tocco su «Segna come gestita»: un salvataggio solo (${modifiche.length - primaGestita})`, modifiche.length - primaGestita === 1);
    controlla('segnata come gestita: la pillola e il tasto per tornare indietro', /Gestita/.test(await page.textContent('.go-gestita')) && /Rimetti da gestire/.test(await page.textContent('.go-gestita button')));
    await page.goto(`${BASE}/gestione/#/richieste`);
    await page.waitForSelector('.g-elenco, .g-vuoto');
    await tocca(page.locator('.g-filtro', { hasText: 'Da gestire' }));
    await page.waitForTimeout(600);
    controlla('non è più fra «Da gestire»', !(await page.textContent('.g-schermata')).includes(caso.richiesta));
    await page.goto(`${BASE}/gestione/#/richieste/${richiesta?.id}`);
    await page.waitForSelector('.go-gestita button');
    await tocca(page.locator('.go-gestita button'));
    await page.waitForTimeout(600);
    controlla('«Rimetti da gestire»: di nuovo da gestire', /Da gestire/.test(await page.textContent('.go-gestita')));
    await page.fill('.go-note__nuova textarea', 'Richiamato, aspetta il listino.');
    await tocca(page.locator('.go-note__nuova button[type=submit]'));
    await page.waitForFunction(() => [...document.querySelectorAll('.go-nota')].some((n) => /aspetta il listino/.test(n.textContent)));
    controlla('richiesta: nota aggiunta', true);
    const regR = (await prendi(page, 'registro?cosa=richiesta')).x.voci || [];
    controlla('registro: gestita e di nuovo da gestire, e la nota', regR.some((v) => /gestita$/.test(v.frase)) && regR.some((v) => /di nuovo da gestire/.test(v.frase)) && regR.some((v) => /Nota sulla richiesta/.test(v.frase)), regR.slice(0, 3).map((v) => v.frase).join(' | '));
    // nel registro il numero della richiesta, mai il nome del cliente né il testo delle note (revisione del 2026-12-09:
    // il registro resta, richieste e note dopo 24 mesi no)
    const regO = (await prendi(page, 'registro?cosa=ordine')).x.voci || [];
    const tuttoReg = JSON.stringify([...regR, ...regO]);
    controlla('registro: niente nome del cliente né testo delle note', regR.some((v) => new RegExp(`^Richiesta n\\. ${richiesta?.id} `).test(v.frase)) && !tuttoReg.includes(caso.richiesta) && !/aspetta il listino|non<\/b> è HTML/.test(tuttoReg), regR.slice(0, 3).map((v) => v.frase).join(' | '));
    {
      // … e nemmeno nella voce aperta: il Riferimento è «Richiesta n. 13 (rivenditore)», come le frasi
      await page.goto(`${BASE}/gestione/#/registro`);
      await page.waitForSelector('.g-elenco__voce');
      await tocca(page.locator('.g-filtro', { hasText: /^Richieste/ }));
      await page.waitForFunction(() => document.querySelector('.g-filtro[aria-selected="true"]')?.textContent === 'Richieste'
        && [...document.querySelectorAll('.g-elenco__voce')].length && [...document.querySelectorAll('.g-elenco__voce')].every((v) => /richiesta/i.test(v.textContent)));
      await tocca(page.locator('.g-elenco__voce', { hasText: `Nota sulla richiesta n. ${richiesta?.id}` }).first());
      await page.waitForSelector('dialog.g-finestra[open]');
      await page.waitForFunction(() => /Riferimento/.test(document.querySelector('dialog.g-finestra[open]')?.textContent || ''));
      const aperta = await page.textContent('dialog.g-finestra[open]');
      const tipo = formato === 'computer' ? 'rivenditore' : 'presa misure';
      controlla(`registro, la voce aperta della nota: «Riferimento: Richiesta n. ${richiesta?.id} (${tipo})», senza il nome`, aperta.includes(`RiferimentoRichiesta n. ${richiesta?.id} (${tipo})`) && !aperta.includes(caso.richiesta), aperta);
      await tocca(page.locator('dialog.g-finestra[open] .g-x'));
      await page.waitForSelector('dialog.g-finestra', { state: 'detached' });
    }

    // ---------------------------------------------------------------- codici: niente spazi nel codice, mentre si scrive
    await page.goto(`${BASE}/gestione/#/codici`);
    await tocca(page.locator('.g-testa button', { hasText: 'Nuovo codice' }));
    const casellaCodice = page.locator('dialog.g-finestra input[name=codice], dialog.g-finestra input').first();
    await tocca(casellaCodice);
    await page.keyboard.type('natale 26');
    controlla(`codice scritto «natale 26»: si legge «${await casellaCodice.inputValue()}»`, (await casellaCodice.inputValue()) === 'NATALE26');
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.type(' x');
    const conCursore = await casellaCodice.evaluate((c) => [c.value, c.selectionStart]);
    controlla(`uno spazio in mezzo: «${conCursore[0]}», il cursore resta dopo la X`, conCursore[0] === 'NAXTALE26' && conCursore[1] === 3, JSON.stringify(conCursore));
    await tocca(page.locator('dialog.g-finestra .g-x'));
    // (il codice scritto e non salvato: il backoffice chiede prima di chiudere, e si esce senza salvare)
    const domandaUscita = page.locator('dialog.g-dialogo[open]');
    await domandaUscita.waitFor({ state: 'visible', timeout: 2500 }).catch(() => {});
    controlla('chiudendo il codice non salvato: «Uscire senza salvare?»', /Uscire senza salvare/.test((await domandaUscita.count()) ? await domandaUscita.textContent() : ''));
    if (await domandaUscita.count()) await tocca(domandaUscita.getByRole('button', { name: 'Esci', exact: true }));
    await page.waitForSelector('dialog.g-finestra', { state: 'detached' });

    // ---------------------------------------------------------------- vendite
    await page.goto(`${BASE}/gestione/#/numeri`);
    await page.waitForSelector('.go-cifra');
    const api30 = (await prendi(page, 'numeri?periodo=30&prove=0')).x;
    const prove30 = (await prendi(page, 'numeri?periodo=30&prove=1')).x;
    const cifre = await page.$$eval('.go-cifra', (c) => c.map((x) => [x.querySelector('h2').textContent, x.querySelector('.go-cifra__valore').textContent]));
    controlla(`vendite: quattro cifre (${cifre.map((x) => x.join(' ')).join(' · ')})`, cifre.length === 4 && Number(cifre[1][1]) === api30.adesso.ordini);
    controlla('vendite: le prove contate a parte, mai insieme', api30.altre.ordini === prove30.adesso.ordini && prove30.altre.ordini === api30.adesso.ordini && prove30.adesso.ordini >= 1, `${api30.adesso.ordini} veri, ${prove30.adesso.ordini} di prova`);
    controlla('vendite: una colonna per giorno (30)', (await page.$$('.go-colonna')).length === 30);
    controlla('vendite: tessuti e colli più scelti, codici, richieste', (await page.$$('.go-classifica__voce')).length >= 3 && (await page.$$('.go-codici__voce')).length >= 1);
    controlla('vendite: si dice che ci sono ordini di prova a parte, con il nome dell\'interruttore', /ordin[ei] di prova \(.+\), contati a parte: «Solo ordini di prova»\./.test(await page.textContent('.go-numeri')), await page.textContent('.go-nota-piccola').catch(() => ''));
    controlla('vendite: l\'interruttore dice «Solo ordini di prova»', (await page.textContent('label.go-interruttore')).trim() === 'Solo ordini di prova' && await page.getByRole('switch', { name: 'Solo ordini di prova', exact: true }).count() === 1);
    controlla('vendite: nessuna striscia di lato', await senzaStriscia(page));
    await tocca(page.locator('.g-filtro', { hasText: '7 giorni' }));
    await page.waitForFunction(() => document.querySelectorAll('.go-colonna').length === 7 || document.querySelector('.go-numeri .g-vuoto, .go-andamento ~ *, .go-nota-piccola'));
    await page.waitForTimeout(400);
    controlla('«7 giorni»: il titolo lo dice', /Ultimi 7 giorni/.test(await page.textContent('.g-sotto')));
    await tocca(page.locator('.g-filtro', { hasText: '30 giorni' }));
    await page.waitForTimeout(600);
    await tocca(page.locator('label.go-interruttore'));
    await page.waitForSelector('.go-avviso-prova');
    const cifreProva = await page.$$eval('.go-cifra__valore', (c) => c.map((x) => x.textContent));
    controlla(`«Solo ordini di prova»: la fascia gialla e i numeri delle sole prove (${cifreProva[1]} ordini)`, Number(cifreProva[1]) === prove30.adesso.ordini && /Solo gli ordini di prova/.test(await page.textContent('.go-avviso-prova')));
    await tocca(page.locator('label.go-interruttore'));
    await page.waitForFunction(() => !document.querySelector('.go-avviso-prova'));
    controlla('spento: di nuovo i numeri veri', Number((await page.$$eval('.go-cifra__valore', (c) => c.map((x) => x.textContent)))[1]) === api30.adesso.ordini);
    for (const id of ['mese', 'anno']) {
      const r = (await prendi(page, `numeri?periodo=${id}`)).x;
      controlla(`periodo «${r.periodo?.nome}»: risponde, confronto con lo stesso tratto di prima`, r.ok && Date.parse(r.periodo.primaA) - Date.parse(r.periodo.primaDa) <= Date.parse(r.periodo.a) - Date.parse(r.periodo.da) + 864e5);
    }

    // ---------------------------------------------------------------- casi sbagliati, dalle API
    if (formato === 'computer') {
      let r = await cambia(page, `ordini/${caso.spedire}`, { avanzamento: 'volato' });
      controlla('uno stato che non esiste: 422', r.stato === 422, JSON.stringify(r.x));
      r = await cambia(page, `ordini/${caso.spedire}`, { avanzamento: 'pronta' });
      controlla('«pronta» per un ordine da spedire: 422', r.stato === 422);
      r = await cambia(page, `ordini/${DA_PAGARE}`, { avanzamento: 'lavorazione' });
      controlla('un ordine da pagare non va avanti: 422 «Solo gli ordini pagati…»', r.stato === 422 && /pagati/.test(r.x.errore));
      r = await cambia(page, `ordini/${caso.spedire}`, { tracciamento: '' });
      controlla('«Spedito» senza numero: 422 sotto la casella', r.stato === 422 && r.x.campo === 'tracciamento');
      r = await cambia(page, `ordini/${caso.spedire}`, { tracciamento: 'X'.repeat(500), corriere: 'C'.repeat(300) });
      controlla('un numero di 500 caratteri: tagliato a 80, il corriere a 60', r.stato === 200 && r.x.ordine.tracciamento.length === 80 && r.x.ordine.corriere.length === 60);
      await cambia(page, `ordini/${caso.spedire}`, { tracciamento: 'GLS-PROVA-0001', corriere: 'GLS' });
      r = await cambia(page, `ordini/${caso.ritirare}/email`, {}, 'post');
      controlla('«Manda l\'email» di nuovo per un ordine pronto: risponde (sul banco non parte)', r.stato === 200 && ['spenta', 'senza_email'].includes(r.x.email?.esito), JSON.stringify(r.x.email));
      r = await cambia(page, `ordini/${DA_PAGARE}/email`, {}, 'post');
      controlla('email per un ordine non pagato: 422', r.stato === 422);
      r = await cambia(page, 'ordini/E-2026-000001/note', { testo: '   ' }, 'post');
      controlla('nota di soli spazi: 422', r.stato === 422 && r.x.campo === 'testo');
      r = await cambia(page, 'ordini/E-2026-000001/note', { testo: 'n'.repeat(3000) }, 'post');
      controlla('nota di 3000 caratteri: tagliata a 2000', r.stato === 200 && r.x.note.at(-1).testo.length === 2000);
      r = await prendi(page, 'ordini/E-2026-999999');
      controlla('un ordine che non c\'è: 404', r.stato === 404);
      r = await prendi(page, 'ordini?filtro=boh&prima=abc&cerca=' + encodeURIComponent('%'.repeat(200)));
      controlla('filtro e segno sbagliati, ricerca lunga: risponde senza rompersi', r.stato === 200 && Array.isArray(r.x.ordini));
      r = await prendi(page, 'numeri?periodo=999&prove=boh');
      controlla('un periodo che non c\'è: 30 giorni', r.stato === 200 && r.x.periodo.id === '30' && r.x.prove === false);
      r = await cambia(page, `richieste/${richiesta?.id}`, { gestita: 'si' });
      controlla('«gestita» non sì/no: 400', r.stato === 400);
      r = await chiama(page, `ordini/${caso.spedire}`, 'PATCH', { avanzamento: 'nuovo' }, {});
      controlla('senza X-Gestione: rifiutato', r.stato === 403);
      // la pagina di un ordine che non c'è
      await page.goto(`${BASE}/gestione/#/ordini/E-2026-999999`);
      await page.waitForSelector('.g-vuoto');
      controlla('scheda di un ordine che non c\'è: lo dice', /Questo ordine non c'è/.test(await page.textContent('.g-vuoto')));
    }

    // il sito pubblico non è cambiato (nessuna di queste modifiche lo tocca)
    const dopoPubbliche = await Promise.all(pubbliche.map(async (u) => (await page.request.get(BASE + u)).text()));
    controlla('il sito pubblico è com\'era (pagina iniziale e configuratore)', dopoPubbliche.every((t, i) => t === primaPubbliche[i]));
    controlla('nessun errore nella pagina', errori.length === 0, errori.slice(0, 5).join('\n      '));
    await contesto.close();
  }
  await browser.close();
  console.log(`\n${passati} controlli passati, ${falliti} falliti`);
  process.exit(falliti ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
