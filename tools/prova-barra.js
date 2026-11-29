// Controlla la barra della promozione in cima a ogni pagina (Promo Natale, proprietario 2026-11-28; testi e scadenza in
// contenuti/it/promo.json, la barra in src/parti/telaio.mjs, src/stili/sito.css e src/sito.js), su computer e telefono:
// che stia in cima con la testata sotto (anche scorrendo, e con la testata che si ritira o torna), che niente le finisca
// sotto (selettore, filtro del lookbook, film dell'apertura, camicia del configuratore), il nome della regione e
// dell'invito, la tastiera, la pagina del configuratore senza invito, senza JavaScript, con il movimento ridotto, e la data:
// passata la fine non c'è (l'orologio del browser si sposta con page.clock), allo scoccare della fine se ne va da sola.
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
        return { doc: document.documentElement.scrollWidth, sconto: vede('.promo__sconto'), invito: vede('.promo__link'), scadenza: vede('.promo__scadenza'), breve: vede('.promo__frase-breve') };
      });
      const intera = larga >= 1040;
      controlla(`${larga} punti: la barra sta nello schermo, con sconto e invito; ${intera ? 'riga intera' : 'frase breve, senza scadenza'}`,
        m.doc === larga && m.sconto && m.invito && m.scadenza === intera && m.breve === !intera, JSON.stringify(m));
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
