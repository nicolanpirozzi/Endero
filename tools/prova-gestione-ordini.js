// Prova la parte «ordini» del backoffice (Ordini, Richieste, Vendite) nel browser, sul banco con i dati finti di
// tools/banco/ordini.sql: computer 1366×800 e iPhone 14, con gesti veri (clic, tocchi, doppio clic su «Salva»).
//
//   BANCO=/tmp/endero-banco-a node tools/gestione-banco.mjs 8791 --nuovo      (in un altro terminale)
//   BANCO=/tmp/endero-banco-a node tools/prova-gestione-ordini.js [indirizzo]  (di partenza http://127.0.0.1:8791)
//
// Prima di cominciare rimette gli ordini e le richieste che tocca come nei dati finti (con le API), così si può
// rilanciare sullo stesso banco. Le email al cliente sul banco non partono mai (SITO_DI_PROVA, nessuna chiave): si
// controlla la riga nei registri del Worker, letti dall'API locale di wrangler.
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

(async () => {
  await senzaMigrazione();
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
    // «Spedito»: la finestra con corriere e numero; vuoto → errore sotto la casella, senza chiamare il Worker
    await tocca(page.locator('.go-passo__tasto', { hasText: 'Spedito' }));
    await page.waitForSelector('dialog.g-finestra .go-spedisci');
    controlla('«Spedito»: la finestra dice a chi parte l\'email', /Parte un'email a .+@esempio\.it/.test(await page.textContent('dialog.g-finestra')), await page.textContent('dialog.g-finestra .go-email'));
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
    controlla(`doppio tocco su «Spedito, manda l'email»: un salvataggio solo (${modifiche.length - primaDoppio})`, modifiche.length - primaDoppio === 1, modifiche.slice(primaDoppio).join(', '));
    controlla(`sul banco l'email non parte: «${frase}»`, /Qui le email non partono/.test(frase));
    controlla('la scheda: «Spedito», corriere e numero', await page.isVisible('.go-passo--qui >> text=Spedito') && /GLS · GLS-PROVA-0001/.test(await page.textContent('.go-spedizione')));
    const log = await registri(page, caso.spedire);
    controlla('nei registri del Worker: l\'email «spedito» non mandata, con l\'indirizzo', log === null || log.some((m) => /spedito/.test(m) && /@esempio\.it/.test(m)), log === null ? 'registri non leggibili qui' : JSON.stringify(log));
    controlla('la scheda dice che l\'email non è partita e offre «Manda l\'email»', await page.isVisible('.go-email--no') && await page.isVisible('.go-email--no button'));
    // «Manda l'email»: la conferma dice a chi
    await tocca(page.locator('.go-email--no button'));
    await page.waitForSelector('dialog.g-dialogo');
    controlla('«Manda l\'email»: la conferma dice l\'indirizzo', /Mandare l'email a .+@esempio\.it/.test(await page.textContent('dialog.g-dialogo')));
    await via(page);
    await tocca(page.locator('dialog.g-dialogo button[value=si]'));
    controlla(`rimandata: «${await avviso(page)}»`, /Qui le email non partono/.test(await avviso(page)) && !/Salvato/.test(await avviso(page)));
    // il registro: chi ha cambiato che cosa
    const reg = (await prendi(page, 'registro?cosa=ordine')).x.voci || [];
    controlla('registro: «Ordine …: In lavorazione → Spedito, spedizione GLS …»', reg.some((v) => v.frase.includes(caso.spedire) && /→ Spedito/.test(v.frase) && /GLS-PROVA-0001/.test(v.frase) && v.email === EMAIL), reg.slice(0, 3).map((v) => v.frase).join(' | '));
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
    }

    // ---------------------------------------------------------------- il ritiro: «Pronta da ritirare»
    await page.goto(`${BASE}/gestione/#/ordini/${caso.ritirare}`);
    await page.waitForSelector('.go-passi');
    const passiRitiro = await page.$$eval('.go-passo__nome', (p) => p.map((x) => x.textContent));
    controlla(`ritiro: i suoi passi (${passiRitiro.join(' · ')})`, passiRitiro.join() === 'Nuovo,In lavorazione,Pronta da ritirare,Ritirato');
    await tocca(page.locator('.go-passo__tasto', { hasText: 'Pronta da ritirare' }));
    await page.waitForSelector('dialog.g-dialogo');
    controlla('«Pronta da ritirare»: la conferma dice a chi parte l\'email, con indirizzo e orari', /Parte un'email a .+@esempio\.it con indirizzo e orari/.test(await page.textContent('dialog.g-dialogo')));
    await via(page);
    await tocca(page.locator('dialog.g-dialogo button[value=si]'));
    controlla(`segnata pronta: «${await avviso(page)}»`, /Qui le email non partono/.test(await avviso(page)) && await page.isVisible('.go-passo--qui >> text=Pronta da ritirare'));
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
    controlla('vendite: si dice che ci sono ordini di prova a parte', /ordin[ei] di prova/.test(await page.textContent('.go-numeri')));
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
    controlla(`«Mostra le prove»: la fascia gialla e i numeri delle sole prove (${cifreProva[1]} ordini)`, Number(cifreProva[1]) === prove30.adesso.ordini && /Solo gli ordini di prova/.test(await page.textContent('.go-avviso-prova')));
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
