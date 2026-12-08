// Controlla la guida alle misure del configuratore (src/configuratore/guida.js, proprietario 2026-11-21 e 22, e dal
// 2026-12-04 sul tavolo): passando da Camicia a Misure la camicia lascia la gruccia e si stende su un tavolo, vista
// dall'alto (un film; poi la finestra dei passi); entrando in un campo di misura lo zoom sulla zona e il tratteggio blu
// da punto a punto (public/camicia/tavolo/guide.json), la camicia che si gira sul tavolo per spalla e lunghezza dietro;
// sul telefono e sul tablet il riquadro con lo zoom sopra il campo; tornando a Camicia la camicia è di nuovo appesa; le
// tre misure dello zoom (?zoom=a|b|c), la rete lenta, il movimento ridotto e la pagina senza JavaScript.
//
//   node tools/prova-misure.js [indirizzo del sito, senza barra finale] [cartella per le schermate]
//
// In locale: npm run anteprima (porta 8766). Sull'anteprima: l'indirizzo di Cloudflare.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const base = (process.argv[2] || 'http://127.0.0.1:8766').replace(/\/$/, '');
const schermate = process.argv[3] || '';
// i campi di misura stanno nel secondo passo del riquadro: ?passo=misure lo apre subito (e con lui la finestra dei passi)
const PAGINA = base + '/camicie-su-misura/configuratore/?passo=misure';
let passati = 0;
const falliti = [];
function controlla(nome, vero, dettaglio = '') {
  if (vero) passati++; else falliti.push(nome + (dettaglio ? ` (${dettaglio})` : ''));
  console.log(`${vero ? '  ok ' : '  NO '} ${nome}${!vero && dettaglio ? ' → ' + dettaglio : ''}`);
}
const foto = async (page, nome) => { if (schermate) { fs.mkdirSync(schermate, { recursive: true }); await page.screenshot({ path: path.join(schermate, nome + '.png') }); } };
const MISURE = ['giro_collo', 'spalla', 'spallina', 'torace', 'pancia', 'bacino', 'lunghezza_manica', 'braccio', 'avambraccio', 'polso', 'lunghezza_davanti', 'lunghezza_dietro'];
const DIETRO = ['spalla', 'lunghezza_dietro'];
const FORMATI = [
  ['computer', { viewport: { width: 1440, height: 900 } }, 'palco'],
  ['schermo basso', { viewport: { width: 1366, height: 625 }, deviceScaleFactor: 1.25 }, 'palco'],
  ['tablet', { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'finestra'],
  ['telefono', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }, 'finestra'],
  ['telefono basso', { viewport: { width: 375, height: 548 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'finestra'],
  ['telefono di traverso', { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'finestra'],
];

(async () => {
  const browser = await chromium.launch();
  const nuovo = async (opzioni = {}) => {
    const contesto = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...opzioni });
    // quante volte è comparsa la rotella «filo che cuce» (sul palco o nel riquadro del telefono): si conta dentro la
    // pagina, perché un campione ogni tanto non vedrebbe un lampo
    await contesto.addInitScript(() => {
      window.__rotelle = 0;
      const viste = new WeakSet();
      const guarda = () => { for (const x of document.querySelectorAll('.guida__attesa, .misura-lente__attesa')) { if (x.hidden) viste.delete(x); else if (!viste.has(x)) { viste.add(x); window.__rotelle++; } } };
      new MutationObserver(guarda).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });
    });
    const page = await contesto.newPage();
    const errori = [], rotte = [];
    page.on('console', (m) => { if (m.type() === 'error') errori.push(m.text()); });
    page.on('pageerror', (e) => errori.push(String(e)));
    page.on('response', (r) => { if (r.status() >= 400) rotte.push(`${r.status()} ${r.url().split('/').slice(3).join('/')}`); });
    return { contesto, page, errori, rotte };
  };
  // ci sono le linee e il retro? (se il build non li ha trovati, le «i» mostrano solo la frase)
  const sonda = await nuovo();
  await sonda.page.goto(PAGINA + '&senza-passi', { waitUntil: 'domcontentloaded' });
  const dati = await sonda.page.evaluate(() => { let t = {}; try { t = JSON.parse(document.querySelector('.configura__palco').dataset.tavolo || '{}'); } catch { /* resta vuoto */ } return { guide: !!t.guide, davanti: !!t.davanti, dietro: !!t.dietro, giro: !!t.giro, stendi: !!t.stendi, nitida: !!t.nitida, vuoto: !!t.vuoto, ombra: t.ombra || '' }; });
  await sonda.contesto.close();
  console.log(`tavolo ${dati.davanti ? 'presente' : 'ASSENTE'}, linee ${dati.guide ? 'presenti' : 'ASSENTI'}, retro ${dati.dietro ? 'presente' : 'ASSENTE'}, giro ${dati.giro ? 'presente' : 'ASSENTE'}, film ${dati.stendi ? 'presente' : 'ASSENTE'}`);
  controlla('il build ha trovato la camicia sul tavolo (davanti, dietro, da vicino, tavolo vuoto), le linee, il giro e il film', dati.davanti && dati.guide && dati.dietro && dati.giro && dati.stendi && dati.nitida && dati.vuoto, JSON.stringify(dati));

  // ---------------------------------------------------------------- 0. da Camicia a Misure: la camicia sul tavolo
  // (proprietario, 2026-12-04: «crea un animazione che avviene quando passo da CAMICIA a MISURE: compare un tavolo di
  // legno… la camicia si poggia sopra senza gruccia, vista dall'alto»; «Animazione, poi finestra»)
  console.log('Da Camicia a Misure: la camicia si stende sul tavolo');
  const CONFIGURATORE = base + '/camicie-su-misura/configuratore/';
  const TELEFONO = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true };
  const scegliTessuto = async (page, dito = false) => {
    await page.locator('#campo-tessuto').scrollIntoViewIfNeeded();
    if (dito) await page.locator('#campo-tessuto').tap(); else await page.click('#campo-tessuto');
    await page.waitForSelector('#finestra-tessuti[open]');
    await page.waitForTimeout(400);   // (per un attimo dopo l'apertura i clic non contano)
    await page.locator('#finestra-tessuti .campione:not([hidden])').nth(3).click();
    await page.click('#finestra-tessuti [data-conferma]');
    await page.waitForTimeout(500);
  };
  const avanti = (page, dito = false) => (dito ? page.locator('[data-avanti]').tap() : page.click('[data-avanti]'));
  const indietro = (page, dito = false) => (dito ? page.locator('[data-indietro]').tap() : page.click('[data-indietro]'));
  // che cosa c'è sul palco, come lo vede chi guarda
  const palcoOra = (page) => page.evaluate(() => {
    const pal = document.querySelector('.configura__palco'), vis = (x) => !!x && !x.hidden && getComputedStyle(x).visibility !== 'hidden' && Number(getComputedStyle(x).opacity) > 0.01;
    const film = document.querySelector('.configura__stendi'), tavola = document.querySelector('.configura__tavola'), vesti = document.querySelector('.configura__vesti');
    const r = pal.getBoundingClientRect(), titolo = document.querySelector('#passo-misure .passo__titolo')?.getBoundingClientRect();
    return { su: 'sulTavolo' in pal.dataset, film: vis(film), tempo: film ? Math.round(film.currentTime * 100) / 100 : -1, tavola: vis(tavola), vesti: vesti ? Math.round(Number(getComputedStyle(vesti).opacity) * 100) / 100 : -1,
      pezzi: getComputedStyle(document.querySelector('.configura__posa') || document.body).visibility !== 'hidden', finestra: document.getElementById('come-misurare').open, passo: document.querySelector('.passo:not([hidden])')?.dataset.passo,
      rotella: [...document.querySelectorAll('.guida__attesa')].some((x) => !x.hidden && x.getBoundingClientRect().width > 40),
      palcoInCima: r.top > -30 && r.top < innerHeight * 0.4, titolo: titolo ? Math.round(titolo.top) : null, fondo: getComputedStyle(document.querySelector('.configura')).backgroundColor, largo: document.documentElement.scrollWidth <= innerWidth };
  });
  // un campione ogni 150 ms, finché `basta` non dice di sì (o per `quanti` campioni)
  const segui = async (page, quanti, basta = () => false) => { const c = []; for (let k = 0; k < quanti; k++) { await page.waitForTimeout(150); const s = await palcoOra(page); c.push(s); if (basta(s)) break; } return c; };
  const corto = (c) => JSON.stringify(c.map((s) => `${s.su ? 'T' : '-'}${s.rotella ? 'R' : ''}${s.film ? 'F' + s.tempo : ''}${s.tavola ? 'I' : ''}${s.finestra ? 'W' : ''}`).join(' '));
  // la rotella «filo che cuce» (proprietario, 2026-12-04: «quando il software ha bisogno di tempo per completare delle
  // operazione (ad esempio, girare la camicia), voglio un caricatore altrimenti l'utente non sa se aspettarsi qualcosa o
  // meno»): se si vede, dov'è, che cosa dice, quante volte è comparsa
  const rotellaOra = (page) => page.evaluate(() => {
    const vede = (x) => { if (!x || x.hidden) return null; const r = x.getBoundingClientRect(), s = getComputedStyle(x); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 40 && r.height > 20 ? r : null; };
    const palco = document.querySelector('.guida__attesa'), lente = document.querySelector('.misura-lente__attesa');
    const rp = vede(palco), rl = vede(lente), x = rp ? palco : rl ? lente : null, r = rp || rl;
    const scheda = document.querySelector('.configura__scheda').getBoundingClientRect(), ospite = rl ? document.querySelector('.misura-lente').getBoundingClientRect() : null;
    const sopra = r ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
    return {
      palco: !!rp, lente: !!rl, frase: x ? (x.querySelector('p')?.textContent || '').trim() : '', ruolo: x?.getAttribute('role') || '', filo: !!x?.querySelector('svg.cucitura__filo'),
      inVista: !!r && r.left >= 0 && r.right <= innerWidth + 1 && r.top >= 0 && r.bottom <= innerHeight + 1,
      libera: !!r && !!sopra && x.contains(sopra),                 // niente la copre
      fuoriScheda: !!rp && (getComputedStyle(document.querySelector('.configura__palco')).position !== 'sticky' || rp.right <= scheda.left + 1 || rp.left >= scheda.right - 1),
      dentroLente: !!rl && rl.left >= ospite.left - 1 && rl.right <= ospite.right + 1 && rl.top >= ospite.top - 1 && rl.bottom <= ospite.bottom + 1,
      volte: window.__rotelle || 0,
    };
  });
  const FRASE = await (async () => { const a = await nuovo(); await a.page.goto(CONFIGURATORE, { waitUntil: 'domcontentloaded' }); const f = await a.page.evaluate(() => document.querySelector('.configura__palco').dataset.cucitura || ''); await a.contesto.close(); return f; })();
  const VICINO = /127\.0\.0\.1|localhost/.test(base);   // in locale la rete non fa aspettare: la rotella non deve comparire mai
  const lento = (page, modello, ms) => page.route(modello, async (r) => { await new Promise((f) => setTimeout(f, ms)); await r.continue().catch(() => {}); });
  controlla('la frase della rotella è scritta sul palco dal build', FRASE.length > 10, FRASE);
  const mossa = (page) => page.evaluate(() => getComputedStyle(document.querySelector('.configura__posa') || document.body).visibility !== 'hidden' && ([...document.querySelectorAll('.configura__posa img')].some((x) => x.style.transform && x.style.transform !== 'none') || !!document.querySelector('canvas.configura__onda')));
  {
    const a = await nuovo(), { page } = a;
    await page.goto(CONFIGURATORE, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => 'viva' in (document.querySelector('.configura__palco')?.dataset || {}), null, { timeout: 15000 }).catch(() => {});
    await scegliTessuto(page);
    const appesa = await palcoOra(page);
    await avanti(page);
    const c = await segui(page, 45, (s) => s.finestra);
    const durante = c.filter((s) => s.film), ultimo = c[c.length - 1];
    controlla('computer: «Continua» porta alle misure e parte il film (la camicia lascia la gruccia e si stende sul tavolo), senza la finestra sopra', c[0].passo === 'misure' && durante.length >= 3 && durante.every((s) => s.su && !s.finestra) && durante[durante.length - 1].tempo > durante[0].tempo, corto(c));
    controlla('computer: finito il film resta la camicia stesa (immagine ferma), quella appesa non si vede, e solo allora si apre la finestra dei passi', ultimo.finestra && ultimo.su && ultimo.tavola && !ultimo.film && ultimo.vesti < 0.01 && !ultimo.pezzi, JSON.stringify(ultimo));
    {
      const r = await rotellaOra(page);
      controlla(`computer: mentre il film scorre la rotella non c'è, e a finestra aperta nemmeno${VICINO ? '; con la rete buona non è comparsa mai' : ''}`, c.every((s) => !(s.rotella && s.film)) && !r.palco && (!VICINO || r.volte === 0), corto(c) + ' ' + JSON.stringify(r));
    }
    await foto(page, 'tavolo-computer-finestra');
    await page.click('#come-misurare button[value="inizia"]');
    await page.waitForTimeout(900);
    const dopo = await palcoOra(page);
    controlla('computer: chiusa la finestra la camicia è sul tavolo, e la pagina accanto ha preso il colore del legno in ombra', dopo.su && dopo.tavola && !dopo.finestra && dopo.fondo !== appesa.fondo && dopo.largo, JSON.stringify({ prima: appesa.fondo, dopo }));
    await foto(page, 'tavolo-computer');
    // indietro: di nuovo appesa. E avanti un'altra volta: il film sì, la finestra no
    await indietro(page);
    await page.waitForTimeout(1900);
    const tornata = await palcoOra(page);
    controlla('computer: «Indietro» riappende la camicia: niente tavolo, la camicia scelta di nuovo in vista, la pagina torna blu', tornata.passo === 'camicia' && !tornata.su && !tornata.tavola && !tornata.film && tornata.vesti > 0.99 && tornata.pezzi && tornata.fondo === appesa.fondo, JSON.stringify(tornata));
    await avanti(page);
    const c2 = await segui(page, 30);
    controlla('computer: la seconda volta il film si rivede e la finestra non si riapre', c2.some((s) => s.film) && c2.every((s) => !s.finestra) && c2[c2.length - 1].tavola && !c2[c2.length - 1].film, corto(c2));
    // in fretta: «Continua» e subito «Indietro», a film appena partito
    await indietro(page);
    await page.waitForTimeout(1900);
    await avanti(page);
    await page.waitForTimeout(350);
    await indietro(page);
    await page.waitForTimeout(3600);
    const fretta = await palcoOra(page);
    await page.mouse.move(420, 450); await page.mouse.move(600, 470, { steps: 8 });
    await page.waitForTimeout(400);
    controlla('computer: «Continua» e subito «Indietro», a film appena partito: la camicia resta appesa (niente tavolo, niente finestra) e risponde alla mano', fretta.passo === 'camicia' && !fretta.su && !fretta.tavola && !fretta.film && !fretta.finestra && fretta.pezzi && await mossa(page), JSON.stringify(fretta));
    // ricaricando sul passo Misure la camicia è già sul tavolo: nessun film
    await avanti(page);
    await page.waitForTimeout(3600);
    await page.reload({ waitUntil: 'domcontentloaded' });
    const c3 = await segui(page, 16);
    controlla('computer: ricaricando sul passo Misure la camicia è già sul tavolo, senza film', c3.every((s) => !s.film) && c3[c3.length - 1].su && c3[c3.length - 1].tavola && c3[c3.length - 1].passo === 'misure', corto(c3));
    controlla('computer, tavolo: nessun errore, nessun file mancante', a.errori.length === 0 && a.rotte.length === 0, [...a.errori, ...a.rotte].join(' | ').slice(0, 300));
    await a.contesto.close();
  }
  {
    // chi torna indietro prima che il film finisca non ha visto la finestra dei passi: la trova la volta dopo
    const a = await nuovo(), { page } = a;
    await page.goto(CONFIGURATORE, { waitUntil: 'networkidle' });
    await page.waitForTimeout(600);
    await scegliTessuto(page);
    await avanti(page);
    await page.waitForTimeout(400);
    await indietro(page);
    await page.waitForTimeout(3600);
    const saltata = await palcoOra(page);
    await avanti(page);
    const c = await segui(page, 45, (s) => s.finestra);
    controlla('computer: tornando indietro a film in corso la finestra dei passi non si apre sulla camicia appesa; si apre la volta dopo, a film finito', !saltata.finestra && !saltata.su && saltata.passo === 'camicia' && c[c.length - 1].finestra && c[c.length - 1].tavola, JSON.stringify(saltata) + ' ' + corto(c));
    await a.contesto.close();
  }
  {
    // telefono: il film si guarda sulla camicia, in cima alla pagina; poi la finestra, poi di nuovo il riquadro
    const a = await nuovo(TELEFONO), { page } = a;
    await page.goto(CONFIGURATORE, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    await scegliTessuto(page, true);
    const blu = (await palcoOra(page)).fondo;
    await avanti(page, true);
    const c = await segui(page, 55, (s) => s.finestra);
    const durante = c.filter((s) => s.film && s.tempo > 0.15), ultimo = c[c.length - 1];
    controlla('telefono: «Continua» porta la pagina sulla camicia e lì si vede il film; poi la finestra dei passi', durante.length >= 3 && durante.every((s) => s.palcoInCima && !s.finestra) && ultimo.finestra && ultimo.tavola && !ultimo.film, corto(c) + ' ' + JSON.stringify(durante.map((s) => s.palcoInCima)));
    await foto(page, 'tavolo-telefono-finestra');
    await page.locator('#come-misurare button[value="inizia"]').tap();
    await page.waitForTimeout(1600);
    const dopo = await palcoOra(page);
    controlla('telefono: chiusa la finestra la pagina torna al riquadro, sul titolo delle misure; la pagina resta blu e non si allarga', dopo.titolo > 0 && dopo.titolo < 844 * 0.6 && dopo.su && dopo.fondo === blu && dopo.largo, JSON.stringify(dopo));
    await foto(page, 'tavolo-telefono');
    await indietro(page, true);
    await page.waitForTimeout(1700);
    await avanti(page, true);
    const c2 = await segui(page, 16);
    const fine = c2[c2.length - 1];
    controlla('telefono: la seconda volta niente film né finestra: la camicia è già sul tavolo e la pagina resta sul riquadro', c2.every((s) => !s.film && !s.finestra) && fine.su && fine.tavola && fine.titolo > 0 && fine.titolo < 844 * 0.6, corto(c2) + ' ' + fine.titolo);
    controlla('telefono, tavolo: nessun errore, nessun file mancante', a.errori.length === 0 && a.rotte.length === 0, [...a.errori, ...a.rotte].join(' | ').slice(0, 300));
    await a.contesto.close();
  }
  {
    // movimento ridotto: nessun film
    const a = await nuovo({ reducedMotion: 'reduce' }), { page } = a;
    await page.goto(CONFIGURATORE, { waitUntil: 'networkidle' });
    await page.waitForTimeout(600);
    await scegliTessuto(page);
    await avanti(page);
    const c = await segui(page, 10);
    const fine = c[c.length - 1];
    controlla('movimento ridotto: da Camicia a Misure nessun film: la camicia è subito sul tavolo e la finestra si apre', c.every((s) => !s.film) && fine.su && fine.tavola && fine.finestra, corto(c));
    await a.contesto.close();
  }
  {
    // il film che non arriva (rete lenta): dopo un attimo c'è la camicia già stesa, e la finestra si apre lo stesso
    const a = await nuovo(), { page } = a;
    await page.route(/\/camicia\/tavolo\/stendi.*\.mp4/, async (r) => { await new Promise((f) => setTimeout(f, 12000)); await r.continue().catch(() => {}); });
    await page.goto(CONFIGURATORE, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => 'viva' in (document.querySelector('.configura__palco')?.dataset || {}), null, { timeout: 15000 }).catch(() => {});
    await scegliTessuto(page);
    await avanti(page);
    await page.waitForFunction(() => [...document.querySelectorAll('.guida__attesa')].some((x) => !x.hidden), null, { timeout: 4000 }).catch(() => {});
    const attesa = { ...(await rotellaOra(page)), ...(await palcoOra(page)) };
    await foto(page, 'rotella-computer-film');
    controlla('computer, film che non arriva: intanto c\'è la rotella «filo che cuce» con la sua frase, in vista, fuori dal modulo, e la finestra non è ancora aperta',
      attesa.palco && attesa.filo && attesa.frase === FRASE && attesa.ruolo === 'status' && attesa.inVista && attesa.libera && attesa.fuoriScheda && !attesa.finestra && !attesa.film, JSON.stringify(attesa));
    const c = await segui(page, 30, (s) => s.finestra);
    // senza film la camicia stesa compare in dissolvenza proprio mentre la finestra si apre: la si guarda a dissolvenza
    // finita (sull'anteprima il primo campione con la finestra cadeva nel suo primo istante, quando è ancora invisibile)
    await page.waitForTimeout(600);
    const fine = await palcoOra(page);
    controlla('computer, film che non arriva: entro tre secondi la finestra si apre, e sotto c\'è la camicia già stesa', fine.finestra && fine.su && fine.tavola && c.length <= 22, corto(c));
    controlla('computer, film che non arriva: quando la camicia stesa compare la rotella se ne va', !fine.rotella && c.filter((s) => s.finestra).every((s) => !s.rotella), corto(c));
    await a.contesto.close();
  }
  {
    // il tavolo che non arriva affatto: la camicia resta appesa, il passo Misure si usa lo stesso (senza linee)
    const a = await nuovo(), { page } = a;
    await page.route(/\/camicia\/tavolo\/davanti.*\.webp/, (r) => r.abort());
    await page.goto(CONFIGURATORE + '?senza-passi', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => 'viva' in (document.querySelector('.configura__palco')?.dataset || {}), null, { timeout: 15000 }).catch(() => {});
    await scegliTessuto(page);
    await avanti(page);
    await page.waitForTimeout(5200);
    const s = await palcoOra(page);
    await page.click('#campo-torace');
    await page.keyboard.type('54');
    await page.waitForTimeout(1500);
    const scritto = await page.evaluate(() => ({ valore: document.getElementById('campo-torace').value, tratti: document.querySelectorAll('.configura__linee .linea__tratto').length, zoom: document.querySelector('.configura__palco').style.getPropertyValue('--zoom') }));
    controlla('computer, tavolo che non arriva: la camicia resta appesa com\'è stata scelta, e nei campi si scrive lo stesso (senza linee né zoom a vuoto)', s.passo === 'misure' && !s.su && !s.tavola && !s.film && s.vesti > 0.99 && scritto.valore === '54' && scritto.tratti === 0 && !scritto.zoom, JSON.stringify({ ...s, ...scritto }));
    await a.contesto.close();
  }

  // ---------------------------------------------------------------- 1. la finestra dei passi
  console.log('La finestra dei passi');
  for (const [nome, opzioni] of FORMATI) {
    const a = await nuovo(opzioni), { page } = a;
    await page.goto(PAGINA, { waitUntil: 'networkidle' });
    await page.waitForTimeout(700);
    const s = await page.evaluate(() => {
      const d = document.getElementById('come-misurare'), r = d.querySelector('.finestra__corpo').getBoundingClientRect();
      return { aperta: d.open, passi: [...d.querySelectorAll('li')].map((x) => x.textContent.trim()), fuoco: document.activeElement?.textContent.trim(), dentro: r.top >= 0 && r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth + 1, h1: document.querySelectorAll('h1').length, largo: document.documentElement.scrollWidth <= innerWidth, tavolo: 'sulTavolo' in document.querySelector('.configura__palco').dataset && document.querySelector('.configura__tavola')?.hidden === false };
    });
    controlla(`${nome}: aprendo la pagina sulle misure la camicia è già sul tavolo e si apre la finestra con i quattro passi, «Inizia» ha il fuoco, sta tutta nello schermo`, s.aperta && s.passi.length === 4 && /camicia che ti sta meglio/.test(s.passi[0]) && /metro/.test(s.passi[2]) && /Inizia/i.test(s.fuoco || '') && s.dentro && s.h1 === 1 && s.largo && (!dati.davanti || s.tavolo), JSON.stringify(s));
    await foto(page, `passi-${nome.replaceAll(' ', '-')}`);
    // sotto la finestra la camicia non saluta: il saluto parte quando la si chiude
    const prima = await page.evaluate(() => [...document.querySelectorAll('.configura__strati img')].map((x) => x.style.transform).join('|') + (document.querySelector('canvas.configura__onda') ? 'onda' : ''));
    await page.keyboard.press('Enter');
    await page.waitForTimeout(500);
    const dopo = await page.evaluate(() => ({ aperta: document.getElementById('come-misurare').open, fermo: !document.documentElement.classList.contains('dialogo-aperto') }));
    controlla(`${nome}: «Inizia» chiude la finestra e la pagina torna a scorrere`, !dopo.aperta && dopo.fermo, JSON.stringify(dopo));
    // si riapre da «Come misurare», e Esc la richiude rimettendo il fuoco sul tasto
    await page.click('[data-apri-passi]');
    await page.waitForTimeout(300);
    const riaperta = await page.evaluate(() => document.getElementById('come-misurare').open);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const chiusa = await page.evaluate(() => ({ aperta: document.getElementById('come-misurare').open, fuoco: document.activeElement?.matches('[data-apri-passi]') }));
    controlla(`${nome}: «Come misurare» la riapre, Esc la chiude e il fuoco torna al tasto`, riaperta && !chiusa.aperta && chiusa.fuoco, JSON.stringify({ riaperta, ...chiusa }));
    controlla(`${nome}: nessun errore, nessun file mancante`, a.errori.length === 0 && a.rotte.length === 0, [...a.errori, ...a.rotte].join(' | ').slice(0, 300));
    void prima;
    await a.contesto.close();
  }
  {
    // sul tavolo la camicia è ferma: non saluta né sotto la finestra né quando si chiude, e non segue la mano
    const a = await nuovo(), { page } = a;
    await page.goto(PAGINA, { waitUntil: 'networkidle' });
    const mossa = () => page.evaluate(() => getComputedStyle(document.querySelector('.configura__posa') || document.body).visibility !== 'hidden' && [...document.querySelectorAll('.configura__posa img')].some((x) => x.style.transform && x.style.transform !== 'none'));
    await page.waitForTimeout(2500);
    const sotto = await mossa();
    await page.click('#come-misurare button[value="inizia"]');
    let poi = false;
    await page.mouse.move(420, 450); await page.mouse.move(640, 470, { steps: 8 });
    for (let k = 0; k < 10 && !poi; k++) { await page.waitForTimeout(150); poi = await mossa(); }
    controlla('computer: sul tavolo la camicia è ferma, sotto la finestra e dopo, anche con il mouse sopra', !sotto && !poi, JSON.stringify({ sotto, poi }));
    await a.contesto.close();
  }

  // ---------------------------------------------------------------- 2. sul palco (computer): il campo fa lo zoom
  console.log('Entrando in un campo: zoom sulla camicia e tratteggio');
  // lo stato del palco e della linea, come lo vede chi guarda
  const stato = (page, m) => page.evaluate((m) => {
    const pal = document.querySelector('.configura__palco'), svg = document.querySelector('.configura__linee');
    const scheda = document.querySelector('.configura__scheda').getBoundingClientRect();
    const tratti = svg ? [...svg.querySelectorAll('.linea__tratto')] : [];
    const visibili = tratti.filter((t) => !t.classList.contains('linea__tratto--nascosto'));
    const box = visibili.map((t) => t.getBoundingClientRect()).filter((r) => r.width + r.height > 0);
    const unione = box.length ? { l: Math.min(...box.map((r) => r.left)), r: Math.max(...box.map((r) => r.right)), t: Math.min(...box.map((r) => r.top)), b: Math.max(...box.map((r) => r.bottom)) } : null;
    const k = svg ? svg.getBoundingClientRect().width / 1800 : 0;          // punti dello schermo per punto del fotogramma (zoom compreso)
    const spessore = visibili[0] ? Number(visibili[0].getAttribute('stroke-width')) * k : 0;
    const ferma = document.querySelector('.configura__tavola'), retro = document.querySelector('.configura__retro');
    const velo = document.querySelector('.configura__velo');
    const dove = [...document.querySelectorAll('.misura__dove')].filter((x) => { const r = x.getBoundingClientRect(); return getComputedStyle(x).display !== 'none' && r.width > 2 && r.height > 2; }).map((x) => x.closest('.misura').dataset.guida);
    return {
      aperta: pal.dataset.guidaAperta, zoom: pal.style.getPropertyValue('--zoom'),
      tavolo: 'sulTavolo' in pal.dataset && !!ferma && !ferma.hidden, velo: velo ? Math.round(Number(getComputedStyle(velo).opacity) * 100) / 100 : -1,
      stessoZoom: !!svg && !!ferma && getComputedStyle(svg).transform === getComputedStyle(ferma).transform,
      tratti: tratti.length, lunghezza: Math.round(tratti.reduce((s, t) => s + t.getTotalLength(), 0)), spessore: Math.round(spessore * 100) / 100,
      inVista: !!unione && unione.l >= -1 && unione.t >= -1 && unione.b <= innerHeight + 1 && unione.r <= scheda.left + 2, unione: unione && Object.fromEntries(Object.entries(unione).map(([a, b]) => [a, Math.round(b)])),
      pezziNascosti: getComputedStyle(document.querySelector('.configura__posa') || document.body).visibility === 'hidden' || !document.querySelector('.configura__posa'),
      dietro: !!retro && !retro.hidden, dove, info: document.querySelectorAll('.misura__info').length,
    };
  }, m);
  for (const [nome, opzioni] of FORMATI.filter((f) => f[2] === 'palco')) {
    const a = await nuovo(opzioni), { page } = a;
    await page.goto(PAGINA + '&senza-passi', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => 'viva' in (document.querySelector('.configura__palco')?.dataset || {}), null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(400);
    const cc = await page.evaluate(() => ({ campi: [...document.querySelectorAll('.misura[data-guida]')].map((m) => m.dataset.guida), info: document.querySelectorAll('.misura__info, #guida-finestra').length }));
    controlla(`${nome}: dodici campi con la guida, nessuna «i» né finestra della guida`, cc.campi.length === 12 && cc.info === 0, JSON.stringify(cc));
    let prima = '';
    for (const misura of MISURE) {
      // una passata del mouse sulla camicia: deve smettere di rispondere appena si entra nel campo
      await page.mouse.move(500, 450); await page.mouse.move(560, 460, { steps: 4 });
      await page.click(`#campo-${misura}`);
      // dopo una misura di dietro la camicia prima torna indietro e si rigira: ci vuole di più
      await page.waitForTimeout(DIETRO.includes(misura) || DIETRO.includes(prima) ? 4500 : 2300);
      prima = misura;
      const s = await stato(page, misura);
      const vuoleDietro = DIETRO.includes(misura);
      controlla(`${nome}: campo ${misura}: sul tavolo, zoom sulla camicia, tratteggio (2,25 punti) tutto in vista accanto al riquadro, nessuna frase sotto il campo${vuoleDietro ? ', camicia girata' : ''}`,
        s.aperta === misura && s.zoom && s.stessoZoom && s.tavolo && s.pezziNascosti && s.dove.length === 0 && (!dati.guide || (s.tratti >= 1 && s.lunghezza > 40 && s.inVista && s.spessore > 1.9 && s.spessore < 2.7)) && (!dati.dietro || s.dietro === vuoleDietro), JSON.stringify(s));
      if (['torace', 'spalla', 'polso', 'lunghezza_manica'].includes(misura)) await foto(page, `palco-${nome.replaceAll(' ', '-')}-${misura}`);
    }
    // Tab: da una misura alla successiva, dello stesso lato, lo zoom scivola senza tornare indietro
    await page.click('#campo-torace');
    // l'ultima misura era lunghezza dietro: la camicia prima si rigira di fronte, ci vuole di più (come sopra)
    await page.waitForTimeout(4500);
    const zoomPrima = (await stato(page, 'torace')).zoom;
    await page.keyboard.press('Tab');
    const campioni = [];
    for (let k = 0; k < 12; k++) { await page.waitForTimeout(100); campioni.push(await page.evaluate(() => document.querySelector('.configura__palco').style.getPropertyValue('--zoom'))); }
    await page.waitForTimeout(1500);
    const dopoTab = await stato(page);
    controlla(`${nome}: con Tab da torace alla misura dopo lo zoom scivola sulla zona nuova, senza tornare indietro`, campioni.every(Boolean) && dopoTab.aperta && dopoTab.aperta !== 'torace' && dopoTab.zoom && dopoTab.zoom !== zoomPrima && dopoTab.tratti >= 1, JSON.stringify({ aperta: dopoTab.aperta, vuoti: campioni.filter((x) => !x).length }));
    // uscendo da un campo: niente zoom, niente linea, niente velo, di fronte; la camicia resta sul tavolo
    await page.click('[data-passo="misure"] .passo__titolo');   // fuori dai campi delle misure
    await page.waitForTimeout(3600);
    const fuori = await stato(page);
    controlla(`${nome}: uscendo da un campo lo zoom torna indietro, la linea e il velo spariscono, la camicia è di fronte, ancora sul tavolo`, !fuori.aperta && !fuori.zoom && fuori.tratti === 0 && !fuori.dietro && fuori.tavolo && fuori.pezziNascosti && fuori.velo <= 0.01 && fuori.dove.length === 0, JSON.stringify(fuori));
    // Esc nel campo chiude la guida; un clic sul campo la riapre
    await page.click('#campo-pancia');
    await page.waitForTimeout(2300);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1500);
    const esc = await stato(page);
    await page.click('#campo-pancia');
    await page.waitForTimeout(2300);
    const riaperta = await stato(page);
    controlla(`${nome}: Esc nel campo chiude lo zoom, un clic sul campo lo riapre`, !esc.aperta && !esc.zoom && riaperta.aperta === 'pancia' && !!riaperta.zoom, JSON.stringify({ esc: esc.aperta || '', zoom: esc.zoom, riaperta: riaperta.aperta }));
    // in fretta da un campo all'altro: resta l'ultimo, una linea sola, di fronte
    for (const m of ['spalla', 'torace', 'lunghezza_dietro', 'polso']) { await page.click(`#campo-${m}`); await page.waitForTimeout(120); }
    await page.waitForTimeout(6500);
    const fretta = await stato(page);
    const gruppi = await page.evaluate(() => document.querySelectorAll('.configura__linee .linea').length);
    controlla(`${nome}: quattro campi di fila in fretta: resta l'ultimo, una linea sola, di fronte, con lo zoom`, fretta.aperta === 'polso' && (!dati.guide || gruppi === 1) && !fretta.dietro && !!fretta.zoom, JSON.stringify({ ...fretta, gruppi }));
    // via dal passo Misure con un campo aperto, di spalle: la camicia torna appesa e risponde di nuovo alla mano
    await page.click('#campo-spalla');
    await page.waitForTimeout(3200);
    await page.click('[data-indietro]');
    await page.waitForTimeout(2600);
    const appesa = await page.evaluate(() => {
      const pal = document.querySelector('.configura__palco'), vis = (x) => !!x && !x.hidden && getComputedStyle(x).visibility !== 'hidden' && Number(getComputedStyle(x).opacity) > 0.01;
      return { tavolo: 'sulTavolo' in pal.dataset, via: 'viaDalTavolo' in pal.dataset, ferma: 'guidaFerma' in pal.dataset, girata: 'girata' in pal.dataset, zoom: pal.style.getPropertyValue('--zoom'),
        livelli: ['tavola', 'stendi', 'nitida', 'retro', 'giro'].filter((n) => [...document.querySelectorAll(`.configura__${n}`)].some((x) => vis(x) && !(n === 'nitida' && !x.classList.contains('configura__nitida--ritaglio')))),
        linee: document.querySelectorAll('.configura__linee .linea__tratto').length, pezzi: getComputedStyle(document.querySelector('.configura__posa') || document.body).visibility !== 'hidden',
        fondo: getComputedStyle(document.querySelector('.configura')).backgroundColor };
    });
    await page.mouse.move(420, 450); await page.mouse.move(600, 470, { steps: 8 });
    await page.waitForTimeout(400);
    const risponde = await page.evaluate(() => [...document.querySelectorAll('.configura__posa img')].some((x) => x.style.transform && x.style.transform !== 'none') || !!document.querySelector('canvas.configura__onda'));
    controlla(`${nome}: tornando a Camicia da un campo di spalle il tavolo sparisce e la camicia è di nuovo appesa, di fronte`, !appesa.tavolo && !appesa.via && !appesa.ferma && !appesa.girata && !appesa.zoom && appesa.livelli.length === 0 && appesa.linee === 0 && appesa.pezzi, JSON.stringify(appesa));
    controlla(`${nome}: tornata appesa, la camicia risponde di nuovo alla mano`, risponde);
    controlla(`${nome}: nessun errore, nessun file mancante`, a.errori.length === 0 && a.rotte.length === 0, [...a.errori, ...a.rotte].join(' | ').slice(0, 300));
    await a.contesto.close();
  }

  // ---------------------------------------------------------------- 2b. le tre misure dello zoom e la rete lenta
  console.log('Tre misure dello zoom, rete lenta');
  {
    const scale = {};
    for (const v of ['a', 'b', 'c', '']) {
      const a = await nuovo(), { page } = a;
      await page.goto(PAGINA + `&senza-passi${v ? '&zoom=' + v : ''}`, { waitUntil: 'networkidle' });
      await page.click('#campo-polso');
      await page.waitForTimeout(2300);
      const z = await page.evaluate(() => document.querySelector('.configura__palco').style.getPropertyValue('--zoom'));
      scale[v || 'normale'] = Number((z.match(/scale\(([\d.]+)\)/) || [])[1] || 0);
      await a.contesto.close();
    }
    controlla('?zoom=a, b, c: tre ingrandimenti diversi, dal più leggero al più forte (polso); senza niente, il forte', scale.a > 1 && scale.a <= 1.9 && scale.b > scale.a && scale.c > scale.b && scale.normale === scale.c, JSON.stringify(scale));
  }
  {
    // il velo sul tavolo: tre misure (?velo=a niente, b leggero, c come sulla parete); senza niente nell'indirizzo è
    // quello forte, scelto dal proprietario il 2026-12-04 («Velo forte»)
    const veli = {};
    for (const v of ['a', 'b', 'c', '']) {
      const a = await nuovo(), { page } = a;
      await page.goto(PAGINA + `&senza-passi${v ? '&velo=' + v : ''}`, { waitUntil: 'networkidle' });
      await page.click('#campo-torace');
      await page.waitForTimeout(2600);
      veli[v || 'normale'] = (await stato(page)).velo;
      await a.contesto.close();
    }
    controlla('?velo=a, b, c: niente, leggero (0,25), forte (0,6); senza niente, il velo forte', !dati.vuoto || (veli.a < 0.01 && Math.abs(veli.b - 0.25) < 0.03 && Math.abs(veli.c - 0.6) < 0.03 && Math.abs(veli.normale - 0.6) < 0.03), JSON.stringify(veli));
  }
  {
    // il campo aperto prima che arrivino i pezzi della camicia: quando arrivano, la camicia non saluta né segue la mano
    const a = await nuovo(), { page } = a;
    await page.route(/\/camicia\/leggera\/.*\.webp/, async (r) => { await new Promise((f) => setTimeout(f, 3500)); await r.continue(); });
    await page.goto(PAGINA + '&senza-passi', { waitUntil: 'domcontentloaded' });
    await page.click('#campo-torace');
    await page.waitForFunction(() => 'viva' in (document.querySelector('.configura__palco')?.dataset || {}), null, { timeout: 20000 }).catch(() => {});
    const mossa = () => page.evaluate(() => [...document.querySelectorAll('.configura__strati img')].some((x) => x.style.transform && x.style.transform !== 'none'));
    let mai = true;
    for (let k = 0; k < 10; k++) { await page.waitForTimeout(150); if (await mossa()) mai = false; }
    await page.mouse.move(420, 450); await page.mouse.move(640, 470, { steps: 8 });
    for (let k = 0; k < 6; k++) { await page.waitForTimeout(120); if (await mossa()) mai = false; }
    controlla('computer, rete lenta: il campo aperto prima della camicia la tiene ferma anche quando arriva', mai);
    await a.contesto.close();
  }
  {
    // la camicia da dietro che non arriva: il campo dopo fa il suo zoom lo stesso, uscendo la camicia risponde
    const a = await nuovo(), { page } = a;
    await page.route(/\/camicia\/tavolo\/dietro.*\.webp/, async (r) => { await new Promise((f) => setTimeout(f, 15000)); await r.continue().catch(() => {}); });
    await page.goto(PAGINA + '&senza-passi', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => 'viva' in (document.querySelector('.configura__palco')?.dataset || {}), null, { timeout: 15000 }).catch(() => {});
    await page.click('#campo-spalla');
    await page.waitForTimeout(1500);
    const gira = await rotellaOra(page);
    await foto(page, 'rotella-computer-giro');
    controlla('computer, retro che non arriva: mentre la camicia aspetta di girarsi c\'è la rotella con la sua frase, in vista e fuori dal modulo',
      gira.palco && gira.filo && gira.frase === FRASE && gira.ruolo === 'status' && gira.inVista && gira.libera && gira.fuoriScheda, JSON.stringify(gira));
    await page.click('#campo-torace');
    await page.waitForTimeout(2500);
    const torace = await stato(page), dopoGiro = await rotellaOra(page);
    controlla('computer, retro che non arriva: il campo del torace fa lo zoom e disegna la sua linea', torace.aperta === 'torace' && !!torace.zoom && torace.tratti >= 1, JSON.stringify(torace));
    controlla('computer, retro che non arriva: passando a una misura davanti la rotella se ne va', !dopoGiro.palco, JSON.stringify(dopoGiro));
    await page.click('#campo-spalla');                          // di nuovo ad aspettare il retro, e via dal passo
    // (prima lo zoom torna indietro, e finché qualcosa si muove non è un'attesa: la rotella arriva dopo)
    await page.waitForFunction(() => [...document.querySelectorAll('.guida__attesa')].some((x) => !x.hidden), null, { timeout: 5000 }).catch(() => {});
    const ancora = await rotellaOra(page);
    await page.click('[data-indietro]');                        // via dal passo Misure: la camicia torna appesa
    await page.waitForTimeout(2500);
    const tornato = await rotellaOra(page);
    controlla('computer, retro che non arriva: tornando a Camicia con la rotella accesa, la rotella si spegne', ancora.palco && !tornato.palco, JSON.stringify({ ancora: ancora.palco, tornato: tornato.palco }));
    await page.mouse.move(420, 450); await page.mouse.move(640, 470, { steps: 8 });
    await page.waitForTimeout(300);
    const risponde = await page.evaluate(() => getComputedStyle(document.querySelector('.configura__posa') || document.body).visibility !== 'hidden' && ([...document.querySelectorAll('.configura__posa img')].some((x) => x.style.transform && x.style.transform !== 'none') || !!document.querySelector('canvas.configura__onda')));
    controlla('computer, retro che non arriva: tornando a Camicia la camicia è appesa e risponde alla mano', risponde);
    await a.contesto.close();
  }

  {
    // da Spalla a una misura davanti mentre il retro si sta ancora scaricando: la camicia non deve girarsi dopo
    const a = await nuovo(), { page } = a;
    await page.route(/\/camicia\/tavolo\/dietro.*\.webp/, async (r) => { await new Promise((f) => setTimeout(f, 2000)); await r.continue().catch(() => {}); });
    await page.goto(PAGINA + '&senza-passi', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => 'viva' in (document.querySelector('.configura__palco')?.dataset || {}), null, { timeout: 15000 }).catch(() => {});
    await page.click('#campo-spalla');
    await page.waitForTimeout(700);
    await page.click('#campo-torace');
    await page.waitForTimeout(5000);
    const s = await stato(page);
    controlla('computer: da Spalla al Torace mentre il retro arriva: la camicia resta di fronte sotto la linea del torace', s.aperta === 'torace' && !s.dietro && s.tratti >= 1, JSON.stringify(s));
    // la frase che compare sotto il campo non sposta il modulo
    const y0 = await page.evaluate(() => document.getElementById('campo-bacino').getBoundingClientRect().top);
    await page.click('#campo-pancia');
    await page.waitForTimeout(400);
    const y1 = await page.evaluate(() => document.getElementById('campo-bacino').getBoundingClientRect().top);
    controlla('computer: entrando in un campo gli altri campi non si spostano', Math.abs(y1 - y0) < 1, JSON.stringify({ y0, y1 }));
    await a.contesto.close();
  }

  {
    // la camicia da dietro che non c'è affatto (revisione del 2026-12-04): niente camicia ingrigita senza linea, il
    // campo si compila, i campi davanti funzionano, e quando la rete torna il campo di spalle la chiede di nuovo
    const a = await nuovo(), { page } = a;
    await page.route(/\/camicia\/tavolo\/dietro[^/]*\.webp/, (r) => r.abort());
    await page.goto(PAGINA + '&senza-passi', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => 'viva' in (document.querySelector('.configura__palco')?.dataset || {}), null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1200);
    await page.click('#campo-spalla');
    await page.waitForTimeout(2500);
    await page.keyboard.type('46');
    const rotto = { ...(await stato(page)), rotella: (await rotellaOra(page)).palco, bianca: await page.evaluate(() => 'guidaBianca' in document.querySelector('.configura__palco').dataset), valore: await page.inputValue('#campo-spalla') };
    controlla('computer, retro che non c\'è: nel campo «Spalla» la camicia resta davanti com\'è, senza velo, senza linea e senza rotella, e il campo si compila',
      !rotto.aperta && !rotto.bianca && rotto.velo < 0.02 && rotto.tratti === 0 && !rotto.rotella && !rotto.dietro && rotto.valore === '46', JSON.stringify({ aperta: rotto.aperta, bianca: rotto.bianca, velo: rotto.velo, tratti: rotto.tratti, rotella: rotto.rotella, valore: rotto.valore }));
    await page.click('#campo-torace');
    await page.waitForFunction(() => document.querySelector('.configura__linee .linea__tratto'), null, { timeout: 8000 }).catch(() => {});
    const davanti = await stato(page);
    controlla('computer, retro che non c\'è: un campo davanti fa lo zoom e la sua linea', davanti.aperta === 'torace' && davanti.tratti >= 1, JSON.stringify({ aperta: davanti.aperta, tratti: davanti.tratti }));
    await page.unroute(/\/camicia\/tavolo\/dietro[^/]*\.webp/);
    await page.click('#campo-spalla');
    await page.waitForFunction(() => document.querySelector('.configura__palco').dataset.guidaAperta === 'spalla' && document.querySelector('.configura__linee .linea__tratto'), null, { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(300);
    const torna = await stato(page);
    controlla('computer, retro che non c\'era: tornata la rete, «Spalla» chiede di nuovo la camicia da dietro, la gira e disegna la linea', torna.aperta === 'spalla' && torna.dietro && torna.tratti >= 1, JSON.stringify({ aperta: torna.aperta, dietro: torna.dietro, tratti: torna.tratti }));
    await a.contesto.close();
  }
  {
    // le linee che non arrivano: la rotella c'è finché si resta nel campo, uscendo dal campo si spegne (prima restava
    // accesa, e la guida si apriva più tardi su un campo già lasciato), e tornando a Camicia non resta sulla camicia
    const a = await nuovo(), { page } = a;
    await lento(page, /\/camicia\/tavolo\/guide[^/]*\.json/, 120000);
    await page.goto(PAGINA + '&senza-passi', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => 'viva' in (document.querySelector('.configura__palco')?.dataset || {}), null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1200);
    await page.click('#campo-torace');
    await page.waitForTimeout(1500);
    const dentro = { ...(await rotellaOra(page)), aperta: (await stato(page)).aperta || '' };
    await foto(page, 'rotella-computer-linee');
    await page.locator('[data-passo="misure"] .passo__titolo').click();
    await page.waitForTimeout(800);
    const fuori = await rotellaOra(page);
    await page.click('#campo-polso');
    await page.waitForTimeout(1500);
    const rientro = await rotellaOra(page);
    await page.click('[data-indietro]');
    await page.waitForTimeout(2500);
    const appesa = { ...(await rotellaOra(page)), ...(await palcoOra(page)) };
    controlla('computer, linee che non arrivano: nel campo c\'è la rotella (con la frase, in vista, fuori dal modulo) e nessuna linea a metà',
      dentro.palco && dentro.frase === FRASE && dentro.inVista && dentro.libera && dentro.fuoriScheda && !dentro.aperta, JSON.stringify(dentro));
    controlla('computer, linee che non arrivano: uscendo dal campo la rotella si spegne, rientrando in un altro campo torna', !fuori.palco && rientro.palco, JSON.stringify({ fuori: fuori.palco, rientro: rientro.palco }));
    controlla('computer, linee che non arrivano: tornando a Camicia niente rotella sulla camicia appesa', !appesa.palco && !appesa.su && appesa.passo === 'camicia', JSON.stringify({ rotella: appesa.palco, su: appesa.su, passo: appesa.passo }));
    controlla('computer, linee che non arrivano: nessun errore', a.errori.length === 0, a.errori.join(' | ').slice(0, 300));
    await a.contesto.close();
  }

  {
    // aperta col tablet in verticale e poi girato: lo zoom usa la camicia nitida lo stesso
    const a = await nuovo({ viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }), { page } = a;
    await page.goto(PAGINA + '&senza-passi', { waitUntil: 'networkidle' });
    await page.waitForTimeout(3500);
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.waitForTimeout(1500);
    await page.locator('#campo-polso').tap();
    await page.waitForTimeout(3500);
    const n = await page.evaluate(() => ({ palco: getComputedStyle(document.querySelector('.configura__palco')).position, nitida: [...document.querySelectorAll('.configura__nitida')].some((x) => !x.hidden), ritaglio: !!document.querySelector('.configura__nitida--ritaglio') }));
    controlla('tablet girato da verticale a orizzontale: lo zoom usa la camicia nitida', n.palco === 'sticky' && (!n.ritaglio || n.nitida), JSON.stringify(n));
    await a.contesto.close();
  }

  // ---------------------------------------------------------------- 3. sopra il campo (telefono, tablet)
  // toccare un campo: se il riquadro lo copre, come farebbe chi guarda, prima si tocca il riquadro (che si chiude)
  const tocca = async (page, sel) => {
    await page.locator(sel).scrollIntoViewIfNeeded();
    const coperto = await page.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e?.closest('.misura-lente'); }, sel);
    // (il riquadro può chiudersi da sé un attimo dopo: allora non c'è più niente da toccare)
    const b = coperto ? await page.locator('.misura-lente').boundingBox() : null;
    if (b) { await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await page.waitForTimeout(150); }
    await page.locator(sel).tap();
  };
  console.log('Telefono e tablet: il riquadro con lo zoom sopra il campo');
  for (const [nome, opzioni] of FORMATI.filter((f) => f[2] === 'finestra')) {
    const a = await nuovo(opzioni), { page } = a;
    await page.goto(PAGINA + '&senza-passi', { waitUntil: 'networkidle' });
    await page.waitForTimeout(600);
    for (const misura of MISURE) {
      await tocca(page, `#campo-${misura}`);
      await page.waitForTimeout(1500);
      // sul sito vero, alla prima misura di spalle, il retro arriva dalla rete: si aspetta la linea fino a 3 s in più
      if (dati.guide) await page.waitForFunction(() => document.querySelector('.misura-lente:not([hidden]) .linea__tratto'), null, { timeout: 3000 }).catch(() => {});
      const s = await page.evaluate((m) => {
        const c = document.querySelector('.misura-lente'), campo = document.getElementById(`campo-${m}`).getBoundingClientRect();
        const r = c && !c.hidden ? c.getBoundingClientRect() : null;
        const t = document.querySelector('[data-testata]'), tr = t?.getBoundingClientRect();
        const sottoTestata = !!r && !(tr && t.dataset.stato !== 'via' && tr.bottom > 0 && r.top < tr.bottom - 1);
        const capi = c ? [...c.querySelectorAll('.linea__capo')].map((x) => x.getBoundingClientRect()) : [];
        const capiDentro = !!r && capi.every((q) => q.left >= r.left - 1 && q.right <= r.right + 1 && q.top >= r.top - 1 && q.bottom <= r.bottom + 1);
        const im = c?.querySelector('image');
        const dove = [...document.querySelectorAll('.misura__dove')].filter((x) => { const r = x.getBoundingClientRect(); return getComputedStyle(x).display !== 'none' && r.width > 2 && r.height > 2; }).map((x) => x.closest('.misura').dataset.guida);
        return {
          lente: !!r, sopra: !!r && r.bottom <= campo.top + 1, sottoTestata, capiDentro, inVista: !!r && r.top >= -1 && campo.bottom <= innerHeight + 1, largo: document.documentElement.scrollWidth <= innerWidth,
          tratti: c ? c.querySelectorAll('.linea__tratto').length : 0, retro: /dietro/.test(im?.getAttribute('href') || ''), dove, palco: document.querySelector('.configura__palco').style.getPropertyValue('--zoom'),
        };
      }, misura);
      controlla(`${nome}: campo ${misura}: sopra il campo il riquadro con lo zoom e il tratteggio, in vista con il campo; nessuna frase sotto`,
        s.lente && s.sopra && s.inVista && s.sottoTestata && s.capiDentro && s.largo && !s.palco && s.dove.length === 0 && (!dati.guide || (s.tratti >= 1 && (!dati.dietro || s.retro === DIETRO.includes(misura)))), JSON.stringify(s));
      if (['torace', 'spalla', 'polso'].includes(misura)) await foto(page, `lente-${nome.replaceAll(' ', '-')}-${misura}`);
    }
    // risalendo: dal polso al giro collo, e un campo appena sotto il bordo alto dello schermo
    for (const [da, a2] of [['polso', 'giro_collo'], ['lunghezza_davanti', 'torace']]) {
      await tocca(page, `#campo-${da}`);
      await page.waitForTimeout(900);
      if (da === 'lunghezza_davanti') await page.evaluate(() => { const b = document.getElementById('campo-torace'); scrollBy(0, b.getBoundingClientRect().top - 90); });
      await page.waitForTimeout(600);
      await tocca(page, `#campo-${a2}`);
      await page.waitForTimeout(1500);
      const su = await page.evaluate(() => {
        const c = document.querySelector('.misura-lente:not([hidden])')?.getBoundingClientRect();
        const t = document.querySelector('[data-testata]'), tr = t?.getBoundingClientRect();
        const limite = tr && t.dataset.stato !== 'via' && tr.bottom > 0 ? tr.bottom : 0;
        return { cima: c && Math.round(c.top), fondo: c && Math.round(c.bottom), limite: Math.round(limite), alto: innerHeight };
      });
      controlla(`${nome}: risalendo da ${da} a ${a2} il riquadro è tutto in vista, sotto la testata`, su.cima != null && su.cima >= su.limite - 1 && su.fondo <= su.alto + 1, JSON.stringify(su));
    }
    // un tocco sul riquadro lo chiude e lascia la scrittura nel campo aperto (non in un campo nascosto sotto)
    await tocca(page, '#campo-torace');
    await page.waitForTimeout(1300);
    const box = await page.locator('.misura-lente').boundingBox();
    if (box) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(400);
    const dopoTocco = await page.evaluate(() => ({ fuoco: document.activeElement?.id, lente: !!document.querySelector('.misura-lente:not([hidden])') }));
    controlla(`${nome}: un tocco sul riquadro lo chiude e lascia la scrittura nel campo aperto`, dopoTocco.fuoco === 'campo-torace' && !dopoTocco.lente, JSON.stringify(dopoTocco));
    await tocca(page, '[data-passo="misure"] .passo__titolo');
    await page.waitForTimeout(700);
    const via = await page.evaluate(() => ({ lente: !!document.querySelector('.misura-lente:not([hidden])'), dove: [...document.querySelectorAll('.misura__dove')].filter((x) => { const r = x.getBoundingClientRect(); return getComputedStyle(x).display !== 'none' && r.width > 2 && r.height > 2; }).length }));
    controlla(`${nome}: uscendo dalle misure il riquadro sparisce`, !via.lente && via.dove === 0, JSON.stringify(via));
    if (VICINO) { const r = await rotellaOra(page); controlla(`${nome}: con la rete buona, di campo in campo, la rotella non è comparsa mai`, r.volte === 0 && !r.lente && !r.palco, JSON.stringify(r)); }
    controlla(`${nome}: nessun errore, nessun file mancante`, a.errori.length === 0 && a.rotte.length === 0, [...a.errori, ...a.rotte].join(' | ').slice(0, 300));
    await a.contesto.close();
  }
  // ciò che serve per girare la camicia si scarica prima che serva (proprietario, 2026-12-04: la prima volta che la
  // camicia si girava c'era da aspettare): senza toccare nessun campo di spalle, retro e video del giro sono già chiesti
  for (const [nome, opzioni, conVideo] of [['computer', {}, true], ['telefono', TELEFONO, false]]) {
    const a = await nuovo(opzioni), { page } = a;
    const chiesti = [];
    page.on('request', (r) => { const u = r.url(); if (/\/camicia\/tavolo\//.test(u)) chiesti.push(u.split('/').pop().split('?')[0]); });
    await page.goto(PAGINA + '&senza-passi', { waitUntil: 'networkidle' });
    await page.waitForFunction((v) => { const n = performance.getEntriesByType('resource').map((e) => e.name); return n.some((x) => /tavolo\/dietro[^/]*\.webp/.test(x)) && (v ? n.some((x) => /tavolo\/giro[^/]*\.mp4/.test(x)) && n.some((x) => /tavolo\/ritorno[^/]*\.mp4/.test(x)) : n.some((x) => /tavolo\/davanti\.webp/.test(x))); }, conVideo, { timeout: 12000 }).catch(() => {});
    await page.waitForTimeout(400);
    const retro = chiesti.some((x) => /^dietro(-2x)?\.webp$/.test(x)), giro = chiesti.some((x) => /^giro/.test(x)), ritorno = chiesti.some((x) => /^ritorno/.test(x));
    // (sul telefono il riquadro mostra il fotogramma intero, davanti.webp, non la fascia verticale del palco)
    const intero = chiesti.includes('davanti.webp');
    controlla(`${nome}: senza toccare un campo, ${conVideo ? 'la camicia da dietro e i video del giro e del ritorno sono già stati chiesti' : 'le due immagini del riquadro (davanti e dietro) sono già state chieste, e i video del giro no (lì non servono)'}`,
      retro && (conVideo ? giro && ritorno : intero && !giro && !ritorno), JSON.stringify([...new Set(chiesti)]));
    // (le viste nitide del palco: accanto ai campi sì, sul telefono no finché un riquadro non le chiede)
    controlla(`${nome}: le viste nitide per lo zoom ${conVideo ? 'sono già state chieste' : 'non si scaricano prima che un riquadro le chieda'}`, chiesti.some((x) => /nitida/.test(x)) === conVideo, JSON.stringify([...new Set(chiesti)].filter((x) => /nitida/.test(x))));
    if (conVideo) {
      // e allora il primo giro parte subito: niente rotella, e la camicia è di spalle con la sua linea
      await page.click('#campo-spalla');
      // (si aspetta la linea: arriva a camicia girata e a zoom quasi finito)
      await page.waitForFunction(() => document.querySelector('.configura__linee .linea__tratto'), null, { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(300);
      const s = await stato(page), r = await rotellaOra(page);
      controlla('computer: il primo giro parte senza attesa (niente rotella), e la camicia è di spalle con la linea della spalla', s.aperta === 'spalla' && s.dietro && s.tratti >= 1 && !r.palco && (!VICINO || r.volte === 0), JSON.stringify({ aperta: s.aperta, dietro: s.dietro, tratti: s.tratti, rotella: r.palco, volte: r.volte }));
    }
    controlla(`${nome}, scaricare prima: nessun errore, nessun file mancante`, a.errori.length === 0 && a.rotte.length === 0, [...a.errori, ...a.rotte].join(' | ').slice(0, 300));
    await a.contesto.close();
  }
  {
    // chi ha chiesto di risparmiare dati non scarica niente prima: lì, se serve, c'è la rotella
    const a = await nuovo(), { page } = a;
    await page.addInitScript(() => { Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true }); });
    const chiesti = [];
    page.on('request', (r) => { const u = r.url(); if (/\/camicia\/tavolo\//.test(u)) chiesti.push(u.split('/').pop().split('?')[0]); });
    // fermi sul passo Camicia: del tavolo non si scarica niente, né immagini né video (revisione del 2026-12-04: le
    // viste nitide partivano lo stesso)
    await page.goto(CONFIGURATORE + '?senza-passi', { waitUntil: 'networkidle' });
    await page.waitForTimeout(4000);
    const fermi = [...new Set(chiesti)];
    controlla('computer, risparmio dati: fermi sul passo Camicia non si scarica niente del tavolo (né immagini né video)', fermi.every((x) => /\.json$/.test(x)), JSON.stringify(fermi));
    // entrati nelle Misure arriva ciò che serve lì (la camicia stesa, la sua vista nitida), non ciò che servirà forse
    chiesti.length = 0;
    await page.goto(PAGINA + '&senza-passi', { waitUntil: 'networkidle' });
    await page.waitForTimeout(4000);
    controlla('computer, risparmio dati: retro e video del giro non si scaricano prima che servano', chiesti.some((x) => /^davanti/.test(x)) && !chiesti.some((x) => /^(dietro[^/]*\.webp|giro|ritorno)/.test(x)), JSON.stringify([...new Set(chiesti)]));
    // e quando servono arrivano: la camicia si gira e la linea della spalla c'è
    await page.click('#campo-spalla');
    await page.waitForFunction(() => document.querySelector('.configura__linee .linea__tratto'), null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(300);
    const s = await stato(page);
    controlla('computer, risparmio dati: il primo campo di spalle scarica allora ciò che serve, e la camicia è di spalle con la sua linea', s.aperta === 'spalla' && s.dietro && s.tratti >= 1 && chiesti.some((x) => /^dietro(-2x)?\.webp$/.test(x)) && chiesti.some((x) => /^dietro-nitida/.test(x)), JSON.stringify({ aperta: s.aperta, dietro: s.dietro, tratti: s.tratti, chiesti: [...new Set(chiesti)] }));
    controlla('computer, risparmio dati: nessun errore', a.errori.length === 0, a.errori.join(' | ').slice(0, 300));
    await a.contesto.close();
  }
  // ---- dalla revisione indipendente del 2026-12-04 (segnalazioni 7, 8, 9 e ciò che si scarica in anticipo)
  {
    // fermi sul passo Camicia si scarica solo ciò che serve a «Continua» (la camicia stesa, il film, le linee); viste
    // nitide, camicia da dietro e video del giro partono quando la camicia va sul tavolo
    const a = await nuovo(), { page } = a;
    const chiesti = [];
    page.on('request', (r) => { const u = r.url(); if (/\/camicia\/tavolo\//.test(u)) chiesti.push(u.split('/').pop().split('?')[0]); });
    await page.goto(CONFIGURATORE + '?senza-passi', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => performance.getEntriesByType('resource').some((e) => /tavolo\/stendi[^/]*\.mp4/.test(e.name)), null, { timeout: 12000 }).catch(() => {});
    await page.waitForTimeout(2500);
    const fermi = [...new Set(chiesti)];
    controlla('computer, fermi sul passo Camicia: si scaricano la camicia stesa e il film, non ancora la camicia da dietro, i video del giro e le viste nitide',
      fermi.some((x) => /^davanti(-2x)?\.webp$/.test(x)) && fermi.some((x) => /^stendi/.test(x)) && !fermi.some((x) => /^(dietro|giro|ritorno)|nitida/.test(x)), JSON.stringify(fermi));
    await a.contesto.close();
  }
  {
    // chi entra in un campo mentre il film va vede subito la finestra dei passi, prima di scrivere: non gli si apre
    // sopra a metà di un numero. Chiusa, è nel suo campo, e a film finito la finestra non torna
    const a = await nuovo(), { page } = a;
    await page.goto(CONFIGURATORE, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => 'viva' in (document.querySelector('.configura__palco')?.dataset || {}), null, { timeout: 15000 }).catch(() => {});
    await scegliTessuto(page);
    await avanti(page);
    const c = await segui(page, 60, (s) => s.film && s.tempo > 0.1);
    const partito = c[c.length - 1];
    await page.click('#campo-torace');
    await page.waitForTimeout(250);
    const subito = { ...(await palcoOra(page)), valore: await page.inputValue('#campo-torace') };
    await page.click('#come-misurare button[value="inizia"]');
    await page.waitForTimeout(300);
    await page.keyboard.type('54');
    // il film finisce dopo: la finestra non si riapre, il numero è intero, e il campo ha il suo zoom con la linea
    await page.waitForFunction(() => document.querySelector('.configura__linee .linea__tratto'), null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(600);
    const poi = { ...(await palcoOra(page)), valore: await page.inputValue('#campo-torace'), fuoco: await page.evaluate(() => document.activeElement?.id || ''), aperta: (await stato(page)).aperta || '' };
    controlla('computer: chi entra in un campo mentre il film va vede subito la finestra dei passi (non gli si apre sopra mentre scrive)', partito.film && !partito.finestra && subito.finestra && subito.valore === '', JSON.stringify({ partito: corto([partito]), subito: corto([subito]), valore: subito.valore }));
    controlla('computer: chiusa la finestra si è nel campo scelto, il numero si scrive intero, a film finito la finestra non torna e il campo ha la sua linea', !poi.finestra && poi.valore === '54' && poi.fuoco === 'campo-torace' && poi.aperta === 'torace' && poi.su, JSON.stringify({ finestra: poi.finestra, valore: poi.valore, fuoco: poi.fuoco, aperta: poi.aperta, su: poi.su }));
    controlla('computer, campo durante il film: nessun errore', a.errori.length === 0, a.errori.join(' | ').slice(0, 300));
    await a.contesto.close();
  }
  {
    // il telefono girato mentre il film va: il film del formato di prima smette, e resta la camicia stesa
    const a = await nuovo(TELEFONO), { page } = a;
    await page.goto(CONFIGURATORE + '?senza-passi', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => 'viva' in (document.querySelector('.configura__palco')?.dataset || {}), null, { timeout: 15000 }).catch(() => {});
    await scegliTessuto(page, true);
    await avanti(page, true);
    const c = await segui(page, 60, (s) => s.film && s.tempo > 0.15);
    const partito = c[c.length - 1];
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(700);
    const girato = await palcoOra(page);
    const quale = await page.evaluate(() => { const f = document.querySelector('.configura__stendi'); return { film: f ? f.currentSrc.split('/').pop().split('?')[0] : '', nascosto: !f || f.hidden }; });
    controlla('telefono girato mentre il film va: il film della fascia verticale smette subito, e sul tavolo resta la camicia stesa', partito.film && !girato.film && girato.su && girato.tavola && quale.nascosto, JSON.stringify({ partito: corto([partito]), girato: corto([girato]), ...quale }));
    controlla('telefono girato mentre il film va: nessun errore', a.errori.length === 0, a.errori.join(' | ').slice(0, 300));
    await a.contesto.close();
  }
  {
    // le linee che non arrivano affatto: la camicia resta com'è, senza velo e senza giro (ingrigita o girata per non
    // mostrare niente sembrerebbe un guasto), e nei campi si scrive
    const a = await nuovo(), { page } = a;
    await page.route(/\/camicia\/tavolo\/guide[^/]*\.json/, (r) => r.abort());
    await page.goto(PAGINA + '&senza-passi', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => 'viva' in (document.querySelector('.configura__palco')?.dataset || {}), null, { timeout: 15000 }).catch(() => {});
    await page.waitForFunction(() => !document.querySelector('.configura__tavola')?.hidden, null, { timeout: 15000 }).catch(() => {});
    const visti = [];
    for (const m of ['torace', 'spalla']) {
      await page.click(`#campo-${m}`);
      await page.waitForTimeout(1800);
      await page.keyboard.type('44');
      visti.push({ m, ...(await page.evaluate(() => { const d = document.querySelector('.configura__palco').dataset; return { velo: 'guidaBianca' in d, aperta: 'guidaAperta' in d, girata: 'girata' in d, zoom: !!document.querySelector('.configura__palco').style.getPropertyValue('--zoom') }; })), rotella: (await rotellaOra(page)).palco, valore: await page.inputValue(`#campo-${m}`) });
    }
    controlla('computer, linee che non arrivano affatto: nessun velo sulla camicia, nessun giro, nessuno zoom, nessuna rotella rimasta, e nei campi si scrive',
      visti.every((v) => !v.velo && !v.aperta && !v.girata && !v.zoom && !v.rotella && v.valore === '44'), JSON.stringify(visti));
    await a.contesto.close();
  }
  // la prova della rotella (?rotella): per farla vedere a chi ha la rete buona, la prima volta si aspetta tre secondi
  {
    const a = await nuovo(), { page } = a;
    await page.goto(CONFIGURATORE + '?rotella', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => 'viva' in (document.querySelector('.configura__palco')?.dataset || {}), null, { timeout: 15000 }).catch(() => {});
    await scegliTessuto(page);
    await avanti(page);
    const c = await segui(page, 60, (s) => s.finestra);
    const conRotella = c.filter((s) => s.rotella).length, poiFilm = c.findIndex((s) => s.film) > c.findIndex((s) => s.rotella);
    controlla('computer, ?rotella: dopo «Continua» la rotella per circa tre secondi, poi il film e la finestra', conRotella >= 10 && conRotella <= 26 && poiFilm && c[c.length - 1].finestra && !c[c.length - 1].rotella && c.every((s) => !(s.rotella && s.film)), corto(c));
    await page.click('#come-misurare button[value="inizia"]');
    await page.waitForTimeout(900);
    await page.click('#campo-spalla');
    await page.waitForTimeout(1500);
    const gira = { ...(await rotellaOra(page)), dietro: (await stato(page)).dietro };
    await page.waitForFunction(() => document.querySelector('.configura__linee .linea__tratto'), null, { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(300);
    const girata = { ...(await rotellaOra(page)), ...(await stato(page)) };
    controlla('computer, ?rotella: al primo campo di spalle la rotella, poi la camicia si gira e compare la linea', gira.palco && !gira.dietro && !girata.palco && girata.dietro && girata.aperta === 'spalla' && girata.tratti >= 1, JSON.stringify({ gira: { palco: gira.palco, dietro: gira.dietro }, girata: { palco: girata.palco, dietro: girata.dietro, aperta: girata.aperta } }));
    const volte = girata.volte;
    await page.click('#campo-torace');
    await page.waitForTimeout(3000);
    await page.click('#campo-spalla');
    await page.waitForFunction(() => document.querySelector('.configura__palco').dataset.guidaAperta === 'spalla' && document.querySelector('.configura__linee .linea__tratto'), null, { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(300);
    const seconda = { ...(await rotellaOra(page)), ...(await stato(page)) };
    controlla('computer, ?rotella: la seconda volta la camicia si gira subito, senza rotella', seconda.volte === volte && seconda.dietro && seconda.aperta === 'spalla', JSON.stringify({ prima: volte, dopo: seconda.volte, dietro: seconda.dietro, aperta: seconda.aperta }));
    controlla('computer, ?rotella: nessun errore', a.errori.length === 0 && a.rotte.length === 0, [...a.errori, ...a.rotte].join(' | ').slice(0, 300));
    await a.contesto.close();
  }
  // «Indietro» e subito «Continua» mentre la camicia si sta girando (revisione del 2026-12-04): il giro di prima non
  // conta più. Durante il film non c'è sopra né il giro né il ritorno, e alla fine la camicia è davanti in su
  for (const dopo of [150, 700]) {
    const a = await nuovo(), { page } = a;
    await page.goto(CONFIGURATORE, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => 'viva' in (document.querySelector('.configura__palco')?.dataset || {}), null, { timeout: 15000 }).catch(() => {});
    await scegliTessuto(page);
    await avanti(page);
    await segui(page, 45, (s) => s.finestra);
    await page.click('#come-misurare button[value="inizia"]');
    await page.waitForTimeout(900);
    await page.click('#campo-spalla');
    // il giro è cominciato: il suo video è in vista e sta andando
    await page.waitForFunction(() => [...document.querySelectorAll('.configura__giro')].some((v) => !v.hidden && !v.paused && v.currentTime > 0.1), null, { timeout: 8000 }).catch(() => {});
    await indietro(page);
    await page.waitForTimeout(dopo);
    await avanti(page);
    const giroOra = () => page.evaluate(() => {
      const pal = document.querySelector('.configura__palco'), vis = (x) => !!x && !x.hidden && getComputedStyle(x).visibility !== 'hidden' && Number(getComputedStyle(x).opacity) > 0.01;
      const film = document.querySelector('.configura__stendi');
      return { film: vis(film) && !film.paused, giro: [...document.querySelectorAll('.configura__giro')].some((v) => vis(v)), retro: vis(document.querySelector('.configura__retro')), girata: 'girata' in pal.dataset, su: 'sulTavolo' in pal.dataset, tavola: vis(document.querySelector('.configura__tavola')), passo: document.querySelector('.passo:not([hidden])')?.dataset.passo };
    });
    const c = [];
    for (let k = 0; k < 30; k++) { await page.waitForTimeout(150); c.push(await giroOra()); }
    const fine = c[c.length - 1], colFilm = c.filter((s) => s.film);
    const scrive = (c) => JSON.stringify(c.map((s) => `${s.su ? 'T' : '-'}${s.film ? 'F' : ''}${s.giro ? 'G' : ''}${s.retro ? 'D' : ''}${s.tavola ? 'I' : ''}`).join(' '));
    controlla(`computer, «Indietro» e dopo ${dopo} ms «Continua» mentre la camicia si gira: sopra il film non c'è né il giro né la camicia di spalle`, colFilm.length >= 3 && colFilm.every((s) => !s.giro && !s.retro), scrive(c));
    controlla(`computer, «Indietro» e dopo ${dopo} ms «Continua» mentre la camicia si gira: alla fine la camicia è sul tavolo davanti in su, senza video rimasti`, fine.passo === 'misure' && fine.su && fine.tavola && !fine.giro && !fine.retro && !fine.girata && !fine.film, JSON.stringify(fine));
    // e il campo di spalle dopo funziona: la camicia si gira e la linea arriva
    await page.click('#campo-spalla');
    await page.waitForFunction(() => document.querySelector('.configura__palco').dataset.guidaAperta === 'spalla' && document.querySelector('.configura__linee .linea__tratto'), null, { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(300);
    const poi = await stato(page);
    controlla(`computer, «Indietro» e dopo ${dopo} ms «Continua»: poi «Spalla» gira la camicia e disegna la linea`, poi.aperta === 'spalla' && poi.dietro && poi.tratti >= 1, JSON.stringify({ aperta: poi.aperta, dietro: poi.dietro, tratti: poi.tratti }));
    controlla(`computer, «Indietro» e dopo ${dopo} ms «Continua»: nessun errore`, a.errori.length === 0 && a.rotte.length === 0, [...a.errori, ...a.rotte].join(' | ').slice(0, 300));
    await a.contesto.close();
  }
  // la rotella nel riquadro del telefono, quando la rete fa aspettare
  const lenteOra = (page) => page.evaluate(() => {
    const c = document.querySelector('.misura-lente'), aperta = !!c && !c.hidden;
    const immagini = c ? [...c.querySelectorAll('image')] : [];
    // ciò che si vede della camicia nel riquadro: un'immagine con il suo indirizzo e non spenta
    const dipinte = immagini.filter((x) => x.getAttribute('href') && x.getAttribute('display') !== 'none').map((x) => x.getAttribute('href').split('/').pop().split('?')[0]);
    return { aperta, dipinte, tratti: c ? c.querySelectorAll('.linea__tratto').length : 0, fuoco: document.activeElement?.id || '' };
  });
  {
    // la camicia da dietro che tarda: il riquadro si apre subito con la rotella (vuoto, senza un pezzo di tavolo), e
    // quando l'immagine arriva la rotella lascia il posto alla camicia con la sua linea
    const a = await nuovo(TELEFONO), { page } = a;
    await lento(page, /\/camicia\/tavolo\/dietro[^/]*\.webp/, 12000);
    await page.goto(PAGINA + '&senza-passi', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => 'viva' in (document.querySelector('.configura__palco')?.dataset || {}), null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1200);
    await tocca(page, '#campo-spalla');
    await page.waitForFunction(() => document.querySelector('.misura-lente__attesa:not([hidden])'), null, { timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(300);
    const prima = { ...(await rotellaOra(page)), ...(await lenteOra(page)) };
    await foto(page, 'rotella-telefono-retro');
    controlla('telefono, retro che tarda: sopra il campo il riquadro è aperto con la rotella dentro e la sua frase, senza pezzi di immagine né linee a metà',
      prima.aperta && prima.lente && prima.dentroLente && prima.filo && prima.frase === FRASE && prima.inVista && prima.dipinte.length === 0 && prima.tratti === 0, JSON.stringify(prima));
    // la tastiera che si apre un attimo dopo il tocco (imitata accorciando la finestra): la rotella resta accesa, non si
    // spegne per riaccendersi; e un lettore di schermo la sente (revisione del 2026-12-04)
    await page.setViewportSize({ width: 390, height: 520 });
    const lampi = [];
    for (let k = 0; k < 14; k++) { await page.waitForTimeout(60); lampi.push(await page.evaluate(() => { const x = document.querySelector('.misura-lente__attesa'); return !!x && !x.hidden; })); }
    controlla('telefono, retro che tarda: quando la tastiera si apre la rotella resta accesa (non lampeggia)', lampi.every(Boolean), lampi.map((x) => (x ? 'R' : '-')).join(''));
    const voce = await page.evaluate(() => { const x = document.querySelector('.misura-lente__attesa'); return { ruolo: x.getAttribute('role'), nascosta: !!x.closest('[aria-hidden="true"]'), disegno: document.querySelector('.misura-lente__camicia').getAttribute('aria-hidden') }; });
    controlla('telefono: la rotella del riquadro si sente con un lettore di schermo (role=status, non dentro una parte nascosta), il disegno no', voce.ruolo === 'status' && !voce.nascosta && voce.disegno === 'true', JSON.stringify(voce));
    await page.waitForFunction(() => document.querySelector('.misura-lente:not([hidden]) .linea__tratto'), null, { timeout: 25000 }).catch(() => {});
    await page.waitForTimeout(300);
    const dopo = { ...(await rotellaOra(page)), ...(await lenteOra(page)) };
    controlla('telefono, retro che tarda: arrivata l\'immagine la rotella se ne va e nel riquadro c\'è la camicia da dietro con la sua linea',
      dopo.aperta && !dopo.lente && dopo.tratti >= 1 && dopo.dipinte.some((x) => /^dietro/.test(x)), JSON.stringify(dopo));
    controlla('telefono, retro che tarda: nessun errore', a.errori.length === 0, a.errori.join(' | ').slice(0, 300));
    await a.contesto.close();
  }
  {
    // la camicia che non è ancora sul tavolo quando si tocca un campo (la sua immagine è arrivata tardi): il riquadro
    // non resta vuoto, mostra la camicia con la linea; e sul palco, in cima, non spunta mezza rotella (revisione del
    // 2026-12-04: il campo si credeva superato dalla stesa che lui stesso aveva chiesto)
    const a = await nuovo(TELEFONO), { page } = a;
    await lento(page, /\/camicia\/tavolo\/davanti-telefono[^/]*\.webp/, 6500);
    await page.goto(PAGINA + '&senza-passi', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => 'viva' in (document.querySelector('.configura__palco')?.dataset || {}), null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(8500);            // la stesa ha rinunciato dopo 4 secondi; l'immagine intanto è arrivata
    const prima = await palcoOra(page);
    await tocca(page, '#campo-torace');
    await page.waitForFunction(() => document.querySelector('.misura-lente:not([hidden]) .linea__tratto'), null, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(300);
    const s = { ...(await rotellaOra(page)), ...(await lenteOra(page)), su: (await palcoOra(page)).su };
    controlla('telefono, camicia arrivata tardi sul tavolo: il primo campo toccato apre il riquadro con la camicia e la sua linea (non vuoto), senza rotelle rimaste',
      !prima.su && s.aperta && s.tratti >= 1 && s.dipinte.some((x) => /^davanti/.test(x)) && !s.lente && !s.palco && s.su, JSON.stringify({ primaSulTavolo: prima.su, aperta: s.aperta, tratti: s.tratti, dipinte: s.dipinte, rotellaRiquadro: s.lente, rotellaPalco: s.palco, sulTavolo: s.su }));
    controlla('telefono, camicia arrivata tardi sul tavolo: nessun errore', a.errori.length === 0, a.errori.join(' | ').slice(0, 300));
    await a.contesto.close();
  }
  {
    // il tavolo che non arriva affatto, sul telefono: nessun riquadro vuoto sopra i campi, e si scrive lo stesso
    const a = await nuovo(TELEFONO), { page } = a;
    await page.route(/\/camicia\/tavolo\//, (r) => r.abort());
    await page.goto(PAGINA + '&senza-passi', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => 'viva' in (document.querySelector('.configura__palco')?.dataset || {}), null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const visti = [];
    for (const m of ['torace', 'polso', 'spalla']) {
      await page.locator(`#campo-${m}`).scrollIntoViewIfNeeded();
      await page.locator(`#campo-${m}`).tap();
      await page.waitForTimeout(1200);
      await page.keyboard.type('30');
      visti.push({ m, ...(await lenteOra(page)), rotella: (await rotellaOra(page)).lente, valore: await page.inputValue(`#campo-${m}`) });
    }
    controlla('telefono, tavolo che non arriva: toccando i campi non resta nessun riquadro vuoto sopra, e nei campi si scrive', visti.every((v) => !v.aperta && !v.rotella && v.valore === '30'), JSON.stringify(visti.map((v) => ({ m: v.m, aperta: v.aperta, rotella: v.rotella, valore: v.valore }))));
    await a.contesto.close();
  }
  {
    // le linee che non arrivano: rotella nel riquadro; un tocco sul riquadro lo chiude con la sua rotella, un altro
    // campo lo riapre, e tornando a Camicia non resta niente
    const a = await nuovo(TELEFONO), { page } = a;
    await lento(page, /\/camicia\/tavolo\/guide[^/]*\.json/, 120000);
    await page.goto(PAGINA + '&senza-passi', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => 'viva' in (document.querySelector('.configura__palco')?.dataset || {}), null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1200);
    await tocca(page, '#campo-torace');
    await page.waitForTimeout(1500);
    const dentro = { ...(await rotellaOra(page)), ...(await lenteOra(page)) };
    const box = await page.locator('.misura-lente').boundingBox();
    if (box) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(600);
    const chiuso = { ...(await rotellaOra(page)), ...(await lenteOra(page)) };
    await tocca(page, '#campo-pancia');
    await page.waitForTimeout(1500);
    const rientro = { ...(await rotellaOra(page)), ...(await lenteOra(page)) };
    await page.locator('[data-indietro]').scrollIntoViewIfNeeded();
    await tocca(page, '[data-indietro]');
    await page.waitForTimeout(2500);
    const appesa = { ...(await rotellaOra(page)), ...(await lenteOra(page)), ...(await palcoOra(page)) };
    controlla('telefono, linee che non arrivano: nel riquadro c\'è la rotella con la sua frase', dentro.aperta && dentro.lente && dentro.dentroLente && dentro.frase === FRASE && dentro.tratti === 0, JSON.stringify(dentro));
    controlla('telefono, linee che non arrivano: un tocco sul riquadro lo chiude con la sua rotella, e si continua a scrivere nel campo', !chiuso.aperta && !chiuso.lente && chiuso.fuoco === 'campo-torace', JSON.stringify(chiuso));
    controlla('telefono, linee che non arrivano: un altro campo riapre il riquadro con la rotella', rientro.aperta && rientro.lente, JSON.stringify(rientro));
    controlla('telefono, linee che non arrivano: tornando a Camicia non resta né il riquadro né la rotella', !appesa.aperta && !appesa.lente && !appesa.palco && appesa.passo === 'camicia', JSON.stringify({ aperta: appesa.aperta, lente: appesa.lente, palco: appesa.palco, passo: appesa.passo }));
    controlla('telefono, linee che non arrivano: nessun errore', a.errori.length === 0, a.errori.join(' | ').slice(0, 300));
    await a.contesto.close();
  }

  // ---- dalle verifiche indipendenti del 2026-12-08 (massimi nuovi): con la tastiera aperta, dopo «Continua», l'avviso
  // del campo sbagliato («Scrivi un numero tra 7 e 18.») finiva sotto la barra o sotto la tastiera. La tastiera si imita
  // in due modi: come su iPhone (la finestra resta intera, si accorcia solo la parte visibile, `visualViewport`, e la
  // tastiera è già aperta quando si scrive e quando si tocca «Continua»), e accorciando la finestra dopo «Continua». I
  // tocchi sono del dito alle coordinate: il tap di Playwright prima porta il tasto «in vista» e fa scorrere la pagina.
  console.log('Telefono: con la tastiera aperta l\'avviso del campo resta in vista');
  function tastieraFinta() {
    const vero = window.visualViewport;
    const finta = new EventTarget();
    let h = null;
    Object.defineProperties(finta, {
      height: { get: () => (h == null ? vero.height : h) }, width: { get: () => vero.width },
      offsetTop: { get: () => 0 }, offsetLeft: { get: () => 0 }, pageTop: { get: () => scrollY }, pageLeft: { get: () => 0 }, scale: { get: () => 1 },
    });
    Object.defineProperty(window, 'visualViewport', { get: () => finta, configurable: true });
    window.__tastiera = (x) => { h = x; finta.dispatchEvent(new Event('resize')); };
  }
  // Safari: un tocco su un tasto non gli dà il fuoco (il campo resta attivo e la tastiera aperta)
  function comeSafari() { document.addEventListener('mousedown', (e) => { if (e.target.closest?.('button')) e.preventDefault(); }, true); }
  const dito = async (page, sel) => { const b = await page.locator(sel).first().boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); };
  const buone = { giro_collo: '41', spalla: '46', spallina: '15,5', torace: '54', pancia: '50', bacino: '52', lunghezza_manica: '64', braccio: '19', avambraccio: '14', polso: '11', lunghezza_davanti: '78', lunghezza_dietro: '80' };
  const dopoContinua = (page, nome) => page.evaluate((nome) => {
    const R = (b) => [Math.round(b.top), Math.round(b.bottom)];
    const riga = document.getElementById(`campo-${nome}-errore`).getBoundingClientRect();
    const campo = document.getElementById(`campo-${nome}`).getBoundingClientRect();
    const barra = document.querySelector('[data-fondo]').getBoundingClientRect();
    const promo = document.querySelector('[data-promo-barra]');
    const vv = window.visualViewport;
    const c = document.querySelector('.misura-lente'), r = c && !c.hidden ? c.getBoundingClientRect() : null;
    // (si guarda dentro la casella, a sinistra: vale per la colonna di destra come per quella di sinistra)
    const sopra = document.elementFromPoint(campo.left + 12, riga.top + riga.height / 2);
    return {
      testo: document.getElementById(`campo-${nome}-errore`).textContent, fuoco: document.activeElement?.id || '',
      avviso: R(riga), campo: R(campo), lente: r ? R(r) : null, promo: promo ? Math.round(promo.getBoundingClientRect().bottom) : 0,
      fondo: Math.round(Math.min(barra.top, vv.offsetTop + vv.height)), visto: !!sopra && document.getElementById(`campo-${nome}-errore`).contains(sopra),
    };
  }, nome);
  const giudica = (s, cosa, avviso) => {
    controlla(`${cosa}: dopo «Continua» l'avviso è sopra la barra e la tastiera, e si legge`, s.testo === avviso && s.fuoco === s.atteso && s.avviso[1] <= s.fondo && s.visto, JSON.stringify(s));
    controlla(`${cosa}: il riquadro resta sopra il campo, senza coprirlo, e non va sotto la barra della promozione`, !!s.lente && s.lente[1] <= s.campo[0] + 1 && s.lente[0] >= s.promo - 1, JSON.stringify(s));
  };
  // a) come su iPhone: la tastiera si apre dopo il tocco sul campo e resta aperta (anche col tocco di Safari)
  for (const [alto, safari, nome, valore, avviso] of [[320, false, 'polso', '18,5', 'Scrivi un numero tra 7 e 18.'], [364, false, 'polso', '18,5', 'Scrivi un numero tra 7 e 18.'], [430, false, 'polso', '18,5', 'Scrivi un numero tra 7 e 18.'], [364, true, 'polso', '18,5', 'Scrivi un numero tra 7 e 18.'], [364, true, 'giro_collo', '46', 'Scrivi un numero tra 30 e 45.']]) {
    const a = await nuovo(FORMATI.find((f) => f[0] === 'telefono')[1]), { page } = a;
    await a.contesto.addInitScript(tastieraFinta);
    if (safari) await a.contesto.addInitScript(comeSafari);
    await page.goto(PAGINA + '&senza-passi', { waitUntil: 'networkidle' });
    await page.waitForTimeout(600);
    for (const [k, v] of Object.entries(buone)) await page.fill(`#campo-${k}`, v);
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(400);
    await tocca(page, `#campo-${nome}`);
    await page.waitForTimeout(400);
    await page.evaluate((h) => window.__tastiera(h), alto);
    await page.waitForTimeout(900);
    await page.fill(`#campo-${nome}`, '');
    await page.keyboard.type(valore, { delay: 30 });
    await dito(page, '[data-avanti]');
    await page.waitForTimeout(1800);
    const s = { ...(await dopoContinua(page, nome)), atteso: `campo-${nome}` };
    giudica(s, `telefono con la tastiera come su iPhone (${alto} px${safari ? ', tocco di Safari' : ''}, ${nome})`, avviso);
    controlla(`telefono con la tastiera come su iPhone (${alto} px${safari ? ', tocco di Safari' : ''}, ${nome}): nessun errore`, a.errori.length === 0, a.errori.join(' | ').slice(0, 300));
    await a.contesto.close();
  }
  // b) la finestra che si accorcia dopo «Continua» (Chrome per Android che ridimensiona la pagina)
  for (const alto of [364, 430]) {
    const a = await nuovo(FORMATI.find((f) => f[0] === 'telefono')[1]), { page } = a;
    await page.goto(PAGINA + '&senza-passi', { waitUntil: 'networkidle' });
    await page.waitForTimeout(600);
    for (const [k, v] of Object.entries(buone)) await page.fill(`#campo-${k}`, v);
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(400);
    await tocca(page, '#campo-polso');
    await page.waitForTimeout(500);
    await page.fill('#campo-polso', '');
    await page.keyboard.type('18,5', { delay: 30 });
    await dito(page, '[data-avanti]');
    await page.waitForTimeout(1500);
    await page.setViewportSize({ width: 390, height: alto });
    await page.waitForTimeout(1800);
    const s = { ...(await dopoContinua(page, 'polso')), atteso: 'campo-polso' };
    giudica(s, `telefono con la finestra accorciata (${alto} px)`, 'Scrivi un numero tra 7 e 18.');
    controlla(`telefono con la finestra accorciata (${alto} px): nessun errore`, a.errori.length === 0, a.errori.join(' | ').slice(0, 300));
    await a.contesto.close();
  }
  // c) il riquadro più su della testata e il campo sotto la barra (Lunghezza davanti, finestra a 364): la pagina sale
  {
    const a = await nuovo(FORMATI.find((f) => f[0] === 'telefono')[1]), { page } = a;
    await page.goto(PAGINA + '&senza-passi', { waitUntil: 'networkidle' });
    await page.waitForTimeout(600);
    await page.setViewportSize({ width: 390, height: 364 });
    await page.waitForTimeout(600);
    await tocca(page, '#campo-lunghezza_davanti');
    await page.waitForTimeout(1500);
    const s = await page.evaluate(() => {
      const campo = document.getElementById('campo-lunghezza_davanti').getBoundingClientRect();
      const barra = document.querySelector('[data-fondo]').getBoundingClientRect();
      const c = document.querySelector('.misura-lente'), r = c && !c.hidden ? c.getBoundingClientRect() : null;
      const promo = document.querySelector('[data-promo-barra]');
      return { campo: [Math.round(campo.top), Math.round(campo.bottom)], barra: Math.round(barra.top), lente: r ? [Math.round(r.top), Math.round(r.bottom)] : null, promo: promo ? Math.round(promo.getBoundingClientRect().bottom) : 0 };
    });
    controlla('telefono a 364 px, Lunghezza davanti: il campo resta sopra la barra, con il riquadro sopra e sotto la promozione', s.campo[1] <= s.barra && !!s.lente && s.lente[1] <= s.campo[0] + 1 && s.lente[0] >= s.promo - 1, JSON.stringify(s));
    controlla('telefono a 364 px, Lunghezza davanti: nessun errore', a.errori.length === 0, a.errori.join(' | ').slice(0, 300));
    await a.contesto.close();
  }
  // (dalla terza verifica del 2026-12-08) gli scorrimenti chiesti dal configuratore si contano dentro la pagina
  function contaScorri() { window.__scorri = []; document.addEventListener('endero:scorri', (e) => window.__scorri.push(e.detail), true); }
  // d) numero sbagliato nella colonna di destra, poi «successivo» (Invio) al campo della riga sotto: l'avviso del campo
  // lasciato compare dopo e spinge giù il campo nuovo, che deve restare sopra la tastiera con il riquadro attaccato sopra
  for (const [alto, da, verso] of [[364, 'spalla', 'spallina'], [320, 'torace', 'pancia'], [430, 'polso', 'lunghezza_davanti']]) {
    const a = await nuovo(FORMATI.find((f) => f[0] === 'telefono')[1]), { page } = a;
    await a.contesto.addInitScript(tastieraFinta);
    await page.goto(PAGINA + '&senza-passi', { waitUntil: 'networkidle' });
    await page.waitForTimeout(600);
    for (const [k, v] of Object.entries(buone)) if (k !== verso) await page.fill(`#campo-${k}`, v);
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(400);
    await tocca(page, `#campo-${da}`);
    await page.waitForTimeout(400);
    await page.evaluate((h) => window.__tastiera(h), alto);
    await page.waitForTimeout(900);
    await page.fill(`#campo-${da}`, '');
    await page.keyboard.type('200', { delay: 30 });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1600);
    const s = await page.evaluate(([da, verso]) => {
      const R = (b) => [Math.round(b.top), Math.round(b.bottom)];
      const casella = document.getElementById(`campo-${verso}`), blocco = casella.closest('.misura');
      const c = document.querySelector('.misura-lente'), r = c && !c.hidden ? c.getBoundingClientRect() : null;
      return {
        fuoco: document.activeElement?.id || '', avvisoLasciato: document.getElementById(`campo-${da}-errore`).textContent,
        casella: R(casella.getBoundingClientRect()), blocco: Math.round(blocco.getBoundingClientRect().top), lente: r ? R(r) : null,
        vista: Math.round(window.visualViewport.offsetTop + window.visualViewport.height),
      };
    }, [da, verso]);
    const cosa = `telefono con la tastiera come su iPhone (${alto} px), ${da} sbagliato e «successivo» a ${verso}`;
    controlla(`${cosa}: il campo nuovo resta sopra la tastiera`, s.fuoco === `campo-${verso}` && /^Scrivi un numero/.test(s.avvisoLasciato) && s.casella[1] <= s.vista, JSON.stringify(s));
    controlla(`${cosa}: il riquadro resta attaccato sopra il campo nuovo`, !!s.lente && Math.abs(s.lente[1] - (s.blocco - 10)) <= 2, JSON.stringify(s));
    controlla(`${cosa}: nessun errore`, a.errori.length === 0, a.errori.join(' | ').slice(0, 300));
    await a.contesto.close();
  }
  // e) dopo «Continua» (tocco di Safari: il campo resta attivo) la pagina scorre morbida, senza salti, e correggendo il
  // numero una cifra alla volta, col tasto cancella, non sobbalza (l'avviso misurato mentre entrava, 3 punti più su)
  for (const [alto, nome, sbagliato, giusto] of [[364, 'giro_collo', '50', '41'], [430, 'giro_collo', '50', '41'], [364, 'torace', '200', '54']]) {
    const a = await nuovo(FORMATI.find((f) => f[0] === 'telefono')[1]), { page } = a;
    await a.contesto.addInitScript(tastieraFinta);
    await a.contesto.addInitScript(comeSafari);
    await a.contesto.addInitScript(contaScorri);
    await page.goto(PAGINA + '&senza-passi', { waitUntil: 'networkidle' });
    await page.waitForTimeout(600);
    for (const [k, v] of Object.entries(buone)) await page.fill(`#campo-${k}`, v);
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(400);
    await tocca(page, `#campo-${nome}`);
    await page.waitForTimeout(400);
    await page.evaluate((h) => window.__tastiera(h), alto);
    await page.waitForTimeout(900);
    await page.fill(`#campo-${nome}`, '');
    await page.keyboard.type(sbagliato, { delay: 30 });
    await page.evaluate(() => { window.__scorri = []; });
    await dito(page, '[data-avanti]');
    await page.waitForTimeout(1500);
    const dopo = await page.evaluate(() => window.__scorri.slice());
    const s = { ...(await dopoContinua(page, nome)), atteso: `campo-${nome}` };
    const cosa = `telefono con la tastiera come su iPhone (${alto} px, tocco di Safari, ${nome})`;
    controlla(`${cosa}: dopo «Continua» l'avviso è in vista e la pagina scorre morbida, senza salti`, s.avviso[1] <= s.fondo && s.visto && dopo.every((d) => !d.subito), JSON.stringify({ ...s, dopo }));
    await page.evaluate(() => { window.__scorri = []; });
    for (let i = 0; i < sbagliato.length; i++) await page.keyboard.press('Backspace', { delay: 40 });
    await page.waitForTimeout(300);
    await page.keyboard.type(giusto, { delay: 120 });
    await page.waitForTimeout(800);
    const correggendo = await page.evaluate(() => window.__scorri.slice());
    controlla(`${cosa}: correggendo il numero una cifra alla volta la pagina resta ferma`, correggendo.length === 0, JSON.stringify(correggendo));
    controlla(`${cosa}, correzione: nessun errore`, a.errori.length === 0, a.errori.join(' | ').slice(0, 300));
    await a.contesto.close();
  }
  // f) telefono piccolo (320 × 568) con poco posto sopra la tastiera: vince sempre il campo con il suo avviso, da
  // qualunque campo si arrivi (una regola sola: prima il risultato dipendeva da chi scorreva per ultimo)
  for (const [alto, fuoco] of [[240, 'polso'], [240, 'spalla'], [260, 'lunghezza_dietro']]) {
    const a = await nuovo({ viewport: { width: 320, height: 568 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }), { page } = a;
    await a.contesto.addInitScript(tastieraFinta);
    await a.contesto.addInitScript(comeSafari);
    await page.goto(PAGINA + '&senza-passi', { waitUntil: 'networkidle' });
    await page.waitForTimeout(600);
    for (const [k, v] of Object.entries(buone)) await page.fill(`#campo-${k}`, v);
    await page.fill('#campo-polso', '18,5');
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(400);
    await tocca(page, `#campo-${fuoco}`);
    await page.waitForTimeout(400);
    await page.evaluate((h) => window.__tastiera(h), alto);
    await page.waitForTimeout(900);
    await dito(page, '[data-avanti]');
    await page.waitForTimeout(1800);
    const s = { ...(await dopoContinua(page, 'polso')), atteso: 'campo-polso' };
    const cosa = `telefono 320 × 568 con la tastiera a ${alto} px, fuoco in ${fuoco}, Polso sbagliato`;
    controlla(`${cosa}: dopo «Continua» campo e avviso sono sopra la tastiera, con il riquadro sopra il campo`, s.fuoco === s.atteso && s.avviso[1] <= s.fondo && s.visto && !!s.lente && s.lente[1] <= s.campo[0] + 1, JSON.stringify(s));
    controlla(`${cosa}: nessun errore`, a.errori.length === 0, a.errori.join(' | ').slice(0, 300));
    await a.contesto.close();
  }

  // ---------------------------------------------------------------- 4. movimento ridotto e senza JavaScript
  console.log('Movimento ridotto e senza JavaScript');
  {
    const a = await nuovo({ reducedMotion: 'reduce' }), { page } = a;
    await page.goto(PAGINA, { waitUntil: 'networkidle' });
    const aperta = await page.evaluate(() => document.getElementById('come-misurare').open);
    await page.keyboard.press('Enter');
    await page.click('#campo-spalla');
    await page.waitForTimeout(900);
    const s = await page.evaluate(() => ({ video: !!document.querySelector('.configura__giro:not([hidden]), .configura__stendi:not([hidden])'), retro: !(document.querySelector('.configura__retro')?.hidden !== false), si: !!document.querySelector('.linea--si-disegna'), tratti: document.querySelectorAll('.configura__linee .linea__tratto').length, transizione: getComputedStyle(document.querySelector('.configura__tavola')).transitionDuration, zoom: document.querySelector('.configura__palco').style.getPropertyValue('--zoom') }));
    controlla('movimento ridotto: la finestra si apre lo stesso; il retro compare senza giro, lo zoom senza scivolare, la linea senza disegnarsi', aperta && !s.video && (!dati.dietro || s.retro) && !s.si && (!dati.guide || (s.tratti >= 1 && !!s.zoom)) && parseFloat(s.transizione) < 0.01, JSON.stringify(s));
    controlla('movimento ridotto: nessun errore', a.errori.length === 0, a.errori.join(' | '));
    await a.contesto.close();
  }
  {
    const a = await nuovo({ javaScriptEnabled: false }), { page } = a;
    await page.goto(PAGINA, { waitUntil: 'load' });
    await page.focus('#campo-torace');
    const s = await page.evaluate(() => ({ come: document.querySelector('[data-apri-passi]').getBoundingClientRect().width, passi: [...document.querySelectorAll('.configura__senza-script li')].length, aperta: document.getElementById('come-misurare').open, dove: [...document.querySelectorAll('.misura__dove')].filter((x) => { const r = x.getBoundingClientRect(); return getComputedStyle(x).display !== 'none' && r.width > 2 && r.height > 2; }).map((x) => x.closest('.misura').dataset.guida) }));
    // la frase su dove si misura non si vede, ma il campo la porta con sé per i lettori di schermo
    const descritto = await page.evaluate(() => document.getElementById(document.getElementById('campo-torace').getAttribute('aria-describedby').split(' ')[0])?.textContent.trim().length || 0);
    controlla('senza JavaScript: niente «Come misurare»; i passi si leggono nel riquadro; la frase non si vede ma il campo la legge ai lettori di schermo', s.come === 0 && s.passi === 4 && !s.aperta && s.dove.length === 0 && descritto > 10, JSON.stringify({ ...s, descritto }));
    await foto(page, 'senza-script');
    await a.contesto.close();
  }

  await browser.close();
  console.log(`\n${passati} controlli passati, ${falliti.length} falliti`);
  if (falliti.length) { console.log(falliti.map((x) => ' - ' + x).join('\n')); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
