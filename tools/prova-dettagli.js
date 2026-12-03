// Controlla i dettagli da vicino del passo Camicia (src/configuratore/dettagli.js, punto 17 della direzione creativa)
// con i gesti veri: tocchi, strisciate del dito, tastiera, mouse. È ciò che ha trovato la revisione indipendente del
// 2026-12-03 e che le prove fatte mandando gli avvisi a mano (tools/prova-vesti.js, sezione 10) non vedevano:
// - telefono: scorrere col dito non è cambiare voce; il riquadro chiuso con un tocco (o con Esc) torna alla scelta
//   dopo; la pagina non si muove mentre si scrivono le iniziali; dopo «Continua» il campo da correggere sta sotto il
//   riquadro; il film del polsino non si scarica finché la sua voce è lontana;
// - computer: con un dettaglio da vicino il modulo in vetro resta leggibile e l'invito «Passaci sopra» non c'è;
// - rete lenta: la rotella «filo che cuce» finché la vista non arriva;
// - senza scheda grafica: niente zoom su ciò che resterebbe bianco, le iniziali sì.
//
//   node tools/prova-dettagli.js [indirizzo del sito, senza barra finale]
//
// In locale: node build/costruisci.mjs && node build/servi.mjs 8781. Un browser alla volta: senza scheda grafica i
// tempi sono lunghi (qualche minuto in tutto).
const { chromium } = require('playwright');

const base = (process.argv[2] || 'http://127.0.0.1:8781').replace(/\/$/, '');
const PAGINA = base + '/camicie-su-misura/configuratore/';
const TEL = {
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
};
const PC = { viewport: { width: 1440, height: 900 } };
const ROSSO = 't0511', BIANCO = 't0501';
const PRIMI = /\/camicia\/opzioni\/(primo-|finestra-)/;
const SENZA_WEBGL = () => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/i.test(t) ? null : g.call(this, t, ...a); }; };

let passati = 0;
const falliti = [];
function controlla(nome, vero, dettaglio = '') {
  if (vero) passati++; else falliti.push(nome + (dettaglio ? ` (${dettaglio})` : ''));
  console.log(`${vero ? '  ok ' : '  NO '} ${nome}${dettaglio ? ' · ' + dettaglio : ''}`);
}

/** Una pagina del configuratore: `tocco` dice se si usa il dito; `prima(page)` prepara rotte e script. */
async function apri(opzioni, prima = null) {
  const browser = await chromium.launch();
  const contesto = await browser.newContext({ locale: 'it-IT', ...opzioni });
  const page = await contesto.newPage();
  const errori = [], richieste = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/GPU stall|Failed to load resource/.test(m.text())) errori.push(m.text()); });
  page.on('pageerror', (e) => errori.push(String(e)));
  page.on('request', (r) => richieste.push(r.url()));
  if (prima) await prima(page);
  await page.goto(PAGINA, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  const tocco = !!opzioni.hasTouch;
  const premi = async (sel) => { const l = typeof sel === 'string' ? page.locator(sel).first() : sel; if (tocco) await l.tap(); else await l.click(); };
  const radio = (nome, v) => premi(`form[data-configuratore] label:has(> input[name="${nome}"][value="${v}"])`);
  const tessuto = async (nome, id) => {
    await premi(`#campo-${nome}`);
    await page.waitForSelector('#finestra-tessuti[open]');
    await page.waitForTimeout(450);
    const c = page.locator(`#finestra-tessuti .campione[data-id="${id}"]`);
    await c.scrollIntoViewIfNeeded();
    await premi(c);
    await premi('#finestra-tessuti [data-conferma]');
    await page.waitForTimeout(1500);
  };
  return { browser, page, errori, richieste, premi, radio, tessuto, chiudi: () => browser.close() };
}
/** Com'è la pagina adesso: la parte in vista, il riquadro del telefono, lo zoom del palco, la rotella. */
const stato = (page) => page.evaluate(() => {
  const r = (e) => { if (!e || !e.getClientRects().length) return null; const x = e.getBoundingClientRect(); return { su: Math.round(x.top), giu: Math.round(x.bottom), sx: Math.round(x.left), dx: Math.round(x.right) }; };
  const lente = document.querySelector('.dettaglio-lente'), palco = document.querySelector('.configura__palco');
  return {
    parte: document.querySelector('form[data-configuratore]').dataset.parte || null,
    lente: lente && !lente.hidden ? r(lente) : null,
    vista: !!document.querySelector('.dettaglio-lente:not([hidden]) canvas, .configura__dettaglio .dettaglio__quadro canvas'),
    rotella: r(document.querySelector('.dettaglio-lente:not([hidden]) .dettaglio-lente__attesa:not([hidden]), .dettaglio__attesa:not([hidden])')),
    zoom: 'dettaglio' in palco.dataset && !!palco.style.getPropertyValue('--zoom'),
    barra: r(document.querySelector('[data-fondo]')),
    modulo: r(document.querySelector('.configura__scheda')),
    y: Math.round(scrollY), alta: innerHeight,
  };
});
const conLente = (page, attesa = 25000) => page.waitForFunction(() => !!document.querySelector('.dettaglio-lente:not([hidden]) canvas'), null, { timeout: attesa }).then(() => true, () => false);
const senzaLente = (page, attesa = 4000) => page.waitForFunction(() => { const l = document.querySelector('.dettaglio-lente'); return !l || l.hidden; }, null, { timeout: attesa }).then(() => true, () => false);
const conZoom = (page, attesa = 25000) => page.waitForFunction(() => 'dettaglio' in document.querySelector('.configura__palco').dataset && !!document.querySelector('.configura__dettaglio .dettaglio__quadro canvas'), null, { timeout: attesa }).then(() => true, () => false);
/** La vista ferma, sola (il film del polsino è finito, la vista di prima se n'è andata). */
const vistaFerma = (page, attesa = 30000) => page.waitForFunction(() => {
  const c = [...document.querySelectorAll('.dettaglio-lente:not([hidden]) canvas, .configura__dettaglio .dettaglio__quadro canvas')];
  return c.length === 1 && !('film' in c[0].dataset);
}, null, { timeout: attesa }).then(() => true, () => false);
/** Una strisciata vera del dito, da (x, y0) a (x, y1). */
async function striscia(page, x, y0, y1, passi = 12, ms = 16) {
  const cdp = page.__cdp || (page.__cdp = await page.context().newCDPSession(page));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
  for (let i = 1; i <= passi; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + ((y1 - y0) * i) / passi }] }); await page.waitForTimeout(ms); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
/** Porta la cima di un elemento a `y` punti dall'alto dello schermo. */
const portaA = (page, sel, y) => page.evaluate(([s, y]) => { const e = document.querySelector(s); window.scrollBy(0, e.getBoundingClientRect().top - y); }, [sel, y]);
const delFilm = (richieste) => richieste.filter((u) => /\/(film-polsino|primo-polsino)/.test(u)).map((u) => u.split('/').pop().split('?')[0]);
const VOCE = (parte) => `.voce[data-parte="${parte}"]`;

(async () => {
  // ---------------------------------------------------------------- 1. telefono, con il dito
  console.log('Telefono 390 × 844, tocchi veri');
  {
    const a = await apri(TEL);
    const { page } = a;
    await a.tessuto('tessuto', ROSSO);
    // l'asola in basso sullo schermo: «Interno polso» resta lontana, sotto
    await portaA(page, VOCE('asola'), 560);
    await page.waitForTimeout(500);
    await a.radio('asola', 'si');
    let s = { ok: await conLente(page), ...(await stato(page)) };
    controlla('toccando «Sì» nell\'asola compare il riquadro con la vista', s.ok && s.parte === 'asola', JSON.stringify(s));
    await page.waitForTimeout(1800);
    const lontana = await page.evaluate((v) => Math.round(document.querySelector(v).getBoundingClientRect().top - innerHeight * 1.2), VOCE('interno_polso'));
    let film = delFilm(a.richieste);
    controlla('al primo zoom il film del polsino non si scarica: la voce «Interno polso» è lontana', lontana > 0 && film.length === 0, `sotto lo schermo e il suo margine di ${lontana} px · ${film.join(', ')}`);

    // scorrere col dito partendo da un'altra voce non cambia voce
    s = await stato(page);
    const dove = await page.evaluate(([su, giu]) => {
      for (let y = giu - 30; y > su + 30; y -= 12) {
        const v = document.elementFromPoint(195, y)?.closest('.voce');
        if (v && v.dataset.parte !== 'asola') return { y, voce: v.textContent.trim().replace(/\s+/g, ' ').slice(0, 24), parte: v.dataset.parte || null };
      }
      return null;
    }, [s.lente.giu, s.barra ? s.barra.su : s.alta]);
    if (dove) {
      await striscia(page, 195, dove.y, dove.y + (dove.y > 520 ? -140 : 140));
      await page.waitForTimeout(900);
      const d = await stato(page);
      controlla('una strisciata partita da un\'altra voce scorre la pagina e la vista resta', d.parte === 'asola' && !!d.lente && Math.abs(d.y - s.y) >= 60, `dal dito su «${dove.voce}» · parte ${d.parte} · pagina spostata di ${d.y - s.y}`);
    } else controlla('una strisciata partita da un\'altra voce: c\'è un\'altra voce sotto il riquadro da cui partire', false, JSON.stringify(s));

    // la voce «Interno polso» si avvicina: il film si scarica, senza entrarci
    await portaA(page, VOCE('interno_polso'), 844 + 60);
    await page.waitForTimeout(2500);
    film = delFilm(a.richieste);
    controlla('quando «Interno polso» sta per entrare nello schermo il film si scarica', film.some((f) => /^film-polsino-0/.test(f)), film.join(', '));
    await portaA(page, VOCE('asola'), 420);
    await page.waitForTimeout(500);

    // chiuso con un tocco, torna alla scelta dopo, anche se la camicia non cambia
    s = await stato(page);
    await page.touchscreen.tap(195, Math.round((s.lente.su + s.lente.giu) / 2));
    controlla('un tocco sul riquadro lo chiude', await senzaLente(page));
    await a.radio('asola', 'no');
    s = { ok: await conLente(page, 8000), ...(await stato(page)) };
    controlla('e torna alla scelta dopo, anche se quella scelta non cambia la camicia («No» senza un colore)', s.ok && s.parte === 'asola', JSON.stringify(s));
    await a.radio('asola', 'si');
    await page.waitForTimeout(600);

    // dalla tastiera: Esc lo chiude, il fuoco resta dov'è
    const fuocoPrima = await page.evaluate(() => document.activeElement?.name || document.activeElement?.id || '');
    await page.keyboard.press('Escape');
    s = { chiuso: await senzaLente(page), fuoco: await page.evaluate(() => document.activeElement?.name || document.activeElement?.id || ''), ...(await stato(page)) };
    controlla('Esc chiude il riquadro, senza spostare il fuoco né cambiare voce', s.chiuso && s.fuoco === fuocoPrima && s.parte === 'asola', JSON.stringify({ chiuso: s.chiuso, fuoco: s.fuoco, prima: fuocoPrima, parte: s.parte }));
    await a.radio('asola', 'no');

    // le iniziali: mentre si scrive la pagina non si muove (tastiera imitata accorciando la finestra)
    await a.radio('iniziali', 'si');
    await a.radio('iniziali_posizione', 'cuore');
    controlla('scelta la posizione delle iniziali compare il riquadro', (await conLente(page)) && (await stato(page)).parte === 'iniziali');
    await page.setViewportSize({ width: 390, height: 430 });
    await page.waitForTimeout(500);
    await a.premi('#campo-iniziali_lettere');
    await page.evaluate(() => document.activeElement.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(1200);
    const campo = () => page.evaluate(() => { const x = document.querySelector('#campo-iniziali_lettere').getBoundingClientRect(); return { su: Math.round(x.top), giu: Math.round(x.bottom), y: Math.round(scrollY), fuoco: document.activeElement?.id }; });
    const prima = await campo();
    for (const lettera of ['e', 'd']) {
      await page.keyboard.type(lettera);
      await page.waitForTimeout(1700);
      const dopo = await campo();
      s = await stato(page);
      const libero = [s.lente ? s.lente.giu : 0, Math.min(s.alta, s.barra ? s.barra.su : s.alta)];
      controlla(`scritta «${lettera}»: la pagina non si muove e la casella resta in vista fra riquadro e tasti`, Math.abs(dopo.y - prima.y) <= 2 && dopo.su >= libero[0] && dopo.giu <= libero[1] && dopo.fuoco === 'campo-iniziali_lettere', JSON.stringify({ prima, dopo, libero }));
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(600);
    await a.radio('iniziali', 'no');

    // «Continua» con un tessuto che manca: il campo da correggere sta tutto sotto il riquadro
    await a.radio('interno_polso', 'personalizzato');
    await conLente(page);
    await vistaFerma(page);
    await a.premi('[data-avanti]');
    await page.waitForTimeout(1800);
    s = await stato(page);
    const riga = await page.evaluate(() => {
      const t = document.querySelector('#campo-interno_polso_tessuto'), b = t.closest('.misura') || t.closest('.voce');
      const e = document.querySelector('#campo-interno_polso_tessuto-errore');
      const x = b.getBoundingClientRect(), xt = t.getBoundingClientRect();
      return { su: Math.round(x.top), tasto: [Math.round(xt.top), Math.round(xt.bottom)], avviso: (e?.textContent || '').trim() };
    });
    controlla('dopo «Continua» senza il tessuto dell\'interno polso: avviso, e la riga del campo comincia sotto il riquadro', !!riga.avviso && !!s.lente && riga.su >= s.lente.giu && riga.tasto[1] <= (s.barra ? s.barra.su : s.alta), JSON.stringify({ riga, lente: s.lente, barra: s.barra }));
    controlla('telefono: nessun errore in console', a.errori.length === 0, a.errori.slice(0, 3).join(' | '));
    await a.chiudi();
  }

  // ---------------------------------------------------------------- 2. computer, con il mouse
  console.log('Computer 1440 × 900');
  {
    const a = await apri(PC);
    const { page } = a;
    const vetro = () => page.evaluate(() => {
      const c = getComputedStyle(document.querySelector('.configura__scheda')).backgroundColor.match(/[\d.]+/g).map(Number);
      return { alfa: c.length > 3 ? c[3] : 1, invito: getComputedStyle(document.querySelector('.configura__invito')).opacity };
    });
    await a.tessuto('tessuto', BIANCO);            // (senza mai passare sulla camicia: l'invito è ancora lì)
    const prima = await vetro();
    await a.radio('asola', 'si');
    const ok = await conZoom(page);
    await page.waitForTimeout(900);
    let v = await vetro();
    controlla('con il primo piano del bottone su un tessuto bianco il vetro del modulo si fa coprente', ok && v.alfa >= 0.8 && prima.alfa < 0.8, JSON.stringify({ prima, durante: v }));
    controlla('durante lo zoom l\'invito «Passaci sopra con il mouse» non c\'è', v.invito === '0', JSON.stringify(v));
    await page.click('#campo-collo');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !('dettaglio' in document.querySelector('.configura__palco').dataset), null, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(900);
    v = await vetro();
    controlla('lasciata la voce il vetro torna com\'era', Math.abs(v.alfa - prima.alfa) < 0.02, JSON.stringify({ prima, dopo: v }));
    controlla('computer: nessun errore in console', a.errori.length === 0, a.errori.slice(0, 3).join(' | '));
    await a.chiudi();
  }

  // ---------------------------------------------------------------- 3. rete lenta: la rotella finché la vista non arriva
  for (const [nome, opz] of [['computer', PC], ['telefono', TEL]]) {
    console.log(`Rete lenta, ${nome}`);
    const a = await apri(opz, (page) => page.route(PRIMI, async (r) => { await new Promise((f) => setTimeout(f, 3500)); r.continue().catch(() => {}); }));
    const { page } = a;
    await a.tessuto('tessuto', ROSSO);
    if (nome === 'telefono') { await portaA(page, VOCE('asola'), 480); await page.waitForTimeout(400); }
    await a.radio('asola', 'si');
    const comparsa = await page.waitForFunction(() => !!document.querySelector('.dettaglio-lente:not([hidden]) .dettaglio-lente__attesa:not([hidden]), .dettaglio__attesa:not([hidden])'), null, { timeout: 3200 }).then(() => true, () => false);
    let s = await stato(page);
    const alCentro = nome === 'telefono' ? !!s.lente : !!s.rotella && s.rotella.dx < s.modulo.sx && s.rotella.sx > 0;
    controlla(`${nome}: la vista tarda e compare la rotella «filo che cuce»${nome === 'telefono' ? ', dentro il riquadro' : ', nello spazio libero accanto al modulo'}`, comparsa && !s.vista && alCentro, JSON.stringify(s));
    const arrivata = nome === 'telefono' ? await conLente(page) : await conZoom(page);
    await page.waitForTimeout(500);
    s = await stato(page);
    controlla(`${nome}: arrivata la vista la rotella se ne va`, arrivata && !s.rotella, JSON.stringify(s));
    await a.chiudi();
  }

  // ---------------------------------------------------------------- 4. senza scheda grafica
  for (const [nome, opz] of [['computer', PC], ['telefono', TEL]]) {
    console.log(`Senza scheda grafica, ${nome}`);
    const a = await apri(opz, (page) => page.addInitScript(SENZA_WEBGL));
    const { page } = a;
    const visto = async () => { const s = await stato(page); return nome === 'telefono' ? !!s.lente : s.zoom; };
    await a.tessuto('tessuto', ROSSO);
    for (const [voce, valore, dico] of [['asola', 'si', 'asola'], ['interno_polso', 'personalizzato', 'interno polso'], ['interno_collo', 'personalizzato', 'interno collo']]) {
      if (nome === 'telefono') { await portaA(page, VOCE(voce), 420); await page.waitForTimeout(400); }
      await a.radio(voce, valore);
      await page.waitForTimeout(2600);
      const s = await stato(page);
      controlla(`${nome}: ${dico}, la camicia resterebbe bianca: niente ${nome === 'telefono' ? 'riquadro' : 'zoom'}`, s.parte === voce && !(await visto()), JSON.stringify(s));
    }
    if (nome === 'telefono') { await portaA(page, '[data-campo="iniziali"]', 420); await page.waitForTimeout(400); }
    await a.radio('iniziali', 'si');
    await a.radio('iniziali_posizione', 'cuore');
    const ok = nome === 'telefono' ? await conLente(page, 12000) : await conZoom(page, 12000);
    await page.waitForTimeout(1200);               // (la vista bianca è pronta subito: lo zoom parte un attimo dopo)
    controlla(`${nome}: le iniziali invece si guardano da vicino (sono ricamate sopra)`, ok && (await visto()), JSON.stringify(await stato(page)));
    controlla(`${nome}: nessun errore in console`, a.errori.length === 0, a.errori.slice(0, 3).join(' | '));
    await a.chiudi();
  }

  console.log(`\n${passati} controlli passati, ${falliti.length} falliti`);
  if (falliti.length) { console.log(falliti.map((f) => '  - ' + f).join('\n')); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
