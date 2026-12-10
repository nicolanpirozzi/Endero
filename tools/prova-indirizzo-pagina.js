// Controlla nel browser il passo «Dati spedizione» del configuratore (2026-12-10): i suggerimenti di indirizzo di Google
// (src/configuratore/indirizzo.js), l'avviso morbido su CAP, città e provincia (src/configuratore/avviso-cap.js), la
// zona dove non si spedisce senza totale, l'autocompilazione del browser. Il Worker è finto: /api/indirizzo risponde
// da qui (page.route), come risponderebbe worker/indirizzo.mjs; Google non si chiama mai. Dalla revisione del
// 2026-12-10 (gruppi B2, P, Q, R e controlli in C, E, K, L2, N): il dettaglio in ritardo che non scrive sopra i campi del cliente né gli ruba il cursore, e
// «Continua» che lo aspetta; l'elenco che sta tutto nello schermo libero (iPhone SE con la tastiera, voci lunghe sul
// computer) e la pagina che scorre col dito e la rotella sopra l'elenco; la voce scelta che si vede; il civico mancante
// che ferma «Continua» una volta e non lascia la virgola; la sessione nuova a ogni giro; il logo scaricato entrando
// nel campo; il totale delle camicie prima di Spedizione con un CAP dove non si spedisce; la risposta «finiti» del Worker.
//
//   node tools/prova-indirizzo-pagina.js <sito con i suggerimenti accesi> <sito con i suggerimenti spenti> [cartella per le schermate]
//
// In locale, due build (il secondo dopo aver copiato il primo):
//   node build/costruisci.mjs && cp -r dist <copia-spenta> && SUGGERIMENTI_INDIRIZZO=1 node build/costruisci.mjs
//   node build/servi.mjs 8770 dist & node build/servi.mjs 8771 <copia-spenta> &
//   node tools/prova-indirizzo-pagina.js http://127.0.0.1:8770 http://127.0.0.1:8771
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const ACCESO = (process.argv[2] || 'http://127.0.0.1:8770').replace(/\/$/, '');
const SPENTO = (process.argv[3] || 'http://127.0.0.1:8771').replace(/\/$/, '');
const schermate = process.argv[4] || '';
const PAGINA = '/camicie-su-misura/configuratore/';
const COMPUTER = { viewport: { width: 1440, height: 900 } };
const TELEFONO = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const MISURE = { giro_collo: '41', spalla: '46', spallina: '15,5', torace: '54', pancia: '50', bacino: '52', lunghezza_manica: '64', braccio: '19', avambraccio: '14', polso: '11', lunghezza_davanti: '78', lunghezza_dietro: '80' };
const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

let passati = 0;
const falliti = [];
function controlla(nome, vero, dettaglio = '') {
  if (vero) passati++; else falliti.push(nome + (dettaglio ? ` (${dettaglio})` : ''));
  console.log(`${vero ? '  ok ' : '  NO '} ${nome}${!vero && dettaglio ? ' → ' + dettaglio : ''}`);
}
const foto = async (page, nome) => { if (schermate) { fs.mkdirSync(schermate, { recursive: true }); await page.screenshot({ path: path.join(schermate, nome + '.png') }); } };
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ il Worker finto
// Le risposte sono quelle di worker/indirizzo.mjs: { suggerimenti: [{ id, testo, principale, secondario }] } e
// { indirizzo: { via, civico, riga, cap, citta, provincia, paese, numeroPrima } } (o { indirizzo: null, altroPaese: true }).
const SUGGERIMENTI = {
  IT: [
    { id: 'ChIJtoledo256aaaaaaaa', testo: 'Via Toledo, 256, Napoli, NA, Italia', principale: 'Via Toledo, 256', secondario: 'Napoli, NA, Italia' },
    { id: 'ChIJroma0000senzaciv', testo: 'Via Roma, Giugliano in Campania, NA, Italia', principale: 'Via Roma', secondario: 'Giugliano in Campania, NA, Italia' },
    { id: 'ChIJestero0000000000', testo: 'Via Toledo, Lugano, Svizzera', principale: 'Via Toledo', secondario: 'Lugano, Svizzera' },
    { id: 'ChIJtoledo1aaaaaaaaa', testo: 'Via Toledo, 1, Roma, RM, Italia', principale: 'Via Toledo, 1', secondario: 'Roma, RM, Italia' },
  ],
  // cinque voci lunghe (tre righe sul computer): «Via Lung…»
  LUNGHE: [1, 2, 3, 4, 5].map((n) => ({ id: `ChIJlunga${n}aaaaaaaaaa`, testo: `Via Provinciale Santa Maria a Cubito, ${n}, Giugliano in Campania, NA, Italia`, principale: `Via Provinciale Santa Maria a Cubito, ${n}${n}${n}`, secondario: 'Località Ponte Riccio, Giugliano in Campania, Città Metropolitana di Napoli, Italia' })),
  FR: [{ id: 'ChIJrivoli0000000000', testo: 'Rue de Rivoli, Paris, France', principale: 'Rue de Rivoli', secondario: 'Paris, France' }],
  DE: [{ id: 'ChIJunterdenlinden77', testo: 'Unter den Linden 77, Berlin, Deutschland', principale: 'Unter den Linden 77', secondario: 'Berlin, Deutschland' }],
};
const DETTAGLI = {
  ChIJtoledo256aaaaaaaa: { indirizzo: { via: 'Via Toledo', civico: '256', riga: 'Via Toledo, 256', cap: '80134', citta: 'Napoli', provincia: 'NA', paese: 'IT', numeroPrima: false } },
  ChIJroma0000senzaciv: { indirizzo: { via: 'Via Roma', civico: '', riga: 'Via Roma', cap: '80014', citta: 'Giugliano in Campania', provincia: 'NA', paese: 'IT', numeroPrima: false } },
  ChIJestero0000000000: { indirizzo: null, altroPaese: true },
  ChIJtoledo1aaaaaaaaa: { indirizzo: { via: 'Via Toledo', civico: '1', riga: 'Via Toledo, 1', cap: '00185', citta: 'Roma', provincia: 'RM', paese: 'IT', numeroPrima: false } },
  ChIJrivoli0000000000: { indirizzo: { via: 'Rue de Rivoli', civico: '', riga: 'Rue de Rivoli', cap: '75001', citta: 'Paris', provincia: '', paese: 'FR', numeroPrima: true } },
  ChIJunterdenlinden77: { indirizzo: { via: 'Unter den Linden', civico: '77', riga: 'Unter den Linden 77', cap: '10117', citta: 'Berlin', provincia: '', paese: 'DE', numeroPrima: false } },
};

(async () => {
  const browser = await chromium.launch();
  const aperti = [];
  /** Una pagina nuova con il Worker finto. `finto` si cambia durante la prova (spento, ritardi). */
  async function nuovo(opzioni = {}, { init = [] } = {}) {
    const contesto = await browser.newContext({ locale: 'it-IT', reducedMotion: 'reduce', ...opzioni });
    for (const f of init) await contesto.addInitScript(f);
    const page = await contesto.newPage();
    const errori = [];
    page.on('console', (m) => { if (m.type() === 'error') errori.push(m.text()); });
    page.on('pageerror', (e) => errori.push(String(e)));
    const finto = { spento: false, finiti: '', ritardoSugg: 0, ritardoDett: 0, richieste: [], dati: [], logo: [] };
    page.on('request', (r) => { if (r.url().includes('/dati/cap-it.json')) finto.dati.push(r.url()); if (r.url().includes('/marchi/google-maps')) finto.logo.push(r.url()); });
    if (opzioni.javaScriptEnabled !== false) {
      await page.route('**/api/indirizzo', async (route) => {
        const req = route.request();
        let corpo = null;
        try { corpo = JSON.parse(req.postData() || ''); } catch { /* resta null */ }
        finto.richieste.push({ corpo, metodo: req.method(), tipo: req.headers()['content-type'] || '' });
        let risposta = { suggerimenti: [] };
        if (finto.spento) risposta = { suggerimenti: [], spento: true };
        else if (finto.finiti === corpo?.azione) risposta = corpo.azione === 'dettagli' ? { indirizzo: null, finiti: true } : { suggerimenti: [], finiti: true };
        else if (corpo?.azione === 'suggerimenti') { await pausa(finto.ritardoSugg); risposta = { suggerimenti: /^Via Lung/.test(corpo.testo || '') ? SUGGERIMENTI.LUNGHE : SUGGERIMENTI[corpo.paese] || [] }; }
        else if (corpo?.azione === 'dettagli') { await pausa(finto.ritardoDett); risposta = DETTAGLI[corpo.id] || (/lunga/.test(corpo.id) ? DETTAGLI.ChIJtoledo256aaaaaaaa : { indirizzo: null }); }
        // (se intanto la pagina ha interrotto la richiesta, Playwright non la può più servire)
        await route.fulfill({ json: risposta }).catch(() => {});
      });
    }
    aperti.push(contesto);
    return { contesto, page, errori, finto };
  }
  const suggerimenti = (f) => f.richieste.filter((r) => r.corpo?.azione === 'suggerimenti');
  const dettagli = (f) => f.richieste.filter((r) => r.corpo?.azione === 'dettagli');

  /** Il configuratore aperto sul passo Spedizione, con camicia, misure e dati già scritti (come li scrive scheda.js). */
  async function spedizionePronta(page, base, { spedizione = 'sette', paese = 'IT' } = {}) {
    await page.goto(base + PAGINA + '?senza-passi', { waitUntil: 'networkidle' });
    await page.evaluate(({ MISURE, spedizione, paese }) => {
      const form = document.querySelector('form[data-configuratore]');
      const NON = new Set(['privacy', 'sito_web', 'cf-turnstile-response', 'cerca']);
      const v = {};
      for (const el of form.elements) {
        if (!el.name || NON.has(el.name) || el.disabled) continue;
        if (el.type === 'radio') { if (el.checked) v[el.name] = el.value; } else if (el.type !== 'checkbox' && el.type !== 'submit' && el.type !== 'button') v[el.name] = el.value;
      }
      const nomi = new Set([...form.querySelectorAll('[data-passo="camicia"] [name]')].map((x) => x.name));
      const tessuto = document.querySelector('#finestra-tessuti .campione').dataset.id;
      const camicie = [{ ...Object.fromEntries(Object.entries(v).filter(([n]) => nomi.has(n))), tessuto, quantita: '1' }];
      Object.assign(v, camicie[0], MISURE, { nome: 'Mario Rossi', telefono: '333 123 4567', email: 'mario.rossi@gmail.com', spedizione, paese, destinatario: 'Mario Rossi', indirizzo: '', cap: '', citta: '', provincia: '' });
      sessionStorage.setItem('endero-configuratore', JSON.stringify({ v, passo: 'spedizione', fino: 3, camicie, corrente: 0 }));
    }, { MISURE, spedizione, paese });
    await page.goto(base + PAGINA + '?senza-passi', { waitUntil: 'networkidle' });
  }
  const valori = (page) => page.evaluate(() => Object.fromEntries(['indirizzo', 'cap', 'citta', 'provincia', 'paese'].map((n) => [n, document.querySelector(`form[data-configuratore] [name="${n}"]`).value])));
  const riquadro = (page) => page.evaluate(() => {
    const box = document.querySelector('[data-suggerimenti-box]');
    const campo = document.getElementById('campo-indirizzo');
    const voci = [...(box?.querySelectorAll('[role="option"]') || [])];
    return {
      c: !!box, aperto: !!box && !box.hidden && box.getBoundingClientRect().height > 0,
      voci: voci.map((x) => x.textContent), scelta: voci.findIndex((x) => x.getAttribute('aria-selected') === 'true'),
      attiva: campo.getAttribute('aria-activedescendant') || '', espanso: campo.getAttribute('aria-expanded'), ruolo: campo.getAttribute('role'),
      fuoco: document.activeElement?.id || '', passo: [...document.querySelectorAll('[data-passo]')].find((x) => !x.hidden)?.dataset.passo,
    };
  });
  const aspettaRiquadro = (page) => page.waitForSelector('[data-suggerimenti-box]:not([hidden]) [role="option"]', { timeout: 4000 }).then(() => true, () => false);
  const passo = (page) => page.evaluate(() => [...document.querySelectorAll('[data-passo]')].find((x) => !x.hidden)?.dataset.passo);
  const avanti = async (page) => { await page.click('[data-avanti]'); await page.waitForTimeout(250); };
  const scriviIndirizzo = async (page, testo, { pulisci = true } = {}) => {
    await page.click('#campo-indirizzo');
    if (pulisci) { await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.press('Backspace'); }
    await page.keyboard.type(testo, { delay: 35 });
  };

  try {
    // ================================================================== A. Suggerimenti spenti nel build (come endero.men)
    console.log('\nA. Suggerimenti spenti nel build: il campo è quello di sempre, nessuna richiesta');
    {
      const { page, errori, finto } = await nuovo(COMPUTER);
      await page.goto(SPENTO + PAGINA + '?senza-passi', { waitUntil: 'networkidle' });
      let a = await page.evaluate(() => Object.fromEntries(['nome', 'telefono', 'email', 'destinatario', 'indirizzo', 'cap', 'citta', 'provincia', 'paese'].map((n) => [n, document.querySelector(`form[data-configuratore] [name="${n}"]`).getAttribute('autocomplete')])));
      controlla('autocompilazione: nome «name», telefono «tel», email «email», chi riceve «shipping name», via «shipping address-line1», CAP «shipping postal-code», città «shipping address-level2», provincia «shipping address-level1», Paese «shipping country»',
        a.nome === 'name' && a.telefono === 'tel' && a.email === 'email' && a.destinatario === 'shipping name' && a.indirizzo === 'shipping address-line1' && a.cap === 'shipping postal-code' && a.citta === 'shipping address-level2' && a.provincia === 'shipping address-level1' && a.paese === 'shipping country', JSON.stringify(a));
      controlla('il file dei CAP non si scarica aprendo il configuratore', finto.dati.length === 0, finto.dati.join());
      await spedizionePronta(page, SPENTO);
      await scriviIndirizzo(page, 'Via Toledo');
      await page.waitForTimeout(700);
      a = await riquadro(page);
      controlla('scrivendo «Via Toledo»: niente riquadro, niente ruolo combobox, nessuna richiesta a /api/indirizzo', !a.c && a.ruolo === null && finto.richieste.length === 0, JSON.stringify({ a, n: finto.richieste.length }));
      controlla('nessun errore nella pagina', errori.length === 0, errori.join(' | '));
    }

    // ================================================================== B. Spenti dal Worker (manca la chiave o l'interruttore)
    console.log('\nB. Il Worker risponde «spento»: il campo torna quello di sempre, per tutta la visita');
    {
      const { page, errori, finto } = await nuovo(COMPUTER);
      finto.spento = true;
      await spedizionePronta(page, ACCESO);
      let a = await riquadro(page);
      controlla('prima di scrivere il campo è una combobox chiusa (aria-expanded false, aria-controls sull\'elenco)', a.c && !a.aperto && a.ruolo === 'combobox' && a.espanso === 'false', JSON.stringify(a));
      await scriviIndirizzo(page, 'Via Tol');
      await page.waitForTimeout(700);
      a = await riquadro(page);
      const spenti = await page.evaluate(() => 'suggerimentiSpenti' in document.querySelector('form[data-configuratore]').dataset);
      controlla('una richiesta sola, poi il riquadro sparisce e il campo perde il ruolo combobox', suggerimenti(finto).length === 1 && !a.c && a.ruolo === null && spenti, JSON.stringify({ a, n: finto.richieste.length, spenti }));
      await page.keyboard.type('edo 2', { delay: 35 });
      await page.waitForTimeout(700);
      controlla('scrivendo ancora: nessun\'altra richiesta', finto.richieste.length === 1, String(finto.richieste.length));
      controlla('nessun errore nella pagina', errori.length === 0, errori.join(' | '));
    }

    console.log('\nB2. Il Worker risponde «finiti» (tetto del giorno): ai suggerimenti come «spento»; a un dettaglio, il campo resta del cliente (revisione del 2026-12-10)');
    {
      const { page, errori, finto } = await nuovo(COMPUTER);
      finto.finiti = 'suggerimenti';
      await spedizionePronta(page, ACCESO);
      await scriviIndirizzo(page, 'Via Tol');
      await page.waitForTimeout(700);
      const a = await riquadro(page);
      const spenti = await page.evaluate(() => 'suggerimentiSpenti' in document.querySelector('form[data-configuratore]').dataset);
      await page.keyboard.type('edo 2', { delay: 35 });
      await page.waitForTimeout(700);
      controlla('suggerimenti «finiti»: una richiesta sola, il riquadro sparisce, il campo torna normale e non chiede più', suggerimenti(finto).length === 1 && !a.c && a.ruolo === null && spenti, JSON.stringify({ a, n: finto.richieste.length, spenti }));
      controlla('nessun errore nella pagina', errori.length === 0, errori.join(' | '));
    }
    {
      const { page, errori, finto } = await nuovo(COMPUTER);
      finto.finiti = 'dettagli';
      await spedizionePronta(page, ACCESO);
      await scriviIndirizzo(page, 'Via Tol');
      await aspettaRiquadro(page);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(700);
      const a = await riquadro(page);
      let v = await valori(page);
      const spenti = await page.evaluate(() => 'suggerimentiSpenti' in document.querySelector('form[data-configuratore]').dataset);
      controlla('dettaglio «finiti»: il riquadro sparisce, il campo resta quello scritto dal cliente, CAP e città vuoti', !a.c && a.ruolo === null && spenti && v.indirizzo === 'Via Tol' && v.cap === '' && v.citta === '', JSON.stringify({ a, v, spenti }));
      await page.keyboard.type('edo 256', { delay: 35 });
      await page.waitForTimeout(700);
      const n = finto.richieste.length;
      controlla('… scrivendo ancora: nessun\'altra richiesta', n === 2, String(n));
      await page.fill('[name="cap"]', '80134');
      await page.fill('[name="citta"]', 'Napoli');
      await page.fill('[name="provincia"]', 'NA');
      await page.evaluate(() => document.activeElement?.blur?.());
      const t0 = Date.now();
      await avanti(page);
      await page.waitForFunction(() => [...document.querySelectorAll('[data-passo]')].find((x) => !x.hidden)?.dataset.passo === 'pagamento', null, { timeout: 4000 }).catch(() => {});
      v = await valori(page);
      controlla('… «Continua» va al pagamento subito, con ciò che il cliente ha scritto', (await passo(page)) === 'pagamento' && Date.now() - t0 < 3000 && v.indirizzo === 'Via Toledo 256', JSON.stringify({ v, ms: Date.now() - t0 }));
      controlla('nessun errore nella pagina', errori.length === 0, errori.join(' | '));
    }

    // ================================================================== C. Tastiera, sul computer
    console.log('\nC. Tastiera (computer)');
    {
      const { page, errori, finto } = await nuovo(COMPUTER);
      await spedizionePronta(page, ACCESO);
      const logoPrima = finto.logo.length;
      const srcPrima = await page.evaluate(() => document.querySelector('.suggerimenti__marchio img')?.getAttribute('src'));
      controlla('il logo di Google non si scarica aprendo la pagina (revisione: si scarica entrando nel campo)', logoPrima === 0 && !srcPrima, JSON.stringify({ logoPrima, srcPrima }));
      await scriviIndirizzo(page, 'Vi');
      await page.waitForTimeout(200);
      controlla('entrando nel campo il logo si scarica', finto.logo.length === 1, finto.logo.join());
      await page.waitForTimeout(500);
      controlla('con due lettere nessuna richiesta', finto.richieste.length === 0, String(finto.richieste.length));
      await page.keyboard.type('a Tol', { delay: 35 });
      const visto = await aspettaRiquadro(page);
      let a = await riquadro(page);
      const prima = suggerimenti(finto)[0]?.corpo || {};
      controlla('«Via Tol»: una richiesta sola, partita dopo l\'ultimo tasto (non una per tasto)', visto && suggerimenti(finto).length === 1, String(suggerimenti(finto).length));
      controlla('la richiesta porta solo azione, testo, Paese e sessione (UUID v4), in JSON', JSON.stringify(Object.keys(prima).sort()) === '["azione","paese","sessione","testo"]' && prima.testo === 'Via Tol' && prima.paese === 'IT' && UUID4.test(prima.sessione) && finto.richieste[0].metodo === 'POST' && /json/.test(finto.richieste[0].tipo), JSON.stringify(finto.richieste[0]));
      controlla('quattro suggerimenti in vista, aria-expanded true, nessuna voce scelta', a.aperto && a.voci.length === 4 && a.espanso === 'true' && a.scelta === -1 && a.attiva === '', JSON.stringify(a));
      const annuncio = await page.evaluate(() => document.querySelector('.misura--suggerimenti .nascosto[aria-live]')?.textContent);
      controlla(`chi usa un lettore di schermo con mouse e tastiera sente «${annuncio}»`, annuncio === '4 indirizzi suggeriti. Scegli con le frecce e Invio.', annuncio);
      // il logo di Google, nello stesso riquadro, alto tra 16 e 19 px, 10 px liberi a sinistra, a destra e sopra, 5 sotto
      const logo = await page.evaluate(() => {
        const box = document.querySelector('[data-suggerimenti-box]');
        const p = box.querySelector('.suggerimenti__marchio'), img = p.querySelector('img');
        const s = getComputedStyle(p), r = img.getBoundingClientRect(), b = box.getBoundingClientRect(), u = box.querySelector('ul').getBoundingClientRect();
        return { alt: img.alt, src: img.getAttribute('src'), caricato: img.complete && img.naturalWidth > 0, alto: r.height, dentro: r.left >= b.left && r.right <= b.right && r.bottom <= b.bottom && r.top >= u.bottom, spazi: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].join(' '), traduci: img.getAttribute('translate'), largo: document.documentElement.scrollWidth <= innerWidth };
      });
      controlla(`logo «Google Maps» nel riquadro, sotto i suggerimenti, alto ${logo.alto} px, spazi ${logo.spazi}`, logo.alt === 'Google Maps' && /^\/marchi\/google-maps-bianco\.svg/.test(logo.src) && logo.caricato && logo.alto >= 16 && logo.alto <= 19 && logo.dentro && logo.spazi === '10px 10px 5px 10px' && logo.traduci === 'no' && logo.largo, JSON.stringify(logo));
      await foto(page, 'suggerimenti-computer');
      await page.keyboard.press('ArrowDown');
      a = await riquadro(page);
      controlla('freccia giù: prima voce scelta, aria-activedescendant su di lei, il fuoco resta nel campo', a.scelta === 0 && a.attiva === 'campo-indirizzo-suggerimento-0' && a.fuoco === 'campo-indirizzo', JSON.stringify(a));
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('ArrowUp');
      a = await riquadro(page);
      controlla('giù, su, su: dalla prima si gira all\'ultima', a.scelta === 3 && a.attiva === 'campo-indirizzo-suggerimento-3', JSON.stringify(a));
      await page.keyboard.press('Escape');
      a = await riquadro(page);
      let v = await valori(page);
      controlla('Esc chiude l\'elenco e lascia il testo scritto, sullo stesso passo', !a.aperto && a.espanso === 'false' && a.attiva === '' && v.indirizzo === 'Via Tol' && a.passo === 'spedizione' && a.fuoco === 'campo-indirizzo', JSON.stringify({ a, v }));
      await page.keyboard.type('e', { delay: 35 });
      await aspettaRiquadro(page);
      const seconda = suggerimenti(finto).at(-1).corpo;
      controlla('scrivendo ancora l\'elenco si riapre, con la stessa sessione', seconda.testo === 'Via Tole' && seconda.sessione === prima.sessione, JSON.stringify(seconda));
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.querySelector('[name="cap"]').value === '80134', null, { timeout: 4000 }).catch(() => {});
      a = await riquadro(page);
      v = await valori(page);
      const d = dettagli(finto)[0]?.corpo || {};
      controlla('Invio sulla prima voce: un dettaglio con id del luogo, Paese e la stessa sessione (solo questi)', JSON.stringify(Object.keys(d).sort()) === '["azione","id","paese","sessione"]' && d.id === 'ChIJtoledo256aaaaaaaa' && d.paese === 'IT' && d.sessione === prima.sessione, JSON.stringify(d));
      controlla('i campi si riempiono dal dettaglio: «Via Toledo, 256», 80134, Napoli, NA', v.indirizzo === 'Via Toledo, 256' && v.cap === '80134' && v.citta === 'Napoli' && v.provincia === 'NA', JSON.stringify(v));
      controlla('l\'elenco è chiuso, il fuoco resta nel campo e Invio non ha fatto «Continua»', !a.aperto && a.fuoco === 'campo-indirizzo' && a.passo === 'spedizione', JSON.stringify(a));
      const avvisoCap = await page.evaluate(() => { const n = document.querySelector('[data-avviso-cap]'); return n && !n.hidden ? n.textContent : ''; });
      controlla('80134 Napoli NA: nessun avviso sul CAP', !avvisoCap, avvisoCap);
      // un giro di scrittura nuovo dopo la scelta: una sessione nuova
      await scriviIndirizzo(page, 'Via Rom');
      await aspettaRiquadro(page);
      const terza = suggerimenti(finto).at(-1).corpo;
      controlla('dopo una scelta il giro nuovo ha una sessione nuova', UUID4.test(terza.sessione) && terza.sessione !== prima.sessione, JSON.stringify(terza));
      // Tab chiude senza scegliere e porta al campo dopo
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Tab');
      a = await riquadro(page);
      v = await valori(page);
      controlla('Tab chiude senza scegliere: resta «Via Rom» e il fuoco va al CAP', !a.aperto && v.indirizzo === 'Via Rom' && a.fuoco === 'campo-cap' && dettagli(finto).length === 1, JSON.stringify({ a, v }));
      // tornando nel campo dopo esserne usciti: un giro nuovo, una sessione nuova (revisione del 2026-12-10)
      await page.click('#campo-indirizzo');
      await page.keyboard.press('End');
      await page.keyboard.type('a', { delay: 35 });
      await aspettaRiquadro(page);
      const quarta = suggerimenti(finto).at(-1).corpo;
      controlla('uscito dal campo senza scegliere e tornato: una sessione nuova', quarta.testo === 'Via Roma' && UUID4.test(quarta.sessione) && quarta.sessione !== terza.sessione, JSON.stringify({ quarta, terza: terza.sessione }));
      // la voce scelta con le frecce si vede: barra color filo a sinistra (3:1 almeno sul blu del riquadro)
      await page.keyboard.press('ArrowDown');
      // due fotogrammi: con il movimento ridotto la regola di tutto il sito lascia una transizione di 0,01 ms
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const stile = await page.evaluate(() => {
        const li = document.querySelector('[data-suggerimenti-box] [aria-selected="true"]');
        const s = getComputedStyle(li), box = getComputedStyle(document.querySelector('[data-suggerimenti-box]'));
        const rgb = (t) => (t.match(/\d+(\.\d+)?/g) || []).slice(0, 3).map(Number);
        const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
        const barra = rgb(s.boxShadow.replace(/^.*?(rgba?\([^)]*\)).*$/, '$1')), fondo = rgb(box.backgroundColor);
        const [a, b] = [lum(barra), lum(fondo)].sort((x, y) => y - x);
        return { ombra: s.boxShadow, rapporto: Math.round(((a + 0.05) / (b + 0.05)) * 10) / 10 };
      });
      controlla(`voce scelta: barra a sinistra «${stile.ombra}», contrasto ${stile.rapporto}:1 sul fondo`, /inset/.test(stile.ombra) && /3px 0px 0px/.test(stile.ombra) && stile.rapporto >= 3, JSON.stringify(stile));
      controlla('nessun errore nella pagina', errori.length === 0, errori.join(' | '));
    }

    // ================================================================== D. Mouse
    console.log('\nD. Mouse (computer)');
    {
      const { page, errori, finto } = await nuovo(COMPUTER);
      await spedizionePronta(page, ACCESO);
      await scriviIndirizzo(page, 'Via Tol');
      await aspettaRiquadro(page);
      const r2 = await page.locator('[data-suggerimenti-box] [role="option"]').nth(2).boundingBox();
      await page.mouse.move(r2.x + 20, r2.y + r2.height / 2, { steps: 4 });
      let a = await riquadro(page);
      controlla('passando con il mouse sulla terza voce, quella è la scelta', a.scelta === 2, JSON.stringify(a));
      await page.locator('[data-suggerimenti-box] [role="option"]').nth(3).click();
      await page.waitForFunction(() => document.querySelector('[name="cap"]').value === '00185', null, { timeout: 4000 }).catch(() => {});
      a = await riquadro(page);
      const v = await valori(page);
      controlla('clic sulla quarta: «Via Toledo, 1», 00185 Roma RM, fuoco ancora nel campo', v.indirizzo === 'Via Toledo, 1' && v.cap === '00185' && v.citta === 'Roma' && v.provincia === 'RM' && a.fuoco === 'campo-indirizzo' && !a.aperto && dettagli(finto).length === 1, JSON.stringify({ a, v }));
      // clic fuori: l'elenco si chiude senza scegliere
      await scriviIndirizzo(page, 'Via Tol');
      await aspettaRiquadro(page);
      await page.mouse.click(5, 450);
      await page.waitForTimeout(150);
      a = await riquadro(page);
      controlla('clic fuori dal riquadro: si chiude senza scegliere', !a.aperto && dettagli(finto).length === 1 && (await valori(page)).indirizzo === 'Via Tol', JSON.stringify(a));
      controlla('nessun errore nella pagina', errori.length === 0, errori.join(' | '));
    }

    // ================================================================== E. Dito (telefono), via CDP: strisciata e tocco
    console.log('\nE. Dito sul telefono (390 × 844), con i tocchi veri via CDP');
    {
      const { page, errori, finto } = await nuovo(TELEFONO);
      await spedizionePronta(page, ACCESO);
      const cdp = await page.context().newCDPSession(page);
      const tocca = async (x, y, verso = null) => {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        if (verso) for (let k = 1; k <= 8; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + (verso * k) / 8 }] }); await pausa(16); }
        else await pausa(60);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      };
      await page.locator('#campo-indirizzo').scrollIntoViewIfNeeded();
      await page.waitForTimeout(400);
      const c = await page.locator('#campo-indirizzo').boundingBox();
      await tocca(c.x + 30, c.y + c.height / 2);
      await page.waitForTimeout(200);
      controlla('un tocco sul campo gli dà il fuoco', await page.evaluate(() => document.activeElement?.id === 'campo-indirizzo'));
      await page.keyboard.type('Via Tol', { delay: 35 });
      await aspettaRiquadro(page);
      await page.waitForTimeout(500);
      const annuncio = await page.evaluate(() => document.querySelector('.misura--suggerimenti .nascosto[aria-live]')?.textContent);
      controlla(`sul telefono il lettore di schermo sente «${annuncio}» (senza le frecce, che lì non ci sono)`, annuncio === '4 indirizzi suggeriti.', annuncio);
      let r = await page.locator('[data-suggerimenti-box] [role="option"]').nth(0).boundingBox();
      await tocca(r.x + 40, r.y + r.height / 2, -70);
      await page.waitForTimeout(500);
      let v = await valori(page);
      controlla('una strisciata del dito sull\'elenco non sceglie niente', dettagli(finto).length === 0 && v.indirizzo === 'Via Tol', JSON.stringify({ v, d: dettagli(finto).length }));
      let a = await riquadro(page);
      if (!a.aperto) { await page.keyboard.type('e', { delay: 35 }); await aspettaRiquadro(page); await page.waitForTimeout(400); }
      r = await page.locator('[data-suggerimenti-box] [role="option"]').nth(0).boundingBox();
      await tocca(r.x + 40, r.y + r.height / 2);
      await page.waitForFunction(() => document.querySelector('[name="cap"]').value === '80134', null, { timeout: 4000 }).catch(() => {});
      v = await valori(page);
      a = await riquadro(page);
      controlla('un tocco sulla prima voce la sceglie: «Via Toledo, 256», 80134 Napoli NA; il campo tiene il fuoco (la tastiera resta)', v.indirizzo === 'Via Toledo, 256' && v.cap === '80134' && v.citta === 'Napoli' && v.provincia === 'NA' && a.fuoco === 'campo-indirizzo' && dettagli(finto).length === 1, JSON.stringify({ v, a }));
      const voci = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
      controlla('niente che esce di lato', voci);
      controlla('nessun errore nella pagina', errori.length === 0, errori.join(' | '));
    }

    // ================================================================== F. Telefono con la tastiera aperta (visualViewport finta)
    console.log('\nF. Telefono con la tastiera aperta: l\'elenco resta sopra la tastiera');
    for (const [movimento, tastiera] of [['reduce', 336], ['no-preference', 336], ['reduce', 420]]) {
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
      const { page, errori } = await nuovo({ ...TELEFONO, reducedMotion: movimento }, { init: [tastieraFinta] });
      await spedizionePronta(page, ACCESO);
      await page.locator('#campo-indirizzo').scrollIntoViewIfNeeded();
      await page.evaluate(() => scrollBy(0, 300));
      await page.waitForTimeout(400);
      const c = await page.locator('#campo-indirizzo').boundingBox();
      await page.touchscreen.tap(c.x + 30, c.y + c.height / 2);
      await page.evaluate((t) => window.__tastiera(innerHeight - t), tastiera);
      await page.keyboard.type('Via Tol', { delay: 35 });
      await aspettaRiquadro(page);
      await page.waitForTimeout(movimento === 'reduce' ? 400 : 1400);
      const s = await page.evaluate(() => {
        const box = document.querySelector('[data-suggerimenti-box]').getBoundingClientRect();
        const campo = document.getElementById('campo-indirizzo').getBoundingClientRect();
        const vv = window.visualViewport;
        const testata = document.querySelector('[data-testata]')?.getBoundingClientRect().bottom || 0;
        const ultima = [...document.querySelectorAll('[data-suggerimenti-box] [role="option"]')].at(-1).getBoundingClientRect();
        const logo = document.querySelector('.suggerimenti__marchio img').getBoundingClientRect();
        return { box: [Math.round(box.top), Math.round(box.bottom)], campo: [Math.round(campo.top), Math.round(campo.bottom)], giu: Math.round(vv.offsetTop + vv.height), testata: Math.round(testata), ultima: Math.round(ultima.bottom), logo: Math.round(logo.bottom), sopra: document.querySelector('[data-suggerimenti-box]').classList.contains('suggerimenti--sopra') };
      });
      const inVista = s.box[1] <= s.giu && s.ultima <= s.giu && s.logo <= s.giu && s.box[0] >= s.testata - 1;
      const campoVisto = s.campo[0] >= s.testata - 1 && s.campo[1] <= s.giu;
      controlla(`tastiera di ${tastiera} px, movimento ${movimento}: elenco e logo sopra la tastiera (fondo a ${s.giu}), il campo resta in vista${s.sopra ? ', elenco sopra il campo' : ''}`, inVista && campoVisto, JSON.stringify(s));
      if (movimento === 'reduce' && tastiera === 336) await foto(page, 'suggerimenti-telefono-tastiera');
      controlla('nessun errore nella pagina', errori.length === 0, errori.join(' | '));
    }

    // ================================================================== G. Rete lenta: la rotella se il dettaglio tarda
    console.log('\nG. Rete lenta: la rotella «filo che cuce» se il dettaglio tarda più di un terzo di secondo');
    {
      const { page, errori, finto } = await nuovo(COMPUTER);
      await spedizionePronta(page, ACCESO);
      await page.evaluate(() => {
        window.__rotella = 0;
        const r = document.querySelector('.suggerimenti__attesa');
        new MutationObserver(() => { if (!r.hidden) window.__rotella++; }).observe(r, { attributes: true, attributeFilter: ['hidden'] });
      });
      // veloce: niente rotella
      await scriviIndirizzo(page, 'Via Tol');
      await aspettaRiquadro(page);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.querySelector('[name="cap"]').value === '80134', null, { timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(500);
      let n = await page.evaluate(() => window.__rotella);
      controlla('con la rete buona la rotella non compare', n === 0, String(n));
      // lenta: compare dopo un terzo di secondo e se ne va quando arriva l'indirizzo
      finto.ritardoDett = 1600;
      await scriviIndirizzo(page, 'Via Tol');
      await aspettaRiquadro(page);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(150);
      const presto = await page.evaluate(() => !document.querySelector('.suggerimenti__attesa').hidden);
      await page.waitForTimeout(450);
      const dopo = await page.evaluate(() => {
        const r = document.querySelector('.suggerimenti__attesa');
        const svg = r.querySelector('svg').getBoundingClientRect(), b = r.getBoundingClientRect(), c = document.getElementById('campo-indirizzo').getBoundingClientRect();
        return { visto: !r.hidden && b.height > 0, testo: r.textContent.trim(), rotella: svg.width > 0, stato: r.getAttribute('role'), sotto: b.top >= c.bottom - 1 && b.top < innerHeight };
      });
      await foto(page, 'suggerimenti-attesa');
      controlla(`dopo 150 ms ancora niente; dopo 600 ms la rotella con «${dopo.testo}», sotto il campo, con role=status`, !presto && dopo.visto && dopo.testo === 'Completiamo l\'indirizzo…' && dopo.rotella && dopo.stato === 'status' && dopo.sotto, JSON.stringify({ presto, dopo }));
      await page.waitForFunction(() => document.querySelector('[name="cap"]').value === '80014', null, { timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(100);
      const fine = await page.evaluate(() => ({ via: document.querySelector('.suggerimenti__attesa').hidden, v: document.querySelector('[name="indirizzo"]').value }));
      controlla('arrivato l\'indirizzo la rotella se ne va', fine.via && fine.v === 'Via Roma, ', JSON.stringify(fine));
      // la rete lenta e il cliente che riprende a scrivere: il dettaglio arrivato tardi non scrive sopra
      await scriviIndirizzo(page, 'Via Tol');
      await aspettaRiquadro(page);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(500);
      await page.keyboard.type(' 9', { delay: 35 });
      await page.waitForTimeout(1600);
      const v = await valori(page);
      const rot = await page.evaluate(() => document.querySelector('.suggerimenti__attesa').hidden);
      controlla('se intanto il cliente riprende a scrivere, il dettaglio arrivato tardi non cambia niente e la rotella se ne va', v.indirizzo === 'Via Tol 9' && v.cap === '80014' && rot, JSON.stringify({ v, rot }));
      controlla('nessun errore nella pagina', errori.length === 0, errori.join(' | '));
    }

    // ================================================================== H. Movimento ridotto
    console.log('\nH. Movimento ridotto');
    for (const movimento of ['reduce', 'no-preference']) {
      const { page } = await nuovo({ ...COMPUTER, reducedMotion: movimento });
      await spedizionePronta(page, ACCESO);
      await scriviIndirizzo(page, 'Via Tol');
      await aspettaRiquadro(page);
      const anim = await page.evaluate(() => getComputedStyle(document.querySelector('[data-suggerimenti-box]')).animationName);
      controlla(`movimento ${movimento}: animazione d'entrata «${anim}»`, movimento === 'reduce' ? anim === 'none' : anim === 'avviso-entra', anim);
    }

    // ================================================================== I. Senza JavaScript
    console.log('\nI. Senza JavaScript il modulo resta com\'è');
    {
      const html = {};
      for (const [nome, base] of [['acceso', ACCESO], ['spento', SPENTO]]) {
        const { page } = await nuovo({ ...COMPUTER, javaScriptEnabled: false });
        await page.goto(base + PAGINA, { waitUntil: 'load' });
        html[nome] = await page.evaluate(() => {
          const f = document.querySelector('.indirizzo');
          const campo = document.getElementById('campo-indirizzo');
          return { blocco: f.outerHTML, ruolo: campo.getAttribute('role'), box: !!document.querySelector('[data-suggerimenti-box]'), completa: campo.getAttribute('autocomplete'), nomi: [...document.querySelector('form[data-configuratore]').elements].map((x) => x.name).filter(Boolean).join() };
        });
      }
      controlla('senza script: con i suggerimenti accesi il blocco dell\'indirizzo è identico a quello spento, nessun riquadro, nessun ruolo combobox', html.acceso.blocco === html.spento.blocco && !html.acceso.box && html.acceso.ruolo === null && html.acceso.completa === 'shipping address-line1', JSON.stringify({ ...html.acceso, blocco: html.acceso.blocco.length, spento: html.spento.blocco.length }));
      controlla('senza script: gli stessi campi nel modulo', html.acceso.nomi === html.spento.nomi);
    }

    // ================================================================== J. Autocompilazione del browser
    console.log('\nJ. L\'autocompilazione del browser non apre l\'elenco');
    {
      const { page, errori, finto } = await nuovo(COMPUTER);
      await spedizionePronta(page, ACCESO);
      await page.click('#campo-indirizzo');
      // Chrome e Firefox: il valore cambia e arriva un «input» semplice (non un InputEvent), su tutti i campi insieme
      await page.evaluate(() => {
        for (const [n, x] of [['indirizzo', 'Via Toledo, 256'], ['cap', '80134'], ['citta', 'Napoli'], ['provincia', 'NA']]) {
          const el = document.querySelector(`[name="${n}"]`);
          el.value = x;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
      await page.waitForTimeout(700);
      let a = await riquadro(page);
      controlla('come Chrome: tutti i campi riempiti insieme, il fuoco nella via → nessuna richiesta, niente elenco', finto.richieste.length === 0 && !a.aperto && a.fuoco === 'campo-indirizzo', JSON.stringify({ a, n: finto.richieste.length }));
      // Safari: un InputEvent «insertReplacementText»
      await page.evaluate(() => {
        const el = document.querySelector('[name="indirizzo"]');
        el.value = 'Via Toledo, 257';
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText' }));
      });
      await page.waitForTimeout(700);
      a = await riquadro(page);
      controlla('come Safari («insertReplacementText»): nessuna richiesta, niente elenco', finto.richieste.length === 0 && !a.aperto, JSON.stringify({ a, n: finto.richieste.length }));
      // con l'elenco aperto, l'autocompilazione di un altro campo lo chiude
      await scriviIndirizzo(page, 'Via Tol');
      await aspettaRiquadro(page);
      await page.evaluate(() => { const el = document.querySelector('[name="cap"]'); el.value = '80134'; el.dispatchEvent(new Event('input', { bubbles: true })); });
      await page.waitForTimeout(100);
      a = await riquadro(page);
      controlla('elenco aperto e il browser riempie il CAP: l\'elenco si chiude', !a.aperto, JSON.stringify(a));
      controlla('nessun errore nella pagina', errori.length === 0, errori.join(' | '));
    }

    // ================================================================== K. Cambio di Paese a metà
    console.log('\nK. Cambio di Paese a metà, e indirizzi di altri Paesi');
    {
      const { page, errori, finto } = await nuovo(COMPUTER);
      await spedizionePronta(page, ACCESO);
      const cambiaPaese = (p) => page.evaluate((p) => { const s = document.querySelector('[name="paese"]'); s.value = p; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); }, p);
      // 1. i suggerimenti arrivano dopo il cambio di Paese: non si mostrano
      finto.ritardoSugg = 900;
      await scriviIndirizzo(page, 'Via Tol');
      await page.waitForTimeout(450);
      const prima = suggerimenti(finto)[0]?.corpo;
      await cambiaPaese('DE');
      await page.waitForTimeout(1000);
      let a = await riquadro(page);
      controlla('suggerimenti italiani arrivati dopo il passaggio alla Germania: non si mostrano', !!prima && prima.paese === 'IT' && !a.aperto, JSON.stringify({ prima, a }));
      finto.ritardoSugg = 0;
      await page.keyboard.type('x', { delay: 35 });
      await aspettaRiquadro(page);
      const dopo = suggerimenti(finto).at(-1).corpo;
      a = await riquadro(page);
      controlla('scrivendo ancora: richiesta con «DE» e una sessione nuova, suggerimenti tedeschi', dopo.paese === 'DE' && dopo.sessione !== prima.sessione && UUID4.test(dopo.sessione) && a.voci.length === 1 && /Berlin/.test(a.voci[0]), JSON.stringify({ dopo, a }));
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.querySelector('[name="cap"]').value === '10117', null, { timeout: 4000 }).catch(() => {});
      let v = await valori(page);
      controlla('Germania: «Unter den Linden 77», 10117 Berlin, provincia non toccata', v.indirizzo === 'Unter den Linden 77' && v.cap === '10117' && v.citta === 'Berlin' && v.provincia === '', JSON.stringify(v));
      // 2. il dettaglio arriva dopo il cambio di Paese: non si riempie niente
      await cambiaPaese('IT');
      await page.evaluate(() => { for (const n of ['cap', 'citta']) { const el = document.querySelector(`[name="${n}"]`); el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); } });
      await scriviIndirizzo(page, 'Via Tol');
      await aspettaRiquadro(page);
      finto.ritardoDett = 900;
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(250);
      await cambiaPaese('FR');
      await page.waitForTimeout(1200);
      v = await valori(page);
      const rot = await page.evaluate(() => document.querySelector('.suggerimenti__attesa').hidden);
      controlla('dettaglio italiano arrivato dopo il passaggio alla Francia: non si riempie niente, la rotella se ne va', v.indirizzo === 'Via Tol' && v.cap === '' && v.citta === '' && rot, JSON.stringify({ v, rot }));
      finto.ritardoDett = 0;
      // 3. la Francia: il numero va davanti; senza civico il cursore resta all'inizio
      await scriviIndirizzo(page, 'Rue de Riv');
      await aspettaRiquadro(page);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.querySelector('[name="cap"]').value === '75001', null, { timeout: 4000 }).catch(() => {});
      a = await page.evaluate(() => { const c = document.getElementById('campo-indirizzo'); const n = document.querySelector('.campo__forse--civico'); return { v: c.value, inizio: c.selectionStart, fuoco: document.activeElement === c, invito: n?.textContent || '' }; });
      controlla('Francia senza civico: « Rue de Rivoli» (lo spazio per il numero), cursore all\'inizio (il numero va davanti), invito «Aggiungi il numero civico.»', a.v === ' Rue de Rivoli' && a.inizio === 0 && a.fuoco && a.invito === 'Aggiungi il numero civico.', JSON.stringify(a));
      await page.keyboard.type('12', { delay: 35 });
      a = await page.evaluate(() => document.getElementById('campo-indirizzo').value);
      controlla('scrivendo «12»: «12 Rue de Rivoli» (revisione: prima «12Rue de Rivoli»)', a === '12 Rue de Rivoli', a);
      // 4. un luogo in un altro Paese: non si riempie niente
      await cambiaPaese('IT');
      await page.evaluate(() => { for (const n of ['cap', 'citta']) { const el = document.querySelector(`[name="${n}"]`); el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); } });
      await scriviIndirizzo(page, 'Via Tol');
      await aspettaRiquadro(page);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(500);
      v = await valori(page);
      controlla('Italia, scelto un luogo in Svizzera: non si riempie niente', v.indirizzo === 'Via Tol' && v.cap === '' && v.citta === '', JSON.stringify(v));
      controlla('nessun errore nella pagina', errori.length === 0, errori.join(' | '));
    }

    // ================================================================== L. Senza civico, in Italia
    console.log('\nL. Indirizzo senza civico (Italia)');
    {
      const { page, errori } = await nuovo(COMPUTER);
      await spedizionePronta(page, ACCESO);
      await scriviIndirizzo(page, 'Via Ro');
      await aspettaRiquadro(page);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.querySelector('[name="cap"]').value === '80014', null, { timeout: 4000 }).catch(() => {});
      let a = await page.evaluate(() => {
        const c = document.getElementById('campo-indirizzo'), n = document.querySelector('.campo__forse--civico'), r = n?.getBoundingClientRect();
        return { v: c.value, fine: c.selectionStart === c.value.length, fuoco: document.activeElement === c, invito: n?.textContent || '', visto: !!r && r.height > 0, descritto: (c.getAttribute('aria-describedby') || '').split(' ').includes('campo-indirizzo-civico'), invalido: c.getAttribute('aria-invalid') };
      });
      const v = await valori(page);
      controlla('«Via Roma, » con il cursore in fondo, il fuoco nel campo e l\'invito «Aggiungi il numero civico.» sotto (legato al campo)', a.v === 'Via Roma, ' && a.fine && a.fuoco && a.invito === 'Aggiungi il numero civico.' && a.visto && a.descritto && a.invalido !== 'true', JSON.stringify(a));
      controlla('CAP, città e provincia riempiti: 80014 Giugliano in Campania NA', v.cap === '80014' && v.citta === 'Giugliano in Campania' && v.provincia === 'NA', JSON.stringify(v));
      await foto(page, 'suggerimenti-civico');
      await page.keyboard.type('12', { delay: 35 });
      a = await page.evaluate(() => { const c = document.getElementById('campo-indirizzo'); return { v: c.value, invito: !!document.querySelector('.campo__forse--civico'), descritto: (c.getAttribute('aria-describedby') || '').includes('civico') }; });
      controlla('scrivendo il numero l\'invito se ne va: «Via Roma, 12»', a.v === 'Via Roma, 12' && !a.invito && !a.descritto, JSON.stringify(a));
      controlla('nessun errore nella pagina', errori.length === 0, errori.join(' | '));
    }
    console.log('\nL2. Senza civico: «Continua» si ferma una volta, e la via resta senza la virgola (revisione del 2026-12-10)');
    for (const [formato, opzioni] of [['computer', COMPUTER], ['telefono', TELEFONO]]) {
      const { page, errori } = await nuovo(opzioni);
      await spedizionePronta(page, ACCESO);
      await scriviIndirizzo(page, 'Via Ro');
      await aspettaRiquadro(page);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.querySelector('[name="cap"]').value === '80014', null, { timeout: 4000 }).catch(() => {});
      // uscendo dal campo senza scrivere il numero: «Via Roma», senza la virgola
      await page.keyboard.press('Tab');
      let v = await valori(page);
      controlla(`${formato}: uscendo dal campo la via resta «Via Roma», senza la virgola in fondo`, v.indirizzo === 'Via Roma', JSON.stringify(v));
      await page.evaluate(() => document.activeElement?.blur?.());
      await avanti(page);
      await page.waitForTimeout(400);
      const a = await page.evaluate(() => {
        const c = document.getElementById('campo-indirizzo'), n = document.querySelector('.campo__forse--civico');
        const r = n?.getBoundingClientRect(), giu = document.querySelector('[data-fondo]').getBoundingClientRect().top;
        return { passo: [...document.querySelectorAll('[data-passo]')].find((x) => !x.hidden).dataset.passo, v: c.value, fine: c.selectionStart === c.value.length, fuoco: document.activeElement === c, invito: !!r && r.top >= 0 && r.bottom <= giu };
      });
      await foto(page, `civico-continua-${formato}`);
      controlla(`${formato}: il primo «Continua» si ferma: «Via Roma, » con il cursore in fondo, il fuoco nel campo, l'invito in vista`, a.passo === 'spedizione' && a.v === 'Via Roma, ' && a.fine && a.fuoco && a.invito, JSON.stringify(a));
      await page.evaluate(() => document.activeElement?.blur?.());
      await avanti(page);
      await page.waitForTimeout(300);
      const p = await passo(page);
      const riepilogo = await page.evaluate(() => document.querySelector('[data-riepilogo]')?.innerText || '');
      v = await valori(page);
      // nel riepilogo la via è seguita dal CAP («Via Roma, 80014 …»), mai da una virgola vuota
      const riga = (riepilogo.match(/Via Roma[^\n]*/) || [''])[0];
      controlla(`${formato}: il secondo «Continua» va avanti, con «Via Roma, 80014 …» (niente «Via Roma, ,») nel riepilogo`, p === 'pagamento' && v.indirizzo === 'Via Roma' && /^Via Roma, 80014 /.test(riga) && !/,\s*,/.test(riga), JSON.stringify({ p, v: v.indirizzo, riga }));
      controlla(`${formato}: nessun errore nella pagina`, errori.length === 0, errori.join(' | '));
    }
    {
      // con Invio nel campo (nessuna uscita dal campo) il secondo «Continua» toglie lo stesso la virgola
      const { page, errori } = await nuovo(COMPUTER);
      await spedizionePronta(page, ACCESO);
      await scriviIndirizzo(page, 'Via Ro');
      await aspettaRiquadro(page);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.querySelector('[name="cap"]').value === '80014', null, { timeout: 4000 }).catch(() => {});
      await page.evaluate(() => document.querySelector('form[data-configuratore]').requestSubmit());
      await page.waitForTimeout(300);
      let p = await passo(page);
      await page.evaluate(() => document.querySelector('form[data-configuratore]').requestSubmit());
      await page.waitForTimeout(300);
      const p2 = await passo(page);
      const v = await valori(page);
      controlla('senza uscire dal campo: il primo invio si ferma, il secondo va avanti con «Via Roma»', p === 'spedizione' && p2 === 'pagamento' && v.indirizzo === 'Via Roma', JSON.stringify({ p, p2, v }));
      controlla('nessun errore nella pagina', errori.length === 0, errori.join(' | '));
    }

    // ================================================================== M. Avviso morbido su CAP, città e provincia
    console.log('\nM. Avviso morbido su CAP, città e provincia (Italia), con i suggerimenti spenti e accesi');
    for (const [nome, base] of [['spenti', SPENTO], ['accesi', ACCESO]]) {
      for (const [cap, citta, prov, atteso] of [['80073', 'Milano', 'MI', /^Il CAP 80073 è di (Marina Grande di Capri|Capri)/], ['80014', 'Giugliano in Campania', 'NA', null], ['80121', 'Napoli', 'NA', null]]) {
        const { page, errori, finto } = await nuovo(COMPUTER);
        await spedizionePronta(page, base);
        controlla(`[${nome}] il file dei CAP non si scarica prima di toccare l'indirizzo`, finto.dati.length === 0, finto.dati.join());
        await page.fill('#campo-indirizzo', 'Via Roma 1');
        await page.fill('#campo-cap', cap);
        await page.fill('#campo-citta', citta);
        await page.fill('#campo-provincia', prov);
        await page.locator('#campo-provincia').blur();
        await page.waitForTimeout(400);
        const nota = await page.evaluate(() => {
          const n = document.querySelector('[data-avviso-cap]'), cap = document.getElementById('campo-cap');
          return { testo: n && !n.hidden ? n.textContent : '', descritto: (cap.getAttribute('aria-describedby') || '').includes('campo-cap-avviso'), invalido: cap.getAttribute('aria-invalid') === 'true' };
        });
        controlla(`[${nome}] il file dei CAP si scarica una volta, toccando l'indirizzo`, finto.dati.length === 1, finto.dati.join());
        if (atteso) {
          controlla(`[${nome}] ${cap} ${citta} ${prov}: avviso morbido «${nota.testo}», legato al CAP, senza segnare il campo come sbagliato`, atteso.test(nota.testo) && nota.descritto && !nota.invalido, JSON.stringify(nota));
          await avanti(page);
          await page.waitForTimeout(600);
          await foto(page, `cap-avviso-${nome}`);
          let a = await page.evaluate(() => ({ passo: [...document.querySelectorAll('[data-passo]')].find((x) => !x.hidden).dataset.passo, fuoco: document.activeElement?.id, visto: (() => { const r = document.querySelector('[data-avviso-cap]').getBoundingClientRect(); const giu = document.querySelector('[data-fondo]').getBoundingClientRect().top; return r.top >= 0 && r.bottom <= giu; })() }));
          controlla(`[${nome}] il primo «Continua» si ferma, con il fuoco sul CAP e l'avviso in vista`, a.passo === 'spedizione' && a.fuoco === 'campo-cap' && a.visto, JSON.stringify(a));
          await avanti(page);
          a = await passo(page);
          controlla(`[${nome}] il secondo «Continua» va avanti (è solo un avviso)`, a === 'pagamento', a);
        } else {
          controlla(`[${nome}] ${cap} ${citta} ${prov}: nessun avviso`, !nota.testo && !nota.descritto, JSON.stringify(nota));
          await avanti(page);
          const a = await passo(page);
          controlla(`[${nome}] «Continua» va subito al pagamento`, a === 'pagamento', a);
        }
        controlla(`[${nome}] nessun errore nella pagina`, errori.length === 0, errori.join(' | '));
      }
    }
    // correggendo, l'avviso si aggiorna da solo; con un altro Paese sparisce
    {
      const { page, errori } = await nuovo(COMPUTER);
      await spedizionePronta(page, SPENTO);
      await page.fill('#campo-indirizzo', 'Via Roma 1');
      await page.fill('#campo-cap', '80073');
      await page.fill('#campo-citta', 'Milano');
      await page.fill('#campo-provincia', 'MI');
      await page.locator('#campo-provincia').blur();
      await page.waitForTimeout(400);
      await page.fill('#campo-citta', 'Capri');
      await page.waitForTimeout(150);
      let t = await page.evaluate(() => { const n = document.querySelector('[data-avviso-cap]'); return n && !n.hidden ? n.textContent : ''; });
      controlla('scrivendo «Capri» la città torna, ma la provincia MI no: l\'avviso parla della provincia', /provincia di Milano/.test(t), t);
      await page.fill('#campo-provincia', 'NA');
      await page.waitForTimeout(150);
      t = await page.evaluate(() => { const n = document.querySelector('[data-avviso-cap]'); return n && !n.hidden ? n.textContent : ''; });
      controlla('con «NA» l\'avviso sparisce', !t, t);
      await page.fill('#campo-cap', '20121');
      await page.locator('#campo-cap').blur();
      await page.waitForTimeout(150);
      await page.selectOption('#campo-paese', 'DE');
      await page.waitForTimeout(150);
      t = await page.evaluate(() => { const n = document.querySelector('[data-avviso-cap]'); return n && !n.hidden ? n.textContent : ''; });
      controlla('passando alla Germania l\'avviso italiano sparisce', !t, t);
      controlla('nessun errore nella pagina', errori.length === 0, errori.join(' | '));
    }

    // ================================================================== N. Zona dove non si spedisce: niente totale
    console.log('\nN. Zona dove non si spedisce: «Qui non spediamo» al posto del totale');
    for (const [formato, opzioni] of [['computer', COMPUTER], ['telefono', TELEFONO], ['telefono 375', { ...TELEFONO, viewport: { width: 375, height: 667 } }]]) {
      const { page, errori } = await nuovo(opzioni);
      await spedizionePronta(page, SPENTO);
      const fondo = () => page.evaluate(() => {
        const vis = (s) => { const x = document.querySelector(s); return !!x && x.getClientRects().length > 0 && getComputedStyle(x).display !== 'none' && !x.hidden; };
        // (la barra in fondo resta su una riga: «Continua» accanto al conto, non sotto)
        const conto = document.querySelector('.conto').getBoundingClientRect(), tasto = document.querySelector('[data-avanti]').getBoundingClientRect();
        const riga = tasto.top < conto.bottom && tasto.bottom > conto.top;
        return { fuori: vis('[data-conto-fuori]'), testo: document.querySelector('[data-conto-fuori]').textContent, totale: vis('.conto__totale'), errore: document.getElementById('campo-cap-errore').textContent, largo: document.documentElement.scrollWidth <= innerWidth, riga };
      });
      let a = await fondo();
      controlla(`${formato}: prima del CAP il totale c'è`, a.totale && !a.fuori, JSON.stringify(a));
      await page.fill('#campo-cap', '23041');
      await page.waitForTimeout(150);
      a = await fondo();
      controlla(`${formato}: CAP 23041 (Livigno): in fondo «${a.testo}» al posto del totale, e sotto il CAP «${a.errore}»`, a.fuori && !a.totale && a.testo === 'Qui non spediamo' && !!a.errore && a.largo, JSON.stringify(a));
      controlla(`${formato}: la barra in fondo resta su una riga, con «Continua» accanto`, a.riga, JSON.stringify(a));
      await foto(page, `zona-esclusa-${formato}`);
      await page.fill('#campo-cap', '47890');
      await page.waitForTimeout(150);
      a = await fondo();
      controlla(`${formato}: CAP 47890 (San Marino): ancora niente totale`, a.fuori && !a.totale, JSON.stringify(a));
      await page.fill('#campo-cap', '80014');
      await page.waitForTimeout(150);
      a = await fondo();
      controlla(`${formato}: CAP 80014: il totale torna`, a.totale && !a.fuori, JSON.stringify(a));
      // tornando ai passi di prima, dove il CAP non si vede: il totale delle sole camicie (revisione del 2026-12-10)
      await page.fill('#campo-cap', '23041');
      await page.waitForTimeout(150);
      await page.click('[data-indietro]');
      await page.waitForTimeout(300);
      const prima = await page.evaluate(() => {
        const vis = (s) => { const x = document.querySelector(s); return !!x && x.getClientRects().length > 0 && getComputedStyle(x).display !== 'none' && !x.hidden; };
        return { passo: [...document.querySelectorAll('[data-passo]')].find((x) => !x.hidden).dataset.passo, fuori: vis('[data-conto-fuori]'), totale: vis('.conto__totale'), cifra: document.querySelector('[data-conto-totale]').textContent, camicia: document.querySelector('[data-conto-camicia]').textContent };
      });
      controlla(`${formato}: CAP 23041 e un passo indietro (${prima.passo}): il totale delle camicie (${prima.cifra}), niente «Qui non spediamo»`, prima.passo === 'dati' && prima.totale && !prima.fuori && prima.cifra === prima.camicia, JSON.stringify(prima));
      await avanti(page);
      a = await fondo();
      controlla(`${formato}: di nuovo in Spedizione: «Qui non spediamo»`, a.fuori && !a.totale, JSON.stringify(a));
      await page.locator('label:has(> input[name="spedizione"][value="ritiro"])').first().click();
      await page.waitForTimeout(150);
      a = await fondo();
      controlla(`${formato}: con il ritiro in laboratorio il CAP non conta: il totale c'è`, a.totale && !a.fuori, JSON.stringify(a));
      controlla(`${formato}: nessun errore nella pagina`, errori.length === 0, errori.join(' | '));
    }


    // ================================================================== P. Il dettaglio in ritardo e il cliente che va avanti
    console.log('\nP. Il dettaglio arriva tardi: non scrive sopra ciò che il cliente ha scritto, non gli ruba il cursore, «Continua» lo aspetta');
    {
      const { page, errori, finto } = await nuovo(COMPUTER);
      await spedizionePronta(page, ACCESO);
      finto.ritardoDett = 2500;
      await scriviIndirizzo(page, 'Via Tol');
      await aspettaRiquadro(page);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      // il cliente non aspetta: Tab, CAP, Tab, città
      await page.keyboard.press('Tab');
      await page.keyboard.type('80100', { delay: 35 });
      await page.keyboard.press('Tab');
      await page.keyboard.type('Napoli', { delay: 35 });
      await page.waitForFunction(() => document.querySelector('[name="indirizzo"]').value === 'Via Toledo, 256', null, { timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(200);
      let v = await valori(page);
      let fuoco = await page.evaluate(() => document.activeElement?.id);
      controlla('arrivato il dettaglio: la via si riempie, il CAP scritto dal cliente (80100) resta, la provincia (non scritta) si riempie', v.indirizzo === 'Via Toledo, 256' && v.cap === '80100' && v.citta === 'Napoli' && v.provincia === 'NA', JSON.stringify(v));
      controlla('il cursore resta nella città, dove il cliente sta scrivendo', fuoco === 'campo-citta', fuoco);
      await page.keyboard.type(' Centro', { delay: 20 });
      v = await valori(page);
      controlla('e quello che scrive dopo finisce nella città, non nella via', v.citta === 'Napoli Centro' && v.indirizzo === 'Via Toledo, 256', JSON.stringify(v));
      controlla('nessun errore nella pagina', errori.length === 0, errori.join(' | '));
    }
    for (const [formato, opzioni] of [['telefono', TELEFONO], ['computer', COMPUTER]]) {
      // la scelta e subito «Continua»: niente rosso su CAP, città e provincia che stanno per arrivare; poi si va avanti
      const { page, errori, finto } = await nuovo(opzioni);
      await spedizionePronta(page, ACCESO);
      finto.ritardoDett = 1500;
      await scriviIndirizzo(page, 'Via Tol');
      await aspettaRiquadro(page);
      await page.waitForTimeout(300);
      const r = await page.locator('[data-suggerimenti-box] [role="option"]').nth(0).boundingBox();
      if (formato === 'telefono') await page.touchscreen.tap(r.x + 30, r.y + r.height / 2); else await page.mouse.click(r.x + 30, r.y + r.height / 2);
      await page.waitForTimeout(80);
      const t = await page.locator('[data-avanti]').boundingBox();
      if (formato === 'telefono') await page.touchscreen.tap(t.x + t.width / 2, t.y + t.height / 2); else await page.mouse.click(t.x + t.width / 2, t.y + t.height / 2);
      await page.waitForTimeout(80);
      if (formato === 'telefono') await page.touchscreen.tap(t.x + t.width / 2, t.y + t.height / 2); else await page.mouse.click(t.x + t.width / 2, t.y + t.height / 2);
      await page.waitForTimeout(600);
      const durante = await page.evaluate(() => ({
        passo: [...document.querySelectorAll('[data-passo]')].find((x) => !x.hidden).dataset.passo,
        rossi: ['cap', 'citta', 'provincia'].filter((n) => document.getElementById(`campo-${n}`).getAttribute('aria-invalid') === 'true' || (document.getElementById(`campo-${n}-errore`)?.textContent || '').trim()),
        rotella: !document.querySelector('.suggerimenti__attesa').hidden,
      }));
      controlla(`${formato}: scelta la voce e subito «Continua» (due volte): mentre arriva l'indirizzo nessun campo in rosso, la rotella in vista`, durante.passo === 'spedizione' && !durante.rossi.length && durante.rotella, JSON.stringify(durante));
      await page.waitForFunction(() => [...document.querySelectorAll('[data-passo]')].find((x) => !x.hidden)?.dataset.passo === 'pagamento', null, { timeout: 5000 }).catch(() => {});
      const dopo = await passo(page);
      const v = await valori(page);
      controlla(`${formato}: arrivato l'indirizzo, «Continua» va al Pagamento da solo (una volta)`, dopo === 'pagamento' && v.cap === '80134', JSON.stringify({ dopo, v }));
      controlla(`${formato}: nessun errore nella pagina`, errori.length === 0, errori.join(' | '));
    }

    // ================================================================== Q. L'elenco nello schermo libero
    console.log('\nQ. L\'elenco sta tutto nello schermo libero: iPhone SE con la tastiera, voci lunghe sul computer');
    function tastieraFintaQ() {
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
    const misuraElenco = (page) => page.evaluate(() => {
      const box = document.querySelector('[data-suggerimenti-box]'), lista = box.querySelector('ul');
      const b = box.getBoundingClientRect(), campo = document.getElementById('campo-indirizzo').getBoundingClientRect();
      const vv = window.visualViewport, giu = Math.min(vv.offsetTop + vv.height, document.querySelector('[data-fondo]').getBoundingClientRect().top);
      const su = Math.max(document.querySelector('[data-testata]')?.getBoundingClientRect().bottom || 0, document.querySelector('[data-promo-barra]')?.getBoundingClientRect().bottom || 0, 0);
      const logo = box.querySelector('.suggerimenti__marchio img').getBoundingClientRect();
      const voci = [...lista.querySelectorAll('[role="option"]')];
      const prima = voci[0].getBoundingClientRect(), l = lista.getBoundingClientRect();
      return {
        box: [Math.round(b.top), Math.round(b.bottom)], su: Math.round(su), giu: Math.round(giu), campo: [Math.round(campo.top), Math.round(campo.bottom)],
        logo: [Math.round(logo.top), Math.round(logo.bottom)], scorre: lista.scrollHeight > lista.clientHeight + 1, lenis: lista.hasAttribute('data-lenis-prevent'), boxLenis: box.hasAttribute('data-lenis-prevent'),
        visibile: Math.round(l.height), primaDentro: prima.top >= l.top - 1 && prima.top >= su - 1, voci: voci.length, sopra: box.classList.contains('suggerimenti--sopra'),
      };
    });
    for (const [nome, dove] of [['campo in basso, appena sopra la tastiera', 'basso'], ['campo in alto', 'alto']]) {
      const { page, errori } = await nuovo({ ...TELEFONO, viewport: { width: 375, height: 548 } }, { init: [tastieraFintaQ] });
      await spedizionePronta(page, ACCESO);
      await page.locator('#campo-indirizzo').scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      // il campo dove serve: in basso (y ≈ 230, sopra la tastiera di 260) o in alto (y ≈ 110)
      const y0 = (await page.locator('#campo-indirizzo').boundingBox()).y;
      await page.evaluate((d) => scrollBy(0, d), y0 - (dove === 'basso' ? 230 : 110));
      await page.waitForTimeout(300);
      const c = await page.locator('#campo-indirizzo').boundingBox();
      await page.touchscreen.tap(c.x + 30, c.y + c.height / 2);
      await page.evaluate(() => window.__tastiera(innerHeight - 260));
      await page.keyboard.type('Via Lung', { delay: 35 });
      await aspettaRiquadro(page);
      await page.waitForTimeout(1200);
      const m = await misuraElenco(page);
      await foto(page, `elenco-375x548-${dove}`);
      controlla(`375 × 548, tastiera di 260, ${nome}: riquadro e logo fra la testata (${m.su}) e la tastiera (${m.giu}), il campo in vista`, m.box[0] >= m.su - 1 && m.box[1] <= m.giu + 1 && m.logo[1] <= m.giu + 1 && m.campo[0] >= m.su - 1 && m.campo[1] <= m.giu + 1, JSON.stringify(m));
      controlla(`${nome}: le cinque voci non ci stanno, l'elenco scorre (con data-lenis-prevent solo su di lui), almeno due voci in vista, la prima raggiungibile`, m.voci === 5 && m.scorre && m.lenis && !m.boxLenis && m.visibile >= 88 && m.primaDentro, JSON.stringify(m));
      // le frecce scorrono l'elenco fino all'ultima voce, senza spostare la pagina
      const y1 = await page.evaluate(() => scrollY);
      for (let k = 0; k < 5; k++) await page.keyboard.press('ArrowDown');
      const ultima = await page.evaluate(() => {
        const l = document.querySelector('[data-suggerimenti-box] ul').getBoundingClientRect(), li = document.querySelector('[data-suggerimenti-box] [aria-selected="true"]').getBoundingClientRect();
        return { dentro: li.top >= l.top - 1 && li.bottom <= l.bottom + 1, y: scrollY };
      });
      controlla(`${nome}: con le frecce l'ultima voce scelta è in vista nell'elenco, la pagina non si muove`, ultima.dentro && Math.abs(ultima.y - y1) < 2, JSON.stringify({ ultima, y1 }));
      controlla(`${nome}: niente che esce di lato`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      controlla(`${nome}: nessun errore nella pagina`, errori.length === 0, errori.join(' | '));
    }
    {
      // il computer basso con voci lunghe (tre righe): il riquadro dentro lo schermo, le voci raggiungibili
      const { page, errori } = await nuovo({ viewport: { width: 1366, height: 625 } });
      await spedizionePronta(page, ACCESO);
      await page.locator('#campo-indirizzo').scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await scriviIndirizzo(page, 'Via Lung');
      await aspettaRiquadro(page);
      await page.waitForTimeout(1200);
      const m = await misuraElenco(page);
      await foto(page, 'elenco-1366x625-lunghe');
      controlla(`1366 × 625, voci lunghe: riquadro e logo fra la testata (${m.su}) e il fondo (${m.giu}), la prima voce raggiungibile`, m.box[0] >= m.su - 1 && m.box[1] <= m.giu + 1 && m.logo[1] <= m.giu + 1 && m.primaDentro && (!m.scorre || m.lenis), JSON.stringify(m));
      controlla('nessun errore nella pagina', errori.length === 0, errori.join(' | '));
    }

    // ================================================================== R. Rotella e dito sopra l'elenco
    console.log('\nR. La rotella e il dito sopra l\'elenco: scorrono la pagina se l\'elenco non scorre, l\'elenco se scorre');
    {
      const { page, errori } = await nuovo({ ...COMPUTER, reducedMotion: 'no-preference' });
      await spedizionePronta(page, ACCESO);
      await page.locator('#campo-indirizzo').scrollIntoViewIfNeeded();
      await page.evaluate(() => scrollBy(0, -200));
      await page.waitForTimeout(500);
      await scriviIndirizzo(page, 'Via Tol');
      await aspettaRiquadro(page);
      await page.waitForTimeout(1200);
      const r = await page.locator('[data-suggerimenti-box] [role="option"]').nth(1).boundingBox();
      await page.mouse.move(r.x + 40, r.y + r.height / 2);
      const y0 = await page.evaluate(() => scrollY);
      await page.mouse.wheel(0, 200);
      await page.waitForTimeout(1200);
      const y1 = await page.evaluate(() => scrollY);
      controlla(`computer, elenco che non scorre: la rotella sopra l'elenco scorre la pagina (${Math.round(y1 - y0)} px)`, y1 - y0 > 40, `${y0} → ${y1}`);
      controlla('nessun errore nella pagina', errori.length === 0, errori.join(' | '));
    }
    {
      const { page, errori, finto } = await nuovo({ ...TELEFONO, reducedMotion: 'no-preference' });
      await spedizionePronta(page, ACCESO);
      const cdp = await page.context().newCDPSession(page);
      const striscia = async (x, y, verso) => {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        for (let k = 1; k <= 10; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + (verso * k) / 10 }] }); await pausa(16); }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      };
      await page.locator('#campo-indirizzo').scrollIntoViewIfNeeded();
      await page.waitForTimeout(400);
      const c = await page.locator('#campo-indirizzo').boundingBox();
      await page.touchscreen.tap(c.x + 30, c.y + c.height / 2);
      await page.keyboard.type('Via Tol', { delay: 35 });
      await aspettaRiquadro(page);
      await page.waitForTimeout(1200);
      const r = await page.locator('[data-suggerimenti-box] [role="option"]').nth(1).boundingBox();
      const y0 = await page.evaluate(() => scrollY);
      await striscia(r.x + 40, r.y + r.height / 2, -140);
      await page.waitForTimeout(1200);
      const y1 = await page.evaluate(() => scrollY);
      controlla(`telefono: una strisciata del dito che parte da una voce scorre la pagina (${Math.round(y1 - y0)} px) e non sceglie niente`, y1 - y0 > 40 && dettagli(finto).length === 0, `${y0} → ${y1}, dettagli ${dettagli(finto).length}`);
      controlla('nessun errore nella pagina', errori.length === 0, errori.join(' | '));
    }

    // ================================================================== O. Giro completo fino al Pagamento
    console.log('\nO. Giro completo del configuratore fino al Pagamento, con i suggerimenti spenti e accesi');
    for (const [nome, base] of [['spenti', SPENTO], ['accesi', ACCESO]]) {
      for (const [formato, opzioni] of [['computer', COMPUTER], ['telefono', TELEFONO]]) {
        const { page, errori, finto } = await nuovo(opzioni);
        let ordine = null;
        await page.route('**/api/ordine', async (route) => {
          try { ordine = JSON.parse(route.request().postData() || 'null'); } catch { ordine = 'illeggibile'; }
          await route.fulfill({ status: 503, json: { errore: 'prova' } });
        });
        await page.goto(base + PAGINA + '?senza-passi', { waitUntil: 'networkidle' });
        // camicia: un tessuto
        await page.click('#campo-tessuto');
        await page.waitForSelector('#finestra-tessuti[open]');
        await page.waitForTimeout(400);
        await page.locator('#finestra-tessuti .campione:not([hidden])').nth(3).click();
        await page.click('#finestra-tessuti [data-conferma]');
        await page.waitForTimeout(150);
        await page.evaluate(() => document.activeElement?.blur?.());
        await avanti(page);
        let p = await passo(page);
        controlla(`[${nome}, ${formato}] passo Misure`, p === 'misure', p);
        for (const [n, x] of Object.entries(MISURE)) await page.fill(`#campo-${n}`, x);
        await page.evaluate(() => document.activeElement?.blur?.());
        await avanti(page);
        p = await passo(page);
        controlla(`[${nome}, ${formato}] passo Dati`, p === 'dati', p);
        await page.fill('#campo-nome', 'Mario Rossi');
        await page.fill('#campo-telefono', '333 854 8712');
        await page.fill('#campo-email', 'mario.rossi@gmail.com');
        await avanti(page);
        p = await passo(page);
        controlla(`[${nome}, ${formato}] passo Spedizione`, p === 'spedizione', p);
        await page.locator('label:has(> input[name="spedizione"][value="sette"])').first().click();
        if (nome === 'accesi') {
          await scriviIndirizzo(page, 'Via Tol');
          const visto = await aspettaRiquadro(page);
          await page.waitForTimeout(300);
          if (formato === 'telefono') {
            const r = await page.locator('[data-suggerimenti-box] [role="option"]').nth(0).boundingBox();
            await page.touchscreen.tap(r.x + 30, r.y + r.height / 2);
          } else await page.locator('[data-suggerimenti-box] [role="option"]').nth(0).click();
          await page.waitForFunction(() => document.querySelector('[name="cap"]').value === '80134', null, { timeout: 4000 }).catch(() => {});
          controlla(`[${nome}, ${formato}] scelto «Via Toledo, 256» dai suggerimenti`, visto && (await valori(page)).cap === '80134', JSON.stringify(await valori(page)));
        } else {
          await page.fill('#campo-indirizzo', 'Via Toledo, 256');
          await page.fill('#campo-cap', '80134');
          await page.fill('#campo-citta', 'Napoli');
          await page.fill('#campo-provincia', 'NA');
        }
        await page.evaluate(() => document.activeElement?.blur?.());
        await avanti(page);
        p = await passo(page);
        const riepilogo = await page.evaluate(() => document.querySelector('[data-riepilogo]')?.innerText || '');
        controlla(`[${nome}, ${formato}] passo Pagamento, con l'indirizzo nel riepilogo`, p === 'pagamento' && /Via Toledo, 256/.test(riepilogo) && /80134 Napoli/.test(riepilogo), JSON.stringify({ p, riepilogo: riepilogo.slice(0, 200) }));
        await page.locator('.configura__consenso label').click({ position: { x: 10, y: 10 } });
        await page.click('[data-avanti]');
        for (let k = 0; k < 60 && ordine === null; k++) await pausa(250);
        const testo = JSON.stringify(ordine || {});
        const chiavi = new Set();
        (function giro(x) { if (x && typeof x === 'object') for (const [k, y] of Object.entries(x)) { chiavi.add(k); giro(y); } })(ordine);
        const vietate = ['sessione', 'suggerimenti', 'placeId', 'place_id', 'id_luogo', 'luogo', 'location', 'lat', 'lng', 'latitudine', 'longitudine', 'google'].filter((k) => chiavi.has(k));
        const sessioni = finto.richieste.map((r) => r.corpo?.sessione).filter(Boolean);
        controlla(`[${nome}, ${formato}] l'ordine porta l'indirizzo scritto nei campi, e niente di Google (id del luogo, sessione, suggerimenti, coordinate)`, !!ordine && /Via Toledo, 256/.test(testo) && /80134/.test(testo) && !/ChIJ/.test(testo) && !vietate.length && !sessioni.some((x) => testo.includes(x)), JSON.stringify({ vietate, chiavi: [...chiavi].slice(0, 60).join() }));
        const veri = errori.filter((e) => !/503|Failed to load resource/.test(e));
        controlla(`[${nome}, ${formato}] nessun errore nella pagina`, veri.length === 0, veri.join(' | '));
        controlla(`[${nome}, ${formato}] richieste a /api/indirizzo: ${finto.richieste.length}`, nome === 'spenti' ? finto.richieste.length === 0 : finto.richieste.length >= 2);
      }
    }
  } catch (e) {
    controlla('la prova è arrivata in fondo', false, e.stack || String(e));
  } finally {
    for (const c of aperti) await c.close().catch(() => {});
    await browser.close();
    console.log(`\n${passati} passati, ${falliti.length} falliti`);
    if (falliti.length) { console.log(falliti.map((f) => ' - ' + f).join('\n')); process.exitCode = 1; }
  }
})();
