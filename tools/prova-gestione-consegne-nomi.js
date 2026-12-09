// Prova sul banco (tools/gestione-banco.mjs) ciò che il backoffice del configuratore cambia dal 2026-12-09 (proprietario:
// «Tutto quello che è presente sul sito può essere… aggiornato, modificato e cancellato»), con clic, tocchi e scrittura
// veri, su computer (1366×800) e iPhone 14:
//   - sconti per quantità: uno in mezzo si spegne con 0 («0: nessuno sconto.»), il Worker e le condizioni lo saltano;
//   - consegne: la scheda «Consegne» con un interruttore per modo; una consegna spenta sparisce dal passo Spedizione e
//     dalle condizioni, il Worker la rifiuta, i Paesi di una zona senza consegne non si scelgono, l'ultima resta accesa;
//   - nomi sul sito di personalizzazioni, colli e tessuti: la finestra «Nome sul sito» (errori sotto la casella, «Torna
//     al nome di partenza»), il configuratore, la scheda del su misura in pagina iniziale, la scheda dell'ordine nel
//     backoffice con il nome di partenza fra parentesi, il registro.
// Alla fine rimette tutto com'era. Ogni prova su un banco nuovo (--nuovo).
//
//   BANCO=/tmp/endero-banco-x node tools/gestione-banco.mjs 8813 --nuovo      (in un altro terminale)
//   BANCO=/tmp/endero-banco-x node tools/prova-gestione-consegne-nomi.js http://127.0.0.1:8813
const { chromium, devices } = require('playwright');
const { readFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

const BASE = (process.argv[2] || 'http://127.0.0.1:8813').replace(/\/$/, '');
const CARTELLA = process.env.BANCO || join(tmpdir(), 'endero-banco');
const RADICE = join(__dirname, '..');
const EMAIL = 'prova@esempio.it';
const testiFile = JSON.parse(readFileSync(join(RADICE, 'contenuti/it/configuratore.json'), 'utf8'));
const catalogo = JSON.parse(readFileSync(join(RADICE, 'contenuti/it/tessuti.json'), 'utf8'));
const NOME_TESSUTO = new Map(catalogo.tessuti.map((t) => [t.id, t.nome]));
const CONSEGNA_SPENTA = 'Questo modo di consegna non c\'è più: ricarica la pagina e scegline un altro.';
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

const apiG = (page, percorso, metodo = 'GET', corpo) => page.evaluate(async ([p, m, c]) => {
  const r = await fetch(`/gestione/api/${p}`, { method: m, credentials: 'same-origin', headers: { 'X-Gestione': '1', ...(c ? { 'Content-Type': 'application/json' } : {}) }, body: c ? JSON.stringify(c) : undefined });
  return r.json().catch(() => ({}));
}, [percorso, metodo, corpo || null]);
const pagina = async (page, percorso) => (await page.request.get(`${BASE}${percorso}`, { headers: { 'Cache-Control': 'no-cache' } })).text();
/** Una pagina del sito quando dice ciò che si aspetta: il Worker guarda la versione al più ogni tre secondi. */
async function paginaCon(page, percorso, prova) {
  let html = '';
  for (let i = 0; i < 16; i++) {
    html = await pagina(page, percorso);
    if (prova(html)) return { ok: true, html };
    await attendi(500);
  }
  return { ok: false, html };
}
const ORDINE = {
  quantita: '1', tessuto: 't0101', collo: 'italiano', taschino: 'no', asola: 'no', bottone: 'tinta', filato_bottone: '', iniziali: 'no',
  interno_collo: 'standard', interno_polso: 'standard', polsino: 'standard', fintone: 'standard',
  giro_collo: '41', spalla: '47', spallina: '16,5', torace: '56', pancia: '51', bacino: '54', lunghezza_manica: '61',
  braccio: '19,25', avambraccio: '15,5', polso: '11', lunghezza_davanti: '69', lunghezza_dietro: '80,5',
  nome: 'Mario Prova', telefono: '333 000 0001', email: 'mario@esempio.it', spedizione: 'ritiro', privacy: 'si',
};
const ITALIA = { spedizione: 'sette', destinatario: 'Mario Prova', indirizzo: 'Via Inventata 1', cap: '80100', citta: 'Napoli', provincia: 'NA', paese: 'IT' };
const FRANCIA = { spedizione: 'ue_sette', destinatario: 'Marie Essai', indirizzo: 'Rue Inventée 1', cap: '75001', citta: 'Parigi', provincia: '', paese: 'FR' };
async function ordine(page, dati) {
  const r = await page.request.post(`${BASE}/api/ordine`, { headers: { Origin: BASE, Accept: 'application/json', 'Content-Type': 'application/json' }, data: JSON.stringify({ ...ORDINE, ...dati }) });
  return { stato: r.status(), x: await r.json().catch(() => ({})) };
}
const modiDi = (html) => [...html.matchAll(/name="spedizione" value="([a-z_]+)"/g)].map((m) => m[1]);
const paesiDi = (html) => ((html.match(/<select id="campo-paese"[\s\S]*?<\/select>/) || [''])[0].match(/<option value="[A-Z]{2}"/g) || []).length;
const consegnaDelleCondizioni = (html) => ((html.match(/<h2>Consegna<\/h2>([\s\S]*?)<\/section>/) || [])[1] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

// ------------------------------------------------------------------ gesti

const premi = (loc, telefono) => (telefono ? loc.tap() : loc.click());
const finestra = (page) => page.locator('dialog.g-finestra[open]');
const salva = (page) => page.locator('.g-schermata .g-modulo button[type=submit]');
const casella = (page, etichetta) => page.getByLabel(etichetta, { exact: false }).first();
async function scrivi(page, loc, valore, telefono) {
  await premi(loc, telefono);
  await loc.fill('');
  if (valore) await loc.pressSequentially(String(valore), { delay: 5 });
}
/** La frase d'errore sotto la casella «Nome sul sito» della finestra. */
const erroreNome = (page) => page.evaluate(() => {
  const i = document.querySelector('dialog.g-finestra[open] input');
  const e = i && document.getElementById(i.getAttribute('aria-describedby'));
  return e && !e.hidden ? e.textContent : '';
});
const erroreDi = (page, etichetta) => page.evaluate((e) => {
  const l = [...document.querySelectorAll('.g-campo__etichetta')].find((x) => x.textContent.trim().startsWith(e));
  const i = l && document.getElementById(l.htmlFor);
  const err = i && document.getElementById(i.getAttribute('aria-describedby'));
  return err && !err.hidden ? err.textContent : '';
}, etichetta);
async function avviso(page, frase) {
  await page.waitForFunction((src) => [...document.querySelectorAll('.g-avviso:not(.g-avviso--via)')].some((a) => new RegExp(src).test(a.textContent)), frase.source, { timeout: 6000 }).catch(() => {});
  return (await page.$$eval('.g-avviso:not(.g-avviso--via)', (a) => a.map((x) => x.textContent))).join(' | ');
}
const senzaStriscia = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
/** Il tasto del nome di una riga (personalizzazione, collo, tessuto): quello con il titolo esatto. */
const tastoNome = (page, titolo) => page.locator('.gc-riga > button.g-elenco__tocca').filter({ has: page.locator('.g-elenco__titolo', { hasText: new RegExp(`^${titolo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) }).first();
const sottoDi = async (page, titolo) => (await tastoNome(page, titolo).locator('.g-elenco__sotto').textContent().catch(() => '')) || '';

/** Cambia il nome nella finestra «Nome sul sito»: apre la riga, scrive, Salva. Restituisce l'errore sotto la casella, se c'è. */
async function rinomina(page, titolo, nuovo, telefono, { chiudi = true } = {}) {
  if (!(await finestra(page).count())) {
    await premi(tastoNome(page, titolo), telefono);
    await finestra(page).waitFor();
  }
  const c = finestra(page).locator('input');
  await scrivi(page, c, nuovo, telefono);
  await premi(finestra(page).locator('button[type=submit]'), telefono);
  await page.waitForTimeout(600);
  const e = await erroreNome(page);
  if (e && chiudi) { /* resta aperta: chi chiama decide */ }
  return e;
}

// ------------------------------------------------------------------ la prova

(async () => {
  const browser = await chromium.launch();
  const pers = testiFile.scheda.camicia.campi.find((c) => c.nome === 'taschino');
  for (const [formato, opzioni] of [['computer', { viewport: { width: 1366, height: 800 } }], ['telefono', { ...devices['iPhone 14'] }]]) {
    const tel = formato === 'telefono';
    console.log(`\n${formato}`);
    const contesto = await browser.newContext(opzioni);
    contesto.setDefaultTimeout(8000);
    const page = await contesto.newPage();
    const errori = [];
    page.on('pageerror', (e) => errori.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errori.push(m.text()); });
    // (attesi: 422 dalle API del backoffice per i nomi o gli sconti sbagliati, 401 da accesso/io prima di entrare)
    page.on('response', (r) => { if (r.status() >= 400 && !(r.status() === 422 && /\/gestione\/api\//.test(r.url())) && !(r.status() === 401 && /\/accesso\/io$/.test(r.url()))) errori.push(`${r.status()} ${r.url()}`); });
    await entra(page);

    // ---------------------------------------------------------------- sconti a zero
    await page.goto(`${BASE}/gestione/#/configuratore`);
    await page.waitForSelector('.g-schermata .g-modulo');
    const aiuti = await page.$$eval('.g-schermata .g-campo', (c) => c.map((x) => [x.querySelector('.g-campo__etichetta')?.textContent.trim(), x.querySelector('.g-campo__aiuto')?.textContent || '']));
    const aiutiSconti = aiuti.filter(([e]) => /^Sconto \d: quanto/.test(e));
    controlla(`prezzi: sotto ogni «Sconto N: quanto» «0: nessuno sconto.» (${aiutiSconti.length})`, aiutiSconti.length === 3 && aiutiSconti.every(([, a]) => a === '0: nessuno sconto.'), JSON.stringify(aiutiSconti));
    controlla('prezzi: ancora 17 caselle', (await page.$$('.g-schermata .g-modulo input')).length === 17);
    await scrivi(page, casella(page, 'Sconto 2: quanto'), '0', tel);
    await premi(salva(page), tel);
    await finestra(page).waitFor();
    const cambi = await finestra(page).locator('.gc-cambi__elenco li').allTextContents();
    controlla(`sconto 2 a 0: conferma «${cambi.join(' | ')}»`, cambi.length === 1 && cambi[0] === 'Sconto 2: quanto (%): 15% → 0%');
    await premi(finestra(page).getByRole('button', { name: 'Salva' }), tel);
    controlla('… «Salvato»', /Salvato/.test(await avviso(page, /Salvato/)));
    let o = await ordine(page, { quantita: '4' });
    controlla('… il Worker: 4 camicie −10% (lo sconto da 3), non −15%', o.x.ok && o.x.totale === 28800, JSON.stringify(o.x));
    controlla('… le condizioni saltano lo sconto spento', (await paginaCon(page, '/condizioni-di-vendita/', (x) => x.includes('Con 3 camicie o più lo sconto è del 10%, con 10 o più del 20%') && !x.includes('del 15%'))).ok);
    // il «da» di uno sconto spento non conta, ma lo sconto dopo si confronta con quello acceso sopra
    await scrivi(page, casella(page, 'Sconto 3: quanto'), '8', tel);
    await premi(salva(page), tel);
    await page.waitForTimeout(500);
    const sotto = await erroreDi(page, 'Sconto 3: quanto');
    controlla(`sconto 3 sotto l'1 acceso: «${sotto}», niente conferma`, /sconto sopra \(10%\)/.test(sotto) && !(await finestra(page).count()));
    await scrivi(page, casella(page, 'Sconto 3: quanto'), '20', tel);
    await scrivi(page, casella(page, 'Sconto 2: quanto'), '15', tel);
    await premi(salva(page), tel);
    await finestra(page).waitFor();
    await premi(finestra(page).getByRole('button', { name: 'Salva' }), tel);
    await avviso(page, /Salvato/);
    o = await ordine(page, { quantita: '4' });
    controlla('rimesso a 15%: 4 camicie −15%', o.x.ok && o.x.totale === 27200, JSON.stringify(o.x));

    // ---------------------------------------------------------------- consegne
    await premi(page.getByRole('tab', { name: 'Consegne' }), tel);
    await page.waitForSelector('.g-schermata .g-interruttore');
    controlla('consegne: cinque interruttori, tutti accesi', (await page.$$('.g-schermata .g-interruttore')).length === 5 && (await page.$$eval('.g-schermata .g-interruttore', (i) => i.every((x) => x.checked))));
    controlla('consegne: la frase «Spenta, non si vede da nessuna parte sul sito. Almeno una resta accesa.»', (await page.textContent('.g-schermata .gc-frase')) === 'Spenta, non si vede da nessuna parte sul sito. Almeno una resta accesa.');
    const titoli = await page.$$eval('.g-schermata .g-elenco__titolo', (t) => t.map((x) => x.textContent));
    controlla(`consegne: nomi che si distinguono (${titoli.join(' | ')})`, titoli.join('|') === 'Ritiro in laboratorio|Spedizione in Italia, 7 giorni lavorativi|Spedizione in Italia, 5 giorni lavorativi|Spedizione nell\'Unione Europea, 15 giorni lavorativi|Spedizione nell\'Unione Europea, 7 giorni lavorativi');
    controlla('consegne: nessuna striscia di lato', await senzaStriscia(page));
    await page.screenshot({ path: join(CARTELLA, `consegne-${formato}.png`), fullPage: true });
    const sw = (nome) => page.getByRole('switch', { name: nome, exact: true });
    await premi(sw('Ritiro in laboratorio'), tel);
    controlla('spegnere il ritiro: «Ritiro in laboratorio: spenta»', /Ritiro in laboratorio: spenta/.test(await avviso(page, /Ritiro in laboratorio: spenta/)));
    controlla('… la riga dice «Spenta»', /Spenta/.test(await page.locator('.g-elenco__voce--spenta').first().textContent()));
    let conf = await paginaCon(page, '/camicie-su-misura/configuratore/', (x) => !modiDi(x).includes('ritiro') && modiDi(x).length === 4);
    controlla(`… il passo Spedizione senza ritiro (${modiDi(conf.html).join(',')})`, conf.ok && !/Ritiro o spedizione/.test(conf.html));
    let cond = await paginaCon(page, '/condizioni-di-vendita/', (x) => !x.includes('Puoi ritirare la camicia'));
    controlla(`… le condizioni non offrono il ritiro: «${consegnaDelleCondizioni(cond.html).slice(0, 60)}…»`, cond.ok && /^La spediamo\. In Italia/.test(consegnaDelleCondizioni(cond.html)));
    o = await ordine(page, { spedizione: 'ritiro' });
    controlla('… il Worker rifiuta il ritiro con la frase', o.stato === 422 && o.x.errori?.spedizione === CONSEGNA_SPENTA, JSON.stringify(o.x));
    o = await ordine(page, ITALIA);
    controlla('… e accetta la spedizione in Italia', o.x.ok === true, JSON.stringify(o.x));
    {
      // nel browser: la pagina del configuratore parte senza errori e il passo Spedizione non ha il ritiro
      const sito = await contesto.newPage();
      const sbagli = [];
      sito.on('pageerror', (e) => sbagli.push(String(e)));
      await sito.goto(`${BASE}/camicie-su-misura/configuratore/?senza-passi`, { waitUntil: 'domcontentloaded' });
      await sito.waitForTimeout(1200);
      const modi = await sito.$$eval('input[name="spedizione"]', (i) => i.map((x) => x.value));
      controlla(`… nel browser: nessun errore, i modi sono ${modi.join(', ')}`, !sbagli.length && modi.join() === 'sette,cinque,ue_quindici,ue_sette', sbagli.join(' | '));
      await sito.close();
    }
    if (!tel) {
      // la zona UE spenta: i suoi Paesi non si scelgono più
      await premi(sw('Spedizione nell\'Unione Europea, 15 giorni lavorativi'), tel);
      await avviso(page, /15 giorni lavorativi: spenta|Unione Europea: spenta/);
      await premi(sw('Spedizione nell\'Unione Europea, 7 giorni lavorativi'), tel);
      await avviso(page, /Unione Europea: spenta/);
      await page.waitForTimeout(400);
      conf = await paginaCon(page, '/camicie-su-misura/configuratore/', (x) => paesiDi(x) === 1);
      controlla(`UE spenta: un Paese solo nella tendina (${paesiDi(conf.html)}), la frase gratuita solo per l'Italia`, conf.ok && /Spedizione gratuita da 200 € in Italia\./.test(conf.html) && !/da 300 €/.test(conf.html));
      o = await ordine(page, FRANCIA);
      controlla('… il Worker rifiuta la Francia', o.stato === 422 && !!(o.x.errori?.spedizione || o.x.errori?.paese), JSON.stringify(o.x));
      cond = await paginaCon(page, '/condizioni-di-vendita/', (x) => x.includes('Spediamo solo in Italia'));
      controlla(`… le condizioni: «${consegnaDelleCondizioni(cond.html)}»`, cond.ok && !/Unione Europea/.test(consegnaDelleCondizioni(cond.html)));
      // l'ultima resta accesa
      await premi(sw('Spedizione in Italia, 7 giorni lavorativi'), tel);
      await avviso(page, /7 giorni lavorativi: spenta/);
      const ultima = sw('Spedizione in Italia, 5 giorni lavorativi');
      await premi(ultima, tel);
      controlla('l\'ultima consegna accesa non si spegne: «Almeno un modo…», l\'interruttore torna acceso', /Almeno un modo di consegna/.test(await avviso(page, /Almeno un modo/)) && await ultima.isChecked());
      // il registro: in parole, senza codici
      const reg = await apiG(page, 'registro?cosa=configuratore');
      const voce = (reg.voci || []).find((v) => /consegna/.test(v.frase));
      const dett = voce ? await apiG(page, `registro/${voce.id}`) : {};
      controlla(`registro: «${voce?.frase}» → ${JSON.stringify(dett.voce?.righe)}`, !!voce && dett.voce?.righe?.some((r) => /^Consegna: /.test(r.etichetta) && r.prima === 'accesa' && r.dopo === 'spenta'));
      for (const n of ['Spedizione in Italia, 7 giorni lavorativi', 'Spedizione nell\'Unione Europea, 15 giorni lavorativi', 'Spedizione nell\'Unione Europea, 7 giorni lavorativi']) {
        await premi(sw(n), tel);
        await page.waitForTimeout(500);
      }
    } else {
      // sul telefono: l'ultima resta accesa (le altre spente con le API, poi riaccese)
      for (const id of ['sette', 'ue_quindici', 'ue_sette']) await apiG(page, 'configuratore/scelte', 'PATCH', { consegna: id, accesa: false });
      await page.reload();
      await page.waitForSelector('.g-schermata .g-interruttore');
      const ultima = sw('Spedizione in Italia, 5 giorni lavorativi');
      await premi(ultima, tel);
      controlla('telefono: l\'ultima consegna accesa non si spegne', /Almeno un modo di consegna/.test(await avviso(page, /Almeno un modo/)) && await ultima.isChecked());
      conf = await paginaCon(page, '/camicie-su-misura/configuratore/', (x) => modiDi(x).join() === 'cinque');
      controlla('… nella pagina resta la spedizione in 5 giorni', conf.ok);
      for (const id of ['sette', 'ue_quindici', 'ue_sette']) await apiG(page, 'configuratore/scelte', 'PATCH', { consegna: id, accesa: true });
      await page.reload();
      await page.waitForSelector('.g-schermata .g-interruttore');
    }
    await premi(sw('Ritiro in laboratorio'), tel);
    controlla('riaccendere il ritiro', /Ritiro in laboratorio: accesa/.test(await avviso(page, /Ritiro in laboratorio: accesa/)) && (await apiG(page, 'configuratore/scelte')).consegne.every((c) => c.accesa));
    conf = await paginaCon(page, '/camicie-su-misura/configuratore/', (x) => modiDi(x).length === 5 && paesiDi(x) > 1);
    controlla('… la pagina ha di nuovo tutti i modi e i Paesi', conf.ok);

    // ---------------------------------------------------------------- nomi: personalizzazioni e colli
    await premi(page.getByRole('tab', { name: 'Personalizzazioni e colli' }), tel);
    await page.waitForSelector('.gc-riga');
    controlla('scelte: 18 righe con il nome da toccare e l\'interruttore accanto', (await page.$$('.g-schermata .gc-riga')).length === 18 && (await page.$$('.g-schermata .gc-riga > .g-interruttore')).length === 18);
    controlla('scelte: «Cambia nome» su ogni riga, nessuna striscia di lato', (await page.$$('.g-schermata .gc-riga__cambia')).length === 18 && await senzaStriscia(page));
    // (il nome sta su una riga: «Cambia nome» va sotto, non accanto; sul telefono, accanto, «Lino verde prato» andava a capo)
    const aCapo = await page.$$eval('.g-schermata .gc-riga .g-elenco__titolo', (t) => t.filter((x) => x.getClientRects().length > 1 || x.getBoundingClientRect().height > parseFloat(getComputedStyle(x).lineHeight) * 1.5).map((x) => x.textContent));
    controlla(`scelte: nessun nome va a capo (${aCapo.join(', ') || 'nessuno'})`, !aCapo.length);
    await page.screenshot({ path: join(CARTELLA, `scelte-nomi-${formato}.png`), fullPage: true });
    controlla('scelte: le frasi sotto i titoli', (await page.$$eval('.g-schermata .gc-frase', (p) => p.map((x) => x.textContent))).join('|') === 'Spenta, non si vede da nessuna parte sul sito. Tocca il nome per cambiarlo.|Spento, non si vede da nessuna parte sul sito. Almeno uno resta acceso.');
    {
      // l'interruttore accanto al nome non apre la finestra
      await premi(page.getByRole('switch', { name: pers.etichetta, exact: true }), tel);
      await avviso(page, /Taschino: spenta/);
      controlla('l\'interruttore spegne il taschino senza aprire la finestra del nome', !(await finestra(page).count()) && (await apiG(page, 'configuratore/scelte')).personalizzazioni.find((p) => p.nome === 'taschino').accesa === false);
      await premi(page.getByRole('switch', { name: pers.etichetta, exact: true }), tel);
      await avviso(page, /Taschino: accesa/);
    }
    await premi(tastoNome(page, pers.etichetta), tel);
    await finestra(page).waitFor();
    await page.waitForTimeout(300);
    const dentro = finestra(page);
    controlla('la finestra «Nome sul sito»: la casella con il nome di oggi, l\'aiuto con il nome di partenza, senza «Torna…»',
      (await dentro.locator('.g-finestra__titolo').textContent()) === 'Nome sul sito' && (await dentro.locator('input').inputValue()) === pers.etichetta
      && (await dentro.locator('.g-campo__aiuto').textContent()) === `Nome di partenza: ${pers.etichetta}` && !(await dentro.getByRole('button', { name: 'Torna al nome di partenza' }).count()));
    controlla('… la finestra sta nello schermo', await page.evaluate(() => { const r = document.querySelector('dialog.g-finestra[open]').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 0.5; }) && await senzaStriscia(page));
    await page.screenshot({ path: join(CARTELLA, `nome-finestra-${formato}.png`) });
    for (const [valore, frase] of [['', /Da riempire/], ['Asola colorata', /C'è già un'altra voce con questo nome/], ['Tasca <b>', /Non usare i segni/], ['x'.repeat(41), /Al massimo 40 lettere/]]) {
      const e = await rinomina(page, pers.etichetta, valore, tel);
      controlla(`nome «${valore.slice(0, 16)}${valore.length > 16 ? '…' : ''}»: «${e}» sotto la casella, la finestra resta`, frase.test(e) && (await finestra(page).count()) === 1);
    }
    controlla('… e niente è stato salvato', !Object.keys((await apiG(page, 'configuratore/scelte')).personalizzazioni.filter((p) => p.etichetta !== p.partenza)).length);
    let e = await rinomina(page, pers.etichetta, 'Tasca sul petto', tel);
    await page.waitForTimeout(400);
    controlla('«Tasca sul petto»: salvato, la finestra si chiude', !e && !(await finestra(page).count()) && /Salvato/.test(await avviso(page, /Salvato/)));
    controlla(`… la riga dice il nome nuovo e sotto «${await sottoDi(page, 'Tasca sul petto')}»`, (await sottoDi(page, 'Tasca sul petto')) === `Nome di partenza: ${pers.etichetta}`);
    conf = await paginaCon(page, '/camicie-su-misura/configuratore/', (x) => x.includes('Tasca sul petto'));
    controlla('… il configuratore chiama il campo «Tasca sul petto»', conf.ok);
    // (e la sua voce del tessuto: revisione del 2026-12-09, restava «Tessuto del taschino»)
    controlla('… e la voce del suo tessuto «Tessuto · Tasca sul petto», non più «Tessuto del taschino»', conf.html.includes('Tessuto · Tasca sul petto') && !conf.html.includes('Tessuto del taschino'));
    const home = await paginaCon(page, '/', (x) => x.includes('Tasca sul petto'));
    controlla('… la scheda del su misura in pagina iniziale anche', home.ok);
    o = await ordine(page, { taschino: 'si', taschino_tessuto: 't0101' });
    controlla('… gli ordini con il taschino vanno come prima', o.x.ok === true, JSON.stringify(o.x));
    {
      const reg = await apiG(page, 'registro?cosa=configuratore');
      const voce = (reg.voci || []).find((v) => /Tasca sul petto/.test(v.frase));
      const dett = voce ? await apiG(page, `registro/${voce.id}`) : {};
      controlla(`registro: «${voce?.frase}»`, !!voce && dett.voce?.righe?.some((r) => r.etichetta === `${pers.etichetta}: nome sul sito` && r.prima === pers.etichetta && r.dopo === 'Tasca sul petto'), JSON.stringify(dett.voce?.righe));
    }
    if (!tel) {
      // un collo rinominato: nella tendina del configuratore; nella scheda in pagina iniziale la riga «Dal francese al
      // coreano» non c'è più (nominerebbe un nome che sul sito non esiste)
      await rinomina(page, 'Francese', 'Francese classico', tel);
      await avviso(page, /Salvato/);
      conf = await paginaCon(page, '/camicie-su-misura/configuratore/', (x) => /<option value="francese"[^>]*>Francese classico</.test(x));
      controlla('collo «Francese classico» nella tendina del configuratore', conf.ok);
      const h = await paginaCon(page, '/', (x) => !/Dal francese al coreano/.test(x));
      controlla('… nella pagina iniziale la riga «Dal francese al coreano» sparisce', h.ok);
      // un nome uguale a quello di un altro collo
      e = await rinomina(page, 'Italiano', 'francese CLASSICO', tel);
      controlla(`un collo con il nome di un altro: «${e}»`, /C'è già/.test(e));
      await premi(finestra(page).locator('.g-x'), tel);
      await page.waitForSelector('dialog.g-dialogo[open]').catch(() => {});
      if (await page.locator('dialog.g-dialogo[open]').count()) await premi(page.locator('dialog.g-dialogo[open]').getByRole('button', { name: 'Esci' }), tel);
      await page.waitForTimeout(300);
      // un altro collo che ha preso il nome di partenza di questo: questo non ci torna (due colli con lo stesso nome)
      let x = await apiG(page, 'configuratore/scelte', 'PATCH', { collo: 'italiano', nome: 'Francese' });
      controlla('l\'Italiano si può chiamare «Francese» (il francese ora è «Francese classico»)', x.ok === true, JSON.stringify(x));
      await premi(tastoNome(page, 'Francese classico'), tel);
      await finestra(page).waitFor();
      await premi(finestra(page).getByRole('button', { name: 'Torna al nome di partenza' }), tel);
      const e2 = await avviso(page, /altra voce/);
      controlla(`… allora il francese non torna a «Francese»: «${e2}»`, /Questo nome ce l'ha già un'altra voce/.test(e2) && (await apiG(page, 'configuratore/scelte')).colli.find((c) => c.id === 'francese').nome === 'Francese classico');
      await premi(finestra(page).locator('.g-x'), tel);
      await page.waitForTimeout(300);
      x = await apiG(page, 'configuratore/scelte', 'PATCH', { collo: 'italiano', nome: 'Italiano' });
      controlla('… e l\'Italiano torna al suo nome', x.ok === true && x.colli.find((c) => c.id === 'italiano').nome === 'Italiano', JSON.stringify(x).slice(0, 200));
      // «Torna al nome di partenza»
      await premi(tastoNome(page, 'Francese classico'), tel);
      await finestra(page).waitFor();
      await premi(finestra(page).getByRole('button', { name: 'Torna al nome di partenza' }), tel);
      controlla('«Torna al nome di partenza»: «Francese» di nuovo, senza la riga sotto', /Tornato al nome di partenza/.test(await avviso(page, /Tornato/)) && !(await finestra(page).count()) && (await sottoDi(page, 'Francese')) === '');
      const h2 = await paginaCon(page, '/', (x) => /Dal francese al coreano/.test(x));
      controlla('… e la riga della pagina iniziale torna', h2.ok);
    }
    await premi(tastoNome(page, 'Tasca sul petto'), tel);
    await finestra(page).waitFor();
    await premi(finestra(page).getByRole('button', { name: 'Torna al nome di partenza' }), tel);
    await avviso(page, /Tornato/);
    controlla(`«Torna al nome di partenza»: di nuovo «${pers.etichetta}»`, (await apiG(page, 'configuratore/scelte')).personalizzazioni.every((p) => p.etichetta === p.partenza) && (await tastoNome(page, pers.etichetta).count()) === 1);
    controlla('… il configuratore lo chiama di nuovo come prima', (await paginaCon(page, '/camicie-su-misura/configuratore/', (x) => !x.includes('Tasca sul petto'))).ok);

    // ---------------------------------------------------------------- nomi: tessuti
    await premi(page.getByRole('tab', { name: 'Tessuti' }), tel);
    await page.waitForSelector('.gc-tessuti .gc-riga');
    controlla('tessuti: la frase sotto il titolo', (await page.textContent('.gc-tessuti .gc-frase')) === 'Spento, non si vede da nessuna parte sul sito. Tocca il nome per cambiarlo.');
    controlla('tessuti: 483 righe con il nome da toccare, nessuna striscia di lato', (await page.$$('.gc-tessuti .gc-riga')).length === 483 && await senzaStriscia(page));
    // computer: un tessuto di un ordine del banco (E-2026-000020, t0501); telefono: un campione della pagina iniziale
    const id = tel ? 't0103' : 't0501';
    const partenza = NOME_TESSUTO.get(id);
    const nuovo = tel ? 'Lino di prova' : 'Popeline di prova';
    const cerca = page.locator('.g-cerca');
    await premi(cerca, tel);
    await cerca.pressSequentially(partenza, { delay: 10 });
    await page.waitForTimeout(400);
    // un nome uguale a quello di un altro tessuto
    e = await rinomina(page, partenza, catalogo.tessuti.find((t) => t.id !== id).nome.toUpperCase(), tel);
    controlla(`tessuto con il nome di un altro: «${e}»`, /C'è già/.test(e));
    e = await rinomina(page, partenza, nuovo, tel);
    await page.waitForTimeout(400);
    controlla(`«${nuovo}»: salvato, la riga dice il nome nuovo e quello di partenza`, !e && !(await finestra(page).count()) && (await sottoDi(page, nuovo)).startsWith(`Nome di partenza: ${partenza}`), await sottoDi(page, nuovo));
    await cerca.fill('');
    await cerca.pressSequentially(nuovo.toLowerCase(), { delay: 10 });
    await page.waitForTimeout(400);
    controlla('… si trova cercando il nome nuovo', (await page.$$('.gc-tessuti .gc-riga')).length === 1);
    await cerca.fill('');
    await cerca.pressSequentially(partenza, { delay: 10 });
    await page.waitForTimeout(400);
    controlla('… e cercando quello di partenza', (await page.$$eval('.gc-tessuti .g-elenco__titolo', (t) => t.map((x) => x.textContent))).includes(nuovo));
    conf = await paginaCon(page, '/camicie-su-misura/configuratore/', (x) => x.includes(`<option value="${id}">${nuovo}</option>`) && !x.includes(`>${partenza}</option>`));
    controlla(`… il configuratore lo propone come «${nuovo}»`, conf.ok);
    if (tel) {
      const h = await paginaCon(page, '/', (x) => x.includes(`/mini/${id}.`) && new RegExp(`mini/${id}\\.webp[^"]*" alt="${nuovo}"`).test(x));
      controlla('… il campione della scheda del su misura in pagina iniziale ha il nome nuovo', h.ok);
    } else {
      // la scheda dell'ordine nel backoffice: il nome nuovo con quello di partenza fra parentesi
      await page.goto(`${BASE}/gestione/#/ordini/E-2026-000020`);
      await page.waitForSelector('.g-schermata h1');
      await page.waitForTimeout(500);
      const testo = await page.textContent('.g-schermata');
      controlla(`la scheda dell'ordine E-2026-000020: «${nuovo} (${partenza})»`, testo.includes(`${nuovo} (${partenza})`), testo.match(new RegExp(`.{0,40}${nuovo}.{0,40}`))?.[0] || testo.slice(0, 300));
      await page.goto(`${BASE}/gestione/#/configuratore/tessuti`);
      await page.waitForSelector('.gc-tessuti .gc-riga');
      await premi(cerca, tel);
      await cerca.pressSequentially(nuovo, { delay: 10 });
      await page.waitForTimeout(400);
      // un altro tessuto che ha preso il nome di partenza di questo: questo non ci torna
      const altro = catalogo.tessuti.find((t) => t.id !== id).id;
      let x = await apiG(page, 'configuratore/tessuti', 'PATCH', { id: altro, nome: partenza });
      controlla(`un altro tessuto si può chiamare «${partenza}» (questo ora è «${nuovo}»)`, x.ok === true, JSON.stringify(x));
      x = await apiG(page, 'configuratore/tessuti', 'PATCH', { id, nome: partenza });
      controlla(`… allora questo non torna a «${partenza}»: «${x.errore}»`, x.ok === false && /Questo nome ce l'ha già un'altra voce/.test(x.errore || '') && x.campo === 'nome', JSON.stringify(x));
      x = await apiG(page, 'configuratore/tessuti', 'PATCH', { id: altro, nome: NOME_TESSUTO.get(altro) });
      controlla('… e l\'altro torna al suo nome', x.ok === true && x.nome === NOME_TESSUTO.get(altro), JSON.stringify(x));
    }
    await premi(tastoNome(page, nuovo), tel);
    await finestra(page).waitFor();
    await premi(finestra(page).getByRole('button', { name: 'Torna al nome di partenza' }), tel);
    await avviso(page, /Tornato/);
    controlla(`«Torna al nome di partenza»: di nuovo «${partenza}»`, !(await apiG(page, 'configuratore/tessuti')).tessuti.some((t) => t.nome !== t.partenza));
    controlla('… il configuratore lo chiama di nuovo come prima', (await paginaCon(page, '/camicie-su-misura/configuratore/', (x) => x.includes(`<option value="${id}">${partenza}</option>`))).ok);
    await page.screenshot({ path: join(CARTELLA, `tessuti-nomi-${formato}.png`) });

    controlla('nessun errore nella console né file mancanti', !errori.length, errori.join(' | ').slice(0, 400));
    await contesto.close();
  }
  {
    // tutto com'era: le condizioni di vendita sono di nuovo quelle del build, parola per parola
    const contesto = await browser.newContext();
    const page = await contesto.newPage();
    const testo = (x) => (x.match(/<main[\s\S]*<\/main>/) || [''])[0];
    const build = testo(readFileSync(join(RADICE, 'dist/condizioni-di-vendita/index.html'), 'utf8'));
    const cond = await paginaCon(page, '/condizioni-di-vendita/', (x) => testo(x) === build);
    controlla('alla fine le condizioni di vendita sono di nuovo quelle del build', cond.ok && build.length > 1000);
    await contesto.close();
  }
  await browser.close();
  console.log(`\n${passati} controlli passati, ${falliti} falliti`);
  process.exit(falliti ? 1 : 0);
})();
