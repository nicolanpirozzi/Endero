// Prova la parte «Prodotti» del backoffice (worker/gestione/catalogo.mjs, src/gestione/sezioni/prodotti.js) sul banco,
// con gesti veri, su computer (1366 × 800) e su iPhone 14: elenco, filtri, ricerca, un prodotto (dati, foto caricate,
// ritagliate e compresse nel browser), categorie; i casi sbagliati (campo vuoto, numero assurdo, doppio clic su Salva,
// file che non è una foto, foto troppo piccola) e che il sito pubblico, servito dal banco, cambi dopo «Salva».
// Dalla revisione d'uso del 2026-12-09: un PNG trasparente non diventa nero, un prodotto nuovo nasce spento («Pronto?»),
// spegnere ciò che è sul sito si conferma (prodotto e categoria), «Sul sito» scritto accanto agli interruttori, niente
// indirizzi sotto le categorie, titoli in una casella che va a capo, «Niente da salvare» se non si è cambiato niente.
// Dalla seconda verifica dello stesso giorno: aggiungere, spostare o togliere una foto non cancella ciò che è scritto nei
// Dati (e uscendo si chiede); «Niente da salvare» con uno spazio in più non chiede più niente uscendo; dopo «Accendi»
// nessuna domanda se non c'è niente da salvare; «Togli» nella finestra della categoria prima chiede; sotto una PNG il
// ritaglio mostra il fondo chiaro con cui si salva; l'indirizzo nuovo non taglia una parola; «nascosta» nel registro.
//
//   BANCO=<cartella> node tools/gestione-banco.mjs 8792 --nuovo        (in un altro terminale, dopo il build)
//   BANCO=<cartella> node tools/prova-gestione-catalogo.js http://127.0.0.1:8792
//
// Cambia il database del banco: si lancia su un banco nuovo (--nuovo).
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
/** Aspetta che `prova()` dia qualcosa di vero (le pagine del Worker si rifanno entro tre secondi dal salvataggio). */
async function aspetta(prova, ms = 10000) {
  const fine = Date.now() + ms;
  let v;
  while (Date.now() < fine) { v = await prova(); if (v) return v; await attendi(300); }
  return v;
}

// ------------------------------------------------------------------ entrare
async function codice(primaDi) {
  for (let i = 0; i < 80; i++) {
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
async function entra(page) {
  await page.goto(`${BASE}/gestione/`, { waitUntil: 'networkidle' });
  await page.fill('#accesso-email', EMAIL);
  const prima = leggiCodice();
  await page.click('button[type=submit]');
  await page.waitForSelector('#accesso-codice', { state: 'visible' });
  await page.fill('#accesso-codice', await codice(prima));
  await page.waitForSelector('.g-guscio', { timeout: 8000 });
}

// ------------------------------------------------------------------ aiuti
// (dalla pagina, come il backoffice: il cookie della sessione vale solo lì)
const apiDi = (page) => async (metodo, percorso, { data, multipart } = {}) => page.evaluate(async ([metodo, percorso, data, multipart]) => {
  const intestazioni = { 'X-Gestione': '1' };
  let corpo;
  if (multipart) {
    corpo = new FormData();
    for (const [k, v] of Object.entries(multipart)) {
      if (typeof v === 'string') corpo.append(k, v);
      else corpo.append(k, new Blob([v.vuoto ? new Uint8Array(v.vuoto) : Uint8Array.from(atob(v.b64), (c) => c.charCodeAt(0))], { type: v.mimeType }), v.name);
    }
  } else if (data !== undefined) { corpo = JSON.stringify(data); intestazioni['Content-Type'] = 'application/json'; }
  const r = await fetch(`/gestione/api/${percorso}`, { method: metodo, headers: intestazioni, body: corpo, credentials: 'same-origin' });
  return { stato: r.status, json: await r.json().catch(() => ({})) };
}, [metodo, percorso, data, multipart && Object.fromEntries(Object.entries(multipart).map(([k, v]) => [k, typeof v === 'string' ? v : { name: v.name, mimeType: v.mimeType, vuoto: v.vuoto || 0, b64: v.buffer ? v.buffer.toString('base64') : '' }]))]);
async function sito(page, percorso) {
  const r = await page.request.get(BASE + percorso, { maxRedirects: 0 });
  return { stato: r.status(), html: await r.text(), tipo: r.headers()['content-type'] || '', cache: r.headers()['cache-control'] || '', dove: r.headers().location || '' };
}
const titoloH1 = (html) => (html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/) || [])[1]?.replace(/<[^>]+>/g, '').trim() || '';
const filtriDi = (html) => [...html.matchAll(/data-filtro="([^"]*)"/g)].map((m) => m[1]).filter(Boolean);
const lookDi = (html) => [...html.matchAll(/data-look="([^"]*)"/g)].map((m) => m[1]);
const larghezzaPagina = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const avvisi = (page) => page.$$eval('.g-avviso', (a) => a.map((x) => x.textContent));
async function aspettaAvviso(page, re, ms = 15000) {
  // (un avviso già visto non conta due volte: dopo ogni attesa si segnano tutti)
  const trovato = await aspetta(async () => (await page.$$eval('.g-avviso:not([data-visto])', (a) => a.map((x) => x.textContent))).find((x) => re.test(x)), ms);
  await page.evaluate(() => document.querySelectorAll('.g-avviso').forEach((a) => { a.dataset.visto = '1'; }));
  return trovato;
}
/** Un'immagine fatta con una tela del browser (sfumatura e una scritta), nel formato chiesto. */
async function immagine(page, w, h, tipo = 'image/jpeg', colore = '#28406e', trasparente = false) {
  const b64 = await page.evaluate(([w, h, tipo, colore, trasparente]) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    const s = g.createLinearGradient(0, 0, w, h);
    s.addColorStop(0, colore); s.addColorStop(1, '#f1e6d2');
    g.fillStyle = s;
    // (trasparente: solo un riquadro al centro, il resto vuoto, come un capo scontornato)
    if (trasparente) g.fillRect(w * 0.4, h * 0.3, w * 0.2, h * 0.4); else g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff'; g.font = `${Math.round(h / 8)}px sans-serif`; g.fillText('PROVA', w * 0.1, h * 0.5);
    return c.toDataURL(tipo, 0.9).split(',')[1];
  }, [w, h, tipo, colore, trasparente]);
  return Buffer.from(b64, 'base64');
}
/** Il colore [r, g, b, a] di un punto di un'immagine del sito, letto dal browser. */
const puntoDi = (page, indirizzo, x, y) => page.evaluate(async ([indirizzo, x, y]) => {
  const i = new Image();
  i.src = indirizzo;
  await i.decode();
  const c = document.createElement('canvas');
  c.width = i.naturalWidth; c.height = i.naturalHeight;
  const g = c.getContext('2d');
  g.drawImage(i, 0, 0);
  return [...g.getImageData(x, y, 1, 1).data];
}, [indirizzo, x, y]);
/** La casella di un titolo lungo: un <textarea> che si legge intero (niente testo nascosto da scorrere). */
const intera = (loc) => loc.evaluate((t) => ({ tag: t.tagName, intera: t.scrollHeight <= t.clientHeight + 1, alta: t.clientHeight }));
/** Le misure scritte dentro un WebP o un JPEG. */
function misure(b) {
  if (b.slice(0, 4).toString() === 'RIFF') {
    const pezzo = b.slice(12, 16).toString();
    if (pezzo === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    if (pezzo === 'VP8L') return [1 + (((b[22] & 0x3f) << 8) | b[21]), 1 + (((b[24] & 0x0f) << 10) | (b[23] << 2) | ((b[22] & 0xc0) >> 6))];
    if (pezzo === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  }
  for (let i = 2; i < b.length - 9;) {
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}
/** Una strisciata vera del dito, da (x0, y0) a (x1, y1). */
async function striscia(page, x0, y0, x1, y1, passi = 10) {
  const cdp = page.__cdp || (page.__cdp = await page.context().newCDPSession(page));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
  for (let i = 1; i <= passi; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + ((x1 - x0) * i) / passi, y: y0 + ((y1 - y0) * i) / passi }] }); await page.waitForTimeout(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
const spostamento = (page) => page.$eval('.c-ritaglio__foto', (i) => i.style.transform);
const foto = (page, nome) => page.screenshot({ path: join(CARTELLA, `catalogo-${nome}.png`) });
const campo = (page, etichetta) => page.locator('.g-campo').filter({ has: page.locator('label', { hasText: etichetta }) }).first();
/** È aperta la domanda «Hai modifiche non salvate. Uscire senza salvare?»? */
const chiedeUscire = (page) => page.evaluate(() => [...document.querySelectorAll('dialog[open]')].some((d) => /modifiche non salvate/.test(d.textContent)));
/** Scrive in fondo a una casella con la tastiera, come una persona (prima un clic o un tocco sulla casella). */
async function scriviInFondo(page, loc, testo, tocco = false) {
  if (tocco) await loc.tap(); else await loc.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(testo);
}
/** Il colore [r, g, b] di un punto dello schermo, da una schermata di un punto. */
async function puntoSchermo(page, x, y) {
  const png = await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 } });
  return page.evaluate(async (b64) => {
    const i = new Image();
    i.src = `data:image/png;base64,${b64}`;
    await i.decode();
    const c = document.createElement('canvas');
    c.width = i.naturalWidth; c.height = i.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(i, 0, 0);
    return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3);
  }, png.toString('base64'));
}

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
    // (le risposte 401, 404, 409, 413 e 422 sono attese: prima di entrare e nei casi sbagliati)
    page.on('console', (m) => { if (m.type() === 'error' && !/status of (401|404|409|413|422)/.test(m.text())) errori.push(m.text()); });

    // prima di qualunque salvataggio il sito è quello del build
    let s = await sito(page, '/collezione/maglieria/dolcevita-trecce-blu-notte/');
    controlla('prima: la pagina del prodotto è quella del build', s.stato === 200 && /Dolcevita/i.test(titoloH1(s.html)), `${s.stato} ${titoloH1(s.html)}`);
    const mappaPrima = await sito(page, '/sitemap.xml');
    controlla('prima: la mappa del sito è quella del build, con i prodotti', mappaPrima.stato === 200 && /dolcevita-trecce-blu-notte\/<\/loc>/.test(mappaPrima.html));
    await page.goto(`${BASE}/gestione/`, { waitUntil: 'networkidle' });
    let r = await api('GET', 'catalogo');
    controlla('senza accesso: 401', r.stato === 401, String(r.stato));

    await entra(page);

    // ---------------------------------------------------------------- elenco
    await page.goto(`${BASE}/gestione/#/prodotti`);
    await page.waitForSelector('.c-riga');
    const righe = await page.$$eval('.c-riga', (x) => x.length);
    controlla(`elenco: i 46 prodotti di partenza (${righe})`, righe === 46);
    const filtri = await page.$$eval('.g-filtro', (x) => x.map((f) => f.textContent));
    controlla(`elenco: filtro «Tutti» e le quattro categorie (${filtri.join(' · ')})`, filtri.length === 5 && /Tutti\s*46/.test(filtri[0]));
    controlla('elenco: le miniature ci sono', await page.$$eval('.c-riga img.g-elenco__foto', (i) => i.length) === 46);
    controlla('elenco: «Sul sito» scritto accanto a ogni interruttore', await page.$$eval('.c-riga .c-sulsito', (x) => x.length === 46 && x.every((l) => l.textContent.trim() === 'Sul sito' && l.querySelector('.g-interruttore'))));
    controlla('elenco: nessuna striscia di lato', await larghezzaPagina(page));
    await foto(page, 'elenco-computer');
    controlla('seminare non cambia il sito (nessuna versione nuova)', (await sito(page, '/collezione/maglieria/dolcevita-trecce-blu-notte/')).stato === 200);
    await page.click('.g-filtro:has-text("Felpe")');
    controlla('filtro Felpe: 6 prodotti, senza intestazione', await page.$$eval('.c-riga', (x) => x.length) === 6 && !(await page.$('.c-gruppo__titolo')));
    await page.click('.g-filtro:has-text("Tutti")');
    await page.fill('.g-cerca', 'gessato');
    await page.waitForTimeout(500);
    const trovati = await page.$$eval('.c-riga .g-elenco__titolo', (x) => x.map((t) => t.textContent));
    controlla(`ricerca «gessato»: ${trovati.length} prodotti, tutti gessati, senza frecce`, trovati.length >= 2 && trovati.every((t) => /gessato/i.test(t)) && !(await page.$('.c-freccia')), trovati.join(' | '));
    await page.fill('.g-cerca', 'nessuno-così');
    await page.waitForTimeout(500);
    controlla('ricerca senza risultati: una frase', /Nessun prodotto/.test(await page.textContent('.g-vuoto')));
    await page.fill('.g-cerca', '');
    await page.waitForTimeout(500);

    // ---------------------------------------------------------------- ordine (su e giù), con il sito
    await page.click('.g-filtro:has-text("Maglieria")');
    const primaOrdine = await page.$$eval('.c-riga .g-elenco__titolo', (x) => x.map((t) => t.textContent));
    await page.click('.c-riga >> nth=0 >> .c-freccia[aria-label^="Sposta giù"]');
    await aspetta(async () => (await page.$$eval('.c-riga .g-elenco__titolo', (x) => x.map((t) => t.textContent)))[1] === primaOrdine[0], 6000);
    const dopoOrdine = await page.$$eval('.c-riga .g-elenco__titolo', (x) => x.map((t) => t.textContent));
    controlla('giù: il primo passa secondo', dopoOrdine[0] === primaOrdine[1] && dopoOrdine[1] === primaOrdine[0], dopoOrdine.slice(0, 2).join(' | '));
    controlla('giù: il fuoco resta sulla freccia del prodotto spostato', await page.evaluate(() => document.activeElement?.classList.contains('c-freccia')));
    s = await aspetta(async () => { const x = await sito(page, '/collezione/maglieria/'); return lookDi(x.html)[1] === 'maglieria-dolcevita-trecce-blu-notte' ? x : null; });
    controlla('sito: nella categoria il primo look ora è secondo', Boolean(s));
    // doppio clic veloce su «su»: un solo spostamento
    await page.dblclick('.c-riga >> nth=1 >> .c-freccia[aria-label^="Sposta su"]');
    await page.waitForTimeout(1500);
    const tornato = await page.$$eval('.c-riga .g-elenco__titolo', (x) => x.map((t) => t.textContent));
    controlla('doppio clic su «su»: torna com\'era, una volta sola', tornato[0] === primaOrdine[0] && tornato[1] === primaOrdine[1], tornato.slice(0, 3).join(' | '));
    await page.click('.g-filtro:has-text("Tutti")');

    // ---------------------------------------------------------------- un prodotto: i dati
    await page.click('.c-riga__apri:has-text("Dolcevita a trecce blu notte con pantaloni grigi")');
    await page.waitForSelector('.g-modulo');
    const id = decodeURIComponent(page.url().split('#/prodotti/')[1]);
    controlla(`prodotto: si apre (#/prodotti/${id}), con «Vedi la pagina»`, id === 'dolcevita-trecce-blu-notte' && await page.isVisible('.c-vedi'));
    await foto(page, 'prodotto-computer');
    controlla('prodotto: una foto, segnata «Lookbook»', await page.$$eval('.c-foto__voce', (x) => x.length) === 1 && await page.isVisible('.c-foto__prima'));
    const salva = '.g-scheda .g-modulo button[type=submit]';
    // titolo vuoto
    await campo(page, 'Titolo').locator('textarea').fill('');
    await page.click(salva);
    controlla('titolo vuoto: «Da riempire.» sotto la casella', /Da riempire/.test(await campo(page, 'Titolo').locator('.g-campo__errore').textContent()));
    // (il titolo va a capo e cresce: lungo si legge intero; Invio salva, non va a capo)
    const titoloLungo = 'Dolcevita a trecce blu notte con pantaloni grigi, un titolo lungo per vedere che si legge tutto fino in fondo';
    await campo(page, 'Titolo').locator('textarea').fill(titoloLungo);
    const tl = await intera(campo(page, 'Titolo').locator('textarea'));
    controlla(`titolo lungo: una casella che va a capo e si legge intera (${tl.alta} px)`, tl.tag === 'TEXTAREA' && tl.intera);
    await campo(page, 'Titolo').locator('textarea').fill('Dolcevita a trecce, blu notte');
    // prezzo assurdo, e non un numero
    await campo(page, 'Prezzo').locator('input').fill('99999999');
    await page.click(salva);
    await page.waitForTimeout(800);
    controlla('prezzo assurdo: l\'errore sotto il prezzo', /prezzo in euro/.test(await campo(page, 'Prezzo').locator('.g-campo__errore').textContent()));
    await campo(page, 'Prezzo').locator('input').fill('ottanta');
    await page.click(salva);
    await page.waitForTimeout(800);
    controlla('prezzo a parole: rifiutato', /prezzo in euro/.test(await campo(page, 'Prezzo').locator('.g-campo__errore').textContent()));
    await campo(page, 'Prezzo').locator('input').fill('0');
    await page.click(salva);
    await page.waitForTimeout(800);
    controlla('prezzo zero: «lascialo vuoto»', /vuoto/.test(await campo(page, 'Prezzo').locator('.g-campo__errore').textContent()));
    // tutto giusto, con un doppio clic su Salva
    await campo(page, 'Prezzo').locator('input').fill('85,50');
    await campo(page, 'Taglie').locator('input').fill('S, M, L, m, XL');
    await campo(page, 'Colori').locator('input').fill('Blu notte');
    await campo(page, 'Descrizione').locator('textarea').fill('Maglia a trecce, collo alto.\nFatta in Italia.');
    const registroPrima = (await api('GET', 'registro?cosa=prodotto')).json.voci?.filter((v) => v.rif === id).length || 0;
    await page.dblclick(salva);
    controlla('doppio clic su Salva: «Salvato»', Boolean(await aspettaAvviso(page, /Salvato/)));
    await page.waitForTimeout(800);
    const registroDopo = (await api('GET', 'registro?cosa=prodotto')).json.voci?.filter((v) => v.rif === id) || [];
    controlla('doppio clic su Salva: una sola voce nel registro', registroDopo.length === registroPrima + 1, `${registroPrima} → ${registroDopo.length}`);
    controlla(`registro: una frase che si legge («${registroDopo[0]?.frase}»)`, /prezzo — → 85,50 €/.test(registroDopo[0]?.frase || '') && /taglie/.test(registroDopo[0]?.frase || ''));
    controlla('il titolo nuovo è in testa', (await page.textContent('.g-titolo')) === 'Dolcevita a trecce, blu notte');
    controlla('taglie: senza doppioni', (await campo(page, 'Taglie').locator('input').inputValue()) === 'S, M, L, XL');
    s = await aspetta(async () => { const x = await sito(page, `/collezione/maglieria/${id}/`); return titoloH1(x.html) === 'Dolcevita a trecce, blu notte' ? x : null; });
    controlla('sito: la pagina del prodotto ha il titolo nuovo', Boolean(s));
    controlla('sito: prezzo, taglie e colori', Boolean(s) && /85,50/.test(s.html) && />XL</.test(s.html) && />Blu notte</.test(s.html));
    controlla('sito: con il prezzo, dati strutturati Product in euro', Boolean(s) && /"@type":"Product"[\s\S]*"price":"85.50"[\s\S]*"priceCurrency":"EUR"/.test(s.html));
    controlla('sito: <title> e descrizione nuovi', Boolean(s) && /<title>Dolcevita a trecce, blu notte · Endero<\/title>/.test(s.html) && /<meta name="description" content="Maglia a trecce, collo alto. Fatta in Italia\./.test(s.html));
    s = await sito(page, '/collezione/maglieria/');
    controlla('sito: nel lookbook il look porta il titolo nuovo', /data-titolo="Dolcevita a trecce, blu notte"/.test(s.html));
    // Salva senza aver cambiato niente: la frase comune, e nessuna voce nel registro
    await page.click(salva);
    controlla('Salva senza cambi: «Niente da salvare»', Boolean(await aspettaAvviso(page, /Niente da salvare/, 5000)));
    controlla('… nessuna voce nuova nel registro', ((await api('GET', 'registro?cosa=prodotto')).json.voci?.filter((v) => v.rif === id).length || 0) === registroPrima + 1);
    // uno spazio in fondo alla descrizione: il Worker lo toglie e dice che non c'è niente da salvare; uscendo non si chiede
    await scriviInFondo(page, campo(page, 'Descrizione').locator('textarea'), ' ');
    await page.click(salva);
    controlla('uno spazio in fondo alla descrizione, Salva: «Niente da salvare»', Boolean(await aspettaAvviso(page, /Niente da salvare/, 5000)));
    await page.click('.g-menu a[href="#/ordini"]');
    await page.waitForTimeout(600);
    controlla('… poi «Ordini»: nessuna domanda «Uscire senza salvare?»', !(await chiedeUscire(page)) && /#\/ordini/.test(page.url()));
    if (await chiedeUscire(page)) await page.click('.g-dialogo button[value=si]');
    await page.goto(`${BASE}/gestione/#/prodotti/${id}`);
    await page.waitForSelector('.g-scheda .g-modulo');

    // ---------------------------------------------------------------- nascosto e di nuovo sul sito
    await campo(page, 'Sul sito').locator('input').click();
    await page.click(salva);
    await page.waitForSelector('.g-dialogo');
    controlla('spegnere «Sul sito» e Salva: chiede conferma e dice che cosa sparisce', /Nascondere «Dolcevita a trecce, blu notte»\?/.test(await page.textContent('.g-dialogo')) && /Esce dal sito/.test(await page.textContent('.g-dialogo')));
    await page.click('.g-dialogo button[value=no]');
    await page.waitForTimeout(500);
    const dopoAnnulla = [(await api('GET', `catalogo/prodotti/${id}`)).json.prodotto?.visibile, await campo(page, 'Sul sito').locator('input').isChecked(),
      await page.$$eval('.g-avviso:not([data-visto])', (a) => a.map((x) => x.textContent).join(' | '))];
    controlla('… «Annulla»: resta sul sito, l\'interruttore torna acceso, niente «Salvato»', dopoAnnulla[0] === true && dopoAnnulla[1] && !/Salvato/.test(dopoAnnulla[2]), JSON.stringify(dopoAnnulla));
    await campo(page, 'Sul sito').locator('input').click();
    await page.click(salva);
    await page.waitForSelector('.g-dialogo');
    await page.click('.g-dialogo button[value=si]');
    await aspettaAvviso(page, /Salvato/);
    controlla('nascosto con la foto: la testa dice «Pronto?» con il tasto per accenderlo', Boolean(await aspetta(async () => /Pronto\?/.test(await page.textContent('.g-testa')) && await page.isVisible('.g-testa button:has-text("Accendi «Sul sito»")'), 5000)));
    s = await aspetta(async () => { const x = await sito(page, `/collezione/maglieria/${id}/`); return x.stato === 404 ? x : null; });
    controlla('nascosto: la sua pagina dà 404', Boolean(s));
    s = await sito(page, '/collezione/maglieria/');
    controlla('nascosto: fuori dal lookbook', !lookDi(s.html).includes('maglieria-dolcevita-trecce-blu-notte') && !s.html.includes(`/collezione/maglieria/${id}/`));
    s = await sito(page, '/sitemap.xml');
    controlla('nascosto: fuori dalla mappa del sito, che c\'è ancora', s.stato === 200 && !s.html.includes(`/${id}/</loc>`) && /maglieria\/<\/loc>/.test(s.html) && /<image:loc>/.test(s.html), s.html.slice(0, 200));
    await page.goto(`${BASE}/gestione/#/prodotti`);
    await page.waitForSelector('.c-riga');
    const voceNascosta = page.locator('.g-elenco__voce', { hasText: 'Dolcevita a trecce, blu notte' });
    controlla('elenco: il nascosto è spento, con «Nascosto»', /Nascosto/.test(await voceNascosta.textContent()) && /spenta/.test(await voceNascosta.getAttribute('class')));
    await voceNascosta.locator('.c-sulsito span').click();
    await aspettaAvviso(page, /Sul sito/);
    controlla('accendere dall\'elenco (toccando la scritta «Sul sito»): subito, senza domande', !(await page.$('.g-dialogo')));
    s = await aspetta(async () => { const x = await sito(page, `/collezione/maglieria/${id}/`); return x.stato === 200 ? x : null; });
    controlla('interruttore dell\'elenco: di nuovo sul sito', Boolean(s));

    // ---------------------------------------------------------------- un prodotto nuovo, con le foto
    await page.click('.g-testa__tasti button:has-text("Nuovo prodotto")');
    await page.waitForSelector('.g-finestra');
    await page.click('.g-finestra button[type=submit]');
    controlla('nuovo prodotto senza titolo: «Da riempire.»', /Da riempire/.test(await page.textContent('.g-finestra .g-campo__errore:not([hidden])')));
    controlla('nuovo prodotto: la finestra dice di accendere «Sul sito» dopo le foto', /accendi «Sul sito»/.test(await page.textContent('.g-finestra .c-frase')));
    await page.fill('.g-finestra textarea', 'Camicia di prova a righe');
    await page.dblclick('.g-finestra button[type=submit]');
    await page.waitForFunction(() => /#\/prodotti\/camicia-di-prova/.test(location.hash));
    await page.waitForSelector('.c-foto');
    const nuovo = decodeURIComponent(page.url().split('#/prodotti/')[1]);
    controlla(`nuovo prodotto: creato una volta sola (${nuovo})`, nuovo === 'camicia-di-prova-a-righe' && !(await api('GET', 'catalogo')).json.prodotti.some((p) => p.id === 'camicia-di-prova-a-righe-2'));
    controlla('nuovo prodotto: «Non è sul sito: manca la foto»', /manca la foto/.test(await page.textContent('.g-testa')));
    controlla('nuovo prodotto: nasce spento', (await api('GET', `catalogo/prodotti/${nuovo}`)).json.prodotto?.visibile === false && !(await campo(page, 'Sul sito').locator('input').isChecked()));
    controlla('nuovo prodotto: senza foto la pagina non c\'è', (await sito(page, `/collezione/maglieria/${nuovo}/`)).stato === 404);

    // un titolo lungo, fino ai 120 caratteri che il modulo accetta: il prodotto si crea, anche due volte con lo stesso
    // titolo (prima D1 rispondeva «LIKE or GLOB pattern too complex» e la pagina diceva «Qualcosa non è andato»)
    const lungo = 'Camicia di prova in popeline di cotone a righe sottili con collo francese, polsini doppi e taschino sul lato del cuore';
    const lungo120 = (lungo + ' xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx').slice(0, 120);
    const l1 = await api('POST', 'catalogo/prodotti', { data: { titolo: lungo120, categoria: 'maglieria' } });
    const l2 = await api('POST', 'catalogo/prodotti', { data: { titolo: lungo120, categoria: 'maglieria' } });
    controlla(`titolo di ${lungo120.length} caratteri: il prodotto si crea, due volte con due indirizzi (${l1.json.id} · ${l2.json.id})`,
      lungo120.length === 120 && l1.stato === 201 && l2.stato === 201 && Boolean(l1.json.id) && l2.json.id === `${l1.json.id}-2`, `${l1.stato} ${l2.stato}`);
    // (l'indirizzo si taglia all'ultimo trattino: nessuna parola resta a metà; revisione del 2026-12-09)
    const giacca = await api('POST', 'catalogo/prodotti', { data: { titolo: 'Giacca doppiopetto in lana fredda blu notte con revers a lancia e bottoni in corno naturale, foderata in cupro', categoria: 'maglieria' } });
    controlla(`titolo lungo: l'indirizzo finisce con una parola intera (${giacca.json.id} · ${l1.json.id})`,
      giacca.json.id === 'giacca-doppiopetto-in-lana-fredda-blu-notte-con' && l1.json.id === 'camicia-di-prova-in-popeline-di-cotone-a-righe');
    for (const x of [l1, l2, giacca]) if (x.json.id) await api('DELETE', `catalogo/prodotti/${x.json.id}`, { data: {} });
    controlla('titolo lungo: tolti tutti e due', !(await api('GET', 'catalogo')).json.prodotti.some((p) => p.id === l1.json.id || p.id === l2.json.id));

    // file sbagliati
    await page.setInputFiles('.c-foto__scegli input[type=file]', { name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('non sono una foto') });
    controlla('un file di testo: «Questa non è una foto.»', Boolean(await aspettaAvviso(page, /non è una foto/, 4000)) && !(await page.$('.c-ritaglio')));
    await page.setInputFiles('.c-foto__scegli input[type=file]', { name: 'piccola.png', mimeType: 'image/png', buffer: await immagine(page, 200, 200, 'image/png') });
    controlla('una foto troppo piccola: lo dice', Boolean(await aspettaAvviso(page, /troppo piccola/, 4000)) && !(await page.$('.c-ritaglio')));
    // e dal Worker: un file che dice di essere WebP e non lo è, una proporzione sbagliata, una misura che non torna
    const png = await immagine(page, 400, 600, 'image/png');
    r = await api('POST', `catalogo/prodotti/${nuovo}/foto`, { multipart: { larghezza: '400', altezza: '600', file: { name: '400.webp', mimeType: 'image/webp', buffer: png } } });
    controlla(`Worker: un PNG chiamato .webp è rifiutato (${r.stato})`, r.stato === 422 && /non è una foto/.test(r.json.errore));
    const webp400 = await immagine(page, 400, 600, 'image/webp');
    r = await api('POST', `catalogo/prodotti/${nuovo}/foto`, { multipart: { larghezza: '400', altezza: '400', file: { name: '400.webp', mimeType: 'image/webp', buffer: webp400 } } });
    controlla(`Worker: proporzione sbagliata, rifiutata (${r.stato})`, r.stato === 422 && /verticale/.test(r.json.errore));
    r = await api('POST', `catalogo/prodotti/${nuovo}/foto`, { multipart: { larghezza: '800', altezza: '1200', file: { name: '800.webp', mimeType: 'image/webp', buffer: webp400 } } });
    controlla(`Worker: una misura che non torna, rifiutata (${r.stato})`, r.stato === 422 && /non si legge/.test(r.json.errore));
    r = await api('POST', `catalogo/prodotti/${nuovo}/foto`, { multipart: { larghezza: '1400', altezza: '2100', file: { name: '1400.webp', mimeType: 'image/webp', vuoto: 11 * 1024 * 1024 } } });
    controlla(`Worker: troppo pesante, rifiutata (${r.stato})`, r.stato === 413 && /pesante/.test(r.json.errore));
    controlla('dopo i rifiuti: ancora nessuna foto', (await api('GET', `catalogo/prodotti/${nuovo}`)).json.foto.length === 0);

    // una foto vera: grande e verticale, ritagliata spostandola e ingrandendola
    await page.setInputFiles('.c-foto__scegli input[type=file]', { name: 'scatto.jpg', mimeType: 'image/jpeg', buffer: await immagine(page, 2000, 3000) });
    await page.waitForSelector('.c-ritaglio');
    await page.waitForTimeout(400);
    const box = await page.locator('.c-ritaglio').boundingBox();
    controlla('ritaglio: la cornice è verticale (2:3)', Math.abs(box.width / box.height - 2 / 3) < 0.02, `${box.width} × ${box.height}`);
    // ingrandire con la tastiera sulla barra, poi trascinare con il mouse e lasciare fuori dalla cornice
    await page.focus('.c-ritaglio__lente');
    for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowRight');
    const t0 = await spostamento(page);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width + 260, box.y + box.height / 2 + 40, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const t1 = await spostamento(page);
    await foto(page, 'ritaglio-computer');
    controlla('ritaglio: trascinando la foto si sposta', t0 !== t1, `${t0} → ${t1}`);
    controlla('ritaglio: lasciando il mouse fuori la finestra resta aperta', await page.isVisible('.c-ritaglio'));
    await page.click('.g-finestra button:has-text("Usa questa foto")');
    controlla('foto: «Foto aggiunta»', Boolean(await aspettaAvviso(page, /Foto aggiunta/, 30000)));
    await page.waitForSelector('.c-foto__voce');
    controlla('foto: nella griglia, prima e «Lookbook»', await page.$$eval('.c-foto__voce', (x) => x.length) === 1);
    let dettaglio = (await api('GET', `catalogo/prodotti/${nuovo}`)).json;
    const foto1 = dettaglio.foto[0]?.nome || '';
    controlla(`foto: il nome di una foto caricata (${foto1})`, /^foto-[a-z0-9]{10}$/.test(foto1));
    await page.waitForTimeout(1500);
    controlla('con la foto, ancora spento: la sua pagina non c\'è', (await sito(page, `/collezione/maglieria/${nuovo}/`)).stato === 404);
    controlla('con la foto: la testa dice «Pronto?» e «Accendi «Sul sito»»', Boolean(await aspetta(async () => /Pronto\?/.test(await page.textContent('.g-testa')), 5000)));
    // (accendere dalla testa non rifà la schermata: ciò che si sta scrivendo nei dati resta)
    await campo(page, 'Taglie').locator('input').fill('M, L');
    await page.click('.g-testa button:has-text("Accendi «Sul sito»")');
    await aspettaAvviso(page, /Sul sito/);
    controlla('«Accendi «Sul sito»»: la testa dice «Sul sito», l\'interruttore dei dati è acceso', Boolean(await aspetta(async () => await page.isVisible('.g-testa .c-vedi'), 5000)) && await campo(page, 'Sul sito').locator('input').isChecked());
    controlla('… e i dati scritti e non salvati restano', (await campo(page, 'Taglie').locator('input').inputValue()) === 'M, L');
    await campo(page, 'Taglie').locator('input').fill('');
    // (le foto non rifanno la schermata: il titolo scritto e non salvato resta dopo aggiungere, spostare e togliere)
    const titoloDati = campo(page, 'Titolo').locator('textarea');
    await scriviInFondo(page, titoloDati, ' SCRITTO');
    s = await aspetta(async () => { const x = await sito(page, `/collezione/maglieria/${nuovo}/`); return x.stato === 200 ? x : null; });
    controlla('sito: acceso, il prodotto nuovo ha la sua pagina', Boolean(s) && titoloH1(s.html) === 'Camicia di prova a righe');
    const src = (s?.html.match(new RegExp(`src="(/foto/collezione/${foto1}-v-\\d+\\.(?:webp|jpg))"`)) || [])[1];
    controlla('sito: la foto è nella pagina, con le tre larghezze', Boolean(src) && new RegExp(`${foto1}-v-1400\\.`).test(s.html) && new RegExp(`${foto1}-v-400\\.`).test(s.html), src);
    const img = src ? await page.request.get(BASE + src.replace(/-v-\d+\./, '-v-400.')) : null;
    const corpo = img ? await img.body() : Buffer.alloc(0);
    // (nel browser al più un giorno, non un anno: una foto tolta non deve restare in giro; revisione del 2026-12-09)
    controlla(`sito: la foto si scarica, con il tipo giusto e un giorno di cache (${img?.headers()['content-type']} · ${img?.headers()['cache-control']})`, img?.status() === 200 && /^image\/(webp|jpeg)$/.test(img.headers()['content-type']) && /max-age=86400\b/.test(img.headers()['cache-control']) && !/immutable/.test(img.headers()['cache-control']));
    controlla(`sito: la foto da 400 è 400 × 600 (${misure(corpo)})`, String(misure(corpo)) === '400,600');
    controlla('sito: una foto caricata che non c\'è dà 404', (await sito(page, '/foto/collezione/foto-zzzzzzzzzz-v-400.webp')).stato === 404);
    s = await sito(page, '/collezione/maglieria/');
    controlla('sito: il prodotto nuovo è nel lookbook, in fondo', lookDi(s.html).at(-1) === foto1);
    s = await sito(page, '/sitemap.xml');
    controlla('sito: il prodotto nuovo è nella mappa, con la sua foto', s.html.includes(`/collezione/maglieria/${nuovo}/</loc>`) && s.html.includes(`/foto/collezione/${foto1}-v-`));

    // una seconda foto (un PNG in orizzontale, con le parti trasparenti: si ritaglia al centro), poi diventa la prima, poi si toglie
    await page.setInputFiles('.c-foto__scegli input[type=file]', { name: 'scontornata.png', mimeType: 'image/png', buffer: await immagine(page, 1800, 1200, 'image/png', '#7a2d1c', true) });
    await page.waitForSelector('.c-ritaglio');
    await page.waitForTimeout(300);
    // (nel ritaglio, dove la PNG è vuota, il fondo che si vede: in alto a sinistra, lontano dalle righe dei terzi)
    const cornice = await page.locator('.c-ritaglio').boundingBox();
    const nelRitaglio = await puntoSchermo(page, cornice.x + cornice.width * 0.15, cornice.y + cornice.height * 0.15);
    await page.click('.g-finestra button:has-text("Usa questa foto")');
    await aspettaAvviso(page, /Foto aggiunta/, 30000);
    await aspetta(async () => (await page.$$eval('.c-foto__voce', (x) => x.length)) === 2, 6000);
    controlla('foto aggiunta: il titolo scritto e non salvato resta', (await titoloDati.inputValue()) === 'Camicia di prova a righe SCRITTO', await titoloDati.inputValue());
    dettaglio = (await api('GET', `catalogo/prodotti/${nuovo}`)).json;
    const foto2 = dettaglio.foto[1]?.nome;
    controlla('seconda foto: aggiunta in fondo', dettaglio.foto.length === 2 && foto2 !== foto1);
    const angolo = await puntoDi(page, (await sito(page, `/foto/collezione/${foto2}-v-400.webp`)).stato === 200 ? `/foto/collezione/${foto2}-v-400.webp` : `/foto/collezione/${foto2}-v-400.jpg`, 3, 3);
    controlla(`PNG trasparente: dove era vuoto il fondo è chiaro, non nero (${angolo.join(',')})`, angolo.slice(0, 3).every((v) => v > 235));
    controlla(`PNG trasparente: nel ritaglio si vede lo stesso fondo chiaro con cui si salva (${nelRitaglio.join(',')})`, nelRitaglio.every((v, i) => Math.abs(v - angolo[i]) <= 6));
    await page.click('.c-foto__voce >> nth=1 >> .c-freccia[aria-label$="sposta prima"]');
    await aspettaAvviso(page, /Nuova foto del lookbook/);
    controlla('foto spostata: il titolo scritto resta', (await titoloDati.inputValue()) === 'Camicia di prova a righe SCRITTO');
    s = await aspetta(async () => { const x = await sito(page, '/collezione/maglieria/'); return lookDi(x.html).at(-1) === foto2 ? x : null; });
    controlla('sito: la foto spostata prima è quella del lookbook', Boolean(s));
    // la prima spostata dopo: anche così cambia la foto del lookbook, e l'avviso lo dice (seconda verifica dal telefono
    // del 2026-12-09: diceva «Spostata»); poi di nuovo com'era
    await page.click('.c-foto__voce >> nth=0 >> .c-freccia[aria-label$="sposta dopo"]');
    controlla('la prima foto spostata dopo: «Nuova foto del lookbook»', /Nuova foto del lookbook/.test(await aspettaAvviso(page, /Nuova foto del lookbook|Spostata/)));
    await aspetta(async () => (await api('GET', `catalogo/prodotti/${nuovo}`)).json.foto[0]?.nome === foto1, 6000);
    await page.click('.c-foto__voce >> nth=1 >> .c-freccia[aria-label$="sposta prima"]');
    await aspettaAvviso(page, /Nuova foto del lookbook/);
    await aspetta(async () => (await api('GET', `catalogo/prodotti/${nuovo}`)).json.foto[0]?.nome === foto2, 6000);
    await page.waitForSelector('.c-foto__voce >> nth=1');
    await page.click('.c-foto__voce >> nth=1 >> .c-foto__togli');
    await page.waitForSelector('.g-dialogo');
    await page.click('.g-dialogo button[value=si]');
    await aspettaAvviso(page, /Foto tolta/);
    await aspetta(async () => (await page.$$eval('.c-foto__voce', (x) => x.length)) === 1, 6000);
    controlla('togliere una foto: resta l\'altra', (await api('GET', `catalogo/prodotti/${nuovo}`)).json.foto.map((f) => f.nome).join() === foto2);
    controlla('la foto tolta non si scarica più', await aspetta(async () => (await sito(page, `/foto/collezione/${foto1}-v-400.webp`)).stato === 404, 4000));
    controlla('foto tolta: il titolo scritto resta', (await titoloDati.inputValue()) === 'Camicia di prova a righe SCRITTO');
    // uscendo con il titolo non salvato si chiede; «Resta» lascia tutto com'è
    await page.click('.g-menu a[href="#/ordini"]');
    await page.waitForTimeout(600);
    const chiede = await chiedeUscire(page);
    controlla('… uscendo con il titolo non salvato: «Uscire senza salvare?»', chiede);
    // (senza la domanda si è già usciti: si torna al prodotto, così la prova va avanti)
    if (chiede) await page.click('.g-dialogo button[value=no]'); else await page.goto(`${BASE}/gestione/#/prodotti/${nuovo}`);
    await page.waitForSelector('.g-scheda .g-modulo');
    await page.waitForTimeout(400);
    controlla('… «Resta»: sul prodotto, con il titolo scritto', /#\/prodotti\//.test(page.url()) && (await titoloDati.inputValue()) === 'Camicia di prova a righe SCRITTO');
    // rimesso com'era (anche le taglie, toccate prima di «Accendi»): andando via nessuna domanda
    await titoloDati.fill('Camicia di prova a righe');

    // ---------------------------------------------------------------- categorie
    await page.goto(`${BASE}/gestione/#/prodotti/categorie`);
    await page.waitForTimeout(500);
    controlla('… titolo e taglie rimessi com\'erano, dopo «Accendi» e le foto: alle categorie senza domande', !(await chiedeUscire(page)));
    if (await chiedeUscire(page)) await page.click('.g-dialogo button[value=si]');
    await page.waitForSelector('.c-riga');
    await foto(page, 'categorie-computer');
    controlla('categorie: le quattro di partenza', await page.$$eval('.c-riga', (x) => x.length) === 4);
    controlla('categorie: sotto il nome solo quanti prodotti, senza indirizzi', await page.$$eval('.c-riga .g-elenco__sotto', (x) => x.length === 4 && x.every((s) => /^\d+ prodott[oi]$/.test(s.textContent))));
    controlla('categorie: «Sul sito» scritto accanto agli interruttori', await page.$$eval('.c-riga .c-sulsito', (x) => x.length === 4 && x.every((l) => l.textContent.trim() === 'Sul sito')));
    await page.click('.g-testa__tasti button:has-text("Nuova categoria")');
    await page.fill('.g-finestra input[type=text]', 'Camicie');
    await page.click('.g-finestra button[type=submit]');
    await aspetta(async () => (await page.$$eval('.c-riga', (x) => x.length)) === 5, 6000);
    const camicie = page.locator('.g-elenco__voce', { hasText: 'Camicie' });
    controlla('categoria nuova: in fondo, «Non si vede» finché è vuota', /nessun prodotto sul sito/.test(await camicie.textContent()));
    controlla('categoria vuota: nessuna pagina', (await sito(page, '/collezione/camicie/')).stato === 404);
    // togliere una categoria vuota: la domanda dice in parole semplici che non si vede (qui si annulla)
    await page.click('.c-riga__apri:has-text("Camicie")');
    await page.waitForSelector('.g-finestra .g-modulo');
    const tc = await intera(page.locator('.g-finestra .g-campo', { hasText: 'Titolo della pagina' }).locator('textarea'));
    controlla('categoria: «Titolo della pagina» in una casella che si legge intera', tc.tag === 'TEXTAREA' && tc.intera);
    await page.click('.g-finestra button[type=submit]');
    controlla('categoria: Salva senza cambi, «Niente da salvare»', Boolean(await aspettaAvviso(page, /Niente da salvare/, 5000)));
    // uno spazio in fondo al testo della pagina: «Niente da salvare», e poi «Togli» non chiede «Uscire senza salvare?»
    await scriviInFondo(page, page.locator('.g-finestra .g-campo', { hasText: 'Testo della pagina' }).locator('textarea'), ' ');
    await page.click('.g-finestra button[type=submit]');
    controlla('categoria: uno spazio in fondo al testo, Salva: «Niente da salvare»', Boolean(await aspettaAvviso(page, /Niente da salvare/, 5000)));
    await page.click('.g-finestra button:has-text("Togli")');
    await page.waitForSelector('.g-dialogo');
    controlla('… poi «Togli»: nessuna domanda «Uscire senza salvare?»', !(await chiedeUscire(page)));
    controlla('togliere una categoria vuota: «È vuota: nessuno la vede sul sito.»', /È vuota: nessuno la vede sul sito\./.test(await page.textContent('.g-dialogo')));
    await page.click('.g-dialogo button[value=no]');
    await page.waitForTimeout(300);
    controlla('… «Annulla»: resta', await page.$$eval('.c-riga', (x) => x.length) === 5);
    // il prodotto nuovo passa in Camicie
    await page.goto(`${BASE}/gestione/#/prodotti/${nuovo}`);
    await page.waitForSelector('.g-modulo');
    await campo(page, 'Categoria').locator('select').selectOption('camicie');
    await page.click(salva);
    await aspettaAvviso(page, /Salvato/);
    s = await aspetta(async () => { const x = await sito(page, '/collezione/camicie/'); return x.stato === 200 ? x : null; });
    controlla('sito: con un prodotto la categoria ha la sua pagina', Boolean(s) && titoloH1(s.html) === 'Camicie');
    controlla('sito: il prodotto si sposta sotto la categoria nuova', (await sito(page, `/collezione/camicie/${nuovo}/`)).stato === 200);
    // (il suo indirizzo di prima porta a quello nuovo: link su Google o mandati su WhatsApp; revisione del 2026-12-09)
    s = await sito(page, `/collezione/maglieria/${nuovo}/`);
    controlla('sito: l\'indirizzo di prima porta a quello nuovo (301)', s.stato === 301 && s.dove === `/collezione/camicie/${nuovo}/`, `${s.stato} ${s.dove}`);
    s = await sito(page, '/collezione/');
    controlla(`sito: la collezione ha il filtro nuovo, in fondo (${filtriDi(s.html).join(', ')})`, filtriDi(s.html).at(-1) === 'camicie');
    s = await sito(page, '/');
    controlla('sito: la pagina iniziale porta a tutte le categorie', s.html.includes('href="/collezione/camicie/"') || /\/collezione\/"/.test(s.html));
    // la categoria: descrizione per Google troppo corta, poi giusta; e il suo ordine
    await page.goto(`${BASE}/gestione/#/prodotti/categorie`);
    await page.waitForSelector('.c-riga');
    await page.click('.c-riga__apri:has-text("Camicie")');
    await page.waitForSelector('.g-finestra .g-modulo');
    await page.locator('.g-finestra .g-campo', { hasText: 'Descrizione per Google' }).locator('textarea').fill('Troppo corta.');
    await page.click('.g-finestra button[type=submit]');
    await page.waitForTimeout(800);
    controlla('categoria: descrizione per Google corta, l\'errore sotto', /Almeno 70/.test(await page.locator('.g-finestra .g-campo', { hasText: 'Descrizione per Google' }).locator('.g-campo__errore').textContent()));
    const meta = 'Camicie Endero fatte in Italia: righe, tinte unite e quadri. Guarda le foto e chiedi la disponibilità.';
    await page.locator('.g-finestra .g-campo', { hasText: 'Descrizione per Google' }).locator('textarea').fill(meta);
    await page.locator('.g-finestra .g-campo', { hasText: 'Testo della pagina' }).locator('textarea').fill('Le camicie della collezione.');
    await page.click('.g-finestra button[type=submit]');
    await page.waitForSelector('.g-finestra', { state: 'detached' });
    s = await aspetta(async () => { const x = await sito(page, '/collezione/camicie/'); return x.html.includes(`content="${meta}"`) ? x : null; });
    controlla('sito: la categoria ha la descrizione per Google e il testo nuovi', Boolean(s) && /Le camicie della collezione\./.test(s.html));
    await page.click('.c-riga >> nth=4 >> .c-freccia[aria-label^="Sposta su"]');
    s = await aspetta(async () => { const x = await sito(page, '/collezione/'); const f = filtriDi(x.html); return f.indexOf('camicie') === f.length - 2 ? x : null; });
    controlla('categorie: «su» la sposta prima anche sul sito', Boolean(s), filtriDi(s?.html || '').join(', '));
    // nascosta: niente pagina, niente prodotti, i link della pagina iniziale portano alla collezione
    await page.waitForSelector('.g-elenco__voce:has-text("Giacche e cappotti") .g-interruttore');
    const giacche = (await api('GET', 'catalogo')).json.prodotti.filter((p) => p.categoria === 'giacche-e-cappotti' && p.sulSito).length;
    await page.locator('.g-elenco__voce', { hasText: 'Giacche e cappotti' }).locator('.g-interruttore').click();
    await page.waitForSelector('.g-dialogo');
    const domanda = await page.textContent('.g-dialogo');
    controlla(`nascondere una categoria: chiede conferma e dice quanti prodotti escono (${giacche})`, /Nascondere «Giacche e cappotti»\?/.test(domanda) && new RegExp(`i suoi ${giacche} prodotti`).test(domanda), domanda);
    await page.click('.g-dialogo button[value=no]');
    await page.waitForTimeout(500);
    controlla('… «Annulla»: resta sul sito, interruttore acceso', (await api('GET', 'catalogo')).json.categorie.find((c) => c.id === 'giacche-e-cappotti')?.visibile === true
      && await page.locator('.g-elenco__voce', { hasText: 'Giacche e cappotti' }).locator('.g-interruttore').isChecked());
    await page.locator('.g-elenco__voce', { hasText: 'Giacche e cappotti' }).locator('.g-interruttore').click();
    await page.waitForSelector('.g-dialogo');
    await page.click('.g-dialogo button[value=si]');
    await aspettaAvviso(page, /Nascosta/);
    s = await aspetta(async () => { const x = await sito(page, '/collezione/giacche-e-cappotti/'); return x.stato === 404 ? x : null; });
    controlla('categoria nascosta: la sua pagina dà 404', Boolean(s));
    controlla('categoria nascosta: anche i suoi prodotti', (await sito(page, '/collezione/giacche-e-cappotti/cappotto-cammello-cappello/')).stato === 404);
    s = await sito(page, '/');
    controlla('categoria nascosta: nessun link rotto nella pagina iniziale', !s.html.includes('href="/collezione/giacche-e-cappotti/'));
    controlla('categoria nascosta: fuori dal filtro della collezione', !filtriDi((await sito(page, '/collezione/')).html).includes('giacche-e-cappotti'));
    await page.locator('.g-elenco__voce', { hasText: 'Giacche e cappotti' }).locator('.g-interruttore').click();
    await aspettaAvviso(page, /Sul sito/);
    controlla('categoria di nuovo sul sito, senza domande', !(await page.$('.g-dialogo')) && Boolean(await aspetta(async () => (await sito(page, '/collezione/giacche-e-cappotti/')).stato === 200)));
    const regCat = ((await api('GET', 'registro?cosa=categoria')).json.voci || []).filter((v) => v.rif === 'giacche-e-cappotti').slice(0, 2).map((v) => v.frase);
    controlla(`registro: la categoria è «nascosta», poi «di nuovo sul sito» (${regCat.join(' | ')})`, regCat[0] === 'Categoria «Giacche e cappotti»: di nuovo sul sito' && regCat[1] === 'Categoria «Giacche e cappotti»: nascosta');
    const regProd = ((await api('GET', 'registro?cosa=prodotto')).json.voci || []).filter((v) => v.rif === id).map((v) => v.frase);
    controlla(`registro: il prodotto resta «nascosto» (${regProd.find((f) => /nascost/.test(f))})`, regProd.some((f) => /: nascosto$/.test(f)));
    // dalla finestra della categoria: spegnere «Sul sito» e Salva chiede conferma; «Annulla» non salva
    await page.click('.c-riga__apri:has-text("Camicie")');
    await page.waitForSelector('.g-finestra .g-modulo');
    await page.locator('.g-finestra .g-campo', { hasText: 'Sul sito' }).locator('input').click();
    await page.click('.g-finestra button[type=submit]');
    await page.waitForSelector('.g-dialogo');
    controlla('finestra della categoria: spegnere chiede conferma («il suo prodotto»)', /Esce dal sito con il suo prodotto/.test(await page.textContent('.g-dialogo')));
    await page.click('.g-dialogo button[value=no]');
    await page.waitForTimeout(500);
    controlla('… «Annulla»: niente salvato, finestra aperta, interruttore acceso', (await api('GET', 'catalogo')).json.categorie.find((c) => c.id === 'camicie')?.visibile === true
      && await page.isVisible('.g-finestra') && await page.locator('.g-finestra .g-campo', { hasText: 'Sul sito' }).locator('input').isChecked());
    await page.click('.g-finestra .g-x');
    await page.waitForSelector('.g-finestra', { state: 'detached' });
    // togliere una categoria con dentro un prodotto: si sceglie dove spostarlo. Con una frase scritta e non salvata,
    // «Togli» prima chiede come la X: «Resta» la tiene, «Esci» va avanti
    await page.click('.c-riga__apri:has-text("Camicie")');
    await page.waitForSelector('.g-finestra .g-modulo');
    const testoCat = page.locator('.g-finestra .g-campo', { hasText: 'Testo della pagina' }).locator('textarea');
    await scriviInFondo(page, testoCat, ' Una frase non salvata.');
    await page.click('.g-finestra button:has-text("Togli")');
    await page.waitForTimeout(400);
    const chiedeTogli = await chiedeUscire(page);
    controlla('categoria: frase scritta, «Togli»: prima «Uscire senza salvare?»', chiedeTogli && !(await page.$('.g-finestra select')));
    // (senza la domanda la finestra è già passata a «Togli «Camicie»»: la prova va avanti da lì)
    if (chiedeTogli) {
      await page.click('.g-dialogo button[value=no]');
      await page.waitForTimeout(400);
      controlla('… «Resta»: la finestra resta, con la frase', /Una frase non salvata\.$/.test(await testoCat.inputValue()));
      await page.click('.g-finestra button:has-text("Togli")');
      await page.waitForSelector('.g-dialogo');
      await page.click('.g-dialogo button[value=si]');
    }
    await page.waitForSelector('.g-finestra select');
    // (due strade: spostarlo in un'altra categoria, o toglierlo con lei: tools/prova-gestione-resto.js)
    const dueStrade = await page.textContent('.g-finestra:has(select)');
    controlla('togliere una categoria piena: chiede dove spostare il prodotto, o di toglierlo con lei', /Dentro c'è un prodotto\./.test(dueStrade) && /Sposta il prodotto in/.test(dueStrade) && /Togli anche il suo prodotto/.test(dueStrade), dueStrade);
    await page.locator('.g-finestra select').selectOption('felpe');
    await page.dblclick('.g-finestra button[type=submit]');
    await aspetta(async () => (await page.$$eval('.c-riga', (x) => x.length)) === 4, 6000);
    const catalogo = (await api('GET', 'catalogo')).json;
    controlla('categoria tolta, il prodotto passato in Felpe', !catalogo.categorie.some((c) => c.id === 'camicie') && catalogo.prodotti.find((p) => p.id === nuovo)?.categoria === 'felpe');
    controlla('sito: la pagina della categoria tolta porta alla collezione (301), il prodotto è in Felpe', await aspetta(async () => { const x = await sito(page, '/collezione/camicie/'); return x.stato === 301 && x.dove === '/collezione/'; }) && (await sito(page, `/collezione/felpe/${nuovo}/`)).stato === 200);
    s = await sito(page, `/collezione/camicie/${nuovo}/`);
    controlla('sito: il prodotto della categoria tolta, all\'indirizzo di prima, porta a Felpe (301)', s.stato === 301 && s.dove === `/collezione/felpe/${nuovo}/`, `${s.stato} ${s.dove}`);
    r = await api('DELETE', 'catalogo/categorie/felpe', { data: {} });
    controlla(`Worker: togliere una categoria piena senza dire dove: rifiutato (${r.stato})`, r.stato === 409 && /scegli dove/.test(r.json.errore));

    // ---------------------------------------------------------------- togliere un prodotto (con la conferma)
    await page.goto(`${BASE}/gestione/#/prodotti/${nuovo}`);
    await page.waitForSelector('.c-fondo button');
    await page.click('.c-fondo button');
    await page.waitForSelector('.g-dialogo');
    await page.click('.g-dialogo button[value=no]');
    await page.waitForTimeout(300);
    controlla('togliere: «Annulla» non toglie', (await api('GET', `catalogo/prodotti/${nuovo}`)).stato === 200);
    await page.click('.c-fondo button');
    await page.waitForSelector('.g-dialogo');
    await page.click('.g-dialogo button[value=si]');
    await page.waitForFunction(() => location.hash === '#/prodotti');
    controlla('togliere: il prodotto non c\'è più', (await api('GET', `catalogo/prodotti/${nuovo}`)).stato === 404);
    controlla('sito: la sua pagina porta alla sua categoria (301) e la sua foto non si scarica più', await aspetta(async () => { const x = await sito(page, `/collezione/felpe/${nuovo}/`); return x.stato === 301 && x.dove === '/collezione/felpe/'; }) && (await sito(page, `/foto/collezione/${foto2}-v-400.webp`)).stato === 404);
    r = await api('GET', 'catalogo/prodotti/non-esiste');
    controlla('un prodotto che non c\'è: 404', r.stato === 404);
    await page.goto(`${BASE}/gestione/#/prodotti/non-esiste`);
    await page.waitForSelector('.g-vuoto');
    controlla('un prodotto che non c\'è: la schermata lo dice', /non c'è più/.test(await page.textContent('.g-vuoto')));
    // il registro dice tutto, con frasi
    await page.goto(`${BASE}/gestione/#/registro`);
    await page.waitForSelector('.g-elenco__voce');
    const voci = await page.$$eval('.g-elenco__voce', (v) => v.map((x) => x.textContent));
    controlla('registro: prodotti e categorie, con frasi che si leggono', ['Prodotto tolto: «Camicia di prova a righe»', 'Categoria tolta: «Camicie»', 'Nuova categoria: «Camicie»', 'foto aggiunta'].every((f) => voci.some((v) => v.includes(f))), voci.slice(0, 6).join(' | '));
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
    page.on('console', (m) => { if (m.type() === 'error' && !/status of (401|404|409|413|422)/.test(m.text())) errori.push(m.text()); });
    await entra(page);
    await page.tap('.g-barra__voce[data-sezione="prodotti"]');
    await page.waitForSelector('.c-riga');
    controlla('telefono: «Prodotti» nella barra in basso apre l\'elenco', await page.$$eval('.c-riga', (x) => x.length) >= 46);
    controlla('telefono: nessuna striscia di lato', await larghezzaPagina(page));
    await foto(page, 'elenco-telefono');
    const altezze = await page.$$eval('.c-freccia, .g-interruttore', (x) => Math.min(...x.map((e) => e.getBoundingClientRect().height)));
    controlla(`telefono: comandi grandi per il dito (${altezze} px)`, altezze >= 28);
    // l'interruttore con il dito
    const voce = page.locator('.g-elenco__voce', { hasText: 'Felpa nera con cappuccio e logo Endero' }).first();
    const idFelpa = (await api('GET', 'catalogo')).json.prodotti.find((p) => /Felpa nera con cappuccio/i.test(p.titolo))?.id;
    await voce.locator('.g-interruttore').tap();
    await page.waitForSelector('.g-dialogo');
    controlla('telefono: spegnere chiede conferma', /Nascondere «Felpa nera con cappuccio/.test(await page.textContent('.g-dialogo')));
    await page.locator('.g-dialogo button[value=si]').tap();
    await page.waitForTimeout(1200);
    controlla('telefono: l\'interruttore nasconde il prodotto', (await api('GET', `catalogo/prodotti/${idFelpa}`)).json.prodotto?.visibile === false);
    await page.locator('.g-elenco__voce', { hasText: 'Felpa nera con cappuccio e logo Endero' }).first().locator('.c-sulsito span').tap();
    await page.waitForTimeout(1200);
    controlla('telefono: … e lo rimette', (await api('GET', `catalogo/prodotti/${idFelpa}`)).json.prodotto?.visibile === true);
    // un prodotto: la foto dal telefono, ritagliata con il dito
    await page.locator('.c-riga__apri', { hasText: 'Felpa nera con cappuccio e logo Endero' }).first().tap();
    await page.waitForSelector('.c-foto');
    controlla('telefono: il prodotto si apre', /#\/prodotti\//.test(page.url()));
    // (scendendo fino ai dati, «Salva» resta in vista sopra la barra in basso)
    await page.locator('.g-campo', { hasText: 'Titolo' }).locator('textarea').scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    controlla('telefono: «Salva» resta in vista sopra la barra', await page.evaluate(() => {
      const b = document.querySelector('.g-scheda .g-modulo button[type=submit]').getBoundingClientRect(), barra = document.querySelector('.g-barra').getBoundingClientRect();
      return b.top > 0 && b.bottom <= barra.top;
    }));
    // il titolo lungo sul telefono: va a capo su più righe e si legge intero
    await page.locator('.g-campo', { hasText: 'Titolo' }).locator('textarea').fill('Felpa nera con cappuccio e logo Endero, un titolo lungo che sul telefono va a capo su più righe');
    const tt = await intera(page.locator('.g-campo', { hasText: 'Titolo' }).locator('textarea'));
    controlla(`telefono: il titolo lungo va a capo e si legge intero (${tt.alta} px)`, tt.tag === 'TEXTAREA' && tt.intera && tt.alta > 60);
    await page.evaluate(() => scrollTo(0, 0));
    await page.setInputFiles('.c-foto__scegli input[type=file]', { name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer: await immagine(page, 1600, 1200, 'image/jpeg', '#1d3f2a') });
    await page.waitForSelector('.c-ritaglio');
    await page.waitForTimeout(400);
    controlla('telefono: il ritaglio ha sotto il fondo chiaro con cui si salva', (await page.$eval('.c-ritaglio', (q) => getComputedStyle(q).backgroundColor)) === 'rgb(250, 249, 247)');
    const finestra = await page.locator('.g-finestra').boundingBox();
    const alto = page.viewportSize().height;
    controlla('telefono: il ritaglio sale dal basso, a tutta larghezza', Math.round(finestra.width) === 390 && Math.abs(finestra.y + finestra.height - alto) <= 1, JSON.stringify(finestra));
    const box = await page.locator('.c-ritaglio').boundingBox();
    const t0 = await spostamento(page);
    await striscia(page, box.x + box.width / 2, box.y + box.height / 2, box.x + box.width / 2 - 70, box.y + box.height / 2 + 10);
    await page.waitForTimeout(300);
    const t1 = await spostamento(page);
    await foto(page, 'ritaglio-telefono');
    controlla('telefono: con il dito la foto si sposta nella cornice', t0 !== t1, `${t0} → ${t1}`);
    controlla('telefono: la strisciata non chiude la finestra', await page.isVisible('.c-ritaglio'));
    const tasti = await page.locator('.g-finestra button:has-text("Usa questa foto")').boundingBox();
    controlla('telefono: «Usa questa foto» è dentro lo schermo', tasti && tasti.y + tasti.height <= alto);
    await page.locator('.g-finestra button:has-text("Usa questa foto")').tap();
    controlla('telefono: «Foto aggiunta»', Boolean(await aspettaAvviso(page, /Foto aggiunta/, 30000)));
    await aspetta(async () => (await page.$$eval('.c-foto__voce', (x) => x.length)) === 2, 6000);
    const det = (await api('GET', `catalogo/prodotti/${idFelpa}`)).json;
    controlla('telefono: la foto è la seconda del prodotto', det.foto.length === 2 && det.foto[1].caricata);
    const s = await aspetta(async () => { const x = await sito(page, det.indirizzo); return x.html.includes(`/foto/collezione/${det.foto[1].nome}-v-`) ? x : null; });
    controlla('sito: la foto dal telefono è nella pagina del prodotto', Boolean(s));
    await foto(page, 'prodotto-telefono');
    controlla('telefono: nessuna striscia di lato', await larghezzaPagina(page));
    // (la foto non ha rifatto la schermata: il titolo lungo scritto prima, non salvato, è ancora lì; uscendo si chiede)
    controlla('telefono: dopo «Foto aggiunta» il titolo scritto e non salvato resta', /un titolo lungo che sul telefono va a capo/.test(await page.locator('.g-campo', { hasText: 'Titolo' }).locator('textarea').inputValue()));
    await page.locator('.g-barra__voce[data-sezione="prodotti"]').tap();
    await page.waitForTimeout(600);
    controlla('telefono: «Prodotti» con il titolo non salvato: «Uscire senza salvare?»', await chiedeUscire(page));
    await page.locator('.g-dialogo button[value=si]').tap();
    await page.waitForSelector('.c-riga');
    controlla('telefono: «Esci»: il titolo non è stato salvato', !/titolo lungo/.test((await api('GET', `catalogo/prodotti/${idFelpa}`)).json.prodotto?.titolo || ''));
    // le categorie dal telefono
    await page.locator('.g-testa__tasti button:has-text("Categorie")').tap();
    await page.waitForSelector('.c-riga__apri:has-text("Abiti")');
    controlla('telefono: le categorie, senza strisce di lato', await page.$$eval('.c-riga', (x) => x.length) === 4 && await larghezzaPagina(page));
    // una categoria con il dito: uno spazio in fondo al testo e Salva («Niente da salvare»), poi la X non chiede niente
    const apriCategoria = async () => {
      await page.locator('.c-riga__apri', { hasText: 'Abiti' }).tap();
      await page.waitForSelector('dialog.g-finestra[open] .g-modulo');
      await page.waitForTimeout(400);
      return page.locator('dialog.g-finestra[open] .g-campo', { hasText: 'Testo della pagina' }).locator('textarea');
    };
    let testo = await apriCategoria();
    await scriviInFondo(page, testo, ' ', true);
    await page.locator('dialog.g-finestra[open] button[type=submit]').tap();
    controlla('telefono: categoria, uno spazio in fondo al testo: «Niente da salvare»', Boolean(await aspettaAvviso(page, /Niente da salvare/, 5000)));
    await page.locator('dialog.g-finestra[open] .g-x').tap();
    await page.waitForTimeout(600);
    controlla('… la X chiude senza chiedere', !(await chiedeUscire(page)) && !(await page.$('dialog.g-finestra[open]')));
    // una frase scritta, poi «Togli»: prima la domanda; «Resta» tiene la frase
    testo = await apriCategoria();
    await scriviInFondo(page, testo, ' Frase dal telefono.', true);
    await page.locator('dialog.g-finestra[open]').getByRole('button', { name: 'Togli', exact: true }).tap();
    await page.waitForTimeout(600);
    controlla('telefono: categoria, frase scritta e «Togli»: prima «Uscire senza salvare?»', await chiedeUscire(page));
    await page.locator('.g-dialogo button[value=no]').tap();
    await page.waitForTimeout(500);
    controlla('… «Resta»: la finestra resta, con la frase', /Frase dal telefono\.$/.test(await testo.inputValue()) && !(await page.$('dialog.g-finestra[open] select')));
    await page.locator('dialog.g-finestra[open] .g-x').tap();
    await page.waitForSelector('.g-dialogo');
    await page.locator('.g-dialogo button[value=si]').tap();
    await page.waitForTimeout(600);
    controlla('… la X e «Esci»: chiusa, la categoria c\'è ancora con il testo di prima', !(await page.$('dialog.g-finestra[open]')) && !/Frase dal telefono/.test((await api('GET', 'catalogo')).json.categorie.find((c) => c.nome === 'Abiti')?.descrizione || '') && await page.$$eval('.c-riga', (x) => x.length) === 4);
    controlla('nessun errore nella console', !errori.length, errori.join(' | ').slice(0, 400));
    await contesto.close();
  }

  await browser.close();
  console.log(`\n${passati} controlli passati, ${falliti} falliti`);
  process.exit(falliti ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
