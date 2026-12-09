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
    // (le risposte 401, 422 e 429 sono attese: prima di entrare, il codice sbagliato, un altro codice chiesto troppo presto)
    page.on('console', (m) => { if (m.type() === 'error' && !/status of (401|422|429)/.test(m.text())) errori.push(m.text()); });

    // senza accesso le API rispondono 401, e senza X-Gestione 403
    let r = await page.request.get(`${BASE}/gestione/api/utenti`, { headers: { 'X-Gestione': '1' } });
    controlla('senza accesso: 401', r.status() === 401, String(r.status()));
    r = await page.request.get(`${BASE}/gestione/api/accesso/io`);
    controlla('senza X-Gestione: rifiutato', r.status() === 403, String(r.status()));
    // un'email che non può entrare riceve la stessa risposta, e nessun codice; anche chiedendone un altro subito
    // (un'email per formato: la seconda richiesta della stessa email entro un minuto ha il suo «Aspetta un minuto»)
    const prima = leggiCodice();
    const estraneo = `estraneo-${formato}@esempio.it`;
    const chiedi = (e) => page.request.post(`${BASE}/gestione/api/accesso/codice`, { headers: { 'X-Gestione': '1', Origin: BASE }, data: { email: e } });
    r = await chiedi(estraneo);
    await attendi(300);
    controlla('un\'email sconosciuta: stessa risposta, nessun codice', r.status() === 200 && leggiCodice() === prima, `${r.status()} ${leggiCodice()}`);
    const subito = await chiedi(estraneo);
    controlla('un\'email sconosciuta, di nuovo subito: «Aspetta un minuto»', subito.status() === 429 && /Aspetta un minuto/.test((await subito.json()).errore || ''), String(subito.status()));

    // codice sbagliato
    await page.goto(`${BASE}/gestione/`, { waitUntil: 'networkidle' });
    controlla('la pagina dice di entrare con l\'email', await page.isVisible('#accesso-email'));
    controlla('nessuna striscia di lato', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.fill('#accesso-email', EMAIL);
    await page.click('button[type=submit]');
    await page.waitForSelector('#accesso-codice', { state: 'visible' });
    const partito = Date.now();
    let giusto = await codice(prima);
    const sbagliato = (c) => (c === '000000' ? '111111' : '000000');
    const errore = async () => (await page.isVisible('.g-accesso .g-campo__errore')) ? (await page.textContent('.g-accesso .g-campo__errore')) : '';
    const scrivi = async (c) => { await page.fill('#accesso-codice', c); await page.waitForTimeout(600); return errore(); };
    let sbaglio = await scrivi(sbagliato(giusto));
    controlla(`codice sbagliato: «${sbaglio}»`, /^Codice sbagliato, riprova/.test(sbaglio) && !(await page.isVisible('.g-guscio')));
    controlla('sotto il codice: «Mandami un altro codice» e «Cambia email»', await page.isVisible('button:has-text("Mandami un altro codice")') && await page.isVisible('button:has-text("Cambia email")'));
    // un altro codice entro il minuto: «Aspetta un minuto…», e il codice di prima vale ancora
    await page.click('button:has-text("Mandami un altro codice")');
    await page.waitForTimeout(600);
    sbaglio = await errore();
    controlla(`un altro codice subito: «${sbaglio}»`, /^Aspetta un minuto/.test(sbaglio) && leggiCodice() === giusto && await page.isVisible('#accesso-codice'));
    if (formato === 'computer') {
      // cinque sbagli: il codice non vale più, e lo dice
      for (let i = 0; i < 3; i++) await scrivi(sbagliato(giusto));
      sbaglio = await scrivi(sbagliato(giusto));
      controlla(`il quinto codice sbagliato: «${sbaglio}»`, /troppe volte: chiedine un altro/.test(sbaglio));
      sbaglio = await scrivi(giusto);
      controlla(`dopo cinque sbagli nemmeno quello giusto entra: «${sbaglio}»`, /troppe volte/.test(sbaglio) && !(await page.isVisible('.g-guscio')));
      // passato il minuto, «Mandami un altro codice» ne manda uno nuovo, alla stessa email
      await attendi(Math.max(0, partito + 61000 - Date.now()));
      const vecchio = giusto;
      await page.click('button:has-text("Mandami un altro codice")');
      giusto = await codice(vecchio);
      await page.waitForTimeout(300);
      const fraseAltro = await page.textContent('.g-accesso__frase');
      controlla(`un altro codice dopo il minuto: arriva («${fraseAltro}»)`, Boolean(giusto) && giusto !== vecchio && /un altro codice a prova@esempio\.it/.test(fraseAltro) && !(await errore()));
      sbaglio = await scrivi(vecchio);
      controlla(`il codice di prima non vale più: «${sbaglio}»`, /^Codice sbagliato, riprova/.test(sbaglio) && !(await page.isVisible('.g-guscio')));
    }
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
    if (formato === 'computer') {
      // cambiare il proprio nome: si salva, e il registro dice che cosa è cambiato; spegnersi da soli no, con nessun valore
      const chiama = (metodo, percorso, data) => page.evaluate(async ([metodo, percorso, data]) => {
        const r = await fetch(`/gestione/api/${percorso}`, { method: metodo, headers: { 'X-Gestione': '1', 'Content-Type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data), credentials: 'same-origin' });
        return { stato: r.status, json: await r.json().catch(() => ({})) };
      }, [metodo, percorso, data]);
      const mio = () => chiama('GET', 'utenti').then((x) => x.json.utenti.find((u) => u.io));
      const primaNome = (await mio()).nome;
      let x = await chiama('PATCH', `utenti/${EMAIL}`, { nome: 'Nome di prova cambiato' });
      const dopo = await mio();
      controlla('utenti: il proprio nome si cambia e si salva', x.stato === 200 && dopo.nome === 'Nome di prova cambiato' && dopo.attivo, `${x.stato} ${dopo.nome}`);
      const reg = (await chiama('GET', 'registro?cosa=utenti')).json.voci || [];
      controlla(`registro: «${reg[0]?.frase}»`, /^Nome di prova@esempio\.it: «.*» → «Nome di prova cambiato»$/.test(reg[0]?.frase || '') && !/Riacceso/.test(reg[0]?.frase || ''));
      const spegni = [];
      for (const v of [false, 0, null, '']) spegni.push((await chiama('PATCH', `utenti/${EMAIL}`, { attivo: v })).stato);
      controlla(`spegnersi da soli: rifiutato con false, 0, null e "" (${spegni.join(' ')})`, spegni.every((n) => n === 422) && (await mio()).attivo);
      x = await chiama('PATCH', `utenti/${EMAIL}`, { nome: primaNome });
      controlla('utenti: il nome di prima rimesso', x.stato === 200 && (await mio()).nome === primaNome);
    }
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
