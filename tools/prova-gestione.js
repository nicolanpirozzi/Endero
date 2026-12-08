// Prova il backoffice nel browser, sul banco (tools/gestione-banco.mjs) o sul sito di prova: l'accesso con il codice,
// le sezioni, computer e telefono. Per il banco: in un altro terminale `node tools/gestione-banco.mjs 8790 --nuovo`.
//
//   node tools/prova-gestione.js [indirizzo]          (di partenza http://127.0.0.1:8790)
//
// Il codice per entrare lo legge da $BANCO/codice.txt (il banco ce lo scrive).
const { chromium, devices } = require('playwright');
const { readFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

const BASE = (process.argv[2] || 'http://127.0.0.1:8790').replace(/\/$/, '');
const CARTELLA = process.env.BANCO || join(tmpdir(), 'endero-banco');
const EMAIL = 'prova@esempio.it';
let passati = 0, falliti = 0;
function controlla(nome, ok, dettaglio = '') {
  if (ok) { passati++; console.log(`  ok  ${nome}`); } else { falliti++; console.log(`  NO  ${nome}${dettaglio ? `\n      ${dettaglio}` : ''}`); }
}
const attendi = (ms) => new Promise((f) => setTimeout(f, ms));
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
const leggiCodice = () => { try { return readFileSync(join(CARTELLA, 'codice.txt'), 'utf8').trim().split(' ')[1]; } catch { return ''; } };

/** Entra con l'email e il codice. Restituisce la pagina dentro. */
async function entra(page) {
  await page.goto(`${BASE}/gestione/`, { waitUntil: 'networkidle' });
  await page.fill('#accesso-email', EMAIL);
  const prima = leggiCodice();
  await page.click('button[type=submit]');
  await page.waitForSelector('#accesso-codice', { state: 'visible' });
  const c = await codice(prima);
  await page.fill('#accesso-codice', c);
  await page.waitForSelector('.g-guscio', { timeout: 8000 }).catch(() => {});
  return c;
}

(async () => {
  const browser = await chromium.launch();
  for (const [formato, opzioni] of [['computer', { viewport: { width: 1366, height: 800 } }], ['telefono', { ...devices['iPhone 14'] }]]) {
    console.log(`\n${formato}`);
    const contesto = await browser.newContext(opzioni);
    contesto.setDefaultTimeout(6000);
    const page = await contesto.newPage();
    const errori = [];
    page.on('pageerror', (e) => errori.push(String(e)));
    // (le risposte 401 e 422 sono attese: prima di entrare, e il codice sbagliato)
    page.on('console', (m) => { if (m.type() === 'error' && !/status of (401|422)/.test(m.text())) errori.push(m.text()); });

    // senza accesso le API rispondono 401, e senza X-Gestione 403
    let r = await page.request.get(`${BASE}/gestione/api/utenti`, { headers: { 'X-Gestione': '1' } });
    controlla('senza accesso: 401', r.status() === 401, String(r.status()));
    r = await page.request.get(`${BASE}/gestione/api/accesso/io`);
    controlla('senza X-Gestione: rifiutato', r.status() === 403, String(r.status()));
    // un'email che non può entrare riceve la stessa risposta, e nessun codice
    const prima = leggiCodice();
    r = await page.request.post(`${BASE}/gestione/api/accesso/codice`, { headers: { 'X-Gestione': '1', Origin: BASE }, data: { email: 'estraneo@esempio.it' } });
    await attendi(300);
    controlla('un\'email sconosciuta: stessa risposta, nessun codice', r.status() === 200 && leggiCodice() === prima, `${r.status()} ${leggiCodice()}`);

    // codice sbagliato
    await page.goto(`${BASE}/gestione/`, { waitUntil: 'networkidle' });
    controlla('la pagina dice di entrare con l\'email', await page.isVisible('#accesso-email'));
    controlla('nessuna striscia di lato', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.fill('#accesso-email', EMAIL);
    await page.click('button[type=submit]');
    await page.waitForSelector('#accesso-codice', { state: 'visible' });
    const giusto = await codice(prima);
    await page.fill('#accesso-codice', giusto === '000000' ? '111111' : '000000');
    await page.waitForTimeout(600);
    const sbaglio = await page.textContent('.g-accesso .g-campo__errore');
    controlla(`codice sbagliato: «${sbaglio}»`, /codice/i.test(sbaglio || '') && !(await page.isVisible('.g-guscio')));
    await page.fill('#accesso-codice', giusto);
    await page.waitForSelector('.g-guscio', { timeout: 8000 }).catch(() => {});
    controlla('codice giusto: dentro', await page.isVisible('.g-guscio'));
    await page.screenshot({ path: join(CARTELLA, `dentro-${formato}.png`) });

    // le sezioni
    for (const id of ['numeri', 'ordini', 'richieste', 'prodotti', 'codici', 'configuratore', 'promo', 'sito', 'testi', 'utenti', 'registro']) {
      await page.goto(`${BASE}/gestione/#/${id}`);
      await page.waitForTimeout(400);
      const titolo = await page.textContent('.g-titolo').catch(() => '');
      controlla(`#/${id}: «${titolo}»`, !!titolo && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    // utenti: ci sono le due persone finte, io sono «Tu»
    await page.goto(`${BASE}/gestione/#/utenti`);
    await page.waitForSelector('.g-elenco__voce');
    const utenti = await page.$$eval('.g-elenco__voce', (v) => v.map((x) => x.textContent));
    controlla('utenti: le due persone, io con «Tu»', utenti.length >= 2 && utenti.some((x) => /Tu/.test(x)), JSON.stringify(utenti));
    // il registro ha l'accesso appena fatto
    await page.goto(`${BASE}/gestione/#/registro`);
    await page.waitForSelector('.g-elenco__voce');
    const voci = await page.$$eval('.g-elenco__voce', (v) => v.map((x) => x.textContent));
    controlla('registro: c\'è l\'accesso', voci.some((x) => /entrat|accesso/i.test(x)), JSON.stringify(voci.slice(0, 3)));
    // ricaricando si resta dentro (il cookie dura 30 giorni)
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(500);
    controlla('ricaricando si resta dentro', await page.isVisible('.g-guscio'));
    if (formato === 'telefono') {
      controlla('telefono: la barra in basso è in vista, il menu di lato no', await page.isVisible('.g-barra') && !(await page.isVisible('.g-menu')));
      await page.click('.g-barra__voce[aria-haspopup]');
      await page.waitForTimeout(300);
      controlla('telefono: «Altro» apre tutte le sezioni', (await page.$$('.g-altro__voce')).length >= 11);
      await page.keyboard.press('Escape');
    } else {
      controlla('computer: il menu di lato è in vista', await page.isVisible('.g-menu'));
    }
    // uscire
    if (formato === 'computer') await page.click('.g-menu__piede .g-link');
    else { await page.click('.g-barra__voce[aria-haspopup]'); await page.click('.g-altro__voce:last-child'); }
    await page.waitForTimeout(500);
    controlla('«Esci»: di nuovo l\'accesso', await page.isVisible('#accesso-email'));
    r = await page.request.get(`${BASE}/gestione/api/accesso/io`, { headers: { 'X-Gestione': '1' } });
    controlla('… e la sessione non vale più', r.status() === 401, String(r.status()));
    controlla('nessun errore nella console', !errori.length, errori.join(' | ').slice(0, 300));
    await contesto.close();
  }
  await browser.close();
  console.log(`\n${passati} controlli passati, ${falliti} falliti`);
  process.exit(falliti ? 1 : 0);
})();
