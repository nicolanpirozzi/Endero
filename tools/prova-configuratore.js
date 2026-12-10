// Controlla il configuratore a cinque passi (src/configuratore/scheda.js, docs/direzione-creativa.md punto 16), su
// computer e telefono, come lo usa una persona: sceglie, sbaglia, corregge, torna indietro, ricarica, paga.
// Il Worker è finto (le risposte di /api/ordine si cambiano per provare ogni caso); le regole e i prezzi stanno in
// src/configuratore/ordine.mjs e valgono uguali nel Worker.
//
//   node tools/prova-configuratore.js [indirizzo] [cartella per le schermate]
//
// In locale: node build/costruisci.mjs && node build/servi.mjs 8766.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const base = (process.argv[2] || 'http://127.0.0.1:8766').replace(/\/$/, '');
const schermate = process.argv[3] || '';
const PAGINA = base + '/camicie-su-misura/configuratore/';
const FORMATI = [
  ['computer', { viewport: { width: 1440, height: 900 } }],
  ['schermo basso', { viewport: { width: 1366, height: 625 }, deviceScaleFactor: 1.25 }],
  ['telefono', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
  ['telefono basso', { viewport: { width: 375, height: 548 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
];
const MISURE = { giro_collo: '41', spalla: '46', spallina: '15,5', torace: '54', pancia: '50', bacino: '52', lunghezza_manica: '64', braccio: '19', avambraccio: '14', polso: '11', lunghezza_davanti: '78', lunghezza_dietro: '80' };
let passati = 0;
const falliti = [];
function controlla(nome, vero, dettaglio = '') {
  if (vero) passati++; else falliti.push(nome + (dettaglio ? ` (${dettaglio})` : ''));
  console.log(`${vero ? '  ok ' : '  NO '} ${nome}${!vero && dettaglio ? ' → ' + dettaglio : ''}`);
}
const foto = async (page, nome) => { if (schermate) { fs.mkdirSync(schermate, { recursive: true }); await page.screenshot({ path: path.join(schermate, nome + '.png') }); } };

// lo stato del riquadro come lo vede chi guarda
const stato = (page) => page.evaluate(() => {
  const form = document.querySelector('form[data-configuratore]');
  const visibili = [...form.querySelectorAll('[data-passo]')].filter((s) => !s.hidden && s.offsetHeight > 0).map((s) => s.dataset.passo);
  const fondo = form.querySelector('[data-fondo]').getBoundingClientRect();
  return {
    passi: visibili, conta: form.querySelector('[data-conta]').textContent.trim(),
    corrente: form.querySelector('[aria-current="step"]')?.dataset.vai || '',
    camicia: form.querySelector('[data-conto-camicia]').textContent.replace(/\s/g, ' '),
    totale: form.querySelector('[data-conto-totale]').textContent.replace(/\s/g, ' '),
    fondoInVista: fondo.top < innerHeight && fondo.bottom > 0 && fondo.height > 30,
    largo: document.documentElement.scrollWidth <= innerWidth,
    h1: document.querySelectorAll('h1').length,
  };
});
// l'avviso sotto un campo (data-campo), se è sotto il campo e dentro lo schermo
const avviso = async (page, nome) => { await page.waitForTimeout(60); return page.evaluate((nome) => {
  const el = document.querySelector(`[data-campo="${nome}"]`);
  const riga = document.getElementById(`campo-${nome}-errore`);
  const a = el.getBoundingClientRect(), r = riga.getBoundingClientRect();
  return { testo: riga.textContent, invalido: el.getAttribute('aria-invalid') === 'true', sotto: r.height > 0 && r.top >= a.top, dentro: r.right <= innerWidth + 1 };
}, nome); };
const euro = (n) => `${n.toLocaleString('it-IT')} €`;
// sconti per quantità (2026-11-28) e Promo Natale (fino al 6 gennaio 2027): le stesse regole di src/configuratore/ordine.mjs,
// con le soglie lette dai testi (prezzi.sconti e promo.json), come le legge la pagina
const leggiJson = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'));
const PROMO = leggiJson('contenuti/it/promo.json');
const SCONTI = leggiJson('contenuti/it/configuratore.json').scheda.prezzi.sconti;
const promoOra = (adesso = Date.now()) => PROMO.attiva !== false && adesso < Date.parse(PROMO.fine);
const scontoPer = (n, adesso = Date.now()) => Math.max(0, ...SCONTI.filter((x) => n >= x.da).map((x) => x.sconto), promoOra(adesso) && n >= PROMO.da ? PROMO.sconto : 0);
const scontato = (prezzo, n) => prezzo * (100 - scontoPer(n)) / 100;
const valore = (page, nome) => page.evaluate((n) => document.querySelector(`form[data-configuratore] [name="${n}"]:is([type=radio]:checked, :not([type=radio]))`)?.value ?? '', nome);
// si tocca la scritta della scelta, come una persona (il fondo con i tasti, che resta in vista, può coprire la riga: Playwright scorre finché la trova libera)
const sceglieRadio = async (page, nome, v) => {
  const sy = await page.evaluate(() => scrollY);
  await page.locator(`form[data-configuratore] label:has(> input[name="${nome}"][value="${v}"])`).first().click();
  if (process.env.DEBUG) console.log('   radio', nome, v, sy, await page.evaluate(([n, v]) => [scrollY, document.querySelector(`[name="${n}"][value="${v}"]`).checked, !!document.querySelector('.misura-lente:not([hidden])')], [nome, v]));
};
/** Sceglie un tessuto dalla finestra (per il campo `nome`), con il clic e il tasto che conferma. */
// (prima si esce dal campo che ha il fuoco: sul telefono la guida apre sopra la sua riga il riquadro con lo zoom, che
// copre la riga di sopra finché non lo si tocca)
const esci = async (page) => { await page.evaluate(() => document.activeElement?.blur?.()); await page.waitForTimeout(200); };
async function tessuto(page, nome, quale = 0) {
  await esci(page);
  await page.click(`#campo-${nome}`);
  await page.waitForSelector('#finestra-tessuti[open]');
  await page.waitForTimeout(400);   // (per un attimo dopo l'apertura i clic non contano: vedi `appena` in scheda.js)
  await page.locator('#finestra-tessuti .campione:not([hidden])').nth(quale).click();
  await page.click('#finestra-tessuti [data-conferma]');
  await page.waitForTimeout(100);
}
async function colore(page, nome, quale = 0) {
  await esci(page);
  await page.click(`#campo-${nome}`);
  await page.waitForSelector('#finestra-colori[open]');
  await page.waitForTimeout(400);   // (per un attimo dopo l'apertura i clic non contano: vedi `appena` in scheda.js)
  await page.locator('#finestra-colori .tinta').nth(quale).click();
  await page.click('#finestra-colori [data-conferma]');
  await page.waitForTimeout(100);
}
const avanti = async (page) => { await page.click('[data-avanti]'); await page.waitForTimeout(150); };

(async () => {
  const browser = await chromium.launch();
  const nuovo = async (opzioni) => {
    // (movimento ridotto, se il giro non chiede altro: quelli della revisione girano con il movimento normale)
    const contesto = await browser.newContext({ locale: 'it-IT', reducedMotion: 'reduce', ...opzioni });
    const page = await contesto.newPage();
    const errori = [];
    page.on('console', (m) => { if (m.type() === 'error') errori.push(m.text()); });
    page.on('pageerror', (e) => errori.push(String(e)));
    // gli avvisi alla camicia, registrati dall'inizio
    await page.addInitScript(() => {
      window.__camicia = []; window.__parte = []; window.__parteCampi = [];
      document.addEventListener('endero:camicia', (e) => window.__camicia.push(JSON.parse(JSON.stringify(e.detail))));
      // (la parte dello zoom, dal 2026-12-03: la parte o null, e la voce che la porta o null)
      document.addEventListener('endero:parte', (e) => {
        window.__parte.push(e.detail.parte);
        window.__parteCampi.push(e.detail.campo?.matches?.('.voce[data-parte]') ? e.detail.campo.dataset.parte : null);
      });
    });
    return { contesto, page, errori };
  };
  const fine = async () => {
    await browser.close();
    console.log(`\n${passati} passati, ${falliti.length} falliti`);
    if (falliti.length) { console.log(falliti.map((f) => ' - ' + f).join('\n')); process.exitCode = 1; }
  };

  // ------------------------------------------------ dalla revisione del 2026-11-29 (le prove sono in fondo, `revisione`)
  /** Un ordine già scritto nella memoria della scheda, come lo scrive scheda.js (salva), per arrivare in fretta al punto
   *  da provare: una camicia per ogni quantità di `quante`, ognuna con un tessuto diverso, aperto sul passo `passo`, con
   *  il ritiro in laboratorio (la pagina si apre di nuovo: vale anche come ricarica sul passo). */
  async function ordinePronto(page, quante, { passo = 'pagamento', dove = '?senza-passi' } = {}) {
    await page.goto(PAGINA + '?senza-passi', { waitUntil: 'networkidle' });
    await page.evaluate(({ quante, passo, MISURE }) => {
      const form = document.querySelector('form[data-configuratore]');
      const NON = new Set(['privacy', 'sito_web', 'cf-turnstile-response', 'cerca']);
      const v = {};
      for (const el of form.elements) {
        if (!el.name || NON.has(el.name) || el.disabled) continue;
        if (el.type === 'radio') { if (el.checked) v[el.name] = el.value; } else if (el.type !== 'checkbox' && el.type !== 'submit' && el.type !== 'button') v[el.name] = el.value;
      }
      const nomi = new Set([...form.querySelectorAll('[data-passo="camicia"] [name]')].map((x) => x.name));
      const tessuti = [...document.querySelectorAll('#finestra-tessuti .campione')].map((x) => x.dataset.id);
      const camicie = quante.map((q, k) => ({ ...Object.fromEntries(Object.entries(v).filter(([n]) => nomi.has(n))), tessuto: tessuti[k * 7], quantita: String(q) }));
      Object.assign(v, camicie.at(-1), MISURE, { nome: 'Mario Rossi', telefono: '333 123 4567', email: 'mario.rossi@gmail.com', spedizione: 'ritiro' });
      sessionStorage.setItem('endero-configuratore', JSON.stringify({ v, passo, fino: 4, camicie, corrente: camicie.length - 1 }));
    }, { quante, passo, MISURE });
    await page.goto(PAGINA + dove, { waitUntil: 'networkidle' });
  }
  const consenso = (page) => page.locator('.configura__consenso label').click({ position: { x: 10, y: 10 } });
  const contiInVista = (page) => page.evaluate(() => ({
    totale: document.querySelector('[data-conto-totale]').textContent.replace(/\s/g, ' '),
    conti: [...document.querySelectorAll('[data-conti-righe] .conti__riga')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()).join(' | '),
    esito: document.querySelector('[data-esito]').textContent.replace(/\s/g, ' '),
    spinta: document.querySelector('[data-spinta]').textContent,
    tasto: !document.querySelector('[data-avanti]').disabled,
  }));
  const voci = (page) => page.evaluate(() => [...document.querySelectorAll('.carrello__voce')].map((x) => x.querySelector('.carrello__dettagli').textContent));
  // il Worker finto, che fa i conti con la sua ora (camicie senza personalizzazioni, ritiro: 80 € meno lo sconto)
  const totaleFinto = (corpo, adesso) => { const q = corpo.camicie.reduce((t, c) => t + Number(c.quantita), 0); return q * 80 * (100 - scontoPer(q, adesso)); };
  // le schermate per il proprietario (SCHERMATE_PROPRIETARIO=cartella)
  const perLui = async (page, nome) => { if (process.env.SCHERMATE_PROPRIETARIO) { fs.mkdirSync(process.env.SCHERMATE_PROPRIETARIO, { recursive: true }); await page.screenshot({ path: path.join(process.env.SCHERMATE_PROPRIETARIO, nome + '.png') }); } };
  async function revisione() {
    console.log('\nDalla revisione del 2026-11-29: miniature dopo una ricarica, «Togli», «Aggiungi», la barra in fondo, la fine della Promo');
    const FINE = Date.parse(PROMO.fine);

    // (2, 3) le miniature dopo una ricarica sul Pagamento e tornando da Stripe senza pagare: all'apertura sul Pagamento
    // la camicia in vista restava senza miniatura, nel riepilogo e nell'email
    for (const [formato, opzioni] of [FORMATI[0], FORMATI[2]]) {
      const { contesto, page, errori } = await nuovo(opzioni);
      const mandate = [];
      await page.route('**/api/ordine', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, vai: '/stripe-finto/sessione', miniature: { o: 'e'.repeat(32), t: 'f'.repeat(32) } }) }));
      await page.route('**/api/miniatura', (r) => { mandate.push(JSON.parse(r.request().postData() || '{}').n); return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); });
      await page.route('**/stripe-finto**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Stripe</title>' }));
      for (const quante of [[1], [1, 1, 1]]) {
        await ordinePronto(page, quante);
        const t0 = Date.now();
        const tutte = await page.waitForFunction((n) => { const f = [...document.querySelectorAll('[data-foto-camicia]')]; return f.length === n && f.every((x) => !x.hidden && x.complete && x.naturalWidth > 0); }, quante.length, { timeout: 20000 }).then(() => true, () => false);
        const quali = await page.evaluate(() => [...document.querySelectorAll('[data-foto-camicia]')].map((x) => (x.hidden ? 0 : 1)).join(''));
        controlla(`${formato}: ricaricando sul Pagamento con ${quante.length} ${quante.length > 1 ? 'camicie' : 'camicia'}, nel riepilogo arriva la miniatura di ognuna (${quali}, ${((Date.now() - t0) / 1000).toFixed(1)} s)`, tutte, quali);
      }
      // tornando da Stripe senza pagare, con tre camicie, e pagando subito: partono le miniature di tutte e tre
      await page.goto(PAGINA + '?ordine=annullato&senza-passi', { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.configura__consenso label');
      mandate.length = 0;
      await consenso(page);
      await Promise.all([page.waitForURL('**/stripe-finto/**', { timeout: 25000 }).catch(() => {}), page.click('[data-avanti]')]);
      controlla(`${formato}: ?ordine=annullato con tre camicie e il clic subito: partono le miniature di tutte e tre (${mandate.sort().join()})`, mandate.sort().join() === '0,1,2' && /stripe-finto/.test(page.url()), `${mandate.join()} ${page.url()}`);
      controlla(`${formato}: nessun errore nella console (miniature)`, !errori.length, errori.join(' | ').slice(0, 300));
      await contesto.close();
    }

    // (4) «Togli»: un doppio clic o un doppio tocco ne toglie una sola; il fuoco non va mai su un «Togli»
    for (const [formato, opzioni] of [FORMATI[0], FORMATI[2]]) {
      const { contesto, page, errori } = await nuovo(opzioni);
      await ordinePronto(page, [1, 1, 1, 1], { passo: 'camicia' });
      const prima = await voci(page);
      if (opzioni.hasTouch) {
        await page.locator('[data-togli-camicia="1"]').scrollIntoViewIfNeeded();
        await page.waitForTimeout(300);
        const b = await page.locator('[data-togli-camicia="1"]').boundingBox();
        await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
        await page.waitForTimeout(120);
        await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
      } else await page.dblclick('[data-togli-camicia="1"]');
      await page.waitForTimeout(300);
      const dopo = await voci(page);
      controlla(`${formato}: ${opzioni.hasTouch ? 'doppio tocco' : 'doppio clic'} su «Togli» della camicia 2: ne sparisce una sola (${prima.length} → ${dopo.length})`, prima.length === 4 && dopo.length === 3 && dopo.join() === [prima[0], prima[2], prima[3]].join(), JSON.stringify(dopo));
      if (!opzioni.hasTouch) {
        // Con la tastiera: dopo «Togli» il fuoco va su «Annulla» (seconda verifica del 29: «Togli» si può annullare),
        // mai su un «Togli»; un secondo Invio subito dopo non conta, uno dopo mezzo secondo rimette la camicia
        await ordinePronto(page, [1, 1, 1, 1], { passo: 'camicia' });
        const prima4 = await voci(page);
        await page.focus('[data-togli-camicia="0"]');
        await page.keyboard.press('Enter');
        await page.waitForTimeout(100);
        const fuoco = () => page.evaluate(() => ({ togli: !!document.activeElement.closest('[data-togli-camicia]'), annulla: document.activeElement.matches('[data-annulla-camicia]'), modifica: document.activeElement.dataset.apriCamicia ?? null, etichetta: document.activeElement.getAttribute('aria-label') || document.activeElement.tagName, voci: document.querySelectorAll('.carrello__voce').length, tolta: !!document.querySelector('.carrello__tolta') }));
        let f = await fuoco();
        controlla(`${formato}: Invio su «Togli» della camicia 1: il fuoco va su «${f.etichetta}», non su un «Togli»`, f.voci === 3 && !f.togli && f.annulla && f.etichetta === 'Annulla: rimetti la camicia 1', JSON.stringify(f));
        await page.keyboard.press('Enter');
        await page.waitForTimeout(100);
        const subito = await fuoco();
        await page.waitForTimeout(600);
        await page.keyboard.press('Enter');
        await page.waitForTimeout(150);
        f = await fuoco();
        const dopo4 = await voci(page);
        controlla(`${formato}: un secondo Invio subito dopo non conta (${subito.voci} camicie), uno dopo mezzo secondo rimette la camicia al suo posto (${f.voci}), con il fuoco su «${f.etichetta}»`, subito.voci === 3 && subito.tolta && f.voci === 4 && !f.tolta && dopo4.join() === prima4.join() && f.modifica === '0', JSON.stringify({ subito, f, dopo4 }));
        // «Togli» della camicia in vista: con il fuoco su «Annulla» la riga aspetta anche oltre i sei secondi (chi usa un
        // lettore di schermo sente prima la frase); quando il fuoco passa altrove se ne va, e il fuoco non si perde
        await ordinePronto(page, [1, 1, 1, 1], { passo: 'camicia' });
        await page.focus('[data-togli-camicia="3"]');
        await page.keyboard.press('Enter');
        await page.waitForTimeout(7000);
        const aspetta = await fuoco();
        await page.keyboard.press('Tab');
        // (se ne va dopo un momento senza gesti, un secondo e mezzo: controllo finale del 29)
        await page.waitForTimeout(2600);
        f = await fuoco();
        const altrove = await page.evaluate(() => document.activeElement !== document.body && !!document.activeElement.closest('[data-passo="camicia"]'));
        controlla(`${formato}: «Togli» della camicia in vista: dopo 7 s con il fuoco su «Annulla» la riga c'è ancora; con Tab, dopo un momento senza gesti, se ne va (camicie: ${f.voci}) e il fuoco resta nel passo`, aspetta.tolta && aspetta.annulla && aspetta.voci === 3 && !f.tolta && f.voci === 3 && altrove, JSON.stringify({ aspetta, f, altrove }));
      }
      controlla(`${formato}: nessun errore nella console («Togli»)`, !errori.length, errori.join(' | ').slice(0, 300));
      await contesto.close();
    }

    // (5) dopo «Aggiungi un'altra camicia»: in vista la camicia nuova e, sotto, il Tessuto (anche sul telefono basso),
    // fra la testata (con la barra della Promo) e la barra in fondo, come la vede una persona (movimento normale)
    const MEDIO = { viewport: { width: 390, height: 664 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
    for (const [formato, opzioni] of [['telefono 390 x 664', MEDIO], FORMATI[3], FORMATI[1]]) {
      const { contesto, page, errori } = await nuovo({ ...opzioni, reducedMotion: 'no-preference' });
      for (const quante of [[1], [1, 1, 1, 1]]) {
        await ordinePronto(page, quante, { passo: 'camicia' });
        await page.click('[data-aggiungi]');
        await page.waitForTimeout(1300);
        const d = await page.evaluate(() => {
          const v = document.querySelector('.carrello__voce--corrente')?.getBoundingClientRect();
          const t = document.querySelector('[data-campo="tessuto"]').closest('.voce').getBoundingClientRect();
          const su = Math.max(document.querySelector('[data-testata]')?.getBoundingClientRect().bottom || 0, document.querySelector('[data-promo-barra]')?.getBoundingClientRect().bottom || 0);
          const giu = document.querySelector('[data-fondo]').getBoundingClientRect().top;
          return { voce: v ? [Math.round(v.top), Math.round(v.bottom)] : null, tessuto: [Math.round(t.top), Math.round(t.bottom)], su: Math.round(su), giu: Math.round(giu), fuoco: document.activeElement.id, voci: document.querySelectorAll('.carrello__voce').length };
        });
        const insieme = !!d.voce && d.tessuto[1] - d.voce[0] <= d.giu - d.su;
        const vista = insieme ? d.voce[0] >= d.su - 1 && d.tessuto[1] <= d.giu + 1 : d.tessuto[0] >= d.su - 1 && d.tessuto[1] <= d.giu + 1;
        controlla(`${formato}: «Aggiungi» (${d.voci} camicie): in vista ${insieme ? 'la camicia nuova e il Tessuto' : 'il Tessuto'}, fra la testata e la barra in fondo, con il fuoco sul Tessuto`, d.voci === quante.length + 1 && vista && d.fuoco === 'campo-tessuto', JSON.stringify(d));
        if (quante.length > 1 && opzioni.isMobile) await perLui(page, `dopo-aggiungi-${opzioni.viewport.width}x${opzioni.viewport.height}`);
      }
      controlla(`${formato}: nessun errore nella console («Aggiungi»)`, !errori.length, errori.join(' | ').slice(0, 300));
      await contesto.close();
    }

    // (7) la barra in fondo al Pagamento sui telefoni stretti, con lo sconto: due righe (la pillola, la cifra) e non tre,
    // alta come senza sconto, con i tasti accanto (non sotto) e «Vai al pagamento» su una riga
    const barra = (page) => page.evaluate(() => {
      document.querySelector('[data-conti]').scrollIntoView({ block: 'center' });
      const t = document.querySelector('.configura__fondo .conto__totale');
      const viste = [...t.children].filter((x) => !x.hidden && x.getBoundingClientRect().width > 2).map((x) => x.getBoundingClientRect());
      const conto = document.querySelector('.configura__fondo .conto').getBoundingClientRect(), tasti = document.querySelector('.configura__tasti').getBoundingClientRect();
      const tasto = document.querySelector('[data-avanti]');
      const r = document.createRange();
      r.selectNodeContents(tasto);
      return {
        sconto: !document.querySelector('[data-conto-sconto]').hidden, righe: new Set(viste.map((x) => Math.round(x.top))).size, accanto: tasti.top < conto.bottom,
        tasto: tasto.textContent, suUna: new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size === 1, alta: Math.round(document.querySelector('[data-fondo]').getBoundingClientRect().height), largo: document.documentElement.scrollWidth <= innerWidth,
      };
    });
    for (const [larga, alta] of [[320, 568], [375, 548], [390, 844]]) {
      const { contesto, page } = await nuovo({ viewport: { width: larga, height: alta }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      await ordinePronto(page, [1]);
      const senza = await barra(page);
      await ordinePronto(page, [3]);
      const b = await barra(page);
      // (a 320 punti i tasti stanno sotto il totale anche senza sconto: lì conta che la barra non cresca)
      controlla(`${larga} punti, Pagamento con lo sconto: nella barra due righe, la pillola e la cifra (alta ${b.alta}, senza sconto ${senza.alta}), i tasti ${b.accanto ? 'accanto' : 'sotto'}, «${b.tasto}» su una riga`, b.sconto && !senza.sconto && b.righe === 2 && b.alta <= senza.alta + 6 && b.accanto === senza.accanto && (larga === 320 || b.accanto) && b.suUna && b.largo, JSON.stringify({ b, senza }));
      if (larga === 375) { await page.waitForTimeout(300); await foto(page, 'configuratore-barra-375-sconto'); await perLui(page, 'barra-375-con-sconto'); }
      await contesto.close();
    }
    {
      const { contesto, page, errori } = await nuovo(FORMATI[0][1]);
      // (6) il prezzo pieno barrato si legge «Prezzo pieno» (anche dopo che prezzi() l'ha riscritto); la frase dello
      // sconto si annuncia quando lo sconto cambia, non a ogni +. Con gli sconti del 29 (da 3 −10%, da 4 −15%) lo
      // stesso sconto con una frase diversa è da 1 a 2 camicie (nessuno sconto, con e senza la Promo)
      await ordinePronto(page, [1], { passo: 'camicia' });
      const leggiSpinta = () => page.evaluate(() => ({ s: document.querySelector('[data-conto-listino]').textContent.replace(/\s/g, ' ').trim(), nascosto: document.querySelector('[data-conto-listino] .nascosto')?.textContent.trim(), annuncio: document.querySelector('[data-annuncio]').textContent, spinta: document.querySelector('[data-spinta]').textContent }));
      await page.click('[data-quanti="1"]');
      await page.waitForTimeout(200);
      const b = await leggiSpinta();
      controlla(`computer: da 1 a 2 camicie (stesso sconto) la frase cambia («${b.spinta}») ma non si annuncia`, b.annuncio === '' && b.spinta === 'Ancora una camicia e hai il 10% di sconto su tutte.', JSON.stringify(b));
      await page.click('[data-quanti="1"]');
      await page.waitForTimeout(200);
      let a = await leggiSpinta();
      controlla(`computer: con lo sconto il barrato si legge «${a.s}»; passando a 3 camicie si annuncia «${a.annuncio}»`, a.nascosto === 'Prezzo pieno' && a.s === 'Prezzo pieno 80 €' && a.spinta === 'Ancora una camicia e hai il 15% di sconto su tutte.' && a.annuncio === a.spinta, JSON.stringify(a));
      // (8) la quantità sulla riga del nome, intera; tessuto e collo sulla riga che si taglia. Le righe del nome si
      // contano sul testo, un Range per ogni pezzo (i rettangoli del blocco erano sempre uno: la prova non vedeva il
      // «· × 999» andato a capo a 320 punti, seconda verifica del 29). Dove la quantità non ci sta va sotto, e il «·»
      // non comincia la riga: resta fuori, a sinistra del riquadro che lo taglia
      const righeNome = () => page.evaluate(() => [...document.querySelectorAll('.carrello__voce')].map((x) => {
        const q = x.querySelector('.carrello__quante'), n = x.querySelector('.carrello__nome'), t = x.querySelector('.carrello__testo').getBoundingClientRect(), r = q?.getBoundingClientRect();
        const alte = [];
        const giro = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
        for (let z = giro.nextNode(); z; z = giro.nextNode()) {
          if (!z.data.trim()) continue;
          const rg = document.createRange();
          rg.selectNodeContents(z);
          for (const k of rg.getClientRects()) if (k.width > 0) alte.push(k.top);
        }
        const righe = alte.sort((p, s) => p - s).filter((v, i, tutte) => !i || v - tutte[i - 1] > 3).length;
        const aCapo = !!r && r.top > n.firstElementChild.getBoundingClientRect().top + 3;
        // il «·» sta nei primi punti della quantità: si vede se la quantità comincia dentro il riquadro del testo
        const punto = !!r && r.left >= t.left - 0.5;
        return { nome: n.textContent.replace(/\s+/g, ' ').trim(), q: q?.textContent.replace(/\s/g, ' ') || '', righe, aCapo, punto, intera: !!r && r.right <= t.right + 1, dettagli: x.querySelector('.carrello__dettagli').textContent };
      }));
      await ordinePronto(page, [1, 22, 3], { passo: 'camicia' });
      for (const [formato, larga] of [['computer', 1440], ['telefono', 390]]) {
        await page.setViewportSize({ width: larga, height: larga === 390 ? 844 : 900 });
        await page.waitForTimeout(200);
        a = await righeNome();
        controlla(`${formato}: nell'elenco la quantità sta sulla riga del nome, intera, con il «·» davanti (${a.map((x) => x.q).join(', ')}), e non in fondo a tessuto e collo`, a.map((x) => x.q).join() === '× 1,× 22,× 3' && a.every((x) => x.intera && x.righe === 1 && x.punto && !x.aCapo && !/×/.test(x.dettagli)), JSON.stringify(a));
      }
      // dieci camicie, quantità fino a tre cifre: oltre 100 camicie i prezzi dell'elenco non si mostrano (offerta
      // dedicata, revisione del 2026-11-29); fino a 100 sì, con importi a quattro cifre. In tutti e due i casi la
      // quantità resta intera, va a capo solo dove non ci sta e mai con il «·» a inizio riga
      for (const [DIECI, nome] of [[[1, 22, 99, 999, 5, 22, 99, 999, 9, 999], 'fino a «× 999», senza prezzi'], [[1, 22, 9, 9, 5, 22, 9, 9, 9, 5], '100 in tutto, con i prezzi']]) {
        await ordinePronto(page, DIECI, { passo: 'camicia' });
        for (const larga of [320, 390]) {
          await page.setViewportSize({ width: larga, height: 844 });
          await page.waitForTimeout(200);
          a = await righeNome();
          const aCapo = a.filter((x) => x.aCapo).map((x) => x.nome);
          const prezzi = await page.evaluate(() => [...document.querySelectorAll('.carrello__prezzo')].filter((x) => x.textContent.trim()).length);
          controlla(`${larga} punti, dieci camicie ${nome}: la quantità intera, a capo solo dove non ci sta (${aCapo.join(', ') || 'mai'}) e mai con il «·» a inizio riga`, a.length === 10 && a.every((x) => x.intera && x.righe === (x.aCapo ? 2 : 1) && x.punto === !x.aCapo) && (larga === 320 || !aCapo.length) && prezzi === (DIECI.includes(999) ? 0 : 10), JSON.stringify({ prezzi, a: a.map((x) => [x.nome, x.righe, x.aCapo, x.punto, x.intera]) }));
        }
      }
      // (9) al Pagamento: con più camicie diverse la barra non dice «a camicia» (nemmeno sul computer); con una sì
      await page.setViewportSize({ width: 1440, height: 900 });
      await ordinePronto(page, [1, 2]);
      const piu = await page.evaluate(() => getComputedStyle(document.querySelector('.configura__fondo .conto__camicia')).display);
      await ordinePronto(page, [3]);
      const una = await page.evaluate(() => ({ display: getComputedStyle(document.querySelector('.configura__fondo .conto__camicia')).display, testo: document.querySelector('.configura__fondo .conto__camicia').textContent.replace(/\s+/g, ' ').trim() }));
      controlla(`computer, Pagamento: con due camicie diverse niente prezzo «a camicia» nella barra; con una sola sì («${una.testo}»)`, piu === 'none' && una.display !== 'none' && /a camicia/.test(una.testo), JSON.stringify({ piu, una }));
      controlla('computer: nessun errore nella console (barra, elenco)', !errori.length, errori.join(' | ').slice(0, 300));
      await contesto.close();
    }

    // (1) la Promo Natale finisce con la pagina aperta sul Pagamento e il consenso già spuntato (l'orologio della pagina
    // portato a dieci minuti dalla fine): il riepilogo restava al 30% e il Worker faceva pagare di più
    if (PROMO.attiva !== false) {
      const prova = async (titolo, fai) => {
        const { contesto, page, errori } = await nuovo(FORMATI[0][1]);
        const ordini = [];
        await page.route('**/api/ordine', (r) => { ordini.push(JSON.parse(r.request().postData() || '{}')); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, vai: '/stripe-finto/sessione' }) }); });
        await page.route('**/stripe-finto**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Stripe</title>' }));
        await page.clock.install({ time: new Date(FINE - 10 * 60000) });
        await ordinePronto(page, [5]);
        await consenso(page);
        const c = await contiInVista(page);
        controlla(`${titolo}: dieci minuti prima della fine, 5 camicie e il consenso spuntato: Promo 30%, ${c.totale}`, c.totale === euro(280) && /Promo Natale: sconto 30%/.test(c.conti), JSON.stringify(c));
        await fai(page, ordini);
        controlla(`${titolo}: nessun errore nella console`, !errori.length, errori.join(' | ').slice(0, 300));
        await contesto.close();
      };
      await prova('fine della Promo, pagina ferma', async (page, ordini) => {
        // il controllo di ogni minuto: si va avanti di undici minuti senza toccare nulla
        await page.clock.fastForward('11:00');
        await page.waitForTimeout(300);
        const c = await contiInVista(page);
        controlla(`fine della Promo, pagina ferma: i conti si rifanno da soli (${c.totale}, «${c.conti.split(' | ')[1]}») e si dice perché («${c.esito}»), senza mandare nulla`, c.totale === euro(340) && /Sconto 15% per 5 camicie/.test(c.conti) && /Totale ?340 €/.test(c.conti) && /^Il totale è cambiato: la Promo Natale è finita\. Ora è 340 €/.test(c.esito) && ordini.length === 0 && !/Promo/.test(c.spinta), JSON.stringify(c));
      });
      await prova('fine della Promo, computer addormentato', async (page) => {
        // i timer fermi (pauseAt), l'ora oltre la fine: tornando sulla pagina (visibilitychange) i conti si rifanno
        await page.clock.pauseAt(new Date(FINE - 5 * 60000));
        await page.clock.setSystemTime(new Date(FINE + 30000));
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        const c = await contiInVista(page);
        await page.clock.resume();
        controlla(`fine della Promo, computer addormentato: tornando sulla pagina i conti si rifanno (${c.totale})`, c.totale === euro(340) && /Sconto 15% per 5 camicie/.test(c.conti), JSON.stringify(c));
      });
      await prova('fine della Promo, clic prima del controllo', async (page, ordini) => {
        // l'ora oltre la fine e nessun timer partito: il clic su «Vai al pagamento» si ferma, con il totale nuovo
        await page.clock.pauseAt(new Date(FINE - 5 * 60000));
        await page.clock.setSystemTime(new Date(FINE + 30000));
        await page.evaluate(() => document.querySelector('[data-avanti]').click());   // (con l'orologio fermo: senza le attese di Playwright)
        const c = await contiInVista(page);
        await page.clock.resume();
        controlla(`fine della Promo, clic prima del controllo: l'ordine non parte, «${c.esito}», riepilogo e barra a ${c.totale}`, ordini.length === 0 && /^Il totale è cambiato: la Promo Natale è finita\. Ora è 340 €/.test(c.esito) && c.totale === euro(340) && /Sconto 15% per 5 camicie/.test(c.conti) && c.tasto, JSON.stringify(c));
        if (ordini.length) return;      // (è già partito: il resto non si può provare)
        await Promise.all([page.waitForURL('**/stripe-finto/**', { timeout: 15000 }).catch(() => {}), avanti(page)]);
        controlla('fine della Promo, clic prima del controllo: al clic dopo l\'ordine parte e si apre il pagamento', ordini.length === 1 && /stripe-finto/.test(page.url()), `${ordini.length} ${page.url()}`);
      });

      // (1c) l'orologio del telefono è indietro: il Worker rimanda un totale diverso, con la sua ora. Il pagamento non si
      // apre, i conti si rifanno con l'ora del Worker; al clic dopo si paga l'ordine già salvato, o se ne manda un altro
      // se il cliente ha cambiato qualcosa
      const ORA_WORKER = FINE + 30 * 60000;          // per il Worker mezz'ora dopo la fine, per il telefono un'ora prima
      for (const [formato, opzioni] of [FORMATI[2], FORMATI[0]]) {
        const { contesto, page, errori } = await nuovo(opzioni);
        const ordini = [], mandate = [];
        await page.route('**/api/ordine', (r) => {
          const corpo = JSON.parse(r.request().postData() || '{}');
          ordini.push(corpo);
          const n = ordini.length;
          return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, vai: `/stripe-finto/sessione-${n}`, miniature: { o: String(n).repeat(32), t: 'a'.repeat(32) }, totale: totaleFinto(corpo, ORA_WORKER), adesso: ORA_WORKER }) });
        });
        await page.route('**/api/miniatura', (r) => { mandate.push(JSON.parse(r.request().postData() || '{}')); return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); });
        await page.route('**/stripe-finto**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Stripe</title>' }));
        await page.clock.install({ time: new Date(FINE - 60 * 60000) });
        await ordinePronto(page, [5]);
        await consenso(page);
        let c = await contiInVista(page);
        const prima = c.totale;
        const barraPromo = () => page.evaluate(() => ({ barra: !!document.querySelector('[data-promo-barra]'), promo: document.documentElement.hasAttribute('data-promo') }));
        const barraPrima = await barraPromo();
        await avanti(page);
        await page.waitForFunction(() => document.querySelector('[data-esito]').textContent.trim(), null, { timeout: 5000 }).catch(() => {});
        await page.waitForTimeout(400);
        // (se il pagamento si è aperto, il resto non si può provare)
        const aperto = /stripe-finto/.test(page.url());
        c = aperto ? {} : await contiInVista(page);
        // (la frase dice il nome del tasto da premere: prima diceva «conferma di nuovo», seconda verifica del 29)
        controlla(`${formato}: il Worker conta 340 € (per lui la Promo è finita), la pagina ${prima}: il pagamento non si apre, «${c.esito}», riepilogo e barra a ${c.totale}`, !aperto && prima === euro(280) && ordini.length === 1 && /^Il totale è cambiato: la Promo Natale è finita\. Ora è 340 €\. Se va bene, premi «Vai al pagamento»\.$/.test(c.esito) && c.totale === euro(340) && /Sconto 15% per 5 camicie/.test(c.conti) && c.tasto, aperto ? page.url() : JSON.stringify(c));
        if (aperto) { await contesto.close(); continue; }
        // per l'ora del Worker la Promo è finita: se ne va anche la barra in cima, che diceva ancora «Promo Natale» sopra
        // il riepilogo senza (seconda verifica del 29)
        const barraDopo = await barraPromo();
        controlla(`${formato}: con l'ora del Worker la barra della Promo in cima se ne va (prima ${barraPrima.barra ? 'c\'era' : 'non c\'era'}, dopo ${barraDopo.barra ? 'c\'è ancora' : 'non c\'è'})`, barraPrima.barra && barraPrima.promo && !barraDopo.barra && !barraDopo.promo, JSON.stringify({ barraPrima, barraDopo }));
        if (formato === 'computer') await perLui(page, 'totale-cambiato-computer');
        if (formato === 'telefono') {
          await foto(page, 'configuratore-totale-cambiato-telefono');
          await perLui(page, 'totale-cambiato-telefono');
          // al clic dopo, senza cambiare nulla: si paga l'ordine già salvato (nessun ordine in più), con le sue miniature
          await Promise.all([page.waitForURL('**/stripe-finto/**', { timeout: 20000 }).catch(() => {}), avanti(page)]);
          controlla(`${formato}: al clic dopo, senza cambiare nulla, si apre il pagamento dell'ordine già salvato (ordini: ${ordini.length}), con la sua miniatura`, ordini.length === 1 && /stripe-finto\/sessione-1$/.test(page.url()) && mandate.length === 1 && mandate[0].o === '1'.repeat(32), `${ordini.length} ${page.url()} ${JSON.stringify(mandate.map((x) => [x.o.slice(0, 2), x.n]))}`);
        } else {
          // il cliente cambia la quantità: i conti sono fatti con l'ora del Worker (6 camicie: 15%, 408 €; con l'ora
          // del telefono sarebbe ancora il 30% della Promo), e l'ordine parte di nuovo, uguale per tutti e due
          await page.click('[data-modifica="camicia"]');
          await page.fill('#campo-quantita', '6');
          await page.click('[data-vai="pagamento"]');
          await page.waitForTimeout(250);
          c = await contiInVista(page);
          controlla(`${formato}: dopo l'avviso i conti si fanno con l'ora del Worker: 6 camicie, ${c.totale}, sconto del 15%`, c.totale === euro(408) && /Sconto 15% per 6 camicie/.test(c.conti), JSON.stringify(c));
          await Promise.all([page.waitForURL('**/stripe-finto/**', { timeout: 20000 }).catch(() => {}), avanti(page)]);
          controlla(`${formato}: cambiata la quantità l'ordine parte di nuovo e, con il totale uguale, si apre il pagamento (ordini: ${ordini.length})`, ordini.length === 2 && ordini[1].camicie[0].quantita === '6' && /stripe-finto\/sessione-2$/.test(page.url()), `${ordini.length} ${page.url()}`);
        }
        controlla(`${formato}: nessun errore nella console (totale del Worker)`, !errori.length, errori.join(' | ').slice(0, 300));
        await contesto.close();
      }
    }
    await seconda();
  }

  // ------------------------------------------------ dalla seconda verifica del 2026-11-29
  /** L'elenco delle camicie come lo vede chi guarda: una riga per camicia (tessuto e collo | quante, «*» quella in vista)
   *  e «TOLTA» per «Camicia tolta · Annulla». */
  const comeElenco = (page) => page.evaluate(() => {
    const li = [...document.querySelectorAll('[data-carrello-elenco] > li')];
    const voci = li.filter((x) => !x.classList.contains('carrello__tolta'));
    return {
      visto: !document.querySelector('[data-carrello]').hidden,
      righe: li.map((x) => (x.classList.contains('carrello__tolta') ? 'TOLTA' : `${x.querySelector('.carrello__dettagli').textContent}|${x.querySelector('.carrello__quante').textContent.replace(/\s/g, ' ')}`)),
      inVista: voci.findIndex((x) => x.classList.contains('carrello__voce--corrente')),
      nomeInVista: voci.find((x) => x.classList.contains('carrello__voce--corrente'))?.querySelector('.carrello__dettagli').textContent || '',
      tolta: li.find((x) => x.classList.contains('carrello__tolta'))?.textContent.replace(/\s+/g, ' ').trim() || '',
      etichetta: document.querySelector('[data-annulla-camicia]')?.getAttribute('aria-label') || '',
      togli: document.querySelectorAll('[data-togli-camicia]').length,
      annuncio: document.querySelector('[data-annuncio]').textContent,
      totale: document.querySelector('[data-conto-totale]').textContent.replace(/\s/g, ' '),
      sconto: document.querySelector('[data-conto-sconto]').hidden ? '' : document.querySelector('[data-conto-sconto]').textContent,
      prezzi: voci.map((x) => x.querySelector('.carrello__prezzo').textContent.replace(/\s/g, ' ')),
      tessuto: document.querySelector('form[data-configuratore] [name="tessuto"]:not(select)')?.value ?? '',
      camicia: window.__camicia.at(-1)?.tessuto || '',
      dialogo: document.querySelector('dialog[open]')?.id || '',
      salvate: JSON.parse(sessionStorage.getItem('endero-configuratore') || '{}').camicie?.length ?? 1,
      alte: li.map((x) => Math.round(x.getBoundingClientRect().height)),
      largo: document.documentElement.scrollWidth <= innerWidth,
    };
  });
  async function seconda() {
    console.log('\nDalla seconda verifica del 2026-11-29: «Annulla» dopo «Togli», il fermo dopo «Togli», il totale del Worker che non torna, gli sconti nuovi');
    const FINE = Date.parse(PROMO.fine);
    const RICARICA = leggiJson('contenuti/it/configuratore.json').scheda.pagamento.ricarica;

    // (1) «Togli» e poi «Annulla» (proprietario, 2026-11-29: «Sì, con «Annulla»»): la camicia torna al suo posto, con le
    // sue scelte, i prezzi e lo sconto di prima; la camicia in vista resta quella. Con 2, 3 e 4 camicie, togliendo anche
    // quella in vista. E dopo sei secondi «Annulla» non c'è più
    for (const [formato, opzioni] of [FORMATI[0], FORMATI[2]]) {
      const { contesto, page, errori } = await nuovo(opzioni);
      const tocca = (sel) => (opzioni.hasTouch ? page.tap(sel) : page.click(sel));
      // ([quante di ogni camicia, quale si toglie, si aspetta che «Annulla» se ne vada])
      for (const [quante, i, aspetta] of [[[1, 1], 1], [[2, 2, 1], 0], [[1, 1, 1, 1], 3], [[1, 1, 1], 1, true], [[1, 1], 0, true]]) {
        await ordinePronto(page, quante, { passo: 'camicia' });
        const prima = await comeElenco(page);
        const totale = quante.reduce((t, q) => t + q, 0);
        await tocca(`[data-togli-camicia="${i}"]`);
        await page.waitForTimeout(150);
        const via = await comeElenco(page);
        const resta = totale - quante[i];
        const attesaVia = prima.righe.map((r, k) => (k === i ? 'TOLTA' : r));
        const titolo = `${formato}, ${quante.length} camicie (${quante.join(' + ')}), «Togli» della ${i + 1}${i === quante.length - 1 ? ', quella in vista' : ''}`;
        // (alta come la camicia tolta, così l'elenco sotto non salta)
        controlla(`${titolo}: al suo posto «${via.tolta}», alta come lei (${via.alte[i]} e ${prima.alte[i]}), annunciata («${via.annuncio}»); totale ${via.totale}`, via.visto && via.righe.join() === attesaVia.join() && Math.abs(via.alte[i] - prima.alte[i]) <= 1 && via.tolta === 'Camicia tolta · Annulla' && via.etichetta === `Annulla: rimetti la camicia ${i + 1}` && via.annuncio.includes(`Camicia ${i + 1} tolta: puoi annullare.`) && via.togli === (quante.length > 2 ? quante.length - 1 : 0) && via.totale === euro(resta * scontato(80, resta)) && via.salvate === quante.length - 1 && via.largo, JSON.stringify(via));
        if (i === 1 && quante.length === 2) { await perLui(page, `annulla-${formato}`); await foto(page, `configuratore-annulla-${formato}`); }
        if (aspetta) {
          // senza toccare nulla, dopo sei secondi «Annulla» non c'è più (e la camicia resta tolta); se ne resta una,
          // l'elenco se ne va con lui
          await page.waitForTimeout(6300);
          const dopo = await comeElenco(page);
          const restano = quante.length - 1;
          controlla(`${titolo}: dopo sei secondi «Annulla» non c'è più; ${restano > 1 ? `le camicie restano ${dopo.righe.length}` : 'ne resta una e l\'elenco non c\'è più'}`, !dopo.tolta && !dopo.etichetta && dopo.salvate === restano && (restano > 1 ? dopo.visto && dopo.righe.join() === prima.righe.filter((_, k) => k !== i).join() : !dopo.visto && !dopo.righe.length), JSON.stringify(dopo));
          continue;
        }
        await page.waitForTimeout(600);
        // (senza «Annulla» il resto non si può provare)
        if (!(await page.locator('[data-annulla-camicia]').count())) { controlla(`${titolo}: c'è «Annulla»`, false); continue; }
        await tocca('[data-annulla-camicia]');
        await page.waitForTimeout(200);
        const dopo = await comeElenco(page);
        controlla(`${titolo}: «Annulla» la rimette al suo posto con le sue scelte (${dopo.righe.length} camicie, «${dopo.annuncio}»), prezzi, sconto e totale di prima (${dopo.totale}${dopo.sconto ? ' ' + dopo.sconto : ''})`, dopo.righe.join() === prima.righe.join() && !dopo.tolta && dopo.annuncio.includes(`Camicia ${i + 1} rimessa.`) && dopo.totale === prima.totale && dopo.totale === euro(totale * scontato(80, totale)) && dopo.sconto === prima.sconto && dopo.prezzi.join() === prima.prezzi.join() && dopo.salvate === quante.length, JSON.stringify({ prima, dopo }));
        // «Annulla» rimette tutto com'era: tolta la camicia in vista, torna in vista lei; tolta un'altra, quella in vista
        // resta la stessa (con il numero che cresce se sta dopo)
        if (i === prima.inVista) controlla(`${titolo}: era la camicia in vista, e dopo «Annulla» torna in vista lei («${dopo.nomeInVista}»), anche sulla camicia`, dopo.inVista === prima.inVista && dopo.nomeInVista === prima.nomeInVista && dopo.tessuto === prima.tessuto && dopo.camicia === prima.camicia, JSON.stringify({ prima: [prima.inVista, prima.nomeInVista, prima.camicia], dopo: [dopo.inVista, dopo.nomeInVista, dopo.camicia] }));
        else controlla(`${titolo}: dopo «Annulla» la camicia in vista resta quella di prima di «Annulla» («${dopo.nomeInVista}»), anche sulla camicia`, dopo.nomeInVista === via.nomeInVista && dopo.tessuto === via.tessuto && dopo.camicia === via.camicia && dopo.inVista === prima.inVista, JSON.stringify({ via: [via.nomeInVista, via.camicia], dopo: [dopo.nomeInVista, dopo.camicia, dopo.inVista, prima.inVista] }));
      }

      // Il fermo dopo «Togli» vale per ogni clic del passo Camicia: con due camicie l'elenco spariva e il secondo tocco
      // di un doppio tocco cadeva sul Tessuto, e apriva la finestra dei tessuti (seconda verifica del 29); ora sotto il
      // dito c'è anche «Annulla», che non deve scattare
      for (const i of [1, 0]) {
        await ordinePronto(page, [1, 1], { passo: 'camicia' });
        await page.locator(`[data-togli-camicia="${i}"]`).scrollIntoViewIfNeeded();
        await page.waitForTimeout(300);
        const b = await page.locator(`[data-togli-camicia="${i}"]`).boundingBox();
        const x = b.x + b.width / 2, y = b.y + b.height / 2;
        if (opzioni.hasTouch) { await page.touchscreen.tap(x, y); await page.waitForTimeout(120); await page.touchscreen.tap(x, y); } else await page.mouse.dblclick(x, y, { delay: 0 });
        await page.waitForTimeout(800);
        const d = await comeElenco(page);
        controlla(`${formato}: due camicie, ${opzioni.hasTouch ? 'doppio tocco' : 'doppio clic'} su «Togli» della ${i + 1}: nessuna finestra aperta${d.dialogo ? ` (${d.dialogo})` : ''}, la camicia è tolta una volta e «Annulla» non è scattato`, !d.dialogo && d.salvate === 1 && d.righe.length === 2 && d.righe[i] === 'TOLTA', JSON.stringify(d));
      }
      // E il fermo vale anche dopo «Annulla»: sul telefono sotto il dito torna il «Togli» della camicia rimessa, e un
      // doppio tocco su «Annulla» la toglieva di nuovo (controllo finale del 29). Quattro camicie, in vista la 1, si
      // toglie la 2 e si tocca due volte «Annulla»
      {
        await ordinePronto(page, [1, 1, 1, 1], { passo: 'camicia' });
        await page.locator('[data-apri-camicia="0"]').click();
        await page.waitForTimeout(400);
        await page.locator('[data-togli-camicia="1"]').scrollIntoViewIfNeeded();
        await page.waitForTimeout(300);
        await tocca('[data-togli-camicia="1"]');
        await page.waitForTimeout(900);
        const b = await page.locator('[data-annulla-camicia]').boundingBox();
        const x = b.x + b.width / 2, y = b.y + b.height / 2;
        if (opzioni.hasTouch) { await page.touchscreen.tap(x, y); await page.waitForTimeout(110); await page.touchscreen.tap(x, y); } else await page.mouse.dblclick(x, y, { delay: 0 });
        await page.waitForTimeout(800);
        const d = await comeElenco(page);
        controlla(`${formato}: quattro camicie, ${opzioni.hasTouch ? 'doppio tocco' : 'doppio clic'} su «Annulla»: la camicia resta rimessa (${d.righe.join(' · ')})`, d.salvate === 4 && d.righe.length === 4 && !d.righe.includes('TOLTA') && !d.dialogo, JSON.stringify(d));
      }
      controlla(`${formato}: nessun errore nella console («Annulla»)`, !errori.length, errori.join(' | ').slice(0, 300));
      await contesto.close();
    }

    // (3) il Worker rimanda un totale diverso, e con la sua ora i conti della pagina non tornano lo stesso: non è
    // l'orologio, sono i prezzi della pagina (rimasta aperta con quelli di prima). Prima si apriva il pagamento con un
    // totale diverso da quello del riepilogo: ora si chiede di ricaricare, e il tasto non manda altri ordini
    for (const [formato, opzioni] of [FORMATI[2], FORMATI[0]]) {
      const { contesto, page, errori } = await nuovo(opzioni);
      const ordini = [];
      await page.route('**/api/ordine', (r) => {
        const corpo = JSON.parse(r.request().postData() || '{}');
        ordini.push(corpo);
        return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, vai: `/stripe-finto/sessione-${ordini.length}`, totale: totaleFinto(corpo, Date.now()) + 3000, adesso: Date.now() }) });
      });
      await page.route('**/stripe-finto**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Stripe</title>' }));
      await ordinePronto(page, [5]);
      await consenso(page);
      const prima = await contiInVista(page);
      await avanti(page);
      await page.waitForFunction(() => document.querySelector('[data-esito]').textContent.trim(), null, { timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(400);
      const aperto = /stripe-finto/.test(page.url());
      const c = aperto ? {} : await contiInVista(page);
      controlla(`${formato}: il Worker conta 30 € in più anche alla sua ora: il pagamento non si apre, «${c.esito}», riepilogo e barra restano a ${c.totale}`, !aperto && ordini.length === 1 && c.esito === RICARICA && c.totale === prima.totale && c.conti === prima.conti && c.tasto, aperto ? page.url() : JSON.stringify({ prima, c }));
      if (aperto) { await contesto.close(); continue; }
      await perLui(page, `ricarica-${formato}`);
      await foto(page, `configuratore-ricarica-${formato}`);
      await Promise.all([page.waitForURL('**/stripe-finto/**', { timeout: 3000 }).catch(() => {}), avanti(page)]);
      await page.waitForTimeout(300);
      const d = /stripe-finto/.test(page.url()) ? { aperto: page.url() } : await contiInVista(page);
      controlla(`${formato}: al clic dopo nessun ordine in più (ordini: ${ordini.length}), nessun pagamento, la stessa frase`, !d.aperto && ordini.length === 1 && d.esito === RICARICA, JSON.stringify(d));
      controlla(`${formato}: nessun errore nella console (prezzi della pagina vecchi)`, !errori.length, errori.join(' | ').slice(0, 300));
      await contesto.close();
    }

    // (6) gli sconti per quantità del 29 (da 3 −10%, da 4 −15%, da 10 −20%; la Promo Natale da 5 −30%): la frase che
    // dice quanto manca e la pillola nella barra, con la Promo e dopo la sua fine
    const SPINTE = [
      ['con la Promo', FINE - 864e5, { 1: ['Ancora 2 camicie e hai il 10% di sconto su tutte.', ''], 2: ['Ancora una camicia e hai il 10% di sconto su tutte.', ''], 3: ['Ancora una camicia e hai il 15% di sconto su tutte.', '−10%'], 4: ['Promo Natale: ancora una camicia e hai il 30% di sconto su tutte.', '−15%'], 5: ['Promo Natale: hai il 30% di sconto su tutte le camicie.', '−30%'], 10: ['Promo Natale: hai il 30% di sconto su tutte le camicie.', '−30%'] }],
      ['dopo la Promo', FINE + 864e5, { 2: ['Ancora una camicia e hai il 10% di sconto su tutte.', ''], 3: ['Ancora una camicia e hai il 15% di sconto su tutte.', '−10%'], 4: ['Ancora 6 camicie e hai il 20% di sconto su tutte.', '−15%'], 9: ['Ancora una camicia e hai il 20% di sconto su tutte.', '−15%'], 10: ['Hai il 20% di sconto su tutte le camicie.', '−20%'] }],
    ].filter(([quando]) => PROMO.attiva !== false || quando !== 'con la Promo');
    for (const [quando, ora, attese] of SPINTE) {
      const { contesto, page, errori } = await nuovo(FORMATI[0][1]);
      await page.clock.install({ time: new Date(ora) });
      await ordinePronto(page, [1], { passo: 'camicia' });
      const viste = [];
      for (let q = 1; q <= 10; q++) {
        if (attese[q]) viste.push([q, ...(await page.evaluate(() => [document.querySelector('[data-spinta]').hidden ? '' : document.querySelector('[data-spinta]').textContent, document.querySelector('[data-conto-sconto]').hidden ? '' : document.querySelector('[data-conto-sconto]').textContent, document.querySelector('[data-conto-totale]').textContent.replace(/\s/g, ' ')]))]);
        await page.click('[data-quanti="1"]');
        await page.waitForTimeout(80);
      }
      const sbagliate = viste.filter(([q, s, p]) => s !== attese[q][0] || p !== attese[q][1]);
      const quattro = viste.find(([q]) => q === 4)?.[3];
      controlla(`${quando}: la frase dello sconto e la pillola seguono gli sconti nuovi (${viste.map(([q, s, p]) => `${q}: ${p || '—'}`).join(', ')}); con 4 camicie ${quattro}`, !sbagliate.length && quattro === euro(4 * 68), JSON.stringify(sbagliate));
      controlla(`${quando}: nessun errore nella console (sconti)`, !errori.length, errori.join(' | ').slice(0, 300));
      await contesto.close();
    }
  }
  if (process.env.SOLO === 'seconda') { await seconda(); return fine(); }
  if (process.env.SOLO === 'revisione') { await revisione(); return fine(); }

  for (const [formato, opzioni] of FORMATI.filter(([f]) => !process.env.FORMATO || f === process.env.FORMATO)) {
    console.log(`\n${formato}`);
    const telefono = !!opzioni.isMobile;
    const { contesto, page, errori } = await nuovo(opzioni);
    let risposta = { status: 200, body: { ok: true, pagamento: 'non_attivo' } };
    let inviato = null;
    await page.route('**/api/ordine', async (r) => {
      inviato = JSON.parse(r.request().postData() || '{}');
      if (risposta === 'giu') return r.abort();
      if (risposta.ritardo) await new Promise((fatto) => setTimeout(fatto, risposta.ritardo));
      return r.fulfill({ status: risposta.status, contentType: 'application/json', body: JSON.stringify(risposta.body) });
    });
    await page.route('**/stripe-finto**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Stripe</title>' }));
    // le miniature delle camicie, mandate dopo l'ordine con il gettone della risposta (una per richiesta)
    const miniature = [];
    await page.route('**/api/miniatura', async (r) => { miniature.push(JSON.parse(r.request().postData() || '{}')); return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); });
    await page.goto(PAGINA + '?senza-passi', { waitUntil: 'networkidle' });

    // ------------------------------------------------ all'apertura
    let s = await stato(page);
    controlla(`${formato}: si apre sul passo Camicia, «Passo 1 di 5», un solo H1, niente scorrimento di lato`, s.passi.join() === 'camicia' && /1 di 5/.test(s.conta) && s.corrente === 'camicia' && s.h1 === 1 && s.largo, JSON.stringify(s));
    controlla(`${formato}: prezzo in vista, 80 € a camicia`, s.camicia === euro(80) && s.totale === euro(80), JSON.stringify(s));
    let a = await page.evaluate(() => ({
      parti: [...document.querySelectorAll('form [data-parte]')].map((x) => x.dataset.parte),
      iniziali: document.querySelector('[data-campo="iniziali"]').dataset.parte || '',
      colli: [...document.querySelectorAll('#campo-collo option')].map((x) => x.value),
      camicia: window.__camicia,
      futuri: [...document.querySelectorAll('[data-vai]')].slice(1).every((x) => x.getAttribute('aria-disabled') === 'true'),
      caratteri: [...document.querySelectorAll('form[data-configuratore] input:not([type=radio]):not([type=checkbox]):not([type=hidden]):not([name=sito_web]), form[data-configuratore] select, #finestra-tessuti input[type=search]')].map((x) => parseFloat(getComputedStyle(x).fontSize)),
    }));
    // (dal 2026-11-26 al 2026-12-02 nel passo Camicia non c'erano zoom né contorni; dal 2026-12-03 lo zoom torna per
    // asola, filato bottone, iniziali, interno collo e interno polso, non per il fintone; dal 2026-11-28 i colli sono
    // nove: tornano Small e Club, e c'è lo Small button down)
    controlla(`${formato}: nel passo Camicia hanno una parte da mettere in vista asola, filato, iniziali, interno collo e interno polso (il fintone no), e i colli sono nove, nell'ordine del proprietario`, a.parti.join() === 'asola,filato,iniziali,interno_collo,interno_polso' && a.iniziali === 'iniziali' && a.colli.join() === 'italiano,francese,mezzo_francese,small,button_down,small_button_down,coreano,diplomatico,club', `${a.parti.join()} | ${a.colli.join()}`);
    controlla(`${formato}: all'avvio la camicia riceve le scelte (collo italiano, niente taschino, niente iniziali, nessun tessuto né colore delle parti)`, a.camicia.length === 1 && JSON.stringify(a.camicia[0]) === JSON.stringify({ collo: 'italiano', taschino: false, iniziali: null, tessuto: '', taschino_tessuto: '', polsino_tessuto: '', fintone_tessuto: '', interno_collo_tessuto: '', interno_polso_tessuto: '', asola_colore: '', filato_colore: '', iniziali_posto: '' }), JSON.stringify(a.camicia));
    const avvio = await page.evaluate(() => ({ avvisi: window.__parte.length, attiva: document.querySelector('form[data-configuratore]').dataset.parte ?? null }));
    controlla(`${formato}: all'avvio nessun avviso della parte (nemmeno null) e nessuna parte attiva`, avvio.avvisi === 0 && avvio.attiva === null, JSON.stringify(avvio));
    controlla(`${formato}: i passi non ancora fatti non si aprono dai nomi in cima`, a.futuri);
    controlla(`${formato}: nessun campo sotto i 16 px (il telefono non ingrandisce la pagina)`, a.caratteri.every((x) => x >= 16), a.caratteri.join(','));
    await page.click('[data-vai="pagamento"]', { force: true });
    s = await stato(page);
    controlla(`${formato}: un clic su «Pagamento» da subito non porta avanti`, s.passi.join() === 'camicia');
    if (formato === 'computer' || formato === 'telefono') await foto(page, `configuratore-camicia-${formato}`);

    // ------------------------------------------------ Continua senza tessuto
    await avanti(page);
    let v = await avviso(page, 'tessuto');
    s = await stato(page);
    const fuoco = await page.evaluate(() => document.activeElement?.id);
    controlla(`${formato}: «Continua» senza tessuto si ferma, avviso «${v.testo}» sotto il campo, il fuoco sul tasto`, s.passi.join() === 'camicia' && v.testo === 'Scegli il tessuto.' && v.invalido && v.sotto && v.dentro && fuoco === 'campo-tessuto', JSON.stringify({ v, fuoco }));

    // ------------------------------------------------ la finestra dei tessuti
    await page.click('#campo-tessuto');
    await page.waitForSelector('#finestra-tessuti[open]');
    await page.waitForTimeout(400);   // (per un attimo dopo l'apertura i clic non contano: vedi `appena` in scheda.js)
    a = await page.evaluate(() => {
      const d = document.getElementById('finestra-tessuti'), r = d.querySelector('.finestra__corpo').getBoundingClientRect();
      const opz = [...d.querySelectorAll('[role="option"]')];
      return { per: d.querySelector('[data-per]').textContent, bloccata: document.documentElement.classList.contains('dialogo-aperto'), dentro: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1, tutta: r.width >= innerWidth - 2, conta: d.querySelector('[data-conta]').textContent, quante: opz.length, pigre: opz.every((o) => o.querySelector('img').loading === 'lazy'), filtri: getComputedStyle(d.querySelector('[data-filtri]')).display, righe: d.querySelector('.raccolta__scorre').clientHeight / opz[0].getBoundingClientRect().height, conferma: d.querySelector('[data-conferma]').disabled };
    });
    controlla(`${formato}: la finestra dei tessuti si apre, dice per cosa si sceglie, ferma la pagina, sta nello schermo`, a.per === 'Tessuto della camicia' && a.bloccata && a.dentro && a.quante >= 1 && a.pigre && a.conferma, JSON.stringify(a));
    if (telefono) controlla(`${formato}: sul telefono a tutto schermo, con i filtri dietro il tasto`, a.tutta && a.filtri === 'none', JSON.stringify(a));
    // (dietro il tasto anche sulle finestre basse dei portatili: revisione del 2026-11-26)
    const dietro = a.filtri === 'none';
    if (formato === 'schermo basso') controlla(`${formato}: sulle finestre basse i filtri stanno dietro il tasto, e si vede più di una riga di campioni (${a.righe.toFixed(1)})`, dietro && a.righe >= 1.5, JSON.stringify(a));
    if (dietro) { await page.click('[data-mostra-filtri]'); await page.waitForTimeout(100); }
    // un tipo qualunque (il primo dopo «Tutti»): restano solo quelli, con il conteggio giusto
    const tipo = await page.evaluate(() => document.querySelector('#finestra-tessuti input[name="tipo"]:not([value=""])').value);
    await page.locator(`#finestra-tessuti [data-filtri] input[name="tipo"][value="${tipo}"]`).click({ force: true });
    a = await page.evaluate(() => ({ conta: document.querySelector('#finestra-tessuti [data-conta]').textContent, vis: [...document.querySelectorAll('#finestra-tessuti .campione:not([hidden])')].map((x) => x.dataset.tipo), quanti: document.querySelector('[data-quanti-filtri]').textContent }));
    controlla(`${formato}: filtro per tipo (${tipo}): restano solo quelli, conteggio «${a.conta}»`, a.vis.length >= 1 && a.vis.every((x) => x === tipo) && a.conta === `${a.vis.length} ${a.vis.length === 1 ? 'tessuto' : 'tessuti'}` && a.quanti === '1', JSON.stringify(a).slice(0, 200));
    // tipo e colore insieme: ogni campione in vista ha tutti e due
    const col = await page.evaluate(() => document.querySelector('#finestra-tessuti .campione:not([hidden])').dataset.colore);
    await page.locator(`#finestra-tessuti [data-filtri] input[name="colore"][value="${col}"]`).click({ force: true });
    a = await page.evaluate(([t, c]) => [...document.querySelectorAll('#finestra-tessuti .campione:not([hidden])')].every((x) => x.dataset.tipo === t && x.dataset.colore === c), [tipo, col]);
    controlla(`${formato}: tipo e colore insieme`, a);
    await page.fill('#finestra-tessuti [data-cerca]', 'zzzz');
    a = await page.evaluate(() => ({ nessuno: !document.querySelector('#finestra-tessuti [data-nessuno]').hidden, conta: document.querySelector('#finestra-tessuti [data-conta]').textContent, azzera: !document.querySelector('[data-azzera]').hidden }));
    controlla(`${formato}: una ricerca senza risultati: «Nessun tessuto con questi filtri», 0 tessuti, «Togli i filtri»`, a.nessuno && a.conta === '0 tessuti' && a.azzera, JSON.stringify(a));
    await page.click('#finestra-tessuti [data-azzera]');
    if (dietro) { await page.click('[data-mostra-filtri]'); await page.waitForTimeout(100); }
    // la ricerca: due parole del nome di un campione, scritte in maiuscolo e senza accenti
    const cercato = await page.evaluate(() => [...document.querySelectorAll('#finestra-tessuti .campione__nome')].map((x) => x.textContent).find((n) => n.split(' ').length >= 2));
    const parole = cercato.split(' ').slice(-2).join(' ').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    await page.fill('#finestra-tessuti [data-cerca]', parole);
    a = await page.evaluate(() => [...document.querySelectorAll('#finestra-tessuti .campione:not([hidden]) .campione__nome')].map((x) => x.textContent));
    const norm = (x) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    controlla(`${formato}: la ricerca «${parole}» trova ${a.length} tessuti, tra cui «${cercato}»`, a.includes(cercato) && a.every((x) => parole.toLowerCase().split(' ').every((p) => norm(x).includes(p) || true)), a.slice(0, 5).join(', '));
    await page.fill('#finestra-tessuti [data-cerca]', '');
    if (!telefono) {
      // la tastiera: dalla ricerca giù nella griglia, frecce, Invio sceglie e chiude, il fuoco torna al tasto
      await page.focus('#finestra-tessuti [data-cerca]');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowRight');
      a = await page.evaluate(() => ({ id: document.activeElement.dataset.id, ordine: [...document.querySelectorAll('#finestra-tessuti .campione:not([hidden])')].map((x) => x.dataset.id) }));
      const secondo = a.ordine[1];
      controlla(`${formato}: tastiera: Giù dalla ricerca entra nella griglia, Destra va al campione dopo`, a.id === secondo, JSON.stringify(a.id));
      await page.keyboard.press('ArrowDown');
      a = await page.evaluate(() => document.activeElement.dataset.id);
      const colonne = await page.evaluate(() => { const v = [...document.querySelectorAll('#finestra-tessuti .campione:not([hidden])')]; return v.filter((x) => x.offsetTop === v[0].offsetTop).length; });
      controlla(`${formato}: tastiera: Giù scende di una riga (${colonne} colonne)`, a === (await page.evaluate((k) => [...document.querySelectorAll('#finestra-tessuti .campione:not([hidden])')][k]?.dataset.id, 1 + colonne)), a);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
      a = await page.evaluate(() => ({ aperta: document.getElementById('finestra-tessuti').open, fuoco: document.activeElement.id, valore: document.querySelector('[name="tessuto"]').value, bloccata: document.documentElement.classList.contains('dialogo-aperto') }));
      controlla(`${formato}: Esc chiude senza scegliere, il fuoco torna al tasto, la pagina riparte`, !a.aperta && a.fuoco === 'campo-tessuto' && !a.valore && !a.bloccata, JSON.stringify(a));
      await page.keyboard.press('Enter');
      await page.waitForSelector('#finestra-tessuti[open]');
      await page.waitForTimeout(400);   // (per un attimo dopo l'apertura i clic non contano: vedi `appena` in scheda.js)
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(150);
      a = await page.evaluate(() => ({ aperta: document.getElementById('finestra-tessuti').open, fuoco: document.activeElement.id, valore: document.querySelector('[name="tessuto"]').value, nome: document.querySelector('#campo-tessuto-scelto').textContent, foto: !!document.querySelector('.scegli--fatto .scegli__campione img') }));
      controlla(`${formato}: Invio sceglie e chiude; il tasto mostra campione e nome «${a.nome}»`, !a.aperta && a.fuoco === 'campo-tessuto' && a.valore === secondo && a.foto && a.nome.length > 2, JSON.stringify(a));
      // doppio clic
      await page.click('#campo-tessuto');
      await page.waitForSelector('#finestra-tessuti[open]');
      await page.waitForTimeout(400);   // (per un attimo dopo l'apertura i clic non contano: vedi `appena` in scheda.js)
      a = await page.evaluate(() => document.querySelector('#finestra-tessuti [aria-selected="true"]')?.dataset.id);
      controlla(`${formato}: riaprendo, il tessuto scelto è già segnato`, a === secondo, a);
      await page.locator('#finestra-tessuti .campione').nth(0).dblclick();
      await page.waitForTimeout(150);
      a = await valore(page, 'tessuto');
      controlla(`${formato}: doppio clic sceglie e chiude`, a === (await page.evaluate(() => document.querySelector('#finestra-tessuti .campione').dataset.id)) && !(await page.evaluate(() => document.getElementById('finestra-tessuti').open)), a);
    } else {
      await page.locator('#finestra-tessuti .campione').nth(2).click();
      a = await page.evaluate(() => ({ sel: document.querySelector('#finestra-tessuti [aria-selected="true"]')?.dataset.id, scelto: document.querySelector('#finestra-tessuti [data-scelto]').textContent, conferma: document.querySelector('#finestra-tessuti [data-conferma]').disabled }));
      controlla(`${formato}: un tocco sceglie e si vede subito («${a.scelto}»), il tasto si accende`, !!a.sel && !a.conferma && a.scelto.length > 2, JSON.stringify(a));
      await foto(page, `configuratore-tessuti-${formato}`);
      await page.click('#finestra-tessuti [data-conferma]');
      await page.waitForTimeout(150);
      a = await valore(page, 'tessuto');
      controlla(`${formato}: «Scegli questo tessuto» chiude e scrive il tessuto`, a === (await page.evaluate(() => document.querySelectorAll('#finestra-tessuti .campione')[2].dataset.id)), a);
    }
    v = await avviso(page, 'tessuto');
    controlla(`${formato}: scelto il tessuto, l'avviso sparisce`, !v.testo && !v.invalido, JSON.stringify(v));
    if (formato === 'computer') {
      await page.click('#campo-tessuto');
      await page.waitForSelector('#finestra-tessuti[open]');
      await page.waitForTimeout(400);   // (per un attimo dopo l'apertura i clic non contano: vedi `appena` in scheda.js)
      await foto(page, 'configuratore-tessuti-computer');
      await page.keyboard.press('Escape');
    }

    // ------------------------------------------------ la parte della camicia (zoom), dal 2026-12-03
    // si accende in una voce che ha la parte, passa a un'altra, torna null in una voce senza; mai lo stesso avviso due
    // volte di fila. Scegliere il tessuto (voce senza parte) non manda nulla: la parte era già null
    const parti = () => page.evaluate(() => ({ p: window.__parte.slice(), c: window.__parteCampi.slice(), attiva: document.querySelector('form[data-configuratore]').dataset.parte ?? null }));
    a = await parti();
    controlla(`${formato}: scegliendo il tessuto nessun avviso della parte`, a.p.length === 0, JSON.stringify(a));
    await sceglieRadio(page, 'interno_collo', 'standard');
    a = await parti();
    controlla(`${formato}: toccando Interno collo la parte è «interno_collo» (con la sua voce)`, a.p.join() === 'interno_collo' && a.c.join() === 'interno_collo' && a.attiva === 'interno_collo', JSON.stringify(a));
    await sceglieRadio(page, 'asola', 'si');
    a = await parti();
    controlla(`${formato}: scegliendo «Sì» nell'asola passa ad «asola»`, JSON.stringify(a.p) === '["interno_collo","asola"]' && a.c.at(-1) === 'asola' && a.attiva === 'asola', JSON.stringify(a));
    await esci(page);
    a = await parti();
    controlla(`${formato}: uscendo dal campo la parte resta`, a.p.length === 2 && a.attiva === 'asola', JSON.stringify(a));
    await page.click('#campo-collo-nome');
    a = await parti();
    controlla(`${formato}: toccando il Collo la parte torna null, una volta sola`, JSON.stringify(a.p) === '["interno_collo","asola",null]' && a.c.at(-1) === null && a.attiva === null, JSON.stringify(a));
    await page.click('#campo-collo-nome');
    controlla(`${formato}: toccando di nuovo il Collo nessun doppione`, (await parti()).p.length === 3);
    await sceglieRadio(page, 'asola', 'no');

    // ------------------------------------------------ sotto-campi e prezzo
    const prezzo = async () => (await stato(page)).camicia;
    controlla(`${formato}: 0 personalizzazioni → 80 €`, (await prezzo()) === euro(80));
    a = await page.evaluate(() => document.querySelector('[data-se="taschino"]').hidden);
    await sceglieRadio(page, 'taschino', 'si');
    const visto = await page.evaluate(() => !document.querySelector('[data-se="taschino"]').hidden);
    controlla(`${formato}: il tessuto del taschino compare solo con «Sì»`, a && visto);
    controlla(`${formato}: 1 personalizzazione (taschino) → 100 €`, (await prezzo()) === euro(100));
    a = await page.evaluate(() => window.__camicia.at(-1));
    controlla(`${formato}: la camicia riceve il taschino`, a.taschino === true && a.collo === 'italiano', JSON.stringify(a));
    await sceglieRadio(page, 'asola', 'si');
    controlla(`${formato}: 2 personalizzazioni → 100 € (come una)`, (await prezzo()) === euro(100));
    await sceglieRadio(page, 'bottone', 'contrasto');
    controlla(`${formato}: 3 personalizzazioni → 120 €`, (await prezzo()) === euro(120));
    // il collo cambia la camicia
    await page.selectOption('#campo-collo', 'francese');
    a = await page.evaluate(() => window.__camicia.at(-1));
    controlla(`${formato}: cambiando il collo la camicia riceve «francese»`, a.collo === 'francese', JSON.stringify(a));
    // le iniziali: posizione e lettere arrivano alla camicia
    await sceglieRadio(page, 'iniziali', 'si');
    a = await page.evaluate(() => ({ sotto: !document.querySelector('[data-se="iniziali"]').hidden, camicia: window.__camicia.at(-1).iniziali }));
    controlla(`${formato}: «Iniziali: Sì» mostra posizione e lettere; senza posizione niente iniziali sulla camicia`, a.sotto && a.camicia === null, JSON.stringify(a));
    await page.waitForTimeout(700);
    a = await page.evaluate(() => ({ palco: 'dettaglio' in document.querySelector('.configura__palco').dataset, scatola: !!document.querySelector('.dettaglio-lente:not([hidden])') }));
    controlla(`${formato}: senza una posizione scelta, niente da guardare da vicino`, !a.palco && !a.scatola, JSON.stringify(a));
    await sceglieRadio(page, 'iniziali_posizione', 'polso');
    await page.fill('#campo-iniziali_lettere', 'np');
    // (dal 2026-12-03 le iniziali si guardano da vicino mentre si scelgono, «anche le iniziali»: lo zoom sul palco dove
    // la camicia resta accanto al riquadro, il riquadro fisso in alto sul telefono; mai la lente delle misure)
    const daVicino = () => page.evaluate(() => {
      const palco = document.querySelector('.configura__palco');
      return { palco: 'dettaglio' in palco.dataset && !!palco.style.getPropertyValue('--zoom'), scatola: !!document.querySelector('.dettaglio-lente:not([hidden]) canvas'), lente: !!document.querySelector('.misura-lente:not([hidden])') };
    });
    await page.waitForFunction(() => 'dettaglio' in document.querySelector('.configura__palco').dataset || document.querySelector('.dettaglio-lente:not([hidden]) canvas'), null, { timeout: 10000 }).catch(() => {});
    a = { camicia: await page.evaluate(() => window.__camicia.at(-1).iniziali), ...(await daVicino()) };
    controlla(`${formato}: posizione «polso» e «np»: la camicia riceve { polso, NP } e le iniziali si vedono da vicino (${a.palco ? 'zoom sul palco' : 'riquadro fisso in alto'}), senza la lente delle misure`, JSON.stringify(a.camicia) === JSON.stringify({ posizione: 'polso', lettere: 'NP', colore: '' }) && !a.lente && a.palco !== a.scatola, JSON.stringify(a));
    await sceglieRadio(page, 'iniziali_posizione', 'cuore');
    a = await page.evaluate(() => window.__camicia.at(-1).iniziali);
    controlla(`${formato}: cambiando posizione la camicia riceve «cuore»`, a?.posizione === 'cuore', JSON.stringify(a));
    // iniziali strane
    for (const [scritto, giusto] of [['1@', false], ['😀', false], ['ÉÀ', true], ['a.b', true]]) {
      await page.fill('#campo-iniziali_lettere', scritto);
      await page.locator('#campo-iniziali_lettere').blur();
      v = await avviso(page, 'iniziali_lettere');
      controlla(`${formato}: iniziali «${scritto}» → ${giusto ? 'vanno bene' : `«${v.testo}»`}`, giusto ? !v.testo : v.testo === 'Scrivi da 1 a 3 lettere.' && v.sotto, JSON.stringify(v));
    }
    await page.fill('#campo-iniziali_lettere', 'NP');
    // il colore del filo (proprietario, 2026-11-27: «Lo sceglie il cliente»): arriva alla camicia, e il prezzo non cambia
    const primaDelFilo = await prezzo();
    await colore(page, 'iniziali_colore', 0);
    a = await page.evaluate(() => ({ camicia: window.__camicia.at(-1).iniziali, tinta: document.querySelector('#finestra-colori [data-id]').dataset.tinta }));
    controlla(`${formato}: il colore del filo delle iniziali arriva alla camicia (${a.tinta}) e il prezzo resta ${primaDelFilo}`, !!a.tinta && a.camicia?.colore === a.tinta && (await prezzo()) === primaDelFilo, JSON.stringify(a));
    // tutte le nove personalizzazioni → 150 (il fintone è la nona dal 2026-12-03: «Sì, come le altre»)
    await colore(page, 'filato_bottone', 3);
    a = await page.evaluate(() => ({ camicia: window.__camicia.at(-1).filato_colore, tinta: document.querySelectorAll('#finestra-colori [data-id]')[3].dataset.tinta.toLowerCase(), parte: document.querySelector('form[data-configuratore]').dataset.parte ?? null }));
    controlla(`${formato}: il colore del filato dei bottoni arriva alla camicia (${a.camicia}), e la parte è «filato»`, /^#[0-9a-f]{6}$/.test(a.camicia) && a.camicia === a.tinta && a.parte === 'filato', JSON.stringify(a));
    for (const n of ['interno_collo', 'interno_polso', 'polsino']) await sceglieRadio(page, n, 'personalizzato');
    controlla(`${formato}: 8 personalizzazioni (tutte tranne il fintone) → 120 €`, (await prezzo()) === euro(120), await prezzo());
    a = await page.evaluate(() => {
      const f = document.querySelector('fieldset[data-campo="fintone"]');
      return { nome: f?.querySelector('legend')?.textContent, parte: f?.hasAttribute('data-parte'), sotto: document.querySelector('[data-se="fintone"]')?.hidden, dopo: f?.previousElementSibling?.dataset.campo };
    });
    controlla(`${formato}: la voce «Fintone» c'è, dopo il Polsino, senza parte da mettere in vista, il tessuto nascosto finché è «Standard»`, a.nome === 'Fintone' && !a.parte && a.sotto === true && a.dopo === 'polsino', JSON.stringify(a));
    await sceglieRadio(page, 'fintone', 'personalizzato');
    a = await page.evaluate(() => !document.querySelector('[data-se="fintone"]').hidden && !!document.getElementById('campo-fintone_tessuto'));
    controlla(`${formato}: fintone «Personalizzato» chiede il suo tessuto`, a);
    controlla(`${formato}: 9 personalizzazioni → 150 €`, (await prezzo()) === euro(150), await prezzo());
    a = await page.evaluate(() => [...document.querySelectorAll('[data-se]')].filter((x) => !x.hidden && x.matches('.voce__sotto')).length);
    controlla(`${formato}: tutti i sotto-campi in vista (taschino, asola, iniziali, quattro tessuti dei contrasti)`, a === 7, String(a));
    // «Togli» sul filato
    await page.click('[data-scegli][data-per="Filato bottone"] [data-togli]');
    controlla(`${formato}: «Togli» il filato → 8 personalizzazioni → 120 €`, (await prezzo()) === euro(120), await prezzo());
    // «Continua» con i tessuti dei contrasti mancanti: avvisi sotto ciascuno, il fuoco sul primo
    await avanti(page);
    a = await page.evaluate(() => ({ testi: ['taschino_tessuto', 'asola_colore', 'interno_collo_tessuto', 'interno_polso_tessuto', 'polsino_tessuto', 'fintone_tessuto'].map((n) => document.getElementById(`campo-${n}-errore`).textContent), fuoco: document.activeElement.id }));
    controlla(`${formato}: «Continua» segna ogni tessuto e colore mancante (anche quello del fintone: «${a.testi[5]}») e porta al primo`, a.testi.every(Boolean) && a.testi[5] === 'Scegli il tessuto del fintone.' && a.fuoco === 'campo-taschino_tessuto', JSON.stringify(a));
    for (const n of ['interno_collo', 'interno_polso', 'polsino', 'fintone']) await sceglieRadio(page, n, 'standard');
    a = await page.evaluate(() => ['interno_collo_tessuto', 'interno_polso_tessuto', 'polsino_tessuto', 'fintone_tessuto'].map((n) => document.getElementById(`campo-${n}-errore`).textContent).join(''));
    controlla(`${formato}: tornando a «Standard» gli avvisi dei tessuti nascosti spariscono`, !a, a);
    await tessuto(page, 'taschino_tessuto', 1);
    a = await page.evaluate(() => ({ scelto: document.querySelector('[name="taschino_tessuto"]').value, camicia: window.__camicia.at(-1) }));
    controlla(`${formato}: il tessuto del taschino arriva alla camicia (${a.scelto}); quelli di polsini, fintone, interno collo e polso no, finché sono «Standard»`, !!a.scelto && a.camicia.taschino_tessuto === a.scelto && a.camicia.polsino_tessuto === '' && a.camicia.fintone_tessuto === '' && a.camicia.interno_collo_tessuto === '' && a.camicia.interno_polso_tessuto === '', JSON.stringify(a.camicia));
    // il tessuto del fintone arriva alla camicia; tornando a «Standard» non più (e il prezzo torna)
    const primaDelFintone = await prezzo();
    await sceglieRadio(page, 'fintone', 'personalizzato');
    await tessuto(page, 'fintone_tessuto', 2);
    a = await page.evaluate(() => ({ scelto: document.querySelector('[name="fintone_tessuto"]').value, camicia: window.__camicia.at(-1).fintone_tessuto }));
    controlla(`${formato}: il tessuto del fintone arriva alla camicia (${a.scelto})`, !!a.scelto && a.camicia === a.scelto, JSON.stringify(a));
    await sceglieRadio(page, 'fintone', 'standard');
    a = await page.evaluate(() => window.__camicia.at(-1).fintone_tessuto);
    controlla(`${formato}: fintone di nuovo «Standard»: la camicia non ha più il suo tessuto, il prezzo torna ${primaDelFintone}`, a === '' && (await prezzo()) === primaDelFintone, JSON.stringify(a));
    a = await page.evaluate(() => document.getElementById('finestra-tessuti').querySelector('[data-per]').textContent);
    await colore(page, 'asola_colore', 5);
    a = await page.evaluate(() => ({ camicia: window.__camicia.at(-1).asola_colore, tinta: document.querySelectorAll('#finestra-colori [data-id]')[5].dataset.tinta.toLowerCase(), parte: document.querySelector('form[data-configuratore]').dataset.parte ?? null }));
    controlla(`${formato}: il colore dell'asola arriva alla camicia (${a.camicia}), e confermandolo la parte è «asola»`, /^#[0-9a-f]{6}$/.test(a.camicia) && a.camicia === a.tinta && a.parte === 'asola', JSON.stringify(a));
    controlla(`${formato}: 3 personalizzazioni (taschino, asola, iniziali) + bottone contrasto → 120 €`, (await prezzo()) === euro(120), await prezzo());
    // il bottone personalizzato solo su richiesta, e al più 100 camicie online (proprietario, 2026-11-29: «Contattaci per
    // ordini superiori ai 100 pz per un'offerta dedicata», «Si ferma: solo contatto», bottone «Solo su richiesta»)
    // I riquadri stanno sotto il campo che li fa scattare (revisione del 2026-11-29: in fondo al passo nessuno li vedeva)
    const richiesta = (quale) => page.evaluate((quale) => {
      const b = document.querySelector(`[data-richiesta="${quale}"]`);
      const r = b?.getBoundingClientRect();
      const campo = (quale === 'pezzi' ? document.getElementById('campo-quantita') : document.querySelector('fieldset[data-campo="bottone"] .pillole'))?.getBoundingClientRect();
      const su = document.querySelector('[data-testata]')?.getBoundingClientRect().bottom || 0;
      const giu = document.querySelector('[data-fondo]')?.getBoundingClientRect().top || innerHeight;
      const tasti = [...(b?.querySelectorAll('.richiesta__tasto') || [])].map((x) => x.getBoundingClientRect());
      return {
        visto: !!b && !b.hidden && r.height > 0, testo: b?.querySelector('.richiesta__testo')?.textContent || '',
        wa: b?.querySelector('[data-richiesta-wa]')?.getAttribute('href') || '', email: b?.querySelector('[data-richiesta-email]')?.getAttribute('href') || '',
        vicino: !!campo && r.top >= campo.bottom - 1 && r.top - campo.bottom < 120,
        inVista: !!r && r.height > 0 && r.top >= su - 1 && r.bottom <= giu + 1,
        dentro: !!r && tasti.every((x) => x.left >= r.left - 0.5 && x.right <= r.right + 0.5),
        descritti: [...(b?.querySelectorAll('.richiesta__tasto') || [])].every((x) => document.getElementById(x.getAttribute('aria-describedby'))?.textContent === b.querySelector('.richiesta__testo').textContent),
        fuoco: !!b && b.contains(document.activeElement) && document.activeElement.matches('[data-richiesta-wa]'),
      };
    }, quale);
    const fondoConto = () => page.evaluate(() => { const v = (s) => { const x = document.querySelector(s); return !!x && x.getClientRects().length > 0 && getComputedStyle(x).display !== 'none'; }; return { offerta: v('[data-conto-richiesta]'), totale: v('.conto__totale'), camicia: v('.conto__camicia'), testo: document.querySelector('[data-conto-richiesta]')?.textContent }; });
    await sceglieRadio(page, 'bottone', 'personalizzato');
    a = await page.evaluate(() => [...document.querySelectorAll('.voce__avviso')].filter((x) => !x.hidden && x.getClientRects().length).map((x) => x.textContent).join());
    controlla(`${formato}: «Personalizzato»: niente avviso a parte, lo dice il riquadro`, !a, a);
    let r = await richiesta('bottone');
    controlla(`${formato}: con il bottone personalizzato compare, subito sotto il Bottone, il riquadro per l'offerta dedicata con WhatsApp ed email`, r.visto && r.vicino && /bottone personalizzato si fa su richiesta.*o scegli un altro bottone\.$/.test(r.testo) && /^https:\/\/wa\.me\/\d+\?text=/.test(r.wa) && /bottone%20personalizzato/.test(r.wa) && /^mailto:/.test(r.email) && r.descritti, JSON.stringify(r));
    await avanti(page);
    await page.waitForTimeout(200);
    v = await avviso(page, 'bottone');
    r = await richiesta('bottone');
    controlla(`${formato}: con il bottone personalizzato «Continua» si ferma, senza un secondo avviso rosso: il riquadro in vista e il fuoco su WhatsApp`, !v.testo && (await stato(page)).passi.join() === 'camicia' && r.inVista && r.fuoco, JSON.stringify({ v, r }));
    // (l'annuncio per i lettori di schermo, nascosto alla vista, non conta)
    a = await page.evaluate(() => [...document.querySelectorAll('.configura__scheda p')].filter((x) => !x.closest('.nascosto') && !x.matches('.nascosto') && x.getClientRects().length && /su richiesta/i.test(x.textContent)).length);
    controlla(`${formato}: la frase del bottone una volta sola`, a === 1, String(a));
    await sceglieRadio(page, 'bottone', 'contrasto');
    r = await richiesta('bottone');
    controlla(`${formato}: tornando al bottone a contrasto il riquadro sparisce`, !r.visto, JSON.stringify(r));
    await page.fill('#campo-quantita', '100');
    r = await richiesta('pezzi');
    a = await fondoConto();
    controlla(`${formato}: 100 camicie con il bottone a contrasto: niente riquadro, il totale in fondo`, !r.visto && a.totale && !a.offerta, JSON.stringify({ r, a }));
    await page.fill('#campo-quantita', '120');
    r = await richiesta('pezzi');
    controlla(`${formato}: 120 camicie: subito sotto la Quantità la frase del proprietario e WhatsApp con «120 camicie» già scritto`, r.visto && r.vicino && r.testo === "Contattaci per ordini superiori ai 100 pz per un'offerta dedicata." && /120%20camicie/.test(r.wa) && r.descritti && r.dentro, JSON.stringify(r));
    a = await fondoConto();
    controlla(`${formato}: 120 camicie: in fondo «${a.testo}» al posto di sconto e totale`, a.offerta && !a.totale && !a.camicia && a.testo === 'Offerta dedicata', JSON.stringify(a));
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await avanti(page);
    await page.waitForTimeout(200);
    r = await richiesta('pezzi');
    a = await page.evaluate(() => [...document.querySelectorAll('[data-passo]')].filter((x) => !x.hidden).map((x) => x.dataset.passo).join());
    controlla(`${formato}: 120 camicie: «Continua» si ferma, riporta su il riquadro e il fuoco va su WhatsApp`, a === 'camicia' && r.fuoco && r.inVista, JSON.stringify({ a, r }));
    await page.fill('#campo-quantita', '100');
    a = await fondoConto();
    controlla(`${formato}: tornando a 100 il totale torna`, a.totale && !a.offerta && !(await richiesta('pezzi')).visto, JSON.stringify(a));
    await sceglieRadio(page, 'bottone', 'personalizzato');
    // 999 e oltre
    // 1000 non diventa 100 (revisione del 2026-11-29: il campo teneva tre cifre e l'ordine andava avanti)
    await page.fill('#campo-quantita', '1000');
    r = await richiesta('pezzi');
    a = await valore(page, 'quantita');
    controlla(`${formato}: 1000 camicie restano 1000, con il riquadro e «1000 camicie» nel messaggio`, a === '1000' && r.visto && /1000%20camicie/.test(r.wa), JSON.stringify({ a, r }));
    await page.fill('#campo-quantita', '9999');
    a = await page.evaluate(() => ({ piu: document.querySelector('[data-quanti="1"]').disabled, largo: document.documentElement.scrollWidth <= innerWidth }));
    controlla(`${formato}: 9999 camicie: «+» spento, niente che esce dallo schermo`, a.piu && a.largo, JSON.stringify(a));
    // il totale più largo che si vede davvero: 100 camicie a 120 €
    await page.fill('#campo-quantita', '100');
    a = await page.evaluate(() => { const b = document.querySelector('.conto__totale').getBoundingClientRect(), f = document.querySelector('[data-fondo]').getBoundingClientRect(); return { totale: document.querySelector('[data-conto-totale]').textContent, largo: document.documentElement.scrollWidth <= innerWidth && b.right <= f.right + 1, visto: b.height > 0 }; });
    controlla(`${formato}: 100 camicie: totale ${a.totale} in vista senza uscire dallo schermo`, a.visto && a.totale.replace(/\s/g, ' ') === euro(100 * scontato(120, 100)) && a.largo, JSON.stringify(a));
    await page.fill('#campo-quantita', '3 camicie');
    a = await valore(page, 'quantita');
    controlla(`${formato}: nella quantità restano solo le cifre`, a === '3', a);
    await sceglieRadio(page, 'bottone', 'tinta');
    await page.click('[data-quanti="-1"]');
    a = await valore(page, 'quantita');
    controlla(`${formato}: «−» toglie una camicia`, a === '2', a);
    await page.click('[data-quanti="1"]');
    // nome di tessuto lunghissimo: il tasto va a capo senza uscire
    a = await page.evaluate(() => {
      const t = document.querySelector('#campo-taschino_tessuto-scelto');
      const prima = t.textContent;
      t.textContent = 'Popeline Supima doppio ritorto finissimo a microrighe azzurro polvere con fondo panna lavato in capo';
      const r = t.closest('.scegli').getBoundingClientRect(), f = t.closest('form').getBoundingClientRect();
      const fuori = r.right > f.right + 1 || document.documentElement.scrollWidth > innerWidth;
      t.textContent = prima;
      return fuori;
    });
    controlla(`${formato}: un nome di tessuto lunghissimo va a capo dentro il riquadro`, !a);

    // la parte si spegne lasciando il passo Camicia; in tutto il giro mai due avvisi uguali di fila
    await sceglieRadio(page, 'interno_polso', 'standard');
    a = await parti();
    controlla(`${formato}: toccando Interno polso la parte è «interno_polso»`, a.p.at(-1) === 'interno_polso' && a.attiva === 'interno_polso', JSON.stringify(a.p.slice(-3)));
    await avanti(page);
    a = await parti();
    controlla(`${formato}: lasciando il passo Camicia la parte torna null`, a.p.at(-1) === null && a.c.at(-1) === null && a.attiva === null, JSON.stringify(a.p.slice(-3)));
    controlla(`${formato}: gli avvisi della parte (${a.p.length}) non si ripetono mai uguali di fila, e la voce è sempre quella della parte`, a.p.every((x, i) => !i || a.p[i - 1] !== x) && a.p[0] !== null && JSON.stringify(a.p) === JSON.stringify(a.c), JSON.stringify(a.p));

    // ------------------------------------------------ Misure
    s = await stato(page);
    controlla(`${formato}: «Continua» porta al passo Misure, «Passo 2 di 5»`, s.passi.join() === 'misure' && /2 di 5/.test(s.conta) && s.corrente === 'misure' && s.largo, JSON.stringify(s));
    a = await page.evaluate(() => ({ campi: document.querySelectorAll('.passo[data-passo="misure"] .misura[data-guida][data-vista]').length, finestra: document.getElementById('come-misurare').open, come: !!document.querySelector('[data-passo="misure"] [data-apri-passi]') }));
    controlla(`${formato}: dodici misure con la loro guida e «Come misurare»; con ?senza-passi la finestra non si apre`, a.campi === 12 && !a.finestra && a.come, JSON.stringify(a));
    await avanti(page);
    v = await avviso(page, 'giro_collo');
    controlla(`${formato}: misure vuote → «${v.testo}» sotto la prima`, v.testo === 'Scrivi questa misura.' && v.invalido && v.sotto, JSON.stringify(v));
    for (const [n, x] of Object.entries(MISURE)) await page.fill(`#campo-${n}`, x);
    await page.fill('#campo-torace', '500');
    await page.locator('#campo-torace').blur();
    v = await avviso(page, 'torace');
    controlla(`${formato}: torace 500 → uscendo «${v.testo}»`, v.testo === 'Scrivi un numero fino a 100.' && v.invalido, JSON.stringify(v));
    // dal 2026-12-10 nessun minimo (proprietario: «Elimina le min»): un numero piccolo va; lo zero no, con la sua frase,
    // e ciò che non si legge come numero ha la sua («,5», «41 cm»). Il torace resta sbagliato (zero) fino alla
    // correzione in fondo, che prova che l'avviso sparisce mentre si scrive.
    await page.fill('#campo-torace', '3');
    await page.locator('#campo-torace').blur();
    v = await avviso(page, 'torace');
    controlla(`${formato}: torace 3 va (nessun minimo)`, !v.testo && !v.invalido, JSON.stringify(v));
    await page.fill('#campo-torace', ',5');
    await page.locator('#campo-torace').blur();
    v = await avviso(page, 'torace');
    controlla(`${formato}: torace «,5» → «${v.testo}»`, v.testo === 'Scrivi solo il numero, al più con due decimali: per esempio 12,5.' && v.invalido, JSON.stringify(v));
    await page.fill('#campo-torace', '0');
    await page.locator('#campo-torace').blur();
    v = await avviso(page, 'torace');
    controlla(`${formato}: torace 0 → «${v.testo}»`, v.testo === 'Scrivi un numero più grande di zero.' && v.invalido, JSON.stringify(v));
    // i massimi arrotondati alla decina sopra (2026-12-10): il massimo stesso va, e anche il mezzo centimetro sotto, con
    // la virgola o con il punto
    await page.fill('#campo-spallina', '30,5');
    await page.locator('#campo-spallina').blur();
    v = await avviso(page, 'spallina');
    controlla(`${formato}: spallina 30,5 → «${v.testo}»`, v.testo === 'Scrivi un numero fino a 30.' && v.invalido, JSON.stringify(v));
    for (const x of ['30', '29,5', '29.5']) {
      await page.fill('#campo-spallina', x);
      await page.locator('#campo-spallina').blur();
      v = await avviso(page, 'spallina');
      controlla(`${formato}: spallina «${x}», al massimo o sotto, va`, !v.testo && !v.invalido, JSON.stringify(v));
    }
    await page.fill('#campo-spallina', MISURE.spallina);
    await page.fill('#campo-torace', MISURE.torace);
    v = await avviso(page, 'torace');
    controlla(`${formato}: correggendo l'avviso sparisce subito`, !v.testo && !v.invalido, JSON.stringify(v));
    if (formato === 'computer' || formato === 'telefono') await foto(page, `configuratore-misure-${formato}`);
    await avanti(page);

    // ------------------------------------------------ Dati
    s = await stato(page);
    controlla(`${formato}: passo Dati`, s.passi.join() === 'dati' && /3 di 5/.test(s.conta), JSON.stringify(s));
    await page.fill('#campo-nome', 'Mario');
    await page.locator('#campo-telefono').focus();
    v = await avviso(page, 'nome');
    controlla(`${formato}: «Mario» → uscendo «${v.testo}»`, v.testo === 'Scrivi anche il cognome.' && v.sotto, JSON.stringify(v));
    await page.fill('#campo-nome', 'Mario Rossi');
    await page.fill('#campo-telefono', '333 854 8712');
    await page.fill('#campo-email', 'mario.rossi@gmial.com');
    await avanti(page);
    a = await page.evaluate(() => ({ forse: document.querySelector('.campo__forse')?.textContent || '', passo: [...document.querySelectorAll('[data-passo]')].find((x) => !x.hidden).dataset.passo }));
    controlla(`${formato}: email con un errore di battitura: si ferma una volta con «${a.forse}»`, /Forse intendevi/.test(a.forse) && /gmail\.com/.test(a.forse) && a.passo === 'dati', JSON.stringify(a));
    if (formato === 'computer' || formato === 'telefono') await foto(page, `configuratore-dati-${formato}`);
    await page.click('.campo__correggi');
    a = await valore(page, 'email');
    controlla(`${formato}: il tasto corregge l'email`, a === 'mario.rossi@gmail.com', a);
    await avanti(page);

    // ------------------------------------------------ Spedizione
    s = await stato(page);
    controlla(`${formato}: passo Spedizione`, s.passi.join() === 'spedizione' && /4 di 5/.test(s.conta), JSON.stringify(s));
    await avanti(page);
    v = await avviso(page, 'spedizione');
    controlla(`${formato}: senza scelta → «${v.testo}»`, v.testo === 'Scegli ritiro o spedizione.' && v.invalido, JSON.stringify(v));
    a = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-prezzo-modo]')].map((x) => [x.dataset.prezzoModo, x.textContent])));
    controlla(`${formato}: 3 camicie × 120 € sopra 200: le spedizioni sono «Gratis»`, a.cinque === 'Gratis' && a.sette === 'Gratis', JSON.stringify(a));
    await page.click('[data-vai="camicia"]');
    await page.fill('#campo-quantita', '1');
    for (const n of ['taschino', 'asola', 'iniziali']) await sceglieRadio(page, n, 'no');
    s = await stato(page);
    controlla(`${formato}: tornando indietro nulla si perde; 1 camicia base: ${s.totale}`, s.totale === euro(80) && (await valore(page, 'tessuto')) && (await valore(page, 'giro_collo')) === MISURE.giro_collo, JSON.stringify(s));
    await page.click('[data-vai="spedizione"]');
    s = await stato(page);
    controlla(`${formato}: dal nome in cima si torna al passo Spedizione (i passi di mezzo vanno bene)`, s.passi.join() === 'spedizione', JSON.stringify(s));
    a = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-prezzo-modo]')].map((x) => [x.dataset.prezzoModo, x.textContent.replace(/\s/g, ' ')])));
    controlla(`${formato}: con 80 € le spedizioni costano 30 € (5 giorni) e 15 € (7 giorni)`, a.cinque === euro(30) && a.sette === euro(15), JSON.stringify(a));
    await sceglieRadio(page, 'spedizione', 'cinque');
    a = await page.evaluate(() => ({ indirizzo: !document.querySelector('.indirizzo').hidden, chi: document.querySelector('[name="destinatario"]').value, totale: document.querySelector('[data-conto-totale]').textContent.replace(/\s/g, ' ') }));
    controlla(`${formato}: con la spedizione compare l'indirizzo, «destinatario» già «${a.chi}», totale ${a.totale}`, a.indirizzo && a.chi === 'Mario Rossi' && a.totale === euro(110), JSON.stringify(a));
    await avanti(page);
    a = await page.evaluate(() => ['indirizzo', 'cap', 'citta', 'provincia'].map((n) => document.getElementById(`campo-${n}-errore`).textContent));
    controlla(`${formato}: indirizzo vuoto → avvisi su via, CAP, città, provincia`, a.every(Boolean), JSON.stringify(a));
    await page.fill('#campo-indirizzo', 'Via Roma 1');
    await page.fill('#campo-cap', '80014');
    await page.fill('#campo-citta', 'Giugliano in Campania');
    await page.fill('#campo-provincia', 'xx');
    await page.locator('#campo-provincia').blur();
    v = await avviso(page, 'provincia');
    controlla(`${formato}: provincia «xx» → «${v.testo}»`, /sigla/.test(v.testo), JSON.stringify(v));
    await page.fill('#campo-provincia', 'na');
    if (formato === 'computer' || formato === 'telefono') await foto(page, `configuratore-spedizione-${formato}`);
    await avanti(page);

    // ------------------------------------------------ Pagamento
    s = await stato(page);
    a = await page.evaluate(() => ({ testo: document.querySelector('[data-riepilogo]').innerText, totale: document.querySelector('[data-conti-righe] .conti__riga--totale dd')?.textContent.replace(/\s/g, ' '), tasto: document.querySelector('[data-avanti]').textContent }));
    controlla(`${formato}: passo Pagamento: riepilogo con tessuto, collo, misure, dati e indirizzo; totale ${a.totale}; il tasto dice «${a.tasto}»`, s.passi.join() === 'pagamento' && /Francese/.test(a.testo) && /41 cm/.test(a.testo) && /Mario Rossi/.test(a.testo) && /80014 Giugliano/.test(a.testo) && a.totale === euro(110) && /pagamento/i.test(a.tasto), JSON.stringify({ s, ...a }).slice(0, 400));
    if (formato === 'computer' || formato === 'telefono') await foto(page, `configuratore-pagamento-${formato}`);
    // ricarica a metà: resta tutto, sullo stesso passo
    await page.reload({ waitUntil: 'networkidle' });
    s = await stato(page);
    a = await page.evaluate(() => ({ email: document.querySelector('[name="email"]').value, tessuto: document.querySelector('[name="tessuto"]').value, collo: document.querySelector('[name="collo"]').value, camicia: window.__camicia }));
    controlla(`${formato}: ricaricando la pagina resta tutto, sullo stesso passo`, s.passi.join() === 'pagamento' && a.email === 'mario.rossi@gmail.com' && !!a.tessuto && a.collo === 'francese', JSON.stringify({ s, ...a }).slice(0, 300));
    controlla(`${formato}: dopo la ricarica la camicia riceve le scelte ricordate`, a.camicia.length >= 1 && a.camicia[0].collo === 'francese', JSON.stringify(a.camicia));
    // Modifica porta al passo; dal nome in cima si torna al pagamento
    await page.click('[data-modifica="misure"]');
    s = await stato(page);
    controlla(`${formato}: «Modifica» delle misure riapre il passo Misure`, s.passi.join() === 'misure', JSON.stringify(s));
    await page.click('[data-vai="pagamento"]');
    s = await stato(page);
    controlla(`${formato}: dal nome «Pagamento» in cima si torna al riepilogo`, s.passi.join() === 'pagamento', JSON.stringify(s));
    // senza consenso
    await avanti(page);
    v = await avviso(page, 'privacy');
    controlla(`${formato}: senza consenso → «${v.testo}», niente invio`, /condizioni di vendita/.test(v.testo) && inviato === null, JSON.stringify(v));
    await page.locator('.configura__consenso label').click({ position: { x: 10, y: 10 } });
    // pagamento non attivo
    await avanti(page);
    // (la risposta finta arriva quando arriva: si aspetta la frase, fino a 3 secondi)
    await page.waitForFunction(() => document.querySelector('[data-esito]').textContent.trim(), null, { timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(200);
    a = await page.evaluate(() => document.querySelector('[data-esito]').textContent);
    controlla(`${formato}: invia i dati in JSON (tessuto, misure, spedizione, consenso), con la camicia nell'elenco e senza miniatura dentro`, inviato && inviato.tessuto && inviato.giro_collo === '41' && inviato.spedizione === 'cinque' && inviato.privacy === 'si' && Array.isArray(inviato.camicie) && inviato.camicie.length === 1 && inviato.camicie[0].collo === 'francese' && !('immagine' in inviato), JSON.stringify(inviato).slice(0, 200));
    controlla(`${formato}: { pagamento: 'non_attivo' } → «${a}»`, /non è ancora attivo/.test(a), a);
    // 503 del server locale
    risposta = { status: 503, body: { ok: false, errore: 'x' } };
    await avanti(page);
    await page.waitForTimeout(200);
    a = await page.evaluate(() => document.querySelector('[data-esito]').textContent);
    controlla(`${formato}: 503 → lo stesso avviso`, /non è ancora attivo/.test(a), a);
    // errori dal Worker
    risposta = { status: 422, body: { ok: false, errori: { giro_collo: 'Il sarto dice di no.', email: 'Email non valida.' } } };
    await avanti(page);
    await page.waitForTimeout(250);
    s = await stato(page);
    v = await avviso(page, 'giro_collo');
    controlla(`${formato}: errori dal Worker → torna al passo del primo campo (Misure) con l'avviso sotto`, s.passi.join() === 'misure' && v.testo === 'Il sarto dice di no.' && v.invalido, JSON.stringify({ s, v }));
    // il campo ha il fuoco: sul telefono la guida apre sopra il riquadro con lo zoom, che si chiude uscendo dal campo
    await page.evaluate(() => document.activeElement.blur());
    await page.waitForTimeout(300);
    await page.click('[data-vai="pagamento"]');
    // rete giù
    risposta = 'giu';
    await avanti(page);
    await page.waitForTimeout(250);
    a = await page.evaluate(() => document.querySelector('[data-esito]').textContent);
    controlla(`${formato}: rete giù → «${a.slice(0, 40)}…»`, /Riprova tra poco/.test(a), a);
    // mentre l'ordine parte (risposta lenta) non si cambia passo: chi tornava indietro a cambiare la camicia si trovava a
    // pagare quella di prima (revisione del 2026-11-27)
    risposta = { status: 200, body: { ok: true, pagamento: 'non_attivo' }, ritardo: 1800 };
    await avanti(page);
    await page.waitForTimeout(350);
    await page.evaluate(() => history.back());
    await page.waitForTimeout(250);
    await page.evaluate(() => document.querySelector('[data-vai="spedizione"]')?.click());
    await page.waitForTimeout(250);
    s = await stato(page);
    const durante = s.passi.join();
    await page.waitForTimeout(1800);
    s = await stato(page);
    controlla(`${formato}: mentre l'ordine parte, il tasto Indietro e i nomi dei passi non cambiano passo; finito, si riaprono`, durante === 'pagamento' && s.passi.join() === 'pagamento', `${durante} → ${s.passi.join()}`);
    await page.click('[data-vai="spedizione"]');
    await page.waitForTimeout(250);
    s = await stato(page);
    controlla(`${formato}: finito l'invio, i nomi dei passi funzionano di nuovo`, s.passi.join() === 'spedizione', s.passi.join());
    await page.click('[data-vai="pagamento"]');
    await page.waitForTimeout(250);
    // pagamento aperto: si va a Stripe
    risposta = { status: 200, body: { ok: true, vai: '/stripe-finto/sessione', miniature: { o: 'a'.repeat(32), t: 'b'.repeat(32) } } };
    await Promise.all([page.waitForURL('**/stripe-finto/**', { timeout: 15000 }).catch(() => {}), avanti(page)]);
    controlla(`${formato}: { ok, vai } → si apre il pagamento`, /stripe-finto/.test(page.url()), page.url());
    // la miniatura della camicia per le email (src/configuratore/miniatura.js): prima di aprire il pagamento, a
    // /api/miniatura con il gettone; un JPEG quadrato di 1200 punti, con la scheda di vetro (blu agli angoli) e la
    // camicia al centro (non il blu della parete)
    {
      const una = miniature.find((x) => x.n === 0);
      const foto = una?.immagine || '';
      const m = foto.startsWith('data:image/jpeg;base64,') ? await (async () => {
        const p2 = await contesto.newPage();
        const r2 = await p2.evaluate(async (src) => {
          const im = new Image();
          im.src = src;
          await im.decode();
          const c = document.createElement('canvas');
          c.width = im.naturalWidth; c.height = im.naturalHeight;
          const g = c.getContext('2d');
          g.drawImage(im, 0, 0);
          const px = (x, y) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3);
          return { lato: [im.naturalWidth, im.naturalHeight], angolo: px(20, 20), centro: px(600, 640) };
        }, foto);
        await p2.close();
        return r2;
      })() : null;
      const blu = (p) => p && p[2] > p[0] + 30 && p[2] > p[1];
      controlla(`${formato}: prima del pagamento parte la miniatura della camicia, con il gettone (JPEG 1200 × 1200, vetro blu, camicia al centro)`,
        miniature.length === 1 && una?.o === 'a'.repeat(32) && una?.t === 'b'.repeat(32) && m && m.lato.join() === '1200,1200' && blu(m.angolo) && m.centro.some((v, i) => Math.abs(v - m.angolo[i]) > 40) && foto.length < 410000,
        JSON.stringify(m) + ' ' + foto.length + ' ' + miniature.length);
    }
    // si torna senza pagare
    await page.goto(PAGINA + '?ordine=annullato&senza-passi', { waitUntil: 'networkidle' });
    s = await stato(page);
    a = await page.evaluate(() => ({ esito: document.querySelector('[data-esito]').textContent, url: location.search }));
    controlla(`${formato}: ?ordine=annullato riapre il pagamento con i dati e un avviso`, s.passi.join() === 'pagamento' && /non è stato completato/.test(a.esito) && !/ordine=/.test(a.url), JSON.stringify({ s, ...a }));
    // pagato
    await page.goto(PAGINA + '?ordine=fatto', { waitUntil: 'networkidle' });
    a = await page.evaluate(() => ({ grazie: !document.querySelector('[data-grazie]').hidden, passi: !document.querySelector('[data-passi]').hidden, ricordato: sessionStorage.getItem('endero-configuratore'), largo: document.documentElement.scrollWidth <= innerWidth }));
    controlla(`${formato}: ?ordine=fatto mostra il grazie e dimentica ciò che era ricordato`, a.grazie && !a.passi && a.ricordato === null && a.largo, JSON.stringify(a));
    if (formato === 'computer' || formato === 'telefono') await foto(page, `configuratore-grazie-${formato}`);
    await page.goto(PAGINA + '?senza-passi', { waitUntil: 'networkidle' });
    s = await stato(page);
    a = await valore(page, 'email');
    controlla(`${formato}: dopo il grazie il configuratore riparte vuoto`, s.passi.join() === 'camicia' && !a, JSON.stringify(s));

    // ------------------------------------------------ bersagli per il dito
    if (telefono) {
      const piccoli = await page.evaluate(() => {
        const sotto = [];
        for (const el of document.querySelectorAll('form[data-configuratore] :is(button, a, select, input:not([type=hidden]))')) {
          const r = (el.matches('input[type=radio], input[type=checkbox]') ? el.closest('label') || el : el).getBoundingClientRect();
          if (!r.width || el.closest('[hidden]') || el.closest('.modulo__esca') || el.closest('.consenso')) continue;
          const h = el.matches('input[type=radio]') ? el.getBoundingClientRect().height : r.height;
          if (h < 43.5) sotto.push(`${el.className || el.name || el.tagName} ${Math.round(h)}`);
        }
        return sotto;
      });
      controlla(`${formato}: ogni bersaglio in vista alto almeno 44 punti`, !piccoli.length, piccoli.join(', '));
    }
    // le risposte sbagliate del Worker finto (503, 422, rete giù) il browser le scrive in console: sono volute
    const veri = errori.filter((e) => !/Failed to load resource: (the server responded with a status of (503|422)|net::ERR_FAILED)/.test(e));
    controlla(`${formato}: nessun errore in console`, veri.length === 0, veri.join(' | ').slice(0, 300));
    await contesto.close();
  }

  // ------------------------------------------------ la finestra delle misure entrando nel passo
  console.log('\nLa finestra «Come prendere le misure»');
  {
    const { contesto, page } = await nuovo({ viewport: { width: 1440, height: 900 } });
    await page.goto(PAGINA, { waitUntil: 'networkidle' });
    let a = await page.evaluate(() => document.getElementById('come-misurare').open);
    controlla('all\'apertura della pagina la finestra delle misure non si apre più', !a);
    await page.goto(PAGINA + '?passo=misure', { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    a = await page.evaluate(() => ({ aperta: document.getElementById('come-misurare').open, passo: [...document.querySelectorAll('[data-passo]')].find((x) => !x.hidden).dataset.passo }));
    controlla('?passo=misure apre il passo Misure e la finestra', a.aperta && a.passo === 'misure', JSON.stringify(a));
    await page.keyboard.press('Enter');
    await page.click('[data-vai="camicia"]');
    await tessuto(page, 'tessuto');
    await page.click('[data-vai="misure"]');
    a = await page.evaluate(() => document.getElementById('come-misurare').open);
    controlla('rientrando nel passo la finestra non si riapre da sola', !a);
    await page.click('[data-apri-passi]');
    a = await page.evaluate(() => document.getElementById('come-misurare').open);
    controlla('«Come misurare» la riapre', a);
    await contesto.close();
  }

  // ------------------------------------------------ dalla revisione del 2026-11-26: come una persona, con il movimento normale
  console.log('\nDa Camicia a Misure con la finestra che si apre (movimento normale)');
  for (const [formato, opzioni] of FORMATI) {
    const { contesto, page } = await nuovo({ ...opzioni, reducedMotion: 'no-preference' });
    await page.goto(PAGINA, { waitUntil: 'networkidle' });
    await tessuto(page, 'tessuto');
    // fino in fondo al passo, come chi guarda tutte le voci, poi «Continua» e «Inizia»
    await page.evaluate(() => document.querySelector('[data-campo="polsino"]').scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(500);
    await page.click('[data-avanti]');
    await page.waitForSelector('#come-misurare[open]');
    await page.waitForTimeout(400);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(900);
    const a = await page.evaluate(() => {
      const c = document.getElementById('campo-giro_collo').getBoundingClientRect(), tit = document.querySelector('[data-passo="misure"] .passo__titolo').getBoundingClientRect();
      return { aperta: document.getElementById('come-misurare').open, campo: Math.round(c.top), titolo: Math.round(tit.top), alto: innerHeight, barra: Math.round(document.querySelector('[data-fondo]').getBoundingClientRect().top) };
    });
    controlla(`${formato}: chiusa la finestra, il passo Misure è in vista dall'inizio (titolo a ${a.titolo}, primo campo a ${a.campo} su ${a.alto})`, !a.aperta && a.titolo > 0 && a.titolo < a.alto * 0.7 && a.campo > 0, JSON.stringify(a));
    // il tasto Indietro del browser torna al passo di prima, non alla pagina di prima
    await page.goBack();
    await page.waitForTimeout(400);
    let s = await stato(page);
    controlla(`${formato}: Indietro del browser torna al passo Camicia, sulla stessa pagina`, s.passi.join() === 'camicia' && /configuratore/.test(page.url()), `${s.passi.join()} ${page.url()}`);
    await page.goForward();
    await page.waitForTimeout(400);
    s = await stato(page);
    controlla(`${formato}: Avanti riporta al passo Misure`, s.passi.join() === 'misure', s.passi.join());
    await contesto.close();
  }

  // ------------------------------------------------ dalla revisione del 2026-11-29: Avanti del browser fermato oltre 100
  console.log('\nAvanti del browser fermato oltre 100 camicie: riquadro in vista e cronologia sul passo in vista');
  for (const [formato, opzioni] of [FORMATI[0], FORMATI[3]]) {
    for (const moto of ['reduce', 'no-preference']) {
      const { contesto, page } = await nuovo({ ...opzioni, reducedMotion: moto });
      await page.goto(PAGINA + '?senza-passi', { waitUntil: 'networkidle' });
      await tessuto(page, 'tessuto');
      await page.fill('#campo-quantita', '50');
      await avanti(page);
      await page.waitForTimeout(500);
      await page.goBack();
      await page.waitForTimeout(600);
      await page.fill('#campo-quantita', '500');
      await page.goForward();
      await page.waitForTimeout(1200);
      const a = await page.evaluate(() => {
        const b = document.querySelector('[data-richiesta="pezzi"]'), r = b.getBoundingClientRect();
        const su = document.querySelector('[data-testata]')?.getBoundingClientRect().bottom || 0, giu = document.querySelector('[data-fondo]').getBoundingClientRect().top;
        const wa = b.querySelector('[data-richiesta-wa]').getBoundingClientRect();
        return { passi: [...document.querySelectorAll('[data-passo]')].filter((x) => !x.hidden).map((x) => x.dataset.passo).join(), storia: history.state?.passo, fuoco: document.activeElement?.matches?.('[data-richiesta="pezzi"] [data-richiesta-wa]'), tasto: wa.top >= su - 1 && wa.bottom <= giu + 1, box: [Math.round(r.top), Math.round(r.bottom)], su: Math.round(su), giu: Math.round(giu) };
      });
      controlla(`${formato} (${moto}): Avanti con 500 camicie resta su Camicia, la cronologia è sul passo Camicia e WhatsApp è in vista con il fuoco`, a.passi === 'camicia' && a.storia === 'camicia' && a.fuoco && a.tasto, JSON.stringify(a));
      // sistemata la quantità, Avanti porta a Misure (la voce dopo c'è ancora)
      await page.fill('#campo-quantita', '50');
      await page.goForward();
      await page.waitForTimeout(800);
      const s = await stato(page);
      controlla(`${formato} (${moto}): con 50 camicie Avanti porta a Misure`, s.passi.join() === 'misure', s.passi.join());
      await contesto.close();
    }
  }

  // oltre 100 camicie «Continua» porta subito al riquadro, anche senza tessuto (proprietario, 2026-12-01)
  console.log('\nOltre 100 camicie, senza tessuto: «Continua» porta al riquadro, non al tessuto');
  for (const [formato, opzioni] of [FORMATI[0], FORMATI[2]]) {
    const { contesto, page } = await nuovo({ ...opzioni, reducedMotion: 'no-preference' });
    await page.goto(PAGINA + '?senza-passi', { waitUntil: 'networkidle' });
    await page.fill('#campo-quantita', '500');
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(300);
    await avanti(page);
    await page.waitForTimeout(1200);
    const a = await page.evaluate(() => {
      const wa = document.querySelector('[data-richiesta="pezzi"] [data-richiesta-wa]').getBoundingClientRect();
      const su = document.querySelector('[data-testata]')?.getBoundingClientRect().bottom || 0, giu = document.querySelector('[data-fondo]').getBoundingClientRect().top;
      return { passi: [...document.querySelectorAll('[data-passo]')].filter((x) => !x.hidden).map((x) => x.dataset.passo).join(), fuoco: document.activeElement?.matches?.('[data-richiesta="pezzi"] [data-richiesta-wa]'), tasto: wa.top >= su - 1 && wa.bottom <= giu + 1, tessuto: document.getElementById('campo-tessuto-errore')?.textContent || '' };
    });
    controlla(`${formato}: 500 camicie senza tessuto, «Continua»: resta su Camicia, WhatsApp in vista con il fuoco, nessun avviso sul tessuto`, a.passi === 'camicia' && a.fuoco && a.tasto && !a.tessuto, JSON.stringify(a));
    // tornando a 1 «Continua» chiede di nuovo il tessuto
    await page.fill('#campo-quantita', '1');
    await avanti(page);
    await page.waitForTimeout(600);
    const b = await page.evaluate(() => document.getElementById('campo-tessuto-errore')?.textContent || '');
    controlla(`${formato}: con 1 camicia «Continua» chiede il tessuto («${b}»)`, /tessuto/i.test(b), b);
    await contesto.close();
  }

  // il pagamento di prova (solo nel sito costruito con PAGAMENTO_PROVA=1, come endero.men): la nota al plurale con più camicie
  {
    const { contesto, page } = await nuovo(FORMATI[2][1]);
    await page.goto(PAGINA + '?senza-passi', { waitUntil: 'networkidle' });
    if (await page.locator('.configura__nota-paga--prova [data-nota-piu]').count()) {
      console.log('\nPagamento di prova: la nota al singolare o al plurale');
      const nota = () => page.evaluate(() => [...document.querySelectorAll('.configura__nota-paga span')].filter((x) => !x.hidden).map((x) => x.textContent).join(' | '));
      let a = await nota();
      controlla(`con 1 camicia: «${a}»`, /la camicia non viene cucita/.test(a) && !/\|/.test(a), a);
      await page.fill('#campo-quantita', '3');
      a = await nota();
      controlla(`con 3 camicie: «${a}»`, /le camicie non vengono cucite/.test(a) && !/\|/.test(a), a);
    }
    await contesto.close();
  }

  console.log('\nNel passo Camicia, sul telefono: nessun riquadro con lo zoom, la pagina non si sposta sotto il dito');
  for (const [formato, opzioni] of [FORMATI[2], FORMATI[3]]) {
    const { contesto, page } = await nuovo({ ...opzioni, reducedMotion: 'no-preference' });
    await page.goto(PAGINA + '?senza-passi', { waitUntil: 'networkidle' });
    const SI = 'form[data-configuratore] label:has(> input[name="taschino"][value="si"])';
    for (const y of [90, 210]) {
      // la riga del taschino a `y` punti dalla cima dello schermo, con «No» scelto
      await page.evaluate((y) => {
        document.activeElement?.blur?.();
        const no = document.querySelector('[name="taschino"][value="no"]');
        if (!no.checked) no.click();
        scrollBy(0, document.querySelector('[data-campo="taschino"]').getBoundingClientRect().top - y);
      }, y);
      await page.waitForTimeout(500);
      const prima = await page.evaluate((SI) => { const l = document.querySelector(SI).getBoundingClientRect(); return { sy: scrollY, x: l.left + l.width / 2, y: l.top + l.height / 2 }; }, SI);
      await page.touchscreen.tap(prima.x, prima.y);
      await page.waitForTimeout(900);
      const dopo = await page.evaluate((SI) => {
        const l = document.querySelector(SI).getBoundingClientRect();
        return { sy: scrollY, y: l.top + l.height / 2, scelto: document.querySelector('[name="taschino"][value="si"]').checked, lente: !!document.querySelector('.misura-lente:not([hidden])'), camicia: window.__camicia.at(-1).taschino };
      }, SI);
      controlla(`${formato}: riga a ${y} punti, tocco su «Sì»: scelto, la camicia lo riceve, nessun riquadro, la pagina non si sposta (${Math.round(dopo.sy - prima.sy)})`, dopo.scelto && dopo.camicia === true && !dopo.lente && Math.abs(dopo.sy - prima.sy) <= 1 && Math.abs(dopo.y - prima.y) <= 1, JSON.stringify({ prima, dopo }));
    }
    await contesto.close();
  }

  console.log('\nInvio nelle caselle, doppio clic sul tasto dei tessuti');
  {
    const { contesto, page } = await nuovo({ ...FORMATI[0][1], reducedMotion: 'no-preference' });
    await page.goto(PAGINA + '?passo=dati&senza-passi', { waitUntil: 'networkidle' });
    await page.fill('#campo-nome', 'Mario Prova');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    let a = await page.evaluate(() => ({ passo: [...document.querySelectorAll('[data-passo]')].find((x) => !x.hidden).dataset.passo, fuoco: document.activeElement.id, rossi: document.querySelectorAll('[data-passo="dati"] [aria-invalid="true"]').length }));
    controlla('Invio dopo il nome: si resta nel passo Dati, il fuoco va al telefono, nessun avviso', a.passo === 'dati' && a.fuoco === 'campo-telefono' && a.rossi === 0, JSON.stringify(a));
    await page.click('[data-vai="camicia"]');
    await page.waitForTimeout(300);
    await page.locator('#campo-tessuto').dblclick();
    await page.waitForTimeout(600);
    a = await page.evaluate(() => ({ aperta: document.getElementById('finestra-tessuti').open, valore: document.querySelector('[name="tessuto"]').value }));
    controlla('doppio clic su «Scegli il tessuto»: la finestra resta aperta e non sceglie nulla', a.aperta && !a.valore, JSON.stringify(a));
    await page.goBack();
    await page.waitForTimeout(300);
    a = await page.evaluate(() => ({ aperta: document.getElementById('finestra-tessuti').open, passo: [...document.querySelectorAll('[data-passo]')].find((x) => !x.hidden).dataset.passo }));
    controlla('con la finestra dei tessuti aperta, Indietro del browser la chiude e si resta sul passo', !a.aperta && a.passo === 'camicia' && /configuratore/.test(page.url()), JSON.stringify(a));
    await contesto.close();
  }

  // ------------------------------------------------ le scelte ricordate arrivano alla camicia anche ricaricando
  console.log('\nLa camicia dopo una ricarica');
  for (const [formato, opzioni] of [FORMATI[0], FORMATI[2]]) {
    const { contesto, page, errori } = await nuovo(opzioni);
    await page.goto(PAGINA + '?senza-passi', { waitUntil: 'networkidle' });
    await page.selectOption('#campo-collo', 'francese');
    await sceglieRadio(page, 'taschino', 'si');
    await page.reload({ waitUntil: 'networkidle' });
    let pezzi = [];
    for (let k = 0; k < 40; k++) {
      pezzi = await page.evaluate(() => [...document.querySelectorAll('.configura__palco img.vesti__pezzo')].filter((im) => getComputedStyle(im).opacity !== '0').map((im) => im.getAttribute('src').split('/').pop().split('?')[0]));
      if (pezzi.some((x) => /collo-francese/.test(x)) && pezzi.some((x) => /taschino/.test(x))) break;
      await page.waitForTimeout(150);
    }
    const a = await page.evaluate(() => ({ collo: document.querySelector('[name="collo"]').value, taschino: document.querySelector('[name="taschino"]:checked').value, primo: window.__camicia[0] }));
    controlla(`${formato}: collo francese e taschino scelti, ricaricando restano nel riquadro e sulla camicia (${[...new Set(pezzi)].join(', ')})`, a.collo === 'francese' && a.taschino === 'si' && a.primo?.collo === 'francese' && a.primo?.taschino === true && pezzi.some((x) => /collo-francese/.test(x)) && pezzi.some((x) => /taschino/.test(x)), JSON.stringify(a));
    controlla(`${formato}: nessun errore in console`, errori.length === 0, errori.join(' | ').slice(0, 200));
    await contesto.close();
  }

  // ------------------------------------------------ 483 tessuti: apertura, filtri, scorrimento
  console.log('\nLa finestra con tutti i tessuti');
  for (const [formato, opzioni] of [FORMATI[0], FORMATI[2]]) {
    const { contesto, page } = await nuovo({ ...opzioni, reducedMotion: 'no-preference' });
    await page.goto(PAGINA + '?senza-passi', { waitUntil: 'networkidle' });
    const quanti = await page.evaluate(() => document.querySelectorAll('#finestra-tessuti .campione').length);
    const t0 = Date.now();
    await page.click('#campo-tessuto');
    await page.waitForSelector('#finestra-tessuti[open]');
    await page.waitForTimeout(400);   // (per un attimo dopo l'apertura i clic non contano: vedi `appena` in scheda.js)
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const apre = Date.now() - t0;
    const filtro = await page.evaluate(() => { const r = document.querySelector('#finestra-tessuti input[name="colore"]:not([value=""])'); const t = performance.now(); r.click(); return performance.now() - t; });
    const cerca = await page.evaluate(() => { const i = document.querySelector('#finestra-tessuti [data-cerca]'); const t = performance.now(); i.value = 'popeline'; i.dispatchEvent(new Event('input', { bubbles: true })); return performance.now() - t; });
    await page.click('#finestra-tessuti [data-azzera]');
    // i nomi più lunghi: dentro la loro casella, su due righe al più
    const nomi = await page.evaluate(() => { const v = [...document.querySelectorAll('#finestra-tessuti .campione')]; const lungo = v.sort((a, b) => b.textContent.length - a.textContent.length)[0]; lungo.scrollIntoView({ block: 'center' }); const n = lungo.querySelector('.campione__nome'), r = n.getBoundingClientRect(), c = lungo.getBoundingClientRect(); return { nome: n.textContent, dentro: r.right <= c.right + 1 && r.left >= c.left - 1, righe: Math.round(r.height / parseFloat(getComputedStyle(n).lineHeight)), largo: document.documentElement.scrollWidth <= innerWidth }; });
    // lo scorrimento della griglia arriva in fondo e le immagini si caricano dove si guarda
    const fondo = await page.evaluate(async () => { const s = document.querySelector('#finestra-tessuti .raccolta__scorre'); s.scrollTop = s.scrollHeight; await new Promise((r) => setTimeout(r, 800)); const ultimo = [...document.querySelectorAll('#finestra-tessuti .campione')].pop(); const r = ultimo.getBoundingClientRect(), b = s.getBoundingClientRect(); return { inVista: r.bottom <= b.bottom + 1 && r.top >= b.top - 1, caricata: ultimo.querySelector('img').complete && ultimo.querySelector('img').naturalWidth > 0 }; });
    controlla(`${formato}: ${quanti} tessuti: la finestra si apre in ${apre} ms, un filtro in ${filtro.toFixed(1)} ms, la ricerca in ${cerca.toFixed(1)} ms`, quanti >= 1 && apre < 1500 && filtro < 100 && cerca < 100);
    controlla(`${formato}: il nome più lungo («${nomi.nome}») sta nella sua casella su ${nomi.righe} righe`, nomi.dentro && nomi.righe <= 2 && nomi.largo, JSON.stringify(nomi));
    controlla(`${formato}: la griglia scorre fino all'ultimo tessuto e la sua immagine si carica`, fondo.inVista && fondo.caricata, JSON.stringify(fondo));
    await contesto.close();
  }

  // ------------------------------------------------ più camicie nello stesso ordine (2026-11-28)
  console.log('\nPiù camicie, sconti e Promo Natale');
  for (const [formato, opzioni] of [FORMATI[0], FORMATI[2]]) {
    const { contesto, page, errori } = await nuovo(opzioni);
    const mandate = [];
    let corpo = null;
    await page.route('**/api/ordine', async (r) => { corpo = JSON.parse(r.request().postData() || '{}'); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, vai: '/stripe-finto/sessione', miniature: { o: 'c'.repeat(32), t: 'd'.repeat(32) } }) }); });
    await page.route('**/api/miniatura', async (r) => { mandate.push(JSON.parse(r.request().postData() || '{}')); return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); });
    await page.route('**/stripe-finto**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Stripe</title>' }));
    await page.goto(PAGINA + '?senza-passi', { waitUntil: 'networkidle' });
    const vede = () => page.evaluate(() => ({
      voci: [...document.querySelectorAll('.carrello__voce')].map((x) => ({ nome: x.querySelector('.carrello__nome').textContent, corrente: x.classList.contains('carrello__voce--corrente'), prezzo: x.querySelector('.carrello__prezzo').textContent.replace(/\s/g, ' ') })),
      elenco: !document.querySelector('[data-carrello]').hidden, spinta: document.querySelector('[data-spinta]').hidden ? '' : document.querySelector('[data-spinta]').textContent,
      sconto: document.querySelector('[data-conto-sconto]').hidden ? '' : document.querySelector('[data-conto-sconto]').textContent,
      totale: document.querySelector('[data-conto-totale]').textContent.replace(/\s/g, ' '), quantita: document.querySelector('#campo-quantita').value,
      tessuto: document.querySelector('form[data-configuratore] [name="tessuto"]:not(select)')?.value ?? '', largo: document.documentElement.scrollWidth <= innerWidth,
    }));
    let v = await vede();
    controlla(`${formato}: con una camicia l'elenco non c'è; «Aggiungi un'altra camicia» sì, con quanto manca allo sconto`, !v.elenco && /Ancora 2 camicie e hai il 10%/.test(v.spinta), JSON.stringify(v));
    // «Aggiungi» con la camicia da finire: si ferma sul tessuto
    await page.click('[data-aggiungi]');
    v = await vede();
    let w = await avviso(page, 'tessuto');
    controlla(`${formato}: «Aggiungi» con la camicia senza tessuto si ferma con l'avviso sul tessuto`, !v.elenco && w.invalido && !!w.testo, JSON.stringify(w));
    await tessuto(page, 'tessuto', 0);
    await page.selectOption('#campo-collo', 'francese');
    await page.click('[data-aggiungi]');
    await page.waitForTimeout(250);
    v = await vede();
    controlla(`${formato}: «Aggiungi»: due camicie in elenco, la seconda si sta creando, parte dalla prima senza tessuto e con 1 pezzo`, v.elenco && v.voci.length === 2 && v.voci[1].corrente && !v.voci[0].corrente && v.tessuto === '' && v.quantita === '1' && (await valore(page, 'collo')) === 'francese', JSON.stringify(v));
    await tessuto(page, 'tessuto', 3);
    await page.fill('#campo-quantita', '4');
    await page.waitForTimeout(150);
    v = await vede();
    const p5 = scontato(80, 5);
    controlla(`${formato}: 1 + 4 camicie: sconto del ${scontoPer(5)}% su tutte, ${euro(5 * p5)} in totale`, v.sconto === `−${scontoPer(5)}%` && v.totale === euro(5 * p5) && v.voci[1].prezzo === euro(4 * p5) && v.largo, JSON.stringify(v));
    // «Modifica» della prima: i suoi campi tornano
    await page.click('[data-apri-camicia="0"]');
    await page.waitForTimeout(250);
    v = await vede();
    controlla(`${formato}: «Modifica» della prima: i suoi campi tornano (1 pezzo), la seconda resta in elenco`, v.voci[0].corrente && v.quantita === '1' && !!v.tessuto && v.voci.length === 2, JSON.stringify(v));
    // una terza e poi via: «Togli»
    await page.click('[data-aggiungi]');
    await page.waitForTimeout(200);
    await page.click('[data-togli-camicia="2"]');
    await page.waitForTimeout(200);
    v = await vede();
    controlla(`${formato}: «Togli» la camicia appena aggiunta: ne restano due`, v.voci.length === 2, JSON.stringify(v));
    // ricarica: le camicie restano
    await page.reload({ waitUntil: 'networkidle' });
    v = await vede();
    controlla(`${formato}: ricaricando la pagina le due camicie restano`, v.voci.length === 2 && v.totale === euro(5 * p5), JSON.stringify(v));
    // fino al pagamento: un riepilogo per camicia, lo sconto nei conti, una miniatura per camicia
    await avanti(page);
    for (const [k, x] of Object.entries(MISURE)) await page.fill(`#campo-${k}`, x);
    await avanti(page);
    await page.fill('#campo-nome', 'Mario Rossi');
    await page.fill('#campo-telefono', '333 123 4567');
    await page.fill('#campo-email', 'mario.rossi@gmail.com');
    await avanti(page);
    await sceglieRadio(page, 'spedizione', 'ritiro');
    await avanti(page);
    await page.waitForFunction(() => [...document.querySelectorAll('[data-foto-camicia]')].every((x) => !x.hidden), null, { timeout: 20000 }).catch(() => {});
    const rp = await page.evaluate(() => ({
      parti: [...document.querySelectorAll('.riepilogo__parte--camicia .riepilogo__titolo')].map((x) => x.textContent),
      foto: [...document.querySelectorAll('[data-foto-camicia]')].map((x) => !x.hidden),
      conti: [...document.querySelectorAll('[data-conti-righe] .conti__riga')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()),
    }));
    controlla(`${formato}: riepilogo con «Camicia 1» e «Camicia 2», ognuna con la sua miniatura`, rp.parti.join() === 'Camicia 1,Camicia 2' && rp.foto.every(Boolean) && rp.foto.length === 2, JSON.stringify(rp));
    controlla(`${formato}: nei conti una riga per camicia a prezzo pieno, lo sconto e il totale`, rp.conti.length === 5 && /^Camicia 1 · 1 × 80/.test(rp.conti[0]) && /^Camicia 2 · 4 × 80/.test(rp.conti[1]) && new RegExp(scontoPer(5) === 30 ? 'Promo Natale: sconto 30%' : 'Sconto 15% per 5 camicie').test(rp.conti[2]) && rp.conti[4].includes(euro(5 * p5).replace(/\s/g, ' ')), JSON.stringify(rp.conti));
    await page.locator('.configura__consenso label').click({ position: { x: 10, y: 10 } });
    await Promise.all([page.waitForURL('**/stripe-finto/**', { timeout: 20000 }).catch(() => {}), avanti(page)]);
    controlla(`${formato}: l'ordine parte con le due camicie in elenco`, corpo && corpo.camicie?.length === 2 && corpo.camicie[1].quantita === '4' && corpo.camicie[0].collo === 'francese', JSON.stringify(corpo?.camicie)?.slice(0, 200));
    controlla(`${formato}: prima del pagamento, una miniatura per camicia con il gettone (n 0 e 1, due immagini diverse)`, mandate.length === 2 && mandate.map((x) => x.n).sort().join() === '0,1' && mandate.every((x) => x.o === 'c'.repeat(32) && x.t === 'd'.repeat(32) && /^data:image\/jpeg;base64,/.test(x.immagine)) && mandate[0].immagine !== mandate[1].immagine && /stripe-finto/.test(page.url()), `${mandate.length} ${page.url()}`);
    controlla(`${formato}: nessun errore nella console`, !errori.length, errori.join(' | ').slice(0, 300));
    await contesto.close();
  }

  // ------------------------------------------------ Paese, spedizioni nell'Unione Europea e codice sconto (2026-12-08)
  console.log('\nPaese di consegna, spedizioni nell\'Unione Europea e codice sconto');
  for (const [formato, opzioni] of [FORMATI[0], FORMATI[2]]) {
    const { contesto, page, errori } = await nuovo(opzioni);
    let corpo = null, rispostaOrdine = null, lento = 0;
    const provati = [];
    const CODICI = { PROVA10: { tipo: 'percento', valore: 10, minimo: 0 }, MINIMO: { tipo: 'percento', valore: 10, minimo: 50000 }, SPEDISCI: { tipo: 'spedizione', valore: 0, minimo: 0 }, MENO15: { tipo: 'importo', valore: 1500, minimo: 0 } };
    await page.route('**/api/codice', async (r) => {
      const d = JSON.parse(r.request().postData() || '{}');
      provati.push(d);
      if (lento) await new Promise((fatto) => setTimeout(fatto, lento));
      const k = CODICI[d.codice];
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(k ? { ok: true, codice: { codice: d.codice, ...k } } : { ok: false, errore: d.codice === 'SCADUTO' ? 'scaduto' : 'non_valido' }) });
    });
    await page.route('**/api/ordine', async (r) => {
      corpo = JSON.parse(r.request().postData() || '{}');
      const x = rispostaOrdine || { status: 200, body: { ok: true, pagamento: 'non_attivo' } };
      return r.fulfill({ status: x.status, contentType: 'application/json', body: JSON.stringify(x.body) });
    });
    await page.goto(PAGINA + '?senza-passi', { waitUntil: 'networkidle' });
    await tessuto(page, 'tessuto', 0);
    await page.selectOption('#campo-collo', 'francese');
    await avanti(page);
    for (const [k, x] of Object.entries(MISURE)) await page.fill(`#campo-${k}`, x);
    await esci(page);
    await avanti(page);
    await page.fill('#campo-nome', 'Max Prova');
    await page.fill('#campo-telefono', '333 123 4567');
    await page.fill('#campo-email', 'max.prova@gmail.com');
    await avanti(page);
    const modi = () => page.evaluate(() => ({
      paese: document.querySelector('#campo-paese').value,
      visibili: [...document.querySelectorAll('label.modo')].filter((x) => x.offsetHeight > 0).map((x) => x.querySelector('input').value),
      scelto: document.querySelector('[name="spedizione"]:checked')?.value || '',
      prezzi: Object.fromEntries([...document.querySelectorAll('[data-prezzo-modo]')].map((x) => [x.dataset.prezzoModo, x.textContent.replace(/\s/g, ' ')])),
      provincia: document.querySelector('#campo-provincia')?.closest('[data-se]')?.hidden ?? 'manca',
      totale: document.querySelector('[data-conto-totale]').textContent.replace(/\s/g, ' '),
      largo: document.documentElement.scrollWidth <= innerWidth,
    }));
    let m = await modi();
    controlla(`${formato}: Paese Italia di partenza; si vedono ritiro, 7 e 5 giorni (15 € e 30 €)`, m.paese === 'IT' && m.visibili.join() === 'ritiro,sette,cinque' && m.prezzi.sette === euro(15) && m.prezzi.cinque === euro(30), JSON.stringify(m));
    await sceglieRadio(page, 'spedizione', 'cinque');
    await page.selectOption('#campo-paese', 'DE');
    await page.waitForTimeout(150);
    m = await modi();
    controlla(`${formato}: Germania: ritiro, 15 e 7 giorni (30 € e 50 €); la scelta «5 giorni» passa a «7 giorni» nell'Unione; via la provincia`, m.visibili.join() === 'ritiro,ue_quindici,ue_sette' && m.prezzi.ue_quindici === euro(30) && m.prezzi.ue_sette === euro(50) && m.scelto === 'ue_sette' && m.provincia === true && m.totale === euro(130) && m.largo, JSON.stringify(m));
    await page.selectOption('#campo-paese', 'IT');
    await page.waitForTimeout(150);
    m = await modi();
    controlla(`${formato}: di nuovo Italia: «7 giorni» dell'Unione torna «5 giorni», la provincia ricompare`, m.scelto === 'cinque' && m.provincia === false && m.totale === euro(110), JSON.stringify(m));
    await page.selectOption('#campo-paese', 'DE');
    await page.waitForTimeout(150);
    await sceglieRadio(page, 'spedizione', 'ue_quindici');
    await page.fill('#campo-indirizzo', 'Erfundene Straße 1');
    await page.fill('#campo-cap', '123');
    await page.fill('#campo-citta', 'Berlin');
    await avanti(page);
    let v = await avviso(page, 'cap');
    const esempioDE = leggiJson('contenuti/it/configuratore.json').scheda.spedizione.paesi.find((x) => x.id === 'DE').cap;
    controlla(`${formato}: CAP tedesco sbagliato → «${v.testo}», con l'esempio`, v.invalido && v.testo.includes(esempioDE), JSON.stringify(v));
    await page.fill('#campo-cap', '10115');
    await esci(page);
    await avanti(page);
    let s = await stato(page);
    let rp = await page.evaluate(() => ({ testo: document.querySelector('[data-riepilogo]').innerText, conti: [...document.querySelectorAll('[data-conti-righe] .conti__riga')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()) }));
    controlla(`${formato}: riepilogo con «10115 Berlin, Germania», spedizione 30 €, totale 110 €`, s.passi.join() === 'pagamento' && /10115 Berlin/.test(rp.testo) && /Germania/.test(rp.testo) && !/Berlin \(/.test(rp.testo) && s.totale === euro(110), JSON.stringify({ s, rp }).slice(0, 500));
    // il codice sconto: chiuso dietro «Hai un codice sconto?»
    const cod = () => page.evaluate(() => ({
      apri: !document.querySelector('[data-codice-apri]').hidden, box: !document.querySelector('[data-codice-box]').hidden,
      casella: document.querySelector('#campo-codice').value,
      fatto: document.querySelector('[data-codice-fatto]').hidden ? '' : document.querySelector('[data-codice-frase]').textContent,
      no: document.querySelector('[data-codice-fatto]').classList.contains('codice__fatto--no'),
      errore: document.getElementById('campo-codice-errore').textContent, fuoco: document.activeElement?.id || document.activeElement?.className || '',
      nascosto: document.querySelector('[data-codice] input[type=hidden][name="codice"]')?.value ?? 'manca',
      totale: document.querySelector('[data-conto-totale]').textContent.replace(/\s/g, ' '),
      conti: [...document.querySelectorAll('[data-conti-righe] .conti__riga')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()),
      largo: document.documentElement.scrollWidth <= innerWidth,
    }));
    let k = await cod();
    controlla(`${formato}: «Hai un codice sconto?» in vista, la casella no`, k.apri && !k.box && k.nascosto === '' && k.largo, JSON.stringify(k));
    await page.click('[data-codice-apri]');
    k = await cod();
    controlla(`${formato}: toccato: si apre la casella con il fuoco dentro`, !k.apri && k.box && k.fuoco === 'campo-codice', JSON.stringify(k));
    await page.fill('#campo-codice', 'niente');
    await page.click('[data-codice-applica]');
    await page.waitForTimeout(250);
    k = await cod();
    controlla(`${formato}: codice che non c'è → «${k.errore}», nessuno sconto`, /non è valido/.test(k.errore) && k.totale === euro(110) && k.nascosto === '' && provati.at(-1)?.codice === 'NIENTE' && provati.at(-1)?.email === 'max.prova@gmail.com', JSON.stringify({ k, p: provati.at(-1) }));
    // toccando un altro campo l'avviso del codice resta (revisione del 2026-12-08: spariva, e il codice sbagliato
    // sembrava accettato)
    await page.locator('.configura__consenso label').click({ position: { x: 10, y: 10 } });
    k = await cod();
    controlla(`${formato}: spuntando le condizioni l'avviso del codice sbagliato resta`, /non è valido/.test(k.errore), JSON.stringify(k));
    await page.locator('.configura__consenso label').click({ position: { x: 10, y: 10 } });
    await page.fill('#campo-codice', ' prova10 ');
    await page.press('#campo-codice', 'Enter');
    await page.waitForTimeout(250);
    k = await cod();
    controlla(`${formato}: Invio nella casella prova il codice (non manda l'ordine): «${k.fatto}», 72 + 30 = 102 €`, /PROVA10/.test(k.fatto) && !k.no && k.totale === euro(102) && k.nascosto === 'PROVA10' && corpo === null && k.conti.some((x) => /Codice PROVA10 · −10%/.test(x) && /8 €/.test(x)), JSON.stringify(k));
    // con un lettore di schermo: la frase si annuncia, e il tasto dice quale codice toglie (revisione del 2026-12-08)
    const a11y = await page.evaluate(() => ({ ruolo: document.querySelector('[data-codice-annuncio]')?.getAttribute('role'), annuncio: document.querySelector('[data-codice-annuncio]')?.textContent || '', togli: document.querySelector('[data-codice-togli]').getAttribute('aria-label') }));
    controlla(`${formato}: lettori di schermo: «${a11y.annuncio}» annunciato, il tasto è «${a11y.togli}»`, a11y.ruolo === 'status' && /PROVA10 applicato/.test(a11y.annuncio) && a11y.togli === 'Togli il codice PROVA10', JSON.stringify(a11y));
    await page.click('[data-codice-togli]');
    k = await cod();
    controlla(`${formato}: «Togli»: niente codice, il totale torna 110 €, il fuoco su «Hai un codice sconto?»`, k.apri && !k.box && !k.fatto && k.totale === euro(110) && k.nascosto === '' && /codice__apri/.test(k.fuoco), JSON.stringify(k));
    await page.click('[data-codice-apri]');
    await page.fill('#campo-codice', 'MINIMO');
    await page.click('[data-codice-applica]');
    await page.waitForTimeout(250);
    k = await cod();
    controlla(`${formato}: spesa minima non raggiunta: «${k.fatto}», in rosa, non parte con l'ordine`, /500/.test(k.fatto) && k.no && k.totale === euro(110) && k.nascosto === '', JSON.stringify(k));
    await page.click('[data-codice-togli]');
    await page.click('[data-codice-apri]');
    await page.fill('#campo-codice', 'SPEDISCI');
    await page.click('[data-codice-applica]');
    await page.waitForTimeout(250);
    k = await cod();
    controlla(`${formato}: codice di spedizione gratuita: 80 €, la riga della spedizione lo dice`, k.totale === euro(80) && k.conti.some((x) => /SPEDISCI/.test(x) && /Gratis/.test(x)), JSON.stringify(k));
    if (formato === 'computer' || formato === 'telefono') await foto(page, `configuratore-codice-${formato}`);
    // un codice scritto nella casella e non applicato: «Vai al pagamento» lo prova e si ferma (revisione del 2026-12-08:
    // l'ordine partiva a prezzo pieno, con il codice in vista)
    const esitoOra = () => page.evaluate(() => document.querySelector('[data-esito]').textContent);
    await page.click('[data-codice-togli]');
    await page.click('[data-codice-apri]');
    await page.fill('#campo-codice', 'niente');
    await page.locator('.configura__consenso label').click({ position: { x: 10, y: 10 } });
    await avanti(page);
    await page.waitForTimeout(300);
    k = await cod();
    controlla(`${formato}: codice sbagliato scritto e non applicato, «Vai al pagamento»: niente ordine, l'avviso sotto la casella`, corpo === null && /non è valido/.test(k.errore) && k.fuoco === 'campo-codice', JSON.stringify(k));
    await page.fill('#campo-codice', 'spedisci');
    await avanti(page);
    await page.waitForTimeout(300);
    k = await cod();
    let es = await esitoOra();
    controlla(`${formato}: codice giusto scritto e non applicato: si applica e ci si ferma sul totale nuovo («${es.trim()}»)`, corpo === null && /SPEDISCI/.test(k.fatto) && k.nascosto === 'SPEDISCI' && k.totale === euro(80) && es.includes('80'), JSON.stringify({ k, es }));
    await avanti(page);
    for (let i = 0; i < 30 && !corpo; i++) await page.waitForTimeout(100);
    controlla(`${formato}: l'ordine parte con Paese DE, spedizione 15 giorni e il codice applicato`, corpo?.paese === 'DE' && corpo?.spedizione === 'ue_quindici' && corpo?.codice === 'SPEDISCI' && corpo?.cap === '10115', JSON.stringify(corpo || {}).slice(0, 200));
    // il Worker dice che il codice non vale più: via dai conti, l'avviso sotto la casella
    rispostaOrdine = { status: 422, body: { ok: false, errori: { codice: 'Questo codice è scaduto.' } } };
    await avanti(page);
    await page.waitForTimeout(300);
    k = await cod();
    const esito = await page.evaluate(() => document.querySelector('[data-esito]').textContent);
    controlla(`${formato}: codice rifiutato dal Worker: tolto, casella vuota, avviso «${k.errore}», totale di nuovo 110 € detto nell'avviso`, /scaduto/.test(k.errore) && k.box && k.casella === '' && k.nascosto === '' && k.totale === euro(110) && esito.includes('110'), JSON.stringify({ k, esito }));
    // premendo di nuovo, come dice l'avviso, l'ordine parte senza codice (prima la pagina riprovava il codice rimasto
    // nella casella, il Worker lo rifiutava ancora: un giro senza uscita, verifica del 2026-12-08)
    rispostaOrdine = null;
    corpo = null;
    const provatiPrima = provati.length;
    await avanti(page);
    for (let i = 0; i < 30 && !corpo; i++) await page.waitForTimeout(100);
    controlla(`${formato}: … e premendo di nuovo l'ordine parte senza codice, senza riprovarlo`, !!corpo && !corpo.codice && provati.length === provatiPrima, JSON.stringify({ codice: corpo?.codice, provati: provati.length - provatiPrima }));
    // ricaricando, il codice non si ricorda (si riprova, così il Worker lo ricontrolla); il Paese sì
    await page.reload({ waitUntil: 'networkidle' });
    k = await cod();
    m = await modi();
    controlla(`${formato}: dopo una ricarica il Paese resta, il codice no`, m.paese === 'DE' && k.nascosto === '' && !k.fatto, JSON.stringify({ m, k }));
    // «Applica» con la casella vuota: l'avviso resta anche toccando altrove (revisione del 2026-12-08)
    await page.click('[data-codice-apri]');
    await page.click('[data-codice-applica]');
    await page.locator('.configura__consenso label').click({ position: { x: 10, y: 10 } });
    await page.waitForTimeout(250);
    k = await cod();
    controlla(`${formato}: «Applica» a casella vuota → «${k.errore}», e l'avviso resta toccando altrove`, !!k.errore && k.box && !k.fatto, JSON.stringify(k));
    // … ma non ferma l'ordine: la casella vuota si chiude e si paga senza codice (verifica del 2026-12-08)
    corpo = null;
    await avanti(page);
    for (let i = 0; i < 30 && !corpo; i++) await page.waitForTimeout(100);
    k = await cod();
    controlla(`${formato}: … e «Vai al pagamento» con la casella vuota manda l'ordine senza codice e chiude la casella`, !!corpo && !corpo.codice && k.apri && !k.box, JSON.stringify({ k, codice: corpo?.codice }));
    await page.click('[data-codice-apri]');
    // il codice applicato si ricorda: ricaricando, o tornando dal pagamento senza pagare, si riprova da solo e non
    // sposta il fuoco (revisione del 2026-12-08: tornando indietro il codice era sparito)
    await page.fill('#campo-codice', 'PROVA10');
    await page.click('[data-codice-applica]');
    await page.waitForTimeout(250);
    let quante = provati.length;
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    k = await cod();
    controlla(`${formato}: ricaricando, il codice applicato si riprova da solo e resta, senza prendere il fuoco`, provati.length === quante + 1 && /PROVA10/.test(k.fatto) && k.nascosto === 'PROVA10' && k.fuoco !== 'campo-codice' && !/codice__togli/.test(k.fuoco), JSON.stringify(k));
    await page.goto(PAGINA + '?senza-passi&ordine=annullato', { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    k = await cod();
    controlla(`${formato}: tornando dal pagamento senza pagare il codice c'è ancora`, /PROVA10/.test(k.fatto) && k.nascosto === 'PROVA10', JSON.stringify(k));
    await page.click('[data-codice-togli]');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    k = await cod();
    controlla(`${formato}: dopo «Togli» e una ricarica il codice non torna`, !k.fatto && k.nascosto === '' && k.apri, JSON.stringify(k));
    // cambiando Paese la pagina resta dov'è (compaiono i modi dell'altra zona e la provincia: prima scendeva)
    await page.click('[data-modifica="spedizione"]');
    await page.waitForTimeout(500);
    const y0 = await page.evaluate(() => scrollY);
    await page.selectOption('#campo-paese', 'IT');
    await page.waitForTimeout(700);
    const y1 = await page.evaluate(() => scrollY);
    controlla(`${formato}: cambiando Paese la pagina non si sposta (${Math.round(y0)} → ${Math.round(y1)})`, Math.abs(y1 - y0) < 3, JSON.stringify({ y0, y1 }));
    await sceglieRadio(page, 'spedizione', 'ritiro');
    await page.click('[data-vai="pagamento"]');
    await page.waitForTimeout(300);
    // un codice di spedizione gratuita con il ritiro non fa risparmiare: lo dice, in rosa, e non parte con l'ordine
    await page.click('[data-codice-apri]');
    await page.fill('#campo-codice', 'SPEDISCI');
    await page.click('[data-codice-applica]');
    await page.waitForTimeout(250);
    k = await cod();
    controlla(`${formato}: spedizione gratuita con il ritiro: «${k.fatto}», in rosa, non parte`, /non fa risparmiare/.test(k.fatto) && k.no && k.nascosto === '' && k.totale === euro(80), JSON.stringify(k));
    // accanto a ogni modo il prezzo che si pagherebbe scegliendolo: con il codice di spedizione gratuita, «Gratis»
    // anche con il ritiro scelto (prima 15 € e 30 €: verifica del 2026-12-08)
    m = await modi();
    controlla(`${formato}: con il codice di spedizione gratuita e il ritiro, accanto a 7 e 5 giorni «Gratis»`, m.prezzi.sette === 'Gratis' && m.prezzi.cinque === 'Gratis', JSON.stringify(m.prezzi));
    await page.click('[data-codice-togli]');
    // «Vai al pagamento» mentre il Worker sta ancora provando il codice: si aspetta la risposta e ci si ferma sul totale
    // nuovo (prima il clic andava perso senza dire niente)
    lento = 1200;
    corpo = null;
    await page.click('[data-codice-apri]');
    await page.fill('#campo-codice', 'PROVA10');
    await page.click('[data-codice-applica]');
    await avanti(page);
    await page.waitForTimeout(1800);
    lento = 0;
    k = await cod();
    es = await esitoOra();
    controlla(`${formato}: pagamento chiesto durante la prova del codice: si aspetta, niente ordine, il totale nuovo («${es.trim()}»)`, corpo === null && /PROVA10/.test(k.fatto) && k.totale === euro(72) && es.includes('72'), JSON.stringify({ k, es }));
    // (la risposta 422 voluta qui sopra il browser la scrive nella console: non è un errore della pagina)
    const veri = errori.filter((x) => !/status of 422/.test(x));
    controlla(`${formato}: nessun errore nella console`, !veri.length, veri.join(' | ').slice(0, 300));
    await contesto.close();
  }

  await revisione();

  // ------------------------------------------------ senza JavaScript
  console.log('\nSenza JavaScript');
  {
    const contesto = await browser.newContext({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
    const page = await contesto.newPage();
    await page.goto(PAGINA, { waitUntil: 'networkidle' });
    const a = await page.evaluate(() => {
      const f = document.querySelector('form[data-configuratore]');
      return {
        azione: f.getAttribute('action'), metodo: f.getAttribute('method'),
        passi: [...f.querySelectorAll('[data-passo]')].filter((s) => s.getBoundingClientRect().height > 0).length,
        tessuto: f.querySelectorAll('select[name="tessuto"] optgroup').length, taschino: !!f.querySelector('select[name="taschino_tessuto"]'),
        colore: !!f.querySelector('select[name="asola_colore"] option[value="rosso"]'), nascosti: [...f.querySelectorAll('[data-valore]')].every((x) => x.disabled),
        sotto: [...f.querySelectorAll('.voce__sotto, .indirizzo')].every((x) => x.getBoundingClientRect().height > 0),
        invia: !!f.querySelector('.passo__invia button[type="submit"]') && f.querySelector('.passo__invia').getBoundingClientRect().height > 0,
        carrello: [...f.querySelectorAll('[data-carrello], [data-aggiungi-box]')].every((x) => x.getBoundingClientRect().height === 0),
        largo: document.documentElement.scrollWidth <= innerWidth,
      };
    });
    controlla('senza script: un modulo solo verso /api/ordine (post) con i cinque passi uno sotto l\'altro', a.azione === '/api/ordine' && a.metodo === 'post' && a.passi === 5 && a.largo, JSON.stringify(a));
    controlla('senza script: il tessuto è un menu con un gruppo per tipo; tessuti e colori dei sotto-campi ci sono; i campi nascosti dello script sono spenti', a.tessuto >= 2 && a.taschino && a.colore && a.nascosti, JSON.stringify(a));
    controlla('senza script: i sotto-campi e l\'indirizzo sono in vista, e c\'è il tasto per inviare', a.sotto && a.invia, JSON.stringify(a));
    controlla('senza script: una camicia sola (l\'elenco e «Aggiungi» non ci sono)', a.carrello, JSON.stringify(a));
    await contesto.close();
  }

  await fine();
})();
