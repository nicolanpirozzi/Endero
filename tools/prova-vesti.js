// Controlla la camicia che cambia con le scelte del riquadro (src/configuratore/vesti.js e tinta.js, punto 16 della
// direzione creativa): il collo scelto, il taschino e le iniziali sovrapposti alla camicia su ogni livello (immagine
// ferma, camicia che dondola, tessuto che ondeggia, camicia nitida dello zoom, riquadro del telefono), sempre al loro
// punto; la guida alle misure con i pezzi scelti e il velo; il movimento ridotto, un file che manca, nessun file
// scaricato finché non si sceglie nulla; e, dal 2026-11-26, il tessuto che colora la camicia (anche taschino e polsini
// con un tessuto loro), la rotella «filo che cuce», la camicia che resta bianca senza scheda grafica, i caratteri
// delle iniziali.
//
//   node tools/prova-vesti.js [indirizzo del sito, senza barra finale] [cartella per le schermate]
//
// In locale: node build/costruisci.mjs && node build/servi.mjs 8781. Gli avvisi `endero:camicia` li manda questo
// controllo, sul passo Misure (lì ci sono i campi che aprono la guida).
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const base = (process.argv[2] || 'http://127.0.0.1:8781').replace(/\/$/, '');
const schermate = process.argv[3] || '';
// sul passo Misure: ci sono i campi di misura (il giro sul retro con «spalla»), e i campi finti vanno in cima a quel passo
const PAGINA = base + '/camicie-su-misura/configuratore/?passo=misure&senza-passi&manuale';
let passati = 0;
const falliti = [];
function controlla(nome, vero, dettaglio = '') {
  if (vero) passati++; else falliti.push(nome + (dettaglio ? ` (${dettaglio})` : ''));
  console.log(`${vero ? '  ok ' : '  NO '} ${nome}${dettaglio ? ' · ' + dettaglio : ''}`);
}
/** Una schermata; il browser di prova ogni tanto rifiuta la prima («Unable to capture screenshot»): si riprova. */
const scatta = async (page, opzioni, volte = 3) => { try { return await page.screenshot(opzioni); } catch (e) { if (volte <= 1) throw e; await page.waitForTimeout(300); return scatta(page, opzioni, volte - 1); } };
const foto = async (page, nome, clip) => {
  if (!schermate) return;
  fs.mkdirSync(schermate, { recursive: true });
  await scatta(page, { path: path.join(schermate, nome + '.png'), clip });
};
const COMPUTER = [
  ['computer 1440 x 900', { viewport: { width: 1440, height: 900 } }],
  ['portatile basso 1366 x 625', { viewport: { width: 1366, height: 625 }, deviceScaleFactor: 1.25 }],
  ['computer largo 1920 x 950', { viewport: { width: 1920, height: 950 } }],
];
const TELEFONO = [
  ['telefono 390 x 844', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }],
  ['telefono basso 375 x 548', { viewport: { width: 375, height: 548 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
  ['telefono di traverso 844 x 390', { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
];
const TUTTO = { collo: 'francese', taschino: true, iniziali: { posizione: 'cuore', lettere: 'np' } };

// --- nella pagina
const SENZA = { collo: 'italiano', taschino: false, iniziali: null, tessuto: '', taschino_tessuto: '', polsino_tessuto: '' };
const manda = (page, detail) => page.evaluate((d) => document.dispatchEvent(new CustomEvent('endero:camicia', { detail: d })), { ...SENZA, ...detail });
// Aspetta che la camicia abbia finito di prendere l'ultima scelta. In locale i pezzi arrivano in un attimo e non
// cambia nulla; sull'anteprima vera arrivano dalla rete, e un tempo fisso non basta (2026-11-26).
const posata = (page) => page.waitForFunction(() => !window.__vesti || !window.__vesti.cucendo, null, { timeout: 15000 }).catch(() => {});

/**
 * Dove dovrebbero stare, sullo schermo, i punti del fotogramma sull'immagine ferma (con lo zoom, se c'è), e dove
 * stanno gli angoli dei pezzi sull'immagine ferma. Sul telefono l'immagine è il ritaglio verticale (x da 336, 750 x
 * 1000) messo con object-fit: cover e object-position: center 85%.
 */
function sullaFerma() {
  const f = document.querySelector('.configura__ferma'), r = f.getBoundingClientRect();
  const v = document.querySelector('.configura__vesti');
  const pezzi = v ? [...v.querySelectorAll('img.vesti__pezzo')].map((im) => { const q = im.getBoundingClientRect(); return { src: im.getAttribute('src'), angoli: [q.left, q.top, q.right, q.bottom], opacita: getComputedStyle(im).opacity }; }) : [];
  const testo = v?.querySelector('.vesti__iniziali text:last-child');
  const t = testo?.getBoundingClientRect();
  return {
    pezzi, telefono: f.currentSrc.includes('telefono'), ferma: [r.left, r.top, r.width, r.height],
    iniziali: t ? [(t.left + t.right) / 2, (t.top + t.bottom) / 2, testo.textContent] : null,
    visibile: v ? getComputedStyle(v).visibility === 'visible' && getComputedStyle(v).opacity === '1' : false,
  };
}
/** Da un punto del fotogramma al punto dello schermo, sull'immagine ferma misurata da sullaFerma(). */
function proietta({ telefono, ferma: [L, T, W, H] }) {
  if (!telefono) return ([x, y]) => [L + x * W / 1800, T + y * H / 1000];
  const k = Math.max(W / 750, H / 1000), ox = L + (W - 750 * k) * 0.5, oy = T + (H - 1000 * k) * 0.85;
  return ([x, y]) => [ox + (x - 336) * k, oy + y * k];
}

(async () => {
  // (senza le opzioni di SwiftShader di prova-leggera.js: con quelle, dopo il video del giro, il browser di prova smette
  // di disegnare. La stoffa parte lo stesso con ?comunque)
  const browser = await chromium.launch();
  const D = await (await fetch(base + '/camicia/opzioni/opzioni.json')).json(), DATI = D;
  const L = await (await fetch(base + '/camicia/leggera/leggera.json')).json();
  const nuovo = async (opzioni = {}, cerca = '') => {
    const contesto = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...opzioni });
    const page = await contesto.newPage();
    const errori = [], richieste = [];
    page.on('console', (m) => { if (m.type() === 'error') errori.push(m.text()); });
    page.on('pageerror', (e) => errori.push(String(e)));
    page.on('request', (r) => richieste.push(r.url()));
    // quante volte la stoffa ricarica la sua immagine (per vedere che non succede a ogni fotogramma)
    await page.addInitScript(() => {
      window.__caricate = 0;
      for (const C of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
        if (!C) continue;
        const prima = C.prototype.texImage2D;
        C.prototype.texImage2D = function (...a) { window.__caricate++; return prima.apply(this, a); };
      }
    });
    await page.goto(PAGINA + cerca, { waitUntil: 'networkidle' });
    return { contesto, page, errori, richieste };
  };
  /** Aspetta che la camicia che si muove sia pronta (se c'è) e ferma. */
  const pronta = async (page) => {
    await page.waitForFunction(() => !window.__camicia || 'viva' in document.querySelector('.configura__palco').dataset, null, { timeout: 15000 }).catch(() => {});
    await page.evaluate(() => { let n = 0; while (window.__camicia?.passo(16.67) && n++ < 3000); });
  };
  /** Confronta i pezzi sull'immagine ferma con i punti del fotogramma. Restituisce lo scarto massimo, in punti. */
  const scartoFerma = async (page, stato, D = DATI) => {
    const s = await page.evaluate(sullaFerma);
    const P = proietta(s);
    let max = 0;
    const attesi = [];
    if (stato.collo && D.colli[stato.collo]?.file) attesi.push(['collo-' + stato.collo.replace(/_/g, '-'), D.colli[stato.collo].riquadro]);
    if (stato.taschino) attesi.push(['taschino', D.taschino.riquadro]);
    for (const [nome, [x0, y0, x1, y1]] of attesi) {
      const p = s.pezzi.find((q) => q.src.includes('/' + nome + '-'));
      if (!p) return { max: Infinity, s, manca: nome };
      const [a, b] = P([x0, y0]), [c, d] = P([x1, y1]);
      max = Math.max(max, Math.abs(p.angoli[0] - a), Math.abs(p.angoli[1] - b), Math.abs(p.angoli[2] - c), Math.abs(p.angoli[3] - d));
    }
    let lettere = 0, k = 1;
    if (stato.iniziali) {
      const posto = (stato.iniziali.posizione === 'collo' && D.colli[stato.collo || 'italiano']?.iniziali) || D.iniziali[stato.iniziali.posizione];
      const [cx] = P(posto.centro);
      const [ux] = P([posto.centro[0] + 1, posto.centro[1]]);
      lettere = s.iniziali ? Math.abs(s.iniziali[0] - cx) : Infinity;             // in punti dello schermo
      k = Math.abs(ux - cx);
    }
    return { max, lettere, k, s };
  };
  /** La camicia che dondola: un punto del collo sul livello dei pezzi (una sonda senza misura) contro lo stesso punto
   *  della camicia, calcolato con la sua trasformazione. In punti dello schermo. */
  const scartoAddosso = (page) => page.evaluate(([lx, ly]) => {
    const add = document.querySelector('.configura__addosso');
    if (!add) return { manca: true };
    const piano = add.parentElement, cam = [...piano.querySelectorAll(':scope > img')][2];
    const sonda = document.createElement('i');
    sonda.style.cssText = `position:absolute;width:0;height:0;left:${lx}px;top:${ly}px`;
    add.append(sonda);
    const q = sonda.getBoundingClientRect();
    sonda.remove();
    const k = piano.getBoundingClientRect().width / parseFloat(piano.style.width), pr = piano.getBoundingClientRect();
    const t = getComputedStyle(cam).transform, M = new DOMMatrix(t === 'none' ? undefined : t);
    const p = M.transformPoint(new DOMPoint(lx, ly, 0, 1));
    const ex = pr.left + (cam.offsetLeft + p.x / p.w) * k, ey = pr.top + (cam.offsetTop + p.y / p.w) * k;
    return { scarto: Math.max(Math.abs(q.left - ex), Math.abs(q.top - ey)), mossa: cam.style.transform, uguale: cam.style.transform === add.style.transform, visibile: getComputedStyle(add).visibility, pezzi: add.querySelectorAll('.vesti__pezzo').length };
  }, [D.colli.francese.riquadro[0] + 20 - L.pezzi.camicia[0], D.colli.francese.riquadro[1] + 30 - L.pezzi.camicia[1]]);
  /** Quanto è chiaro in media, sullo schermo, il punto sotto il bottone del collo dove l'italiano ha le punte (con la
   *  loro ombra) e il francese no: con il collo francese addosso lì si vede il davanti della camicia, più chiaro. */
  const rosa = async (page) => {
    const s = await page.evaluate(sullaFerma);
    const P = proietta(s);
    const [x0, y0, x1, y1] = D.colli.francese.riquadro;
    const [a, b] = P([x0 + (x1 - x0) * 0.25, y0 + (y1 - y0) * 0.45]), [c, d] = P([x0 + (x1 - x0) * 0.75, y0 + (y1 - y0) * 0.8]);
    const png = await scatta(page, { clip: { x: a, y: b, width: Math.max(4, c - a), height: Math.max(4, d - b) } });
    return page.evaluate(async (s64) => {
      const im = new Image(); im.src = 'data:image/png;base64,' + s64; await im.decode();
      const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
      const g = c.getContext('2d'); g.drawImage(im, 0, 0);
      const x = g.getImageData(0, 0, c.width, c.height).data;
      let somma = 0; for (let i = 0; i < x.length; i += 4) somma += (x[i] + x[i + 1] + x[i + 2]) / 3;
      return somma / (x.length / 4);
    }, png.toString('base64'));
  };
  const larga = (page) => page.evaluate(() => document.documentElement.scrollWidth);

  // ---------------------------------------------------------------- 1. senza scelte: niente cambia
  console.log('Senza scelte');
  {
    const a = await nuovo();
    await pronta(a.page);
    await manda(a.page, { collo: 'italiano', taschino: false, iniziali: null });
    await a.page.waitForTimeout(400);
    const r = a.richieste.filter((u) => /\/camicia\/(opzioni|stoffe)\/.*\.(webp|png)(\?|$)/.test(u) || /trame\.json/.test(u));
    controlla('con il collo italiano, senza taschino né iniziali non si scarica nessun pezzo', r.length === 0, r.join(', '));
    controlla('e sulla pagina non c\'è nessun livello in più', await a.page.evaluate(() => !document.querySelector('.configura__vesti') && !document.querySelector('.configura__addosso .vesti__pezzo')));
    controlla('nessun errore', a.errori.length === 0, a.errori.join(' | '));
    await a.contesto.close();
  }

  // ---------------------------------------------------------------- 2. computer: ogni livello, ogni modo
  for (const [modo, cerca] of [['stoffa accesa', '&comunque'], ['rigida', '&rigida']]) {
    for (const [nome, opzioni] of COMPUTER) {
      console.log(`${nome}, ${modo}`);
      const a = await nuovo(opzioni, cerca), { page } = a;
      const sigla = `${nome.split(' ').slice(-3).join('')}-${modo.split(' ')[0]}`;
      await pronta(page);
      const conStoffa = await page.evaluate(() => !!document.querySelector('.configura__onda'));
      controlla(`la stoffa è ${modo === 'rigida' ? 'spenta' : 'accesa'}`, conStoffa === (modo !== 'rigida'));
      const rosa0 = await rosa(page);
      const prime = await page.evaluate(() => window.__caricate);
      // ogni collo, poi il taschino e le iniziali
      for (const collo of Object.keys(D.colli).filter((c) => D.colli[c])) {
        await manda(page, { collo, taschino: false, iniziali: null });
        await posata(page);
        await page.waitForTimeout(450);
        const f = await scartoFerma(page, { collo });
        if (f.max > 0.5) controlla(`collo ${collo}: allineato sull'immagine ferma`, false, `${f.max.toFixed(2)} punti ${f.manca || ''}`);
      }
      await manda(page, TUTTO);
      await posata(page);
      await page.waitForTimeout(500);
      const f = await scartoFerma(page, { collo: 'francese', taschino: true, iniziali: TUTTO.iniziali });
      controlla('ogni collo, il taschino e le iniziali allineati sull\'immagine ferma (entro mezzo punto)', f.max <= 0.5 && f.lettere <= 0.5, `${f.max.toFixed(3)} punti, lettere ${f.lettere.toFixed(2)}`);
      controlla('sull\'immagine ferma i pezzi sono nascosti mentre c\'è la camicia che si muove', !f.s.visibile);
      const r0 = await scartoAddosso(page);
      controlla('sulla camicia che dondola: pezzi presenti e al punto, da ferma', !r0.manca && r0.pezzi >= 3 && r0.scarto <= 0.5, `${r0.scarto?.toFixed(3)} punti, ${r0.pezzi} pezzi`);
      controlla(conStoffa ? 'con la stoffa il livello dei pezzi è nascosto (sono dentro la sua immagine)' : 'senza stoffa il livello dei pezzi si vede', (r0.visibile === 'hidden') === conStoffa, r0.visibile);
      // la stoffa: la tela composta
      const rosa1 = await rosa(page);
      controlla('il collo scelto si vede sulla camicia a riposo', rosa1 - rosa0 > 3, `chiaro da ${rosa0.toFixed(1)} a ${rosa1.toFixed(1)}`);
      await foto(page, `${sigla}-ferma`);
      // dondola: il livello dei pezzi ha la stessa trasformazione della camicia
      await page.evaluate(() => { window.__camicia.p.vLato = 0.12; window.__camicia.p.vTorce = 0.1; window.__camicia.sveglia(); });
      const caricatePrima = await page.evaluate(() => window.__caricate);
      let peggio = 0, uguali = true, mossa = false;
      for (let i = 0; i < 6; i++) {
        await page.evaluate(() => { for (let k = 0; k < 8; k++) window.__camicia.passo(16.67); });
        const r = await scartoAddosso(page);
        peggio = Math.max(peggio, r.scarto); uguali &&= r.uguale; mossa ||= !!r.mossa;
        if (i === 1) await foto(page, `${sigla}-dondola`);
      }
      const caricateDopo = await page.evaluate(() => window.__caricate);
      if (!conStoffa) controlla('mentre dondola i pezzi seguono la camicia (stessa trasformazione, stesso punto)', mossa && uguali && peggio <= 0.5, `${peggio.toFixed(3)} punti`);
      else {
        const rosaMossa = await rosa(page);
        controlla('mentre ondeggia il collo scelto resta dentro la stoffa', rosaMossa - rosa0 > 2, `${rosaMossa.toFixed(1)}`);
        controlla('la stoffa ricarica la sua immagine solo quando le scelte cambiano, non a ogni fotogramma', caricateDopo === caricatePrima && caricatePrima > prime, `${prime} → ${caricatePrima} → ${caricateDopo}`);
      }
      await page.evaluate(() => { let n = 0; while (window.__camicia.passo(16.67) && n++ < 3000); });

      // la guida alle misure (dal 2026-11-26 lo zoom c'è solo lì): i pezzi restano sulla camicia nitida, e la camicia è velata
      // (il giro collo: lo zoom più forte, quello che vuole i pezzi nella grandezza quadrupla)
      await page.focus('.misura[data-guida="giro_collo"] input');
      await page.waitForTimeout(1700);
      const z = await page.evaluate(() => {
        const p = document.querySelector('.configura__palco'), velo = document.querySelector('.configura__velo');
        return { aperta: p.dataset.guidaAperta, zoom: p.style.getPropertyValue('--zoom'), linee: document.querySelectorAll('.configura__linee .linea__tratto').length, file: document.querySelector('.configura__vesti img')?.getAttribute('src') || '', velo: velo ? +getComputedStyle(velo).opacity : -1, veloZoom: velo ? getComputedStyle(velo).transform !== 'none' : false };
      });
      controlla('entrando in una misura: zoom sulla zona e tratteggio', z.aperta === 'giro_collo' && z.zoom.includes('scale') && z.linee > 0, `${z.zoom}, ${z.linee} tratti`);
      controlla('la camicia è velata (più trasparente), con lo stesso zoom', Math.abs(z.velo - 0.6) < 0.03 && z.veloZoom, JSON.stringify(z));
      const fz = await scartoFerma(page, { collo: 'francese', taschino: true, iniziali: TUTTO.iniziali });
      controlla('nello zoom i pezzi sono in vista e allineati sopra la camicia nitida', fz.s.visibile && fz.max <= 0.5 && fz.lettere <= 0.5, `${fz.max.toFixed(3)} punti, lettere ${fz.lettere.toFixed(2)}`);
      controlla('nello zoom il collo è nel file grande', /-4\.webp/.test(z.file), z.file.split('/').pop());
      await foto(page, `${sigla}-zoom-collo`);
      // uscita
      await page.evaluate(() => document.activeElement?.blur());
      await page.waitForTimeout(1600);
      const via = await page.evaluate(() => { const p = document.querySelector('.configura__palco'); return { aperta: p.dataset.guidaAperta, zoom: p.style.getPropertyValue('--zoom'), ferma: 'guidaFerma' in p.dataset, velo: +getComputedStyle(document.querySelector('.configura__velo')).opacity }; });
      controlla('uscendo, lo zoom torna indietro, il velo va via e la camicia riparte', !via.aperta && !via.zoom && !via.ferma && via.velo < 0.02, JSON.stringify(via));
      // una misura che gira la camicia: i pezzi davanti non si vedono
      // (sull'anteprima vera il retro e i video del giro arrivano dalla rete: si aspetta il giro, non un tempo fisso)
      await page.focus('.misura[data-guida="spalla"] input');
      await page.waitForFunction(() => 'girata' in document.querySelector('.configura__palco').dataset, null, { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(2600);
      const dietro = await page.evaluate(() => ({ girata: 'girata' in document.querySelector('.configura__palco').dataset, opacita: getComputedStyle(document.querySelector('.configura__vesti')).opacity }));
      controlla('girata di spalle, i pezzi davanti non si vedono', dietro.girata && dietro.opacita === '0', JSON.stringify(dietro));
      await page.focus('.misura[data-guida="torace"] input');
      await page.waitForFunction(() => !('girata' in document.querySelector('.configura__palco').dataset), null, { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(600);
      const davanti = await page.evaluate(() => ({ girata: 'girata' in document.querySelector('.configura__palco').dataset, opacita: getComputedStyle(document.querySelector('.configura__vesti')).opacity }));
      controlla('di nuovo davanti, tornano', !davanti.girata && davanti.opacita === '1', JSON.stringify(davanti));
      await page.evaluate(() => document.activeElement?.blur());
      await page.waitForTimeout(1500);
      // il cambio: il collo nuovo compare sopra il vecchio, che resta finché l'altro non è comparso
      await page.evaluate(() => { let n = 0; while (window.__camicia.passo(16.67) && n++ < 3000); });
      await manda(page, { ...TUTTO, collo: 'coreano' });
      await page.waitForTimeout(90);
      const meta = await page.evaluate(() => [...document.querySelectorAll('.configura__vesti .vesti__posto--collo img')].map((im) => [im.getAttribute('src').split('/').pop().split('?')[0], getComputedStyle(im).opacity]));
      await page.waitForTimeout(400);
      const fine = await page.evaluate(() => [...document.querySelectorAll('.configura__vesti .vesti__posto--collo img')].map((im) => [im.getAttribute('src').split('/').pop().split('?')[0], getComputedStyle(im).opacity]));
      controlla('cambiando collo il nuovo compare sopra il vecchio, che resta pieno fino alla fine', meta.length === 2 && meta[0][1] === '1' && +meta[1][1] < 1 && fine.length === 1 && fine[0][0].startsWith('collo-coreano') && fine[0][1] === '1', `${JSON.stringify(meta)} → ${JSON.stringify(fine)}`);
      controlla('la pagina non si allarga', (await larga(page)) === opzioni.viewport.width);
      controlla('nessun errore', a.errori.length === 0, a.errori.join(' | '));
      await a.contesto.close();
    }
  }

  // ---------------------------------------------------------------- 3. telefono: immagine ferma, camicia che dondola, riquadro con lo zoom
  for (const [nome, opzioni] of TELEFONO) {
    console.log(nome);
    const a = await nuovo(opzioni, '&rigida'), { page } = a;
    const sigla = nome.split(' ').slice(0, 2).join('-');
    await pronta(page);
    await manda(page, TUTTO);
    await posata(page);
    await page.waitForTimeout(500);
    const f = await scartoFerma(page, { collo: 'francese', taschino: true, iniziali: TUTTO.iniziali });
    controlla('pezzi e iniziali allineati sull\'immagine ferma del telefono (entro mezzo punto)', f.max <= 0.5 && f.lettere <= 0.5, `${f.max.toFixed(3)} punti, lettere ${f.lettere.toFixed(2)}`);
    const r0 = await scartoAddosso(page);
    controlla('e sulla camicia che dondola', !r0.manca && r0.scarto <= 0.5, `${r0.scarto?.toFixed(3)} punti`);
    await page.evaluate(() => { window.__camicia.p.vLato = 0.12; window.__camicia.sveglia(); for (let k = 0; k < 16; k++) window.__camicia.passo(16.67); });
    const r1 = await scartoAddosso(page);
    controlla('anche mentre dondola', r1.uguale && !!r1.mossa && r1.scarto <= 0.5, `${r1.scarto?.toFixed(3)} punti`);
    await page.evaluate(() => { let n = 0; while (window.__camicia.passo(16.67) && n++ < 3000); });
    await foto(page, `${sigla}-ferma`);
    // il riquadro con lo zoom sopra un campo di misura: dentro ci sono i pezzi scelti, e il velo
    await page.evaluate(() => document.querySelector('.misura[data-guida="giro_collo"]').scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(300);
    await page.tap('.misura[data-guida="giro_collo"] input').catch(() => page.focus('.misura[data-guida="giro_collo"] input'));
    await page.waitForTimeout(1500);
    const l = await page.evaluate(() => {
      const c = document.querySelector('.misura-lente');
      if (!c || c.hidden) return { manca: true };
      const g = c.querySelector('.misura-lente__vesti'), im = g?.querySelector('image');
      const velo = [...c.querySelectorAll('svg > image')].find((x) => /parete/.test(x.getAttribute('href') || ''));
      return { immagine: im ? [im.getAttribute('href').split('/').pop().split('?')[0], +im.getAttribute('x'), +im.getAttribute('y'), +im.getAttribute('width'), +im.getAttribute('height')] : null, lettere: g?.querySelector('text:last-child')?.textContent, tratti: c.querySelectorAll('.linea__tratto').length, velo: velo ? +velo.getAttribute('opacity') : -1, tinta: c.querySelectorAll('canvas').length };
    });
    const [x0, y0, x1, y1] = D.colli.francese.riquadro;
    controlla('sul telefono il riquadro con lo zoom ha il tratteggio e il velo', !l.manca && l.tratti > 0 && Math.abs(l.velo - 0.6) < 0.01, JSON.stringify({ tratti: l.tratti, velo: l.velo }));
    controlla('nel riquadro ci sono il collo scelto, al suo punto, e le iniziali', !!l.immagine && l.immagine[0].startsWith('collo-francese-') && l.immagine[1] === x0 && l.immagine[2] === y0 && l.immagine[3] === x1 - x0 && l.immagine[4] === y1 - y0 && l.lettere === 'NP', JSON.stringify(l.immagine));
    await foto(page, `${sigla}-riquadro-collo`);
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(400);
    controlla('uscendo il riquadro sparisce', await page.evaluate(() => !document.querySelector('.misura-lente') || document.querySelector('.misura-lente').hidden));
    controlla('la pagina non si allarga', (await larga(page)) === opzioni.viewport.width, `${await larga(page)}`);
    controlla('nessun errore', a.errori.length === 0, a.errori.join(' | '));
    await a.contesto.close();
  }

  // ---------------------------------------------------------------- 4. movimento ridotto
  console.log('Movimento ridotto');
  for (const [nome, opzioni] of [COMPUTER[0], TELEFONO[0]]) {
    const a = await nuovo({ ...opzioni, reducedMotion: 'reduce' }), { page } = a;
    await page.waitForTimeout(300);
    await manda(page, TUTTO);
    await posata(page);
    await page.waitForTimeout(250);
    const f = await scartoFerma(page, { collo: 'francese', taschino: true, iniziali: TUTTO.iniziali });
    controlla(`${nome}: i pezzi stanno sull'immagine ferma, subito e senza dissolvenza`, f.s.visibile && f.max <= 0.5 && f.s.pezzi.every((p) => p.opacita === '1'), `${f.max.toFixed(3)} punti`);
    await manda(page, { ...TUTTO, collo: 'coreano' });
    await posata(page);
    await page.waitForTimeout(80);
    const subito = await page.evaluate(() => [...document.querySelectorAll('.configura__vesti .vesti__posto--collo img')].map((im) => im.getAttribute('src').split('/').pop().split('?')[0]));
    controlla(`${nome}: un collo nuovo prende subito il posto del vecchio`, subito.length === 1 && subito[0].startsWith('collo-coreano'), JSON.stringify(subito));
    if (nome.startsWith('computer')) {
      await page.focus('.misura[data-guida="torace"] input');
      await page.waitForTimeout(300);
      const z = await page.evaluate(() => document.querySelector('.configura__palco').style.getPropertyValue('--zoom'));
      controlla(`${nome}: lo zoom sulla misura c'è lo stesso`, z.includes('scale'), z);
      await foto(page, 'ridotto-zoom-torace');
    }
    controlla(`${nome}: nessun errore`, a.errori.length === 0, a.errori.join(' | '));
    await a.contesto.close();
  }

  // ---------------------------------------------------------------- 5. un file che manca; un avviso che arriva presto
  console.log('Un file che manca');
  {
    const contesto = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await contesto.newPage();
    const errori = [];
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errori.push(m.text()); });
    page.on('pageerror', (e) => errori.push(String(e)));
    await page.route(/collo-coreano-\d\.webp/, (r) => r.fulfill({ status: 404, body: '' }));
    // l'avviso arriva appena la pagina è letta, prima che la camicia che si muove sia pronta
    await page.addInitScript((d) => document.addEventListener('DOMContentLoaded', () => document.dispatchEvent(new CustomEvent('endero:camicia', { detail: d }))), { ...SENZA, ...TUTTO });
    await page.goto(PAGINA + '&rigida', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => 'viva' in document.querySelector('.configura__palco').dataset, null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(400);
    const presto = await page.evaluate(() => [...document.querySelectorAll('.configura__addosso .vesti__pezzo')].length);
    controlla('un avviso arrivato prima della camicia che si muove vale anche per lei', presto >= 3, `${presto} pezzi`);
    await manda(page, { ...TUTTO, collo: 'coreano' });
    await page.waitForTimeout(600);
    const resta = await page.evaluate(() => [...document.querySelectorAll('.configura__vesti .vesti__posto--collo img, .configura__addosso .vesti__posto--collo img')].map((im) => im.getAttribute('src').split('/').pop().split('?')[0]));
    controlla('se il file del collo manca, resta il collo di prima, su ogni livello', resta.length === 2 && resta.every((s) => s.startsWith('collo-francese')), JSON.stringify(resta));
    controlla('e nessun errore (a parte la richiesta non trovata)', errori.length === 0, errori.join(' | '));
    await contesto.close();
  }

  // ---------------------------------------------------------------- 6. colli con il loro posto per le iniziali
  // (l'italiano può essere un oggetto senza file; i riquadri possono avere misure diverse). Dati di prova messi qui
  console.log('Colli con il loro posto per le iniziali');
  {
    const P = JSON.parse(JSON.stringify(D));
    P.colli.italiano = { iniziali: P.iniziali.collo };
    P.colli.coreano = { file: P.colli.coreano.file, riquadro: [620, 215, 820, 360], iniziali: { centro: [700, 300], gradi: 10, alta: 6 } };
    const a = await nuovo(COMPUTER[0][1], '&rigida'), { page } = a;
    await page.route(/opzioni\/opzioni\.json/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(P) }));
    await page.reload({ waitUntil: 'networkidle' });
    await pronta(page);
    const sulCollo = { posizione: 'collo', lettere: 'EDR' };
    await manda(page, { collo: 'italiano', taschino: false, iniziali: sulCollo });
    await posata(page);
    await page.waitForTimeout(500);
    const it = await scartoFerma(page, { collo: 'italiano', iniziali: sulCollo }, P);
    controlla('l\'italiano come oggetto senza file: nessun pezzo, le iniziali al posto del collo', it.s.pezzi.length === 0 && it.lettere <= 6 * 0.3 * it.k, `${it.s.pezzi.length} pezzi, lettere a ${it.lettere.toFixed(2)}`);
    await manda(page, { collo: 'coreano', taschino: false, iniziali: sulCollo });
    await posata(page);
    await page.waitForTimeout(500);
    const co = await scartoFerma(page, { collo: 'coreano', iniziali: sulCollo }, P);
    controlla('il coreano con un riquadro di misura diversa: al suo punto, e le iniziali al posto del coreano', co.max <= 0.5 && co.lettere <= 6 * 0.3 * co.k, `${co.max.toFixed(3)} punti, lettere ${co.lettere.toFixed(2)}`);
    controlla('nessun errore', a.errori.length === 0, a.errori.join(' | '));
    await a.contesto.close();
  }

  // ---------------------------------------------------------------- 7. il tessuto colora la camicia (dal 2026-11-26)
  console.log('Il tessuto colora la camicia');
  const [cx, cy] = L.pezzi.camicia;
  /** Il colore di un punto del fotogramma sulla camicia tinta (la tela ritagliata, sul livello della camicia che dondola). */
  const colore = (page, x, y) => page.evaluate(([x, y, cx, cy]) => {
    const c = [...document.querySelectorAll('.configura__addosso canvas.vesti__tinta')].pop();
    if (!c) return null;
    const d = c.getContext('2d').getImageData(Math.round((x - cx) * 2), Math.round((y - cy) * 2), 1, 1).data;
    return [d[0], d[1], d[2], d[3]];
  }, [x, y, cx, cy]);
  const chiaro = (c) => (c ? (c[0] + c[1] + c[2]) / 3 : -1);
  const tinta = (page, quante = 1, attesa = 12000) => page.waitForFunction((n) => document.querySelectorAll('.configura__addosso canvas.vesti__tinta').length === n && (n === 0 || !!window.__vesti?.stato?.stoffa), quante, { timeout: attesa }).then(() => true, () => false);
  const PETTO = [600, 520], TASCA = [(D.taschino.riquadro[0] + D.taschino.riquadro[2]) / 2, (D.taschino.riquadro[1] + D.taschino.riquadro[3]) / 2 + 10], POLSO = [495, 852];
  const SCURO = 't0515', BIANCO = 't0501';
  for (const [modo, cerca] of [['stoffa accesa', '&comunque'], ['rigida', '&rigida']]) {
    const a = await nuovo(COMPUTER[0][1], cerca), { page } = a;
    await pronta(page);
    const perTinta = () => a.richieste.filter((u) => /trame\.json|\/stoffe\/|\/trama-|\/maschera-/.test(u)).map((u) => u.split('/').pop().split('?')[0]);
    controlla(`${modo}: finché non si sceglie un tessuto non si scarica nulla per tingere`, perTinta().length === 0, perTinta().join(', '));
    const caricate0 = await page.evaluate(() => window.__caricate);
    await manda(page, { tessuto: SCURO });
    controlla(`${modo}: scelto un tessuto, la camicia tinta compare`, await tinta(page));
    await page.waitForTimeout(500);
    let s = await page.evaluate(() => ({ ferma: document.querySelectorAll('.configura__vesti canvas.vesti__tinta').length, chiave: window.__vesti.stato.stoffa?.chiave, bianca: getComputedStyle(document.querySelector('.configura__addosso').previousElementSibling).opacity, classe: document.querySelector('.configura__addosso').classList.contains('vesti--tinta') }));
    const petto = await colore(page, ...PETTO);
    controlla(`${modo}: è del tessuto scelto (blu notte: ${petto})`, chiaro(petto) < 90 && petto[3] === 255 && s.ferma === 1 && /t0515\|t0515\|t0515\|\|$/.test(s.chiave), JSON.stringify({ petto, ...s }));
    const scaricati = perTinta();
    controlla(`${modo}: scarica una volta la trama, la maschera e il campione del tessuto`, ['trame.json', 'trama-base.png', 'maschera-base.png', 't0515.webp'].every((f) => scaricati.filter((x) => x === f).length === 1), scaricati.join(', '));
    if (modo === 'rigida') controlla('rigida: sotto la tinta la camicia bianca e i pezzi bianchi non si vedono', s.bianca === '0' && s.classe, JSON.stringify(s));
    else controlla('stoffa accesa: la tinta è entrata nella stoffa che ondeggia', (await page.evaluate(() => window.__caricate)) > caricate0 && (await rosa(page)) < 110, `${await rosa(page)}`);
    await foto(page, `tinta-${modo.split(' ')[0]}-blu`);
    // taschino e polsini con un tessuto loro; il corpo bianco
    await manda(page, { tessuto: BIANCO, taschino: true, taschino_tessuto: SCURO, polsino_tessuto: SCURO, collo: 'francese' });
    await page.waitForFunction(() => /t0501\|t0515\|t0515\|\|$/.test(window.__vesti.stato.stoffa?.chiave || ''), null, { timeout: 12000 }).catch(() => {});
    await page.waitForTimeout(500);
    const [p1, p2, p3] = [await colore(page, ...PETTO), await colore(page, ...TASCA), await colore(page, ...POLSO)];
    controlla(`${modo}: corpo bianco (${chiaro(p1).toFixed(0)}), taschino (${chiaro(p2).toFixed(0)}) e polsino (${chiaro(p3).toFixed(0)}) del loro tessuto`, chiaro(p1) > 150 && chiaro(p2) < 90 && chiaro(p3) < 90, JSON.stringify([p1, p2, p3]));
    s = await page.evaluate(() => ({ tele: document.querySelectorAll('canvas.vesti__tinta').length, chiave: window.__vesti.stato.stoffa?.chiave }));
    controlla(`${modo}: una tela per livello, senza tele rimaste appese (con il collo francese nella chiave)`, s.tele === 2 && /collo:francese/.test(s.chiave), JSON.stringify(s));
    await foto(page, `tinta-${modo.split(' ')[0]}-tasca-polsini`);
    // la guida alle misure: la tinta si toglie (camicia bianca di riferimento, velata) e poi torna
    await page.focus('.misura[data-guida="torace"] input');
    await page.waitForTimeout(2200);
    const inGuida = await page.evaluate(() => ({ tinta: +getComputedStyle(document.querySelector('.configura__vesti .vesti__posto--stoffa')).opacity, velo: +getComputedStyle(document.querySelector('.configura__velo')).opacity, pezzi: document.querySelectorAll('.configura__vesti img.vesti__pezzo').length }));
    controlla(`${modo}: nella guida alle misure la tinta si toglie e restano i pezzi bianchi, velati`, inGuida.tinta < 0.02 && inGuida.velo > 0.4 && inGuida.pezzi >= 2, JSON.stringify(inGuida));
    await foto(page, `tinta-${modo.split(' ')[0]}-guida`);
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(2200);
    const dopo = await page.evaluate(() => +getComputedStyle(document.querySelector('.configura__vesti .vesti__posto--stoffa')).opacity);
    controlla(`${modo}: chiusa la guida la tinta torna`, dopo > 0.98, String(dopo));
    // un tessuto che non c'è: la camicia torna bianca, con il suo collo e il suo taschino
    await manda(page, { tessuto: 'zzz', taschino: true, collo: 'francese' });
    controlla(`${modo}: con un tessuto senza campione la camicia torna bianca`, await tinta(page, 0), JSON.stringify(await page.evaluate(() => window.__vesti.stato.stoffa?.chiave)));
    await page.waitForTimeout(400);
    s = await page.evaluate(() => ({ bianca: getComputedStyle(document.querySelector('.configura__addosso').previousElementSibling).opacity, pezzi: document.querySelectorAll('.configura__addosso img.vesti__pezzo').length, classe: document.querySelector('.configura__addosso').classList.contains('vesti--tinta') }));
    controlla(`${modo}: e tornano la camicia bianca e i suoi pezzi`, s.bianca === '1' && s.pezzi === 2 && !s.classe, JSON.stringify(s));
    controlla(`${modo}: nessun errore`, a.errori.length === 0, a.errori.join(' | '));
    await a.contesto.close();
  }
  // sul telefono
  {
    const a = await nuovo(TELEFONO[0][1], '&rigida'), { page } = a;
    await pronta(page);
    await manda(page, { tessuto: SCURO, taschino: true, taschino_tessuto: BIANCO });
    const ok = await tinta(page);
    await page.waitForTimeout(500);
    const [p1, p2] = [await colore(page, ...PETTO), await colore(page, ...TASCA)];
    controlla(`telefono: la camicia si tinge, con il taschino del suo tessuto (${chiaro(p1).toFixed(0)}, ${chiaro(p2).toFixed(0)})`, ok && chiaro(p1) < 90 && chiaro(p2) > 150, JSON.stringify([p1, p2]));
    controlla('telefono: la pagina non si allarga', (await larga(page)) === TELEFONO[0][1].viewport.width);
    controlla('telefono: nessun errore', a.errori.length === 0, a.errori.join(' | '));
    await foto(page, 'tinta-telefono');
    await a.contesto.close();
  }
  // la rotella «filo che cuce»: compare se una scelta fa aspettare, e poi va via
  {
    const a = await nuovo(COMPUTER[0][1], '&rigida'), { page } = a;
    await pronta(page);
    await page.route(/trama-base\.png/, async (r) => { await new Promise((f) => setTimeout(f, 1800)); r.continue(); });
    await manda(page, { tessuto: SCURO });
    await page.waitForTimeout(900);
    const r1 = await page.evaluate(() => { const r = document.querySelector('.configura__cucitura'); if (!r || r.hidden) return null; const q = r.getBoundingClientRect(); return { testo: r.textContent.trim(), ruolo: r.getAttribute('role'), dentro: q.left >= 0 && q.right <= innerWidth && q.top >= 0 && q.bottom <= innerHeight }; });
    controlla(`la rotella compare mentre si aspetta: «${r1?.testo}»`, r1?.testo === 'Dacci un minuto, stiamo cucendo le ultime parti' && r1.ruolo === 'status' && r1.dentro, JSON.stringify(r1));
    await foto(page, 'rotella');
    const ok = await tinta(page);
    await page.waitForTimeout(300);
    controlla('finito, la rotella va via e la camicia è tinta', ok && await page.evaluate(() => document.querySelector('.configura__cucitura').hidden));
    controlla('rotella: nessun errore', a.errori.length === 0, a.errori.join(' | '));
    await a.contesto.close();
  }
  // senza scheda grafica la camicia resta bianca, con i suoi pezzi, senza errori
  {
    const contesto = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await contesto.newPage();
    const errori = [];
    page.on('console', (m) => { if (m.type() === 'error') errori.push(m.text()); });
    page.on('pageerror', (e) => errori.push(String(e)));
    await page.addInitScript(() => { const prima = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (tipo, ...a) { return /webgl/.test(tipo) ? null : prima.call(this, tipo, ...a); }; });
    await page.goto(PAGINA + '&rigida', { waitUntil: 'networkidle' });
    await pronta(page);
    await manda(page, { tessuto: SCURO, taschino: true, collo: 'francese' });
    await page.waitForTimeout(1500);
    const s = await page.evaluate(() => ({ tele: document.querySelectorAll('canvas.vesti__tinta').length, pezzi: document.querySelectorAll('.configura__addosso img.vesti__pezzo').length, rotella: !!document.querySelector('.configura__cucitura:not([hidden])') }));
    controlla('senza scheda grafica: niente tinta, i pezzi bianchi ci sono, la rotella non resta', s.tele === 0 && s.pezzi === 2 && !s.rotella, JSON.stringify(s));
    controlla('senza scheda grafica: nessun errore', errori.length === 0, errori.join(' | '));
    await contesto.close();
  }
  // ---- ciò che ha trovato la revisione del 2026-11-26: la tinta deve reggere a una scheda grafica che si perde, a un
  // file che non arriva e a un file che manca
  const MARRONE = 't0513';
  const contesti = (page) => page.addInitScript(() => {
    window.__gl = [];
    const prima = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (tipo, ...a) { const c = prima.call(this, tipo, ...a); if (c && /webgl/.test(tipo) && !window.__gl.includes(c)) window.__gl.push(c); return c; };
  });
  {
    // la scheda grafica si riprende il contesto della tinta (telefono in secondo piano): il tessuto dopo tinge lo stesso
    const contesto = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await contesto.newPage();
    const errori = [];
    page.on('pageerror', (e) => errori.push(String(e)));
    await contesti(page);
    await page.goto(PAGINA + '&rigida', { waitUntil: 'networkidle' });
    await pronta(page);
    await manda(page, { tessuto: SCURO });
    await tinta(page); await posata(page);
    const persi = await page.evaluate(() => { let n = 0; for (const c of window.__gl) if (!c.canvas.isConnected) { c.getExtension('WEBGL_lose_context')?.loseContext(); n++; } return n; });
    await page.waitForTimeout(300);
    await manda(page, { tessuto: BIANCO });
    await posata(page); await page.waitForTimeout(600);
    const dopo = await colore(page, ...PETTO);
    controlla('persa la scheda grafica della tinta, il tessuto scelto dopo colora lo stesso la camicia', persi === 1 && chiaro(dopo) > 150, `${persi} contesti persi, petto ${JSON.stringify(dopo)}`);
    controlla('scheda grafica persa: nessun errore', errori.length === 0, errori.join(' | '));
    await contesto.close();
  }
  {
    // un campione che non arriva mai, poi un altro tessuto: la camicia prende il secondo e la rotella non resta accesa
    const a = await nuovo(COMPUTER[0][1], '&rigida'), { page } = a;
    await pronta(page);
    await page.route(new RegExp(`/stoffe/${MARRONE}\\.webp`), () => {});             // (mai una risposta)
    await manda(page, { tessuto: MARRONE });
    await page.waitForTimeout(1200);
    const gira = await page.evaluate(() => !!document.querySelector('.configura__cucitura:not([hidden])'));
    await manda(page, { tessuto: SCURO });
    const ok = await tinta(page);
    await posata(page); await page.waitForTimeout(500);
    const s = await page.evaluate(() => ({ rotella: !!document.querySelector('.configura__cucitura:not([hidden])'), chiave: window.__vesti.stato.stoffa?.chiave || '' }));
    controlla('un campione che non arriva: la rotella gira; scelto un altro tessuto la camicia lo prende e la rotella va via', gira && ok && !s.rotella && s.chiave.includes(SCURO), JSON.stringify({ gira, ok, ...s }));
    await a.contesto.close();
  }
  {
    // un campione che manca (404) dopo un tessuto già sulla camicia: la camicia non resta del tessuto di prima (torna
    // bianca), e quando il file torna si tinge da sola, senza toccare nulla
    const a = await nuovo(COMPUTER[0][1], '&rigida'), { page } = a;
    await pronta(page);
    await manda(page, { tessuto: SCURO });
    await tinta(page); await posata(page);
    let manca = true;
    await page.route(new RegExp(`/stoffe/${MARRONE}\\.webp`), (r) => (manca ? r.fulfill({ status: 404, body: '' }) : r.continue()));
    await manda(page, { tessuto: MARRONE });
    await posata(page); await page.waitForTimeout(700);
    const senza = await page.evaluate(() => ({ stoffa: !!window.__vesti.stato.stoffa, tele: document.querySelectorAll('.configura__addosso canvas.vesti__tinta').length, rotella: !!document.querySelector('.configura__cucitura:not([hidden])') }));
    controlla('un campione che manca: la camicia non resta del tessuto di prima, torna bianca, senza rotella', !senza.stoffa && senza.tele === 0 && !senza.rotella, JSON.stringify(senza));
    manca = false;
    const torna = await page.waitForFunction((id) => (window.__vesti.stato.stoffa?.chiave || '').includes(id), MARRONE, { timeout: 12000 }).then(() => true, () => false);
    controlla('quando il campione torna, la camicia si tinge da sola', torna);
    await a.contesto.close();
  }
  {
    // una scheda grafica che non basta alla tinta (manca l'estensione): un tentativo solo, non un contesto a ogni scelta
    const contesto = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await contesto.newPage();
    const errori = [];
    page.on('pageerror', (e) => errori.push(String(e)));
    await contesti(page);
    await page.addInitScript(() => {
      for (const C of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
        if (!C) continue;
        const prima = C.prototype.getExtension;
        C.prototype.getExtension = function (nome) { return nome === 'EXT_shader_texture_lod' ? null : prima.call(this, nome); };
      }
    });
    await page.goto(PAGINA + '&comunque', { waitUntil: 'networkidle' });
    await pronta(page);
    const prima = await page.evaluate(() => window.__gl.length);
    for (const id of [SCURO, BIANCO, MARRONE, SCURO, BIANCO, MARRONE]) { await manda(page, { tessuto: id }); await posata(page); await page.waitForTimeout(250); }
    const s = await page.evaluate(() => ({ contesti: window.__gl.length, vivi: window.__gl.filter((c) => !c.isContextLost()).length, tele: document.querySelectorAll('canvas.vesti__tinta').length, onda: !!document.querySelector('.configura__onda') }));
    controlla('scheda grafica che non basta alla tinta: un tentativo solo (rilasciato), la camicia resta bianca e il tessuto che ondeggia resta', s.contesti <= prima + 1 && s.vivi <= prima && s.tele === 0 && s.onda, JSON.stringify({ prima, ...s }));
    controlla('scheda grafica che non basta: nessun errore', errori.length === 0, errori.join(' | '));
    await contesto.close();
  }
  {
    // Dalla seconda revisione del 26: (1) un collo più piccolo (coreano, diplomatico) dipinge la parete dove quello di
    // base non c'è più: lì la foto non è camicia e non va tinta (veniva una riga quasi nera lungo le spalle); (2) su un
    // rigato contrastato il disegno arriva fino al bordo e alle cuciture (prima lì c'era il colore medio: un profilo rosa)
    const a = await nuovo(COMPUTER[0][1], '&rigida'), { page } = a;
    await pronta(page);
    const tela = () => page.evaluate(() => { const c = [...document.querySelectorAll('.configura__addosso canvas.vesti__tinta')].pop(); window.__prima = window.__ora; window.__ora = c.getContext('2d').getImageData(0, 0, c.width, c.height); });
    await manda(page, { tessuto: BIANCO, collo: 'coreano' }); await tinta(page); await posata(page); await page.waitForTimeout(500); await tela();
    await manda(page, { tessuto: 't2408', collo: 'coreano' }); await posata(page); await page.waitForTimeout(700); await tela();
    const parete = await page.evaluate(() => {
      const a = window.__prima.data, b = window.__ora.data;
      let parete = 0, cambiati = 0;
      for (let i = 0; i < a.length; i += 4) {
        if (a[i + 3] < 250 || a[i + 2] < 60 || (a[i + 2] - a[i]) / a[i + 2] < 0.62) continue;       // (la parete: blu pieno)
        parete++;
        if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 45) cambiati++;
      }
      return { parete, cambiati };
    });
    controlla('collo coreano: la parete dipinta dal collo non prende il colore del tessuto', parete.parete > 1000 && parete.cambiati < 80, JSON.stringify(parete));
    await manda(page, { tessuto: 't2920' }); await posata(page); await page.waitForTimeout(700); await tela();
    const rosa = await page.evaluate(() => {
      const { data: d, width: w, height: h } = window.__ora;
      const vuoto = (x, y) => x < 0 || y < 0 || x >= w || y >= h || d[(y * w + x) * 4 + 3] < 40;
      let fascia = 0, rosa = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (d[i + 3] < 250) continue;
        if (!(vuoto(x - 5, y) || vuoto(x + 5, y) || vuoto(x, y - 5) || vuoto(x, y + 5))) continue;       // (solo il contorno)
        const R = d[i], G = d[i + 1], B = d[i + 2];
        if (R < 60 || Math.abs(G - B) > 40) continue;                                                // (ombre profonde, gruccia)
        fascia++;
        const s = (R - Math.min(G, B)) / R;                                                          // 0 bianco, 0.8 rosso
        if (s > 0.28 && s < 0.52) rosa++;
      }
      return { fascia, rosa, parte: +(rosa / fascia).toFixed(3) };
    });
    controlla('rigato rosso e bianco: sul contorno ci sono le righe, non una fascia di colore medio', rosa.fascia > 5000 && rosa.parte < 0.55, JSON.stringify(rosa));
    await a.contesto.close();
  }
  {
    // I colli del 28 (proprietario: «Aggiungere 3 colli… Club… Small… Small Bottondown»), tinti come gli altri. Con una
    // tinta unita chiara e una scura, un rigato e un quadretto, nel riquadro dei colli la stoffa prende il tessuto
    // quanto nel collo da cui ciascuno nasce (small dall'italiano, small button down dal button down, club dal
    // francese): nessuna parte rimasta bianca, del tessuto di prima o senza tinta; e la parete intorno non si tinge.
    const NUOVI = [['small', 'italiano'], ['small_button_down', 'button_down'], ['club', 'francese']];
    const STOFFE = [['tinta unita chiara', 't0502'], ['tinta unita scura', SCURO], ['rigato', 't2920'], ['quadretti', 't1504']];
    const a = await nuovo(COMPUTER[0][1], '&rigida'), { page } = a;
    await pronta(page);
    // il riquadro che contiene tutti i colli, nella tela (grande il doppio del fotogramma, dal pezzo della camicia)
    const tutti = Object.values(D.colli).filter((c) => c?.riquadro).map((c) => c.riquadro);
    const box = [Math.min(...tutti.map((r) => r[0])), Math.min(...tutti.map((r) => r[1])), Math.max(...tutti.map((r) => r[2])), Math.max(...tutti.map((r) => r[3]))].map((v, i) => Math.round((v - (i % 2 ? cy : cx)) * 2));
    // il giro del collo, fra la gruccia e il colletto (punti del fotogramma): lo small del 25 novembre, staccato dal
    // listino, lì scopriva la parete; più in basso, sul profilo delle spalle, un colletto più corto ne scopre un filo
    const giro = [690, 235, 770, 300].map((v, i) => Math.round((v - (i % 2 ? cy : cx)) * 2));
    const aspetta = (collo, id) => page.waitForFunction(([collo, id]) => {
      const k = window.__vesti?.stato?.stoffa?.chiave || '';
      return k.endsWith(`${id}|${id}|${id}||`) && (collo === 'italiano' ? !k.includes('collo:') : k.includes(`collo:${collo}|`));
    }, [collo, id], { timeout: 15000 }).then(() => true, () => false);
    const tela = (nome) => page.evaluate((nome) => { const c = [...document.querySelectorAll('.configura__addosso canvas.vesti__tinta')].pop(); window[nome] = c.getContext('2d').getImageData(0, 0, c.width, c.height); }, nome);
    const misura = async (collo, id) => {
      await manda(page, { tessuto: BIANCO, collo }); await tinta(page); const ok1 = await aspetta(collo, BIANCO); await posata(page); await page.waitForTimeout(400); await tela('__bianca');
      await manda(page, { tessuto: id, collo }); const ok2 = await aspetta(collo, id); await posata(page); await page.waitForTimeout(400); await tela('__tinta');
      const m = await page.evaluate(([[x0, y0, x1, y1], [gx0, gy0, gx1, gy1]]) => {
        const a = window.__bianca, b = window.__tinta, w = a.width;
        let stoffa = 0, ferma = 0, parete = 0, pareteTinta = 0, pareteCollo = 0;
        for (let y = Math.max(0, y0); y < Math.min(a.height, y1); y++) for (let x = Math.max(0, x0); x < Math.min(w, x1); x++) {
          const i = (y * w + x) * 4;
          if (a.data[i + 3] < 250 || b.data[i + 3] < 250) continue;
          const R = a.data[i], G = a.data[i + 1], B = a.data[i + 2];
          const d = Math.abs(R - b.data[i]) + Math.abs(G - b.data[i + 1]) + Math.abs(B - b.data[i + 2]);
          if (B >= 60 && (B - R) / B >= 0.62) {                                                           // (la parete: blu pieno)
            parete++; if (d > 45) pareteTinta++;
            if (x >= gx0 && x < gx1 && y >= gy0 && y < gy1) pareteCollo++;
            continue;
          }
          if (Math.min(R, G, B) < 120 || Math.max(R, G, B) - Math.min(R, G, B) > 40) continue;          // (gruccia, ombre profonde)
          stoffa++;
          if (d <= 8) ferma++;                                                                             // non ha preso il tessuto
        }
        return { stoffa, ferma, parete, pareteTinta, pareteCollo, quota: +(ferma / Math.max(1, stoffa)).toFixed(4) };
      }, [box, giro]);
      return { ...m, pronta: ok1 && ok2 };
    };
    for (const [nomeStoffa, id] of STOFFE) {
      for (const [collo, padre] of NUOVI) {
        const n = await misura(collo, id), p = await misura(padre, id);
        controlla(`collo ${collo}, ${nomeStoffa}: la stoffa del collo prende il tessuto come nel ${padre}`, n.pronta && p.pronta && n.stoffa > 0.6 * p.stoffa && n.quota <= p.quota + 0.02,
          JSON.stringify({ nuovo: n, [padre]: p }));
        controlla(`collo ${collo}, ${nomeStoffa}: la parete intorno al collo non si tinge`, n.pareteTinta < 80, JSON.stringify({ parete: n.parete, tinta: n.pareteTinta }));
        // il colletto resta attaccato al listino: nel giro del collo non si scopre più parete che nel collo da cui nasce
        // (lo small del 25 novembre, tagliato lungo il lato cucito, si staccava e lasciava vedere la parete:
        // proprietario, 2026-11-28, «è come se il collo non fosse attaccato alla camicia»)
        if (nomeStoffa === 'tinta unita chiara') controlla(`collo ${collo}: attaccato, nel giro del collo non si vede più parete che nel ${padre}`, n.pareteCollo <= p.pareteCollo + 20, JSON.stringify({ [collo]: n.pareteCollo, [padre]: p.pareteCollo }));
        if (collo === 'club' && id === 't0502') await foto(page, 'colli-nuovi-club-celeste');
      }
    }
    controlla('colli del 28 tinti: nessun errore', a.errori.length === 0, a.errori.join(' | '));
    await a.contesto.close();
  }
  {
    // Dalla seconda revisione del 26: nei campi di spalle (spalla, lunghezza dietro) la camicia tinta si scioglie PRIMA
    // del giro (il filmato è della camicia bianca: partendo subito la tinta spariva di colpo), e uscendo il velo resta
    // finché la camicia non è di nuovo di fronte; solo allora velo e tinta si scambiano, in dissolvenza (prima: due
    // secondi di camicia bianca piena e la tinta che tornava di colpo). In un browser senza la scheda grafica finta:
    // con quella, dopo lo zoom, le dissolvenze non avanzano e i numeri non dicono nulla.
    const altro = await chromium.launch();
    const contesto = await altro.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await contesto.newPage();
    await page.addInitScript(() => {
      window.__log = []; let ultimo = '';
      window.__azzera = () => { window.__log.length = 0; ultimo = ''; };       // (lo stato di adesso si riscrive subito)
      setInterval(() => {
        const q = document.querySelector('.configura__palco'); if (!q) return;
        const op = (s) => { const e = q.querySelector(s); return e ? +(+getComputedStyle(e).opacity).toFixed(2) : -1; };
        const v = { girata: 'girata' in q.dataset, ferma: 'guidaFerma' in q.dataset, tinta: op('.configura__vesti .vesti__posto--stoffa'), velo: op('.configura__velo') };
        const s = JSON.stringify(v);
        if (s !== ultimo) { ultimo = s; window.__log.push(v); }
      }, 30);
    });
    await page.goto(PAGINA + '&rigida', { waitUntil: 'networkidle' });
    await pronta(page);
    await manda(page, { tessuto: SCURO });
    const tinta_ok = await tinta(page);
    await posata(page); await page.waitForTimeout(800);
    await page.evaluate(() => window.__azzera());
    await page.focus('.misura[data-guida="spalla"] input');
    await page.waitForFunction(() => 'girata' in document.querySelector('.configura__palco').dataset, null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(3500);
    const entrata = await page.evaluate(() => window.__log.slice());
    const alGiro = entrata.find((v) => v.girata);
    controlla('campo di spalle: la tinta si scioglie prima che la camicia si giri', tinta_ok && !!alGiro && entrata.filter((v) => !v.girata).some((v) => v.tinta > 0.2 && v.tinta < 0.8) && entrata.filter((v) => !v.girata).at(-1).tinta <= 0.12, JSON.stringify(entrata.filter((v) => !v.girata).slice(-3)));
    await page.evaluate(() => window.__azzera());
    await page.waitForTimeout(80);
    await page.evaluate(() => document.activeElement.blur());
    await page.waitForFunction(() => !('guidaFerma' in document.querySelector('.configura__palco').dataset), null, { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(600);
    const uscita = await page.evaluate(() => window.__log.slice());
    const diSpalle = uscita.filter((v) => v.girata), poi = uscita.filter((v) => !v.girata && v.ferma), ripresa = uscita.find((v) => !v.girata && !v.ferma);
    controlla('uscendo da un campo di spalle il velo resta finché la camicia non si è rigirata', diSpalle.length > 0 && diSpalle.every((v) => v.velo >= 0.4 && v.tinta <= 0.05), JSON.stringify(diSpalle.slice(-2)));
    controlla('poi velo e tinta si scambiano in dissolvenza, e solo dopo la camicia riparte', poi.some((v) => v.tinta > 0.15 && v.tinta < 0.9) && !!ripresa && ripresa.tinta >= 0.9 && ripresa.velo <= 0.1, JSON.stringify({ poi: poi.slice(0, 3), ripresa }));
    await altro.close();
  }
  // le iniziali: il corsivo inglese (proprietario, 2026-11-27) e il filo del colore scelto dal cliente
  {
    const FAMIGLIA = 'Endero Iniziali Inglese';
    const a = await nuovo(COMPUTER[0][1], '&rigida'), { page } = a;
    await pronta(page);
    await manda(page, { iniziali: { posizione: 'cuore', lettere: 'NP' } });
    await posata(page);
    await page.waitForTimeout(900);
    const filo = () => page.evaluate(() => [...document.querySelectorAll('.configura__addosso .vesti__iniziali text, .configura__vesti .vesti__iniziali text')].map((x) => x.getAttribute('fill')).filter((f) => f && f.startsWith('#')));
    let s = await page.evaluate((f) => ({ attributo: document.querySelector('.vesti__iniziali')?.getAttribute('font-family') || '', pronto: document.fonts.check(`20px "${f}"`) && [...document.fonts].some((x) => x.family.replace(/"/g, '') === f && x.status === 'loaded') }), FAMIGLIA);
    controlla(`iniziali: scritte in «${FAMIGLIA}», carattere scaricato dal sito`, s.attributo.includes(FAMIGLIA) && s.pronto, JSON.stringify(s));
    const prima = await filo();
    controlla('iniziali: finché non si sceglie il colore il filo è blu Endero', prima.length > 0 && prima.every((f) => f === '#0f285e'), JSON.stringify(prima));
    await manda(page, { iniziali: { posizione: 'cuore', lettere: 'NP', colore: '#FFFFFF' } });
    await posata(page);
    await page.waitForTimeout(700);
    const dopo = await filo();
    controlla('iniziali: con un colore scelto il filo è di quel colore', dopo.length > 0 && dopo.every((f) => f === '#ffffff'), JSON.stringify(dopo));
    await manda(page, { iniziali: { posizione: 'cuore', lettere: 'NP', colore: 'url(javascript:1)' } });
    await posata(page);
    await page.waitForTimeout(700);
    const strano = await filo();
    controlla('iniziali: un colore che non è un colore torna al blu Endero', strano.length > 0 && strano.every((f) => f === '#0f285e'), JSON.stringify(strano));
    controlla('iniziali: nessun errore', a.errori.length === 0, a.errori.join(' | '));
    const altri = a.richieste.filter((u) => /iniziali-(corsivo|romano)/.test(u));
    controlla('iniziali: gli altri due caratteri non si scaricano più', altri.length === 0, altri.join(', '));
    await a.contesto.close();
  }

  // ---------------------------------------------------------------- 9. la miniatura per le email dell'ordine (2026-11-27)
  // Una foto della camicia com'è: tinta davvero (con un tessuto colorato si vede), e mai una camicia diversa dalla
  // scelta dell'ordine: collo o taschino che non arrivano, tela della tinta svuotata, scelta cambiata → nessuna foto
  console.log('La miniatura per le email dell\'ordine');
  {
    const ROSSO = { ...SENZA, tessuto: 't1504', collo: 'francese', taschino: true, taschino_tessuto: 't1504', iniziali: { posizione: 'cuore', lettere: 'NP', colore: '#ffffff' } };
    const leggi = (page, d) => page.evaluate(async (x) => {
      const u = await window.__miniatura(x);
      if (!u) return null;
      const im = new Image();
      im.src = u;
      await im.decode();
      const c = document.createElement('canvas');
      c.width = im.naturalWidth; c.height = im.naturalHeight;
      const g = c.getContext('2d');
      g.drawImage(im, 0, 0);
      const media = (x0, y0, w, h) => { const d = g.getImageData(x0, y0, w, h).data; const s = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) s[k] += d[i + k]; return s.map((v) => Math.round(v / (d.length / 4))); };
      return { lato: [im.naturalWidth, im.naturalHeight], kb: Math.round(((u.length - 23) * 0.75) / 1024), petto: media(430, 600, 60, 100), angolo: media(4, 4, 20, 20) };
    }, d);
    {
      const a = await nuovo(COMPUTER[0][1]), { page } = a;
      await pronta(page);
      await manda(page, ROSSO);
      await posata(page);
      await page.waitForTimeout(800);
      let m = await leggi(page, ROSSO);
      controlla('miniatura: 1200 × 1200, al più 245 KB, con il tessuto scelto (vichy rosso sul petto, non la camicia bianca)', m && m.lato.join() === '1200,1200' && m.kb <= 245 && m.petto[0] > m.petto[2] + 25 && m.petto[0] > m.petto[1] + 15, JSON.stringify(m));
      m = await leggi(page, { ...ROSSO, tessuto: 't0505', taschino_tessuto: 't0505' });
      controlla('miniatura: una scelta diversa da quella che è sulla camicia → nessuna foto', m === null, JSON.stringify(m));
      // la tela della camicia tinta svuotata (il telefono che si riprende la memoria): nessuna foto bianca
      await page.evaluate(() => { const t = window.__vesti.stato.stoffa.ferma; t.getContext('2d').clearRect(0, 0, t.width, t.height); });
      m = await leggi(page, ROSSO);
      controlla('miniatura: con la tela della tinta svuotata → nessuna foto (mai la camicia bianca)', m === null, JSON.stringify(m));
      controlla('miniatura: nessun errore', a.errori.length === 0, a.errori.join(' | '));
      await a.contesto.close();
    }
    for (const [nome, file, d] of [['il collo', /collo-diplomatico-\d\.webp/, { ...ROSSO, collo: 'diplomatico' }], ['il taschino', /taschino-\d\.webp/, ROSSO]]) {
      const a = await nuovo(COMPUTER[0][1]), { page } = a;
      await pronta(page);
      await page.route(file, (r) => r.fulfill({ status: 404, body: '' }));
      await manda(page, d);
      await posata(page);
      await page.waitForTimeout(800);
      const m = await leggi(page, d);
      controlla(`miniatura: se il file del${nome.slice(2)} non arriva → nessuna foto (sulla camicia c'è quello di prima)`, m === null, JSON.stringify(m));
      await a.contesto.close();
    }
  }

  // ---------------------------------------------------------------- 10. i dettagli da vicino (2026-12-03)
  // Fintone e interno del collo tinti sulla camicia intera; e mentre si sceglie interno collo, interno polso, asola,
  // filato o iniziali la parte si vede da vicino: sul computer lo zoom del palco con sopra la vista nitida, sul telefono
  // un riquadro fisso in alto. Gli avvisi `endero:parte` (che nel sito manda scheda.js) li manda questo controllo.
  console.log('I dettagli da vicino');
  {
    const CAMICIA = base + '/camicie-su-misura/configuratore/?senza-passi&manuale';
    const ROSSO = 't0511', RIGHE = 't2704';
    const SCELTE = { ...SENZA, fintone_tessuto: '', interno_collo_tessuto: '', interno_polso_tessuto: '', asola_colore: '', filato_colore: '', iniziali_posto: '' };
    const sceglie = (page, d) => page.evaluate((x) => document.dispatchEvent(new CustomEvent('endero:camicia', { detail: x })), { ...SCELTE, ...d });
    const parte = (page, p) => page.evaluate((x) => document.dispatchEvent(new CustomEvent('endero:parte', { detail: { parte: x, campo: null } })), p);
    /** Aspetta la vista nuova (quelle di prima si segnano, e vanno via): sul palco o nel riquadro del telefono. */
    const SEL = '.configura__dettaglio .dettaglio__quadro canvas, .dettaglio-lente:not([hidden]) canvas';
    const segna = (page) => page.evaluate((s) => document.querySelectorAll(s).forEach((c) => { c.dataset.vecchia = ''; }), SEL);
    // (non il film del polsino, che entrando nell'interno polso la precede: quella che resta)
    const nuova = (page, attesa = 25000) => page.waitForFunction((s) => { const c = [...document.querySelectorAll(s)]; return c.length === 1 && !('vecchia' in c[0].dataset) && !('film' in c[0].dataset) && getComputedStyle(c[0].closest('.dettaglio__quadro') || c[0]).opacity === '1'; }, SEL, { timeout: attesa }).then(() => true, () => false);
    // Il film del polsino (2026-12-03: «un animazione che fa aprire il polso e lo risvolta cosi da far capire che stiamo
    // guardando l'interno», «Ogni volta che entro nella voce»): quante volte è partito, e com'era al primo fotogramma
    const FILM = 'canvas[data-film]';
    const contaFilm = (page) => page.evaluate((sel) => {
      window.__film = { volte: 0, primo: null };
      new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) {
        const c = n.nodeType === 1 ? (n.matches(sel) ? n : n.querySelector(sel)) : null;
        if (!c) continue;
        window.__film.volte++;
        // (il colore dove, a polsino risvoltato, c'è il risvolto: all'inizio lì c'è la manica)
        const d = c.getContext('2d').getImageData(Math.round(c.width * 0.42) - 4, Math.round(c.height * 0.5) - 4, 9, 9).data;
        const m3 = [0, 0, 0];
        for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) m3[k] += d[i + k];
        window.__film.primo = { misura: [c.width, c.height], colore: m3.map((v) => Math.round(v / (d.length / 4))) };
      } }).observe(document.body, { childList: true, subtree: true });
    }, FILM);
    const film = (page) => page.evaluate(() => window.__film);
    const delFilm = (richieste) => richieste.filter((u) => /\/film-polsino/.test(u)).map((u) => u.split('/').pop().split('?')[0]);
    /** Com'è la vista adesso: dove sta, quanto è grande la tela, il riquadro del fotogramma che copre (sul palco). */
    const stato = (page) => page.evaluate((s) => {
      const palco = document.querySelector('.configura__palco'), scheda = document.querySelector('[data-configuratore]').closest('.configura__scheda, .scheda, section > div') || document.querySelector('[data-configuratore]');
      const c = document.querySelector(s), q = c?.closest('.dettaglio__quadro'), sc = document.querySelector('.dettaglio-lente');
      const r = (e) => { const x = e.getBoundingClientRect(); return [x.left, x.top, x.right, x.bottom].map((v) => Math.round(v)); };
      const R = q ? [parseFloat(q.style.left) * 18, parseFloat(q.style.top) * 10, (parseFloat(q.style.left) + parseFloat(q.style.width)) * 18, (parseFloat(q.style.top) + parseFloat(q.style.height)) * 10] : null;
      return {
        palco: 'dettaglio' in palco.dataset, zoom: palco.style.getPropertyValue('--zoom'), tela: c ? [c.width, c.height] : null, R,
        quadro: q ? r(q) : null, scatola: sc && !sc.hidden ? r(sc) : null, modulo: r(document.querySelector('[data-configuratore]')), palcoR: r(palco),
        testata: Math.round(document.querySelector('[data-testata]')?.getBoundingClientRect().bottom || 0), larga: document.documentElement.scrollWidth,
      };
    }, SEL);
    /** Il colore medio della vista intorno a un punto: del fotogramma (`R`: il riquadro che la vista copre) o, senza `R`,
     *  in frazioni della tela. */
    const colore = (page, x, y, R = null, lato = 5) => page.evaluate(([s, x, y, R, lato]) => {
      const c = document.querySelector(s);
      if (!c) return null;
      const px = R ? ((x - R[0]) / (R[2] - R[0])) * c.width : x * c.width, py = R ? ((y - R[1]) / (R[3] - R[1])) * c.height : y * c.height;
      const d = c.getContext('2d').getImageData(Math.round(px - lato / 2), Math.round(py - lato / 2), lato, lato).data;
      const m = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) m[k] += d[i + k];
      return m.map((v) => Math.round(v / (d.length / 4)));
    }, [SEL, x, y, R, lato]);
    const rosso = (c) => !!c && c[0] > c[1] + 60 && c[0] > c[2] + 60;
    const bluFilo = (c) => !!c && c[2] > c[0] + 25;
    const chiaroPieno = (c) => !!c && Math.min(...c) > 120 && Math.max(...c) - Math.min(...c) < 60;
    const B = D.primi.bottone, PO = D.primi.polsino, IC = D.interno_collo.centro;

    // ---- computer
    {
      const a = await nuovo(COMPUTER[0][1]), { page } = a;
      await page.goto(CAMICIA, { waitUntil: 'networkidle' });
      await pronta(page);
      const perViste = () => a.richieste.filter((u) => /\/finestra-|\/primo-[a-z]+-(trama|maschera|zone)|\/film-/.test(u)).map((u) => u.split('/').pop().split('?')[0]);
      await contaFilm(page);
      controlla('dettagli: finché non si guarda una parte non si scarica nulla per tingerla', perViste().length === 0, perViste().join(', '));
      // la camicia intera: fintone e interno del collo nel loro tessuto, il resto no
      await sceglie(page, { tessuto: BIANCO, fintone_tessuto: ROSSO, interno_collo_tessuto: ROSSO });
      controlla('camicia intera: con fintone e interno collo in un altro tessuto la camicia tinta compare', await tinta(page));
      await posata(page); await page.waitForTimeout(400);
      const intera = (x, y) => page.evaluate(([x, y, cx, cy]) => {
        const c = [...document.querySelectorAll('.configura__addosso canvas.vesti__tinta')].pop();
        if (!c) return null;
        const d = c.getContext('2d').getImageData(Math.round((x - cx) * 2) - 1, Math.round((y - cy) * 2) - 1, 3, 3).data;
        const m = [0, 0, 0];
        for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) m[k] += d[i + k];
        return m.map((v) => Math.round(v / 9));
      }, [x, y, cx, cy]);
      const traBottoni = [D.bottoni.centri[2][0], (D.bottoni.centri[2][1] + D.bottoni.centri[3][1]) / 2];
      let c1 = await intera(...traBottoni), c2 = await intera(...IC), c3 = await intera(...PETTO);
      controlla(`camicia intera: il fintone è rosso (${c1}), l'interno del collo pure (${c2}), il petto resta bianco (${c3})`, rosso(c1) && rosso(c2) && !rosso(c3) && chiaro(c3) > 120, JSON.stringify({ c1, c2, c3 }));
      await sceglie(page, { tessuto: BIANCO, fintone_tessuto: ROSSO });
      await page.waitForFunction(() => !window.__vesti.cucendo, null, { timeout: 12000 }).catch(() => {}); await page.waitForTimeout(600);
      c1 = await intera(...traBottoni); c2 = await intera(...IC);
      controlla(`camicia intera: solo il fintone → rosso lui (${c1}), l'interno del collo torna del tessuto della camicia (${c2})`, rosso(c1) && !rosso(c2), JSON.stringify({ c1, c2 }));
      await foto(page, 'dettagli-intera');

      // l'interno del collo da vicino
      await sceglie(page, { tessuto: RIGHE, fintone_tessuto: ROSSO, interno_collo_tessuto: ROSSO });
      await posata(page);
      await segna(page);
      await parte(page, 'interno_collo');
      controlla('interno collo: la vista compare sul palco', await nuova(page));
      let s = await stato(page);
      const libero = (s) => [s.palcoR[0], Math.max(s.palcoR[1], s.testata), s.modulo[0], Math.min(s.palcoR[3], 900)];
      const copre = (s) => { const L = libero(s); return s.quadro && s.quadro[0] <= L[0] + 2 && s.quadro[2] >= L[2] - 40 && s.quadro[1] <= L[1] + 2 && s.quadro[3] >= L[3] - 2; };
      controlla('interno collo: il palco è in zoom, e la vista copre tutta la camicia che si vede (i bordi sfumati cadono fuori)', s.palco && !!s.zoom && !s.scatola && copre(s), JSON.stringify(s));
      // (fitta: almeno un punto della tela per ogni punto dello schermo che occupa)
      controlla(`interno collo: la tela è fitta (${s.tela})`, s.tela && s.quadro && s.tela[0] >= (s.quadro[2] - s.quadro[0]) * 0.98 && s.tela[0] >= 1000, JSON.stringify(s));
      c1 = await colore(page, IC[0], IC[1], s.R, 9);
      controlla(`interno collo: la fascetta dietro la nuca è del suo tessuto (rosso: ${c1})`, rosso(c1), JSON.stringify(c1));
      controlla('interno collo: scaricati la trama, la maschera e le zone della finestra del collo, una volta', ['finestra-collo-italiano-trama.png', 'finestra-collo-italiano-maschera.png', 'finestra-collo-italiano-zone.png'].every((f) => perViste().filter((x) => x === f).length === 1), perViste().join(', '));
      await foto(page, 'dettagli-interno-collo');
      // un altro collo: la sua finestra
      await segna(page);
      await sceglie(page, { tessuto: RIGHE, collo: 'coreano', interno_collo_tessuto: ROSSO });
      controlla('interno collo: cambiando collo la vista si rifà con la finestra di quel collo', (await nuova(page)) && perViste().includes('finestra-collo-coreano-trama.png'), perViste().join(', '));
      s = await stato(page);
      c1 = await colore(page, IC[0], IC[1], s.R, 9);
      controlla(`interno collo: anche con il collo coreano la fascetta è rossa (${c1})`, rosso(c1), JSON.stringify(c1));

      // l'interno del polso: il polsino risvoltato
      await segna(page);
      await sceglie(page, { tessuto: RIGHE, interno_polso_tessuto: ROSSO });
      await parte(page, 'interno_polso');
      // prima il film: il polsino chiuso, che si apre e si risvolta; poi resta la vista ferma
      const partito = await page.waitForSelector(`.configura__dettaglio .dettaglio__quadro ${FILM}`, { timeout: 20000 }).then(() => true, () => false);
      let fm = await film(page);
      controlla(`interno polso: entrando nella voce parte il film, dal polsino chiuso (dove poi c'è il risvolto ora c'è la manica: ${fm.primo?.colore})`, partito && fm.volte === 1 && fm.primo.misura.join() === [D.primi.polsino.film.larga, D.primi.polsino.film.alta].join() && !rosso(fm.primo.colore), JSON.stringify(fm));
      controlla('interno polso: finito il film resta il polsino risvoltato, fermo', (await nuova(page)) && (await page.locator(FILM).count()) === 0);
      controlla('interno polso: i file del film (i fogli dei fotogrammi, la sua trama e la sua maschera) si scaricano una volta sola', ['film-polsino-0.webp', 'film-polsino-1.webp', 'film-polsino-trama.png', 'film-polsino-maschera.png'].every((f) => delFilm(a.richieste).filter((x) => x === f).length === 1), delFilm(a.richieste).join(', '));
      s = await stato(page);
      controlla('interno polso: la vista è il suo primo piano, al suo posto sul fotogramma', s.R && s.R.map(Math.round).join() === PO.riquadro.join() && s.tela.join() === [(PO.riquadro[2] - PO.riquadro[0]) * PO.volte, (PO.riquadro[3] - PO.riquadro[1]) * PO.volte].join(), JSON.stringify(s));
      c1 = await colore(page, 0.42, 0.5, null, 9);
      controlla(`interno polso: il risvolto è del tessuto dell'interno (rosso: ${c1})`, rosso(c1), JSON.stringify(c1));
      await foto(page, 'dettagli-interno-polso');
      await segna(page);
      await sceglie(page, { tessuto: RIGHE });
      await nuova(page);
      c1 = await colore(page, 0.42, 0.5, null, 9);
      controlla(`interno polso: senza un tessuto suo il risvolto è del tessuto della camicia (${c1})`, !rosso(c1) && !!c1, JSON.stringify(c1));
      fm = await film(page);
      controlla('interno polso: cambiando tessuto dentro la voce il film non riparte (il polsino resta risvoltato)', fm.volte === 1, JSON.stringify(fm));
      // si esce e si rientra: il film riparte («Ogni volta che entro nella voce»), con il tessuto di adesso
      await parte(page, null);
      await page.waitForTimeout(600);
      await segna(page);
      await sceglie(page, { tessuto: RIGHE, interno_polso_tessuto: ROSSO });
      await parte(page, 'interno_polso');
      let ancora = await nuova(page);
      fm = await film(page);
      c1 = await colore(page, 0.42, 0.5, null, 9);
      controlla(`interno polso: rientrando nella voce il film riparte, e alla fine il risvolto è del suo tessuto (${c1})`, ancora && fm.volte === 2 && rosso(c1), JSON.stringify({ fm, c1 }));
      // si esce a metà del film: non resta niente
      await parte(page, null);
      await page.waitForTimeout(600);
      await parte(page, 'interno_polso');
      await page.waitForSelector(`.configura__dettaglio .dettaglio__quadro ${FILM}`, { timeout: 20000 }).catch(() => {});
      await parte(page, null);
      await page.waitForTimeout(1500);
      s = await stato(page);
      controlla('interno polso: uscendo a metà del film non resta niente (né tele né zoom)', !s.palco && !s.zoom && !s.tela && (await page.locator(FILM).count()) === 0 && (await page.locator('.dettaglio__quadro').count()) === 0, JSON.stringify(s));
      await parte(page, 'interno_polso');
      await nuova(page);

      // asola e filato: il bottone con la sua asola e il filo
      await segna(page);
      await sceglie(page, { tessuto: BIANCO, asola_colore: '#b3202a', filato_colore: '#0f285e' });
      await parte(page, 'asola');
      controlla('asola: compare il bottone da vicino', await nuova(page));
      s = await stato(page);
      const cb = [(B.centro[0] - B.riquadro[0]) / (B.riquadro[2] - B.riquadro[0]), (B.centro[1] - B.riquadro[1]) / (B.riquadro[3] - B.riquadro[1])];
      const metro = (B.riquadro[3] - B.riquadro[1]);
      // (di lato al taglio dell'asola, che sta nel mezzo e resta del colore di ciò che c'è sotto)
      const sottoIlBottone = [cb[0] - (D.asola.mezza * 0.55) / metro, cb[1] + (D.asola.da + D.asola.a) / 2 / metro];
      c1 = await colore(page, ...sottoIlBottone, null, 5); c2 = await colore(page, cb[0], cb[1], null, 7);
      controlla(`asola: l'asola sotto il bottone è del suo colore (rosso: ${c1}); il filo al centro del bottone del suo (blu: ${c2})`, rosso(c1) && bluFilo(c2), JSON.stringify({ c1, c2, s: s.R }));
      await foto(page, 'dettagli-asola');
      await segna(page);
      await parte(page, 'filato');
      await page.waitForTimeout(700);
      s = await stato(page);
      controlla('filato: passando dall\'asola al filato la vista è la stessa (lo stesso bottone)', s.palco && s.R && s.R.map(Math.round).join() === B.riquadro.join(), JSON.stringify(s));
      await segna(page);
      await sceglie(page, { tessuto: BIANCO });
      await nuova(page);
      c1 = await colore(page, ...sottoIlBottone, null, 5); c2 = await colore(page, cb[0], cb[1], null, 7);
      controlla(`asola e filato senza colore: asola tono su tono (${c1}), filo bianco (${c2})`, chiaroPieno(c1) && chiaroPieno(c2), JSON.stringify({ c1, c2 }));

      // le iniziali: dove si è scelto di metterle
      await segna(page);
      await sceglie(page, { tessuto: RIGHE });
      await parte(page, 'iniziali');
      await page.waitForTimeout(900);
      s = await stato(page);
      controlla('iniziali: senza una posizione scelta non c\'è niente da guardare da vicino', !s.palco && !s.zoom && !s.tela, JSON.stringify(s));
      for (const pos of ['cuore', 'polso', 'collo']) {
        await segna(page);
        await sceglie(page, { tessuto: RIGHE, iniziali: { posizione: pos, lettere: 'EDR', colore: '#b3202a' }, iniziali_posto: pos });
        const ok = await nuova(page);
        s = await stato(page);
        const centro = pos === 'collo' ? D.colli.italiano.iniziali.centro : D.iniziali[pos].centro;
        // le lettere, rosse, stanno intorno al loro centro: lì dentro c'è del rosso, lontano no
        const conta = await page.evaluate(([sel, R, c]) => {
          const t = document.querySelector(sel);
          if (!t || !R) return null;
          const k = t.width / (R[2] - R[0]);
          const d = t.getContext('2d').getImageData(Math.round((c[0] - 12 - R[0]) * k), Math.round((c[1] - 5 - R[1]) * k), Math.round(24 * k), Math.round(10 * k)).data;
          let n = 0;
          for (let i = 0; i < d.length; i += 4) if (d[i] > d[i + 1] + 50 && d[i] > d[i + 2] + 40) n++;
          return n / (d.length / 4);
        }, [SEL, s.R, centro]);
        controlla(`iniziali (${pos}): la vista compare, centrata sul posto scelto, con le lettere nel loro colore (${conta === null ? 'niente' : (conta * 100).toFixed(1) + '% di rosso'})`, ok && s.palco && s.R && centro[0] > s.R[0] + 20 && centro[0] < s.R[2] - 20 && centro[1] > s.R[1] + 10 && centro[1] < s.R[3] - 10 && conta > 0.02, JSON.stringify({ s, centro, conta }));
        if (pos === 'cuore') await foto(page, 'dettagli-iniziali');
      }
      // la posizione scelta prima delle lettere: lo zoom va già lì
      await segna(page);
      await sceglie(page, { tessuto: RIGHE, iniziali_posto: 'cuore' });
      controlla('iniziali: scelto il posto, prima di scrivere le lettere, la vista è già lì', await nuova(page));

      // si chiude: tutto come prima
      await parte(page, null);
      await page.waitForFunction(() => !('dettaglio' in document.querySelector('.configura__palco').dataset) && !document.querySelector('.dettaglio__quadro') && !document.querySelector('.configura__palco').style.getPropertyValue('--zoom'), null, { timeout: 6000 }).catch(() => {});
      s = await stato(page);
      controlla('cambiando voce la vista va via e lo zoom torna indietro', !s.palco && !s.zoom && !s.tela && !s.scatola, JSON.stringify(s));
      // gesti in fretta: l'ultima parte chiesta è quella che resta; e chiudendo subito non resta niente
      await sceglie(page, { tessuto: RIGHE, interno_collo_tessuto: ROSSO, interno_polso_tessuto: ROSSO, asola_colore: '#b3202a' });
      for (const p of ['interno_collo', 'interno_polso', 'asola', 'interno_collo', 'interno_polso']) { await parte(page, p); await page.waitForTimeout(40); }
      await segna(page);
      await nuova(page);
      await page.waitForTimeout(600);
      s = await stato(page);
      const quanti = await page.evaluate(() => document.querySelectorAll('.dettaglio__quadro').length);
      controlla('gesti in fretta: resta una vista sola, quella dell\'ultima parte (il polsino)', quanti === 1 && s.R && s.R.map(Math.round).join() === PO.riquadro.join(), JSON.stringify({ quanti, R: s.R }));
      await parte(page, 'asola'); await page.waitForTimeout(30); await parte(page, null);
      await page.waitForTimeout(1500);
      s = await stato(page);
      controlla('aperta e chiusa subito: nessuna vista resta, nessuno zoom', !s.palco && !s.zoom && !s.tela, JSON.stringify(s));
      // la finestra si stringe: la vista passa nel riquadro fisso in alto; si riallarga: torna sul palco
      await parte(page, 'interno_collo');
      await nuova(page);
      await segna(page);
      await page.setViewportSize({ width: 800, height: 900 });
      let ok = await nuova(page);
      s = await stato(page);
      controlla('finestra stretta (800): la vista passa nel riquadro fisso in alto, il palco non è più in zoom', ok && !!s.scatola && !s.palco && !s.zoom && s.larga <= 800, JSON.stringify(s));
      await segna(page);
      await page.setViewportSize({ width: 1440, height: 900 });
      ok = await nuova(page);
      s = await stato(page);
      controlla('finestra di nuovo larga: la vista torna sul palco, il riquadro si chiude', ok && s.palco && !s.scatola && !!s.quadro, JSON.stringify(s));
      await parte(page, null);
      controlla('dettagli sul computer: nessun errore', a.errori.length === 0, a.errori.join(' | '));
      await a.contesto.close();
    }

    // ---- telefono: il riquadro fisso in alto
    for (const [nome, formato] of [TELEFONO[0], TELEFONO[1]]) {
      const a = await nuovo(formato), { page } = a;
      await page.goto(CAMICIA, { waitUntil: 'networkidle' });
      await pronta(page);
      await sceglie(page, { tessuto: RIGHE, interno_collo_tessuto: ROSSO, interno_polso_tessuto: ROSSO, asola_colore: '#b3202a', filato_colore: '#0f285e' });
      await posata(page);
      await parte(page, 'interno_collo');
      let ok = await nuova(page);
      let s = await stato(page);
      const W = formato.viewport.width, H = formato.viewport.height;
      controlla(`${nome}: l'interno del collo si vede in un riquadro fisso in alto, sotto la testata, dentro lo schermo; il palco non fa zoom`, ok && s.scatola && !s.palco && !s.zoom && s.scatola[1] >= s.testata && s.scatola[0] >= 0 && s.scatola[2] <= W && s.scatola[3] <= H * 0.62 && s.larga <= W, JSON.stringify(s));
      let c1 = await colore(page, 0.5, 0.5, null, 9);
      controlla(`${nome}: al centro del riquadro c'è la fascetta, del suo tessuto (rosso: ${c1})`, rosso(c1), JSON.stringify(c1));
      await foto(page, `dettagli-${nome.split(' ').slice(0, 2).join('-')}-interno-collo`);
      await contaFilm(page);
      for (const [p, file] of [['interno_polso', 'polsino'], ['asola', 'bottone']]) {
        await segna(page);
        await parte(page, p);
        // (il film del polsino, nel riquadro: comincia guardando in basso, dove pende il polsino chiuso)
        const inizio = p === 'interno_polso' ? await page.waitForSelector(`.dettaglio-lente:not([hidden]) ${FILM}`, { timeout: 20000 }).then((c) => c.evaluate((x) => x.style.objectPosition), () => null) : null;
        ok = await nuova(page);
        s = await stato(page);
        const P = D.primi[file];
        controlla(`${nome}: ${p.replace('_', ' ')} → nel riquadro il suo primo piano`, ok && s.scatola && s.tela.join() === [(P.riquadro[2] - P.riquadro[0]) * P.volte, (P.riquadro[3] - P.riquadro[1]) * P.volte].join(), JSON.stringify(s));
        if (p === 'interno_polso') {
          const fm = await film(page);
          const fine = await page.evaluate((sel) => document.querySelector(sel)?.style.objectPosition, SEL);
          const giu = (x) => parseFloat(String(x || '').split(' ')[1]);
          controlla(`${nome}: entrando nell'interno polso il film parte nel riquadro dal polsino chiuso (guardando in basso: ${inizio}) e resta il polsino risvoltato (più su: ${fine})`, fm.volte === 1 && !rosso(fm.primo?.colore) && giu(inizio) > giu(fine) + 10 && (await page.locator(FILM).count()) === 0, JSON.stringify({ fm, inizio, fine }));
        }
      }
      // il riquadro non ruba il tocco che lo fa comparire: se compare a gesto non finito si lascia attraversare
      await parte(page, null);
      await page.waitForTimeout(300);
      await page.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
      await segna(page);
      await parte(page, 'asola');
      await nuova(page);
      let tocco = await page.evaluate(() => getComputedStyle(document.querySelector('.dettaglio-lente')).pointerEvents);
      await page.evaluate(() => { document.body.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); document.body.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await page.waitForTimeout(120);
      const dopoIlTocco = await page.evaluate(() => getComputedStyle(document.querySelector('.dettaglio-lente')).pointerEvents);
      s = await stato(page);
      controlla(`${nome}: se il riquadro compare mentre il dito è ancora giù, quel tocco lo attraversa (${tocco}); finito il gesto si può toccare (${dopoIlTocco})`, tocco === 'none' && dopoIlTocco !== 'none' && !!s.scatola, JSON.stringify({ tocco, dopoIlTocco }));
      await foto(page, `dettagli-${nome.split(' ').slice(0, 2).join('-')}-asola`);
      // un tocco lo chiude; torna alla scelta dopo
      await page.touchscreen.tap((s.scatola[0] + s.scatola[2]) / 2, (s.scatola[1] + s.scatola[3]) / 2);
      await page.waitForTimeout(300);
      s = await stato(page);
      controlla(`${nome}: un tocco sul riquadro lo chiude`, !s.scatola, JSON.stringify(s));
      await sceglie(page, { tessuto: RIGHE, asola_colore: '#0f285e' });
      await page.waitForFunction(() => { const x = document.querySelector('.dettaglio-lente'); return x && !x.hidden; }, null, { timeout: 8000 }).catch(() => {});
      s = await stato(page);
      controlla(`${nome}: alla scelta dopo il riquadro torna`, !!s.scatola, JSON.stringify(s));
      // la pagina scorre: il riquadro resta fermo sullo schermo
      const prima = s.scatola.slice();
      await page.evaluate(() => window.scrollBy(0, 600));
      await page.waitForTimeout(700);
      s = await stato(page);
      controlla(`${nome}: scorrendo la pagina il riquadro resta in alto, dentro lo schermo`, s.scatola && s.scatola[1] >= 0 && s.scatola[1] <= prima[1] + 4 && s.scatola[3] <= H * 0.62, JSON.stringify({ prima, dopo: s.scatola }));
      await parte(page, null);
      await page.waitForTimeout(300);
      s = await stato(page);
      const resti = await page.evaluate(() => document.querySelectorAll('.dettaglio-lente canvas').length);
      controlla(`${nome}: cambiando voce il riquadro si chiude e non tiene tele in memoria`, !s.scatola && resti === 0, JSON.stringify({ s, resti }));
      controlla(`${nome}: nessun errore`, a.errori.length === 0, a.errori.join(' | '));
      await a.contesto.close();
    }

    // ---- con i gesti veri, sul telefono: il tocco su «Personalizzato» fa entrare nella voce e prende la scelta, e il
    // riquadro che compare non ne ruba il clic (2026-12-03: gli avvisi mandati a mano passavano, i tocchi veri no)
    {
      const a = await nuovo(TELEFONO[0][1]), { page } = a;
      // (al passo Camicia: la pagina aperta da `nuovo` ha lasciato in memoria il passo Misure)
      await page.goto(CAMICIA.replace('?', '?passo=camicia&'), { waitUntil: 'networkidle' });
      await pronta(page);
      await contaFilm(page);
      const radio = (nome, v) => page.locator(`form[data-configuratore] label:has(> input[name="${nome}"][value="${v}"])`).first();
      const presa = (nome, v) => page.evaluate(([n, v]) => document.querySelector(`form[data-configuratore] input[name="${n}"][value="${v}"]`).checked, [nome, v]);
      // (il tessuto si sceglie dalla sua finestra, come fa una persona: le altre voci compaiono dopo)
      await page.locator('#campo-tessuto').tap();
      await page.waitForSelector('#finestra-tessuti[open]');
      await page.waitForTimeout(600);
      const campione = page.locator(`#finestra-tessuti .campione[data-id="${RIGHE}"]`).first();
      await campione.scrollIntoViewIfNeeded();
      await campione.tap();
      await page.locator('#finestra-tessuti [data-conferma]').tap();
      await page.waitForTimeout(400);
      await posata(page);
      await radio('interno_polso', 'personalizzato').tap();
      const partito = await page.waitForSelector(`.dettaglio-lente:not([hidden]) ${FILM}`, { timeout: 20000 }).then(() => true, () => false);
      let ok = await nuova(page);
      let s = await stato(page);
      let fm = await film(page);
      controlla('gesti veri: un tocco su «Personalizzato» in Interno polso prende la scelta, il film parte nel riquadro e resta il polsino risvoltato', partito && ok && (await presa('interno_polso', 'personalizzato')) && !!s.scatola && fm.volte >= 1, JSON.stringify({ partito, ok, s: s.scatola, fm }));
      // un'altra voce, e di nuovo un tocco sulla scelta già presa: il riquadro ricompare (anche sotto il dito) e resta
      await radio('polsino', 'personalizzato').tap();
      await page.waitForTimeout(700);
      s = await stato(page);
      const chiuso = !s.scatola;
      const prima = fm.volte;
      await segna(page);
      await radio('interno_polso', 'personalizzato').tap();
      ok = await nuova(page);
      await page.waitForTimeout(500);
      s = await stato(page);
      fm = await film(page);
      controlla('gesti veri: toccando un\'altra voce il riquadro si chiude; ritoccando la scelta già presa si riapre, il film riparte, e il riquadro resta aperto', chiuso && ok && !!s.scatola && fm.volte > prima && (await presa('polsino', 'personalizzato')), JSON.stringify({ chiuso, ok, s: s.scatola, fm, prima }));
      controlla('gesti veri: nessun errore', a.errori.length === 0, a.errori.join(' | '));
      await a.contesto.close();
    }

    // ---- movimento ridotto: le viste compaiono senza dissolvenze, e funzionano
    {
      const a = await nuovo({ ...COMPUTER[0][1], reducedMotion: 'reduce' }), { page } = a;
      await page.goto(CAMICIA, { waitUntil: 'networkidle' });
      await contaFilm(page);
      await sceglie(page, { tessuto: RIGHE, interno_polso_tessuto: ROSSO });
      await posata(page);
      await parte(page, 'interno_polso');
      const ok = await nuova(page);
      const c1 = await colore(page, 0.42, 0.5, null, 9);
      controlla('movimento ridotto: la vista compare lo stesso, con il suo tessuto', ok && rosso(c1), JSON.stringify(c1));
      await page.waitForTimeout(1500);
      const fm = await film(page);
      controlla('movimento ridotto: niente film (subito il polsino risvoltato), e i suoi file non si scaricano', fm.volte === 0 && delFilm(a.richieste).length === 0, JSON.stringify(fm) + ' ' + delFilm(a.richieste).join(', '));
      await parte(page, null);
      await page.waitForTimeout(400);
      const s = await stato(page);
      controlla('movimento ridotto: si chiude subito, senza resti', !s.palco && !s.tela && !s.zoom && a.errori.length === 0, JSON.stringify(s) + a.errori.join(' | '));
      await a.contesto.close();
    }

    // ---- senza scheda grafica: nessuna vista tinta a metà (meglio lo zoom sulla camicia com'è), nessun errore
    {
      const contesto = await browser.newContext(COMPUTER[0][1]);
      const page = await contesto.newPage();
      const errori = [];
      page.on('console', (m) => { if (m.type() === 'error') errori.push(m.text()); });
      page.on('pageerror', (e) => errori.push(String(e)));
      await page.addInitScript(() => { const prima = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (tipo, ...a) { return /webgl/.test(tipo) ? null : prima.call(this, tipo, ...a); }; });
      await page.goto(CAMICIA, { waitUntil: 'networkidle' });
      await sceglie(page, { tessuto: RIGHE, interno_polso_tessuto: ROSSO, asola_colore: '#b3202a' });
      await page.waitForTimeout(1200);
      await parte(page, 'asola');
      await page.waitForTimeout(2500);
      let s = await stato(page);
      // (dal 2026-12-03, dopo la revisione: nemmeno lo zoom. Ingrandita trenta volte la camicia bianca è una macchia)
      controlla('senza scheda grafica: con un colore scelto non si mostra un bottone bianco, e niente zoom sulla camicia bianca', !s.palco && !s.zoom && !s.tela, JSON.stringify(s));
      await parte(page, null);
      await page.waitForTimeout(1200);
      s = await stato(page);
      controlla('senza scheda grafica: si chiude, nessun errore', !s.palco && !s.zoom && errori.length === 0, JSON.stringify(s) + errori.join(' | '));
      await contesto.close();
    }

    // ---- un file della vista che non arriva: niente vista a metà, nessun errore che ferma la pagina
    {
      const a = await nuovo(COMPUTER[0][1]), { page } = a;
      await page.route(/finestra-collo-italiano-trama\.png/, (r) => r.fulfill({ status: 404, body: '' }));
      await page.goto(CAMICIA, { waitUntil: 'networkidle' });
      await sceglie(page, { tessuto: RIGHE, interno_collo_tessuto: ROSSO });
      await posata(page);
      await parte(page, 'interno_collo');
      await page.waitForTimeout(3000);
      let s = await stato(page);
      controlla('se la trama della finestra non arriva: nessuna vista sbagliata sopra la camicia (resta lo zoom)', s.palco && !s.tela, JSON.stringify(s));
      await parte(page, 'interno_polso');
      controlla('…e le altre viste funzionano', await nuova(page));
      await a.contesto.close();
    }
  }

  await browser.close();
  console.log(`\n${passati} controlli passati, ${falliti.length} falliti`);
  if (falliti.length) { console.log(falliti.map((f) => ' - ' + f).join('\n')); process.exitCode = 1; }
})();
