// Controlla la barra della promozione in cima a ogni pagina (Promo Natale, proprietario 2026-11-28; testi e scadenza in
// contenuti/it/promo.json, la barra in src/parti/telaio.mjs, src/stili/sito.css e src/sito.js), su computer e telefono:
// che stia in cima con la testata sotto (anche scorrendo, e con la testata che si ritira o torna), che niente le finisca
// sotto (selettore, filtro del lookbook, film dell'apertura, camicia del configuratore), che a ogni larghezza (telefoni
// da 320 a 809 punti, carattere più grande, carattere minimo del browser, zoom al 200%) sconto e invito restino interi
// nello schermo, il nome della regione e dell'invito, la tastiera (anche all'indietro: il fuoco non finisce sotto la
// testata né sotto la barra), che la testata tornata come barra non si ritiri per un fuoco che non viene dalla tastiera
// (menu, clic su un paragrafo, foto del lookbook) e torni scorrendo a mano subito dopo un tocco in un campo, la
// pagina del configuratore senza invito, senza JavaScript, con il movimento ridotto, e la data: passata la fine non c'è
// (l'orologio del browser si sposta con page.clock), allo scoccare della fine se ne va da sola, e se ne va anche dalla
// pagina aperta da più di 24,8 giorni.
// Se la pagina è stata costruita dopo la fine, o con «attiva»: false, controlla solo che la barra non ci sia.
//
//   node tools/prova-barra.js [indirizzo] [cartella per le schermate]   (predefinito: il sito in locale, npm run anteprima)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const base = (process.argv[2] || 'http://127.0.0.1:8766').replace(/\/$/, '');
const schermate = process.argv[3] || '';
const promo = JSON.parse(fs.readFileSync(path.join(__dirname, '../contenuti/it/promo.json'), 'utf8'));
const FINE = Date.parse(promo.fine);
const TELEFONO = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const FORMATI = [
  ['computer', { viewport: { width: 1440, height: 900 } }],
  ['portatile basso', { viewport: { width: 1366, height: 625 } }],
  ['telefono', TELEFONO],
  ['telefono piccolo', { ...TELEFONO, viewport: { width: 375, height: 667 } }],
];
const PAGINE = ['/', '/collezione/', '/camicie-su-misura/', '/camicie-su-misura/configuratore/', '/diventa-rivenditore/', '/dove-siamo/', '/privacy/'];
let passati = 0;
const falliti = [];
function controlla(nome, vero, dettaglio = '') {
  if (vero) passati++; else falliti.push(nome + (dettaglio ? ` (${dettaglio})` : ''));
  console.log(`${vero ? '  ok ' : '  NO '} ${nome}${!vero && dettaglio ? ' → ' + dettaglio : ''}`);
}

(async () => {
  const browser = await chromium.launch();
  const apri = async (opzioni, percorso, { ora, senzaScript = false, senzaSito = false } = {}) => {
    const contesto = await browser.newContext({ ...opzioni, javaScriptEnabled: !senzaScript });
    const page = await contesto.newPage();
    const errori = [];
    page.on('console', (m) => { if (m.type() === 'error') errori.push(m.text()); });
    page.on('pageerror', (e) => errori.push(String(e)));
    if (ora) await page.clock.install({ time: ora });
    if (senzaSito) await page.route(/\/risorse\/sito-[^/]*\.js$/, (r) => r.abort());
    await page.goto(base + percorso, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(800);
    return { contesto, page, errori };
  };
  const stato = (page) => page.evaluate(() => {
    const b = document.querySelector('[data-promo-barra]'), t = document.querySelector('[data-testata]');
    const rb = b?.getBoundingClientRect(), rt = t.getBoundingClientRect();
    return {
      nelDom: !!b, visibile: !!b && b.getClientRects().length > 0, attributo: document.documentElement.hasAttribute('data-promo'),
      top: rb ? rb.top : null, alta: rb ? rb.height : 0, promo: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--promo')) || 0,
      testata: { top: rt.top, bottom: rt.bottom, stato: t.dataset.stato || '' },
      // ciò che sta attaccato in cima mentre si scorre: deve stare sotto la barra
      attaccati: [...document.querySelectorAll('.selettore, .lookbook__filtro, .configura__palco, .apertura__palco, .mestiere__palco')]
        .filter((e) => getComputedStyle(e).position === 'sticky' && e.getClientRects().length)
        .map((e) => ({ nome: e.className.split(' ')[0], top: e.getBoundingClientRect().top, regola: parseFloat(getComputedStyle(e).top) })),
      largo: document.documentElement.scrollWidth <= innerWidth,
    };
  });

  // la pagina iniziale dice se il sito è stato costruito con la barra
  const prima = await apri(FORMATI[0][1], '/');
  const conBarra = (await stato(prima.page)).nelDom;
  await prima.contesto.close();
  if (!conBarra) {
    console.log(`La barra non c'è: ${promo.attiva ? `il sito è stato costruito dopo la fine (${promo.fine})` : '«attiva» è false in promo.json'}`);
    for (const [nome, opzioni] of [FORMATI[0], FORMATI[2]]) {
      for (const percorso of PAGINE) {
        const { contesto, page, errori } = await apri(opzioni, percorso);
        const s = await stato(page);
        controlla(`${nome} ${percorso}: nessuna barra, la testata in cima, nessun errore`, !s.nelDom && !s.attributo && Math.abs(s.testata.top) < 0.5 && s.promo === 0 && !errori.length, JSON.stringify({ ...s, errori }));
        await contesto.close();
      }
    }
  } else {
    if (!(Date.now() < FINE)) console.log(`Attenzione: la promo è finita (${promo.fine}) ma il sito è stato costruito prima: lo script la toglie appena la pagina si apre`);

    console.log('In cima a ogni pagina, scorrendo giù e su');
    for (const [nome, opzioni] of FORMATI) {
      for (const percorso of PAGINE) {
        const { contesto, page, errori } = await apri(opzioni, percorso, { ora: Date.now() < FINE ? undefined : new Date(FINE - 3600e3) });
        let s = await stato(page);
        const etichetta = `${nome} ${percorso}`;
        controlla(`${etichetta}: la barra in cima, --promo alta quanto lei, la testata subito sotto, niente esce di lato`,
          s.visibile && s.attributo && Math.abs(s.top) < 0.5 && Math.abs(s.promo - s.alta) < 0.5 && Math.abs(s.testata.top - s.alta) < 0.5 && s.largo, JSON.stringify(s));
        if (schermate && percorso === '/') { fs.mkdirSync(schermate, { recursive: true }); await page.screenshot({ path: path.join(schermate, `barra-${nome.replace(' ', '-')}.png`) }); }
        // giù: la barra resta, la testata si ritira sotto di lei, ciò che si attacca in cima si attacca sotto la barra
        if (opzioni.isMobile) await page.evaluate(() => scrollTo(0, 1400));
        else for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 240); await page.waitForTimeout(80); }
        await page.waitForTimeout(1300);
        s = await stato(page);
        const sotto = s.attaccati.filter((a) => Math.abs(a.top - a.regola) < 1 && a.top < s.alta - 0.5);
        controlla(`${etichetta}: scorrendo la barra resta in cima, la testata ritirata non sporge, niente attaccato sotto la barra`,
          Math.abs(s.top) < 0.5 && (s.testata.stato !== 'via' || s.testata.bottom <= s.alta + 0.5) && !sotto.length, JSON.stringify({ top: s.top, testata: s.testata, sotto }));
        // su: la testata torna come barra, appena sotto la promo
        if (opzioni.isMobile) await page.evaluate(() => scrollTo(0, scrollY - 240));
        else for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, -120); await page.waitForTimeout(80); }
        await page.waitForTimeout(1000);
        s = await stato(page);
        controlla(`${etichetta}: risalendo la testata torna sotto la barra, nessun errore`,
          (s.testata.stato !== 'barra' || Math.abs(s.testata.top - s.alta) < 0.5) && !errori.length, JSON.stringify({ testata: s.testata, errori }));
        await contesto.close();
      }
    }

    // la riga intera vuole 1030 punti: sotto, frase breve e niente scadenza (anche fra 810 e 1039, dove c'è la riga del
    // computer); in nessuna larghezza la barra allarga la pagina, né taglia lo sconto o l'invito
    console.log('Larghezze');
    for (const larga of [810, 900, 959, 1024, 1039, 1040, 1100]) {
      const { contesto, page } = await apri({ viewport: { width: larga, height: 800 } }, '/collezione/');
      const m = await page.evaluate(() => {
        const vede = (sel) => { const r = document.querySelector(sel)?.getBoundingClientRect(); return !!r && r.width > 2 && r.left >= 0 && r.right <= innerWidth; };
        // (frase e scadenza si accorciano con i puntini solo con i caratteri più grandi: qui devono essere intere)
        const intere = [...document.querySelectorAll('.promo__frase, .promo__frase-breve, .promo__scadenza')].filter((e) => vede(`.${e.className}`)).every((e) => e.scrollWidth <= e.clientWidth);
        return { doc: document.documentElement.scrollWidth, sconto: vede('.promo__sconto'), invito: vede('.promo__link'), scadenza: vede('.promo__scadenza'), breve: vede('.promo__frase-breve'), frase: vede('.promo__frase'), intere };
      });
      const intera = larga >= 1040;
      controlla(`${larga} punti: la barra sta nello schermo, con sconto e invito; ${intera ? 'riga intera' : 'frase breve, senza scadenza'}, senza puntini`,
        m.doc === larga && m.sconto && m.invito && m.scadenza === intera && m.frase === intera && m.breve === !intera && m.intere, JSON.stringify(m));
      await contesto.close();
    }

    // con il carattere minimo del browser (seconda verifica del 2026-11-29: Chrome, «Dimensione minima carattere» a 14-20
    // punti): da 1040 punti in su la riga intera non aveva più niente che si accorciasse, e lo sconto usciva a sinistra,
    // l'invito restava «CONFIGURA LE TUE CA». Ora si accorcia la frase, con i puntini, poi la scadenza; sotto i 1040 la
    // frase breve. Qui i caratteri della barra si alzano a mano (CSSOM sui suoi elementi: il carattere della radice non la
    // tocca, ha le misure in punti): sconto e invito interi dentro la barra, la pagina larga quanto lo schermo
    const alzaCaratteri = (page, minimo) => page.evaluate((minimo) => {
      for (const e of [document.querySelector('.promo'), ...document.querySelectorAll('.promo *')]) {
        if (parseFloat(getComputedStyle(e).fontSize) < minimo) e.style.fontSize = `${minimo}px`;
      }
    }, minimo);
    for (const [larga, minimi] of [[1040, [14, 16, 20]], [1100, [14, 16, 20]], [1200, [16, 20]], [1440, [20]], [900, [14, 16]], [390, [14, 16]], [320, [14]]]) {
      const tel = larga < 810;
      for (const minimo of minimi) {
        const { contesto, page } = await apri(tel ? { ...TELEFONO, viewport: { width: larga, height: 800 } } : { viewport: { width: larga, height: 800 } }, '/privacy/');
        await alzaCaratteri(page, minimo);
        await page.waitForTimeout(150);
        const m = await page.evaluate(() => {
          const barra = document.querySelector('.promo'), c = getComputedStyle(barra), b = barra.getBoundingClientRect();
          const dentro = (sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), ok: r.width > 2 && r.left >= b.left + parseFloat(c.paddingLeft) - 0.5 && r.right <= b.right - parseFloat(c.paddingRight) + 0.5 }; };
          // prima si accorcia la frase: finché se ne vede un pezzo, la scadenza è intera (una frazione di punto tolta anche
          // a lei bastava per i puntini: «FINO AL 6 GENNAI…» accanto a «Ordina…»)
          const frase = document.querySelector('.promo__frase'), scadenza = document.querySelector('.promo__scadenza');
          const inRiga = (e) => getComputedStyle(e).position !== 'absolute';
          // (la larghezza intera la dà una copia senza vincoli: scrollWidth e clientWidth sono arrotondati e non la vedono)
          const naturale = (e) => { const c = e.cloneNode(true); Object.assign(c.style, { position: 'static', visibility: 'hidden', width: 'max-content', flex: 'none' }); e.after(c); const w = c.getBoundingClientRect().width; c.remove(); return w; };
          const largo = (e) => e.getBoundingClientRect().width;
          const prima = !inRiga(frase) || largo(frase) < 2 || largo(scadenza) >= naturale(scadenza) - 0.01;
          return { doc: document.documentElement.scrollWidth, sconto: dentro('.promo__sconto'), invito: dentro('.promo__link'), carattere: getComputedStyle(document.querySelector('.promo__link')).fontSize,
            frase: inRiga(frase) ? Math.round(largo(frase)) : null, scadenza: inRiga(scadenza) ? `${largo(scadenza).toFixed(2)}/${naturale(scadenza).toFixed(2)}` : null, prima };
        });
        controlla(`${tel ? 'telefono' : 'computer'} a ${larga} punti con i caratteri della barra ad almeno ${minimo} punti: sconto e invito interi dentro la barra${tel ? '' : ', la scadenza si accorcia solo dopo la frase'}`,
          m.doc === larga && m.sconto.ok && m.invito.ok && parseFloat(m.carattere) >= minimo && m.prima, JSON.stringify(m));
        if (schermate && larga === 1100 && minimo === 16) { fs.mkdirSync(schermate, { recursive: true }); await page.screenshot({ path: path.join(schermate, 'barra-1100-caratteri-16.png'), clip: { x: 0, y: 0, width: larga, height: 60 } }); }
        await contesto.close();
      }
    }
    if (schermate) {
      const { contesto, page } = await apri({ viewport: { width: 1100, height: 800 } }, '/privacy/');
      fs.mkdirSync(schermate, { recursive: true });
      await page.screenshot({ path: path.join(schermate, 'barra-1100.png'), clip: { x: 0, y: 0, width: 1100, height: 120 } });
      await contesto.close();
    }

    // sul telefono (revisione del 2026-11-29): la riga con l'etichetta vuole 478 punti e senza 348, quindi sui telefoni
    // larghi 430-477 (iPhone Plus e Pro Max) e sotto i 350 sconto e invito uscivano dallo schermo. Ora sotto i 510 punti
    // l'etichetta resta ai lettori di schermo e, se non basta, la frase breve si accorcia con i puntini: sconto e invito
    // restano interi, a 16 punti dal bordo, a ogni larghezza. Con la frase breve di oggi, «su 5 camicie» (dal 29), la riga
    // vuole 251-279 punti: la frase resta intera a ogni larghezza del telefono, anche a 320
    const riga = (page) => page.evaluate(() => {
      const box = (sel) => {
        const e = document.querySelector(sel), r = e?.getBoundingClientRect();
        return r && r.width > 2 ? { l: Math.round(r.left * 10) / 10, r: Math.round(r.right * 10) / 10, intera: e.scrollWidth <= e.clientWidth } : null;
      };
      return { w: innerWidth, doc: document.documentElement.scrollWidth, barra: box('.promo'), sconto: box('.promo__sconto'), invito: box('.promo__link'), breve: box('.promo__frase-breve'), etichetta: box('.promo__etichetta') };
    });
    for (const larga of [320, 344, 350, 360, 375, 390, 414, 428, 430, 440, 460, 477, 480, 509, 510, 600, 809]) {
      const { contesto, page } = await apri({ ...TELEFONO, viewport: { width: larga, height: 800 } }, '/privacy/');
      const m = await riga(page);
      const dentro = (b) => !!b && b.l >= 15.5 && b.r <= m.w - 15.5;
      controlla(`telefono a ${larga} punti: sconto e invito interi a 16 punti dal bordo, la frase breve intera, ${larga < 510 ? 'senza' : 'con'} l'etichetta, la pagina larga quanto lo schermo`,
        m.doc === larga && dentro(m.sconto) && dentro(m.invito) && !!m.breve && m.breve.r - m.breve.l > 60 && m.breve.intera && !m.etichetta === larga < 510, JSON.stringify(m));
      if (schermate && [320, 375, 430, 480].includes(larga)) {
        fs.mkdirSync(schermate, { recursive: true });
        await page.screenshot({ path: path.join(schermate, `barra-${larga}.png`), clip: { x: 0, y: 0, width: larga, height: 120 } });
      }
      await contesto.close();
    }
    // con il testo ingrandito. Il carattere della radice al 200% (chi ha scelto caratteri più grandi): la barra ha le sue
    // misure e non cambia, e niente allarga la pagina. Lo zoom al 200% (la finestra larga la metà, i punti più fitti): sul
    // computer la pagina resta larga quanto la finestra; sul telefono (188-215 punti, sotto i 320 per cui è fatto il sito)
    // basta che sconto e invito restino interi dentro la barra, cioè che la barra non li tagli e non allarghi la pagina
    for (const larga of [320, 390]) {
      const { contesto, page } = await apri({ ...TELEFONO, viewport: { width: larga, height: 800 } }, '/privacy/');
      await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
      await page.waitForTimeout(300);
      const m = await riga(page);
      const dentro = (b) => !!b && b.l >= 15.5 && b.r <= m.w - 15.5;
      controlla(`telefono a ${larga} punti con il carattere della radice al 200%: la pagina larga quanto lo schermo, sconto e invito interi`, m.doc === larga && dentro(m.sconto) && dentro(m.invito), JSON.stringify(m));
      await contesto.close();
    }
    for (const [nome, opzioni] of [['computer a 1280 con lo zoom al 200%', { viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 }],
      ['computer a 1440 con lo zoom al 200%', { viewport: { width: 720, height: 450 }, deviceScaleFactor: 2 }],
      ['telefono a 375 con lo zoom al 200%', { ...TELEFONO, viewport: { width: 188, height: 334 }, deviceScaleFactor: 4 }],
      ['telefono a 390 con lo zoom al 200%', { ...TELEFONO, viewport: { width: 195, height: 422 }, deviceScaleFactor: 4 }],
      ['telefono a 430 con lo zoom al 200%', { ...TELEFONO, viewport: { width: 215, height: 466 }, deviceScaleFactor: 4 }]]) {
      const { contesto, page } = await apri(opzioni, '/privacy/');
      const m = await riga(page);
      const dentro = (b) => !!b && !!m.barra && b.l >= m.barra.l && b.r <= m.barra.r && m.barra.l >= 0;
      const pagina = opzioni.isMobile || m.doc === m.w;
      controlla(`${nome}: sconto e invito interi dentro la barra${opzioni.isMobile ? '' : ', la pagina larga quanto la finestra'}`, pagina && dentro(m.sconto) && dentro(m.invito), JSON.stringify(m));
      await contesto.close();
    }

    console.log('Nomi, tastiera, configuratore');
    for (const [nome, opzioni] of [FORMATI[0], FORMATI[2]]) {
      const { contesto, page, errori } = await apri(opzioni, '/');
      const regione = page.getByRole('region', { name: promo.barra.regione });
      controlla(`${nome}: una regione «${promo.barra.regione}»`, (await regione.count()) === 1);
      // (l'invito ha anche la parola breve del telefono, nascosta ai lettori di schermo: il nome resta quello intero)
      const link = regione.getByRole('link');
      const scritta = await link.count() === 1 ? await regione.getByRole('link', { name: promo.barra.invito, exact: true }).count() : 0;
      controlla(`${nome}: l'invito si chiama «${promo.barra.invito}» e porta al configuratore`, scritta === 1 && (await link.getAttribute('href')) === promo.barra.href, String(scritta));
      const albero = await page.locator('[data-promo-barra]').ariaSnapshot();
      controlla(`${nome}: ai lettori di schermo arrivano etichetta, frase intera e scadenza, non la frase breve`,
        albero.includes(promo.barra.etichetta) && albero.includes(promo.barra.testo) && albero.includes(promo.barra.scadenza) && !albero.includes(promo.barra.breve), albero.replace(/\n/g, ' / '));
      await page.keyboard.press('Tab');
      const primo = await page.evaluate(() => document.activeElement.textContent.trim());
      await page.keyboard.press('Tab');
      const secondo = await page.evaluate(() => { const a = document.activeElement, c = getComputedStyle(a); return { promo: !!a.closest('[data-promo-barra]'), stile: c.outlineStyle, colore: c.outlineColor }; });
      controlla(`${nome}: «Vai al contenuto» è il primo, l'invito della promo il secondo, con l'anello del fuoco blu sull'etichetta`,
        primo === 'Vai al contenuto' && secondo.promo && secondo.stile !== 'none' && secondo.colore === 'rgb(15, 40, 94)', JSON.stringify({ primo, secondo }));
      if (opzioni.isMobile) {
        const zona = await page.evaluate(() => { const a = document.querySelector('.promo__link'), d = getComputedStyle(a, '::after'); return a.getBoundingClientRect().height - 2 * parseFloat(d.top); });
        controlla('telefono: la zona da toccare dell\'invito è alta almeno 44 punti', zona >= 44, String(zona));
      }
      controlla(`${nome}: nessun errore`, !errori.length, errori.join(' | '));
      await contesto.close();
      const c = await apri(opzioni, promo.barra.href);
      const s = await stato(c.page);
      controlla(`${nome}: nel configuratore la barra c'è, senza tasto (porterebbe alla stessa pagina)`, s.visibile && (await c.page.locator('[data-promo-barra] a').count()) === 0);
      await c.contesto.close();
    }

    // con la tastiera all'indietro (Maiusc+Tab dal fondo, revisione del 2026-11-29): il browser porta in vista il campo
    // o il collegamento a fuoco risalendo, e la testata tornava come barra proprio sopra di lui. Nessun elemento a fuoco
    // deve finire sotto la testata o sotto la barra della promozione
    console.log('Tastiera all\'indietro');
    // (su /dove-siamo/ la casella del messaggio, già quasi tutta in vista, restava 6-14 punti sotto la barra: il browser
    // non scorre, la pagina scende di quanto serve; seconda verifica del 2026-11-29)
    for (const [nome, opzioni, percorso] of [['computer', FORMATI[0][1], '/diventa-rivenditore/'], ['telefono', TELEFONO, '/camicie-su-misura/'],
      ['computer', FORMATI[0][1], '/camicie-su-misura/'], ['telefono', TELEFONO, '/diventa-rivenditore/'],
      ['portatile basso', FORMATI[1][1], '/dove-siamo/'], ['telefono', TELEFONO, '/dove-siamo/']]) {
      const { contesto, page, errori } = await apri(opzioni, percorso);
      await page.evaluate(() => [...document.querySelectorAll('.piede a')].at(-1).focus());
      await page.waitForTimeout(600);
      const coperti = [];
      let visti = 0;
      for (let i = 0; i < 60; i++) {
        await page.keyboard.press('Shift+Tab');
        // (la testata si ritira o torna in 420 ms)
        await page.waitForTimeout(550);
        const m = await page.evaluate(() => {
          const a = document.activeElement;
          if (!a || a === document.body || a.matches('.salta-al-contenuto') || a.closest('[data-testata], [data-promo-barra]')) return null;
          const r = a.getBoundingClientRect();
          if (!r.width && !r.height) return null;
          const t = document.querySelector('[data-testata]').getBoundingClientRect(), b = document.querySelector('[data-promo-barra]')?.getBoundingClientRect();
          // la parte alta dello schermo che copre ciò che passa sotto: la barra, e la testata dove sporge sotto di lei
          // (sopra l'apertura e il video la testata è trasparente e ciò che vi sta sotto si vede: lì non copre)
          const stato = document.querySelector('[data-testata]').dataset.stato || '';
          const fondo = Math.max(b ? b.bottom : 0, stato ? t.bottom : 0);
          // (un punto di tolleranza: il browser arrotonda la posizione a cui scorre, e una carta può restare 0,8 punti sotto)
          return { el: `${a.tagName.toLowerCase()} ${(a.name || a.textContent || '').trim().slice(0, 30)}`, top: Math.round(r.top), bottom: Math.round(r.bottom), fondo: Math.round(fondo), stato, coperto: r.top < fondo - 1 && r.bottom > 0 };
        });
        if (!m) continue;
        visti++;
        if (m.coperto) coperti.push(`${m.el} ${m.top}-${m.bottom} sotto ${m.fondo} (${m.stato})`);
      }
      controlla(`${nome} ${percorso}: risalendo con Maiusc+Tab nessun elemento a fuoco finisce sotto la testata o la barra (${visti} fuochi), nessun errore`,
        visti > 20 && !coperti.length && !errori.length, [...coperti.slice(0, 5), ...errori].join(' | '));
      await contesto.close();
    }
    // la testata è tornata come barra e il fuoco arriva, senza che la pagina scorra, su qualcosa che lei copre: si ritira
    for (const [nome, opzioni] of [['computer', FORMATI[0][1]], ['telefono', TELEFONO]]) {
      const { contesto, page, errori } = await apri(opzioni, '/diventa-rivenditore/');
      // una domanda frequente a 70 punti dall'alto dello schermo, arrivandoci risalendo: la testata torna come barra sopra di lei
      const y = await page.evaluate(() => document.querySelector('main summary').getBoundingClientRect().top + scrollY - 70);
      await page.evaluate((y) => scrollTo(0, y + 300), y);
      await page.waitForTimeout(700);
      await page.evaluate((y) => scrollTo(0, y), y);
      await page.waitForTimeout(700);
      const prima = await page.evaluate(() => {
        const s = document.querySelector('main summary'), r = s.getBoundingClientRect(), t = document.querySelector('[data-testata]');
        const esito = { stato: t.dataset.stato, coperta: r.top < t.getBoundingClientRect().bottom - 1, top: Math.round(r.top) };
        s.focus({ preventScroll: true });
        return esito;
      });
      await page.waitForTimeout(600);
      const dopo = await page.evaluate(() => ({ stato: document.querySelector('[data-testata]').dataset.stato, top: Math.round(document.querySelector('main summary').getBoundingClientRect().top) }));
      controlla(`${nome}: con la testata tornata come barra, il fuoco su una domanda che lei copre la fa ritirare, e la pagina resta ferma`,
        prima.stato === 'barra' && prima.coperta && dopo.stato === 'via' && dopo.top === prima.top && !errori.length, JSON.stringify({ prima, dopo, errori }));
      await contesto.close();
    }
    // il fuoco che non viene dalla tastiera non la ritira (seconda verifica del 2026-11-29: il menu del telefono, che dà
    // il fuoco a «Chiudi» sotto la testata, la ritirava; chiuso, la testata restava in vista senza il suo fondo e al tocco
    // dopo spariva. Lo stesso un clic o un tocco su un paragrafo delle pagine che danno il fuoco a <main>, e il visore
    // delle foto). Si scende e si risale: la testata torna come barra
    const inBarra = async (page, tel, giu = 1400) => {
      if (tel) await page.evaluate((y) => scrollTo(0, y), giu);
      else { await page.evaluate((y) => scrollTo(0, y - 600), giu); await page.waitForTimeout(300); for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 100); await page.waitForTimeout(60); } }
      await page.waitForTimeout(1200);
      if (tel) await page.evaluate(() => scrollBy(0, -240));
      else for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, -120); await page.waitForTimeout(80); }
      await page.waitForTimeout(1000);
    };
    const testata = (page) => page.evaluate(() => {
      const t = document.querySelector('[data-testata]'), c = getComputedStyle(t);
      const fondo = (c.backgroundColor.match(/[\d.]+/g) || []).map(Number);
      return { stato: t.dataset.stato || '', top: Math.round(t.getBoundingClientRect().top), fondo: fondo.length === 4 ? fondo[3] : fondo.length ? 1 : 0 };
    });
    for (const percorso of ['/diventa-rivenditore/', '/collezione/']) {
      const { contesto, page, errori } = await apri(TELEFONO, percorso);
      await inBarra(page, true, 2000);
      const prima = await testata(page);
      await page.tap('.testata [aria-controls="menu"]');
      await page.waitForTimeout(800);
      const aperto = await testata(page);
      await page.tap('#menu [data-menu-chiudi]');
      await page.waitForTimeout(800);
      const chiuso = { ...(await testata(page)), fuoco: await page.evaluate(() => !!document.activeElement.closest('[data-testata]')) };
      await page.touchscreen.tap(195, 600);
      await page.waitForTimeout(800);
      const tocco = await testata(page);
      const resta = (s) => s.stato === 'barra' && s.top === 40 && s.fondo > 0.5;
      controlla(`telefono ${percorso}: con la testata tornata come barra, il menu aperto e chiuso la lascia barra, con il suo fondo, anche al tocco dopo`,
        resta(prima) && aperto.stato === 'barra' && resta(chiuso) && chiuso.fuoco && resta(tocco) && !errori.length, JSON.stringify({ prima, aperto, chiuso, tocco, errori }));
      await contesto.close();
    }
    // E scendendo subito dopo aver chiuso il menu col dito la testata si ritira davvero: con il fuoco rimasto sul tasto
    // Menu (:focus-within) restava giù e copriva il filtro della collezione (controllo finale del 29). Lo stesso sul
    // computer con «La tua camicia» chiusa con un clic sulla X
    for (const [nome, opzioni, tel, apri_, chiudi] of [['telefono', TELEFONO, true, '.testata [aria-controls="menu"]', '#menu [data-menu-chiudi]'], ['computer', FORMATI[0][1], false, null, null]]) {
      const { contesto, page, errori } = await apri(opzioni, '/collezione/');
      await inBarra(page, tel, 2000);
      let fatto = true;
      if (tel) { await page.tap(apri_); await page.waitForTimeout(800); await page.tap(chiudi); }
      else {
        // (con lo script il link «La tua camicia» diventa un tasto con la stessa classe, src/sito.js finestra())
        const tasto = page.locator('.testata .testata__principale').first();
        if (await tasto.count()) {
          await tasto.click(); await page.waitForTimeout(800);
          const x = page.locator('dialog[open] [data-camicia-chiudi]').first();
          if (await x.count()) await x.click(); else fatto = false;
        } else fatto = false;
      }
      await page.waitForTimeout(800);
      if (tel) await page.evaluate(() => scrollBy(0, 400)); else for (let i = 0; i < 5; i++) { await page.mouse.wheel(0, 120); await page.waitForTimeout(80); }
      await page.waitForTimeout(1200);
      const giu = await testata(page);
      controlla(`${nome} /collezione/: chiusa la finestra della testata con ${tel ? 'il dito' : 'il mouse'}, scendendo la testata si ritira`, fatto && giu.stato === 'via' && giu.top < 0 && !errori.length, JSON.stringify({ fatto, giu, errori }));
      await contesto.close();
    }
    for (const [nome, opzioni, tel] of [['computer', FORMATI[0][1], false], ['telefono', TELEFONO, true]]) {
      const { contesto, page, errori } = await apri(opzioni, '/privacy/');
      await inBarra(page, tel, 2400);
      const prima = await testata(page);
      const punto = await page.evaluate(() => {
        const p = [...document.querySelectorAll('main p')].find((e) => { const r = e.getBoundingClientRect(); return r.top > 220 && r.bottom < innerHeight - 80 && !e.closest('a, button, label'); });
        const r = p.getBoundingClientRect();
        return { x: Math.round(r.left + 12), y: Math.round(r.top + Math.min(10, r.height / 2)) };
      });
      if (tel) await page.touchscreen.tap(punto.x, punto.y); else await page.mouse.click(punto.x, punto.y);
      await page.waitForTimeout(700);
      const dopo = { ...(await testata(page)), fuoco: await page.evaluate(() => document.activeElement.tagName) };
      controlla(`${nome} /privacy/: con la testata tornata come barra, un ${tel ? 'tocco' : 'clic'} su un paragrafo (il fuoco va a <main>) non la ritira`,
        prima.stato === 'barra' && dopo.stato === 'barra' && dopo.fuoco === 'MAIN' && !errori.length, JSON.stringify({ prima, dopo, errori }));
      await contesto.close();
    }
    for (const [nome, opzioni, tel] of [['computer', FORMATI[0][1], false], ['telefono', TELEFONO, true]]) {
      const { contesto, page, errori } = await apri(opzioni, '/collezione/');
      await inBarra(page, tel, 1600);
      const prima = await testata(page);
      const c = await page.evaluate(() => { const a = [...document.querySelectorAll('[data-lookbook] a, .lookbook a')].find((x) => { const r = x.getBoundingClientRect(); return r.top > 160 && r.bottom < innerHeight && r.width > 60; }); if (!a) return false; a.dataset.provaFoto = ''; return true; });
      if (c) { if (tel) await page.tap('[data-prova-foto]'); else await page.click('[data-prova-foto]'); }
      await page.waitForTimeout(900);
      const aperto = { ...(await testata(page)), visore: await page.evaluate(() => !!document.querySelector('dialog.visore[open]')) };
      await page.keyboard.press('Escape');
      await page.waitForTimeout(900);
      const chiuso = await testata(page);
      controlla(`${nome} /collezione/: con la testata tornata come barra, una foto aperta e chiusa la lascia barra`,
        c && prima.stato === 'barra' && aperto.visore && aperto.stato === 'barra' && chiuso.stato === 'barra' && !errori.length, JSON.stringify({ prima, aperto, chiuso, errori }));
      await contesto.close();
    }
    // ritirata, con il fuoco da tastiera dentro di lei (Maiusc+Tab dalla pagina): in vista, con il fondo della barra
    for (const [nome, opzioni, percorso] of [['computer', FORMATI[0][1], '/privacy/'], ['telefono', TELEFONO, '/diventa-rivenditore/']]) {
      const { contesto, page, errori } = await apri(opzioni, percorso);
      await page.evaluate(() => scrollTo(0, 1600));
      await page.waitForTimeout(400);
      await page.evaluate(() => scrollTo(0, 1800));
      await page.waitForTimeout(800);
      const prima = await testata(page);
      await page.evaluate(() => [...document.querySelectorAll('.testata a, .testata button')].filter((e) => e.getClientRects().length).at(-1).focus());
      await page.waitForTimeout(700);
      const dopo = await testata(page);
      controlla(`${nome} ${percorso}: la testata ritirata, con il fuoco dentro, torna in vista con il suo fondo`,
        prima.stato === 'via' && dopo.stato === 'via' && Math.abs(dopo.top - (opzioni.isMobile ? 40 : 44)) < 1 && dopo.fondo > 0.5 && !errori.length, JSON.stringify({ prima, dopo, errori }));
      await contesto.close();
    }
    // un tocco o un clic in un campo (anche lui conta come fuoco da tastiera: apre quella dello schermo) e, subito dopo,
    // lo scorrimento in su a mano: la testata torna come barra (la finestra di 300 ms si rinnovava a ogni fotogramma e la
    // teneva ritirata finché si scorreva). Con la rotella o il dito torna subito; con uno scorrimento senza gesti (come
    // quello del browser) al più un secondo dopo il fuoco
    for (const [nome, opzioni, tel, modo] of [['computer', FORMATI[0][1], false, 'rotella'], ['telefono', TELEFONO, true, 'dito'], ['telefono', TELEFONO, true, 'senza gesti']]) {
      const { contesto, page, errori } = await apri(opzioni, '/diventa-rivenditore/');
      const y = await page.evaluate(() => document.querySelector('[data-modulo] input[name="nome"]').getBoundingClientRect().top + scrollY - 300);
      await page.evaluate((y) => scrollTo(0, y - 400), y);
      await page.waitForTimeout(500);
      await page.evaluate((y) => scrollTo(0, y), y);
      await page.waitForTimeout(1000);
      const prima = await testata(page);
      if (tel) await page.tap('[data-modulo] input[name="nome"]'); else await page.click('[data-modulo] input[name="nome"]');
      await page.waitForTimeout(100);
      const visti = [];
      if (modo === 'rotella') {
        for (let i = 0; i < 8; i++) { await page.mouse.wheel(0, -60); await page.waitForTimeout(80); visti.push((await testata(page)).stato[0]); }
      } else if (modo === 'dito') {
        const cdp = await contesto.newCDPSession(page);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 500 }] });
        for (let k = 1; k <= 8; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200, y: 500 + 30 * k }] }); await page.waitForTimeout(60); visti.push((await testata(page)).stato[0]); }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        for (let i = 0; i < 16; i++) { await page.evaluate(() => scrollBy(0, -30)); await page.waitForTimeout(100); visti.push((await testata(page)).stato[0]); }
      }
      await page.waitForTimeout(300);
      const fine = (await testata(page)).stato;
      // con la rotella e il dito torna entro i primi passi; senza gesti entro 1,2 secondi dal fuoco (il dodicesimo passo)
      const entro = modo === 'senza gesti' ? 11 : 3;
      controlla(`${nome}: un ${tel ? 'tocco' : 'clic'} nel campo e dopo 100 ms lo scorrimento in su (${modo}): la testata torna come barra`,
        prima.stato === 'via' && visti.slice(entro).every((s) => s === 'b') && fine === 'barra' && !errori.length, JSON.stringify({ prima: prima.stato, visti: visti.join(''), fine, errori }));
      await contesto.close();
    }

    // sul telefono il browser porta in vista il campo a fuoco con uno scorrimento animato (le frecce della tastiera
    // dell'iPhone): qui 800 ms, a passi di 50. La testata resta ritirata fino alla fine; dopo una pausa, risalendo a mano,
    // torna come barra
    for (const [nome, opzioni] of [['computer', FORMATI[0][1]], ['telefono', TELEFONO]]) {
      const { contesto, page, errori } = await apri(opzioni, '/diventa-rivenditore/');
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(700);
      const durante = await page.evaluate(async () => {
        const t = document.querySelector('[data-testata]'), campo = document.querySelector('main summary'), visti = [];
        campo.focus({ preventScroll: true });
        const da = scrollY, a = campo.getBoundingClientRect().top + scrollY - 60;
        for (let i = 1; i <= 16; i++) {
          await new Promise((r) => setTimeout(r, 50));
          scrollTo(0, da + (a - da) * (1 - (1 - i / 16) ** 3));
          await new Promise((r) => requestAnimationFrame(r));
          visti.push(t.dataset.stato);
        }
        return visti;
      });
      await page.waitForTimeout(600);
      await page.evaluate(() => scrollBy(0, -200));
      await page.waitForTimeout(600);
      const aMano = await page.evaluate(() => document.querySelector('[data-testata]').dataset.stato);
      controlla(`${nome}: lo scorrimento animato verso il campo a fuoco (800 ms) lascia la testata ritirata, poi risalendo a mano torna`,
        durante.every((s) => s === 'via') && aMano === 'barra' && !errori.length, JSON.stringify({ durante, aMano, errori }));
      await contesto.close();
    }

    console.log('La data');
    for (const [nome, opzioni] of [FORMATI[0], FORMATI[2]]) {
      for (const percorso of ['/', '/privacy/', promo.barra.href]) {
        const { contesto, page, errori } = await apri(opzioni, percorso, { ora: new Date(FINE + 1000) });
        const s = await stato(page);
        controlla(`${nome} ${percorso}: dopo la fine la barra non c'è, il suo spazio torna a zero, nessun errore`,
          !s.nelDom && !s.attributo && s.promo === 0 && Math.abs(s.testata.top) < 0.5 && !errori.length, JSON.stringify({ ...s, errori }));
        await contesto.close();
      }
      // lo script in linea di <head> la nasconde già prima che arrivi lo script del sito: niente lampo
      {
        const { contesto, page } = await apri(opzioni, '/privacy/', { ora: new Date(FINE + 1000), senzaSito: true });
        const s = await stato(page);
        controlla(`${nome}: dopo la fine, già prima dello script del sito, la barra è nascosta e non occupa spazio`, !s.visibile && !s.attributo && Math.abs(s.testata.top) < 0.5, JSON.stringify(s));
        await contesto.close();
      }
      {
        const { contesto, page, errori } = await apri(opzioni, '/collezione/', { ora: new Date(FINE - 60e3) });
        const prima = await stato(page);
        await page.clock.runFor(61e3);
        await page.waitForTimeout(300);
        const dopo = await stato(page);
        controlla(`${nome}: con la pagina aperta allo scoccare della fine la barra se ne va da sola e la testata sale in cima`,
          prima.visibile && !dopo.nelDom && !dopo.attributo && Math.abs(dopo.testata.top) < 0.5 && !errori.length, JSON.stringify({ prima: prima.visibile, dopo, errori }));
        await contesto.close();
      }
    }
    // aperta più di 24,8 giorni prima della fine (un'attesa che il browser non sa contare) la barra se ne va lo stesso
    // (revisione del 2026-11-29): il sito rilegge l'ora ogni minuto, e quando la pagina torna in vista o dal tasto Indietro
    {
      const GIORNO = 86400e3;
      const { contesto, page, errori } = await apri(FORMATI[0][1], '/privacy/', { ora: new Date(FINE - 30 * GIORNO) });
      await page.clock.fastForward(GIORNO);
      const prima = await stato(page);
      // (un giorno alla volta: un salto più lungo di 24,8 giorni non lo sa fare nemmeno l'orologio finto)
      for (let i = 0; i < 29; i++) await page.clock.fastForward(GIORNO);
      await page.clock.fastForward(3600e3);
      await page.waitForTimeout(300);
      const dopo = await stato(page);
      controlla('aperta 30 giorni prima: il giorno dopo la barra c\'è, un\'ora dopo la fine se n\'è andata da sola e la testata è in cima',
        prima.visibile && !dopo.nelDom && !dopo.attributo && dopo.promo === 0 && Math.abs(dopo.testata.top) < 0.5 && !errori.length, JSON.stringify({ prima: prima.visibile, dopo, errori }));
      await contesto.close();
    }
    for (const [evento, lancia] of [['torna in vista', () => document.dispatchEvent(new Event('visibilitychange'))],
      ['torna con il tasto Indietro', () => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))]]) {
      const { contesto, page, errori } = await apri(TELEFONO, '/privacy/', { ora: new Date(FINE - 30 * 86400e3) });
      // l'orologio salta oltre la fine senza far partire nessuna attesa (come un computer che si sveglia)
      await page.clock.setSystemTime(new Date(FINE + 3600e3));
      const prima = await stato(page);
      await page.evaluate(lancia);
      await page.waitForTimeout(100);
      const dopo = await stato(page);
      controlla(`aperta 30 giorni prima, la pagina ${evento} dopo la fine: la barra se ne va`, prima.visibile && !dopo.nelDom && !dopo.attributo && !errori.length, JSON.stringify({ prima: prima.visibile, dopo, errori }));
      await contesto.close();
    }

    console.log('Senza JavaScript e con il movimento ridotto');
    for (const [nome, opzioni] of [FORMATI[0], FORMATI[2]]) {
      for (const percorso of ['/', '/privacy/', promo.barra.href]) {
        const { contesto, page } = await apri(opzioni, percorso, { senzaScript: true, ora: Date.now() < FINE ? undefined : new Date(FINE - 3600e3) });
        const s = await stato(page);
        controlla(`${nome} ${percorso}: senza script la barra c'è, la testata sotto, niente esce di lato`, s.visibile && Math.abs(s.top) < 0.5 && Math.abs(s.testata.top - s.alta) < 0.5 && s.largo, JSON.stringify(s));
        await contesto.close();
      }
    }
    {
      const { contesto, page, errori } = await apri({ ...FORMATI[0][1], reducedMotion: 'reduce' }, '/');
      const animazioni = await page.evaluate(() => document.querySelector('[data-promo-barra]').getAnimations({ subtree: true }).length);
      controlla('movimento ridotto: la barra c\'è, ferma, nessun errore', (await stato(page)).visibile && animazioni === 0 && !errori.length, JSON.stringify({ animazioni, errori }));
      await contesto.close();
    }
  }

  await browser.close();
  console.log(`\n${passati} controlli passati, ${falliti.length} falliti`);
  if (falliti.length) { console.log(falliti.map((x) => ' - ' + x).join('\n')); process.exit(1); }
  console.log('Nessun errore');
})().catch((e) => { console.error(e); process.exit(1); });
