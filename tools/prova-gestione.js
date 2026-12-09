// Prova il backoffice nel browser, sul banco (tools/gestione-banco.mjs) o sul sito di prova: l'accesso con il codice,
// le sezioni, computer e telefono; il kit (modifiche non salvate, finestre e Indietro, errori, aree da toccare).
// Per il banco: in un altro terminale `node tools/gestione-banco.mjs 8790 --nuovo`.
//
//   node tools/prova-gestione.js [indirizzo]          (di partenza http://127.0.0.1:8790)
//
// Il codice per entrare lo legge da $BANCO/codice.txt (il banco ce lo scrive).
const { chromium, devices } = require('playwright');
const { readFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');
const { execFileSync } = require('node:child_process');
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
// l'ultima volta che si è chiesto un codice per EMAIL: un altro entro il minuto ha «Aspetta un minuto» (e nessun codice)
let chiestoAlle = 0;
const aspettaIlMinuto = () => attendi(Math.max(0, chiestoAlle + 61000 - Date.now()));
// sul banco: azzera il conto delle richieste d'accesso dalla stessa rete (20 in dieci minuti), che le prove dell'accesso
// consumano quasi tutto; i conti per email e per giorno restano
function azzeraContoRete() {
  if (!existsSync(join(CARTELLA, 'codice.txt'))) return;
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--persist-to', CARTELLA, '--config', '.wrangler-banco.toml', '--command',
    "DELETE FROM tentativi WHERE chiave LIKE 'g:%' AND chiave NOT LIKE 'g:s:%' AND chiave <> 'g:codici' AND length(chiave) = 34"], { cwd: join(__dirname, '..'), stdio: 'ignore' });
}

/** Entra con l'email e il codice. Restituisce la pagina dentro. */
async function entra(page) {
  await page.goto(`${BASE}/gestione/`, { waitUntil: 'networkidle' });
  await page.fill('#accesso-email', EMAIL);
  const prima = leggiCodice();
  await aspettaIlMinuto();
  await page.click('button[type=submit]');
  chiestoAlle = Date.now();
  await page.waitForSelector('#accesso-codice', { state: 'visible' });
  const c = await codice(prima);
  await page.fill('#accesso-codice', c);
  await page.waitForSelector('.g-guscio', { timeout: 8000 }).catch(() => {});
  return c;
}

// ------------------------------------------------------------------ il kit: modifiche, finestre, errori, dito
// Con i gesti veri (tocchi sul telefono, clic sul computer) su computer, iPhone 14 e Android (Galaxy S8). Si entra una
// volta sola e la sessione passa agli altri formati: i codici chiesti restano pochi (il Worker ne conta 20 in 10 minuti).

// la tastiera del telefono: come su iPhone accorcia solo visualViewport (window.__tastiera(alto) la apre, null la chiude)
function tastieraFinta() {
  const vero = window.visualViewport;
  if (!vero) return;
  const finta = new EventTarget();
  let alto = null;
  Object.defineProperties(finta, {
    height: { get: () => (alto == null ? vero.height : alto) }, width: { get: () => vero.width },
    offsetTop: { get: () => 0 }, offsetLeft: { get: () => 0 }, pageTop: { get: () => scrollY }, pageLeft: { get: () => 0 }, scale: { get: () => 1 },
  });
  Object.defineProperty(window, 'visualViewport', { get: () => finta, configurable: true });
  window.__tastiera = (x) => { alto = x; finta.dispatchEvent(new Event('resize')); };
}

// le cose da toccare sotto i 44 px: si tocca a 21,5 px dal centro (sopra, sotto e, se è stretta, ai lati)
function areeStrette(selettore) {
  const barra = document.querySelector('.g-barra')?.getBoundingClientRect().top || innerHeight;
  // (oltre il bordo dello schermo il dito non arriva: lì non si conta)
  const prende = (el, x, y) => { if (y < 0 || y >= innerHeight) return true; const t = document.elementFromPoint(x, y); return !!t && (t === el || el.contains(t)); };
  const strette = [];
  let viste = 0;
  for (const el of document.querySelectorAll(selettore)) {
    const b = el.getBoundingClientRect();
    if (!b.width || b.top < 24 || b.bottom + (el.closest('dialog, .g-barra') ? 0 : 24) > (el.closest('dialog, .g-barra') ? innerHeight : barra)) continue;
    // (in una fila che scorre di lato, solo quelle che si vedono per intero)
    const fila = el.closest('.g-filtri')?.getBoundingClientRect();
    if (b.left < 0 || b.right > innerWidth || (fila && (b.left < fila.left || b.right > fila.right))) continue;
    viste++;
    const x = b.left + b.width / 2, y = b.top + b.height / 2;
    const ok = prende(el, x, y - 21.5) && prende(el, x, y + 21.5) && (b.width >= 44 || (prende(el, x - 21.5, y) && prende(el, x + 21.5, y)));
    if (!ok) strette.push(`${el.className} «${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 18)}» ${Math.round(b.width)}×${Math.round(b.height)}`);
  }
  return { viste, strette };
}

async function provaKit(browser) {
  const DOMANDA = 'Hai modifiche non salvate. Uscire senza salvare?';
  let sessione = null;
  for (const [formato, opzioni] of [['computer', { viewport: { width: 1366, height: 800 } }], ['iPhone 14', { ...devices['iPhone 14'] }], ['Android', { ...devices['Galaxy S8'] }]]) {
    console.log(`\nkit · ${formato}`);
    const telefono = formato !== 'computer';
    const contesto = await browser.newContext({ ...opzioni, ...(sessione ? { storageState: sessione } : {}) });
    contesto.setDefaultTimeout(6000);
    await contesto.addInitScript(tastieraFinta);
    const page = await contesto.newPage();
    const errori = [];
    page.on('pageerror', (e) => errori.push(String(e)));
    // (401: la sessione tolta apposta; e le richieste interrotte apposta con page.route)
    page.on('console', (m) => { if (m.type() === 'error' && !/status of 401|net::ERR_FAILED|Failed to fetch/.test(m.text())) errori.push(m.text()); });
    const tocca = (l) => (telefono ? l.tap() : l.click());
    const hash = () => page.evaluate(() => location.hash);
    // Indietro del browser (o del telefono); le voci delle finestre sono nella stessa pagina
    const indietro = () => page.goBack({ timeout: 2500 }).catch(() => {});
    const domanda = page.locator('dialog.g-dialogo[open]');
    const finestra = page.locator('dialog.g-finestra[open]');
    const rispondi = async (scritta) => { if (!(await domanda.count())) return; await tocca(domanda.getByRole('button', { name: scritta, exact: true })); await domanda.waitFor({ state: 'detached' }); await attendi(250); };
    const chiede = async () => { await domanda.waitFor({ state: 'visible', timeout: 2500 }).catch(() => {}); return (await domanda.count()) ? (await domanda.textContent()).includes(DOMANDA) : false; };
    const fuori = () => page.mouse.click(8, 8).then(() => {}); // (il computer: un clic sullo sfondo, in alto a sinistra)
    const toccaFuori = () => (telefono ? page.touchscreen.tap(opzioni.viewport.width / 2, 12) : fuori());
    if (!sessione) { azzeraContoRete(); await entra(page); sessione = await contesto.storageState(); } else await page.goto(`${BASE}/gestione/`, { waitUntil: 'networkidle' });
    controlla(`${formato}: dentro`, await page.isVisible('.g-guscio'));
    // un testo della pagina iniziale, da cambiare di una lettera (e poi rimettere com'era): si tocca la sua riga e si
    // scrive nella finestra che si apre
    const rigaTesto = page.locator('section.g-sezione:not([data-sezione="google"]) button.g-testo').first();
    const testo = page.locator('dialog.g-finestra[open] .g-testo__modulo textarea');
    const salvaTesto = page.locator('dialog.g-finestra[open] .g-testo__modulo button[type=submit]');
    const xTesto = page.locator('dialog.g-finestra[open]', { has: page.locator('.g-testo__modulo') }).locator('.g-x');
    const apriTesto = async () => {
      await page.goto(`${BASE}/gestione/#/testi/home`);
      await rigaTesto.waitFor();
      await tocca(rigaTesto);
      await testo.waitFor();
    };
    await apriTesto();
    const primaTesto = await testo.inputValue();
    const nuovoTesto = primaTesto.slice(0, -1) + (primaTesto.endsWith('.') ? '!' : '.');
    await tocca(xTesto);
    await testo.waitFor({ state: 'detached' });
    // ogni parte va avanti anche se quella prima si è fermata a metà (finestre e domande rimaste aperte si chiudono)
    const parte = async (nome, prove) => {
      try { await prove(); } catch (e) { controlla(`${formato}: ${nome}: la prova arriva in fondo`, false, String(e?.message || e).split('\n')[0]); }
      if (page.isClosed()) return;
      for (let i = 0; i < 4 && (await page.locator('dialog[open]').count()); i++) {
        if (await domanda.count()) await rispondi('Esci').catch(() => {}); else await page.keyboard.press('Escape');
        await page.waitForTimeout(200);
      }
    };

    await parte('modifiche non salvate', async () => {
      // 3 · un modulo toccato e non salvato: filtro, menu, Indietro del browser chiedono prima di lasciarlo
      await page.goto(`${BASE}/gestione/#/ordini`);
      await page.waitForTimeout(400);
      await page.goto(`${BASE}/gestione/#/configuratore/prezzi`);
      const casella = page.locator('.g-modulo input:not([type=checkbox])').first();
      await casella.waitFor();
      const primaPrezzo = await casella.inputValue();
      const nuovoPrezzo = primaPrezzo === '130' ? '131' : '130';
      await tocca(casella);
      await casella.fill(nuovoPrezzo);
      await tocca(page.locator('.g-filtro', { hasText: 'Tessuti' }));
      controlla(`${formato}: un filtro con il modulo toccato chiede «${DOMANDA}»`, await chiede());
      await rispondi('Resta');
      controlla(`${formato}: «Resta» lascia la scheda e ciò che è scritto`, (await hash()) === '#/configuratore/prezzi' && (await casella.inputValue()) === nuovoPrezzo, `${await hash()} ${await casella.inputValue()}`);
      await tocca(page.locator(telefono ? '.g-barra a.g-barra__voce:not([data-sezione="configuratore"])' : '.g-menu a[href="#/ordini"]').first());
      controlla(`${formato}: ${telefono ? 'la barra in basso' : 'il menu'} chiede prima`, await chiede());
      await rispondi('Resta');
      controlla(`${formato}: … e «Resta» non cambia sezione`, (await hash()) === '#/configuratore/prezzi' && (await casella.inputValue()) === nuovoPrezzo);
      await indietro();
      controlla(`${formato}: Indietro del browser chiede prima`, await chiede());
      await rispondi('Resta');
      await page.waitForTimeout(300);
      controlla(`${formato}: … «Resta» rimette l'indirizzo e lascia ciò che è scritto`, (await hash()) === '#/configuratore/prezzi' && (await casella.inputValue()) === nuovoPrezzo, `${await hash()} ${await casella.inputValue()}`);
      await tocca(page.locator('.g-filtro', { hasText: 'Tessuti' }));
      await chiede();
      await rispondi('Esci');
      await page.waitForTimeout(300);
      controlla(`${formato}: «Esci» cambia scheda senza salvare`, (await hash()) === '#/configuratore/tessuti');
      await page.goto(`${BASE}/gestione/#/configuratore/prezzi`);
      await casella.waitFor();
      controlla(`${formato}: … e il prezzo è quello di prima`, (await casella.inputValue()) === primaPrezzo, await casella.inputValue());
      // toccato e rimesso com'era: «Salva» dice che non c'è niente da salvare, e poi non chiede più
      await casella.fill(nuovoPrezzo);
      await casella.fill(primaPrezzo);
      await tocca(page.locator('.g-modulo button[type=submit]').first());
      await page.waitForTimeout(500);
      await tocca(page.locator('.g-filtro', { hasText: 'Tessuti' }));
      controlla(`${formato}: dopo «Salva» niente domanda`, !(await chiede()) && (await hash()) === '#/configuratore/tessuti');
      // «‹ Indietro» di una schermata con un modulo toccato (la scheda di un prodotto)
      await page.goto(`${BASE}/gestione/#/prodotti/dolcevita-trecce-blu-notte`);
      const titolo = page.locator('.g-modulo textarea').first();
      await titolo.waitFor();
      await tocca(titolo);
      await titolo.fill(`${await titolo.inputValue()} prova`);
      await tocca(page.locator('.g-indietro'));
      controlla(`${formato}: «‹ Indietro» chiede prima`, await chiede());
      await rispondi('Esci');
      await page.waitForTimeout(300);
      controlla(`${formato}: … «Esci» torna all'elenco dei prodotti`, (await hash()) === '#/prodotti');
      // la finestra di un testo, con qualcosa di scritto: la X chiede prima, «Esci» la chiude senza salvare
      await apriTesto();
      await testo.fill(nuovoTesto);
      await tocca(xTesto);
      controlla(`${formato}: la X della finestra di un testo cambiato chiede prima`, await chiede());
      await rispondi('Esci');
      await page.waitForTimeout(300);
      await tocca(rigaTesto);
      await testo.waitFor();
      controlla(`${formato}: … «Esci» la chiude e il testo è quello di prima`, (await testo.inputValue()) === primaTesto && (await hash()) === '#/testi/home', await testo.inputValue());
      await tocca(xTesto);

    });
    await parte('finestre', async () => {
      // 11 · le finestre e il tasto Indietro
      await page.goto(`${BASE}/gestione/#/codici`);
      const nuovo = page.getByRole('button', { name: 'Nuovo codice' });
      await nuovo.waitFor();
      await tocca(nuovo);
      await finestra.waitFor();
      await page.waitForTimeout(300);
      controlla(`${formato}: la finestra ha la sua voce nella cronologia`, await page.evaluate(() => history.state?.gLivello === 1));
      // 17 · il tasto in fondo alla finestra si vede subito, senza scorrere
      const inVista = () => page.evaluate(() => {
        const t = document.querySelector('dialog.g-finestra[open] button[type=submit]'), b = t.getBoundingClientRect(), vv = window.visualViewport;
        const sopra = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        return { ok: b.top >= 0 && b.bottom <= vv.height + 1 && !!sopra && t.contains(sopra), fondo: Math.round(b.bottom), alto: Math.round(vv.height) };
      });
      let v = await inVista();
      controlla(`${formato}: «Crea il codice» in vista appena si apre la finestra`, v.ok, JSON.stringify(v));
      await indietro();
      await page.waitForTimeout(400);
      controlla(`${formato}: Indietro chiude la finestra e resta sulla sezione`, !(await finestra.count()) && (await hash()) === '#/codici' && !(await domanda.count()));
      await tocca(nuovo);
      await finestra.waitFor();
      const campoCodice = finestra.locator('input').first();
      await tocca(campoCodice);
      if (telefono) {
        await page.evaluate(() => window.__tastiera(innerHeight - 320));
        await page.waitForTimeout(500);
        await page.keyboard.type('NATALE-AMICI');
        v = await inVista();
        controlla(`${formato}: con la tastiera aperta «Crea il codice» resta in vista sopra di lei`, v.ok, JSON.stringify(v));
        const campo = await page.evaluate(() => { const b = document.activeElement.getBoundingClientRect(); return b.top >= 0 && b.bottom <= window.visualViewport.height; });
        controlla(`${formato}: … e il campo dove si scrive anche`, campo);
        await page.evaluate(() => window.__tastiera(null));
        await page.waitForTimeout(300);
      } else await page.keyboard.type('NATALE-AMICI');
      await indietro();
      controlla(`${formato}: Indietro con qualcosa scritto nella finestra chiede prima`, await chiede());
      await rispondi('Resta');
      controlla(`${formato}: … «Resta»: la finestra resta, con ciò che è scritto`, (await finestra.count()) === 1 && (await campoCodice.inputValue()) === 'NATALE-AMICI' && await page.evaluate(() => history.state?.gLivello === 1));
      await toccaFuori();
      controlla(`${formato}: un tocco fuori con qualcosa scritto chiede prima`, await chiede());
      await rispondi('Resta');
      controlla(`${formato}: … «Resta»: la finestra resta`, (await finestra.count()) === 1 && (await campoCodice.inputValue()) === 'NATALE-AMICI');
      await indietro();
      await chiede();
      await rispondi('Esci');
      await page.waitForTimeout(300);
      controlla(`${formato}: … «Esci»: la finestra si chiude, la sezione resta`, !(await finestra.count()) && (await hash()) === '#/codici' && await page.evaluate(() => !history.state?.gLivello));
      await tocca(nuovo);
      await finestra.waitFor();
      await page.waitForTimeout(250);
      await toccaFuori();
      await page.waitForTimeout(400);
      controlla(`${formato}: un tocco fuori senza niente scritto chiude e basta`, !(await finestra.count()) && !(await domanda.count()));
      // cambiando schermata non resta nessuna finestra aperta (e Indietro dopo torna alla sezione di prima)
      await tocca(nuovo);
      await finestra.waitFor();
      if (telefono) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
        await tocca(page.locator('.g-barra__voce[aria-haspopup]'));
        await page.locator('dialog.g-altro[open]').waitFor();
        await tocca(page.locator('.g-altro__voce[href="#/registro"]'));
      } else await page.goto(`${BASE}/gestione/#/registro`);
      await page.waitForTimeout(500);
      controlla(`${formato}: cambiando schermata nessuna finestra resta aperta`, !(await page.locator('dialog[open]').count()) && (await hash()) === '#/registro');
      await indietro();
      await page.waitForTimeout(500);
      controlla(`${formato}: … e Indietro torna alla sezione di prima`, (await hash()) === '#/codici' && !(await page.locator('dialog[open]').count()), await hash());

    });
    if (telefono) await parte('foglio «Altro»', async () => {
      // «Esci» si vede appena si apre il foglio (qui le finestre sono quelle di Safari con le barre, 390×664, e di un
      // Android, 360×740; e anche su uno schermo basso, 375×548: lì scorrono le sezioni sopra «Esci»)
      const esciInVista = () => page.evaluate(() => {
        const d = document.querySelector('dialog.g-altro[open]'), e = d?.querySelector('.g-altro__esci');
        if (!e) return { ok: false };
        const b = e.getBoundingClientRect(), f = d.getBoundingClientRect();
        const sopra = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        return { ok: b.top >= f.top && b.bottom <= Math.min(f.bottom, innerHeight) + 0.5 && !!sopra && e.contains(sopra), esci: [Math.round(b.top), Math.round(b.bottom)], foglio: [Math.round(f.top), Math.round(f.bottom)], alto: innerHeight };
      });
      const apriAltro = async () => { await tocca(page.locator('.g-barra__voce[aria-haspopup]')); await page.locator('dialog.g-altro[open]').waitFor(); await page.waitForTimeout(400); };
      await page.goto(`${BASE}/gestione/#/numeri`);
      await page.locator('.g-barra').waitFor();
      await apriAltro();
      let v = await esciInVista();
      controlla(`${formato}: «Altro»: «Esci» si vede appena si apre il foglio (${opzioni.viewport.width}×${opzioni.viewport.height})`, v.ok, JSON.stringify(v));
      const doppie = await page.$$eval('dialog.g-altro .g-altro__voce[href^="#/"]', (v2) => v2.map((a) => a.getAttribute('href')).filter((x) => document.querySelector(`.g-barra a[href="${x}"]`)));
      controlla(`${formato}: … e non ripete le sezioni della barra`, !doppie.length, doppie.join(' '));
      await page.keyboard.press('Escape');
      await page.locator('dialog.g-altro[open]').waitFor({ state: 'detached' }).catch(() => {});
      await page.setViewportSize({ width: 375, height: 548 });
      await apriAltro();
      v = await esciInVista();
      controlla(`${formato}: … anche su uno schermo basso (375×548)`, v.ok, JSON.stringify(v));
      await page.keyboard.press('Escape');
      await page.locator('dialog.g-altro[open]').waitFor({ state: 'detached' }).catch(() => {});
      await page.setViewportSize(opzioni.viewport);
    });
    if (telefono) await parte('doppio tocco', async () => {
      // 11 · un doppio tocco su «Salva»: il primo salva e chiude la finestra, il secondo cade nello stesso punto, dove
      // sotto c'è la barra in fondo. Non deve aprire niente (una voce della barra cambierebbe schermata)
      await page.goto(`${BASE}/gestione/#/codici`);
      const tutti = page.locator('.g-filtro', { hasText: 'Tutti' });
      await tutti.waitFor();
      await tocca(tutti);
      const voce = page.locator('.g-elenco__voce').first();
      await voce.waitFor();
      await tocca(voce);
      await finestra.waitFor();
      await page.waitForTimeout(400);
      // il punto: sul tasto «Salva» e, sotto la finestra, su una voce della barra
      const punto = await page.evaluate(() => {
        const t = document.querySelector('dialog.g-finestra[open] button[type=submit]').getBoundingClientRect();
        const y = t.top + t.height / 2;
        for (const v of document.querySelectorAll('.g-barra__voce')) {
          const b = v.getBoundingClientRect(), da = Math.max(b.left, t.left), a = Math.min(b.right, t.right);
          if (b.top <= y && b.bottom >= y && a - da > 12) return { x: (da + a) / 2, y, voce: v.textContent };
        }
        return null;
      });
      controlla(`${formato}: «Salva» della finestra sta sopra una voce della barra`, !!punto, JSON.stringify(punto));
      if (!punto) return;
      await page.touchscreen.tap(punto.x, punto.y);
      await finestra.waitFor({ state: 'detached' });
      await page.touchscreen.tap(punto.x, punto.y);
      await page.waitForTimeout(500);
      controlla(`${formato}: doppio tocco su «Salva»: il secondo tocco non apre «${punto.voce}» sotto la finestra`, (await hash()) === '#/codici' && !(await page.locator('dialog[open]').count()), `${await hash()} · ${await page.locator('dialog[open]').count()} finestre`);
      // (e solo subito dopo: un tocco voluto, un attimo più tardi, va)
      await page.waitForTimeout(400);
      await page.touchscreen.tap(punto.x, punto.y);
      await page.waitForTimeout(500);
      controlla(`${formato}: … un tocco un attimo dopo apre «${punto.voce}»`, (await hash()) !== '#/codici' || (await page.locator('dialog[open]').count()) === 1, await hash());
    });
    await parte('filtri', async () => {
      // 15 · i filtri che continuano di lato sfumano da quel lato
      await page.goto(`${BASE}/gestione/#/ordini`);
      await page.locator('.g-filtri').waitFor();
      await page.waitForTimeout(300);
      const sfuma = () => page.evaluate(() => { const f = document.querySelector('.g-filtri'), s = getComputedStyle(f); return { oltre: f.scrollWidth > f.clientWidth + 2, destra: f.classList.contains('g-filtri--destra'), sinistra: f.classList.contains('g-filtri--sinistra'), maschera: (s.maskImage || s.webkitMaskImage || 'none') !== 'none' }; });
      let s = await sfuma();
      if (s.oltre) {
        controlla(`${formato}: i filtri che continuano a destra sfumano a destra`, s.destra && !s.sinistra && s.maschera, JSON.stringify(s));
        await page.evaluate(() => { const f = document.querySelector('.g-filtri'); f.scrollLeft = f.scrollWidth; });
        await page.waitForTimeout(300);
        s = await sfuma();
        controlla(`${formato}: … in fondo sfumano solo a sinistra`, !s.destra && s.sinistra && s.maschera, JSON.stringify(s));
      } else controlla(`${formato}: i filtri stanno tutti in vista e non sfumano`, !s.destra && !s.sinistra && !s.maschera, JSON.stringify(s));

    });
    await parte('aree da toccare', async () => {
      // 14 · sul telefono ogni cosa da toccare prende il dito su 44 px
      if (telefono) {
        const strette = [];
        let viste = 0;
        for (const [schermata, sel] of [['ordini', '.g-filtro, .g-tasto--piccolo, .g-barra__voce'], ['prodotti/categorie', '.c-freccia, .g-interruttore, .g-indietro, .g-tasto--piccolo'], ['configuratore/tessuti', '.g-interruttore, .g-filtro'], ['testi/home', '.g-indietro, .g-testo']]) {
          await page.goto(`${BASE}/gestione/#/${schermata}`);
          await page.waitForTimeout(700);
          const r = await page.evaluate(areeStrette, sel);
          viste += r.viste; strette.push(...r.strette);
        }
        await tocca(page.locator('.g-barra__voce[aria-haspopup]'));
        await page.locator('dialog.g-altro[open]').waitFor();
        const r = await page.evaluate(areeStrette, '.g-altro__voce');
        viste += r.viste; strette.push(...r.strette);
        await page.keyboard.press('Escape');
        controlla(`${formato}: ogni cosa da toccare prende il dito su 44 px (${viste} provate: Indietro, Esci, interruttori, frecce, filtri)`, viste > 20 && !strette.length, strette.join(' · '));
      }

    });
    await parte('numeri', async () => {
      // 19 · euro e numeri con il punto delle migliaia
      await page.goto(`${BASE}/gestione/#/numeri`);
      await page.locator('.g-corpo .g-scheda').first().waitFor();
      await page.waitForTimeout(400);
      const cifre = await page.evaluate(() => { const t = document.querySelector('.g-corpo').innerText; return { senza: t.match(/(?<![\d.,])\d{4,}(?:,\d\d)?\s?€/g) || [], con: t.match(/\d\.\d{3}(?:,\d\d)?\s?€/g) || [] }; });
      controlla(`${formato}: vendite, gli euro dalle migliaia hanno il punto (${cifre.con.slice(0, 2).join(', ') || 'nessuno sopra 999'})`, !cifre.senza.length, cifre.senza.join(' '));

    });
    await parte('caricamento', async () => {
      // 9 · una sezione che non si carica: «Non si è caricato.» e «Riprova»; gli avvisi rossi non restano
      await page.route('**/gestione/api/richieste**', (r) => r.abort());
      await page.goto(`${BASE}/gestione/#/richieste`);
      const nonCaricato = page.locator('.g-non-caricato');
      await nonCaricato.waitFor({ timeout: 4000 }).catch(() => {});
      controlla(`${formato}: senza rete «Non si è caricato.» con «Riprova»`, (await nonCaricato.count()) === 1 && /Non si è caricato\./.test(await nonCaricato.textContent()) && await nonCaricato.getByRole('button', { name: 'Riprova' }).isVisible());
      await page.unroute('**/gestione/api/richieste**');
      await tocca(nonCaricato.getByRole('button', { name: 'Riprova' }));
      await page.locator('.g-elenco__voce').first().waitFor({ timeout: 4000 }).catch(() => {});
      controlla(`${formato}: … «Riprova» la carica`, !(await nonCaricato.count()) && (await page.locator('.g-elenco__voce').count()) > 0);
      await apriTesto();
      await testo.fill(nuovoTesto);
      await page.route('**/gestione/api/sito/testi', (r) => (r.request().method() === 'PUT' ? r.abort() : r.continue()));
      await tocca(salvaTesto);
      await page.locator('.g-avviso--errore').first().waitFor({ timeout: 3000 }).catch(() => {});
      const rosso = await page.locator('.g-avviso--errore').count(), quando = Date.now();
      await page.unroute('**/gestione/api/sito/testi');
      await page.waitForTimeout(600);
      // (la finestra resta aperta con ciò che è scritto: si chiude con la X, «Esci», e si torna all'elenco)
      await tocca(xTesto);
      await chiede();
      await rispondi('Esci');
      await tocca(page.locator('.g-indietro'));
      await page.waitForTimeout(300);
      // (entro i 5 secondi in cui l'avviso resterebbe da solo)
      const dopo = Date.now() - quando;
      controlla(`${formato}: l'avviso rosso di un salvataggio andato male non resta sulla schermata dopo`, rosso > 0 && dopo < 4500 && (await hash()) === '#/testi' && !(await page.locator('.g-avviso--errore').count()), `${rosso} ${dopo} ms`);

    });
    await parte('sessione finita', async () => {
      // 8 · la sessione finisce mentre si salva: ciò che è scritto non si perde
      await apriTesto();
      await testo.fill(nuovoTesto);
      await aspettaIlMinuto();
      await contesto.clearCookies();
      const prima = leggiCodice();
      await tocca(salvaTesto);
      chiestoAlle = Date.now();
      const rientra = page.locator('dialog.g-finestra[open] #rientra-codice');
      await rientra.waitFor({ timeout: 4000 }).catch(() => {});
      controlla(`${formato}: sessione finita mentre si salva: si entra di nuovo in una finestra, sopra la schermata`, (await rientra.count()) === 1 && !(await page.isVisible('#accesso-email')));
      const c = await codice(prima);
      await tocca(page.locator('dialog.g-finestra[open]:has(#rientra-codice) .g-x'));
      await page.locator('.g-avviso--errore', { hasText: 'Non salvato: entra di nuovo e premi Salva.' }).waitFor({ timeout: 3000 }).catch(() => {});
      controlla(`${formato}: chiusa la finestra: «Non salvato: entra di nuovo e premi Salva.», e ciò che è scritto resta`,
        (await page.locator('.g-avviso--errore', { hasText: 'Non salvato: entra di nuovo e premi Salva.' }).count()) > 0 && (await testo.inputValue()) === nuovoTesto && (await hash()) === '#/testi/home');
      await tocca(salvaTesto);
      await rientra.waitFor({ timeout: 4000 }).catch(() => {});
      await tocca(rientra);
      await page.keyboard.type(c || '000000');
      await page.locator('.g-avviso--ok', { hasText: 'Salvato' }).waitFor({ timeout: 6000 }).catch(() => {});
      controlla(`${formato}: … con il codice si entra e il salvataggio riparte da solo`, !(await finestra.count()) && (await page.locator('.g-avviso--ok', { hasText: 'Salvato' }).count()) > 0);
      await page.reload({ waitUntil: 'networkidle' });
      await rigaTesto.waitFor();
      await tocca(rigaTesto);
      await testo.waitFor();
      controlla(`${formato}: … ricaricando c'è il testo nuovo`, (await testo.inputValue()) === nuovoTesto);
      // (si rimette com'era: «Torna al testo di partenza» e Salva)
      await tocca(page.locator('dialog.g-finestra[open] .g-testi-torna'));
      await tocca(salvaTesto);
      await page.locator('.g-avviso--ok', { hasText: 'Salvato' }).waitFor({ timeout: 4000 }).catch(() => {});
      await testo.waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
      // (la riga si rifà quando la pagina ha riletto i testi, un attimo dopo che la finestra si è chiusa)
      await page.waitForFunction((v) => document.querySelector('section.g-sezione:not([data-sezione="google"]) button.g-testo .g-testo__valore')?.textContent.trim() === v, primaTesto.trim(), { timeout: 4000 }).catch(() => {});
      controlla(`${formato}: … e «Torna al testo di partenza» lo rimette com'era`, (await rigaTesto.locator('.g-testo__valore').textContent()).trim() === primaTesto.trim(), await rigaTesto.locator('.g-testo__valore').textContent());

    });
    await parte('chiudere la scheda', async () => {
      // 3 · ricaricare o chiudere la scheda con un modulo toccato: la domanda del browser
      await apriTesto();
      await testo.fill(nuovoTesto);
      let chiesto = '';
      page.once('dialog', (d) => { chiesto = d.type(); d.accept(); });
      await page.close({ runBeforeUnload: true });
      await attendi(800);
      controlla(`${formato}: chiudendo la scheda con un modulo toccato il browser chiede prima`, chiesto === 'beforeunload', chiesto);
    });
    controlla(`${formato}: nessun errore nella console`, !errori.length, errori.join(' | ').slice(0, 300));
    await contesto.close();
  }
}

(async () => {
  const browser = await chromium.launch();
  for (const [formato, opzioni] of [['computer', { viewport: { width: 1366, height: 800 } }], ['telefono', { ...devices['iPhone 14'] }]]) {
    console.log(`\n${formato}`);
    // (le prove dell'accesso di un formato chiedono una dozzina di codici: due formati di fila passerebbero il conto
    // della stessa rete, 20 in dieci minuti)
    azzeraContoRete();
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
    const subitoJ = await subito.json();
    // (con `campo: appena` la pagina passa al passo del codice: anche questo uguale per ogni email)
    controlla('un\'email sconosciuta, di nuovo subito: «Aspetta un minuto», con il codice appena partito', subito.status() === 429 && /Aspetta un minuto/.test(subitoJ.errore || '') && subitoJ.campo === 'appena', `${subito.status()} ${JSON.stringify(subitoJ)}`);

    // codice sbagliato
    await page.goto(`${BASE}/gestione/`, { waitUntil: 'networkidle' });
    controlla('la pagina dice di entrare con l\'email', await page.isVisible('#accesso-email'));
    controlla('nessuna striscia di lato', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.fill('#accesso-email', EMAIL);
    await aspettaIlMinuto();
    await page.click('button[type=submit]');
    chiestoAlle = Date.now();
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
    // la pagina ricaricata (Safari che torna dall'app Mail): si riscrive l'email e, entro il minuto, si passa comunque
    // al passo del codice, per scrivere quello appena arrivato (nessun codice nuovo)
    const premi = (sel) => (formato === 'telefono' ? page.locator(sel).first().tap() : page.locator(sel).first().click());
    await page.reload({ waitUntil: 'networkidle' });
    await premi('#accesso-email');
    await page.keyboard.type(EMAIL);
    await premi('button[type=submit]');
    await page.waitForSelector('#accesso-codice', { state: 'visible', timeout: 3000 }).catch(() => {});
    const fraseAppena = await page.textContent('.g-accesso__frase');
    controlla(`ricaricata la pagina, di nuovo «Mandami il codice» entro il minuto: il passo del codice («${fraseAppena}»)`,
      await page.isVisible('#accesso-codice') && fraseAppena === `Scrivi il codice che ti abbiamo appena mandato a ${EMAIL}.` && !(await errore()) && leggiCodice() === giusto && (await page.textContent('button[type=submit]')) === 'Entra');
    await premi('button:has-text("Mandami un altro codice")');
    await page.waitForTimeout(600);
    sbaglio = await errore();
    controlla(`… e «Mandami un altro codice» subito: «${sbaglio}», sul passo del codice`, /^Aspetta un minuto/.test(sbaglio) && leggiCodice() === giusto && await page.isVisible('#accesso-codice'));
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
      chiestoAlle = Date.now();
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
    // l'interruttore di chi può entrare ha la sua scritta; spento, lo dicono la riga e l'avviso (con il dito sul telefono)
    {
      const tocca = (l) => (formato === 'telefono' ? l.tap() : l.click());
      const seconda = page.locator('.g-elenco__voce', { hasText: 'secondo@esempio.it' });
      const scritta = seconda.locator('.g-scritta-interruttore');
      const attiva = async () => (await page.evaluate(async () => (await (await fetch('/gestione/api/utenti', { headers: { 'X-Gestione': '1' } })).json()).utenti.find((u) => u.email === 'secondo@esempio.it').attivo));
      controlla('utenti: accanto all\'interruttore la scritta «Può entrare»', await scritta.isVisible() && (await scritta.innerText()).trim() === 'Può entrare' && await scritta.getByRole('switch').isChecked());
      if (formato === 'telefono') {
        const [t, r] = await Promise.all([seconda.locator('.g-elenco__testo').boundingBox(), seconda.locator('.g-elenco__tocca').boundingBox()]);
        controlla('telefono: il nome e l\'email hanno tutta la riga, interruttore e «Togli» sotto', t && r && t.width >= r.width - 40, JSON.stringify({ t, r }));
      }
      await tocca(scritta.getByRole('switch'));
      await page.locator('.g-avviso', { hasText: 'Non può più entrare' }).waitFor({ timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(300);
      controlla(`spenta: avviso «Non può più entrare», nella riga «Non può entrare» («${(await seconda.locator('.g-elenco__sotto').innerText()).trim()}»)`,
        (await page.locator('.g-avviso', { hasText: 'Non può più entrare' }).count()) > 0 && /Non può entrare/.test(await seconda.innerText()) && !(await attiva()));
      // toccando la scritta si riaccende
      await tocca(seconda.locator('.g-scritta-interruttore > span'));
      await page.locator('.g-avviso', { hasText: 'Può di nuovo entrare' }).waitFor({ timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(300);
      controlla('riaccesa toccando la scritta: «Può di nuovo entrare», la riga non dice più «Non può entrare»',
        (await page.locator('.g-avviso', { hasText: 'Può di nuovo entrare' }).count()) > 0 && !/Non può entrare/.test(await seconda.innerText()) && await attiva());
    }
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
      // (dal 2026-12-09 ci si spegne e ci si toglie anche da soli, purché resti un'altra persona che può entrare:
      // con l'altra spenta, spegnersi è rifiutato con qualsiasi valore; il resto in tools/prova-gestione-resto.js)
      await chiama('PATCH', 'utenti/secondo@esempio.it', { attivo: false });
      const spegni = [];
      for (const v of [false, 0, null, '']) spegni.push((await chiama('PATCH', `utenti/${EMAIL}`, { attivo: v })).stato);
      const via = await chiama('DELETE', `utenti/${EMAIL}`);
      controlla(`spegnersi o togliersi da soli senza un altro che può entrare: rifiutato con false, 0, null, "" e «Togli» (${spegni.join(' ')} ${via.stato})`,
        spegni.every((n) => n === 422) && via.stato === 422 && /almeno un'altra persona/.test(via.json.errore || '') && (await mio()).attivo);
      await chiama('PATCH', 'utenti/secondo@esempio.it', { attivo: true });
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
      await page.locator('.g-barra__voce[aria-haspopup]').tap();
      await page.waitForTimeout(300);
      // (le sezioni della barra non si ripetono; tutte le altre ci sono, e «Esci» si vede subito: vedi anche provaKit)
      const nelFoglio = await page.$$eval('dialog.g-altro .g-altro__voce[href^="#/"]', (v) => v.map((a) => a.getAttribute('href')));
      const nellaBarra = await page.$$eval('.g-barra a.g-barra__voce', (v) => v.map((a) => a.getAttribute('href')));
      controlla(`telefono: «Altro» apre le altre sezioni (${nelFoglio.length}), senza quelle della barra`, nelFoglio.length + nellaBarra.length === 11 && !nelFoglio.some((x) => nellaBarra.includes(x)), `${nelFoglio.join(' ')} | ${nellaBarra.join(' ')}`);
      await page.keyboard.press('Escape');
    } else {
      controlla('computer: il menu di lato è in vista', await page.isVisible('.g-menu'));
    }
    // uscire
    if (formato === 'computer') await page.click('.g-menu__piede .g-link');
    else { await page.locator('.g-barra__voce[aria-haspopup]').tap(); await page.locator('.g-altro__esci').tap(); }
    await page.waitForTimeout(500);
    controlla('«Esci»: di nuovo l\'accesso', await page.isVisible('#accesso-email'));
    r = await page.request.get(`${BASE}/gestione/api/accesso/io`, { headers: { 'X-Gestione': '1' } });
    controlla('… e la sessione non vale più', r.status() === 401, String(r.status()));
    controlla('nessun errore nella console', !errori.length, errori.join(' | ').slice(0, 300));
    await contesto.close();
  }
  await provaKit(browser);
  await browser.close();
  console.log(`\n${passati} controlli passati, ${falliti} falliti`);
  process.exit(falliti ? 1 : 0);
})();
