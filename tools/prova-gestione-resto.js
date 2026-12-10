// Prova il resto del backoffice, parte 1 (proprietario, 2026-12-09: «Tutto quello che è presente sul sito può essere…
// aggiornato, modificato e cancellato») sul banco, con gesti veri, su computer (1366 × 800) e su iPhone 14:
//   - «Pagina iniziale» (Prodotti): quali prodotti in «La collezione» e in che ordine, e la pagina iniziale che cambia;
//   - «Dalle foto del sito»: una foto di partenza che nessun prodotto usa, rimessa a un prodotto;
//   - una categoria con prodotti tolta insieme a loro (con le foto caricate per loro), anche l'ultima;
//   - «Togli la promo»: promo e barra spente in un tocco;
//   - Utenti: la finestra con il nome e «Togli»; togliersi da soli (si esce); deve restare un'altra persona che può
//     entrare, anche quando due persone si tolgono a vicenda nello stesso momento.
// I codici sconto tolti anche se usati sono in tools/prova-gestione-sito.js.
//
//   BANCO=<cartella> node tools/gestione-banco.mjs 8792 --nuovo        (in un altro terminale, dopo il build)
//   BANCO=<cartella> node tools/prova-gestione-resto.js http://127.0.0.1:8792
//
// Cambia il database del banco (alla fine toglie anche chi entra): si lancia su un banco nuovo (--nuovo).
const { chromium, devices } = require('playwright');
const { readFileSync, existsSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

const RADICE = join(__dirname, '..');
const BASE = (process.argv[2] || 'http://127.0.0.1:8790').replace(/\/$/, '');
const CARTELLA = process.env.BANCO || join(tmpdir(), 'endero-banco');
const EMAIL = 'prova@esempio.it', SECONDO = 'secondo@esempio.it';
const CONTESTO = JSON.parse(readFileSync(join(RADICE, 'worker/generato/contesto.json'), 'utf8'));
const DI_PARTENZA = CONTESTO.testiHome.vetrina.look;
let passati = 0, falliti = 0;
// (il Worker manda un codice nuovo alla stessa email non prima di un minuto: prima di far rientrare l'altra persona si
// aspetta che sia passato)
let secondoEntrato = 0;
async function entraSecondo(page) {
  const manca = secondoEntrato + 62000 - Date.now();
  if (manca > 0) await new Promise((f) => setTimeout(f, manca));
  await entra(page, SECONDO);
  secondoEntrato = Date.now();
}
function controlla(nome, ok, dettaglio = '') {
  if (ok) { passati++; console.log(`  ok  ${nome}`); } else { falliti++; console.log(`  NO  ${nome}${dettaglio ? `\n      ${dettaglio}` : ''}`); }
}
const attendi = (ms) => new Promise((f) => setTimeout(f, ms));
async function aspetta(prova, ms = 10000) {
  const fine = Date.now() + ms;
  let v;
  while (Date.now() < fine) { v = await prova(); if (v) return v; await attendi(300); }
  return v;
}

// ------------------------------------------------------------------ entrare
const leggiCodice = () => { try { return readFileSync(join(CARTELLA, 'codice.txt'), 'utf8').trim().split(' '); } catch { return []; } };
async function codice(email, primaDi) {
  for (let i = 0; i < 100; i++) {
    const [chi, c] = leggiCodice();
    if (c && c !== primaDi && chi === email) return c;
    await attendi(100);
  }
  return '';
}
async function entra(page, email = EMAIL) {
  await page.goto(`${BASE}/gestione/`, { waitUntil: 'networkidle' });
  await page.fill('#accesso-email', email);
  const prima = leggiCodice()[1];
  await page.click('button[type=submit]');
  await page.waitForSelector('#accesso-codice', { state: 'visible' });
  await page.fill('#accesso-codice', await codice(email, prima));
  await page.waitForSelector('.g-guscio', { timeout: 8000 });
}
/** Il database del banco, in sola lettura (wrangler in locale: mai il database vero). */
const leggiDb = (sql) => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--persist-to', CARTELLA, '--config', '.wrangler-banco.toml', '--json', '--command', sql],
  { cwd: RADICE, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))[0].results;

// ------------------------------------------------------------------ aiuti
const apiDi = (page) => async (metodo, percorso, { data, multipart } = {}) => page.evaluate(async ([metodo, percorso, data, multipart]) => {
  const intestazioni = { 'X-Gestione': '1' };
  let corpo;
  if (multipart) {
    corpo = new FormData();
    for (const [k, v] of Object.entries(multipart)) {
      if (typeof v === 'string') corpo.append(k, v);
      else corpo.append(k, new Blob([Uint8Array.from(atob(v.b64), (c) => c.charCodeAt(0))], { type: v.mimeType }), v.name);
    }
  } else if (data !== undefined) { corpo = JSON.stringify(data); intestazioni['Content-Type'] = 'application/json'; }
  const r = await fetch(`/gestione/api/${percorso}`, { method: metodo, headers: intestazioni, body: corpo, credentials: 'same-origin' });
  return { stato: r.status, json: await r.json().catch(() => ({})) };
}, [metodo, percorso, data, multipart && Object.fromEntries(Object.entries(multipart).map(([k, v]) => [k, typeof v === 'string' ? v : { name: v.name, mimeType: v.mimeType, b64: v.buffer.toString('base64') }]))]);
async function sito(page, percorso) {
  const r = await page.request.get(BASE + percorso, { maxRedirects: 0 });
  return { stato: r.status(), html: await r.text(), verso: r.headers().location || '' };
}
/** Una pagina che rimanda: `percorso` risponde 301 verso `verso`, che risponde 200 (il sito risponde già così). */
const rimanda = (page, percorso, verso) => aspetta(async () => {
  const x = await sito(page, percorso);
  return x.stato === 301 && x.verso === verso && (await sito(page, verso)).stato === 200;
});
/** La mappa del sito, con gli indirizzi relativi. */
const mappa = async (page) => [...(await sito(page, '/sitemap.xml')).html.matchAll(/<loc>https?:\/\/[^/<]+(\/[^<]*)<\/loc>/g)].map((m) => m[1]);
/** I look della vetrina della pagina iniziale («La collezione»), in ordine. */
async function vetrinaHome(page) {
  const { html } = await sito(page, '/');
  const pezzo = (html.match(/<section class="sezione sezione--griglia vetrina"[\s\S]*?<\/section>/) || [''])[0];
  return { look: [...pezzo.matchAll(/data-look="([^"]*)"/g)].map((m) => m[1]), segnaposto: /griglia__nome/.test(pezzo) && !/data-look/.test(pezzo), promo: /data-promo-barra/.test(html) };
}
const uguali = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const larghezzaPagina = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
async function aspettaAvviso(page, re, ms = 10000) {
  const trovato = await aspetta(async () => (await page.$$eval('.g-avviso:not([data-visto])', (a) => a.map((x) => x.textContent))).find((x) => re.test(x)), ms);
  await page.evaluate(() => document.querySelectorAll('.g-avviso').forEach((a) => { a.dataset.visto = '1'; }));
  return trovato;
}
const chiedeUscire = (page) => page.evaluate(() => [...document.querySelectorAll('dialog[open]')].some((d) => /modifiche non salvate/.test(d.textContent)));
async function immagine(page, w, h) {
  const b64 = await page.evaluate(([w, h]) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = '#28406e'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff'; g.font = `${Math.round(h / 8)}px sans-serif`; g.fillText('PROVA', w * 0.1, h * 0.5);
    return c.toDataURL('image/webp', 0.9).split(',')[1];
  }, [w, h]);
  return Buffer.from(b64, 'base64');
}
const foto = (page, nome) => page.screenshot({ path: join(CARTELLA, `resto-${nome}.png`) });
const titoli = (page) => page.$$eval('.c-riga .g-elenco__titolo', (x) => x.map((e) => e.textContent.trim()));

(async () => {
  const browser = await chromium.launch();

  // ================================================================== computer
  console.log('\ncomputer 1366 × 800');
  {
    const contesto = await browser.newContext({ viewport: { width: 1366, height: 800 } });
    contesto.setDefaultTimeout(8000);
    const page = await contesto.newPage();
    const api = apiDi(page);
    const errori = [];
    page.on('pageerror', (e) => errori.push(String(e)));
    // (le risposte 400, 401, 404, 409 e 422 sono attese: prima di entrare e nei casi sbagliati)
    page.on('console', (m) => { if (m.type() === 'error' && !/status of (400|401|404|409|422)/.test(m.text())) errori.push(m.text()); });

    let v = await vetrinaHome(page);
    controlla(`prima: la pagina iniziale ha i 12 look di partenza (${v.look.length})`, uguali(v.look, DI_PARTENZA), v.look.join(' '));
    await entra(page);
    let r = await api('GET', 'catalogo');
    const tutti = r.json.prodotti;
    const diFoto = (file) => tutti.find((p) => p.miniatura.includes(`/${file}-v-`));

    // ---------------------------------------------------------------- pagina iniziale
    console.log(' pagina iniziale');
    await page.goto(`${BASE}/gestione/#/prodotti`);
    await page.waitForSelector('.c-riga');
    await page.click('.g-testa__tasti button:has-text("Pagina iniziale")');
    await page.waitForFunction(() => location.hash === '#/prodotti/vetrina');
    await page.waitForSelector('.c-riga');
    let t = await titoli(page);
    const partenza = DI_PARTENZA.map((f) => diFoto(f));
    controlla(`«Pagina iniziale»: i 12 prodotti di partenza, nell'ordine della pagina iniziale (${t.length})`, uguali(t, partenza.map((p) => p?.titolo)), t.join(' | '));
    const testo = await page.textContent('body');
    controlla('«12 prodotti su 12. Per togliere tutta la sezione: Pagine del sito.»', /12 prodotti su 12\. Per togliere tutta la sezione: Pagine del sito\./.test(testo));
    await foto(page, 'vetrina-computer');
    // giù: il primo diventa il secondo, sul sito anche
    await page.click(`[data-giu="${partenza[0].id}"]`);
    await aspettaAvviso(page, /Fatto/);
    r = await api('GET', 'catalogo/vetrina');
    controlla('freccia giù: il primo passa secondo', r.json.scelti[0]?.id === partenza[1].id && r.json.scelti[1]?.id === partenza[0].id);
    controlla('… il fuoco resta sulla freccia', await page.evaluate((id) => document.activeElement?.dataset?.giu === id, partenza[0].id));
    v = await aspetta(async () => { const x = await vetrinaHome(page); return x.look[0] === DI_PARTENZA[1] ? x : null; });
    controlla('sito: nella pagina iniziale i primi due si sono scambiati', v && v.look[1] === DI_PARTENZA[0] && v.look.length === 12, v?.look.join(' '));
    // togliere il terzo: al suo posto «Tolto dalla pagina iniziale · Annulla» (revisione del 2026-12-09)
    const terzo = partenza[2];
    const xTerzo = `button[aria-label="Togli dalla pagina iniziale: ${terzo.titolo}"]`;
    const rigaTerzo = `.g-elenco__voce:has([data-giu="${terzo.id}"])`;
    const primaDelTogli = (await api('GET', 'catalogo/vetrina')).json.scelti.map((x) => x.id);
    const lookPrima = (await vetrinaHome(page)).look;
    const posto = await page.locator(rigaTerzo).boundingBox();
    await page.click(xTerzo);
    await page.waitForSelector(`.c-tolto[data-tolto="${terzo.id}"]`);
    t = await titoli(page);
    const annulla = page.locator('.c-tolto');
    controlla('«×»: tolto subito, senza conferma; al suo posto «Tolto dalla pagina iniziale» e «Annulla»', t.length === 11 && !t.includes(terzo.titolo) && !(await page.$('.g-dialogo'))
      && /Tolto dalla pagina iniziale/.test(await annulla.innerText()) && await annulla.getByRole('button', { name: `Annulla: rimetti ${terzo.titolo} nella pagina iniziale` }).isVisible());
    const qui = await annulla.boundingBox();
    controlla('… nello stesso posto e alta uguale: sotto il mouse non sale niente', posto && qui && Math.abs(qui.y - posto.y) <= 1 && Math.abs(qui.height - posto.height) <= 1, JSON.stringify({ posto, qui }));
    await foto(page, 'vetrina-annulla-computer');
    v = await aspetta(async () => { const x = await vetrinaHome(page); return x.look.length === 11 ? x : null; });
    controlla('sito: 11 look, senza quello tolto', v && !v.look.includes(DI_PARTENZA[2]));
    // «Annulla»: l'elenco di prima, nello stesso ordine, anche sul sito
    await annulla.getByRole('button', { name: /^Annulla/ }).click();
    controlla('«Annulla»: «Rimesso nella pagina iniziale»', Boolean(await aspettaAvviso(page, /Rimesso nella pagina iniziale/)));
    await page.waitForSelector('.c-tolto', { state: 'detached' }).catch(() => {});
    controlla('… l\'elenco di prima, nello stesso ordine, senza la riga di «Annulla»', uguali(await titoli(page), primaDelTogli.map((x) => tutti.find((p) => p.id === x)?.titolo)) && !(await page.$('.c-tolto'))
      && uguali((await api('GET', 'catalogo/vetrina')).json.scelti.map((x) => x.id), primaDelTogli));
    controlla('… il fuoco torna sul prodotto rimesso', await page.evaluate((id) => document.activeElement?.dataset?.giu === id || document.activeElement?.dataset?.su === id, terzo.id));
    v = await aspetta(async () => { const x = await vetrinaHome(page); return uguali(x.look, lookPrima) ? x : null; });
    controlla('sito: di nuovo i 12 look di prima, nello stesso ordine', Boolean(v));
    // con la tastiera: il fuoco va su «Annulla», e finché ci resta la riga non se ne va
    await page.focus(xTerzo);
    await page.keyboard.press('Enter');
    await page.waitForSelector(`.c-tolto[data-tolto="${terzo.id}"]`);
    controlla('tastiera: Invio sulla «×» porta il fuoco su «Annulla»', await aspetta(() => page.evaluate(() => document.activeElement?.classList.contains('c-tolto__annulla')), 3000));
    await page.waitForTimeout(7500);
    controlla('… con il fuoco su «Annulla», dopo 7 secondi la riga è ancora lì', Boolean(await page.$('.c-tolto')));
    await page.keyboard.press('Enter');
    await aspettaAvviso(page, /Rimesso nella pagina iniziale/);
    controlla('… Invio: rimesso, nello stesso ordine', uguali((await api('GET', 'catalogo/vetrina')).json.scelti.map((x) => x.id), primaDelTogli));
    // nascosto intanto: «Annulla» lo rimette lo stesso (resta nell'elenco, sul sito non si vede finché non lo riaccendi)
    await page.click(xTerzo);
    await page.waitForSelector('.c-tolto');
    await api('PATCH', `catalogo/prodotti/${terzo.id}`, { data: { visibile: false } });
    await page.click('.c-tolto__annulla');
    await aspettaAvviso(page, /Rimesso nella pagina iniziale/);
    controlla('tolto e poi nascosto: «Annulla» lo rimette al suo posto', uguali((await api('GET', 'catalogo/vetrina')).json.scelti.map((x) => x.id), primaDelTogli));
    await api('PATCH', `catalogo/prodotti/${terzo.id}`, { data: { visibile: true } });
    // senza «Annulla»: dopo qualche secondo la riga se ne va, e il prodotto resta tolto
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.c-riga');
    await page.click(xTerzo);
    await page.waitForSelector('.c-tolto');
    const da = Date.now();
    await page.mouse.move(5, 5);
    const andata = await aspetta(async () => !(await page.$('.c-tolto')), 12000);
    const dopoS = (Date.now() - da) / 1000;
    t = await titoli(page);
    controlla(`senza toccare niente la riga se ne va da sola (dopo ${dopoS.toFixed(1)} s) e il prodotto resta tolto`, andata && dopoS >= 5 && t.length === 11 && !t.includes(terzo.titolo));
    v = await aspetta(async () => { const x = await vetrinaHome(page); return x.look.length === 11 ? x : null; });
    controlla('sito: 11 look, senza quello tolto', v && !v.look.includes(DI_PARTENZA[2]));
    // aggiungere: la finestra con i prodotti sul sito non ancora scelti, per categoria
    await page.click('.g-testa__tasti button:has-text("Aggiungi")');
    await page.waitForSelector('dialog.g-finestra[open] .c-riga');
    const altri = await page.$$eval('dialog.g-finestra[open] .c-riga .g-elenco__titolo', (x) => x.map((e) => e.textContent.trim()));
    const gruppi = await page.$$eval('dialog.g-finestra[open] .c-gruppo__titolo', (x) => x.map((e) => e.textContent.trim()));
    controlla(`«Aggiungi»: i 35 prodotti non scelti, per categoria (${altri.length}; ${gruppi.join(', ')})`, altri.length === 35 && gruppi.length === 4 && altri.includes(terzo.titolo));
    const primoAltro = page.locator('dialog.g-finestra[open] .c-riga__apri').first();
    const scelto = (await primoAltro.locator('.g-elenco__titolo').textContent()).trim();
    await primoAltro.click();
    await aspettaAvviso(page, /Aggiunto/);
    await page.waitForSelector('dialog.g-finestra[open]', { state: 'detached' }).catch(() => {});
    t = await titoli(page);
    controlla('aggiunto in fondo, la finestra si chiude', t.length === 12 && t[11] === scelto && !(await page.$('dialog.g-finestra[open]')));
    const aggiunto = (await api('GET', 'catalogo/vetrina')).json.scelti[11];
    v = await aspetta(async () => { const x = await vetrinaHome(page); return x.look.length === 12 ? x : null; });
    controlla('sito: il prodotto aggiunto è l\'ultimo look', v && aggiunto?.miniatura.includes(`/${v.look[11]}-v-`), v?.look[11]);
    // al più 12
    await page.click('.g-testa__tasti button:has-text("Aggiungi")');
    controlla('con 12: «Aggiungi» dice «Al più 12 prodotti»', Boolean(await aspettaAvviso(page, /Al più 12 prodotti/)) && !(await page.$('dialog.g-finestra[open]')));
    // un prodotto nascosto resta nell'elenco, ma sul sito non si vede; riacceso torna
    const nascosto = partenza[3];
    await api('PATCH', `catalogo/prodotti/${nascosto.id}`, { data: { visibile: false } });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.c-riga');
    const riga = page.locator(`.g-elenco__voce:has(a[href="#/prodotti/${nascosto.id}"])`);
    controlla('un prodotto nascosto: resta nell\'elenco con «Nascosto: ora non si vede»', /Nascosto: ora non si vede/.test(await riga.innerText()));
    v = await aspetta(async () => { const x = await vetrinaHome(page); return x.look.length === 11 ? x : null; });
    controlla('sito: il nascosto non c\'è', v && !v.look.includes(DI_PARTENZA[3]));
    await api('PATCH', `catalogo/prodotti/${nascosto.id}`, { data: { visibile: true } });
    v = await aspetta(async () => { const x = await vetrinaHome(page); return x.look.length === 12 ? x : null; });
    controlla('sito: riacceso, torna al suo posto', v && v.look[2] === DI_PARTENZA[3], v?.look.join(' '));
    // il Worker: casi sbagliati
    const ids = (await api('GET', 'catalogo/vetrina')).json.scelti.map((x) => x.id);
    r = await api('PUT', 'catalogo/vetrina', { data: { prodotti: [] } });
    controlla(`Worker: nessun prodotto, rifiutato (${r.stato})`, r.stato === 422 && /Lascia almeno un prodotto\. Per togliere tutta la sezione: Pagine del sito\./.test(r.json.errore));
    r = await api('PUT', 'catalogo/vetrina', { data: { prodotti: [...ids, tutti.find((p) => !ids.includes(p.id)).id] } });
    controlla(`Worker: 13 prodotti, rifiutato (${r.stato})`, r.stato === 422 && /Al più 12/.test(r.json.errore));
    r = await api('PUT', 'catalogo/vetrina', { data: { prodotti: ['non-esiste'] } });
    controlla(`Worker: un prodotto che non c'è, rifiutato (${r.stato})`, r.stato === 409);
    r = await api('PUT', 'catalogo/vetrina', { data: { prodotti: [ids[0], ids[0]] } });
    controlla(`Worker: lo stesso due volte, rifiutato (${r.stato})`, r.stato === 400);
    const spento = tutti.find((p) => !ids.includes(p.id));
    await api('PATCH', `catalogo/prodotti/${spento.id}`, { data: { visibile: false } });
    r = await api('PUT', 'catalogo/vetrina', { data: { prodotti: [...ids.slice(0, 11), spento.id] } });
    controlla(`Worker: aggiungere un prodotto nascosto, rifiutato (${r.stato})`, r.stato === 422 && /non è sul sito/.test(r.json.errore));
    await api('PATCH', `catalogo/prodotti/${spento.id}`, { data: { visibile: true } });
    // l'ultimo non si toglie: per la sezione intera, Pagine del sito
    await api('PUT', 'catalogo/vetrina', { data: { prodotti: [ids[0]] } });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.c-riga');
    await page.click('.c-riga .c-foto__togli');
    controlla('con un prodotto solo, «×»: «Lascia almeno un prodotto…»', Boolean(await aspettaAvviso(page, /Lascia almeno un prodotto\. Per togliere tutta la sezione: Pagine del sito/)) && (await titoli(page)).length === 1);
    v = await aspetta(async () => { const x = await vetrinaHome(page); return x.look.length === 1 ? x : null; });
    controlla('sito: un look solo, niente segnaposto', v && !v.segnaposto);
    // scelto un prodotto solo, e poi nascosto: il sito torna ai look di partenza, e il backoffice elenca gli stessi, con
    // una frase (revisione del 2026-12-09: il backoffice diceva «Nessun prodotto» e il sito ne mostrava altri)
    const idsPartenza = partenza.map((p) => p.id);
    const fuori = tutti.find((p) => !idsPartenza.includes(p.id) && p.categoria !== 'maglieria');
    await api('PUT', 'catalogo/vetrina', { data: { prodotti: [fuori.id] } });
    await api('PATCH', `catalogo/prodotti/${fuori.id}`, { data: { visibile: false } });
    r = await api('GET', 'catalogo/vetrina');
    controlla('l\'unico scelto nascosto: il backoffice elenca i prodotti di partenza, e lo dice', r.json.ripiego === true && uguali(r.json.scelti.map((x) => x.id), idsPartenza), JSON.stringify(r.json.scelti.map((x) => x.id)));
    v = await aspetta(async () => { const x = await vetrinaHome(page); return uguali(x.look, DI_PARTENZA) ? x : null; });
    controlla('sito: i 12 look di partenza, gli stessi del backoffice', Boolean(v));
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.c-riga');
    controlla('schermata: gli stessi prodotti, e «Nessuno dei prodotti che avevi scelto è sul sito: ora la pagina iniziale mostra questi.»', uguali(await titoli(page), partenza.map((p) => p.titolo))
      && /Nessuno dei prodotti che avevi scelto è sul sito: ora la pagina iniziale mostra questi\./.test(await page.textContent('.c-vetrina__ripiego')));
    await foto(page, 'vetrina-ripiego');
    await api('PATCH', `catalogo/prodotti/${fuori.id}`, { data: { visibile: true } });
    r = await api('GET', 'catalogo/vetrina');
    controlla('riacceso: torna quello scelto, senza la frase', r.json.ripiego === false && uguali(r.json.scelti.map((x) => x.id), [fuori.id]));
    v = await aspetta(async () => { const x = await vetrinaHome(page); return x.look.length === 1 ? x : null; });
    controlla('sito: un look solo, quello scelto', v && fuori.miniatura.includes(`/${v.look[0]}-v-`), v?.look.join(' '));
    // (di nuovo un prodotto solo, poi tutti: la voce del registro qui sotto conta gli 11 aggiunti)
    await api('PUT', 'catalogo/vetrina', { data: { prodotti: [ids[0]] } });
    await api('PUT', 'catalogo/vetrina', { data: { prodotti: ids } });
    // il registro
    r = await api('GET', 'registro?cosa=prodotto');
    const vVetrina = (r.json.voci || []).filter((x) => /^Pagina iniziale: /.test(x.frase));
    controlla(`registro: «Pagina iniziale: …», al più tre cambi per frase (${vVetrina[0]?.frase})`, vVetrina.length >= 4 && /^Pagina iniziale: aggiunto «[^»]+»; aggiunto «[^»]+»; aggiunto «[^»]+»; e altri 8 cambi$/.test(vVetrina[0].frase) && vVetrina.some((x) => /tolto «/.test(x.frase)) && vVetrina.some((x) => /aggiunto «/.test(x.frase)) && vVetrina.some((x) => /ordine cambiato/.test(x.frase)));
    if (vVetrina[0]) {
      r = await api('GET', `registro/${vVetrina[0].id}`);
      controlla('registro: la voce si apre: «Pagina iniziale», con la riga «Prodotti in pagina iniziale»', r.json.voce?.riferimento === 'Pagina iniziale' && r.json.voce?.righe?.[0]?.etichetta === 'Prodotti in pagina iniziale', JSON.stringify(r.json.voce || {}).slice(0, 300));
    }

    // ---------------------------------------------------------------- dalle foto del sito
    console.log(' dalle foto del sito');
    r = await api('GET', 'catalogo/foto');
    controlla(`all'inizio tutte le foto di partenza sono di un prodotto (${r.json.foto?.length})`, r.stato === 200 && r.json.foto.length === 0);
    // A perde la sua foto (non è in pagina iniziale); B la prende dalle foto del sito
    const inVetrina = new Set(ids);
    const [A, B] = tutti.filter((p) => !inVetrina.has(p.id) && p.foto === 1 && p.categoria === 'maglieria');
    const dettA = (await api('GET', `catalogo/prodotti/${A.id}`)).json;
    const fileA = dettA.foto[0].nome;
    r = await api('DELETE', `catalogo/prodotti/${A.id}/foto/${fileA}`);
    r = await api('GET', 'catalogo/foto');
    controlla(`tolta la foto ad A: è tra le foto del sito libere (${r.json.foto.map((f) => f.nome).join(', ')})`, r.json.foto.length === 1 && r.json.foto[0].nome === fileA && /^\/foto\/collezione\//.test(r.json.foto[0].url));
    await page.goto(`${BASE}/gestione/#/prodotti/${B.id}`);
    await page.waitForSelector('.c-foto__aggiungi');
    await page.click('.c-foto__aggiungi button:has-text("Dalle foto del sito")');
    await page.waitForSelector('dialog.g-finestra[open] .c-foto__pesca');
    controlla('«Dalle foto del sito»: la finestra con la foto libera e una frase', await page.$$eval('dialog.g-finestra[open] .c-foto__pesca', (x) => x.length) === 1
      && /Toccane una per aggiungerla/.test(await page.textContent('dialog.g-finestra[open]')));
    await foto(page, 'foto-del-sito-computer');
    await page.click('dialog.g-finestra[open] .c-foto__pesca');
    controlla('toccata: «Foto aggiunta»', Boolean(await aspettaAvviso(page, /Foto aggiunta/)));
    await aspetta(async () => (await page.$$eval('.c-foto__voce', (x) => x.length)) === 2, 6000);
    let dettB = (await api('GET', `catalogo/prodotti/${B.id}`)).json;
    controlla('B ha due foto, la seconda è quella di A', dettB.foto.length === 2 && dettB.foto[1].nome === fileA && !(await page.$('dialog.g-finestra[open]')));
    let s = await aspetta(async () => { const x = await sito(page, dettB.indirizzo); return x.html.includes(`/foto/collezione/${fileA}-v-`) ? x : null; });
    controlla('sito: la foto è nella pagina di B', Boolean(s));
    await page.click('.c-foto__aggiungi button:has-text("Dalle foto del sito")');
    await page.waitForSelector('dialog.g-finestra[open] .g-vuoto');
    controlla('di nuovo: «Tutte le foto del sito sono già in un prodotto.»', /Tutte le foto del sito sono già in un prodotto\./.test(await page.textContent('dialog.g-finestra[open]')));
    await page.click('dialog.g-finestra[open] .g-x');
    r = await api('POST', `catalogo/prodotti/${A.id}/foto/sito`, { data: { nome: fileA } });
    controlla(`Worker: una foto già di un altro prodotto, rifiutata (${r.stato})`, r.stato === 409);
    r = await api('POST', `catalogo/prodotti/${A.id}/foto/sito`, { data: { nome: 'foto-abcdefghij' } });
    const r2 = await api('POST', `catalogo/prodotti/${A.id}/foto/sito`, { data: { nome: '../segreto' } });
    controlla(`Worker: una foto caricata o un nome inventato, rifiutati (${r.stato} ${r2.stato})`, r.stato === 422 && r2.stato === 422);
    r = await api('GET', 'registro?cosa=prodotto');
    controlla('registro: «foto aggiunta (dalle foto del sito)»', (r.json.voci || []).some((x) => x.frase === `«${B.titolo}»: foto aggiunta (dalle foto del sito)`));

    // ---------------------------------------------------------------- una categoria tolta con i suoi prodotti
    console.log(' categoria con i prodotti');
    r = await api('POST', 'catalogo/categorie', { data: { nome: 'Da togliere' } });
    const cat = r.json.id;
    const C = (await api('GET', 'catalogo/vetrina')).json.scelti[5];
    // (gli indirizzi di prima di B e C, e quelli nella categoria nuova)
    const indB = dettB.indirizzo, indC = (await api('GET', `catalogo/prodotti/${C.id}`)).json.indirizzo;
    const catB = indB.split('/')[2], catC = indC.split('/')[2];
    for (const p of [B, C]) await api('PATCH', `catalogo/prodotti/${p.id}`, { data: { categoria: cat } });
    const nuovoB = (await api('GET', `catalogo/prodotti/${B.id}`)).json.indirizzo;
    const webp = await immagine(page, 400, 600);
    r = await api('POST', `catalogo/prodotti/${C.id}/foto`, { multipart: { larghezza: '400', altezza: '600', file: { name: '400.webp', mimeType: 'image/webp', buffer: webp } } });
    const fotoC = r.json.nome;
    controlla(`una foto caricata per C (${r.stato})`, r.stato === 201 && (await sito(page, `/foto/collezione/${fotoC}-v-400.webp`)).stato === 200);
    r = await api('DELETE', `catalogo/categorie/${cat}`, { data: {} });
    controlla(`Worker: senza dire dove, rifiutato (${r.stato})`, r.stato === 409 && /scegli dove spostarli, o toglili insieme alla categoria/.test(r.json.errore));
    await page.goto(`${BASE}/gestione/#/prodotti/categorie`);
    await page.waitForSelector('.c-riga__apri:has-text("Da togliere")');
    await page.click('.c-riga__apri:has-text("Da togliere")');
    await page.waitForSelector('dialog.g-finestra[open] .g-modulo');
    await page.locator('dialog.g-finestra[open]').getByRole('button', { name: 'Togli', exact: true }).click();
    await page.waitForSelector('dialog.g-finestra[open] .c-due');
    const due = await page.textContent('dialog.g-finestra[open] .c-due');
    controlla('due strade: «Sposta i prodotti in» oppure «Togli anche i suoi 2 prodotti»', /Dentro ci sono 2 prodotti\./.test(due) && /Sposta i prodotti in/.test(due) && /oppure/.test(due) && /Togli anche i suoi 2 prodotti/.test(due), due);
    controlla('… nessun riquadro della pagina iniziale porta qui: niente frase sul riquadro', !/Riquadro/.test(due));
    await foto(page, 'categoria-due-strade');
    await page.click('dialog.g-finestra[open] button:has-text("Togli anche i suoi 2 prodotti")');
    await page.waitForSelector('.g-dialogo');
    const domanda = await page.textContent('.g-dialogo');
    controlla('conferma: «Togliere «Da togliere» e i suoi 2 prodotti?» … «Non si può annullare.»', /Togliere «Da togliere» e i suoi 2 prodotti\?/.test(domanda) && /I prodotti escono dal sito e dal lookbook, con le foto caricate per loro\. Non si può annullare\./.test(domanda), domanda);
    await page.click('.g-dialogo button[value=no]');
    await page.waitForTimeout(400);
    controlla('«Annulla»: niente tolto, la finestra resta', (await api('GET', `catalogo/prodotti/${C.id}`)).stato === 200 && await page.isVisible('dialog.g-finestra[open] .c-due'));
    await page.click('dialog.g-finestra[open] button:has-text("Togli anche i suoi 2 prodotti")');
    await page.waitForSelector('.g-dialogo');
    await page.click('.g-dialogo button[value=si]');
    controlla('«Togli tutto»: «Categoria tolta»', Boolean(await aspettaAvviso(page, /Categoria tolta/)));
    await page.waitForTimeout(400);
    r = await api('GET', 'catalogo');
    controlla('la categoria e i suoi due prodotti non ci sono più', !r.json.categorie.some((c) => c.id === cat) && !r.json.prodotti.some((p) => [B.id, C.id].includes(p.id)) && (await page.$$eval('.c-riga', (x) => x.length)) === 4);
    controlla('sito: la foto caricata per C non si scarica più', await aspetta(async () => (await sito(page, `/foto/collezione/${fotoC}-v-400.webp`)).stato === 404));
    // le pagine di prima rimandano: la categoria alla collezione, i prodotti alla loro categoria di prima (che c'è ancora)
    // o, nella categoria tolta, alla collezione (revisione del 2026-12-09: rispondevano «non trovata»)
    controlla(`sito: la pagina della categoria tolta rimanda (301) alla collezione`, await rimanda(page, `/collezione/${cat}/`, '/collezione/'));
    controlla(`sito: la pagina di B nella categoria tolta rimanda alla collezione (${nuovoB})`, await rimanda(page, nuovoB, '/collezione/'));
    controlla(`sito: i vecchi indirizzi di B e C rimandano alla loro categoria di prima (${indB}, ${indC})`, await rimanda(page, indB, `/collezione/${catB}/`) && await rimanda(page, indC, `/collezione/${catC}/`));
    controlla('sito: un prodotto mai esistito resta «non trovata»', (await sito(page, `/collezione/${catB}/mai-esistito-xyz/`)).stato === 404);
    controlla('sito: un indirizzo inventato sotto la categoria tolta resta «non trovata» (riprova del 2026-12-09)', (await sito(page, `/collezione/${cat}/mai-esistito-xyz/`)).stato === 404);
    const mp = await mappa(page);
    controlla(`mappa del sito: senza la categoria e i prodotti tolti (${mp.length} indirizzi)`, mp.length > 10 && mp.includes('/collezione/') && ![`/collezione/${cat}/`, nuovoB, indB, indC].some((x) => mp.includes(x)));
    const collezioneHtml = (await sito(page, '/collezione/')).html;
    controlla('nella collezione nessun link alla categoria o ai prodotti tolti', ![`/collezione/${cat}/`, nuovoB, indB, indC].some((x) => collezioneHtml.includes(`href="${x}`)));
    r = await api('GET', 'catalogo/vetrina');
    controlla('C è uscito anche dalla pagina iniziale', !r.json.scelti.some((x) => x.id === C.id) && r.json.scelti.length === 11);
    r = await api('GET', 'catalogo/foto');
    controlla(`le foto di partenza di B e C ora sono libere (${r.json.foto.length})`, r.json.foto.length === 3 && r.json.foto.some((f) => f.nome === fileA));
    r = await api('GET', 'registro?cosa=categoria');
    const vCat = (r.json.voci || []).find((x) => x.frase === 'Categoria tolta: «Da togliere» con i suoi 2 prodotti');
    controlla('registro: «Categoria tolta: «Da togliere» con i suoi 2 prodotti»', Boolean(vCat));
    if (vCat) {
      r = await api('GET', `registro/${vCat.id}`);
      controlla('registro: le righe dicono quali prodotti sono usciti con lei', (r.json.voce?.righe || []).some((x) => x.etichetta === 'Prodotti' && x.prima.includes(B.titolo) && x.dopo === null), JSON.stringify(r.json.voce?.righe || []).slice(0, 300));
    }

    // ---------------------------------------------------------------- una categoria con un riquadro in pagina iniziale
    // (revisione del 2026-12-09: togliendo o nascondendo Maglieria il riquadro restava con nome e foto; ora la finestra e
    // le conferme dicono quale riquadro e dove si cambia)
    console.log(' categoria con un riquadro in pagina iniziale');
    r = await api('GET', 'catalogo');
    controlla('Worker: Maglieria è il Riquadro 1, Giacche e cappotti il 2, le altre nessuno', r.json.categorie.find((c) => c.id === 'maglieria')?.riquadro === 1
      && r.json.categorie.find((c) => c.id === 'giacche-e-cappotti')?.riquadro === 2 && r.json.categorie.filter((c) => c.riquadro).length === 2);
    await page.goto(`${BASE}/gestione/#/prodotti/categorie`);
    await page.waitForSelector('.c-riga__apri:has-text("Maglieria")');
    await page.click('.c-riga__apri:has-text("Maglieria")');
    await page.waitForSelector('dialog.g-finestra[open] .g-modulo');
    await page.locator('dialog.g-finestra[open]').getByRole('button', { name: 'Togli', exact: true }).click();
    await page.waitForSelector('dialog.g-finestra[open] .c-due');
    const dueM = await page.textContent('dialog.g-finestra[open] .c-due');
    const FRASE_RIQUADRO = /In pagina iniziale il Riquadro 1 porta qui: porterà a tutta la collezione\. Titolo e foto del riquadro si cambiano in Pagine del sito → Pagina iniziale → La collezione\./;
    controlla('«Togli «Maglieria»»: la frase sul Riquadro 1 e dove si cambia', FRASE_RIQUADRO.test(dueM), dueM);
    await foto(page, 'categoria-riquadro');
    await page.click('dialog.g-finestra[open] .g-x');
    await page.waitForSelector('dialog.g-finestra[open]', { state: 'detached' }).catch(() => {});
    await page.locator('.g-elenco__voce', { hasText: 'Maglieria' }).locator('.c-sulsito > span').click();
    await page.waitForSelector('.g-dialogo');
    const nasc = await page.textContent('.g-dialogo');
    controlla('nascondere Maglieria: la conferma dice «intanto porterà a tutta la collezione»', /Nascondere «Maglieria»\?/.test(nasc) && /In pagina iniziale il Riquadro 1 porta qui: intanto porterà a tutta la collezione\./.test(nasc), nasc);
    await page.click('.g-dialogo button[value=no]');
    await page.waitForTimeout(400);
    controlla('… «Annulla»: Maglieria resta sul sito', (await api('GET', 'catalogo')).json.categorie.find((c) => c.id === 'maglieria')?.visibile);

    // ---------------------------------------------------------------- pagina iniziale: l'unico scelto tolto dal catalogo
    // (revisione del 2026-12-09: la scelta restava vuota, il backoffice diceva «Nessun prodotto» e il sito mostrava i look
    // di partenza)
    console.log(' pagina iniziale: l\'unico scelto tolto dal catalogo');
    const salvati = (await api('GET', 'catalogo/vetrina')).json.scelti.map((x) => x.id);
    const tuttiOra = (await api('GET', 'catalogo')).json.prodotti;
    const D = tuttiOra.find((p) => !idsPartenza.includes(p.id) && p.sulSito && p.id !== fuori.id);
    const indD = D.indirizzo, catD = indD.split('/')[2];
    await api('PUT', 'catalogo/vetrina', { data: { prodotti: [D.id] } });
    await page.goto(`${BASE}/gestione/#/prodotti/${D.id}`);
    await page.waitForSelector('.c-fondo button:has-text("Togli il prodotto")');
    await page.click('.c-fondo button:has-text("Togli il prodotto")');
    await page.waitForSelector('.g-dialogo');
    await page.click('.g-dialogo button[value=si]');
    controlla('«Togli il prodotto»: «Prodotto tolto»', Boolean(await aspettaAvviso(page, /Prodotto tolto/)));
    controlla('la scelta della pagina iniziale, rimasta vuota, si cancella', !leggiDb("SELECT chiave FROM impostazioni WHERE chiave = 'catalogo.vetrina'").length);
    r = await api('GET', 'catalogo/vetrina');
    const ora = r.json.scelti;
    v = await aspetta(async () => { const x = await vetrinaHome(page); return x.look.length === ora.length ? x : null; });
    controlla(`il backoffice elenca i prodotti che il sito mostra (${ora.length}), senza la frase`, ora.length >= 10 && r.json.ripiego === false && v && ora.every((p, i) => p.miniatura.includes(`/${v.look[i]}-v-`)), `${ora.map((p) => p.titolo).join(' | ')} / ${v?.look.join(' ')}`);
    await page.goto(`${BASE}/gestione/#/prodotti/vetrina`);
    await page.waitForSelector('.c-riga');
    controlla('schermata «Pagina iniziale»: gli stessi prodotti, niente «Nessun prodotto»', uguali(await titoli(page), ora.map((p) => p.titolo)) && !(await page.$('.g-vuoto')) && !(await page.$('.c-vetrina__ripiego')));
    controlla(`sito: la pagina del prodotto tolto rimanda alla sua categoria (${indD})`, await rimanda(page, indD, `/collezione/${catD}/`));
    controlla('mappa del sito: senza il prodotto tolto', !(await mappa(page)).includes(indD));
    await api('PUT', 'catalogo/vetrina', { data: { prodotti: salvati.filter((x) => x !== D.id) } });

    // ---------------------------------------------------------------- togli la promo
    console.log(' promo');
    v = await vetrinaHome(page);
    controlla('prima: la barra della promo è sul sito', v.promo);
    await page.goto(`${BASE}/gestione/#/promo`);
    await page.waitForSelector('.g-modulo');
    const nomePromo = page.locator('.g-campo', { hasText: 'Nome' }).first().locator('input');
    const nomeDiPrima = await nomePromo.inputValue();
    await nomePromo.fill('Promo scritta e non salvata');
    await page.click('.g-testa__tasti button:has-text("Togli la promo")');
    await page.waitForTimeout(400);
    controlla('con qualcosa di scritto: prima «Uscire senza salvare?»', await chiedeUscire(page));
    await page.click('.g-dialogo button[value=no]');
    await page.waitForTimeout(300);
    controlla('… «Resta»: niente tolto, la scritta resta', (await nomePromo.inputValue()) === 'Promo scritta e non salvata' && (await api('GET', 'configuratore/promo')).json.promo.attiva === true);
    await page.click('.g-testa__tasti button:has-text("Togli la promo")');
    await page.waitForSelector('.g-dialogo');
    await page.click('.g-dialogo button[value=si]');
    await page.waitForFunction(() => [...document.querySelectorAll('dialog[open]')].some((d) => /Togliere la promo\?/.test(d.textContent)));
    controlla('poi: «Togliere la promo? Lo sconto e la barra spariscono subito dal sito.»', /Togliere la promo\?\s*Lo sconto e la barra spariscono subito dal sito\./.test(await page.textContent('dialog[open].g-dialogo')));
    await page.click('.g-dialogo button[value=no]');
    await page.waitForTimeout(400);
    controlla('«Annulla»: la promo resta', (await api('GET', 'configuratore/promo')).json.promo.attiva === true);
    await page.click('.g-testa__tasti button:has-text("Togli la promo")');
    await page.waitForSelector('.g-dialogo');
    await page.click('.g-dialogo button[value=si]');
    controlla('«Togli»: «Promo tolta»', Boolean(await aspettaAvviso(page, /Promo tolta/)));
    r = await api('GET', 'configuratore/promo');
    controlla('promo e barra spente, il resto com\'era salvato', r.json.promo.attiva === false && r.json.promo.barra === false && r.json.promo.nome === nomeDiPrima && r.json.stato === 'spenta');
    controlla('il modulo: interruttori spenti, il nome salvato, la pillola «Spenta»', !(await page.locator('.g-campo', { hasText: 'Promo accesa' }).locator('input').isChecked())
      && !(await page.locator('.g-campo', { hasText: 'Barra accesa' }).locator('input').isChecked()) && (await nomePromo.inputValue()) === nomeDiPrima && /Spenta/.test(await page.textContent('.gc-stato')));
    v = await aspetta(async () => { const x = await vetrinaHome(page); return x.promo ? null : x; });
    controlla('sito: la barra non c\'è più', Boolean(v));
    await page.click('.g-testa__tasti button:has-text("Togli la promo")');
    controlla('di nuovo: «La promo è già tolta.»', Boolean(await aspettaAvviso(page, /La promo è già tolta/)) && !(await page.$('.g-dialogo[open]')));
    await page.goto(`${BASE}/gestione/#/numeri`);
    await page.waitForTimeout(500);
    controlla('uscendo, nessuna domanda: il modulo è com\'è salvato', !(await chiedeUscire(page)));
    r = await api('GET', 'registro?cosa=configuratore');
    controlla(`registro: «${r.json.voci?.[0]?.frase}»`, /Promo spenta; Barra spenta$/.test(r.json.voci?.[0]?.frase || ''));
    // (riaccesa per il telefono)
    const p0 = (await api('GET', 'configuratore/promo')).json.promo;
    r = await api('PUT', 'configuratore/promo', { data: { ...p0, attiva: true, barra: true } });
    controlla('riaccesa dal modulo, com\'era', r.stato === 200 && r.json.stato === 'in_corso');

    // ---------------------------------------------------------------- utenti
    console.log(' utenti');
    await page.goto(`${BASE}/gestione/#/utenti`);
    await page.waitForSelector('.g-riga-utente');
    await page.click(`.g-riga-utente button.g-elenco__tocca:has-text("${SECONDO}")`);
    await page.waitForSelector('dialog.g-finestra[open] .g-modulo');
    const fin = await page.textContent('dialog.g-finestra[open]');
    controlla('toccando la riga: la finestra con l\'email, «Nome» e «Togli»', fin.includes(SECONDO) && await page.locator('dialog.g-finestra[open] .g-campo', { hasText: 'Nome' }).isVisible()
      && await page.locator('dialog.g-finestra[open]').getByRole('button', { name: 'Togli', exact: true }).isVisible());
    await page.locator('dialog.g-finestra[open] .g-campo', { hasText: 'Nome' }).locator('input').fill('Secondo cambiato');
    await page.click('dialog.g-finestra[open] button[type=submit]');
    await page.waitForSelector('dialog.g-finestra[open]', { state: 'detached' }).catch(() => {});
    await page.waitForTimeout(500);
    controlla('il nome si salva e si vede nella riga', /Secondo cambiato/.test(await page.textContent('.g-elenco')) && (await api('GET', 'utenti')).json.utenti.find((u) => u.email === SECONDO)?.nome === 'Secondo cambiato');
    // sé stessi (revisione del 2026-12-09): deve restare un'altra persona accesa e già entrata almeno una volta (con
    // un'email scritta male rimasta sola nessuno entrava più); la conferma dice chi resta
    const TERZA = 'terza@esempio.it';
    const MAI = /Prima un'altra persona deve entrare qui almeno una volta: così si è sicuri che la sua email è giusta\./;
    const NESSUNO = /Deve restare almeno un'altra persona che può entrare\./;
    const togliMe = async () => {
      await page.click('.g-riga-utente button.g-elenco__tocca:has(.g-pillola)');
      await page.waitForSelector('dialog.g-finestra[open] .g-modulo');
      await page.locator('dialog.g-finestra[open]').getByRole('button', { name: 'Togli', exact: true }).click();
    };
    const chiudi = async () => { await page.click('dialog.g-finestra[open] .g-x').catch(() => {}); await page.waitForSelector('dialog.g-finestra[open]', { state: 'detached' }).catch(() => {}); };
    // la spiegazione in una finestra con un tasto solo, «Ho capito», sopra tutto (riprova del 2026-12-09: un avviso in
    // basso restava dietro la finestra sul telefono); vero se c'era con quella frase, poi la chiude
    const spiegazione = async (re) => {
      const d = await page.waitForSelector('dialog.g-dialogo[open]', { timeout: 8000 }).catch(() => null);
      if (!d) return false;
      const testo = await d.textContent();
      const tasti = await d.$$eval('button', (b) => b.map((x) => x.textContent.trim()));
      const sopra = await d.evaluate((el) => { const r = el.querySelector('button').getBoundingClientRect(); return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); });
      await d.$eval('button', (b) => b.click());
      await page.waitForSelector('dialog.g-dialogo[open]', { state: 'detached' }).catch(() => {});
      return re.test(testo) && tasti.length === 1 && tasti[0] === 'Ho capito' && sopra;
    };
    controlla('all\'inizio l\'altra persona non è mai entrata', !(await api('GET', 'utenti')).json.utenti.find((u) => u.email === SECONDO)?.ultimo_accesso);
    await togliMe();
    controlla('togliersi con l\'altra mai entrata: «Prima un\'altra persona deve entrare qui almeno una volta…» con «Ho capito», in vista sopra la finestra', await spiegazione(MAI));
    await chiudi();
    r = await api('DELETE', `utenti/${EMAIL}`);
    let rr2 = await api('PATCH', `utenti/${EMAIL}`, { data: { attivo: false } });
    controlla(`Worker: togliersi o spegnersi con l'altra mai entrata, rifiutato (${r.stato} ${rr2.stato})`, r.stato === 422 && MAI.test(r.json.errore) && rr2.stato === 422 && MAI.test(rr2.json.errore));
    controlla('… e si resta dentro', (await api('GET', 'utenti')).stato === 200);
    // l'altra entra una volta; una terza aggiunta e mai entrata: la conferma le nomina tutte e due
    await api('POST', 'utenti', { data: { email: TERZA, nome: '' } });
    {
      const altro = await browser.newContext({ viewport: { width: 1366, height: 800 } });
      await entraSecondo(await altro.newPage());
      await altro.close();
    }
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.g-riga-utente');
    await togliMe();
    await page.waitForSelector('.g-dialogo');
    const conf = await page.textContent('.g-dialogo');
    controlla('togliersi: «Uscirai subito e non potrai più entrare. Restano: Secondo cambiato (secondo@…); terza@…, che non è ancora entrato.»',
      /Uscirai subito e non potrai più entrare\./.test(conf) && conf.includes(`Restano: Secondo cambiato (${SECONDO}); ${TERZA}, che non è ancora entrato.`), conf);
    await foto(page, 'utenti-chi-resta');
    await page.click('.g-dialogo button[value=no]');
    await page.waitForTimeout(300);
    await chiudi();
    // spenta l'altra: resta solo la terza, mai entrata
    await page.locator('.g-elenco__voce', { hasText: SECONDO }).locator('.g-scritta-interruttore > span').click();
    await aspettaAvviso(page, /Non può più entrare/);
    await togliMe();
    controlla('con l\'altra spenta e la terza mai entrata: di nuovo «Prima un\'altra persona deve entrare…»', await spiegazione(MAI));
    await chiudi();
    r = await api('DELETE', `utenti/${EMAIL}`);
    controlla(`Worker: rifiutato anche qui (${r.stato})`, r.stato === 422 && MAI.test(r.json.errore));
    // spenta anche la terza: nessuno
    await page.locator('.g-elenco__voce', { hasText: TERZA }).locator('.g-scritta-interruttore > span').click();
    await aspettaAvviso(page, /Non può più entrare/);
    await togliMe();
    controlla('con le altre spente: «Deve restare almeno un\'altra persona che può entrare.» con «Ho capito»', await spiegazione(NESSUNO));
    await chiudi();
    r = await api('DELETE', `utenti/${EMAIL}`);
    rr2 = await api('PATCH', `utenti/${EMAIL}`, { data: { attivo: false } });
    controlla(`Worker: togliersi o spegnersi senza nessun altro, rifiutato (${r.stato} ${rr2.stato})`, r.stato === 422 && NESSUNO.test(r.json.errore) && rr2.stato === 422 && NESSUNO.test(rr2.json.errore));
    controlla('… e si resta dentro', (await api('GET', 'utenti')).stato === 200 && await page.isVisible('.g-guscio'));
    await api('DELETE', `utenti/${TERZA}`);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.g-riga-utente');
    await page.locator('.g-elenco__voce', { hasText: SECONDO }).locator('.g-scritta-interruttore > span').click();
    await aspettaAvviso(page, /Può di nuovo entrare/);
    // togliere l'altra persona dalla finestra, poi rimetterla
    await page.click(`.g-riga-utente button.g-elenco__tocca:has-text("${SECONDO}")`);
    await page.waitForSelector('dialog.g-finestra[open] .g-modulo');
    await page.locator('dialog.g-finestra[open]').getByRole('button', { name: 'Togli', exact: true }).click();
    await page.waitForSelector('.g-dialogo');
    controlla(`togliere l'altra: «Togliere ${SECONDO}?» «Non potrà più entrare.»`, new RegExp(`Togliere ${SECONDO.replace(/\./g, '\\.')}\\?`).test(await page.textContent('.g-dialogo')) && /Non potrà più entrare\./.test(await page.textContent('.g-dialogo')));
    await page.click('.g-dialogo button[value=si]');
    await aspettaAvviso(page, /Tolto/);
    await page.waitForTimeout(400);
    controlla('tolta: una riga sola', (await page.$$eval('.g-riga-utente', (x) => x.length)) === 1);
    await api('POST', 'utenti', { data: { email: SECONDO, nome: 'Secondo' } });
    controlla('nessuna striscia di lato', await larghezzaPagina(page));
    controlla('nessun errore nella console', !errori.length, errori.join(' | ').slice(0, 400));
    await contesto.close();
  }

  // ================================================================== telefono
  console.log('\ntelefono (iPhone 14)');
  {
    const contesto = await browser.newContext({ ...devices['iPhone 14'] });
    contesto.setDefaultTimeout(8000);
    const page = await contesto.newPage();
    const api = apiDi(page);
    const errori = [];
    page.on('pageerror', (e) => errori.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/status of (401|404|409|422)/.test(m.text())) errori.push(m.text()); });
    await entra(page);
    // pagina iniziale con il dito
    await page.tap('.g-barra__voce[data-sezione="prodotti"]');
    await page.waitForSelector('.c-riga');
    await page.locator('.g-testa__tasti button:has-text("Pagina iniziale")').tap();
    // (come sul computer si aspetta la schermata nuova: le righe dei Prodotti ci sono già, e contarle subito dava 0
    // righe della pagina iniziale, 2026-12-10)
    await page.waitForFunction(() => location.hash === '#/prodotti/vetrina');
    await page.waitForSelector('.c-riga');
    let scelti = (await api('GET', 'catalogo/vetrina')).json.scelti;
    await aspetta(async () => (await titoli(page)).length === scelti.length, 5000);
    controlla(`telefono: «Pagina iniziale» si apre (${scelti.length} prodotti), senza strisce di lato`, (await titoli(page)).length === scelti.length && await larghezzaPagina(page));
    const altezze = await page.$$eval('.c-riga .c-freccia', (x) => Math.min(...x.map((e) => e.getBoundingClientRect().height)));
    controlla(`telefono: frecce e «×» grandi per il dito (${altezze} px)`, altezze >= 40);
    await foto(page, 'vetrina-telefono');
    await page.locator(`[data-su="${scelti[1].id}"]`).tap();
    await aspettaAvviso(page, /Fatto/);
    let dopo = (await api('GET', 'catalogo/vetrina')).json.scelti;
    controlla('telefono: freccia su, il secondo passa primo', dopo[0].id === scelti[1].id && dopo[1].id === scelti[0].id);
    // «×» con il dito (tocco vero alle coordinate): al suo posto «Annulla», che rimette l'elenco com'era
    {
      const centro = async (sel) => { const b = await page.locator(sel).boundingBox(); return b && { x: b.x + b.width / 2, y: b.y + b.height / 2, b }; };
      // (al centro dello schermo: in fondo c'è la barra delle sezioni, e un tocco lì va a lei)
      const sotto = (p, sel) => page.evaluate(([x, y, s]) => Boolean(document.elementFromPoint(x, y)?.closest(s)), [p.x, p.y, sel]);
      const vittima = dopo[2];
      const xSel = `button[aria-label="Togli dalla pagina iniziale: ${vittima.titolo}"]`;
      await page.locator(xSel).evaluate((e) => e.scrollIntoView({ block: 'center' }));
      await page.waitForTimeout(300);
      const rigaPrima = (await centro(`.g-elenco__voce:has([data-giu="${vittima.id}"])`)).b;
      const x = await centro(xSel);
      controlla('telefono: sotto il dito c\'è la «×»', await sotto(x, xSel));
      await page.touchscreen.tap(x.x, x.y);
      await page.waitForSelector(`.c-tolto[data-tolto="${vittima.id}"]`);
      const riga = (await centro('.c-tolto')).b;
      controlla('telefono: «×» toccata, al suo posto «Tolto dalla pagina iniziale · Annulla», alta uguale', Math.abs(riga.y - rigaPrima.y) <= 1 && Math.abs(riga.height - rigaPrima.height) <= 1
        && !(await titoli(page)).includes(vittima.titolo) && await larghezzaPagina(page), JSON.stringify({ rigaPrima, riga }));
      const a = await centro('.c-tolto__annulla');
      controlla(`telefono: «Annulla» grande per il dito (${Math.round(a.b.height)} px), e sotto il dito c'è lui`, a.b.height >= 40 && await sotto(a, '.c-tolto__annulla'));
      await foto(page, 'vetrina-annulla-telefono');
      await page.touchscreen.tap(a.x, a.y);
      await aspettaAvviso(page, /Rimesso nella pagina iniziale/);
      const rimessi = (await api('GET', 'catalogo/vetrina')).json.scelti;
      controlla('telefono: «Annulla» toccato, l\'elenco di prima nello stesso ordine', uguali(rimessi.map((p) => p.id), dopo.map((p) => p.id)) && uguali(await titoli(page), dopo.map((p) => p.titolo)));
    }
    await page.locator('.g-testa__tasti button:has-text("Aggiungi")').tap();
    await page.waitForSelector('dialog.g-finestra[open] .c-riga');
    await page.waitForTimeout(600);
    const fin = await page.locator('dialog.g-finestra[open]').boundingBox();
    controlla('telefono: «Aggiungi» sale dal basso, a tutta larghezza', Math.round(fin.width) === 390 && Math.abs(fin.y + fin.height - page.viewportSize().height) <= 1, JSON.stringify(fin));
    await page.locator('dialog.g-finestra[open] .c-riga__apri').first().tap();
    await aspettaAvviso(page, /Aggiunto/);
    dopo = (await api('GET', 'catalogo/vetrina')).json.scelti;
    controlla('telefono: aggiunto in fondo', dopo.length === scelti.length + 1 && await page.$$eval('.c-riga', (x) => x.length) === dopo.length);
    // dalle foto del sito
    const libere = (await api('GET', 'catalogo/foto')).json.foto;
    const destinatario = dopo[0];
    await page.goto(`${BASE}/gestione/#/prodotti/${destinatario.id}`);
    await page.waitForSelector('.c-foto__aggiungi');
    const primaFoto = (await api('GET', `catalogo/prodotti/${destinatario.id}`)).json.foto.length;
    await page.locator('.c-foto__aggiungi button:has-text("Dalle foto del sito")').tap();
    await page.waitForSelector('dialog.g-finestra[open] .c-foto__pesca');
    controlla(`telefono: «Dalle foto del sito», ${libere.length} foto, senza strisce di lato`, await page.$$eval('dialog.g-finestra[open] .c-foto__pesca', (x) => x.length) === libere.length && await larghezzaPagina(page));
    await foto(page, 'foto-del-sito-telefono');
    await page.locator('dialog.g-finestra[open] .c-foto__pesca').first().tap();
    await aspettaAvviso(page, /Foto aggiunta/);
    controlla('telefono: la foto toccata è del prodotto', (await api('GET', `catalogo/prodotti/${destinatario.id}`)).json.foto.length === primaFoto + 1);
    // l'ultima categoria si toglie (dopo aver tolto le altre con i loro prodotti)
    let cat = (await api('GET', 'catalogo')).json.categorie;
    for (const c of cat.slice(1)) await api('DELETE', `catalogo/categorie/${c.id}`, { data: { conProdotti: true } });
    cat = (await api('GET', 'catalogo')).json.categorie;
    controlla(`telefono: resta una categoria (${cat.map((c) => c.nome).join(', ')})`, cat.length === 1);
    await page.goto(`${BASE}/gestione/#/prodotti/categorie`);
    await page.waitForSelector('.c-riga__apri');
    await page.locator('.c-riga__apri').first().tap();
    await page.waitForSelector('dialog.g-finestra[open] .g-modulo');
    await page.waitForTimeout(300);
    await page.locator('dialog.g-finestra[open]').getByRole('button', { name: 'Togli', exact: true }).tap();
    await page.waitForSelector('dialog.g-finestra[open] .c-due');
    const due = await page.textContent('dialog.g-finestra[open] .c-due');
    controlla('telefono: l\'ultima categoria: solo «Togli anche i suoi … prodotti», niente da spostare', !(await page.$('dialog.g-finestra[open] .c-due select')) && /Togli anche i suoi \d+ prodotti/.test(due) && !/oppure/.test(due), due);
    await foto(page, 'ultima-categoria-telefono');
    await page.locator('dialog.g-finestra[open] .c-due > .g-tasto').tap();
    await page.waitForSelector('.g-dialogo');
    await page.locator('.g-dialogo button[value=si]').tap();
    await aspettaAvviso(page, /Categoria tolta/);
    await page.waitForTimeout(500);
    const vuoto = (await api('GET', 'catalogo')).json;
    controlla('telefono: nessuna categoria e nessun prodotto; la schermata lo dice', !vuoto.categorie.length && !vuoto.prodotti.length && /Nessuna categoria/.test(await page.textContent('.g-vuoto')));
    const home = await aspetta(async () => { const x = await sito(page, '/'); return x.stato === 200 && !/data-look=/.test((x.html.match(/<section class="sezione sezione--griglia vetrina"[\s\S]*?<\/section>/) || [''])[0]) ? x : null; });
    controlla('sito: la pagina iniziale risponde, senza look in «La collezione»', Boolean(home));
    controlla('sito: la collezione risponde', (await sito(page, '/collezione/')).stato === 200);
    // togli la promo con il dito
    await page.goto(`${BASE}/gestione/#/promo`);
    await page.waitForSelector('.g-modulo');
    await page.locator('.g-testa__tasti button:has-text("Togli la promo")').tap();
    await page.waitForSelector('.g-dialogo');
    await page.locator('.g-dialogo button[value=si]').tap();
    controlla('telefono: «Togli la promo» → «Promo tolta»', Boolean(await aspettaAvviso(page, /Promo tolta/)) && (await api('GET', 'configuratore/promo')).json.promo.attiva === false);
    controlla('telefono: nessuna striscia di lato', await larghezzaPagina(page));
    // utenti con il dito: la riga apre la finestra
    await page.goto(`${BASE}/gestione/#/utenti`);
    await page.waitForSelector('.g-riga-utente');
    const riga = page.locator('.g-elenco__voce', { hasText: SECONDO });
    const [tt, rr] = await Promise.all([riga.locator('.g-elenco__testo').boundingBox(), riga.locator('.g-elenco__tocca').boundingBox()]);
    controlla('telefono: il nome e l\'email hanno tutta la riga, l\'interruttore sotto', tt && rr && rr.width >= 300 && tt.width >= rr.width - 40, JSON.stringify({ tt, rr }));
    await riga.locator('.g-elenco__tocca').tap();
    await page.waitForSelector('dialog.g-finestra[open] .g-modulo');
    controlla('telefono: toccando la riga si apre la finestra', (await page.textContent('dialog.g-finestra[open]')).includes(SECONDO));
    await page.locator('dialog.g-finestra[open] .g-x').tap();
    await page.waitForSelector('dialog.g-finestra[open]', { state: 'detached' }).catch(() => {});

    // due persone che si tolgono a vicenda nello stesso momento: una resta
    const secondo = await browser.newContext({ viewport: { width: 1366, height: 800 } });
    const page2 = await secondo.newPage();
    await entraSecondo(page2);
    const api2 = apiDi(page2);
    const [x1, x2] = await Promise.all([api('DELETE', `utenti/${SECONDO}`), api2('DELETE', `utenti/${EMAIL}`)]);
    const resta = leggiDb('SELECT email, attivo FROM gestori');
    // (l'altro no: 422 se arriva quando il primo non ha ancora finito, 401 se nel frattempo il primo lo ha già tolto
    // insieme al suo accesso)
    const esiti = [x1.stato, x2.stato].sort().join(' ');
    controlla(`due che si tolgono a vicenda insieme: uno sì, l'altro no (${esiti}), e una persona resta (${resta.length})`,
      (esiti === '200 422' || esiti === '200 401') && resta.length === 1 && resta[0].attivo === 1);
    const sopravvive = resta[0]?.email;
    // (chi è rimasto rimette l'altro; se è uscito prova, rientra; rimessa l'altra, entra una volta: senza, togliersi da
    // soli qui sotto non si potrebbe)
    if (sopravvive === EMAIL) { await api('POST', 'utenti', { data: { email: SECONDO, nome: 'Secondo' } }); await entraSecondo(page2); }
    else { await api2('POST', 'utenti', { data: { email: EMAIL, nome: 'Prova' } }); await entra(page); }
    await secondo.close();
    // un avviso mentre una finestra è aperta: in vista sopra la finestra (riprova del 2026-12-09: sul telefono restava
    // dietro, e spariva senza essere visto). Un salvataggio che non riesce, con la frase in basso
    await page.goto(`${BASE}/gestione/#/utenti`);
    await page.waitForSelector('.g-riga-utente');
    await page.locator('.g-riga-utente button.g-elenco__tocca:has(.g-pillola)').tap();
    await page.waitForSelector('dialog.g-finestra[open] .g-modulo');
    await page.route('**/gestione/api/utenti/**', (rt) => (rt.request().method() === 'PATCH'
      ? rt.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ ok: false, errore: 'Avviso di prova sopra la finestra.' }) })
      : rt.continue()));
    await page.locator('dialog.g-finestra[open] .g-campo', { hasText: 'Nome' }).locator('input').fill('Prova avviso');
    await page.locator('dialog.g-finestra[open] button[type=submit]').tap();
    await aspetta(() => page.$('.g-avviso--errore'), 6000);
    await foto(page, 'telefono-avviso-sopra-finestra');
    const inCima = await page.evaluate(() => {
      const z = document.querySelector('.g-avvisi');
      const a = [...document.querySelectorAll('.g-avviso--errore')].pop();
      if (!z || !a || !document.querySelector('dialog.g-finestra[open]')) return false;
      const r = a.getBoundingClientRect();
      return z.matches(':popover-open') && r.bottom <= innerHeight && r.top >= 0 && /Avviso di prova sopra la finestra/.test(a.textContent);
    });
    controlla('telefono: un avviso con la finestra aperta sta sopra la finestra, in vista', inCima);
    await page.unroute('**/gestione/api/utenti/**');
    await page.click('dialog.g-finestra[open] .g-x');
    await page.waitForSelector('dialog.g-dialogo[open]', { timeout: 3000 }).then(() => page.click('dialog.g-dialogo[open] button[value=si]')).catch(() => {});
    await page.waitForSelector('dialog.g-finestra[open]', { state: 'detached' }).catch(() => {});
    // togliersi da soli con il dito: si esce subito
    await page.goto(`${BASE}/gestione/#/utenti`);
    await page.waitForSelector('.g-riga-utente');
    await page.locator('.g-riga-utente button.g-elenco__tocca:has(.g-pillola)').tap();
    await page.waitForSelector('dialog.g-finestra[open] .g-modulo');
    await page.waitForTimeout(300);
    await page.locator('dialog.g-finestra[open]').getByRole('button', { name: 'Togli', exact: true }).tap();
    await page.waitForSelector('.g-dialogo');
    controlla('telefono: togliersi, «Uscirai subito e non potrai più entrare. Resta: …»', /Uscirai subito e non potrai più entrare\. Resta: [^.]*secondo@esempio\.it\)?\./.test(await page.textContent('.g-dialogo')), await page.textContent('.g-dialogo'));
    await page.locator('.g-dialogo button[value=si]').tap();
    await page.waitForSelector('#accesso-email', { state: 'visible', timeout: 10000 }).catch(() => {});
    controlla('telefono: tolto, si torna all\'accesso', await page.isVisible('#accesso-email'));
    const r = await api('GET', 'utenti');
    controlla(`telefono: la sessione non vale più (${r.stato})`, r.stato === 401);
    const restano = leggiDb('SELECT email, attivo FROM gestori');
    controlla('resta l\'altra persona, che può entrare', restano.length === 1 && restano[0].email === SECONDO && restano[0].attivo === 1);
    controlla('nessun errore nella console', !errori.length, errori.join(' | ').slice(0, 400));
    await contesto.close();
  }

  await browser.close();
  console.log(`\n${passati} controlli passati, ${falliti} falliti`);
  process.exit(falliti ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
