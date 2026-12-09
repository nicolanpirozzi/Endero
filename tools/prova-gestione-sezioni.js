// Prova le foto delle sezioni, le sezioni da nascondere e la scelta in cima alla pagina iniziale («Pagine del sito»,
// src/gestione/sezioni/sezioni-foto.js, worker/gestione/sezioni.mjs) sul banco, con i gesti veri: sul computer
// (1366×800, mouse) e sull'iPhone 14 (390×844, tocchi e strisciate del dito), anche con un browser che sa fare solo il
// JPEG, come Safari. Carica le foto, le sistema, le rimette com'erano; nasconde ogni sezione che si nasconde; con tutto
// nascosto e tutte le foto cambiate controlla le pagine fatte dal Worker (un H1, nessun link vuoto o che non porta a
// niente, ogni immagine con alt, sizes e misure, niente [[ né {{). Alla fine il banco torna com'era.
//
//   BANCO=/tmp/endero-banco-x node tools/gestione-banco.mjs 8822 --nuovo      (in un altro terminale)
//   BANCO=/tmp/endero-banco-x node tools/prova-gestione-sezioni.js http://127.0.0.1:8822
//
// Le schermate vanno in $BANCO/sezioni-*.png.
const { chromium, devices } = require('playwright');
const { readFileSync, existsSync, readdirSync, statSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

const BASE = (process.argv[2] || 'http://127.0.0.1:8790').replace(/\/$/, '');
const CARTELLA = process.env.BANCO || join(tmpdir(), 'endero-banco');
const RADICE = join(__dirname, '..');
let passati = 0, falliti = 0;
function controlla(nome, ok, dettaglio = '') {
  if (ok) { passati++; console.log(`  ok  ${nome}`); } else { falliti++; console.log(`  NO  ${nome}${dettaglio ? `\n      ${String(dettaglio).slice(0, 600)}` : ''}`); }
}
const attendi = (ms) => new Promise((f) => setTimeout(f, ms));

// ------------------------------------------------------------------ entrare (due persone: un codice al minuto per email)

const leggiCodice = () => { try { return readFileSync(join(CARTELLA, 'codice.txt'), 'utf8').trim(); } catch { return ''; } };
async function codice(email, primaDi) {
  for (let i = 0; i < 80; i++) {
    const riga = leggiCodice();
    const [chi, c] = riga.split(' ');
    if (c && riga !== primaDi && chi === email) return c;
    await attendi(100);
  }
  return '';
}
async function entra(page, email) {
  await page.goto(`${BASE}/gestione/`, { waitUntil: 'networkidle' });
  await page.fill('#accesso-email', email);
  const prima = leggiCodice();
  await page.click('button[type=submit]');
  await page.waitForSelector('#accesso-codice', { state: 'visible' });
  await page.fill('#accesso-codice', await codice(email, prima));
  await page.waitForSelector('.g-guscio', { timeout: 10000 });
}

// ------------------------------------------------------------------ aiuti

/** Un'API del backoffice dalla pagina (il cookie è «Secure»: page.request su http non lo manda). */
async function api(page, metodo, percorso, data) {
  return page.evaluate(async ([m, p, d]) => {
    const x = await fetch(`/gestione/api/${p}`, { method: m, headers: { 'X-Gestione': '1', ...(d === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: d === undefined ? undefined : JSON.stringify(d) });
    const t = await x.text();
    let j = {};
    try { j = JSON.parse(t || '{}'); } catch {}
    return { stato: x.status, ...j };
  }, [metodo, percorso, data]);
}
/** Manda una foto finta al Worker, senza la pagina: `file` = [[nome, larghezza, altezza, tipo]]. */
const mandaFinta = (page, riquadro, file, alt = 'Una foto di prova') => page.evaluate(async ([riquadro, file, alt]) => {
  const m = new FormData();
  m.append('alt', alt);
  for (const [nome, w, hh, tipo] of file) {
    const c = document.createElement('canvas');
    c.width = w; c.height = hh;
    c.getContext('2d').fillRect(0, 0, w, hh);
    m.append('file', await new Promise((f) => c.toBlob(f, tipo, 0.8)), nome);
  }
  const x = await fetch(`/gestione/api/sezioni/foto/${encodeURIComponent(riquadro)}`, { method: 'POST', headers: { 'X-Gestione': '1' }, body: m });
  return { stato: x.status, ...(await x.json().catch(() => ({}))) };
}, [riquadro, file, alt]);

const testoPagina = async (page, percorso) => (await page.request.get(`${BASE}${percorso}`)).text();
async function aspettaPagina(page, percorso, prova, ms = 12000) {
  const fine = Date.now() + ms;
  let h = '';
  while (Date.now() < fine) {
    h = await testoPagina(page, percorso);
    if (prova(h)) return true;
    await attendi(400);
  }
  return false;
}
const finestra = (page) => page.locator('dialog.g-finestra[open]').last();
const domanda = (page) => page.locator('dialog.g-dialogo[open]');
const premi = (loc, telefono) => (telefono ? loc.tap() : loc.click());
const senzaStriscia = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const ultimoAvviso = async (page) => ((await page.locator('.g-avviso').last().textContent({ timeout: 4000 }).catch(() => '')) || '').trim();

/** Una foto finta fatta dal browser: un gradiente con una scritta. */
async function immagine(page, w, h, tipo = 'image/jpeg', colore = '#28406e') {
  const b64 = await page.evaluate(([w, h, tipo, colore]) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    const s = g.createLinearGradient(0, 0, w, h);
    s.addColorStop(0, colore); s.addColorStop(1, '#f1e6d2');
    g.fillStyle = s; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff'; g.font = `${Math.round(h / 8)}px sans-serif`; g.fillText('PROVA', w * 0.1, h * 0.5);
    return c.toDataURL(tipo, 0.9).split(',')[1];
  }, [w, h, tipo, colore]);
  return Buffer.from(b64, 'base64');
}

/** Trascina la foto dentro la cornice del ritaglio: con il mouse, o con il dito (eventi touch veri via CDP). */
async function trascina(page, loc, telefono) {
  const b = await loc.boundingBox();
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  if (telefono) {
    const cdp = page.__cdp || (page.__cdp = await page.context().newCDPSession(page));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - 3 * i, y: y - 2 * i }] }); await page.waitForTimeout(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 30, y - 20, { steps: 8 });
    await page.mouse.up();
  }
  await page.waitForTimeout(100);
}

async function apriPagina(page, id) {
  await page.goto(`${BASE}/gestione/#/testi/${id}`);
  await page.locator('.g-mostra, .g-foto-riquadro').first().waitFor({ timeout: 12000 });
  await page.waitForTimeout(200);
}

/**
 * Carica una foto in un riquadro con i gesti veri: «Cambia foto», la foto dal telefono o dal computer, ogni passo del
 * ritaglio (trascina, «Avanti»), la descrizione, «Carica la foto». Restituisce i nomi dei passi e se, senza
 * descrizione, la pagina l'ha chiesta.
 */
async function carica(page, telefono, riquadro, file, alt, { vuotoPrima = false } = {}) {
  const scheda = page.locator(`[data-riquadro="${riquadro}"]`);
  await scheda.scrollIntoViewIfNeeded();
  const tasto = scheda.getByRole('button', { name: /^(Cambia foto|Carica la foto)$/ });
  const [scelta] = await Promise.all([page.waitForEvent('filechooser', { timeout: 6000 }), premi(tasto, telefono)]);
  await scelta.setFiles({ name: 'IMG_2041.JPG', mimeType: 'image/jpeg', buffer: file });
  const f = finestra(page);
  await f.waitFor();
  const passi = [];
  for (let i = 0; i < 4; i++) {
    const quadro = f.locator('.c-ritaglio');
    await page.waitForTimeout(150);
    if (!(await quadro.isVisible())) break;
    passi.push(((await f.locator('.c-ritaglio__passo').textContent()) || '').trim());
    await trascina(page, quadro, telefono);
    await premi(f.getByRole('button', { name: 'Avanti' }), telefono);
  }
  const area = f.locator('textarea.c-ritaglio__descrizione');
  await area.waitFor();
  let chiesta = null;
  if (vuotoPrima) {
    await premi(f.getByRole('button', { name: 'Carica la foto' }), telefono);
    chiesta = await f.locator('.g-campo__errore').isVisible();
  }
  await premi(area, telefono);
  await page.keyboard.type(alt);
  await premi(f.getByRole('button', { name: 'Carica la foto' }), telefono);
  await f.waitFor({ state: 'detached', timeout: 60000 });
  await page.locator(`[data-riquadro="${riquadro}"] .g-pillola`, { hasText: 'Cambiata' }).waitFor({ timeout: 10000 });
  return { passi, chiesta };
}

/** I percorsi delle pagine del sito, dal build (dist/<percorso>/index.html), senza il backoffice. */
function percorsi() {
  const out = [];
  const giro = (dir, base) => {
    for (const n of readdirSync(dir)) {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) { if (n !== 'gestione' && n !== 'risorse' && n !== 'foto' && n !== 'film') giro(p, `${base}${n}/`); } else if (n === 'index.html') out.push(base);
    }
  };
  giro(join(RADICE, 'dist'), '/');
  return out.sort();
}

/** Le pagine fatte dal Worker: un H1, link pieni che portano a qualcosa, immagini con alt, sizes e misure, niente [[ e {{. */
async function controllaPagine(page, nome) {
  const elenco = percorsi();
  const pagine = new Map();
  for (const p of elenco) {
    const r = await page.request.get(`${BASE}${p}`);
    pagine.set(p, { stato: r.status(), html: await r.text() });
  }
  const ids = new Map([...pagine].map(([p, x]) => [p, new Set([...x.html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))]));
  const errori = [];
  const fotoNuove = new Set();
  for (const [p, { stato, html }] of pagine) {
    if (stato !== 200) { errori.push(`${p}: ${stato}`); continue; }
    const corpo = html.replace(/<script[\s\S]*?<\/script>/g, '');
    const h1 = (corpo.match(/<h1[\s>]/g) || []).length;
    if (h1 !== 1) errori.push(`${p}: ${h1} H1`);
    for (const m of corpo.matchAll(/href="([^"]*)"/g)) {
      const href = m[1].replace(/&amp;/g, '&');
      if (href === '' || href === '#') { errori.push(`${p}: link vuoto`); continue; }
      const k = /^(\/[^#?]*)?(?:\?[^#]*)?#(.+)$/.exec(href);
      if (!k) continue;
      const dove = k[1] || p;
      if (ids.has(dove) && !ids.get(dove).has(decodeURIComponent(k[2]))) errori.push(`${p}: ${href} non porta a niente`);
    }
    for (const m of corpo.matchAll(/<img\b[^>]*>/g)) {
      const t = m[0];
      if (!/\salt="/.test(t)) errori.push(`${p}: immagine senza alt`);
      if (/\ssrcset="/.test(t) && !/\ssizes="/.test(t)) errori.push(`${p}: immagine senza sizes`);
      if (!/data-visore-img/.test(t) && (!/\swidth="/.test(t) || !/\sheight="/.test(t))) errori.push(`${p}: immagine senza misure`);
    }
    if (/srcset=""|src=""/.test(corpo)) errori.push(`${p}: indirizzo vuoto`);
    if (/\[\[|\{\{/.test(corpo)) errori.push(`${p}: [[ o {{ nella pagina`);
    if (/undefined|NaN|\[object Object\]/.test(corpo)) errori.push(`${p}: undefined o NaN`);
    for (const m of html.matchAll(/\/foto\/sezioni\/sez-[a-z0-9]{10}-[ov]-\d+\.(?:avif|webp|jpg)/g)) fotoNuove.add(m[0]);
  }
  controlla(`${nome}: ${pagine.size} pagine del Worker, un H1, link, immagini, niente [[ {{`, !errori.length, errori.slice(0, 12).join(' | '));
  const rotte = [];
  for (const u of fotoNuove) {
    const r = await page.request.get(`${BASE}${u}`);
    const tipo = r.headers()['content-type'] || '';
    const atteso = { avif: 'image/avif', webp: 'image/webp', jpg: 'image/jpeg' }[u.split('.').pop()];
    if (r.status() !== 200 || tipo !== atteso) rotte.push(`${u} ${r.status()} ${tipo}`);
  }
  controlla(`${nome}: le ${fotoNuove.size} foto nuove nelle pagine arrivano, con il loro tipo`, !rotte.length, rotte.slice(0, 6).join(' | '));
  return pagine;
}

/** Tutti gli interruttori «Mostra sul sito» di una pagina del backoffice su `voglio`. */
async function mettiTutte(page, telefono, voglio) {
  let fatte = 0, conConferma = 0, dettagli = [];
  for (let giro = 0; giro < 12; giro++) {
    const caselle = page.locator(`.g-mostra input[role=switch]${voglio ? ':not(:checked)' : ':checked'}`);
    if (!(await caselle.count())) break;
    const c = caselle.first();
    await c.scrollIntoViewIfNeeded();
    const sezione = await c.evaluate((x) => x.closest('[data-sezione]').dataset.sezione);
    await premi(c, telefono);
    const d = domanda(page);
    if (await d.waitFor({ timeout: 1500 }).then(() => true).catch(() => false)) {
      conConferma++;
      dettagli.push(((await d.textContent()) || '').trim());
      await premi(d.getByRole('button', { name: 'Nascondi', exact: true }), telefono);
    }
    // (la casella cambia subito al tocco: la scheda è rifatta quando arriva la risposta, con o senza «Nascosta»)
    const pillola = page.locator(`[data-sezione="${sezione}"] .g-mostra .g-pillola`, { hasText: 'Nascosta' });
    if (voglio) await pillola.waitFor({ state: 'detached', timeout: 8000 }); else await pillola.waitFor({ timeout: 8000 });
    await page.waitForTimeout(100);
    fatte++;
  }
  return { fatte, conConferma, dettagli };
}

// ------------------------------------------------------------------ 1. le API, i casi sbagliati

async function proveApi(page) {
  console.log('\nAPI');
  const s = await api(page, 'GET', 'sezioni/home');
  controlla('GET sezioni/home: pronto, video, foto al posto del video assente', s.stato === 200 && s.pronto === true && s.apertura === 'video' && s.foto['home:eroe.fondo']?.cambiata === false && !s.foto['home:eroe.fondo']?.miniatura, JSON.stringify(s).slice(0, 300));
  controlla('GET sezioni/home: le foto di partenza dei tre riquadri', ['0', '1', '2'].every((i) => /^\/foto\/collezione\//.test(s.foto[`home:categorie.riquadri.${i}.immagine`]?.miniatura || '')));
  controlla('GET sezioni/nessuna: 404', (await api(page, 'GET', 'sezioni/nessuna')).stato === 404);
  const f = await api(page, 'PUT', 'sezioni/apertura', { scelta: 'foto' });
  controlla('«Una foto al posto del video» senza foto: rifiutata', f.stato === 422 && /Prima carica la foto/.test(f.errore || ''), JSON.stringify(f));
  controlla('nascondere ciò che non si nasconde (In cima): rifiutato', (await api(page, 'PUT', 'sezioni/mostra', { sezione: 'home:eroe', mostra: false })).stato === 400);
  controlla('nascondere il modulo dei rivenditori: rifiutato', (await api(page, 'PUT', 'sezioni/mostra', { sezione: 'rivenditori:richiesta', mostra: false })).stato === 400);
  controlla('una foto per un riquadro che non c\'è: 404', (await mandaFinta(page, 'home:nessuno', [['o-960.webp', 960, 640, 'image/webp']])).stato === 404);
  controlla('una foto senza descrizione: rifiutata', (await mandaFinta(page, 'home:categorie.riquadri.0.immagine', [['o-960.webp', 960, 640, 'image/webp']], '')).stato === 422);
  controlla('un PNG con il nome di un WebP: rifiutato', (await mandaFinta(page, 'home:categorie.riquadri.0.immagine', [['o-960.webp', 960, 640, 'image/png']])).stato === 422);
  controlla('la forma sbagliata (quadrata): rifiutata', (await mandaFinta(page, 'home:categorie.riquadri.0.immagine', [['o-960.webp', 960, 960, 'image/webp']])).stato === 422);
  controlla('una larghezza che il riquadro non ha: rifiutata', (await mandaFinta(page, 'home:categorie.riquadri.0.immagine', [['o-1000.webp', 1000, 667, 'image/webp']])).stato === 400);
  controlla('manca il ritaglio del telefono: rifiutata', (await mandaFinta(page, 'su-misura:eroe.immagine', [['o-960.webp', 960, 540, 'image/webp']])).stato === 400);
  controlla('il verso che il riquadro non ha: rifiutata', (await mandaFinta(page, 'home:categorie.riquadri.0.immagine', [['o-960.webp', 960, 640, 'image/webp'], ['v-400.webp', 400, 600, 'image/webp']])).stato === 400);
  const prima = await api(page, 'GET', 'sezioni/home');
  controlla('dopo i rifiuti niente è cambiato', !prima.foto['home:categorie.riquadri.0.immagine'].cambiato);
}

// ------------------------------------------------------------------ 2. computer: foto, descrizione, parte alta, in cima

async function proveComputer(page) {
  console.log('\nComputer 1366 × 800, mouse');
  await apriPagina(page, 'home');
  const apertura = page.locator('fieldset.g-apertura');
  controlla('Pagina iniziale: «In cima alla pagina» con tre scelte', (await apertura.locator('input[type=radio]').count()) === 3 && (await apertura.textContent()).includes('Una foto al posto del video'));
  controlla('… «Una foto al posto del video» spenta finché non c\'è la foto', await apertura.locator('input[value=foto]').isDisabled() && (await apertura.textContent()).includes('Prima carica la foto qui sotto.'));
  controlla('… «Video» scelto', await apertura.locator('input[value=video]').isChecked());

  // una foto troppo piccola: lo dice e non apre niente
  const scheda = page.locator('[data-riquadro="home:eroe.fondo"]');
  const [scelta] = await Promise.all([page.waitForEvent('filechooser'), scheda.getByRole('button', { name: 'Carica la foto' }).click()]);
  await scelta.setFiles({ name: 'piccola.jpg', mimeType: 'image/jpeg', buffer: await immagine(page, 600, 400) });
  controlla('foto troppo piccola: «troppo piccola», nessuna finestra', /troppo piccola/.test(await ultimoAvviso(page)) && !(await finestra(page).count()));

  const grande = await immagine(page, 3200, 2400);
  const r = await carica(page, false, 'home:eroe.fondo', grande, 'Due uomini in giacca a un tavolo', { vuotoPrima: true });
  controlla('foto al posto del video: due ritagli, poi la descrizione', JSON.stringify(r.passi) === JSON.stringify(['1 di 3 · Schermi larghi', '2 di 3 · Telefono']), JSON.stringify(r.passi));
  controlla('… senza descrizione non parte, e lo dice sotto il campo', r.chiesta === true);
  controlla('… avviso «Foto caricata»', /Foto caricata/.test(await ultimoAvviso(page)));
  controlla('… «Una foto al posto del video» ora si sceglie', !(await page.locator('fieldset.g-apertura input[value=foto]').isDisabled()));
  controlla('… niente «Tieni in vista la parte alta» per la foto al posto del video', !(await page.locator('[data-riquadro="home:eroe.fondo"] .g-foto-riquadro__alto').count()));

  await page.locator('fieldset.g-apertura label', { hasText: 'Una foto al posto del video' }).click();
  await page.locator('fieldset.g-apertura input[value=foto]:checked').waitFor({ timeout: 8000 });
  const conFoto = await aspettaPagina(page, '/', (h) => /class="eroe eroe--video"[\s\S]{0,200}\/foto\/sezioni\/sez-/.test(h) && !h.includes('data-video-eroe'));
  controlla('sito: in cima alla pagina iniziale la foto, senza video, con il titolo', conFoto);
  const casa = await testoPagina(page, '/');
  controlla('… la foto ha la sua descrizione e carica subito', /alt="Due uomini in giacca a un tavolo" fetchpriority="high"/.test(casa));
  controlla('… e il ritaglio del telefono', /media="\(max-width: 699px\) and \(orientation: portrait\)"[^>]*srcset="\/foto\/sezioni\/sez-[a-z0-9]{10}-v-720\./.test(casa));

  await page.locator('fieldset.g-apertura label', { hasText: 'Solo immagine ferma' }).click();
  await page.locator('fieldset.g-apertura input[value=ferma]:checked').waitFor({ timeout: 8000 });
  controlla('sito: «Solo immagine ferma»: l\'immagine del video, senza video né tasto', await aspettaPagina(page, '/', (h) => /eroe-computer\.webp/.test(h) && !h.includes('data-video-eroe') && !h.includes('eroe__ferma') && h.includes('<h1')));
  await page.locator('fieldset.g-apertura label', { hasText: /^Video/ }).click();
  await page.locator('fieldset.g-apertura input[value=video]:checked').waitFor({ timeout: 8000 });
  controlla('sito: «Video» di nuovo', await aspettaPagina(page, '/', (h) => h.includes('data-video-eroe') && h.includes('eroe__ferma')));

  // un riquadro con un ritaglio solo
  const r2 = await carica(page, false, 'home:categorie.riquadri.0.immagine', await immagine(page, 2400, 1800, 'image/jpeg', '#7a2d1c'), 'Maglione a trecce blu su una sedia');
  // (un ritaglio solo vale per tutti gli schermi: il passo si chiama «Ritaglio», non «Schermi larghi»)
  controlla('riquadro della collezione: un ritaglio, poi la descrizione', JSON.stringify(r2.passi) === JSON.stringify(['1 di 2 · Ritaglio']), JSON.stringify(r2.passi));
  controlla('sito: il riquadro ha la foto nuova', await aspettaPagina(page, '/', (h) => /alt="Maglione a trecce blu su una sedia"/.test(h)));

  // «Cosa si vede»
  const s0 = page.locator('[data-riquadro="home:categorie.riquadri.0.immagine"]');
  await s0.getByRole('button', { name: 'Cosa si vede' }).click();
  const f = finestra(page);
  await f.waitFor();
  const area = f.locator('textarea');
  await area.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Delete');
  await f.getByRole('button', { name: 'Salva' }).click();
  controlla('«Cosa si vede» vuoto: non salva, lo dice', await f.locator('.g-campo__errore').isVisible());
  await area.click();
  await page.keyboard.type('Maglione a trecce blu notte');
  await f.getByRole('button', { name: 'Salva' }).click();
  await f.waitFor({ state: 'detached' });
  controlla('sito: la descrizione nuova', await aspettaPagina(page, '/', (h) => h.includes('alt="Maglione a trecce blu notte"')));

  // la parte alta in vista
  await page.locator('[data-riquadro="home:categorie.riquadri.0.immagine"] .g-foto-riquadro__alto input').click();
  await page.locator('[data-riquadro="home:categorie.riquadri.0.immagine"] .g-foto-riquadro__alto input:checked').waitFor({ timeout: 8000 });
  controlla('sito: «Tieni in vista la parte alta»', await aspettaPagina(page, '/', (h) => /<picture class="foto" data-fuoco="alto">(?:(?!<\/picture>)[\s\S])*alt="Maglione a trecce blu notte"/.test(h)));

  // Chi siamo: la foto in cima cambia, il capitolo che non si ripete resta lo stesso
  await apriPagina(page, 'chi-siamo');
  await carica(page, false, 'chi-siamo:eroe.immagine', await immagine(page, 3000, 2000, 'image/jpeg', '#3a5a40'), 'Cappelli e coppole sul banco');
  const chi = await (async () => { await aspettaPagina(page, '/chi-siamo/', (h) => h.includes('alt="Cappelli e coppole sul banco"')); return testoPagina(page, '/chi-siamo/'); })();
  controlla('Chi siamo: la foto nuova in cima, e i capitoli restano cinque (il primo, che era in cima, non si ripete)', chi.includes('alt="Cappelli e coppole sul banco"') && (chi.match(/class="capitolo"/g) || []).length === 5 && !/\/foto\/artigianato\/coppole-[ov]-/.test(chi), String((chi.match(/class="capitolo"/g) || []).length));
  const casa2 = await testoPagina(page, '/');
  controlla('… nella pagina iniziale i sei capitoli, con le coppole', (casa2.match(/class="mestiere__capitolo/g) || []).length === 6 && /\/foto\/artigianato\/coppole-[ov]-/.test(casa2));

  // il registro: le frasi, senza dati di clienti
  const reg = await api(page, 'GET', 'registro?cosa=sito');
  const frasi = (reg.voci || []).map((v) => v.frase);
  controlla('registro: «Foto cambiata: …»', frasi.some((x) => x === 'Foto cambiata: Pagina iniziale · In cima, sul video') && frasi.some((x) => x === 'Foto cambiata: Pagina iniziale · La collezione · Riquadro 1'), frasi.slice(0, 8).join(' | '));
  controlla('registro: la scelta in cima', frasi.some((x) => x === 'In cima alla pagina iniziale: Video → Una foto al posto del video'));
  controlla('registro: descrizione e parte alta', frasi.some((x) => /^Foto: Pagina iniziale · La collezione · Riquadro 1 \(descrizione cambiata\)$/.test(x)) && frasi.some((x) => /\(parte alta in vista\)$/.test(x)));
  const voce = (reg.voci || []).find((v) => v.frase.startsWith('Foto cambiata: Pagina iniziale · La collezione'));
  const dentro = voce ? await api(page, 'GET', `registro/${voce.id}`) : {};
  controlla('registro: la voce dice cosa è cambiato', (dentro.voce?.righe || []).some((x) => x.etichetta === 'Cosa si vede nella foto' && x.dopo === 'Maglione a trecce blu su una sedia'), JSON.stringify(dentro.voce?.righe || dentro));
  await page.screenshot({ path: join(CARTELLA, 'sezioni-computer-home.png'), fullPage: true });
}

// ------------------------------------------------------------------ 3. telefono, solo JPEG come Safari

async function proveTelefono(page) {
  console.log('\nTelefono 390 × 844, dito, solo JPEG (come Safari)');
  await apriPagina(page, 'su-misura');
  controlla('telefono: niente strisce di lato', await senzaStriscia(page));
  const r = await carica(page, true, 'su-misura:eroe.immagine', await immagine(page, 3024, 4032, 'image/jpeg', '#4a3b2a'), 'La sede di Endero con il bancone');
  controlla('telefono: la foto in cima al su misura, due ritagli', r.passi.length === 2, JSON.stringify(r.passi));
  const st = await api(page, 'GET', 'sezioni/su-misura');
  const min = st.foto['su-misura:eroe.immagine']?.miniatura || '';
  controlla('… solo JPEG: la miniatura è un .jpg', /\/foto\/sezioni\/sez-[a-z0-9]{10}-v-640\.jpg$/.test(min), min);
  const id = (/sez-[a-z0-9]{10}/.exec(min) || [''])[0];
  const pag = await (async () => { await aspettaPagina(page, '/camicie-su-misura/', (h) => h.includes(id)); return testoPagina(page, '/camicie-su-misura/'); })();
  controlla('sito: la foto in JPEG, senza WebP né AVIF', pag.includes(`${id}-o-960.jpg`) && !new RegExp(`${id}-[ov]-\\d+\\.(webp|avif)`).test(pag) && /type="image\/jpeg"/.test(pag));
  const jpg = await page.request.get(`${BASE}/foto/sezioni/${id}-o-960.jpg`);
  controlla('… la foto arriva come image/jpeg', jpg.status() === 200 && jpg.headers()['content-type'] === 'image/jpeg');
  await page.screenshot({ path: join(CARTELLA, 'sezioni-telefono-su-misura.png'), fullPage: true });

  // un riquadro in piedi, con il dito
  await apriPagina(page, 'rivenditori');
  const r2 = await carica(page, true, 'rivenditori:strade.voci.conto-terzi.immagine', await immagine(page, 2000, 3000, 'image/jpeg', '#1d3f2a'), 'Camicie con un\'etichetta senza nome');
  controlla('telefono: la scheda «Conto terzi», un ritaglio', r2.passi.length === 1);
  controlla('sito: la foto nuova anche nella pagina iniziale', await aspettaPagina(page, '/', (h) => h.includes('alt="Camicie con un&#39;etichetta senza nome"') || h.includes('alt="Camicie con un\'etichetta senza nome"')));

  // torna alla foto di partenza, con il dito
  await apriPagina(page, 'su-misura');
  const sc = page.locator('[data-riquadro="su-misura:eroe.immagine"]');
  await sc.scrollIntoViewIfNeeded();
  await sc.getByRole('button', { name: 'Torna alla foto di partenza' }).tap();
  const d = domanda(page);
  await d.waitFor();
  controlla('«Torna alla foto di partenza»: chiede, e dice che non si annulla', (await d.textContent()).includes('Non si può annullare.'));
  await d.getByRole('button', { name: 'Torna alla foto di partenza' }).tap();
  await page.locator('[data-riquadro="su-misura:eroe.immagine"] .g-pillola', { hasText: 'Cambiata' }).waitFor({ state: 'detached', timeout: 8000 });
  controlla('sito: di nuovo la foto di partenza', await aspettaPagina(page, '/camicie-su-misura/', (h) => !h.includes(id) && h.includes('/foto/sede/')));
  let via = false;
  for (let i = 0; i < 20 && !via; i++) { via = (await page.request.get(`${BASE}/foto/sezioni/${id}-o-960.jpg`)).status() === 404; if (!via) await attendi(500); }
  controlla('… la foto caricata non c\'è più', via);
  controlla('telefono: niente strisce di lato, alla fine', await senzaStriscia(page));
}

// ------------------------------------------------------------------ 3b. il ritaglio sul telefono: frasi e chiusura

/** Un tocco vero del dito al centro di `loc` (non locator.tap, che prima fa scorrere la pagina). */
async function dito(page, loc) {
  const b = await loc.boundingBox();
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  await page.waitForTimeout(400);
}

/** «Cambia foto» su un riquadro della pagina aperta, con una foto `w` × `h`: la finestra del ritaglio. */
async function apriRitaglio(page, riquadro, w, h) {
  const scheda = page.locator(`[data-riquadro="${riquadro}"]`);
  await scheda.scrollIntoViewIfNeeded();
  const tasto = scheda.getByRole('button', { name: /^(Cambia foto|Carica la foto)$/ });
  const [scelta] = await Promise.all([page.waitForEvent('filechooser', { timeout: 6000 }), dito(page, tasto)]);
  await scelta.setFiles({ name: 'IMG_2042.JPG', mimeType: 'image/jpeg', buffer: await immagine(page, w, h, 'image/jpeg', '#5a3d6e') });
  const f = finestra(page);
  await f.locator('.c-ritaglio').waitFor();
  await page.waitForTimeout(300);
  return f;
}

/**
 * Verifica del 2026-12-09: la finestra del ritaglio diceva «in due passi» e contava «1 di 3»; nel passo «Telefono»
 * l'avviso della foto piccola parlava degli schermi grandi; e dopo aver spostato la foto con il dito la X (o un tocco
 * fuori) chiudeva solo al secondo tocco. Qui con il dito vero: una foto di 1000 × 1250 è piccola per tutti e due i
 * ritagli della foto in cima al su misura (fino a 2000 di larghezza e 1080 sul telefono), ma basta per caricarla.
 */
async function proveRitaglioTelefono(page) {
  console.log('\nTelefono: il ritaglio, frasi e chiusura dopo aver trascinato');
  await apriPagina(page, 'su-misura');
  let f = await apriRitaglio(page, 'su-misura:eroe.immagine', 1000, 1250);
  const titolo = ((await f.locator('.g-finestra__titolo').textContent()) || '').trim();
  controlla(`il titolo non conta i passi: «${titolo}»`, titolo === 'Ritaglia la foto');
  const passo = async () => ((await f.locator('.c-ritaglio__passo').textContent()) || '').trim();
  const nota = async () => ((await f.locator('.c-ritaglio__nota:not([hidden])').textContent({ timeout: 1500 }).catch(() => '')) || '').trim();
  const p1 = await passo(), n1 = await nota();
  controlla(`passo 1 «${p1}»: «${n1}»`, p1 === '1 di 3 · Schermi larghi' && n1 === 'La foto è piccola: sugli schermi larghi sarà un po\' meno nitida.');
  await trascina(page, f.locator('.c-ritaglio'), true);
  await dito(page, f.getByRole('button', { name: 'Avanti' }));
  const p2 = await passo(), n2 = await nota();
  controlla(`passo 2 «${p2}»: «${n2}»`, p2 === '2 di 3 · Telefono' && n2 === 'La foto è piccola: sul telefono sarà un po\' meno nitida.');
  // spostata la foto con il dito, la X chiude al primo tocco
  // subito, entro i 150 ms che restano dopo il trascinamento (prima passava solo dopo 0,4 s: riprova del 2026-12-09)
  await trascina(page, f.locator('.c-ritaglio'), true);
  await dito(page, f.locator('.g-x'));
  const restaX = await page.locator('dialog.g-finestra[open]').count();
  controlla('dopo aver spostato la foto con il dito, la X chiude al primo tocco', !restaX);
  if (restaX) await dito(page, f.locator('.g-x'));
  // … e anche un tocco fuori dalla finestra
  f = await apriRitaglio(page, 'su-misura:eroe.immagine', 1000, 1250);
  await trascina(page, f.locator('.c-ritaglio'), true);
  const d = await f.boundingBox();
  await page.touchscreen.tap(195, Math.max(5, d.y - 20));
  await page.waitForTimeout(400);
  const restaFuori = await page.locator('dialog.g-finestra[open]').count();
  controlla(`dopo aver spostato la foto con il dito, un tocco fuori chiude al primo tocco (finestra da y=${Math.round(d.y)})`, d.y > 30 && !restaFuori);
  if (restaFuori) await dito(page, f.locator('.g-x'));
  // un tocco sulla X senza aver trascinato: si chiude (com'era)
  f = await apriRitaglio(page, 'su-misura:eroe.immagine', 1000, 1250);
  await dito(page, f.locator('.g-x'));
  controlla('senza trascinare, la X chiude al primo tocco', !(await page.locator('dialog.g-finestra[open]').count()));
  // un riquadro con un ritaglio solo: il passo è «Ritaglio» e l'avviso parla degli schermi grandi
  await apriPagina(page, 'home');
  f = await apriRitaglio(page, 'home:categorie.riquadri.1.immagine', 1000, 800);
  const p3 = await passo(), n3 = await nota(), t3 = ((await f.locator('.g-finestra__titolo').textContent()) || '').trim();
  controlla(`un ritaglio solo: «${t3}», «${p3}», «${n3}»`, t3 === 'Ritaglia la foto' && p3 === '1 di 2 · Ritaglio' && n3 === 'La foto è piccola: sugli schermi grandi sarà un po\' meno nitida.');
  await dito(page, f.locator('.g-x'));
  controlla('… e la X chiude', !(await page.locator('dialog.g-finestra[open]').count()));
}

// ------------------------------------------------------------------ 4. tutto nascosto, tutte le foto cambiate

const PAGINE = ['home', 'su-misura', 'collezione', 'chi-siamo', 'rivenditori', 'dove-siamo', 'tutte'];

async function proveTutto(page) {
  console.log('\nTutto nascosto, tutte le foto cambiate (computer)');
  let nascoste = 0, conferme = 0, frasi = [];
  for (const id of PAGINE) {
    await apriPagina(page, id);
    const x = await mettiTutte(page, false, false);
    nascoste += x.fatte; conferme += x.conConferma; frasi.push(...x.dettagli);
  }
  let totale = 0;
  for (const id of PAGINE) totale += (await api(page, 'GET', `sezioni/${id}`)).nascoste.length;
  controlla(`nascoste con «Mostra sul sito»: ${nascoste}, ognuna dopo una domanda`, nascoste === 22 && conferme === 22 && totale === 22, `${nascoste} ${conferme} ${totale}`);
  controlla('… la domanda dice cosa cambia e che testi e foto restano', frasi.every((t) => t.includes('Testi e foto restano qui')) && frasi.some((t) => t.includes('Spariscono anche da Google.')));
  await apriPagina(page, 'home');
  controlla('una sezione nascosta resta nel backoffice, segnata «Nascosta»', (await page.locator('[data-sezione="nastro"] .g-pillola', { hasText: 'Nascosta' }).count()) === 1 && (await page.locator('[data-sezione="nastro"] .g-testo').count()) > 0);

  // tutte le foto: quelle non ancora cambiate
  const foto = await immagine(page, 3200, 2400, 'image/jpeg', '#5b2a4a');
  let cambiate = 0;
  for (const id of PAGINE) {
    await apriPagina(page, id);
    const riquadri = await page.locator('[data-riquadro]').evaluateAll((xs) => xs.filter((x) => !x.querySelector('.g-pillola--blu')).map((x) => x.dataset.riquadro));
    for (const q of riquadri) {
      await carica(page, false, q, foto, `Foto di prova per ${q.split(':')[1].replace(/\./g, ' ')}`);
      cambiate++;
    }
  }
  let tutte = 0, tot = 0;
  for (const id of PAGINE) { const s = await api(page, 'GET', `sezioni/${id}`); for (const x of Object.values(s.foto)) { tot++; if (x.cambiata) tutte++; } }
  controlla(`tutte le foto cambiate (${tutte} di ${tot})`, tutte === tot && tot === 30, `${cambiate} caricate ora`);
  await apriPagina(page, 'home');
  await page.locator('fieldset.g-apertura label', { hasText: 'Una foto al posto del video' }).click();
  await page.locator('fieldset.g-apertura input[value=foto]:checked').waitFor({ timeout: 8000 });
  await aspettaPagina(page, '/', (h) => !h.includes('data-selettore') && !h.includes('data-video-eroe'));

  const pagine = await controllaPagine(page, 'tutto nascosto');
  const h = (p) => pagine.get(p)?.html || '';
  controlla('pagina iniziale: niente nastro, selettore, collezione, Chi siamo, su misura, rivenditori', !/class="nastro"|data-selettore|data-mestiere|class="strade"|class="sezione sezione--griglia vetrina"|class="riquadri"/.test(h('/')));
  controlla('… «Vedi la collezione» porta alla pagina Collezione', /class="pillola pillola--chiara" href="\/collezione\/"/.test(h('/')));
  controlla('nessuna pagina con il tasto fisso di WhatsApp', [...pagine.values()].every((x) => !x.html.includes('data-pillola-fissa')));
  const faq = (x) => /"@type":"FAQPage"/.test(x);
  controlla('su misura e rivenditori: niente domande frequenti, nemmeno per Google', !faq(h('/camicie-su-misura/')) && !faq(h('/diventa-rivenditore/')) && !/class="domande/.test(h('/camicie-su-misura/')));
  controlla('rivenditori: i servizi per Google senza ancore che non ci sono', !/"url":"[^"]*diventa-rivenditore\/#(rivenditore-endero|conto-terzi|su-misura)"/.test(h('/diventa-rivenditore/')));
  controlla('i moduli restano: presa misure, rivenditori, contatti', ['/camicie-su-misura/', '/diventa-rivenditore/', '/dove-siamo/'].every((p) => h(p).includes('data-modulo')));
  controlla('Chi siamo: solo la cima', !/class="capitolo"|class="nastro|class="chiusura/.test(h('/chi-siamo/')));

  // nel browser: nessun errore degli script con le sezioni nascoste (scorrimento, selettore, salto guidato)
  for (const [nome, opzioni] of [['computer', { viewport: { width: 1366, height: 800 } }], ['telefono', { ...devices['iPhone 14'] }]]) {
    const c = await page.context().browser().newContext({ ...opzioni, locale: 'it-IT', reducedMotion: 'no-preference' });
    const p = await c.newPage();
    const errori = [];
    p.on('pageerror', (e) => errori.push(String(e)));
    for (const indirizzo of ['/', '/chi-siamo/', '/diventa-rivenditore/', '/camicie-su-misura/', '/dove-siamo/', '/collezione/']) {
      await p.goto(`${BASE}${indirizzo}`, { waitUntil: 'load' });
      await p.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 700) { scrollTo(0, y); await new Promise((f) => setTimeout(f, 40)); } });
      await p.waitForTimeout(300);
    }
    controlla(`sito con tutto nascosto, ${nome}: nessun errore degli script`, !errori.length, errori.join(' | '));
    await p.goto(`${BASE}/`, { waitUntil: 'load' });
    controlla(`… ${nome}: niente strisce di lato nella pagina iniziale`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await p.screenshot({ path: join(CARTELLA, `sezioni-sito-nascosto-${nome}.png`) });
    await c.close();
  }
}

// ------------------------------------------------------------------ 5. tutto com'era

async function proveRitorno(page) {
  console.log('\nTutto com\'era (computer)');
  const prima = await page.request.get(`${BASE}/`).then((r) => r.text());
  const vecchie = [...new Set([...prima.matchAll(/\/foto\/sezioni\/sez-[a-z0-9]{10}-[ov]-\d+\.(?:webp|jpg)/g)].map((m) => m[0]))];
  let tolte = 0, domande = 0, rimesse = 0, confermeMostra = 0;
  for (const id of PAGINE) {
    await apriPagina(page, id);
    for (let giro = 0; giro < 40; giro++) {
      const t = page.locator('[data-riquadro] button', { hasText: /^(Torna alla foto di partenza|Togli la foto)$/ }).first();
      if (!(await t.count())) break;
      const q = await t.evaluate((x) => x.closest('[data-riquadro]').dataset.riquadro);
      await t.scrollIntoViewIfNeeded();
      await t.click();
      const d = domanda(page);
      await d.waitFor();
      domande++;
      await d.getByRole('button', { name: /^(Torna alla foto di partenza|Togli la foto)$/ }).click();
      await page.locator(`[data-riquadro="${q}"] button`, { hasText: /^(Torna alla foto di partenza|Togli la foto)$/ }).waitFor({ state: 'detached', timeout: 8000 });
      tolte++;
    }
    const x = await mettiTutte(page, false, true);
    rimesse += x.fatte; confermeMostra += x.conConferma;
  }
  controlla(`foto rimesse com'erano: ${tolte}, ognuna dopo una domanda`, tolte === 30 && domande === 30);
  controlla(`sezioni di nuovo sul sito: ${rimesse}, con un tocco (senza domande)`, rimesse === 22 && confermeMostra === 0);
  const st = await api(page, 'GET', 'sezioni/home');
  controlla('in cima torna il video da solo (la foto al posto del video è tolta)', st.apertura === 'video' && !st.foto['home:eroe.fondo'].miniatura);
  let ancora = 0;
  for (const id of PAGINE) { const s = await api(page, 'GET', `sezioni/${id}`); ancora += s.nascoste.length + Object.values(s.foto).filter((x) => x.cambiato).length; }
  controlla('niente più di cambiato', ancora === 0);
  const pagine = await controllaPagine(page, 'tutto com\'era');
  const nuove = [...pagine.values()].filter((x) => x.html.includes('/foto/sezioni/')).length;
  controlla('nessuna pagina con le foto caricate', nuove === 0);
  // le pagine del Worker come quelle del build (le risorse con l'impronta sono le stesse)
  const diverse = [];
  for (const [p, x] of pagine) {
    const f = join(RADICE, 'dist', p, 'index.html');
    if (existsSync(f) && readFileSync(f, 'utf8') !== x.html) diverse.push(p);
  }
  controlla('le pagine tornano uguali a quelle del build', !diverse.length, diverse.slice(0, 8).join(' '));
  let via = 0;
  for (const u of vecchie) { if ((await page.request.get(`${BASE}${u}`)).status() === 404) via++; }
  controlla(`le foto caricate non ci sono più (${via} di ${vecchie.length})`, via === vecchie.length || (await (async () => { await attendi(4000); let n = 0; for (const u of vecchie) if ((await page.request.get(`${BASE}${u}`)).status() === 404) n++; return n === vecchie.length; })()));
}

// ------------------------------------------------------------------ via

(async () => {
  const browser = await chromium.launch();
  const errori = [];
  const guarda = (p) => {
    p.on('pageerror', (e) => errori.push(String(e)));
    p.on('console', (m) => { if (m.type() === 'error' && !/status of (400|401|404|409|413|422|503)/.test(m.text())) errori.push(m.text()); });
  };
  const computer = await browser.newContext({ viewport: { width: 1366, height: 800 }, locale: 'it-IT' });
  computer.setDefaultTimeout(10000);
  const page = await computer.newPage();
  guarda(page);
  await entra(page, 'prova@esempio.it');
  try { await proveApi(page); } catch (e) { controlla('API: la prova si è fermata', false, e.stack || e); }
  try { await proveComputer(page); } catch (e) { controlla('computer: la prova si è fermata', false, e.stack || e); }

  // il telefono: come Safari, il browser non sa fare WebP né AVIF (toBlob dà un PNG)
  const telefono = await browser.newContext({ ...devices['iPhone 14'], locale: 'it-IT' });
  telefono.setDefaultTimeout(10000);
  await telefono.addInitScript(() => {
    const vero = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (fatto, tipo, q) { return vero.call(this, fatto, /webp|avif/.test(String(tipo)) ? 'image/png' : tipo, q); };
  });
  const tel = await telefono.newPage();
  guarda(tel);
  await entra(tel, 'secondo@esempio.it');
  try { await proveTelefono(tel); } catch (e) { controlla('telefono: la prova si è fermata', false, e.stack || e); }
  try { await proveRitaglioTelefono(tel); } catch (e) { controlla('telefono, ritaglio: la prova si è fermata', false, e.stack || e); }
  await telefono.close();

  try { await proveTutto(page); } catch (e) { controlla('tutto nascosto: la prova si è fermata', false, e.stack || e); }
  try { await proveRitorno(page); } catch (e) { controlla('ritorno: la prova si è fermata', false, e.stack || e); }
  controlla('nessun errore nella console del backoffice', !errori.length, errori.join(' | '));
  await browser.close();
  console.log(`\n${passati} controlli passati, ${falliti} falliti`);
  process.exit(falliti ? 1 : 0);
})();
