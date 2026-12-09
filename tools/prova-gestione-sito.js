// Prova la parte «sito» del backoffice sul banco (tools/gestione-banco.mjs): Azienda e orari (azienda, orari, chiusure),
// Pagine del sito (testi delle pagine, domande frequenti), Codici sconto. Con i gesti veri, su computer (1366×800) e
// iPhone 14: ogni schermata, i casi sbagliati (campo vuoto, numero assurdo, doppio clic su Salva) e che il sito
// pubblico cambia davvero dopo Salva. Alla fine rimette il banco com'era (azienda, orari, testi, domande).
//
//   BANCO=/tmp/endero-banco-d node tools/gestione-banco.mjs 8794 --nuovo      (in un altro terminale)
//   BANCO=/tmp/endero-banco-d node tools/prova-gestione-sito.js http://127.0.0.1:8794
//
// Usa i dati finti di tools/banco/sito.sql (codici …ESEMPIO). Le schermate vanno in $BANCO/sito-*.png.
const { chromium, devices } = require('playwright');
const { readFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { pathToFileURL } = require('node:url');

const BASE = (process.argv[2] || 'http://127.0.0.1:8790').replace(/\/$/, '');
const CARTELLA = process.env.BANCO || join(tmpdir(), 'endero-banco');
const EMAIL = 'prova@esempio.it';
let passati = 0, falliti = 0;
function controlla(nome, ok, dettaglio = '') {
  if (ok) { passati++; console.log(`  ok  ${nome}`); } else { falliti++; console.log(`  NO  ${nome}${dettaglio ? `\n      ${String(dettaglio).slice(0, 400)}` : ''}`); }
}
const attendi = (ms) => new Promise((f) => setTimeout(f, ms));
const leggiCodice = () => { try { return readFileSync(join(CARTELLA, 'codice.txt'), 'utf8').trim().split(' ')[1]; } catch { return ''; } };
async function codice(primaDi) {
  for (let i = 0; i < 60; i++) {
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

// ------------------------------------------------------------------ aiuti

const giorno = (piu = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + piu * 864e5));
/** Un'API del backoffice dalla pagina (il cookie è «Secure»: page.request su http non lo manda). */
async function api(page, metodo, percorso, data) {
  const r = await page.evaluate(async ([m, p, d]) => {
    const x = await fetch(`/gestione/api/${p}`, { method: m, headers: { 'X-Gestione': '1', ...(d === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: d === undefined ? undefined : JSON.stringify(d) });
    return { stato: x.status, testo: await x.text() };
  }, [metodo, percorso, data]);
  return { status: () => r.stato, ok: () => r.stato >= 200 && r.stato < 300, json: async () => JSON.parse(r.testo || '{}'), text: async () => r.testo };
}
const apiJson = async (...a) => (await api(...a)).json();
const html = async (page, percorso) => (await page.request.get(`${BASE}${percorso}`)).text();
/** Aspetta che la pagina pubblica `percorso` soddisfi `prova(html)` (le pagine si rifanno entro 3 s dal salvataggio). */
async function aspettaPagina(page, percorso, prova, ms = 10000) {
  const fine = Date.now() + ms;
  let h = '';
  while (Date.now() < fine) {
    h = await html(page, percorso);
    if (prova(h)) return true;
    await attendi(500);
  }
  return false;
}
/** I dati per Google di una pagina: tutti i nodi dei blocchi ld+json. */
function datiGoogle(h) {
  const nodi = [];
  for (const m of h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try { const j = JSON.parse(m[1]); for (const n of [j, ...(j['@graph'] || [])]) nodi.push(n); } catch {}
  }
  return nodi;
}
const negozio = (h) => datiGoogle(h).find((n) => /Store/.test(String(n['@type'])));
const faq = (h) => datiGoogle(h).find((n) => n['@type'] === 'FAQPage');
const testoDi = (h) => h.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&#39;|&apos;/g, '\'').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&nbsp;| /g, ' ').replace(/\s+/g, ' ');
const titoloDi = (h) => ((h.match(/<title>([^<]*)<\/title>/) || [])[1] || '').replace(/&amp;/g, '&');

/** Una casella di un modulo dentro `dove`, dalla sua etichetta. */
const campo = (dove, etichetta) => dove.locator('.g-campo', { has: (typeof dove.page === 'function' ? dove.page() : dove).locator('.g-campo__etichetta', { hasText: etichetta }) }).first();
const casella = (dove, etichetta) => campo(dove, etichetta).locator('input, textarea, select').first();
const sbaglio = async (dove, etichetta) => ((await campo(dove, etichetta).locator('.g-campo__errore').textContent().catch(() => '')) || '').trim();
const finestra = (page) => page.locator('dialog.g-finestra[open]').last();
const ultimoAvviso = async (page) => ((await page.locator('.g-avviso').last().textContent({ timeout: 3000 }).catch(() => '')) || '').trim();
const senzaStriscia = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
async function registro(page, cosa) {
  const r = await apiJson(page, 'GET', `registro?cosa=${cosa}`);
  return (r.voci || []).map((v) => v.frase);
}
/** Tocca (telefono) o clicca (computer). */
const premi = (loc, telefono) => (telefono ? loc.tap() : loc.click());
/** La voce di una sezione: nel menu di lato sul computer, nella barra in basso sul telefono. */
const voceSezione = (page, id, telefono) => page.locator(telefono ? `.g-barra a[href="#/${id}"]` : `.g-menu a[href="#/${id}"]`).first();
const hash = (page) => page.evaluate(() => location.hash);
/** C'è la domanda «Hai modifiche non salvate. Uscire senza salvare?» (aspetta un attimo che compaia). */
async function chiede(page) {
  const d = page.locator('dialog.g-dialogo[open]');
  await d.waitFor({ timeout: 2500 }).catch(() => {});
  return (await d.count()) > 0 && (await d.textContent()).includes('Hai modifiche non salvate. Uscire senza salvare?');
}
/** Risponde alla domanda («Esci» o «Resta»), se c'è. */
async function rispondi(page, scritta, telefono) {
  const d = page.locator('dialog.g-dialogo[open]');
  if (!(await d.count())) return;
  await premi(d.getByRole('button', { name: scritta, exact: true }), telefono);
  await d.waitFor({ state: 'detached' }).catch(() => {});
  await page.waitForTimeout(250);
}

// ------------------------------------------------------------------ prove delle funzioni pure (orari e chiusure)

async function provePure() {
  console.log('\nfunzioni degli orari');
  const o = await import(pathToFileURL(join(__dirname, '../src/parti/orari.mjs')).href);
  const s = o.settimanaDa([{ giorni: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], apre: '09:00', chiude: '18:00' }]);
  controlla('orari di partenza: «Dal lunedì al venerdì, 9:00–18:00»', o.scriviOrari(s) === 'Dal lunedì al venerdì, 9:00–18:00', o.scriviOrari(s));
  const p = { ...s, lun: [{ apre: '09:00', chiude: '13:00' }, { apre: '15:00', chiude: '19:00' }], sab: [{ apre: '10:00', chiude: '12:30' }] };
  controlla('pausa e sabato, in breve', o.scriviOrari(p, { breve: true }) === 'lun 9:00–13:00, 15:00–19:00 · mar–ven 9:00–18:00 · sab 10:00–12:30', o.scriviOrari(p, { breve: true }));
  const ch = [{ id: 'a', dal: '2026-01-01', al: '2026-01-06', frase: '' }, { id: 'b', dal: '2026-12-24', al: '2026-12-26', frase: '' }];
  controlla('una chiusura passata sparisce da sola il giorno dopo', o.chiusureDa(ch, '2026-01-07').length === 1 && o.chiusureDa(ch, '2026-01-06').length === 2);
  const frasi = { giorno: 'Chiusi il {giorno}', periodo: 'Chiusi dal {dal} al {al}', fino: 'Chiusi fino al {al}', oggi: 'Oggi siamo chiusi' };
  controlla('le frasi delle chiusure', o.scriviChiusura({ dal: '2026-12-24', al: '2026-12-26' }, '2026-12-08', frasi) === 'Chiusi dal 24 al 26 dicembre'
    && o.scriviChiusura({ dal: '2026-12-08', al: '2026-12-08' }, '2026-12-08', frasi) === 'Oggi siamo chiusi'
    && /^Chiusi fino all'8 gennaio/.test(o.scriviChiusura({ dal: '2026-12-01', al: '2027-01-08' }, '2026-12-08', frasi)),
  [o.scriviChiusura({ dal: '2026-12-24', al: '2026-12-26' }, '2026-12-08', frasi), o.scriviChiusura({ dal: '2026-12-01', al: '2027-01-08' }, '2026-12-08', frasi)].join(' | '));
  controlla('per Google: un giorno di chiusura è 00:00–00:00', JSON.stringify(o.chiusurePerGoogle([{ dal: '2026-12-24', al: '2026-12-26' }])[0]) === JSON.stringify({ '@type': 'OpeningHoursSpecification', validFrom: '2026-12-24', validThrough: '2026-12-26', opens: '00:00', closes: '00:00' }));

  // il prezzo di partenza nelle risposte salvate (revisione del 2026-12-09): si salva come segnaposto, le pagine ci
  // mettono il prezzo in vigore. Il modulo legge il contesto del build (JSON): lo impacchetta esbuild.
  console.log('\nprezzo di partenza nelle risposte');
  const file = join(tmpdir(), `endero-applica-configuratore-${process.pid}.mjs`);
  require('esbuild').buildSync({ entryPoints: [join(__dirname, '../worker/gestione/applica-configuratore.mjs')], bundle: true, format: 'esm', platform: 'neutral', outfile: file, logLevel: 'silent' });
  const a = await import(pathToFileURL(file).href);
  const casi = [
    ['A partire da 85 €.', [85, 80], 'A partire da {prezzo} €.'],
    ['A partire da 80 €. IVA inclusa.', [85, 80], 'A partire da {prezzo} €. IVA inclusa.'],
    ['a partire da 85 euro, spedizione a parte', [85, 80], 'a partire da {prezzo} euro, spedizione a parte'],
    ['A partire da 1.200 €.', [1200, 80], 'A partire da {prezzo} €.'],
    ['A partire da 70 €.', [85, 80], 'A partire da 70 €.'],
    ['Spedizione gratis da 200 €.', [85, 80], 'Spedizione gratis da 200 €.'],
    ['A partire da 850 €.', [85, 80], 'A partire da 850 €.'],
  ];
  for (const [prima, prezzi, dopo] of casi) controlla(`«${prima}» → «${a.conSegnaposto(prima, prezzi)}»`, a.conSegnaposto(prima, prezzi) === dopo);
  controlla('il segnaposto diventa il prezzo', a.conPrezzo('A partire da {prezzo} €. IVA inclusa.', 95) === 'A partire da 95 €. IVA inclusa.');
  const c = JSON.parse(readFileSync(join(__dirname, '../worker/generato/contesto.json'), 'utf8'));
  const i = c.testi.suMisura.domande.voci.findIndex((v) => /^A partire da /.test(v.risposta));
  c.testi.suMisura.domande.voci[i].risposta = 'A partire da {prezzo} €. IVA inclusa.';
  a.applica(c, { impostazioni: {} });
  const r = c.testi.suMisura.domande.voci[i].risposta;
  controlla(`senza prezzi salvati la pagina dice quello dei file: «${r}»`, r === 'A partire da 80 €. IVA inclusa.');
  require('node:fs').rmSync(file, { force: true });
  const opzioni = [{ id: 'italiano', nome: 'Italiano' }, { id: 'francese', nome: 'Francese' }, { id: 'mezzo_francese', nome: 'Mezzo francese' }, { id: 'coreano', nome: 'Coreano' }];
  controlla('i colli nominati in «Dal francese al coreano»', JSON.stringify(a.colliNominati('Dal francese al coreano', opzioni).sort()) === '["coreano","francese"]', JSON.stringify(a.colliNominati('Dal francese al coreano', opzioni)));
  controlla('«mezzo francese» non conta anche come «francese»', JSON.stringify(a.colliNominati('Anche il mezzo francese', opzioni)) === '["mezzo_francese"]', JSON.stringify(a.colliNominati('Anche il mezzo francese', opzioni)));
  // la riga dei colli in pagina iniziale (verifica del 2026-12-09): riscritta con il nome nuovo di un collo, si vede,
  // anche quando il nome nuovo contiene quello di prima («Coreano classico»)
  const nascosta = (frase, spenti, nomi) => a.rigaColliNascosta(frase, opzioni, new Set(spenti), nomi);
  controlla('riga dei colli: nessun collo cambiato, si vede', !nascosta('Dal francese al coreano', [], {}));
  controlla('riga dei colli: nomina un collo spento, non si vede', nascosta('Dal francese al coreano', ['coreano'], {}));
  controlla('riga dei colli: nomina un collo con il nome di prima, non si vede', nascosta('Dal francese al coreano', [], { coreano: 'Collo alla coreana' }));
  controlla('riga dei colli: con il nome nuovo, si vede', !nascosta('Dal francese al collo alla coreana', [], { coreano: 'Collo alla coreana' }));
  controlla('riga dei colli: con un nome nuovo che contiene quello di prima, si vede', !nascosta('Dal francese al coreano classico', [], { coreano: 'Coreano classico' }));
  controlla('riga dei colli: il nome di prima accanto a quello nuovo, non si vede', nascosta('Coreano classico e coreano', [], { coreano: 'Coreano classico' }));
  controlla('riga dei colli: il nome nuovo di un collo spento, non si vede', nascosta('Dal francese al coreano classico', ['coreano'], { coreano: 'Coreano classico' }));
  controlla('riga dei colli: «mezzo francese» spento non nasconde «francese»', !nascosta('Dal francese al coreano', ['mezzo_francese'], {}));
}

// ------------------------------------------------------------------ azienda

const FINTA = { ragione_sociale: 'Esempio Moda S.r.l.', partita_iva: '12345678903', email: 'info@esempio.it', via: 'Via delle Prove 1', cap: '80078', citta: 'Pozzuoli', provincia: 'na', whatsapp: '333 000 1234', instagram: 'esempio_prova' };
const NOMI = { ragione_sociale: 'Ragione sociale', partita_iva: 'Partita IVA', email: 'Email pubblica', via: 'Indirizzo della sede', cap: 'CAP', citta: 'Città', provincia: 'Provincia', whatsapp: 'WhatsApp', instagram: 'Instagram' };

async function proveAzienda(page, telefono) {
  console.log('\nazienda');
  await page.goto(`${BASE}/gestione/#/sito`);
  const scheda = page.locator('.g-scheda', { hasText: 'Azienda e contatti' });
  await scheda.waitFor();
  const { azienda: prima } = await apiJson(page, 'GET', 'sito');
  controlla('le caselle hanno i dati di adesso', (await casella(scheda, 'Partita IVA').inputValue()) === prima.partita_iva && (await casella(scheda, 'WhatsApp').inputValue()) === prima.whatsapp);
  controlla('tre riquadri: azienda, orari, chiusure', (await page.locator('.g-scheda__titolo').allTextContents()).join('|') === 'Azienda e contatti|Orari della sede|Chiusure');
  controlla('nessuna striscia di lato', await senzaStriscia(page));
  const salva = scheda.locator('button[type=submit]');

  // casi sbagliati
  await casella(scheda, 'Ragione sociale').fill('');
  await premi(salva, telefono);
  controlla('ragione sociale vuota: «Da riempire.» sotto la casella', (await sbaglio(scheda, 'Ragione sociale')) === 'Da riempire.');
  await casella(scheda, 'Ragione sociale').fill(prima.ragione_sociale);
  const prove = [
    ['Partita IVA', '12345678901', /non esiste/],
    ['Partita IVA', '1234567890', /11 cifre/],
    ['Email pubblica', 'info@esempio', /email/i],
    ['CAP', '123', /5 cifre/],
    ['Provincia', 'N1', /2 lettere/],
    ['WhatsApp', '12', /numero/],
    ['Instagram', 'nome con spazi', /profilo/],
  ];
  for (const [etichetta, valore, attesa] of prove) {
    const c = casella(scheda, etichetta), vecchio = await c.inputValue();
    await c.fill(valore);
    await premi(salva, telefono);
    await page.waitForTimeout(400);
    const e = await sbaglio(scheda, etichetta);
    controlla(`${etichetta} «${valore}»: «${e}»`, attesa.test(e) && !(await finestra(page).isVisible()), e);
    await c.fill(vecchio);
  }
  // niente di cambiato: lo dice e non chiede conferme
  await premi(salva, telefono);
  await page.waitForTimeout(500);
  controlla('Salva senza cambiare niente: «Niente da salvare»', /Niente da salvare/.test(await ultimoAvviso(page)) && !(await finestra(page).isVisible()));

  // i dati nuovi: prima e dopo, Annulla non salva
  for (const [k, v] of Object.entries(FINTA)) await casella(scheda, NOMI[k]).fill(v);
  await salva.dblclick();
  await finestra(page).waitFor();
  const voci = await finestra(page).locator('.g-sito-cambi__voce').allTextContents();
  controlla('doppio clic su Salva: una finestra sola', (await page.locator('dialog.g-finestra[open]').count()) === 1);
  // (8: la provincia «na» è la stessa NA di prima)
  controlla(`la conferma mostra prima e dopo (${voci.length} voci)`, voci.length === 8 && voci.some((x) => x.includes(prima.partita_iva) && x.includes('12345678903')), voci.join(' | '));
  if (!telefono) { await page.waitForTimeout(400); await page.screenshot({ path: join(CARTELLA, 'sito-azienda-conferma.png') }); }
  await premi(finestra(page).getByRole('button', { name: 'Annulla' }), telefono);
  await page.waitForTimeout(300);
  controlla('Annulla: niente salvato', (await apiJson(page, 'GET', 'sito')).azienda.partita_iva === prima.partita_iva);
  await premi(salva, telefono);
  await finestra(page).waitFor();
  await premi(finestra(page).getByRole('button', { name: 'Salva' }), telefono);
  await page.waitForTimeout(800);
  const dopo = (await apiJson(page, 'GET', 'sito')).azienda;
  controlla('Salva: salvato com\'è scritto sul sito (provincia in maiuscolo)', dopo.partita_iva === '12345678903' && dopo.provincia === 'NA' && dopo.instagram === 'esempio_prova', JSON.stringify(dopo));
  controlla('la casella mostra la provincia come salvata', (await casella(scheda, 'Provincia').inputValue()) === 'NA');

  // il sito pubblico
  const ok = await aspettaPagina(page, '/', (h) => h.includes('333 000 1234'));
  const casa = await html(page, '/');
  controlla('pagina iniziale: il WhatsApp nuovo (testo e link), il vecchio non c\'è più', ok && casa.includes('wa.me/393330001234') && !/854 ?8712|393338548712/.test(casa));
  controlla('pagina iniziale: Instagram nuovo nel piè di pagina', casa.includes('instagram.com/esempio_prova'));
  const privacy = testoDi(await html(page, '/privacy/'));
  controlla('privacy: ragione sociale, partita IVA e sede nuove', privacy.includes('Esempio Moda S.r.l.') && privacy.includes('12345678903') && privacy.includes('Via delle Prove 1') && !privacy.includes(prima.partita_iva));
  const dove = await html(page, '/dove-siamo/');
  const n = negozio(dove);
  controlla('Dove siamo, dati per Google: indirizzo, telefono, email nuovi', n && n.address?.streetAddress === 'Via delle Prove 1' && n.address?.addressLocality === 'Pozzuoli' && /333 ?000 ?1234/.test(String(n.telephone)) && n.email === 'info@esempio.it', JSON.stringify(n && { a: n.address, t: n.telephone, e: n.email }));
  controlla('Dove siamo: indirizzo nuovo in pagina, mappa che punta alla sede nuova', testoDi(dove).includes('Via delle Prove 1') && /maps[^"']*Via\+delle\+Prove\+1/.test(dove.replace(/&amp;/g, '&')));
  let resti = [];
  for (const p of ['/', '/camicie-su-misura/', '/collezione/', '/chi-siamo/', '/diventa-rivenditore/', '/dove-siamo/', '/privacy/', '/cookie/', '/condizioni-di-vendita/']) {
    const t = await html(page, p);
    for (const vecchio of [prima.partita_iva, prima.via, prima.email, '8548712', '854 8712']) if (t.includes(vecchio)) resti.push(`${p}: ${vecchio}`);
  }
  controlla('in nessuna pagina restano P.IVA, via, email o WhatsApp di prima', !resti.length, resti.join(' | '));
  const reg = await registro(page, 'sito');
  controlla('registro: «Azienda: Partita IVA … → …»', reg.some((f) => /^Azienda: .*Partita IVA .* → 12345678903/.test(f)), reg[0]);

  // Instagram vuoto: sparisce dal sito (piè di pagina e dati per Google)
  if (!telefono) {
    await api(page, 'PUT', 'sito/azienda', { ...prima, instagram: '' });
    const via = await aspettaPagina(page, '/', (h) => !h.includes('instagram.com/'));
    const sameAs = [].concat(negozio(await html(page, '/dove-siamo/'))?.sameAs || []);
    controlla('Instagram vuoto: sparisce dalle pagine e dai dati per Google', via && !sameAs.some((x) => /instagram/.test(x)), JSON.stringify(sameAs));
  }
  // si rimette com'era
  const r = await api(page, 'PUT', 'sito/azienda', prima);
  controlla('rimessa l\'azienda di partenza', r.ok());
  await aspettaPagina(page, '/', (h) => h.includes(prima.whatsapp));
}

// ------------------------------------------------------------------ orari

async function proveOrari(page, telefono) {
  console.log('\norari');
  await page.goto(`${BASE}/gestione/#/sito`);
  const scheda = page.locator('.g-scheda', { hasText: 'Orari della sede' });
  await scheda.locator('.g-orari-giorno').first().waitFor();
  const { orari: { settimana: prima } } = await apiJson(page, 'GET', 'sito');
  const riga = (g) => scheda.locator(`.g-orari-giorno[data-giorno="${g}"]`);
  const ore = (g) => riga(g).locator('input[type=time]');
  const anteprima = () => scheda.locator('.g-orari-anteprima').textContent();
  controlla('sette giorni', (await scheda.locator('.g-orari-giorno').count()) === 7);
  controlla(`sotto, come si legge sul sito: «${await anteprima()}»`, (await anteprima()) === 'Sul sito: Dal lunedì al venerdì, 9:00–18:00');
  controlla('sabato e domenica chiusi', await riga('sab').locator('.g-orari-stato').isVisible() && !(await ore('sab').first().isVisible()) && await riga('dom').locator('.g-orari-stato').isVisible());
  const salva = scheda.locator('button[type=submit]');

  // sabato aperto: prende le ore del venerdì, poi si cambiano
  await premi(riga('sab').locator('[role=switch]'), telefono);
  controlla('sabato aperto: prende le ore del venerdì', (await ore('sab').nth(0).inputValue()) === '09:00' && (await ore('sab').nth(1).inputValue()) === '18:00');
  await ore('sab').nth(0).fill('10:00');
  await ore('sab').nth(1).fill('13:00');
  // lunedì con la pausa
  await premi(riga('lun').getByRole('button', { name: '+ Pausa' }), telefono);
  controlla('+ Pausa: 9:00–13:00 e 15:00–18:00', (await ore('lun').nth(1).inputValue()) === '13:00' && (await ore('lun').nth(2).inputValue()) === '15:00' && (await ore('lun').nth(3).inputValue()) === '18:00');
  await ore('lun').nth(3).fill('19:00');
  controlla(`l'anteprima cambia mentre si scrive: «${await anteprima()}»`, (await anteprima()) === 'Sul sito: Lunedì, 9:00–13:00 e 15:00–19:00 · Dal martedì al venerdì, 9:00–18:00 · Sabato, 10:00–13:00', await anteprima());

  // casi sbagliati
  await ore('mar').nth(1).fill('08:00');
  await premi(salva, telefono);
  await page.waitForTimeout(500);
  let e = await riga('mar').locator('.g-campo__errore').textContent();
  controlla(`martedì chiude prima di aprire: «${e}» sotto martedì`, /dopo quella di apertura/.test(e) && await riga('mar').locator('.g-campo__errore').isVisible());
  await ore('mar').nth(1).fill('18:00');
  controlla('scrivendo, l\'errore se ne va', !(await riga('mar').locator('.g-campo__errore').isVisible()));
  await ore('mer').nth(0).fill('');
  await premi(salva, telefono);
  e = await riga('mer').locator('.g-campo__errore').textContent();
  controlla(`un'ora vuota: «${e}»`, /Scrivi l'ora/.test(e));
  await ore('mer').nth(0).fill('09:00');
  await ore('lun').nth(2).fill('12:00');
  await premi(salva, telefono);
  await page.waitForTimeout(500);
  e = await riga('lun').locator('.g-campo__errore').textContent();
  controlla(`la pausa prima della fine della mattina: «${e}»`, /dopo la pausa/.test(e));
  await ore('lun').nth(2).fill('15:00');
  // tutti chiusi (via API: dalla pagina si spegne un giorno alla volta)
  let r = await api(page, 'PUT', 'sito/orari', { settimana: { lun: [], mar: [], mer: [], gio: [], ven: [], sab: [], dom: [] } });
  controlla('tutti i giorni chiusi: rifiutato', r.status() === 422 && /Almeno un giorno/.test((await r.json()).errore));
  r = await api(page, 'PUT', 'sito/orari', { settimana: { ...prima, lun: [{ apre: '25:00', chiude: '26:00' }] } });
  controlla('un\'ora assurda (25:00): rifiutata', r.status() === 422);

  // Salva, con il doppio clic
  const primaId = (await apiJson(page, 'GET', 'registro?cosa=sito')).voci?.[0]?.id || 0;
  await salva.dblclick();
  await page.waitForTimeout(1200);
  controlla(`Salva: «${await ultimoAvviso(page)}»`, /Salvato/.test(await ultimoAvviso(page)));
  const nuove = ((await apiJson(page, 'GET', 'registro?cosa=sito')).voci || []).filter((v) => v.id > primaId);
  const reg = nuove.map((v) => v.frase).filter((f) => f.startsWith('Orari:'));
  controlla('doppio clic: una modifica sola nel registro', reg.length === 1, reg.join(' | '));
  controlla(`registro: «${reg[0]}»`, reg[0] === 'Orari: lun–ven 9:00–18:00 → lun 9:00–13:00, 15:00–19:00 · mar–ven 9:00–18:00 · sab 10:00–13:00');
  const ok = await aspettaPagina(page, '/dove-siamo/', (h) => testoDi(h).includes('Sabato, 10:00–13:00'));
  const dove = await html(page, '/dove-siamo/');
  controlla('Dove siamo: gli orari nuovi', ok);
  controlla('piè di pagina: gli orari nuovi in breve', testoDi(await html(page, '/')).includes('lun 9:00–13:00, 15:00–19:00 · mar–ven 9:00–18:00 · sab 10:00–13:00'));
  const spec = negozio(dove)?.openingHoursSpecification || [];
  controlla('dati per Google: il sabato 10:00–13:00 e il lunedì in due fasce',
    spec.some((s) => [].concat(s.dayOfWeek).some((d) => /Saturday/.test(d)) && s.opens === '10:00' && s.closes === '13:00')
    && spec.filter((s) => [].concat(s.dayOfWeek).some((d) => /Monday/.test(d))).length === 2, JSON.stringify(spec));
  // togliere la pausa: si chiude all'ora della sera
  await premi(riga('lun').getByRole('button', { name: 'Togli la pausa' }), telefono);
  controlla('Togli la pausa: lunedì 9:00–19:00', (await ore('lun').nth(1).inputValue()) === '19:00');
  if (!telefono) await page.screenshot({ path: join(CARTELLA, 'sito-orari.png'), fullPage: true });
  // «Togli la pausa» cambia le ore da sé, ma conta come scritto a mano: uscendo senza salvare si chiede
  await premi(voceSezione(page, 'ordini', telefono), telefono);
  controlla('«Togli la pausa» e poi un\'altra sezione: chiede prima di uscire', await chiede(page));
  await rispondi(page, 'Esci', telefono);
  controlla('… «Esci»: si cambia sezione', (await hash(page)) === '#/ordini', await hash(page));

  // com'era
  r = await api(page, 'PUT', 'sito/orari', { settimana: prima });
  controlla('rimessi gli orari di partenza', r.ok());
  // «+ Pausa» lo stesso; e tolta di nuovo, le ore tornano com'erano: niente da chiedere
  await page.goto(`${BASE}/gestione/#/sito`);
  await riga('lun').waitFor();
  await premi(riga('lun').getByRole('button', { name: '+ Pausa' }), telefono);
  await premi(voceSezione(page, 'ordini', telefono), telefono);
  controlla('«+ Pausa» e poi un\'altra sezione: chiede prima di uscire', await chiede(page));
  await rispondi(page, 'Resta', telefono);
  controlla('… «Resta»: la pausa resta', (await hash(page)) === '#/sito' && (await ore('lun').nth(2).inputValue()) === '15:00', await hash(page));
  await premi(riga('lun').getByRole('button', { name: 'Togli la pausa' }), telefono);
  await premi(voceSezione(page, 'ordini', telefono), telefono);
  controlla('pausa messa e tolta (le ore com\'erano): un\'altra sezione si apre senza chiedere', !(await chiede(page)) && (await hash(page)) === '#/ordini', await hash(page));
  await rispondi(page, 'Esci', telefono);
}

// ------------------------------------------------------------------ chiusure

async function proveChiusure(page, telefono) {
  console.log('\nchiusure');
  await page.goto(`${BASE}/gestione/#/sito`);
  const scheda = page.locator('.g-scheda', { hasText: 'Chiusure' }).last();
  await scheda.locator('.g-chiusure__aggiungi').waitFor();
  controlla('nessuna chiusura: lo dice', (await scheda.textContent()).includes('Nessuna chiusura in programma'));
  const nuova = async () => { await premi(scheda.getByRole('button', { name: 'Aggiungi una chiusura' }), telefono); await finestra(page).waitFor(); return finestra(page); };

  let f = await nuova();
  controlla('finestra «Nuova chiusura»', (await f.locator('.g-finestra__titolo').textContent()) === 'Nuova chiusura');
  await premi(f.locator('button[type=submit]'), telefono);
  controlla('primo giorno vuoto: «Da riempire.»', (await sbaglio(f, 'Primo giorno')) === 'Da riempire.');
  await casella(f, 'Primo giorno').fill(giorno(-3));
  await premi(f.locator('button[type=submit]'), telefono);
  await page.waitForTimeout(500);
  controlla(`un giorno passato: «${await sbaglio(f, 'Ultimo giorno')}»`, /già passata/.test(await sbaglio(f, 'Ultimo giorno')));
  await casella(f, 'Primo giorno').fill(giorno(5));
  await casella(f, 'Ultimo giorno').fill(giorno(3));
  await premi(f.locator('button[type=submit]'), telefono);
  await page.waitForTimeout(500);
  controlla(`l'ultimo giorno prima del primo: «${await sbaglio(f, 'Ultimo giorno')}»`, /viene dopo il primo/.test(await sbaglio(f, 'Ultimo giorno')));
  await casella(f, 'Primo giorno').fill(giorno(3));
  await casella(f, 'Ultimo giorno').fill(giorno(5));
  await casella(f, 'Perché').fill('Inventario di prova');
  await f.locator('button[type=submit]').dblclick();
  await page.waitForTimeout(900);
  controlla('Aggiungi (doppio clic): la finestra si chiude, una chiusura sola', !(await finestra(page).isVisible()) && (await scheda.locator('.g-chiusure__voce').count()) === 1);
  const voce = await scheda.locator('.g-chiusure__voce').first().textContent();
  controlla(`nell'elenco: «${voce.trim()}»`, /^Chiusi dal(l')? ?\d+/.test(voce.trim()) && voce.includes('Inventario di prova'));

  // un giorno solo
  f = await nuova();
  await casella(f, 'Primo giorno').fill(giorno(20));
  await premi(f.locator('button[type=submit]'), telefono);
  await page.waitForTimeout(800);
  const voci = await scheda.locator('.g-chiusure__voce strong').allTextContents();
  controlla(`un giorno solo: «${voci[1]}»`, voci.length === 2 && /^Chiusi (il|l')/.test(voci[1]), voci.join(' | '));
  // lo stesso periodo due volte: rifiutato
  let r = await api(page, 'POST', 'sito/chiusure', { dal: giorno(20) });
  controlla('la stessa chiusura due volte: rifiutata', r.status() === 422);
  r = await api(page, 'POST', 'sito/chiusure', { dal: giorno(1), al: giorno(500) });
  controlla('più di un anno: rifiutata', r.status() === 422);
  r = await api(page, 'POST', 'sito/chiusure', { dal: giorno(1), frase: '<b>ciao</b>' });
  controlla('con < >: rifiutata', r.status() === 422);

  // il sito pubblico: il riquadro in Dove siamo e i dati per Google
  const ok = await aspettaPagina(page, '/dove-siamo/', (h) => h.includes('Inventario di prova'));
  const dove = await html(page, '/dove-siamo/');
  controlla('Dove siamo: il riquadro delle chiusure, con la frase', ok && /pannello-sede__chiusure[^>]*role="note"/.test(dove));
  const spec = negozio(dove)?.specialOpeningHoursSpecification || [];
  controlla('dati per Google: specialOpeningHoursSpecification con i due periodi', spec.length === 2 && spec[0].validFrom === giorno(3) && spec[0].validThrough === giorno(5) && spec[0].opens === '00:00', JSON.stringify(spec));
  if (!telefono) {
    await page.goto(`${BASE}/dove-siamo/`);
    const riquadro = page.locator('.pannello-sede__chiusure');
    await riquadro.scrollIntoViewIfNeeded().catch(() => {});
    controlla('il riquadro si vede nella pagina', await riquadro.isVisible());
    await riquadro.screenshot({ path: join(CARTELLA, 'sito-chiusura-pagina.png') }).catch(() => {});
    await page.goto(`${BASE}/gestione/#/sito`);
    await scheda.locator('.g-chiusure__voce').first().waitFor();
  }

  // Cambia
  await premi(scheda.locator('.g-chiusure__voce').first().getByRole('button', { name: 'Cambia' }), telefono);
  f = finestra(page);
  await f.waitFor();
  controlla('Cambia: la finestra ha i giorni e la frase', (await casella(f, 'Primo giorno').inputValue()) === giorno(3) && (await casella(f, 'Perché').inputValue()) === 'Inventario di prova');
  await casella(f, 'Perché').fill('Ferie di prova');
  await premi(f.locator('button[type=submit]'), telefono);
  await page.waitForTimeout(800);
  controlla('Cambia: la frase nuova nell\'elenco', (await scheda.locator('.g-chiusure__voce').first().textContent()).includes('Ferie di prova'));
  controlla('Cambia: la frase nuova in Dove siamo', await aspettaPagina(page, '/dove-siamo/', (h) => h.includes('Ferie di prova') && !h.includes('Inventario di prova')));
  // Togli (tutte e due), con la conferma
  for (let i = 0; i < 2; i++) {
    await premi(scheda.locator('.g-chiusure__voce').first().getByRole('button', { name: 'Togli' }), telefono);
    await page.locator('dialog.g-dialogo[open]').waitFor();
    await premi(page.locator('dialog.g-dialogo[open]').getByRole('button', { name: 'Togli' }), telefono);
    await page.waitForTimeout(700);
  }
  controlla('Togli: l\'elenco è vuoto', (await scheda.textContent()).includes('Nessuna chiusura in programma'));
  controlla('Togli: Dove siamo senza riquadro', await aspettaPagina(page, '/dove-siamo/', (h) => !h.includes('pannello-sede__chiusure')));
  const reg = await registro(page, 'sito');
  controlla('registro: aggiunta, cambiata, tolta', reg.some((x) => x.startsWith('Chiusura aggiunta: Chiusi dal')) && reg.some((x) => x.startsWith('Chiusura cambiata:')) && reg.some((x) => x.startsWith('Chiusura tolta:')), reg.slice(0, 4).join(' | '));
}

// ------------------------------------------------------------------ pagine del sito (testi)
// (tutti i testi insieme, «Tutte le pagine», le legali, i controlli e il testo da ricontrollare: tools/prova-gestione-testi.js)

const riga = (page, id) => page.locator(`.g-testo[data-testo="${id}"]`);
// (come il Worker accorcia i testi nel registro)
const breve = (s, n = 60) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** Tocca la riga di un testo e aspetta la sua finestra. */
async function apriTesto(page, id, telefono) {
  // (dopo un salvataggio la pagina rilegge i testi e rifà le righe: una riga presa un attimo prima può sparire)
  for (let i = 0; ; i++) {
    try {
      await riga(page, id).scrollIntoViewIfNeeded();
      await premi(riga(page, id), telefono);
      break;
    } catch (e) { if (i >= 2 || !/not attached|detached/i.test(String(e?.message))) throw e; await page.waitForTimeout(300); }
  }
  await finestra(page).waitFor();
  return finestra(page);
}
const errDi = async (f) => ((await f.locator('.g-campo__errore:not([hidden])').first().textContent({ timeout: 2000 }).catch(() => '')) || '').trim();

async function proveTesti(page, telefono) {
  console.log('\npagine del sito');
  await page.goto(`${BASE}/gestione/#/testi`);
  await page.locator('.g-elenco__voce').first().waitFor();
  const indice = await apiJson(page, 'GET', 'sito/testi');
  const schede = await page.locator('.g-scheda__titolo').allTextContents();
  controlla('indice: le pagine per gruppi', schede.join('|') === 'Le pagine|Parti comuni|Pagine di servizio|Pagine legali' && (await page.locator('.g-elenco__voce').count()) === indice.pagine.length, schede.join('|'));
  controlla('nessuna striscia di lato', await senzaStriscia(page));
  await premi(page.locator('.g-elenco__voce', { hasText: 'Pagina iniziale' }).first().locator('a'), telefono);
  await page.locator('.g-testo').first().waitFor();
  const home = (await apiJson(page, 'GET', 'sito/testi/home')).pagina;
  const testi = [...home.google, ...home.sezioni.flatMap((s) => s.testi)];
  controlla(`Pagina iniziale: ${testi.length} testi, una riga ciascuno`, (await page.locator('.g-testo').count()) === testi.length);
  controlla('«Apri la pagina» porta alla pagina', (await page.getByRole('link', { name: /Apri la pagina/ }).getAttribute('href')) === '/');
  const t = home.google.find((x) => x.id === 'home:meta.titolo');
  const partenza = t.valore;
  let f = await apriTesto(page, t.id, telefono);
  const titolo = f.locator('textarea');
  const salva = f.locator('button[type=submit]');
  controlla(`il titolo di adesso: «${partenza}», contatore ${await f.locator('.g-testi-conta').textContent()}`, (await titolo.inputValue()) === partenza);
  // il titolo in una casella che va a capo e cresce: lungo, si rilegge intero; Invio salva e non va a capo
  await titolo.fill('Camicie su misura e abbigliamento uomo, un titolo lungo per rileggerlo tutto · Endero');
  const misura = await titolo.evaluate((x) => ({ tag: x.tagName, intera: x.scrollHeight <= x.clientHeight + 1, alta: x.clientHeight }));
  controlla(`Titolo su Google: una casella che va a capo e si legge intera (${misura.alta} px)`, misura.tag === 'TEXTAREA' && misura.intera && (!telefono || misura.alta > 60));
  await titolo.press('End');
  await titolo.press('Enter');
  controlla('Invio nel titolo: niente a capo, prova a salvare (troppo lungo: lo dice)', !(await titolo.inputValue()).includes('\n') && /Al più 60/.test(await errDi(f)));

  // casi sbagliati
  await titolo.fill('x'.repeat(61) + ' Endero');
  controlla('troppo lungo: il contatore diventa rosso', await f.locator('.g-testi-conta--fuori').isVisible());
  await premi(salva, telefono);
  controlla(`troppo lungo: «${await errDi(f)}»`, /Al più 60/.test(await errDi(f)));
  await titolo.fill('');
  await premi(salva, telefono);
  controlla('vuoto: «Da riempire.»', (await errDi(f)) === 'Da riempire.');
  await titolo.fill('Camicie su misura di prova');
  await premi(salva, telefono);
  controlla(`senza «Endero»: «${await errDi(f)}»`, /Endero/.test(await errDi(f)));
  await titolo.fill('<b>Endero</b> prova');
  await premi(salva, telefono);
  controlla('con < >: rifiutato', /senza < e >/.test(await errDi(f)));
  // un titolo uguale a quello di un'altra pagina (lo dice il Worker)
  const altro = (await apiJson(page, 'GET', 'sito/testi/su-misura')).pagina.google.find((x) => x.id === 'su-misura:meta.titolo').valore;
  await titolo.fill(altro);
  await premi(salva, telefono);
  await page.waitForTimeout(500);
  controlla(`un titolo che c'è già: «${await errDi(f)}»`, /c'è già/.test(await errDi(f)));

  // Salva (doppio clic): il titolo della pagina cambia
  await titolo.fill('Camicie su misura di prova · Endero');
  await salva.dblclick();
  await f.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  controlla(`Salva: «${await ultimoAvviso(page)}», la finestra si chiude`, /Salvato/.test(await ultimoAvviso(page)) && !(await f.isVisible()));
  await riga(page, t.id).locator('.g-pillola', { hasText: 'Cambiato' }).waitFor({ timeout: 4000 }).catch(() => {});
  controlla('la riga dice «Cambiato»', (await riga(page, t.id).locator('.g-pillola', { hasText: 'Cambiato' }).count()) === 1);
  const ok = await aspettaPagina(page, '/', (h) => titoloDi(h) === 'Camicie su misura di prova · Endero');
  controlla('pagina iniziale: il titolo nuovo nella scheda del browser', ok, titoloDi(await html(page, '/')));
  // la riga sotto il titolo, nella sezione in cima
  const sotto = home.sezioni.find((s) => s.id === 'eroe').testi.find((x) => x.id === 'home:eroe.sottotitolo');
  f = await apriTesto(page, sotto.id, telefono);
  await f.locator('textarea').fill('Una riga di prova sotto il titolo');
  await premi(f.locator('button[type=submit]'), telefono);
  await f.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  controlla('pagina iniziale: la riga nuova sotto il titolo', await aspettaPagina(page, '/', (h) => testoDi(h).includes('Una riga di prova sotto il titolo')));
  let reg = await registro(page, 'sito');
  controlla(`registro: «${reg[0]}»`, reg[0] === `Testo «Pagina iniziale · In cima, sul video · Riga sotto il titolo»: «${breve(sotto.valore)}» → «Una riga di prova sotto il titolo»`
    && reg[1] === `Testo «Pagina iniziale · Come appare su Google · Titolo su Google»: «${breve(partenza)}» → «Camicie su misura di prova · Endero»`, reg.slice(0, 2).join(' | '));
  if (!telefono) await page.screenshot({ path: join(CARTELLA, 'sito-testi.png'), fullPage: true });
  // indietro alla partenza: «Torna al testo di partenza» conta come scritto a mano (chiudendo senza salvare si chiede)
  f = await apriTesto(page, t.id, telefono);
  await premi(f.getByRole('button', { name: 'Torna al testo di partenza' }), telefono);
  await premi(f.getByRole('button', { name: 'Chiudi' }), telefono);
  controlla('«Torna al testo di partenza» e poi la X: chiede prima di chiudere', await chiede(page));
  await rispondi(page, 'Resta', telefono);
  controlla('… «Resta»: la finestra resta, con il testo di partenza nella casella', await f.isVisible() && (await f.locator('textarea').inputValue()) === partenza);
  await premi(f.locator('button[type=submit]'), telefono);
  await f.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  await riga(page, t.id).locator('.g-pillola', { hasText: 'Cambiato' }).waitFor({ state: 'detached', timeout: 4000 }).catch(() => {});
  f = await apriTesto(page, sotto.id, telefono);
  await premi(f.getByRole('button', { name: 'Torna al testo di partenza' }), telefono);
  await premi(f.locator('button[type=submit]'), telefono);
  await f.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  controlla('di nuovo il testo di partenza sulla pagina', await aspettaPagina(page, '/', (h) => titoloDi(h) === partenza && testoDi(h).includes(sotto.valore.replace(/\s+/g, ' '))));
  await premi(voceSezione(page, 'ordini', telefono), telefono);
  controlla('salvato: un\'altra sezione si apre senza chiedere', !(await chiede(page)) && (await hash(page)) === '#/ordini', await hash(page));
  await rispondi(page, 'Esci', telefono);

  if (telefono) return;
  // virgolette e & in una descrizione: la pagina resta giusta
  const strana = 'Camicie "su misura" & abbigliamento uomo: una descrizione di prova con le virgolette e la e commerciale.';
  let r = await api(page, 'PUT', 'sito/testi', { valori: { 'home:meta.descrizione': strana } });
  const conVirgolette = r.ok() && await aspettaPagina(page, '/', (h) => h.includes('name="description" content="Camicie &quot;su misura&quot; &amp; abbigliamento'));
  controlla('virgolette e & nella descrizione: scritte bene nella pagina', conVirgolette);
  r = await api(page, 'PUT', 'sito/testi', { valori: { 'home:meta.descrizione': null } });
  const dopo = await apiJson(page, 'GET', 'sito/testi');
  controlla('tutto di nuovo come in partenza', r.ok() && dopo.pagine.every((p) => !p.cambiati));
}

// ------------------------------------------------------------------ domande frequenti

async function proveDomande(page, telefono) {
  console.log('\ndomande frequenti');
  await page.goto(`${BASE}/gestione/#/testi/domande/su-misura`);
  await page.locator('.g-domande__voce').first().waitFor();
  const partenza = (await apiJson(page, 'GET', 'sito/domande')).pagine.find((p) => p.id === 'su-misura').voci;
  controlla(`Su misura: ${partenza.length} domande, come sulla pagina`, (await page.locator('.g-domande__voce').count()) === partenza.length);
  controlla('la prima non sale, l\'ultima non scende', await page.locator('.g-domande__voce').first().locator('[data-su]').isDisabled() && await page.locator('.g-domande__voce').last().locator('[data-giu]').isDisabled());
  controlla('nessuna striscia di lato', await senzaStriscia(page));

  // Aggiungi: casi sbagliati, poi una buona
  await premi(page.getByRole('button', { name: 'Aggiungi una domanda', exact: true }), telefono);
  let f = finestra(page);
  await f.waitFor();
  await premi(f.locator('button[type=submit]'), telefono);
  controlla('domanda vuota: «Da riempire.»', (await sbaglio(f, 'Domanda')) === 'Da riempire.');
  await casella(f, 'Domanda').fill('Eh?');
  await casella(f, 'Risposta').fill('Una risposta di prova.');
  await premi(f.locator('button[type=submit]'), telefono);
  await page.waitForTimeout(500);
  controlla(`domanda troppo corta: «${await sbaglio(f, 'Domanda')}» sotto la sua casella`, /da 5 a 200/.test(await sbaglio(f, 'Domanda')));
  await casella(f, 'Domanda').fill('Posso fare una domanda di prova?');
  await casella(f, 'Risposta').fill('Sì: questa è la risposta di prova, che arriva subito sulla pagina.');
  await f.locator('button[type=submit]').dblclick();
  await page.waitForTimeout(1000);
  controlla('Aggiungi (doppio clic): una domanda in più, in fondo', (await page.locator('.g-domande__voce').count()) === partenza.length + 1
    && (await page.locator('.g-domande__domanda').last().textContent()) === 'Posso fare una domanda di prova?');
  let ok = await aspettaPagina(page, '/camicie-su-misura/', (h) => h.includes('Posso fare una domanda di prova?'));
  let h = await html(page, '/camicie-su-misura/');
  controlla('la pagina ha la domanda nuova, e anche i dati per Google (FAQPage)', ok && (faq(h)?.mainEntity || []).some((q) => q.name === 'Posso fare una domanda di prova?'));

  // ↑ con il doppio clic: sale di un posto solo
  const ultima = page.locator('.g-domande__voce').last();
  await ultima.locator('[data-su]').dblclick();
  await page.waitForTimeout(1200);
  const ordine = await page.locator('.g-domande__domanda').allTextContents();
  controlla('↑ (doppio clic): sale di un posto', ordine[ordine.length - 2] === 'Posso fare una domanda di prova?', ordine.slice(-3).join(' | '));
  ok = await aspettaPagina(page, '/camicie-su-misura/', (x) => {
    const q = (faq(x)?.mainEntity || []).map((m) => m.name);
    return q.indexOf('Posso fare una domanda di prova?') === q.length - 2;
  });
  controlla('anche sulla pagina e nei dati per Google è penultima', ok);

  // Cambia la risposta
  await premi(page.locator('.g-domande__voce', { hasText: 'Posso fare una domanda di prova?' }).getByRole('button', { name: 'Cambia' }), telefono);
  f = finestra(page);
  await f.waitFor();
  await casella(f, 'Risposta').fill('Risposta cambiata di prova.');
  await premi(f.locator('button[type=submit]'), telefono);
  ok = await aspettaPagina(page, '/camicie-su-misura/', (x) => x.includes('Risposta cambiata di prova.'));
  controlla('Cambia: la risposta nuova sulla pagina', ok);
  // Togli, con la conferma
  await premi(page.locator('.g-domande__voce', { hasText: 'Posso fare una domanda di prova?' }).getByRole('button', { name: 'Togli' }), telefono);
  await page.locator('dialog.g-dialogo[open]').waitFor();
  await premi(page.locator('dialog.g-dialogo[open]').getByRole('button', { name: 'Togli' }), telefono);
  await page.waitForTimeout(800);
  controlla('Togli: di nuovo quelle di partenza', (await page.locator('.g-domande__voce').count()) === partenza.length);
  ok = await aspettaPagina(page, '/camicie-su-misura/', (x) => !x.includes('Posso fare una domanda di prova?'));
  controlla('Togli: sparisce dalla pagina', ok);
  let reg = await registro(page, 'sito');
  controlla('registro: aggiunta, ordine, risposta, tolta', ['aggiunta «Posso', 'cambiato l\'ordine', 'cambiata la risposta', 'tolta «Posso'].every((x) => reg.some((f2) => f2.startsWith('Domande Su misura: ') && f2.includes(x))), reg.slice(0, 5).join(' | '));
  // lo stesso ordine di partenza conta come «di partenza»: niente «Torna alle domande di partenza»
  controlla('tornate uguali alla partenza: niente «Torna alle domande di partenza», niente salvato', !(await page.getByRole('button', { name: 'Torna alle domande di partenza' }).isVisible())
    && !(await apiJson(page, 'GET', 'sito/domande')).pagine.find((p) => p.id === 'su-misura').cambiate);

  if (telefono) return;
  // le domande del configuratore hanno un link sotto una risposta: cambiando la domanda il link resta
  await page.goto(`${BASE}/gestione/#/testi/domande/configuratore`);
  await page.locator('.g-domande__voce').first().waitFor();
  const conf = (await apiJson(page, 'GET', 'sito/domande')).pagine.find((p) => p.id === 'configuratore').voci;
  const i = conf.findIndex((v) => v.link);
  await page.locator('.g-domande__voce').nth(i).getByRole('button', { name: 'Cambia' }).click();
  f = finestra(page);
  await f.waitFor();
  controlla('la finestra ha il link scelto nella tendina, con la sua scritta', (await f.locator('select').inputValue()) === conf[i].link.href && (await casella(f, 'Scritta del link').inputValue()) === conf[i].link.testo);
  await casella(f, 'Domanda').fill('Domanda col link, di prova?');
  await f.locator('button[type=submit]').click();
  ok = await aspettaPagina(page, '/camicie-su-misura/configuratore/', (x) => x.includes('Domanda col link, di prova?'));
  h = await html(page, '/camicie-su-misura/configuratore/');
  controlla('configuratore: la domanda cambiata, con il suo link', ok && h.includes(`href="${conf[i].link.href}"`));
  // tutte tolte: la pagina resta senza la sezione e senza i dati per Google (FAQPage)
  let r = await api(page, 'PUT', 'sito/domande/configuratore', { voci: [] });
  ok = r.ok() && await aspettaPagina(page, '/camicie-su-misura/configuratore/', (x) => !faq(x) && !x.includes('configura__sotto'));
  controlla('nessuna domanda: salvato, sul configuratore niente sezione e niente FAQPage', ok);
  r = await api(page, 'PUT', 'sito/domande/configuratore', { voci: [{ domanda: 'Un link fuori dal sito?', risposta: 'Non si può mettere.', link: { testo: 'Altrove', href: 'https://esempio.it/' } }] });
  controlla('un link fuori dal sito: rifiutato', r.status() === 422);
  // «//…» il browser lo legge come un altro sito (//localhost/x è https://localhost/x): rifiutato anche lui
  for (const href of ['//localhost/x', '//3627734734/', '//esempio.it/#domande']) {
    r = await api(page, 'PUT', 'sito/domande/configuratore', { voci: [{ domanda: 'Un link con due barre?', risposta: 'Non si può mettere.', link: { testo: 'Altrove', href } }] });
    controlla(`un link «${href}»: rifiutato`, r.status() === 422);
  }
  // dopo i salvataggi, con le pagine fatte dal Worker, i vecchi indirizzi portano ancora alle pagine nuove (301)
  for (const [da, a] of [['/storia', '/chi-siamo/'], ['/cultura-e-artigianato/', '/chi-siamo/'], ['/configuratore', '/camicie-su-misura/configuratore/'], ['/contact-us', '/dove-siamo/']]) {
    const v = await page.request.get(`${BASE}${da}`, { maxRedirects: 0 });
    controlla(`dopo un salvataggio ${da} porta ancora a ${a} (301)`, v.status() === 301 && new URL(v.headers().location, BASE).pathname === a, `${v.status()} ${v.headers().location}`);
  }
  r = await api(page, 'PUT', 'sito/domande/configuratore', { voci: Array.from({ length: 31 }, (_, k) => ({ domanda: `Domanda numero ${k}?`, risposta: 'Risposta di prova.' })) });
  controlla('31 domande: troppe', r.status() === 422);
  // Torna alle domande di partenza
  await page.getByRole('button', { name: 'Torna alle domande di partenza' }).click();
  await page.locator('dialog.g-dialogo[open]').getByRole('button', { name: 'Torna' }).click();
  await page.waitForTimeout(800);
  ok = await aspettaPagina(page, '/camicie-su-misura/configuratore/', (x) => !x.includes('Domanda col link, di prova?') && x.includes(conf[i].domanda.replace(/'/g, '&#39;')) || testoDi(x).includes(conf[i].domanda));
  controlla('«Torna alle domande di partenza»: la pagina com\'era', ok && !(await page.getByRole('button', { name: 'Torna alle domande di partenza' }).isVisible()));
  reg = await registro(page, 'sito');
  controlla('registro: «Domande Configuratore: tornate quelle di partenza»', reg[0] === 'Domande Configuratore: tornate quelle di partenza', reg[0]);

  // Prezzo di partenza e risposte: una risposta cambiata dopo un prezzo nuovo segue anche i prezzi dopo, sulla
  // pagina e nei dati per Google (revisione del 2026-12-09: restava per sempre al prezzo di quando era stata salvata)
  const QUANTO = 'Quanto costa una camicia su misura?';
  const prezzoDiPartenza = async (euro) => {
    await page.goto(`${BASE}/gestione/#/configuratore`);
    await page.locator('.g-schermata .g-modulo').waitFor();
    const c = casella(page, 'Prezzo di partenza');
    await c.click();
    await c.fill('');
    await c.pressSequentially(String(euro), { delay: 10 });
    await page.locator('.g-schermata .g-modulo button[type=submit]').click();
    await finestra(page).waitFor();
    await finestra(page).getByRole('button', { name: 'Salva' }).click();
    await finestra(page).waitFor({ state: 'detached' }).catch(() => {});
    const fine = Date.now() + 5000;
    while (Date.now() < fine && (await apiJson(page, 'GET', 'configuratore/prezzi')).valori?.base !== euro * 100) await attendi(200);
  };
  const risposta = async () => ((await page.locator('.g-domande__voce', { hasText: QUANTO }).locator('.g-domande__risposta').textContent()) || '').trim();
  const sullaPagina = (x, frase) => testoDi(x).includes(frase) && (faq(x)?.mainEntity || []).some((q) => q.name === QUANTO && q.acceptedAnswer?.text === frase);
  await prezzoDiPartenza(85);
  await page.goto(`${BASE}/gestione/#/testi/domande/su-misura`);
  await page.locator('.g-domande__voce').first().waitFor();
  controlla(`prezzo di partenza 85 €: l'elenco dice «${await risposta()}»`, (await risposta()) === 'A partire da 85 €.');
  await page.locator('.g-domande__voce', { hasText: QUANTO }).getByRole('button', { name: 'Cambia' }).click();
  f = finestra(page);
  await f.waitFor();
  controlla('… e anche «Cambia la domanda»', (await casella(f, 'Risposta').inputValue()) === 'A partire da 85 €.', await casella(f, 'Risposta').inputValue());
  controlla('… con la riga «Scrivi «A partire da 85 €» e il prezzo seguirà quello della camicia.»', (await f.locator('.g-campo__aiuto', { hasText: 'A partire da 85 €' }).count()) === 1);
  await casella(f, 'Risposta').click();
  await casella(f, 'Risposta').press('End');
  await casella(f, 'Risposta').pressSequentially(' IVA inclusa.', { delay: 10 });
  await f.locator('button[type=submit]').click();
  ok = await aspettaPagina(page, '/camicie-su-misura/', (x) => sullaPagina(x, 'A partire da 85 €. IVA inclusa.'));
  controlla('risposta cambiata: «A partire da 85 €. IVA inclusa.» sulla pagina e nei dati per Google', ok);
  const salvate = (await apiJson(page, 'GET', 'sito/domande')).pagine.find((p) => p.id === 'su-misura');
  controlla('… salvata come cambiata, e il backoffice la legge con il prezzo', salvate.cambiate && salvate.voci.some((v) => v.risposta === 'A partire da 85 €. IVA inclusa.'));
  await prezzoDiPartenza(90);
  ok = await aspettaPagina(page, '/camicie-su-misura/', (x) => sullaPagina(x, 'A partire da 90 €. IVA inclusa.'));
  h = await html(page, '/camicie-su-misura/');
  controlla('prezzo di partenza 90 €: la risposta cambiata dice «A partire da 90 €. IVA inclusa.», anche per Google', ok && !testoDi(h).includes('da 85 €') && !h.includes('{prezzo}'));
  await page.goto(`${BASE}/gestione/#/testi/domande/su-misura`);
  await page.locator('.g-domande__voce').first().waitFor();
  controlla(`… e l'elenco del backoffice: «${await risposta()}»`, (await risposta()) === 'A partire da 90 €. IVA inclusa.');
  reg = await registro(page, 'sito');
  controlla('registro: la risposta cambiata, con il prezzo e senza il segnaposto', reg.some((x) => x.startsWith('Domande Su misura: cambiata la risposta')) && !reg.some((x) => x.includes('{prezzo}')), reg.slice(0, 3).join(' | '));
  // riscritta senza «A partire da 90 €» la cifra non seguirebbe più il prezzo: si chiede prima, e «Torna a scrivere» non salva
  await page.locator('.g-domande__voce', { hasText: QUANTO }).getByRole('button', { name: 'Cambia' }).click();
  f = finestra(page);
  await f.waitFor();
  await casella(f, 'Risposta').fill('Costa 90 €, IVA inclusa.');
  await f.locator('button[type=submit]').click();
  const chiede = page.locator('dialog.g-dialogo[open]', { hasText: 'Il prezzo non seguirà più quello della camicia.' });
  controlla('risposta riscritta con «Costa 90 €»: «Il prezzo non seguirà più quello della camicia.»', await chiede.waitFor({ timeout: 4000 }).then(() => true, () => false)
    && (await chiede.textContent()).includes('A partire da 90 €'));
  await chiede.getByRole('button', { name: 'Torna a scrivere' }).click();
  await page.waitForTimeout(400);
  controlla('… «Torna a scrivere»: la finestra resta, la frase sotto la risposta, niente salvato', await f.isVisible()
    && /A partire da 90 €/.test(await f.locator('.g-campo__errore:not([hidden])').first().textContent().catch(() => ''))
    && (await apiJson(page, 'GET', 'sito/domande')).pagine.find((p) => p.id === 'su-misura').voci.some((v) => v.risposta === 'A partire da 90 €. IVA inclusa.'));
  await casella(f, 'Risposta').fill('A partire da 90 €. IVA inclusa.');
  await f.locator('button[type=submit]').click();
  await f.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  controlla('… riscritta con «A partire da 90 €»: si salva senza chiedere', !(await f.isVisible()) && !(await chiede.isVisible()));
  // la pagina delle domande aperta da prima che il prezzo cambi (revisione del codice, 2026-12-09): spostando una domanda
  // torna la cifra vecchia, che deve restare prezzo e non diventare testo fisso
  const prezzoDaApi = async (base) => {
    const p = await apiJson(page, 'GET', 'configuratore/prezzi');
    const inEuro = new Set(p.voci.filter((v) => v.tipo === 'euro').map((v) => v.nome));
    const r = await api(page, 'PUT', 'configuratore/prezzi', Object.fromEntries(Object.entries(p.valori).map(([k, v]) => [k, k === 'base' ? base : inEuro.has(k) ? v / 100 : v])));
    return r.ok();
  };
  controlla('prezzo di partenza cambiato a 95 € con la pagina delle domande ancora aperta', await prezzoDaApi(95));
  await premi(page.locator('.g-domande__voce').first().locator('[data-giu]'), telefono);
  await page.locator('.g-avviso', { hasText: 'Spostata' }).first().waitFor({ timeout: 5000 }).catch(() => {});
  controlla(`… spostata una domanda: l'elenco dice «${await risposta()}»`, (await risposta()) === 'A partire da 95 €. IVA inclusa.');
  ok = await aspettaPagina(page, '/camicie-su-misura/', (x) => sullaPagina(x, 'A partire da 95 €. IVA inclusa.'));
  controlla('… e la pagina pubblica «A partire da 95 €. IVA inclusa.»', ok);
  controlla('… e segue ancora il prezzo (90 €)', await prezzoDaApi(90) && await aspettaPagina(page, '/camicie-su-misura/', (x) => sullaPagina(x, 'A partire da 90 €. IVA inclusa.')));
  await page.reload();
  await page.locator('.g-domande__voce').first().waitFor();
  await premi(page.locator('.g-domande__voce').nth(1).locator('[data-su]'), telefono);
  await page.waitForTimeout(800);
  // tutto com'era: le domande di partenza, poi i prezzi
  await page.getByRole('button', { name: 'Torna alle domande di partenza' }).click();
  await page.locator('dialog.g-dialogo[open]').getByRole('button', { name: 'Torna' }).click();
  await page.waitForTimeout(800);
  controlla('domande di partenza con il prezzo a 90 €: «A partire da 90 €.»', (await risposta()) === 'A partire da 90 €.' && await aspettaPagina(page, '/camicie-su-misura/', (x) => sullaPagina(x, 'A partire da 90 €.')));
  const pr = await apiJson(page, 'GET', 'configuratore/prezzi');
  const euro = new Set(pr.voci.filter((v) => v.tipo === 'euro').map((v) => v.nome));
  await api(page, 'PUT', 'configuratore/prezzi', Object.fromEntries(Object.entries(pr.predefiniti).map(([k, v]) => [k, euro.has(k) ? v / 100 : v])));
  ok = await aspettaPagina(page, '/camicie-su-misura/', (x) => sullaPagina(x, 'A partire da 80 €.'));
  controlla('prezzi di partenza: di nuovo «A partire da 80 €.»', ok);
}

// ------------------------------------------------------------------ codici sconto

/** Prova un codice come il configuratore (/api/codice): vero se vale. */
async function valePerIlSito(page, codice) {
  const r = await page.request.post(`${BASE}/api/codice`, { headers: { Origin: BASE }, data: { codice, email: 'cliente@esempio.it' } });
  const j = await r.json().catch(() => ({}));
  return j.ok === true;
}

async function proveCodici(page, telefono) {
  console.log('\ncodici sconto');
  await page.goto(`${BASE}/gestione/#/codici`);
  await page.locator('.g-elenco__voce').first().waitFor();
  const riga = (c) => page.locator('.g-elenco__voce', { has: page.locator('.g-sconti-nome', { hasText: new RegExp(`^${c}$`) }) });
  const esempio = await riga('ESEMPIO10').textContent();
  controlla(`ESEMPIO10: «${esempio}»`, /−10%/.test(esempio) && /3 su 5/.test(esempio) && /Attivo/.test(esempio));
  controlla('nei «Attivi» non ci sono lo scaduto e lo spento', !(await riga('SCADUTO-ESEMPIO').count()) && !(await riga('SPENTO-ESEMPIO').count()));
  await premi(page.getByRole('tab', { name: /Non attivi/ }), telefono);
  controlla('«Non attivi»: scaduto e spento, con la loro pillola', /Scaduto/.test(await riga('SCADUTO-ESEMPIO').textContent()) && /Spento/.test(await riga('SPENTO-ESEMPIO').textContent()));
  await premi(page.getByRole('tab', { name: /Attivi/ }).first(), telefono);
  controlla('EURO15-ESEMPIO: importo, scadenza e spesa minima', /−15\s€/.test(await riga('EURO15-ESEMPIO').textContent()) && /da 100\s€ di spesa/.test(await riga('EURO15-ESEMPIO').textContent()));
  controlla('nessuna striscia di lato', await senzaStriscia(page));
  if (!telefono) await page.screenshot({ path: join(CARTELLA, 'sito-codici.png'), fullPage: true });

  // Nuovo codice: casi sbagliati
  const nuovo = async () => { await premi(page.getByRole('button', { name: 'Nuovo codice' }), telefono); await finestra(page).waitFor(); return finestra(page); };
  // «Genera un codice» scrive il codice da sé, ma conta come scritto a mano: la X chiede prima di chiudere
  let f = await nuovo();
  await premi(f.getByRole('button', { name: 'Genera un codice' }), telefono);
  await premi(f.getByRole('button', { name: 'Chiudi' }), telefono);
  controlla('«Genera un codice» e poi la X: chiede prima di chiudere', await chiede(page));
  await rispondi(page, 'Esci', telefono);
  await finestra(page).waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
  controlla('… «Esci»: la finestra si chiude', !(await page.locator('dialog.g-finestra[open]').count()));
  f = await nuovo();
  const crea = f.locator('button[type=submit]');
  await premi(crea, telefono);
  controlla('codice vuoto: «Da riempire.»', (await sbaglio(f, 'Codice')) === 'Da riempire.');
  await casella(f, 'Codice').fill('ab');
  await premi(crea, telefono);
  controlla(`codice di 2 lettere: «${await sbaglio(f, 'Codice')}»`, /Da 3 a 24/.test(await sbaglio(f, 'Codice')));
  await casella(f, 'Codice').fill('prova nuova');
  controlla(`il codice si scrive in maiuscolo e senza spazi: «${await casella(f, 'Codice').inputValue()}»`, (await casella(f, 'Codice').inputValue()) === 'PROVANUOVA');
  await casella(f, 'Codice').fill('esempio10');
  await casella(f, 'Quanto').fill('10');
  await premi(crea, telefono);
  await page.waitForTimeout(500);
  controlla(`un codice che c'è già: «${await sbaglio(f, 'Codice')}»`, /c'è già/.test(await sbaglio(f, 'Codice')));
  await premi(f.getByRole('button', { name: 'Genera un codice' }), telefono);
  const generato = await casella(f, 'Codice').inputValue();
  controlla(`«Genera un codice»: ${generato}`, /^[A-HJ-NP-Z2-9]{8}$/.test(generato));
  await casella(f, 'Quanto').fill('150');
  await premi(crea, telefono);
  await page.waitForTimeout(500);
  controlla(`150%: «${await sbaglio(f, 'Quanto')}»`, /Da 1 a 100/.test(await sbaglio(f, 'Quanto')));
  await casella(f, 'Quanto').fill('');
  await premi(crea, telefono);
  controlla(`sconto vuoto: «${await sbaglio(f, 'Quanto')}»`, /percentuale/.test(await sbaglio(f, 'Quanto')));
  await casella(f, 'Sconto').selectOption('importo');
  controlla('importo fisso: la casella diventa «Quanto (€)»', /Quanto \(€\)/.test(await campo(f, 'Quanto').locator('.g-campo__etichetta').textContent()));
  await casella(f, 'Quanto').fill('0');
  await premi(crea, telefono);
  await page.waitForTimeout(500);
  controlla(`importo 0 €: «${await sbaglio(f, 'Quanto')}»`, /importo/.test(await sbaglio(f, 'Quanto')));
  await casella(f, 'Quanto').fill('5000');
  await premi(crea, telefono);
  await page.waitForTimeout(500);
  controlla(`importo 5.000 €: «${await sbaglio(f, 'Quanto')}»`, /1\.?000/.test(await sbaglio(f, 'Quanto')));
  await casella(f, 'Quanto').fill('12,50');
  await casella(f, 'Usi in tutto').fill('-3');
  await premi(crea, telefono);
  await page.waitForTimeout(500);
  controlla(`usi -3: «${await sbaglio(f, 'Usi in tutto')}»`, /numero intero/.test(await sbaglio(f, 'Usi in tutto')));
  await casella(f, 'Usi in tutto').fill('3');
  await casella(f, 'Spesa minima').fill('tanti');
  await premi(crea, telefono);
  await page.waitForTimeout(500);
  controlla(`spesa minima «tanti»: «${await sbaglio(f, 'Spesa minima')}»`, /importo/.test(await sbaglio(f, 'Spesa minima')));
  await casella(f, 'Spesa minima').fill('50');
  await casella(f, 'Vale fino al').fill(giorno(-1));
  await premi(crea, telefono);
  await page.waitForTimeout(500);
  controlla(`scadenza ieri: «${await sbaglio(f, 'Vale fino al')}»`, /già passato/.test(await sbaglio(f, 'Vale fino al')));
  await casella(f, 'Vale fino al').fill(giorno(30));
  await premi(campo(f, 'Uno per cliente').locator('[role=switch]'), telefono);
  await casella(f, 'Nota').fill('Creato dalla prova');
  await crea.dblclick();
  await page.waitForTimeout(1200);
  controlla('Crea (doppio clic): la finestra si chiude, nessun errore', !(await finestra(page).isVisible()) && !(await page.locator('.g-avviso--errore').count()));
  const lista = await apiJson(page, 'GET', 'codici');
  const k = lista.codici.find((x) => x.codice === generato);
  controlla('creato com\'era scritto', k && k.tipo === 'importo' && k.valore === 1250 && k.usi_massimi === 3 && k.spesa_minima === 5000 && k.uno_per_cliente && k.scadenza === giorno(30) && k.nota === 'Creato dalla prova', JSON.stringify(k));
  controlla('una volta sola', lista.codici.filter((x) => x.codice === generato).length === 1);
  const testo = await riga(generato).textContent();
  controlla(`nell'elenco: «${testo}»`, /−12,50\s€/.test(testo) && /uno per cliente/.test(testo) && /0 su 3/.test(testo));
  // il sito lo accetta
  controlla('il configuratore lo accetta (/api/codice)', await valePerIlSito(page, generato));

  // Cambia: da importo a percentuale serve il valore nuovo
  await premi(riga(generato).locator('.g-elenco__tocca'), telefono);
  f = finestra(page);
  await f.waitFor();
  controlla('la finestra del codice: stato, usi, Spegni e Togli', (await f.textContent()).includes('0 ordini pagati') && await f.getByRole('button', { name: 'Spegni' }).isVisible() && await f.getByRole('button', { name: 'Togli' }).isVisible());
  controlla('la casella ha l\'importo scritto all\'italiana', (await casella(f, 'Quanto').inputValue()) === '12,50');
  await casella(f, 'Sconto').selectOption('percento');
  controlla('cambiando tipo la casella si svuota', (await casella(f, 'Quanto').inputValue()) === '');
  await casella(f, 'Quanto').fill('20');
  await premi(f.locator('button[type=submit]'), telefono);
  await page.waitForTimeout(900);
  controlla('Salva: −20% nell\'elenco', /−20%/.test(await riga(generato).textContent()));
  let reg = await registro(page, 'codice');
  controlla(`registro: «${reg[0]}»`, reg[0] === `Codice ${generato}: sconto −12,50 € → −20%`);
  // niente di cambiato
  await premi(riga(generato).locator('.g-elenco__tocca'), telefono);
  await finestra(page).waitFor();
  await premi(finestra(page).locator('button[type=submit]'), telefono);
  await page.waitForTimeout(600);
  controlla('Salva senza cambiare: «Niente da salvare»', /Niente da salvare/.test(await ultimoAvviso(page)));
  // Spegni con qualcosa di scritto e non salvato: prima la stessa domanda della X; «Resta» non spegne
  await premi(riga(generato).locator('.g-elenco__tocca'), telefono);
  f = finestra(page);
  await f.waitFor();
  await premi(casella(f, 'Usi in tutto'), telefono);
  await casella(f, 'Usi in tutto').fill('50');
  await premi(f.getByRole('button', { name: 'Spegni' }), telefono);
  controlla('Spegni con «Usi in tutto» cambiato e non salvato: chiede prima', await chiede(page));
  await rispondi(page, 'Resta', telefono);
  let k2 = (await apiJson(page, 'GET', 'codici')).codici.find((x) => x.codice === generato);
  controlla('… «Resta»: la finestra resta con ciò che è scritto, il codice non si spegne', (await f.count()) === 1 && (await casella(f, 'Usi in tutto').inputValue()) === '50' && k2.attivo, JSON.stringify(k2));
  // Spegni: il sito non lo accetta più; Riaccendi
  await premi(f.getByRole('button', { name: 'Spegni' }), telefono);
  controlla('Spegni di nuovo: chiede ancora', await chiede(page));
  await rispondi(page, 'Esci', telefono);
  await page.waitForTimeout(900);
  k2 = (await apiJson(page, 'GET', 'codici')).codici.find((x) => x.codice === generato);
  controlla('… «Esci»: spento, la finestra chiusa, gli usi scritti non salvati', !(await page.locator('dialog[open]').count()) && !k2.attivo && k2.usi_massimi === 3 && /Spento/.test(await ultimoAvviso(page)), JSON.stringify(k2));
  await premi(page.getByRole('tab', { name: /Tutti/ }), telefono);
  controlla('Spegni: «Spento» nell\'elenco', /Spento/.test(await riga(generato).textContent()));
  controlla('Spegni: il configuratore non lo accetta più', !(await valePerIlSito(page, generato)));
  await premi(riga(generato).locator('.g-elenco__tocca'), telefono);
  await finestra(page).waitFor();
  await premi(finestra(page).getByRole('button', { name: 'Riaccendi' }), telefono);
  await page.waitForTimeout(900);
  controlla('Riaccendi: di nuovo attivo e accettato', /Attivo/.test(await riga(generato).textContent()) && await valePerIlSito(page, generato));
  // Togli (mai usato): sparisce
  await premi(riga(generato).locator('.g-elenco__tocca'), telefono);
  await finestra(page).waitFor();
  await premi(finestra(page).getByRole('button', { name: 'Togli' }), telefono);
  await page.locator('dialog.g-dialogo[open]').waitFor();
  await premi(page.locator('dialog.g-dialogo[open]').getByRole('button', { name: 'Togli' }), telefono);
  await page.waitForTimeout(900);
  controlla('Togli: sparito', !(await riga(generato).count()) && !(await apiJson(page, 'GET', 'codici')).codici.some((x) => x.codice === generato));
  // un codice già usato si toglie anche lui (proprietario, 2026-12-09): la conferma dice in quanti ordini; «Annulla» lo lascia
  await premi(riga('ESEMPIO10').locator('.g-elenco__tocca'), telefono);
  f = finestra(page);
  await f.waitFor();
  const sch = await f.textContent();
  controlla('ESEMPIO10: «2 ordini pagati · 1 di prova», con «Togli» e la frase sul nome', sch.includes('2 ordini pagati') && sch.includes('1 di prova') && await f.getByRole('button', { name: 'Togli' }).isVisible()
    && sch.includes('Per cambiare il nome: crea un codice nuovo e togli questo.') && !sch.includes('non togliere'), sch.slice(0, 300));
  if (!telefono) { await page.waitForTimeout(400); await page.screenshot({ path: join(CARTELLA, 'sito-codice.png') }); }
  await premi(f.getByRole('button', { name: 'Togli' }), telefono);
  let dom = page.locator('dialog.g-dialogo[open]');
  await dom.waitFor();
  let domanda = (await dom.textContent()).replace(/\s+/g, ' ');
  controlla(`Togli ESEMPIO10: «${domanda}»`, domanda.includes('Togliere ESEMPIO10?') && domanda.includes('È già stato usato in 3 ordini: quegli ordini restano com\'erano. Non si potrà più usare.'));
  await premi(dom.getByRole('button', { name: 'Annulla' }), telefono);
  await dom.waitFor({ state: 'detached' }).catch(() => {});
  controlla('… «Annulla»: il codice resta, la sua finestra resta aperta', (await apiJson(page, 'GET', 'codici')).codici.some((x) => x.codice === 'ESEMPIO10' && x.attivo) && (await f.count()) === 1);
  await premi(f.getByRole('button', { name: 'Chiudi' }), telefono);
  // e si toglie davvero: un codice usato in un ordine pagato (tools/banco/resto.sql), uno sul computer, uno sul telefono
  const USATO = telefono ? 'SPEDIZIONEGRATIS' : 'SCONTO20', ORDINE_USATO = telefono ? 'E-2026-000011' : 'E-2026-000009';
  await premi(page.getByRole('tab', { name: /Tutti/ }), telefono);
  await premi(riga(USATO).locator('.g-elenco__tocca'), telefono);
  f = finestra(page);
  await f.waitFor();
  await premi(f.getByRole('button', { name: 'Togli' }), telefono);
  dom = page.locator('dialog.g-dialogo[open]');
  await dom.waitFor();
  domanda = (await dom.textContent()).replace(/\s+/g, ' ');
  controlla(`Togli ${USATO}: «${domanda}»`, domanda.includes(`Togliere ${USATO}?`) && domanda.includes('È già stato usato in 1 ordine: quegli ordini restano com\'erano.'));
  await premi(dom.getByRole('button', { name: 'Togli' }), telefono);
  await page.waitForTimeout(900);
  controlla(`${USATO} tolto: sparito dall'elenco e dal database, la finestra chiusa, «Tolto»`, !(await riga(USATO).count()) && !(await apiJson(page, 'GET', 'codici')).codici.some((x) => x.codice === USATO)
    && !(await page.locator('dialog[open]').count()) && /Tolto/.test(await ultimoAvviso(page)));
  const ordineUsato = (await apiJson(page, 'GET', `ordini/${ORDINE_USATO}`)).ordine;
  controlla(`… l'ordine ${ORDINE_USATO} resta com'era, con il suo codice`, ordineUsato?.codice === USATO && ordineUsato?.stato === 'pagato', JSON.stringify(ordineUsato || {}).slice(0, 200));
  reg = await registro(page, 'codice');
  controlla(`registro: «${reg[0]}»`, new RegExp(`^Codice tolto: ${USATO} \\(.+\\), già usato in 1 ordine$`).test(reg[0] || ''));
  // ricreato con lo stesso nome (un uso solo, uno per cliente): riparte da zero, e il sito lo accetta
  let r = await api(page, 'POST', 'codici', { codice: USATO, tipo: 'percento', valore: 5, usi_massimi: 1, uno_per_cliente: true });
  const rinato = (await apiJson(page, 'GET', 'codici')).codici.find((x) => x.codice === USATO);
  controlla(`${USATO} ricreato: nessun uso del vecchio, attivo`, r.ok() && rinato?.usi.contano === 0 && rinato.usi.pagati === 0 && rinato.stato === 'attivo', JSON.stringify(rinato));
  controlla(`… il configuratore lo accetta (/api/codice), anche se il vecchio era già usato`, await valePerIlSito(page, USATO));
  await api(page, 'DELETE', `codici/${USATO}`);
  let j;
  // altri casi dall'API
  r = await api(page, 'POST', 'codici', { codice: 'TROPPOLUNGO-1234567890ABCD', tipo: 'percento', valore: 10 });
  controlla('codice di 26 caratteri: rifiutato', r.status() === 422);
  r = await api(page, 'POST', 'codici', { codice: 'STRANO<>', tipo: 'percento', valore: 10 });
  controlla('codice con < >: rifiutato', r.status() === 422);
  r = await api(page, 'POST', 'codici', { codice: 'TIPO-STRANO', tipo: 'regalo', valore: 10 });
  controlla('tipo sconosciuto: rifiutato', r.status() === 422);
  r = await api(page, 'POST', 'codici', { codice: 'SPEDIZIONE-PROVA', tipo: 'spedizione', valore: 99 });
  j = await r.json();
  controlla('spedizione gratuita: il valore non conta (0)', r.ok() && j.codice?.valore === 0);
  await api(page, 'DELETE', 'codici/SPEDIZIONE-PROVA');
  reg = await registro(page, 'codice');
  controlla('registro dei codici: creato, cambiato, spento, riacceso, tolto', [`Codice creato: ${generato}`, `Codice ${generato}: spento`, `Codice ${generato}: riacceso`, `Codice tolto: ${generato}`].every((x) => reg.some((y) => y.startsWith(x))), reg.slice(0, 8).join(' | '));
}

// ------------------------------------------------------------------ via

(async () => {
  await provePure();
  const browser = await chromium.launch();
  // (in italiano, come chi lo usa: le caselle delle ore a 24 ore)
  for (const [formato, opzioni] of [['computer', { viewport: { width: 1366, height: 800 }, locale: 'it-IT' }], ['telefono', { ...devices['iPhone 14'], locale: 'it-IT' }]]) {
    const telefono = formato === 'telefono';
    console.log(`\n=== ${formato}`);
    const contesto = await browser.newContext(opzioni);
    contesto.setDefaultTimeout(8000);
    const page = await contesto.newPage();
    const errori = [];
    page.on('pageerror', (e) => errori.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/status of (401|404|422)/.test(m.text())) errori.push(m.text()); });
    await entra(page);
    for (const prova of [proveAzienda, proveOrari, proveChiusure, proveTesti, proveDomande, proveCodici]) {
      try { await prova(page, telefono); } catch (e) { controlla(`${prova.name}: si è fermata`, false, e.stack || e); }
    }
    if (telefono) {
      // le schermate sul telefono: niente strisce di lato, il tasto Salva in vista sopra la barra
      for (const indirizzo of ['sito', 'testi', 'testi/home', 'testi/domande/rivenditori', 'codici']) {
        await page.goto(`${BASE}/gestione/#/${indirizzo}`);
        await page.waitForTimeout(900);
        controlla(`telefono, #/${indirizzo}: nessuna striscia di lato`, await senzaStriscia(page));
        await page.screenshot({ path: join(CARTELLA, `sito-telefono-${indirizzo.replace(/\//g, '-')}.png`), fullPage: true });
      }
      await page.goto(`${BASE}/gestione/#/testi/home`);
      await page.locator('.g-testo').first().waitFor();
      await page.locator('.g-testo').first().tap();
      await finestra(page).waitFor();
      await page.waitForTimeout(400);
      const box = await finestra(page).locator('button[type=submit]').boundingBox();
      const vista = page.viewportSize();
      controlla('telefono: nella finestra di un testo «Salva» è in vista', box && box.y > 0 && box.y + box.height <= vista.height, JSON.stringify({ box, vista }));
      await page.screenshot({ path: join(CARTELLA, 'sito-telefono-testo.png') });
      await finestra(page).getByRole('button', { name: 'Chiudi' }).tap();
      await finestra(page).waitFor({ state: 'detached' }).catch(() => {});
      await page.goto(`${BASE}/gestione/#/codici`);
      await page.locator('.g-elenco__voce').first().waitFor();
      await page.getByRole('button', { name: 'Nuovo codice' }).tap();
      await finestra(page).waitFor();
      const fb = await finestra(page).boundingBox();
      controlla('telefono: la finestra prende tutta la larghezza', fb && fb.width >= 380, JSON.stringify(fb));
      await page.waitForTimeout(500);
      await page.screenshot({ path: join(CARTELLA, 'sito-telefono-nuovo-codice.png') });
      await finestra(page).getByRole('button', { name: 'Chiudi' }).tap();
    }
    controlla('nessun errore nella console', !errori.length, errori.join(' | '));
    await contesto.close();
  }
  await browser.close();
  console.log(`\n${passati} controlli passati, ${falliti} falliti`);
  process.exit(falliti ? 1 : 0);
})();
