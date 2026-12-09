// Prova le schermate «Camicia su misura» e «Promo e barra» del backoffice sul banco (tools/gestione-banco.mjs), con
// clic, tocchi e scrittura veri, su computer (1366×800) e iPhone 14: prezzi (casella vuota, numeri assurdi, conferma
// con prima e dopo, doppio clic su Salva), personalizzazioni e colli, tessuti (ricerca, filtro, accendere e spegnere
// uno o tutti quelli del filtro), promo e barra. Dopo ogni salvataggio guarda il sito pubblico: la pagina del
// configuratore, la pagina iniziale, e il Worker (/api/ordine, /api/codice) seguono. Alla fine rimette tutto com'era.
// Dalla revisione d'uso del 2026-12-09: prezzi con la tastiera delle cifre («Euro interi.»), «Niente da salvare», i
// tessuti senza il codice del sito accanto al nome (solo dove due nomi sono uguali) e, nel backoffice, il nome della
// cartella colori dall'archivio riservato, che si vede e si cerca (nel banco solo nomi inventati, poi tolti).
//
//   BANCO=/tmp/endero-banco-c node tools/gestione-banco.mjs 8793 --nuovo      (in un altro terminale)
//   BANCO=/tmp/endero-banco-c node tools/prova-gestione-configuratore.js http://127.0.0.1:8793
const { chromium, devices } = require('playwright');
const { readFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { execFileSync } = require('node:child_process');

const BASE = (process.argv[2] || 'http://127.0.0.1:8793').replace(/\/$/, '');
const CARTELLA = process.env.BANCO || join(tmpdir(), 'endero-banco');
const RADICE = join(__dirname, '..');
const EMAIL = 'prova@esempio.it';
let passati = 0, falliti = 0;
function controlla(nome, ok, dettaglio = '') {
  if (ok) { passati++; console.log(`  ok  ${nome}`); } else { falliti++; console.log(`  NO  ${nome}${dettaglio ? `\n      ${dettaglio}` : ''}`); }
}
const attendi = (ms) => new Promise((f) => setTimeout(f, ms));
const leggiCodice = () => { try { return readFileSync(join(CARTELLA, 'codice.txt'), 'utf8').trim().split(' ')[1]; } catch { return ''; } };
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
async function entra(page) {
  await page.goto(`${BASE}/gestione/`, { waitUntil: 'networkidle' });
  await page.fill('#accesso-email', EMAIL);
  const prima = leggiCodice();
  await page.click('button[type=submit]');
  await page.waitForSelector('#accesso-codice', { state: 'visible' });
  await page.fill('#accesso-codice', await codice(prima));
  await page.waitForSelector('.g-guscio', { timeout: 8000 });
}

// ------------------------------------------------------------------ il sito pubblico e le API

/** Un'API del backoffice chiamata dalla pagina (il cookie è Secure: su http lo manda solo il browser, per 127.0.0.1). */
const apiG = (page, percorso, metodo = 'GET', corpo) => page.evaluate(async ([p, m, c]) => {
  const r = await fetch(`/gestione/api/${p}`, { method: m, credentials: 'same-origin', headers: { 'X-Gestione': '1', ...(c ? { 'Content-Type': 'application/json' } : {}) }, body: c ? JSON.stringify(c) : undefined });
  return r.json().catch(() => ({}));
}, [percorso, metodo, corpo || null]);
const pagina = async (page, percorso) => (await page.request.get(`${BASE}${percorso}`, { headers: { 'Cache-Control': 'no-cache' } })).text();
/** Una pagina del sito quando dice ciò che si aspetta: il Worker guarda la versione al più ogni tre secondi (worker/pagine.mjs). */
async function paginaCon(page, percorso, prova) {
  let html = '';
  for (let i = 0; i < 16; i++) {
    html = await pagina(page, percorso);
    if (prova(html)) return { ok: true, html };
    await attendi(500);
  }
  return { ok: false, html };
}
const impostazioniDi = (html) => { const m = html.match(/<script type="application\/json" id="impostazioni-configuratore">([\s\S]*?)<\/script>/); return m ? JSON.parse(m[1]) : null; };
const ORDINE = {
  quantita: '1', tessuto: 't0101', collo: 'italiano', taschino: 'no', asola: 'no', bottone: 'tinta', filato_bottone: '', iniziali: 'no',
  interno_collo: 'standard', interno_polso: 'standard', polsino: 'standard', fintone: 'standard',
  giro_collo: '41', spalla: '47', spallina: '16,5', torace: '56', pancia: '51', bacino: '54', lunghezza_manica: '61',
  braccio: '19,25', avambraccio: '15,5', polso: '11', lunghezza_davanti: '69', lunghezza_dietro: '80,5',
  nome: 'Mario Prova', telefono: '333 000 0001', email: 'mario@esempio.it', spedizione: 'ritiro', privacy: 'si',
};
async function ordine(page, dati) {
  const r = await page.request.post(`${BASE}/api/ordine`, { headers: { Origin: BASE, Accept: 'application/json', 'Content-Type': 'application/json' }, data: JSON.stringify({ ...ORDINE, ...dati }) });
  return { stato: r.status(), x: await r.json().catch(() => ({})) };
}
async function provaCodice(page) {
  const r = await page.request.post(`${BASE}/api/codice`, { headers: { Origin: BASE, 'Content-Type': 'application/json' }, data: JSON.stringify({ codice: 'CAMICIA90', email: 'codice@esempio.it' }) });
  return r.json().catch(() => ({}));
}

// ------------------------------------------------------------------ gesti

/** Tocca (telefono) o clicca (computer). */
const premi = (loc, telefono) => (telefono ? loc.tap() : loc.click());
/** La frase d'errore sotto la casella con questa etichetta. */
const erroreDi = (page, etichetta) => page.evaluate((e) => {
  const l = [...document.querySelectorAll('.g-campo__etichetta')].find((x) => x.textContent.trim().startsWith(e));
  const i = l && document.getElementById(l.htmlFor);
  const err = i && document.getElementById(i.getAttribute('aria-describedby'));
  return err && !err.hidden ? err.textContent : '';
}, etichetta);
const casella = (page, etichetta) => page.getByLabel(etichetta, { exact: false }).first();
const campoDi = (page, etichetta) => page.locator('.g-campo').filter({ has: page.locator('.g-campo__etichetta', { hasText: etichetta }) }).first();
async function scrivi(page, etichetta, valore, telefono) {
  const c = casella(page, etichetta);
  await premi(c, telefono);
  await c.fill('');
  await c.pressSequentially(String(valore), { delay: 10 });
}
const salva = (page) => page.locator('.g-schermata .g-modulo button[type=submit]');
const finestra = (page) => page.locator('dialog.g-finestra[open]');
/** Aspetta un avviso con questa frase (gli avvisi di prima restano in vista ancora un paio di secondi). */
async function avviso(page, frase) {
  await page.waitForFunction((src) => [...document.querySelectorAll('.g-avviso:not(.g-avviso--via)')].some((a) => new RegExp(src).test(a.textContent)), frase.source, { timeout: 6000 }).catch(() => {});
  return (await page.$$eval('.g-avviso:not(.g-avviso--via)', (a) => a.map((x) => x.textContent))).join(' | ');
}
const senzaStriscia = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
/** Scrive (con `valore`) o toglie la voce riservato/tessuti nell'archivio riservato locale del banco: solo nomi inventati. */
function riservatoBanco(valore) {
  execFileSync('npx', ['wrangler', 'kv', 'key', valore ? 'put' : 'delete', 'riservato/tessuti', ...(valore ? [JSON.stringify(valore)] : []),
    '--binding', 'RISERVATO', '--local', '--persist-to', CARTELLA, '--config', join(RADICE, '.wrangler-banco.toml')], { cwd: RADICE, stdio: 'pipe' });
}

// ------------------------------------------------------------------ la prova

(async () => {
  const browser = await chromium.launch();
  for (const [formato, opzioni] of [['computer', { viewport: { width: 1366, height: 800 } }], ['telefono', { ...devices['iPhone 14'] }]]) {
    const tel = formato === 'telefono';
    console.log(`\n${formato}`);
    const contesto = await browser.newContext(opzioni);
    contesto.setDefaultTimeout(8000);
    const page = await contesto.newPage();
    const errori = [];
    page.on('pageerror', (e) => errori.push(String(e)));
    // (422 attesi: i numeri sbagliati li rifiuta il Worker)
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errori.push(m.text()); });
    // (attesi: 422 dalle API del backoffice per i numeri sbagliati, 401 da accesso/io prima di entrare)
    page.on('response', (r) => { if (r.status() >= 400 && !(r.status() === 422 && /\/gestione\/api\//.test(r.url())) && !(r.status() === 401 && /\/accesso\/io$/.test(r.url()))) errori.push(`${r.status()} ${r.url()}`); });

    if (!tel) {
      // database vuoto: il sito è quello del build
      const html = await pagina(page, '/camicie-su-misura/configuratore/');
      if (impostazioniDi(html)) console.log('  (il banco non è nuovo: salto i controlli del database vuoto; per farli, --nuovo)');
      else {
        controlla('database vuoto: la pagina del configuratore è quella del build, senza impostazioni', html === readFileSync(join(RADICE, 'dist/camicie-su-misura/configuratore/index.html'), 'utf8'));
        const o = await ordine(page, {});
        controlla('database vuoto: una camicia costa 80 €', o.x.ok && o.x.totale === 8000, JSON.stringify(o.x));
      }
    }
    await entra(page);

    // ---------------------------------------------------------------- prezzi
    await page.goto(`${BASE}/gestione/#/configuratore`);
    await page.waitForSelector('.g-schermata .g-modulo');
    controlla('«Camicia su misura»: titolo e quattro schede', (await page.textContent('.g-titolo')) === 'Camicia su misura' && (await page.$$('.g-schermata .g-filtro')).length === 4);
    controlla('prezzi: 17 caselle, la partenza dice 80', (await page.$$('.g-schermata .g-modulo input')).length === 17 && (await casella(page, 'Prezzo di partenza').inputValue()) === '80');
    controlla('prezzi: nessuna striscia di lato', await senzaStriscia(page));
    const tastiere = await page.$$eval('.g-schermata .g-modulo input', (i) => i.map((x) => x.getAttribute('inputmode')));
    controlla('prezzi: tutte le caselle con la tastiera delle cifre (niente virgola)', tastiere.length === 17 && tastiere.every((t) => t === 'numeric'), tastiere.join(','));
    controlla('prezzi: sotto il primo prezzo «Euro interi.»', (await campoDi(page, 'Prezzo di partenza').locator('.g-campo__aiuto').textContent()) === 'Euro interi.');
    await page.screenshot({ path: join(CARTELLA, `configuratore-prezzi-${formato}.png`), fullPage: true });

    // casella vuota
    await scrivi(page, 'Prezzo di partenza', '', tel);
    await premi(salva(page), tel);
    await page.waitForTimeout(300);
    controlla('casella vuota: «Da riempire.» sotto, nessuna finestra', /Da riempire/.test(await erroreDi(page, 'Prezzo di partenza')) && !(await finestra(page).count()));
    // numeri assurdi: li rifiuta il Worker, la frase va sotto la casella
    for (const [etichetta, valore, frase] of [
      ['Prezzo di partenza', '99999', /troppo alto/], ['Prezzo di partenza', 'ottanta', /Scrivi un numero/], ['Prezzo di partenza', '85,50', /euro interi/],
      ['Prezzo di partenza', '130', null], ['Sconto 1: quanto', '95', /tra 0 e 90/], ['Camicie al massimo', '0', /tra 1 e 9999/],
    ]) {
      await scrivi(page, etichetta, valore, tel);
      await premi(salva(page), tel);
      await page.waitForTimeout(500);
      if (frase) controlla(`${etichetta} «${valore}»: ${await erroreDi(page, etichetta)}`, frase.test(await erroreDi(page, etichetta)) && !(await finestra(page).count()));
      else controlla(`partenza 130 € sopra i 100 di «Con 1 o 2»: ${await erroreDi(page, 'Con 1 o 2')}`, /meno del prezzo sopra/.test(await erroreDi(page, 'Con 1 o 2')) && !(await finestra(page).count()));
      await scrivi(page, etichetta, { 'Prezzo di partenza': '80', 'Sconto 1: quanto': '10', 'Camicie al massimo': '100' }[etichetta], tel);
    }
    let api = await apiG(page, 'configuratore/prezzi');
    controlla('… e niente è stato salvato', api.valori.base === 8000 && api.valori.sconto_0 === 10 && api.valori.massimo_pezzi === 100, JSON.stringify(api.valori));
    // niente cambiato
    await premi(salva(page), tel);
    controlla('Salva senza cambi: «Niente da salvare: è tutto com\'era.»', /Niente da salvare: è tutto com'era\./.test(await avviso(page, /Niente da salvare/)) && !(await finestra(page).count()));

    const nuovo = tel ? '88' : '85';
    await scrivi(page, 'Prezzo di partenza', nuovo, tel);
    await premi(salva(page), tel);
    await finestra(page).waitFor();
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(CARTELLA, `configuratore-conferma-${formato}.png`) });
    const cambi = await finestra(page).locator('.gc-cambi__elenco li').allTextContents();
    controlla('alla conferma nessun errore vecchio sotto le caselle', !(await page.$$eval('.g-schermata .g-campo__errore', (e) => e.filter((x) => !x.hidden).length)));
    controlla(`conferma con prima e dopo: «${cambi.join(' | ')}»`, cambi.length === 1 && cambi[0] === `Prezzo di partenza: 80 € → ${nuovo} €`);
    await premi(finestra(page).getByRole('button', { name: 'Annulla' }), tel);
    await page.waitForTimeout(300);
    api = await apiG(page, 'configuratore/prezzi');
    controlla('«Annulla»: niente salvato, la casella resta scritta', api.valori.base === 8000 && (await casella(page, 'Prezzo di partenza').inputValue()) === nuovo);

    if (!tel) {
      // doppio clic su Salva: una finestra sola, un salvataggio solo
      await salva(page).dblclick();
      await page.waitForTimeout(500);
      controlla('doppio clic su Salva: una finestra sola', (await finestra(page).count()) === 1);
      await finestra(page).getByRole('button', { name: 'Salva' }).dblclick().catch(() => {});
      await page.waitForTimeout(800);
      const reg = await apiG(page, 'registro?cosa=configuratore');
      const righe = (reg.voci || []).filter((v) => /Prezzo di partenza: 80 € → 85 €/.test(v.frase));
      controlla('… e una riga sola nel registro: «Prezzo di partenza: 80 € → 85 €»', righe.length === 1, JSON.stringify((reg.voci || []).map((v) => v.frase)));
    } else {
      await premi(salva(page), tel);
      await finestra(page).waitFor();
      await premi(finestra(page).getByRole('button', { name: 'Salva' }), tel);
    }
    controlla('«Salvato»', /Salvato/.test(await avviso(page, /Salvato/)));
    const euroNuovo = Number(nuovo);
    api = await apiG(page, 'configuratore/prezzi');
    controlla(`salvato: partenza ${nuovo} €`, api.valori.base === euroNuovo * 100);

    // il sito pubblico segue
    controlla('la pagina del configuratore ha le impostazioni nuove', (await paginaCon(page, '/camicie-su-misura/configuratore/', (x) => impostazioniDi(x)?.['configuratore.prezzi']?.base === euroNuovo)).ok);
    const sito = await contesto.newPage();
    await sito.goto(`${BASE}/camicie-su-misura/configuratore/?senza-passi`, { waitUntil: 'domcontentloaded' });
    await sito.waitForTimeout(800);
    const totale = await sito.textContent('[data-conto-totale]');
    controlla(`… e nel browser il totale dice ${nuovo} €: «${totale}»`, new RegExp(`^${nuovo}(,00)?\\s?€`).test(totale.trim()), totale);
    await sito.close();
    controlla(`la pagina del su misura dice «${nuovo} €»`, (await paginaCon(page, '/camicie-su-misura/', (x) => x.includes(`${nuovo} €`) && !/A partire da 80 €/.test(x))).ok);
    let o = await ordine(page, {});
    controlla(`il Worker: una camicia costa ${nuovo} €`, o.x.ok && o.x.totale === euroNuovo * 100, JSON.stringify(o.x));
    const cod = await provaCodice(page);
    controlla('/api/codice risponde come prima (codice finto con minimo 90 €)', cod.ok && cod.codice?.minimo === 9000, JSON.stringify(cod));
    // le condizioni di vendita dicono il prezzo nuovo (prima restavano quelle dei file: revisione del 2026-12-09)
    controlla(`le condizioni di vendita dicono «${nuovo} € senza personalizzazioni»`, (await paginaCon(page, '/condizioni-di-vendita/', (x) => x.includes(`${nuovo} € senza personalizzazioni`) && !x.includes('80 € senza personalizzazioni'))).ok);

    if (!tel) {
      // azienda, un testo del configuratore e un prezzo salvati insieme: la pagina del configuratore li ha tutti e tre
      // (revisione del 2026-12-09: un salvataggio non deve portarsi via quello di un'altra sezione)
      const azienda = (await apiG(page, 'sito')).azienda;
      const titolo = (await apiG(page, 'sito/testi')).pagine.find((p) => p.id === 'configuratore').testi.find((t) => t.id === 'configuratore:scheda.titolo');
      const a = await apiG(page, 'sito/azienda', 'PUT', { ...azienda, via: 'Via delle Prove 1', cap: '80078', citta: 'Pozzuoli' });
      const t = await apiG(page, 'sito/testi', 'PUT', { valori: { 'configuratore:scheda.titolo': 'Il titolo di prova' } });
      controlla('azienda e testo salvati', a.ok && t.ok, JSON.stringify({ a, t }));
      const tre = await paginaCon(page, '/camicie-su-misura/configuratore/', (x) => x.includes('Il titolo di prova') && x.includes('Via delle Prove 1'));
      const imp = impostazioniDi(tre.html);
      controlla('azienda, testo e prezzo insieme: la pagina del configuratore ha il titolo, la via (anche nel ritiro) e il prezzo nuovi',
        tre.ok && !tre.html.includes('Viale del Toro') && /modo__dettaglio">Via delle Prove 1, Pozzuoli</.test(tre.html) && imp?.['configuratore.prezzi']?.base === euroNuovo,
        `titolo ${tre.html.includes('Il titolo di prova')}, via vecchia ${tre.html.includes('Viale del Toro')}, base ${imp?.['configuratore.prezzi']?.base}`);
      await apiG(page, 'sito/testi', 'PUT', { valori: { 'configuratore:scheda.titolo': titolo.partenza } });
      await apiG(page, 'sito/azienda', 'PUT', azienda);
      controlla('… rimessi com\'erano', (await paginaCon(page, '/camicie-su-misura/configuratore/', (x) => x.includes(titolo.partenza) && x.includes('Viale del Toro') && !x.includes('Via delle Prove'))).ok);
    }

    // ---------------------------------------------------------------- personalizzazioni e colli
    await premi(page.getByRole('tab', { name: 'Personalizzazioni e colli' }), tel);
    await page.waitForSelector('.g-schermata .g-interruttore');
    controlla('scelte: 9 personalizzazioni e 9 colli', (await page.$$('.g-schermata .g-interruttore')).length === 18);
    controlla('scelte: nessuna striscia di lato', await senzaStriscia(page));
    await page.screenshot({ path: join(CARTELLA, `configuratore-scelte-${formato}.png`), fullPage: true });
    await premi(page.getByRole('switch', { name: 'Taschino', exact: true }), tel);
    controlla('spegnere il taschino: «Taschino: spenta»', /Taschino: spenta/.test(await avviso(page, /Taschino: spenta/)));
    let sc = await apiG(page, 'configuratore/scelte');
    controlla('… salvato', sc.personalizzazioni.find((p) => p.nome === 'taschino').accesa === false);
    controlla('… la pagina del configuratore non ha più il taschino', (await paginaCon(page, '/camicie-su-misura/configuratore/', (x) => !/name="taschino"/.test(x) && /name="asola"/.test(x))).ok);
    {
      // nel browser: la pagina senza il taschino parte senza errori, e il conto è quello nuovo
      const sito = await contesto.newPage();
      const sbagli = [];
      sito.on('pageerror', (e) => sbagli.push(String(e)));
      await sito.goto(`${BASE}/camicie-su-misura/configuratore/?senza-passi`, { waitUntil: 'domcontentloaded' });
      await sito.waitForTimeout(1200);
      const t = (await sito.textContent('[data-conto-totale]')).trim();
      controlla(`… nel browser parte senza errori, senza taschino, a ${nuovo} €`, !sbagli.length && !(await sito.$('[name="taschino"]')) && new RegExp(`^${nuovo}`).test(t), `${t} ${sbagli.join(' | ')}`);
      await sito.close();
    }
    o = await ordine(page, { taschino: 'si', taschino_tessuto: 't0101' });
    controlla('… il Worker rifiuta il taschino scelto da una pagina vecchia', o.stato === 422 && !!o.x.errori?.taschino, JSON.stringify(o.x));
    o = await ordine(page, { taschino: undefined });
    controlla('… e accetta l\'ordine senza taschino', o.x.ok === true, JSON.stringify(o.x));
    {
      // la scheda del su misura in pagina iniziale: il numero dei colli segue, e la riga sotto («Dal francese al coreano»)
      // sparisce se nomina un collo spento (revisione dal telefono del 2026-12-09); un collo che non nomina la lascia
      const riquadroColli = (x) => ((x.match(/personalizza__riquadro--colli">([\s\S]*?)<\/li>/) || [])[1] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const riga = (await pagina(page, '/')).match(/personalizza__riquadro--colli">[\s\S]*?personalizza__dettaglio">([^<]*)</)?.[1] || '';
      controlla(`pagina iniziale: «${riquadroColli(await pagina(page, '/'))}»`, /^9 colli /.test(riquadroColli(await pagina(page, '/'))) && /francese/i.test(riga) && /coreano/i.test(riga));
      const collo = (nome) => page.getByRole('switch', { name: `Collo ${nome}`, exact: true });
      await premi(collo('Diplomatico'), tel);
      await avviso(page, /Collo Diplomatico: spento/);
      let home = await paginaCon(page, '/', (x) => /^8 colli/.test(riquadroColli(x)));
      controlla(`spento «Diplomatico» (non nominato): «${riquadroColli(home.html)}», la riga resta`, home.ok && riquadroColli(home.html) === `8 colli ${riga}`);
      await premi(collo('Coreano'), tel);
      await avviso(page, /Collo Coreano: spento/);
      home = await paginaCon(page, '/', (x) => /^7 colli/.test(riquadroColli(x)));
      controlla(`spento anche «Coreano»: «${riquadroColli(home.html)}», la riga non c'è più`, home.ok && riquadroColli(home.html) === '7 colli' && !/personalizza__riquadro--colli">[\s\S]*?personalizza__dettaglio[\s\S]*?<\/li>/.test(home.html.match(/personalizza__riquadro--colli">[\s\S]*?<\/li>/)?.[0] || ''));
      await premi(collo('Coreano'), tel);
      await avviso(page, /Collo Coreano: acceso/);
      await premi(collo('Diplomatico'), tel);
      await avviso(page, /Collo Diplomatico: acceso/);
      home = await paginaCon(page, '/', (x) => /^9 colli/.test(riquadroColli(x)));
      controlla('riaccesi: di nuovo «9 colli» con la riga', home.ok && riquadroColli(home.html) === `9 colli ${riga}`, riquadroColli(home.html));
    }
    // l'ultimo collo acceso non si spegne
    for (const c of sc.colli.slice(1)) await apiG(page, 'configuratore/scelte', 'PATCH', { collo: c.id, acceso: false });
    await page.reload();
    await page.waitForSelector('.g-schermata .g-interruttore');
    const ultimo = page.getByRole('switch', { name: `Collo ${sc.colli[0].nome}`, exact: true });
    await premi(ultimo, tel);
    controlla('l\'ultimo collo acceso non si spegne: «Almeno un collo…», e l\'interruttore torna acceso', /Almeno un collo/.test(await avviso(page, /Almeno un collo/)) && await ultimo.isChecked());
    const colli = (x) => (x.match(/<option value="[a-z_]+"[^>]*>(Italiano|Francese|Mezzo francese|Small|Button down|Small button down|Coreano|Diplomatico|Club)</g) || []).length;
    const unCollo = await paginaCon(page, '/camicie-su-misura/configuratore/', (x) => colli(x) === 1);
    controlla('… nella pagina resta un collo solo', unCollo.ok, `colli nella pagina: ${colli(unCollo.html)}`);
    o = await ordine(page, { taschino: undefined, collo: 'francese' });
    controlla('… il Worker rifiuta un collo spento', o.stato === 422 && !!o.x.errori?.collo, JSON.stringify(o.x));
    for (const c of sc.colli.slice(1)) await apiG(page, 'configuratore/scelte', 'PATCH', { collo: c.id, acceso: true });
    await page.reload();
    await page.waitForSelector('.g-schermata .g-interruttore');
    await premi(page.getByRole('switch', { name: 'Taschino', exact: true }), tel);
    controlla('riaccendere il taschino', /Taschino: accesa/.test(await avviso(page, /Taschino: accesa/)) && (await apiG(page, 'configuratore/scelte')).personalizzazioni.every((p) => p.accesa));

    // ---------------------------------------------------------------- tessuti
    await premi(page.getByRole('tab', { name: 'Tessuti' }), tel);
    await page.waitForSelector('.gc-tessuti .g-elenco__voce');
    const tutti = (await apiG(page, 'configuratore/tessuti')).tessuti;
    controlla(`tessuti: ${tutti.length} righe, tutti accesi`, (await page.$$('.gc-tessuti .g-elenco__voce')).length === tutti.length && tutti.length === 483 && tutti.every((t) => t.acceso));
    controlla('tessuti: nessuna striscia di lato', await senzaStriscia(page));
    await page.screenshot({ path: join(CARTELLA, `configuratore-tessuti-${formato}.png`) });
    const uno = tutti[0];
    const cerca = page.locator('.g-cerca');
    // il codice del sito (t0101) accanto al nome solo dove due nomi sono uguali
    const nomi = new Map();
    for (const t of tutti) nomi.set(t.nome, (nomi.get(t.nome) || 0) + 1);
    const righeT = await page.$$eval('.gc-tessuti .g-elenco__voce', (v) => v.map((x) => [x.querySelector('.g-elenco__titolo')?.textContent || '', x.querySelector('.g-elenco__sotto')?.textContent || '']));
    const codiceSbagliato = righeT.filter(([n, sotto]) => /\bt\d{4}\b/.test(sotto) !== (nomi.get(n) > 1));
    controlla(`tessuti: il codice accanto al nome solo per i nomi doppi (${[...nomi.values()].filter((x) => x > 1).length} nomi doppi)`, righeT.length === tutti.length && !codiceSbagliato.length, codiceSbagliato.slice(0, 3).map((x) => x.join(' / ')).join(' | '));
    if (!tel) {
      // il nome della cartella colori (archivio riservato): accanto al nome del sito, e si cerca. Qui un nome inventato.
      riservatoBanco({ [uno.id]: { articolo: 'Articolo Finto', codice: 'F-001' } });
      await page.reload();
      await page.getByRole('tab', { name: 'Tessuti' }).click();
      await page.waitForSelector('.gc-tessuti .g-elenco__voce');
      controlla('cartella colori: la ricerca lo dice', (await cerca.getAttribute('placeholder')) === 'Cerca per nome o cartella colori');
      await cerca.pressSequentially('articolo finto', { delay: 20 });
      await page.waitForTimeout(500);
      const trovati = await page.$$eval('.gc-tessuti .g-elenco__voce', (v) => v.map((x) => x.textContent));
      controlla(`cartella colori: «articolo finto» trova il suo tessuto, con il nome accanto (${trovati.length})`, trovati.length === 1 && trovati[0].includes(uno.nome) && trovati[0].includes('Articolo Finto · F-001'), trovati.join(' | '));
      await cerca.fill('');
      riservatoBanco(null);
      await page.reload();
      await page.getByRole('tab', { name: 'Tessuti' }).click();
      await page.waitForSelector('.gc-tessuti .g-elenco__voce');
      controlla('senza l\'archivio riservato: nessun nome di cartella, la ricerca di sempre', !(await page.textContent('.gc-tessuti')).includes('Articolo Finto') && (await cerca.getAttribute('placeholder')) === 'Cerca un tessuto'
        && !(await apiG(page, 'configuratore/tessuti')).tessuti.some((t) => t.cartella));
    }
    await premi(cerca, tel);
    await cerca.pressSequentially(uno.id, { delay: 20 });
    await page.waitForTimeout(500);
    controlla(`ricerca «${uno.id}»: una riga`, (await page.$$('.gc-tessuti .g-elenco__voce')).length === 1);
    await premi(page.getByRole('switch', { name: uno.nome, exact: true }), tel);
    controlla(`spegnere «${uno.nome}»`, /: spento/.test(await avviso(page, /: spento/)) && (await page.$$('.gc-tessuti .g-elenco__voce--spenta')).length === 1);
    controlla('… la pagina del configuratore non lo propone più', (await paginaCon(page, '/camicie-su-misura/configuratore/', (x) => !x.includes(`tessuti/${uno.id}.webp`) && x.includes(`tessuti/${tutti[1].id}.webp`))).ok);
    o = await ordine(page, { tessuto: uno.id });
    controlla('… il Worker lo rifiuta con la frase', o.stato === 422 && /non è più disponibile/.test(o.x.errori?.tessuto || ''), JSON.stringify(o.x));
    o = await ordine(page, { tessuto: tutti[1].id });
    controlla('… e accetta gli altri', o.x.ok === true, JSON.stringify(o.x));
    await premi(page.getByRole('switch', { name: uno.nome, exact: true }), tel);
    await page.waitForTimeout(400);
    controlla('… e si riaccende', (await apiG(page, 'configuratore/tessuti')).tessuti.every((t) => t.acceso));
    // un filtro intero: spegnere tutti quelli del filtro, poi riaccenderli
    await cerca.fill('');
    await page.waitForTimeout(400);
    const cat = (await apiG(page, 'configuratore/tessuti')).categorie[1];
    const quanti = tutti.filter((t) => t.categoria === cat.id).length;
    await premi(page.getByRole('tab', { name: new RegExp(`^${cat.nome}`) }), tel);
    await page.waitForTimeout(200);
    controlla(`filtro «${cat.nome}»: ${quanti} righe`, (await page.$$('.gc-tessuti .g-elenco__voce')).length === quanti);
    await premi(page.getByRole('button', { name: `Spegni questi (${quanti})` }), tel);
    await page.waitForSelector('dialog.g-dialogo[open]');
    await premi(page.locator('dialog.g-dialogo[open]').getByRole('button', { name: 'Spegni' }), tel);
    controlla(`«Spegni questi»: ${quanti} tessuti spenti`, new RegExp(`${quanti} tessuti spenti`).test(await avviso(page, new RegExp(`${quanti} tessuti spenti`))));
    let spenti = (await apiG(page, 'configuratore/tessuti')).tessuti.filter((t) => !t.acceso);
    controlla('… salvati tutti e solo quelli', spenti.length === quanti && spenti.every((t) => t.categoria === cat.id));
    await premi(page.getByRole('button', { name: `Accendi questi (${quanti})` }), tel);
    await page.waitForSelector('dialog.g-dialogo[open]');
    await premi(page.locator('dialog.g-dialogo[open]').getByRole('button', { name: 'Accendi' }), tel);
    await page.waitForTimeout(600);
    spenti = (await apiG(page, 'configuratore/tessuti')).tessuti.filter((t) => !t.acceso);
    controlla('«Accendi questi»: di nuovo tutti accesi', !spenti.length);

    // ---------------------------------------------------------------- promo e barra
    await page.goto(`${BASE}/gestione/#/promo`);
    await page.waitForSelector('.g-schermata .g-modulo');
    controlla('promo: «In corso» e la riga sullo stato', /In corso/.test(await page.textContent('.gc-stato')) && /−30% da 5 camicie/.test(await page.textContent('.gc-stato')));
    controlla('promo: nessuna striscia di lato', await senzaStriscia(page));
    await page.screenshot({ path: join(CARTELLA, `promo-${formato}.png`), fullPage: true });
    // la frase e l'anteprima seguono lo sconto
    await scrivi(page, 'Sconto (%)', '25', tel);
    controlla('scrivendo 25%: la frase della barra e l\'anteprima seguono', /25% di sconto/.test(await casella(page, 'Frase').inputValue()) && /−25%/.test(await page.textContent('.gc-barra')));
    // casi sbagliati
    await scrivi(page, 'Nome', '', tel);
    await premi(salva(page), tel);
    await page.waitForTimeout(300);
    controlla('nome vuoto: «Da riempire.»', /Da riempire/.test(await erroreDi(page, 'Nome')));
    await scrivi(page, 'Nome', 'Promo Natale', tel);
    {
      // la frase corta: con la barra accesa serve (sul telefono quella intera non ci sta e si leggeva tagliata a metà
      // parola), e sotto «Così la barra:» c'è anche la riga del telefono (revisione dal telefono del 2026-12-09)
      const aiuto = await campoDi(page, 'Frase corta sul telefono').locator('.g-campo__aiuto').textContent();
      controlla(`frase corta: l'aiuto «${aiuto}»`, aiuto === 'Si legge sul telefono, al posto della frase.');
      const rigaTel = () => page.$eval('.gc-barra--telefono', (b) => {
        const f = b.querySelector('.gc-barra__breve');
        const r = b.getBoundingClientRect();
        return { parti: [...b.children].filter((x) => getComputedStyle(x).display !== 'none').map((x) => x.textContent), larga: r.width, alta: r.height, tagliata: f.scrollWidth > f.clientWidth + 1, dentro: [...b.children].every((x) => x.getBoundingClientRect().right <= r.right + 0.5) };
      });
      controlla('anteprima: «Così la barra:» e «Sul telefono:»', (await page.$$eval('.gc-anteprima .gc-frase', (p) => p.map((x) => x.textContent))).join('|') === 'Così la barra:|Sul telefono:');
      let riga = await rigaTel();
      controlla(`la riga del telefono: «${riga.parti.join(' · ')}», al più 360 punti, una riga, la frase intera`, riga.parti.join('|') === '−25%|su 5 camicie|Configura' && riga.larga <= 360 && riga.alta < 48 && !riga.tagliata && riga.dentro, JSON.stringify(riga));
      await scrivi(page, 'Frase corta sul telefono', '', tel);
      riga = await rigaTel();
      controlla('frase corta vuota: la riga del telefono mostra la frase intera con i puntini, come il sito', riga.parti[1] === (await casella(page, 'Frase').inputValue()) && riga.tagliata && riga.dentro && riga.alta < 48, JSON.stringify(riga));
      // (la riga non va a capo: dentro il modulo allargava la pagina oltre lo schermo; seconda verifica dal telefono)
      controlla('frase corta vuota: la pagina resta larga quanto lo schermo', await senzaStriscia(page));
      await premi(salva(page), tel);
      await page.waitForTimeout(400);
      const sotto = await erroreDi(page, 'Frase corta sul telefono');
      controlla(`frase corta vuota con la barra accesa, Salva: «${sotto}», niente conferma`, sotto === 'Da riempire: sul telefono la frase intera non ci sta.' && !(await finestra(page).count()));
      await scrivi(page, 'Frase corta sul telefono', 'su 5 camicie', tel);
      controlla('riscritta: l\'avviso sotto la casella sparisce', !(await erroreDi(page, 'Frase corta sul telefono')));
      // frase corta e invito corto entro i massimi, ma insieme sul telefono non ci stanno («Ordina 5…»): lo dice sotto
      // la riga del telefono e non salva (seconda verifica dal telefono del 2026-12-09)
      const avvisoTel = page.locator('.gc-avviso-telefono');
      const NON_CI_STA = 'Sul telefono non ci sta tutta: accorcia la frase corta o l\'invito corto.';
      controlla('«su 5 camicie» e «Configura»: nessun avviso sul telefono', await avvisoTel.isHidden());
      await scrivi(page, 'Frase corta sul telefono', 'Ordina 5 camicie, sconto extra', tel);
      await scrivi(page, 'Invito corto sul telefono', 'Configura la camicia', tel);
      controlla(`frase e invito corti lunghi insieme: «${await avvisoTel.textContent()}»`, await avvisoTel.isVisible() && (await avvisoTel.textContent()) === NON_CI_STA);
      controlla('… la pagina resta larga quanto lo schermo', await senzaStriscia(page));
      await premi(salva(page), tel);
      await page.waitForTimeout(400);
      const lungo = await erroreDi(page, 'Frase corta sul telefono');
      controlla(`… Salva: «${lungo}» sotto la frase corta, niente conferma`, lungo === NON_CI_STA && !(await finestra(page).count()));
      await scrivi(page, 'Frase corta sul telefono', 'su 5 camicie', tel);
      await scrivi(page, 'Invito corto sul telefono', 'Configura', tel);
      controlla('… rimessi corti: l\'avviso sparisce', await avvisoTel.isHidden() && !(await erroreDi(page, 'Frase corta sul telefono')));
    }
    await scrivi(page, 'Sconto (%)', '95', tel);
    await premi(salva(page), tel);
    await page.waitForTimeout(500);
    controlla(`sconto 95%: «${await erroreDi(page, 'Sconto (%)')}»`, /tra 1 e 90/.test(await erroreDi(page, 'Sconto (%)')) && !(await finestra(page).count()));
    await scrivi(page, 'Sconto (%)', '25', tel);
    await casella(page, 'Fino al giorno').fill('2020-01-01');
    await premi(salva(page), tel);
    await page.waitForTimeout(500);
    controlla(`promo accesa con l'ultimo giorno passato: «${await erroreDi(page, 'Fino al giorno')}»`, /già passato/.test(await erroreDi(page, 'Fino al giorno')));
    await casella(page, 'Fino al giorno').fill('2027-01-06');
    await premi(salva(page), tel);
    await finestra(page).waitFor();
    const cambiP = await finestra(page).locator('.gc-cambi__elenco li').allTextContents();
    controlla(`conferma della promo: «${cambiP.join(' | ')}»`, cambiP.includes('Sconto: 30% → 25%') && cambiP.includes('Testi della barra cambiati'));
    await premi(finestra(page).getByRole('button', { name: 'Salva' }), tel);
    controlla('«Salvato»', /Salvato/.test(await avviso(page, /Salvato/)));
    controlla('la barra del sito dice −25% e la frase nuova', (await paginaCon(page, '/', (x) => /promo__sconto[^>]*>−25%/.test(x) && /25% di sconto/.test(x))).ok);
    controlla('le condizioni di vendita dicono la promo con il 25%', (await paginaCon(page, '/condizioni-di-vendita/', (x) => x.includes('Promo Natale: fino al 6 gennaio 2027 compreso, con 5 camicie o più nello stesso ordine lo sconto è del 25%') && x.includes('per esempio 25% e 10% fanno 35%'))).ok);
    o = await ordine(page, { quantita: '5' });
    controlla(`5 camicie da ${nuovo} € con la promo −25%`, o.x.ok && o.x.totale === Math.round(euroNuovo * 5 * 75), JSON.stringify(o.x));
    // barra spenta: la promo vale, la barra no
    await premi(casella(page, 'Barra accesa'), tel);
    await premi(salva(page), tel);
    await finestra(page).waitFor();
    await premi(finestra(page).getByRole('button', { name: 'Salva' }), tel);
    await avviso(page, /Salvato/);
    await page.waitForTimeout(300);
    controlla('barra spenta: niente barra sul sito', (await paginaCon(page, '/', (x) => !/data-promo-barra/.test(x))).ok);
    o = await ordine(page, { quantita: '5' });
    controlla('… lo sconto della promo resta', o.x.ok && o.x.totale === Math.round(euroNuovo * 5 * 75), JSON.stringify(o.x));
    // una promo nuova, con date future: programmata
    await premi(page.getByRole('button', { name: 'Nuova promo' }), tel);
    controlla('«Nuova promo»: nome e date vuoti', !(await casella(page, 'Nome').inputValue()) && !(await casella(page, 'Fino al giorno').inputValue()));
    await scrivi(page, 'Nome', 'Promo Prova', tel);
    await casella(page, 'Dal giorno').fill('2099-03-01');
    await casella(page, 'Fino al giorno').fill('2099-03-10');
    controlla('… l\'etichetta e la scadenza seguono nome e data', (await casella(page, 'Etichetta').inputValue()) === 'Promo Prova' && (await casella(page, 'Scadenza').inputValue()) === 'Fino al 10 marzo');
    await premi(salva(page), tel);
    await finestra(page).waitFor();
    await premi(finestra(page).getByRole('button', { name: 'Salva' }), tel);
    await avviso(page, /Salvato/);
    await page.waitForTimeout(300);
    controlla('… «Programmata»', /Programmata/.test(await page.textContent('.gc-stato')));
    controlla('… le condizioni di vendita dicono da quando a quando', (await paginaCon(page, '/condizioni-di-vendita/', (x) => x.includes('Promo Prova: dal 1 marzo 2099 al 10 marzo 2099 compreso') && x.includes('quello per quantità o della Promo Prova') && !x.includes('Promo Natale:'))).ok);
    o = await ordine(page, { quantita: '5' });
    controlla('… prima del suo giorno vale lo sconto per quantità (−15% da 4)', o.x.ok && o.x.totale === Math.round(euroNuovo * 5 * 85), JSON.stringify(o.x));
    // spenta
    await premi(casella(page, 'Promo accesa'), tel);
    await premi(salva(page), tel);
    await finestra(page).waitFor();
    await premi(finestra(page).getByRole('button', { name: 'Salva' }), tel);
    await avviso(page, /Salvato/);
    await page.waitForTimeout(300);
    controlla('promo spenta: «Spenta»', /Spenta/.test(await page.textContent('.gc-stato')));
    controlla('… le condizioni di vendita non parlano più di promo', (await paginaCon(page, '/condizioni-di-vendita/', (x) => !/Promo (Prova|Natale):/.test(x) && x.includes('Lo sconto in percentuale di un codice si somma a quello per quantità: per esempio 20% e 10% fanno 30%.'))).ok);
    controlla('nessun errore nella console né file mancanti', !errori.length, errori.join(' | ').slice(0, 400));

    // ---------------------------------------------------------------- tutto com'era
    const pr = await apiG(page, 'configuratore/prezzi');
    const euro = new Set(pr.voci.filter((v) => v.tipo === 'euro').map((v) => v.nome));
    await apiG(page, 'configuratore/prezzi', 'PUT', Object.fromEntries(Object.entries(pr.predefiniti).map(([k, v]) => [k, euro.has(k) ? v / 100 : v])));
    const natale = { attiva: true, nome: 'Promo Natale', da: 5, sconto: 30, dal: '', al: '2027-01-06', barra: true,
      etichetta: 'Promo Natale', testo: 'Ordina 5 camicie ed ottieni il 30% di sconto!', breve: 'su 5 camicie', scadenza: 'Fino al 6 gennaio', invito: 'Configura le tue camicie', invito_breve: 'Configura' };
    // la frase breve: con la barra accesa il Worker non la lascia vuota (sul telefono la frase intera non ci sta), con
    // la barra spenta sì, e resta vuota (revisione dal telefono del 2026-12-09)
    const senzaBreve = await apiG(page, 'configuratore/promo', 'PUT', { ...natale, breve: '' });
    controlla(`frase breve vuota con la barra accesa: il Worker dice «${senzaBreve.errore}»`, senzaBreve.ok === false && senzaBreve.campo === 'breve' && senzaBreve.errore === 'Da riempire: sul telefono la frase intera non ci sta.', JSON.stringify(senzaBreve));
    controlla('… e non salva', (await apiG(page, 'configuratore/promo')).promo?.breve !== '');
    await apiG(page, 'configuratore/promo', 'PUT', { ...natale, barra: false, breve: '' });
    controlla('con la barra spenta la frase breve si lascia vuota, e resta vuota', (await apiG(page, 'configuratore/promo')).promo?.breve === '');
    await apiG(page, 'configuratore/promo', 'PUT', natale);
    o = await ordine(page, { quantita: '5' });
    controlla('rimesso com\'era: 5 camicie da 80 € con la Promo Natale = 280 €', o.x.ok && o.x.totale === 28000, JSON.stringify(o.x));
    controlla('… e la barra dice di nuovo −30%', (await paginaCon(page, '/', (x) => /promo__sconto[^>]*>−30%/.test(x) && x.includes('promo__frase-breve" aria-hidden="true">su 5 camicie<'))).ok);
    {
      // … e le condizioni di vendita dicono di nuovo quelle del build, parola per parola
      const testo = (x) => (x.match(/<main[\s\S]*<\/main>/) || [''])[0];
      const build = testo(readFileSync(join(RADICE, 'dist/condizioni-di-vendita/index.html'), 'utf8'));
      const cond = await paginaCon(page, '/condizioni-di-vendita/', (x) => testo(x) === build);
      controlla('… e le condizioni di vendita sono di nuovo quelle del build', cond.ok && build.length > 1000);
    }
    await contesto.close();
  }
  await browser.close();
  console.log(`\n${passati} controlli passati, ${falliti} falliti`);
  process.exit(falliti ? 1 : 0);
})();
