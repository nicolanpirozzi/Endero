// Prova «Pagine del sito» del backoffice sul banco (tools/gestione-banco.mjs): tutti i testi delle pagine, anche quelli
// di «Tutte le pagine» e delle pagine legali, le domande frequenti e i controlli. Cambia insieme tutti i testi
// dell'elenco e guarda ogni pagina fatta dal Worker: un solo H1, nessun vuoto in più, niente [[ né {{, ogni testo dove
// deve essere; poi li svuota dove si può, e alla fine rimette tutto e controlla che le pagine tornino come prima.
// Con i gesti veri, su computer (1366×800) e iPhone 14 (390×844).
//
//   BANCO=/tmp/endero-banco-t node tools/gestione-banco.mjs 8821 --nuovo      (in un altro terminale)
//   BANCO=/tmp/endero-banco-t node tools/prova-gestione-testi.js http://127.0.0.1:8821
//
// Le schermate vanno in $BANCO/testi-*.png.
const { chromium, devices } = require('playwright');
const { readFileSync, existsSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

const BASE = (process.argv[2] || 'http://127.0.0.1:8790').replace(/\/$/, '');
const CARTELLA = process.env.BANCO || join(tmpdir(), 'endero-banco');
const EMAIL = 'prova@esempio.it';
let passati = 0, falliti = 0;
function controlla(nome, ok, dettaglio = '') {
  if (ok) { passati++; console.log(`  ok  ${nome}`); } else { falliti++; console.log(`  NO  ${nome}${dettaglio ? `\n      ${String(dettaglio).slice(0, 600)}` : ''}`); }
}
const attendi = (ms) => new Promise((f) => setTimeout(f, ms));

// ------------------------------------------------------------------ banco

/** Una riga di SQL sul database del banco (mentre gira). */
function sql(comando) {
  return execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--persist-to', CARTELLA, '--config', '.wrangler-banco.toml', '--command', comando],
    { cwd: join(__dirname, '..'), stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
}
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

/** Un'API del backoffice dalla pagina (il cookie è «Secure»: page.request su http non lo manda). */
async function api(page, metodo, percorso, data) {
  const r = await page.evaluate(async ([m, p, d]) => {
    const x = await fetch(`/gestione/api/${p}`, { method: m, headers: { 'X-Gestione': '1', ...(d === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: d === undefined ? undefined : JSON.stringify(d) });
    return { stato: x.status, testo: await x.text() };
  }, [metodo, percorso, data]);
  const j = (() => { try { return JSON.parse(r.testo || '{}'); } catch { return {}; } })();
  return { stato: r.stato, ok: r.stato >= 200 && r.stato < 300, ...j };
}
const html = async (page, percorso) => (await page.request.get(`${BASE}${percorso}`)).text();
async function aspettaPagina(page, percorso, prova, ms = 10000) {
  const fine = Date.now() + ms;
  while (Date.now() < fine) {
    if (prova(await html(page, percorso))) return true;
    await attendi(400);
  }
  return false;
}
function datiGoogle(h) {
  const nodi = [];
  for (const m of h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try { const j = JSON.parse(m[1]); for (const n of [j, ...(j['@graph'] || [])]) nodi.push(n); } catch {}
  }
  return nodi;
}
const faq = (h) => datiGoogle(h).find((n) => n['@type'] === 'FAQPage');
const testoDi = (h) => h.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&#39;|&apos;/g, '\'').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&nbsp;| /g, ' ').replace(/\s+/g, ' ');
const titoloDi = (h) => ((h.match(/<title>([^<]*)<\/title>/) || [])[1] || '').replace(/&amp;/g, '&').replace(/&#39;/g, '\'');
const pulito = (s) => String(s ?? '').replace(/\[\[|\]\]/g, '');
const finestra = (page) => page.locator('dialog.g-finestra[open]').last();
const dialogo = (page) => page.locator('dialog.g-dialogo[open]').last();
const ultimoAvviso = async (page) => ((await page.locator('.g-avviso').last().textContent({ timeout: 3000 }).catch(() => '')) || '').trim();
const senzaStriscia = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const premi = (loc, telefono) => (telefono ? loc.tap() : loc.click());
const hash = (page) => page.evaluate(() => location.hash);
/**
 * Prima di cambiare schermata con page.goto: la finestra appena chiusa toglie la sua voce dalla cronologia con un
 * history.go(-1) in fila (src/gestione/kit.js); se arriva dopo il goto, riporta la pagina alla schermata di prima.
 */
const quiete = (page) => page.waitForFunction(() => !(Number(history.state?.gLivello) > 0) && !document.querySelector('dialog[open]'), null, { timeout: 5000 }).catch(() => {});
async function registro(page) {
  const r = await api(page, 'GET', 'registro?cosa=sito');
  return (r.voci || []).map((v) => v.frase);
}
const riga = (page, id) => page.locator(`.g-testo[data-testo="${id}"]`);
/** Tocca la riga di un testo e aspetta la sua finestra. */
async function apri(page, id, telefono) {
  await riga(page, id).scrollIntoViewIfNeeded();
  await premi(riga(page, id), telefono);
  const f = finestra(page);
  await f.waitFor();
  return f;
}
const errore = async (f) => ((await f.locator('.g-campo__errore:not([hidden])').first().textContent({ timeout: 2000 }).catch(() => '')) || '').trim();
/** Una pagina del backoffice con i suoi testi, dall'API. */
const paginaApi = async (page, id) => (await api(page, 'GET', `sito/testi/${id}`)).pagina;
const testiDi = (p) => [...p.google, ...p.sezioni.flatMap((s) => s.testi)];

// ------------------------------------------------------------------ le pagine del Worker

// ciò che una pagina non deve avere: elementi vuoti (un testo svuotato dove la pagina non lo sa saltare)
const VUOTI = /<(h[1-6]|p|li|a|button|strong|em|figcaption|blockquote|dt|dd|label|small|summary|span class="[^"]*__(?:titolo|testo|occhiello)")\b[^>]*>\s*<\/(?:h[1-6]|p|li|a|button|strong|em|figcaption|blockquote|dt|dd|label|small|summary|span)>/g;
const senzaScript = (h) => h.replace(/<script[\s\S]*?<\/script>/g, '');
const fotografia = (h) => ({ h1: (h.match(/<h1\b/g) || []).length, vuoti: (senzaScript(h).match(VUOTI) || []).length, parentesi: /\[\[|\{\{/.test(h) });

/** Gli indirizzi da guardare: le pagine della mappa (un prodotto solo), le legali, «Grazie» e la pagina che non c'è. */
async function indirizzi(page) {
  const mappa = await html(page, '/sitemap.xml');
  const tutte = [...mappa.matchAll(/<loc>https?:\/\/[^/<]+([^<]*)<\/loc>/g)].map((m) => m[1] || '/');
  const prodotti = tutte.filter((p) => p.startsWith('/collezione/') && p.split('/').filter(Boolean).length === 3);
  return [...new Set([...tutte.filter((p) => !prodotti.includes(p)), prodotti[0], '/privacy/', '/cookie/', '/condizioni-di-vendita/', '/grazie/', '/pagina-che-non-c-e/'].filter(Boolean))];
}
async function tuttePagine(page, lista) {
  const out = {};
  for (const p of lista) out[p] = await html(page, p);
  return out;
}

/** Un testo di prova per `t`, con il segno `zq<n>q` per ritrovarlo, dentro i suoi limiti. */
function finto(t, n) {
  const segno = `zq${n}q`;
  if (t.tipo === 'google_titolo') return `${segno} prova · Endero`;
  if (/descrizione/.test(t.tipo)) return `${segno} descrizione di prova, per vedere che il testo arriva davvero sulla pagina giusta del sito.`.slice(0, t.max);
  const v = `${segno} ${pulito(t.partenza)}`.slice(0, t.max).trim();
  return v.length >= t.min ? v : `${segno} prova`;
}

async function proveMolti(page) {
  console.log('\ntutti i testi insieme, sulle pagine del Worker');
  const lista = await indirizzi(page);
  const indice = await api(page, 'GET', 'sito/testi');
  const pagine = [];
  for (const p of indice.pagine) pagine.push(await paginaApi(page, p.id));
  const testi = pagine.flatMap((p) => testiDi(p).map((t) => ({ ...t, pagina: p.id })));
  controlla(`elenco: ${pagine.length} pagine, ${testi.length} testi, ognuno con il suo id`, pagine.length >= 13 && testi.length > 300 && new Set(testi.map((t) => t.id)).size === testi.length);
  controlla('ci sono «Tutte le pagine» e le pagine legali', ['tutte', 'privacy', 'cookie', 'condizioni', 'grazie', 'non-trovata'].every((id) => pagine.some((p) => p.id === id && testiDi(p).length)));
  const prima = await tuttePagine(page, lista);
  const foto0 = Object.fromEntries(Object.entries(prima).map(([k, h]) => [k, fotografia(h)]));
  controlla(`prima: ${lista.length} pagine, ognuna con un solo H1 e senza [[ né {{`, Object.values(foto0).every((f) => f.h1 === 1 && !f.parentesi), JSON.stringify(foto0));

  // 1. tutti diversi (le scritte brevi della testata restano: devono essere la fine di quelle intere)
  const valori = {};
  testi.forEach((t, i) => { if (!/_breve$/.test(t.id)) valori[t.id] = finto(t, i + 1); });
  let r = await api(page, 'PUT', 'sito/testi', { valori });
  controlla(`tutti i ${Object.keys(valori).length} testi salvati insieme`, r.ok && r.cambiati === Object.keys(valori).length, JSON.stringify(r).slice(0, 300));
  const primo = testi.find((t) => t.pagina === 'home' && valori[t.id]);
  await aspettaPagina(page, '/', (h) => h.includes(`zq${testi.indexOf(primo) + 1}q`));
  let dopo = await tuttePagine(page, lista);
  let storte = Object.entries(dopo).map(([k, h]) => [k, fotografia(h), foto0[k]]).filter(([, f, f0]) => f.h1 !== 1 || f.parentesi || f.vuoti > f0.vuoti);
  controlla('tutti cambiati: ogni pagina con un solo H1, niente [[ né {{, nessun vuoto in più', !storte.length, JSON.stringify(storte));
  const insieme = Object.values(dopo).join('\n');
  // (tranne quelli che si vedono solo in certi casi: i titoli sopra colori e taglie, nei prodotti che li hanno, e le
  // frasi delle chiusure, quando ce n'è una)
  const aVolte = /:scheda\.(colori|taglie)$|\.chiusure\.(titolo|oggi)$/;
  const mancano = testi.filter((t) => valori[t.id] && !aVolte.test(t.id) && !insieme.includes(`zq${testi.indexOf(t) + 1}q `) && !insieme.includes(`zq${testi.indexOf(t) + 1}q<`));
  controlla('ogni testo cambiato si vede su una pagina del sito', !mancano.length, mancano.map((t) => t.id).join(', '));
  // dove deve essere: i titoli nella scheda, le descrizioni per Google, le pagine legali nella loro pagina
  const dove = { home: '/', 'su-misura': '/camicie-su-misura/', configuratore: '/camicie-su-misura/configuratore/', collezione: '/collezione/', 'chi-siamo': '/chi-siamo/', rivenditori: '/diventa-rivenditore/', 'dove-siamo': '/dove-siamo/', privacy: '/privacy/', cookie: '/cookie/', condizioni: '/condizioni-di-vendita/', grazie: '/grazie/', 'non-trovata': '/pagina-che-non-c-e/' };
  const fuoriPosto = testi.filter((t) => t.tipo === 'google_titolo' && dove[t.pagina] && titoloDi(dopo[dove[t.pagina]]) !== valori[t.id]);
  controlla('ogni titolo per Google nella scheda della sua pagina', !fuoriPosto.length, fuoriPosto.map((t) => t.id).join(', '));
  const piede = testi.filter((t) => t.pagina === 'tutte' && valori[t.id] && t.id.startsWith('sito:piede'));
  controlla(`«Tutte le pagine»: il piè di pagina cambiato su ogni pagina (${piede.length} testi)`, piede.length > 3 && ['/', '/dove-siamo/', '/privacy/', '/grazie/'].every((k) => piede.every((t) => dopo[k].includes(`zq${testi.indexOf(t) + 1}q`))));
  const legali = testi.filter((t) => ['privacy', 'cookie', 'condizioni'].includes(t.pagina) && valori[t.id]);
  controlla(`pagine legali: i ${legali.length} testi nella loro pagina`, legali.every((t) => dopo[dove[t.pagina]].includes(`zq${testi.indexOf(t) + 1}q`)));
  let reg = await registro(page);
  controlla(`registro: «${(reg[0] || '').slice(0, 70)}…»`, new RegExp(`^Testi cambiati \\(${Object.keys(valori).length}\\)`).test(reg[0] || ''));

  // 2. i facoltativi vuoti, gli altri di nuovo come in partenza
  const facoltativi = testi.filter((t) => t.facoltativo && pulito(t.partenza));
  const vuoti = Object.fromEntries(testi.map((t) => [t.id, t.facoltativo ? '' : null]));
  r = await api(page, 'PUT', 'sito/testi', { valori: vuoti });
  controlla(`i ${facoltativi.length} testi facoltativi svuotati, gli altri tornati`, r.ok, JSON.stringify(r).slice(0, 300));
  await aspettaPagina(page, '/', (h) => !h.includes('zq'));
  dopo = await tuttePagine(page, lista);
  storte = Object.entries(dopo).map(([k, h]) => [k, fotografia(h), foto0[k]]).filter(([, f, f0]) => f.h1 !== 1 || f.parentesi || f.vuoti > f0.vuoti);
  controlla('facoltativi vuoti: ogni pagina con un solo H1, nessun elemento vuoto in più', !storte.length, JSON.stringify(storte));
  const p = await paginaApi(page, 'home');
  const unoVuoto = testiDi(p).find((t) => t.facoltativo && pulito(t.partenza));
  controlla('nel backoffice un facoltativo vuoto è «Cambiato», con il valore vuoto', unoVuoto && unoVuoto.cambiato && unoVuoto.valore === '');

  // 3. tutto com'era: nessun testo salvato, le pagine uguali a prima
  r = await api(page, 'PUT', 'sito/testi', { valori: Object.fromEntries(testi.map((t) => [t.id, null])) });
  const indiceDopo = await api(page, 'GET', 'sito/testi');
  controlla('tutto di nuovo come in partenza: nessuna pagina con testi cambiati', r.ok && indiceDopo.pagine.every((x) => !x.cambiati && !x.ricontrolla), JSON.stringify(indiceDopo.pagine.filter((x) => x.cambiati)));
  await aspettaPagina(page, '/', (h) => h === prima['/'], 8000);
  dopo = await tuttePagine(page, lista);
  const diverse = lista.filter((k) => dopo[k] !== prima[k]);
  controlla('le pagine sono di nuovo uguali a prima, byte per byte', !diverse.length, diverse.join(', '));
}

// ------------------------------------------------------------------ i controlli del Worker

async function proveControlli(page) {
  console.log('\ncontrolli del Worker');
  const home = await paginaApi(page, 'home');
  const tutte = await paginaApi(page, 'tutte');
  const titolo = home.google.find((t) => t.tipo === 'google_titolo');
  const facoltativo = testiDi(home).find((t) => t.facoltativo && pulito(t.partenza));
  const obbligatorio = testiDi(home).find((t) => !t.facoltativo && t.tipo === 'testo');
  const casi = [
    ['parentesi quadre', { [titolo.id]: 'Un titolo [[da confermare]] · Endero' }, /^Togli le parentesi quadre: sul sito colorano il testo di giallo\.$/],
    ['parentesi graffe', { [titolo.id]: 'Un titolo {{prezzo}} · Endero' }, /senza \{ e \}/],
    ['< >', { [titolo.id]: '<b>Endero</b> di prova' }, /senza < e >/],
    ['senza «Endero» nel titolo', { [titolo.id]: 'Camicie su misura di prova' }, /Endero/],
    ['titolo troppo lungo', { [titolo.id]: `${'x'.repeat(60)} Endero` }, /Al più 60/],
    ['descrizione troppo corta', { [home.google.find((t) => t.tipo === 'google_descrizione').id]: 'Troppo corta' }, /Almeno 70/],
    ['un testo obbligatorio vuoto', { [obbligatorio.id]: '' }, /^Da riempire\.$/],
    ['un titolo uguale a quello di un\'altra pagina', { [titolo.id]: (await paginaApi(page, 'su-misura')).google.find((t) => t.tipo === 'google_titolo').valore }, /c'è già/],
    ['la scritta corta della testata che non è la fine di quella intera', { 'sito:testata.collezione_breve': 'Vetrina' }, /Sul telefono si vede solo la fine/],
    ['un testo troppo lungo', { [obbligatorio.id]: 'x'.repeat(obbligatorio.max + 1) }, /Al più/],
  ];
  for (const [nome, valori, frase] of casi) {
    const r = await api(page, 'PUT', 'sito/testi', { valori });
    controlla(`${nome}: rifiutato, «${r.errore}»`, r.stato === 422 && frase.test(r.errore || '') && r.campo === Object.keys(valori)[0], JSON.stringify(r));
  }
  controlla('la testata ha la sua scritta corta nell\'elenco', testiDi(tutte).some((t) => t.id === 'sito:testata.collezione_breve'));
  let r = await api(page, 'PUT', 'sito/testi', { valori: { [facoltativo.id]: '' } });
  controlla(`un facoltativo vuoto («${facoltativo.nome}»): si salva`, r.ok && r.cambiati === 1);
  const h = await aspettaPagina(page, '/', (x) => !testoDi(x).includes(pulito(facoltativo.partenza).replace(/\s+/g, ' ')));
  controlla('… e sulla pagina non c\'è più', h);
  r = await api(page, 'PUT', 'sito/testi', { valori: { [facoltativo.id]: null } });
  controlla('… null: torna il testo di partenza', r.ok && await aspettaPagina(page, '/', (x) => testoDi(x).includes(pulito(facoltativo.partenza).replace(/\s+/g, ' '))));
  r = await api(page, 'PUT', 'sito/testi', { valori: { 'non:esiste': 'Niente' } });
  controlla('un id che non c\'è: niente da salvare', r.ok && r.cambiati === 0);
  r = await api(page, 'GET', 'sito/testi/non-esiste');
  controlla('una pagina che non c\'è: 404', r.stato === 404);
  // le domande: link solo dalla tendina
  for (const href of ['https://esempio.it/', '//localhost/x', '/gestione/', '/pagina-inventata/']) {
    r = await api(page, 'PUT', 'sito/domande/configuratore', { voci: [{ domanda: 'Un link che non va?', risposta: 'Non si può mettere.', link: { testo: 'Altrove', href } }] });
    controlla(`domanda con il link «${href}»: rifiutata`, r.stato === 422 && /tendina/.test(r.errore || ''), JSON.stringify(r));
  }
  r = await api(page, 'PUT', 'sito/domande/configuratore', { voci: [{ domanda: 'Una domanda [[da confermare]]?', risposta: 'Una risposta.' }] });
  controlla(`domanda nuova con le parentesi quadre: rifiutata, «${r.errore}»`, r.stato === 422 && /parentesi quadre/.test(r.errore || ''));
  r = await api(page, 'PUT', 'sito/domande/configuratore', { voci: [{ domanda: 'Un link senza scritta?', risposta: 'La scritta manca.', link: { testo: '', href: '/dove-siamo/' } }] });
  controlla('link scelto senza scritta: rifiutato', r.stato === 422 && r.campo === 'scritta-0');
  const d = await api(page, 'GET', 'sito/domande');
  controlla('le scelte della tendina dei link', JSON.stringify(d.link.map((l) => l.nome)) === JSON.stringify(['Prenota la presa misure', 'Configuratore', 'Su misura', 'Collezione', 'Diventa rivenditore', 'Dove siamo']));
  controlla('le domande da confermare sono segnate', d.pagine.find((p) => p.id === 'su-misura').voci.filter((v) => v.daConfermare).length === 2);
}

// ------------------------------------------------------------------ da ricontrollare

async function proveRicontrolla(page, telefono) {
  console.log('\ntesto di partenza cambiato nel file');
  const home = await paginaApi(page, 'home');
  const titolo = home.google.find((t) => t.tipo === 'google_titolo');
  // salvato quando il testo di partenza era un altro: nel database c'è il testo di partenza di allora
  const salvato = { [titolo.id]: { testo: 'Titolo salvato prima · Endero', _partenza: 'Un titolo di partenza di una volta' } };
  sql(`INSERT INTO impostazioni (chiave, valore, da) VALUES ('testi', '${JSON.stringify(salvato)}', '${EMAIL}') ON CONFLICT (chiave) DO UPDATE SET valore = excluded.valore`);
  // (le pagine si rifanno al primo salvataggio: uno qualsiasi)
  const altro = testiDi(home).find((t) => t.id !== titolo.id && !t.facoltativo && t.tipo === 'testo');
  await api(page, 'PUT', 'sito/testi', { valori: { [altro.id]: `${pulito(altro.partenza).slice(0, altro.max - 6)} prova` } });
  await api(page, 'PUT', 'sito/testi', { valori: { [altro.id]: null } });
  controlla('sul sito resta il testo di partenza di adesso', await aspettaPagina(page, '/', (h) => titoloDi(h) === pulito(titolo.partenza)), titoloDi(await html(page, '/')));
  await quiete(page);
  await page.goto(`${BASE}/gestione/#/testi`);
  await page.locator('.g-elenco__voce').first().waitFor();
  controlla('l\'elenco delle pagine: «Ricontrolla» sulla pagina iniziale', (await page.locator('.g-elenco__voce', { hasText: 'Pagina iniziale' }).locator('.g-pillola', { hasText: 'Ricontrolla' }).count()) === 1);
  await premi(page.locator('.g-elenco__voce', { hasText: 'Pagina iniziale' }).locator('a'), telefono);
  await riga(page, titolo.id).waitFor();
  controlla('la riga del titolo: «Ricontrolla»', (await riga(page, titolo.id).locator('.g-pillola', { hasText: 'Ricontrolla' }).count()) === 1);
  const f = await apri(page, titolo.id, telefono);
  const testo = await f.textContent();
  controlla('la finestra: «Il testo di partenza è cambiato: ricontrollalo.», con il salvato nella casella', testo.includes('Il testo di partenza è cambiato: ricontrollalo.') && (await f.locator('textarea').inputValue()) === 'Titolo salvato prima · Endero');
  if (!telefono) await page.screenshot({ path: join(CARTELLA, 'testi-ricontrolla.png') });
  await premi(f.locator('button[type=submit]'), telefono);
  await f.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  controlla('Salva così com\'è: il testo vale di nuovo, sul sito', await aspettaPagina(page, '/', (h) => titoloDi(h) === 'Titolo salvato prima · Endero'));
  await riga(page, titolo.id).locator('.g-pillola', { hasText: 'Cambiato' }).waitFor({ timeout: 4000 }).catch(() => {});
  controlla('… e la riga dice «Cambiato», non più «Ricontrolla»', (await riga(page, titolo.id).locator('.g-pillola', { hasText: 'Cambiato' }).count()) === 1 && !(await riga(page, titolo.id).locator('.g-pillola', { hasText: 'Ricontrolla' }).count()));
  const g = await apri(page, titolo.id, telefono);
  await premi(g.getByRole('button', { name: 'Torna al testo di partenza' }), telefono);
  await premi(g.locator('button[type=submit]'), telefono);
  controlla('«Torna al testo di partenza» e Salva: di nuovo quello del file', await aspettaPagina(page, '/', (h) => titoloDi(h) === pulito(titolo.partenza)));
}

// ------------------------------------------------------------------ schermate, con i gesti

async function proveSchermate(page, telefono) {
  const formato = telefono ? 'telefono' : 'computer';
  console.log(`\nschermate (${formato})`);
  await quiete(page);
  await page.goto(`${BASE}/gestione/#/testi`);
  await page.locator('.g-elenco__voce').first().waitFor();
  const indice = await api(page, 'GET', 'sito/testi');
  const schede = await page.locator('.g-scheda__titolo').allTextContents();
  controlla('l\'elenco: «Le pagine», «Parti comuni», «Pagine di servizio», «Pagine legali»', schede.join('|') === 'Le pagine|Parti comuni|Pagine di servizio|Pagine legali', schede.join('|'));
  controlla(`… ${indice.pagine.length} pagine, e l'avviso delle legali`, (await page.locator('.g-elenco__voce').count()) === indice.pagine.length
    && (await page.locator('.g-testi-avviso').textContent()) === 'Testi approvati dal consulente. Se li cambi, faglieli rileggere.');
  controlla('il titolo della sezione: «Pagine del sito»', (await page.locator('.g-titolo').textContent()) === 'Pagine del sito');
  controlla('nessuna striscia di lato', await senzaStriscia(page));
  await page.screenshot({ path: join(CARTELLA, `testi-${formato}-elenco.png`), fullPage: true });

  // la pagina iniziale: Google in cima, poi le sezioni in ordine, i posti per «Mostra sul sito» e le foto
  await premi(page.locator('.g-elenco__voce', { hasText: 'Pagina iniziale' }).locator('a'), telefono);
  await page.locator('.g-testo').first().waitFor();
  const home = await paginaApi(page, 'home');
  const titoli = await page.locator('.g-sezione > .g-scheda__titolo, .g-sezione__testa .g-scheda__titolo').allTextContents();
  controlla('in cima «Come appare su Google», poi le sezioni nell\'ordine del sito', titoli.join('|') === ['Come appare su Google', ...home.sezioni.map((s) => s.nome)].join('|'), titoli.join('|'));
  controlla(`una riga per testo (${testiDi(home).length})`, (await page.locator('.g-testo').count()) === testiDi(home).length);
  const g = page.locator('.g-google');
  controlla('l\'anteprima di Google: indirizzo, titolo, descrizione', (await g.locator('.g-google__titolo').textContent()) === pulito(home.google.find((t) => t.tipo === 'google_titolo').valore)
    && (await g.locator('.g-google__indirizzo').textContent()).startsWith('endero.men') && (await g.locator('.g-google__descrizione').count()) === 1);
  controlla('ogni sezione tiene il posto per «Mostra sul sito» e per le foto', (await page.locator('[data-posto="mostra"]').count()) === home.sezioni.length && (await page.locator('[data-posto="foto"]').count()) === home.sezioni.length);
  controlla('il nastro dice dove si vede anche, e che il film resta', (await page.locator('[data-sezione="nastro"]').textContent()).includes('Si vede anche in: Chi siamo, Diventa rivenditore.')
    && (await page.locator('[data-sezione="nastro"]').textContent()).includes('Il film dell\'apertura resta con i numeri ricamati.'));
  controlla('nessuna striscia di lato', await senzaStriscia(page));
  const box = await riga(page, home.google[0].id).boundingBox();
  controlla(`le righe si toccano bene (alte ${Math.round(box?.height || 0)} px)`, box && box.height >= 44);
  await page.screenshot({ path: join(CARTELLA, `testi-${formato}-home.png`), fullPage: true });

  // un titolo per Google: la finestra, il contatore, i casi sbagliati, Salva
  const titolo = home.google.find((t) => t.tipo === 'google_titolo');
  let f = await apri(page, titolo.id, telefono);
  const casella = f.locator('textarea');
  controlla(`la finestra: il testo di adesso e il contatore (${await f.locator('.g-testi-conta').textContent()})`, (await casella.inputValue()) === pulito(titolo.valore) && (await f.locator('.g-testi-conta').textContent()) === `${pulito(titolo.valore).length}/60`);
  controlla('… con l\'anteprima di Google che cambia scrivendo', (await f.locator('.g-google__titolo').count()) === 1);
  await casella.fill('Camicie su misura di prova');
  controlla('… l\'anteprima segue la casella', (await f.locator('.g-google__titolo').textContent()) === 'Camicie su misura di prova');
  await premi(f.locator('button[type=submit]'), telefono);
  controlla(`senza «Endero»: «${await errore(f)}»`, await errore(f) === 'Il titolo deve dire «Endero».');
  await casella.fill('Camicie [[su misura]] · Endero');
  await premi(f.locator('button[type=submit]'), telefono);
  controlla(`con le parentesi quadre: «${await errore(f)}»`, await errore(f) === 'Togli le parentesi quadre: sul sito colorano il testo di giallo.');
  await casella.fill(`${'x'.repeat(60)} Endero`);
  controlla('troppo lungo: il contatore diventa rosso', await f.locator('.g-testi-conta--fuori').isVisible());
  await casella.fill('');
  await premi(f.locator('button[type=submit]'), telefono);
  controlla('vuoto: «Da riempire.»', await errore(f) === 'Da riempire.');
  // la X con qualcosa di scritto chiede; «Resta» lascia la finestra com'era
  await casella.fill('Camicie su misura di prova · Endero');
  await premi(f.getByRole('button', { name: 'Chiudi' }), telefono);
  await dialogo(page).waitFor({ timeout: 2500 }).catch(() => {});
  controlla('la X con un testo non salvato: «Uscire senza salvare?»', (await dialogo(page).textContent().catch(() => '')).includes('Uscire senza salvare?'));
  await premi(dialogo(page).getByRole('button', { name: 'Resta' }), telefono);
  await page.waitForTimeout(300);
  controlla('… «Resta»: la finestra resta con il testo scritto', await f.isVisible() && (await casella.inputValue()) === 'Camicie su misura di prova · Endero');
  await f.locator('button[type=submit]').dblclick();
  await f.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  controlla(`Salva (doppio clic): «${await ultimoAvviso(page)}», la finestra si chiude`, /Salvato/.test(await ultimoAvviso(page)) && !(await f.isVisible()));
  controlla('il sito ha il titolo nuovo', await aspettaPagina(page, '/', (h) => titoloDi(h) === 'Camicie su misura di prova · Endero'));
  await riga(page, titolo.id).locator('.g-pillola', { hasText: 'Cambiato' }).waitFor({ timeout: 4000 }).catch(() => {});
  controlla('la riga: «Cambiato», e l\'anteprima di Google ha il titolo nuovo', (await riga(page, titolo.id).locator('.g-pillola', { hasText: 'Cambiato' }).count()) === 1
    && (await page.locator('.g-sezione .g-google__titolo').textContent()) === 'Camicie su misura di prova · Endero');
  const reg = await registro(page);
  controlla(`registro: «${reg[0]}»`, reg[0] === `Testo «Pagina iniziale · Come appare su Google · Titolo su Google»: «${pulito(titolo.valore)}» → «Camicie su misura di prova · Endero»`);
  f = await apri(page, titolo.id, telefono);
  await premi(f.getByRole('button', { name: 'Torna al testo di partenza' }), telefono);
  controlla('«Torna al testo di partenza» rimette il testo del file', (await f.locator('textarea').inputValue()) === pulito(titolo.partenza));
  await premi(f.locator('button[type=submit]'), telefono);
  controlla('… Salva: il sito di nuovo com\'era', await aspettaPagina(page, '/', (h) => titoloDi(h) === pulito(titolo.partenza)));

  // un testo facoltativo: vuoto si salva, e la riga lo dice
  const facoltativo = testiDi(home).find((t) => t.facoltativo && pulito(t.partenza));
  f = await apri(page, facoltativo.id, telefono);
  controlla('un facoltativo: «Puoi lasciarlo vuoto: sul sito non si vede.»', (await f.textContent()).includes('Puoi lasciarlo vuoto: sul sito non si vede.'));
  await f.locator('textarea').fill('');
  await premi(f.locator('button[type=submit]'), telefono);
  await f.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(600);
  controlla('… vuoto: salvato, la riga dice «Vuoto: sul sito non si vede»', (await riga(page, facoltativo.id).locator('.g-testo__valore').textContent()) === 'Vuoto: sul sito non si vede');
  f = await apri(page, facoltativo.id, telefono);
  await premi(f.getByRole('button', { name: 'Torna al testo di partenza' }), telefono);
  await premi(f.locator('button[type=submit]'), telefono);
  await f.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});

  // «Tutte le pagine»: il piè di pagina, cambiato una volta, su ogni pagina
  await quiete(page);
  await page.goto(`${BASE}/gestione/#/testi/tutte`);
  await page.locator('.g-testo').first().waitFor();
  const tutte = await paginaApi(page, 'tutte');
  controlla('«Tutte le pagine»: testata, finestra «La tua camicia», menu, WhatsApp, piè di pagina', tutte.sezioni.map((s) => s.id).join('|') === 'testata|camicia|menu|whatsapp|piede');
  controlla('… «Apri il sito»', (await page.getByRole('link', { name: /Apri il sito/ }).getAttribute('href')) === '/');
  const piede = tutte.sezioni.find((s) => s.id === 'piede').testi.find((t) => t.area) || tutte.sezioni.find((s) => s.id === 'piede').testi[0];
  const nuovo = `Una riga di prova nel piè di pagina, ${formato}.`.slice(0, piede.max);
  f = await apri(page, piede.id, telefono);
  await f.locator('textarea').fill('');
  await f.locator('textarea').pressSequentially(nuovo, { delay: 5 });
  await premi(f.locator('button[type=submit]'), telefono);
  await f.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  let ok = await aspettaPagina(page, '/dove-siamo/', (h) => testoDi(h).includes(nuovo));
  controlla(`il piè di pagina cambiato: su «Dove siamo», sulla pagina iniziale e sulla privacy («${piede.nome}»)`, ok && testoDi(await html(page, '/')).includes(nuovo) && testoDi(await html(page, '/privacy/')).includes(nuovo));
  f = await apri(page, piede.id, telefono);
  await premi(f.getByRole('button', { name: 'Torna al testo di partenza' }), telefono);
  await premi(f.locator('button[type=submit]'), telefono);
  ok = await aspettaPagina(page, '/dove-siamo/', (h) => !testoDi(h).includes(nuovo));
  controlla('… e torna com\'era', ok);

  // una pagina legale: l'avviso in cima, un paragrafo cambiato
  await quiete(page);
  await page.goto(`${BASE}/gestione/#/testi`);
  await page.locator('.g-elenco__voce').first().waitFor();
  await premi(page.locator('.g-elenco__voce', { hasText: 'Privacy' }).locator('a'), telefono);
  await page.locator('.g-testo').first().waitFor();
  controlla('Privacy: l\'avviso «Testi approvati dal consulente» in cima', (await page.locator('.g-testi-avviso').textContent()).startsWith('Testi approvati dal consulente.'));
  const privacy = await paginaApi(page, 'privacy');
  const paragrafo = privacy.sezioni.flatMap((s) => s.testi).find((t) => t.area);
  const frase = `Paragrafo di prova per la privacy, ${formato}.`;
  f = await apri(page, paragrafo.id, telefono);
  await f.locator('textarea').fill(frase);
  await premi(f.locator('button[type=submit]'), telefono);
  await f.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  controlla(`un paragrafo cambiato sulla privacy («${paragrafo.nome}»)`, await aspettaPagina(page, '/privacy/', (h) => testoDi(h).includes(frase)));
  await page.screenshot({ path: join(CARTELLA, `testi-${formato}-privacy.png`), fullPage: !telefono });
  await api(page, 'PUT', 'sito/testi', { valori: { [paragrafo.id]: null } });
  controlla('… e torna com\'era', await aspettaPagina(page, '/privacy/', (h) => !testoDi(h).includes(frase)));
}

// ------------------------------------------------------------------ domande frequenti

async function proveDomande(page, telefono) {
  const formato = telefono ? 'telefono' : 'computer';
  console.log(`\ndomande frequenti (${formato})`);
  // l'indirizzo di prima porta alla pagina, sulle domande
  await quiete(page);
  await page.goto(`${BASE}/gestione/#/testi/domande/rivenditori`);
  await page.locator('.g-domande__voce').first().waitFor();
  await page.waitForTimeout(300);
  const sezione = page.locator('[data-sezione="domande"]');
  const b = await sezione.boundingBox();
  controlla('#/testi/domande/rivenditori: la pagina «Diventa rivenditore», sulle domande', (await page.locator('.g-titolo').textContent()) === 'Diventa rivenditore' && b && b.y < 300, JSON.stringify(b));

  // da confermare: su misura ne ha due; cambiata, una si salva senza parentesi ed entra nei dati per Google
  await quiete(page);
  await page.goto(`${BASE}/gestione/#/testi/su-misura`);
  await page.locator('.g-domande__voce').first().waitFor();
  const voce = page.locator('.g-domande__voce', { has: page.locator('.g-pillola', { hasText: 'Da confermare' }) });
  controlla('Su misura: due domande «Da confermare», senza parentesi quadre', (await voce.count()) === 2 && !(await page.locator('.g-domande').textContent()).includes('[['));
  const quale = (await voce.first().locator('.g-domande__domanda').textContent()).trim();
  await voce.first().scrollIntoViewIfNeeded();
  await premi(voce.first().getByRole('button', { name: 'Cambia' }), telefono);
  let f = finestra(page);
  await f.waitFor();
  const risposta = f.locator('.g-campo', { hasText: 'Risposta' }).locator('textarea');
  controlla('… nella finestra la risposta è senza parentesi', !(await risposta.inputValue()).includes('['));
  await premi(f.locator('button[type=submit]'), telefono);
  await f.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  let ok = await aspettaPagina(page, '/camicie-su-misura/', (h) => (faq(h)?.mainEntity || []).some((q) => q.name === quale));
  controlla('salvata così com\'è: confermata, sul sito e nei dati per Google', ok && (await voce.count()) === 1);
  await premi(page.getByRole('button', { name: 'Torna alle domande di partenza' }), telefono);
  await premi(dialogo(page).getByRole('button', { name: 'Torna' }), telefono);
  await page.waitForTimeout(800);
  controlla('«Torna alle domande di partenza»: di nuovo da confermare', (await voce.count()) === 2);

  // il configuratore: tolte tutte, la sezione e i dati per Google spariscono; poi una con il link scelto dalla tendina
  await quiete(page);
  await page.goto(`${BASE}/gestione/#/testi/configuratore`);
  await page.locator('.g-domande__voce').first().waitFor();
  const n = await page.locator('.g-domande__voce').count();
  for (let i = 0; i < n; i++) {
    const ultima = i === n - 1;
    await premi(page.locator('.g-domande__voce').first().getByRole('button', { name: 'Togli' }), telefono);
    await dialogo(page).waitFor();
    const testo = await dialogo(page).textContent();
    if (ultima) controlla('l\'ultima chiede: «È l\'ultima: la sezione Domande frequenti sparirà da questa pagina.»', testo.includes('È l\'ultima: la sezione Domande frequenti sparirà da questa pagina.'), testo);
    await premi(dialogo(page).getByRole('button', { name: 'Togli' }), telefono);
    await page.locator('.g-domande__voce').nth(n - i - 1).waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  }
  controlla('tolte tutte: «Nessuna domanda: sul sito la sezione non c\'è.»', (await page.locator('.g-domande__nessuna').textContent()) === 'Nessuna domanda: sul sito la sezione non c\'è.');
  ok = await aspettaPagina(page, '/camicie-su-misura/configuratore/', (h) => !faq(h) && !h.includes('configura__sotto'));
  let h = await html(page, '/camicie-su-misura/configuratore/');
  controlla('configuratore: niente sezione delle domande e niente FAQPage', ok && (h.match(/<h1\b/g) || []).length === 1);
  const reg = await registro(page);
  controlla(`registro: «${reg[0]}»`, reg[0] === 'Domande Configuratore: tolte tutte');
  if (!telefono) await page.screenshot({ path: join(CARTELLA, 'testi-computer-nessuna-domanda.png'), fullPage: true });
  await premi(page.getByRole('button', { name: 'Aggiungi una domanda' }), telefono);
  f = finestra(page);
  await f.waitFor();
  await f.locator('.g-campo', { hasText: 'Domanda' }).first().locator('textarea').fill('Posso venire a vedere i tessuti?');
  await f.locator('.g-campo', { hasText: 'Risposta' }).locator('textarea').fill('Sì, in sede, su appuntamento.');
  const scritta = f.locator('.g-campo', { hasText: 'Scritta del link' });
  controlla('senza link la scritta del link non c\'è', !(await scritta.isVisible()));
  await f.locator('select').selectOption({ label: 'Dove siamo' });
  controlla('scelto «Dove siamo»: la scritta del link compare, già scritta', await scritta.isVisible() && (await scritta.locator('input').inputValue()) === 'Dove siamo');
  await scritta.locator('input').fill('Vieni a trovarci');
  await premi(f.locator('button[type=submit]'), telefono);
  await f.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  ok = await aspettaPagina(page, '/camicie-su-misura/configuratore/', (x) => (faq(x)?.mainEntity || []).some((q) => q.name === 'Posso venire a vedere i tessuti?'));
  h = await html(page, '/camicie-su-misura/configuratore/');
  controlla('la domanda nuova sul configuratore, con il link scelto e i dati per Google', ok && /href="\/dove-siamo\/"[^>]*>\s*Vieni a trovarci/.test(h));
  controlla('nell\'elenco: «Link: «Vieni a trovarci» → Dove siamo»', (await page.locator('.g-domande__link').textContent()) === 'Link: «Vieni a trovarci» → Dove siamo');
  await premi(page.getByRole('button', { name: 'Torna alle domande di partenza' }), telefono);
  await premi(dialogo(page).getByRole('button', { name: 'Torna' }), telefono);
  ok = await aspettaPagina(page, '/camicie-su-misura/configuratore/', (x) => (faq(x)?.mainEntity || []).length === n);
  controlla(`«Torna alle domande di partenza»: di nuovo ${n}, sul sito`, ok && (await page.locator('.g-domande__voce').count()) === n);
  controlla('nessuna striscia di lato', await senzaStriscia(page));
  await page.screenshot({ path: join(CARTELLA, `testi-${formato}-configuratore.png`), fullPage: true });
}

// ------------------------------------------------------------------ verifica del 2026-12-09

/** Un tocco vero del dito al centro di `loc` (non locator.tap, che prima fa scorrere la pagina), o un clic. */
async function tocca(page, loc, telefono) {
  await loc.scrollIntoViewIfNeeded();
  if (!telefono) { await loc.click(); return; }
  const b = await loc.boundingBox();
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  await page.waitForTimeout(250);
}
/** Scrive in una casella come una persona: la tocca, la svuota, scrive. */
async function scrivi(page, casella, testo, telefono) {
  await tocca(page, casella, telefono);
  await casella.fill('');
  await page.keyboard.type(testo, { delay: 5 });
}
/** La testata di una pagina del sito (/chi-siamo/) a una larghezza: logo, tasti fuori dallo schermo, scritte tagliate. */
async function misuraTestata(browser, opzioni) {
  const c = await browser.newContext({ ...opzioni, reducedMotion: 'reduce' });
  const p = await c.newPage();
  await p.goto(`${BASE}/chi-siamo/`, { waitUntil: 'networkidle' });
  await p.evaluate(() => document.fonts.ready);
  const m = await p.evaluate(() => {
    const logo = document.querySelector('.testata .testata__marchio svg').getBoundingClientRect().width;
    const destra = Math.max(...[...document.querySelectorAll('.testata__azioni > *')].filter((x) => x.offsetParent).map((x) => x.getBoundingClientRect().right));
    const tagliate = [...document.querySelectorAll('.testata .testata__scritta')].filter((x) => x.offsetParent && x.scrollWidth > x.clientWidth + 1).map((x) => x.textContent);
    return { logo: Math.round(logo), fuori: Math.round(destra - innerWidth), tagliate, menu: document.querySelector('.testata__menu')?.textContent };
  });
  await c.close();
  return m;
}

/**
 * Le scritte dei tasti in cima vanno in coppia (pagine-1): sul telefono si vede solo la fine, quindi la breve deve
 * essere la fine dell'intera. Una casella alla volta non si potevano cambiare: ora stanno nella stessa finestra.
 */
async function proveCoppie(page, telefono) {
  const formato = telefono ? 'telefono' : 'computer';
  console.log(`\nle scritte dei tasti in cima, in coppia (${formato})`);
  await quiete(page);
  await page.goto(`${BASE}/gestione/#/testi/tutte`);
  await page.locator('.g-testo').first().waitFor();
  const breve = 'sito:testata.collezione_breve', intera = 'sito:testata.collezione';
  await tocca(page, riga(page, breve), telefono);
  let f = finestra(page);
  await f.waitFor();
  let caselle = f.locator('textarea');
  controlla('la scritta breve apre la finestra con tutte e due, prima l\'intera', (await caselle.count()) === 2
    && (await caselle.nth(0).inputValue()) === 'Scopri la Collezione' && (await caselle.nth(1).inputValue()) === 'Collezione');
  controlla('… con la riga che spiega la coppia', (await f.textContent()).includes('sul telefono solo la breve'));
  // la breve che non è la fine dell'intera: l'errore sotto la breve, niente al Worker
  await scrivi(page, caselle.nth(0), 'Guarda i capi', telefono);
  await scrivi(page, caselle.nth(1), 'Vetrina', telefono);
  await tocca(page, f.locator('button[type=submit]'), telefono);
  await page.waitForTimeout(300);
  const statoDi = async (id) => testiDi(await paginaApi(page, 'tutte')).find((t) => t.id === id);
  controlla(`una breve che non è la fine dell'intera: «${await errore(f)}», sotto la breve, niente salvato`,
    /fine della scritta intera/.test(await errore(f)) && (await caselle.nth(1).getAttribute('aria-invalid')) === 'true' && !(await statoDi(intera)).cambiato);
  // il caso della verifica: «Guarda i capi» / «Capi», insieme, con un Salva
  await scrivi(page, caselle.nth(1), 'Capi', telefono);
  await tocca(page, f.locator('button[type=submit]'), telefono);
  await f.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  let ok = await aspettaPagina(page, '/chi-siamo/', (h) => h.includes('<span class="testata__prima">Guarda i </span>capi</span>'));
  controlla('«Guarda i capi» e «Capi» insieme: salvate, sul sito la testata le ha', ok && (await statoDi(intera)).cambiato && (await statoDi(breve)).cambiato);
  const reg = await registro(page);
  controlla(`registro: una voce sola per la coppia («${(reg[0] || '').slice(0, 80)}»)`, /^Testi cambiati \(2\)/.test(reg[0] || ''));
  // «Torna al testo di partenza», dalla riga dell'intera: rimette tutte e due
  await tocca(page, riga(page, intera), telefono);
  f = finestra(page);
  await f.waitFor();
  caselle = f.locator('textarea');
  await tocca(page, f.getByRole('button', { name: 'Torna al testo di partenza' }), telefono);
  controlla('«Torna al testo di partenza» rimette tutte e due le caselle', (await caselle.nth(0).inputValue()) === 'Scopri la Collezione' && (await caselle.nth(1).inputValue()) === 'Collezione');
  await tocca(page, f.locator('button[type=submit]'), telefono);
  await f.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  ok = await aspettaPagina(page, '/chi-siamo/', (h) => h.includes('<span class="testata__prima">Scopri la </span>Collezione</span>'));
  controlla('… e Salva: sul sito di nuovo quelle di partenza, nessuna delle due cambiata', ok && !(await statoDi(intera)).cambiato && !(await statoDi(breve)).cambiato);
}

/**
 * Sul telefono il logo spariva con scritte più lunghe (pagine-2): ora le scritte dei tasti accanto al logo hanno un
 * limite e una riga che lo dice, e il logo non scende sotto i 56 punti (la scritta troppo lunga finisce con i puntini).
 */
async function proveTestataStretta(page, browser) {
  console.log('\nla testata sul telefono con le scritte più lunghe');
  await quiete(page);
  await page.goto(`${BASE}/gestione/#/testi/tutte`);
  await page.locator('.g-testo').first().waitFor();
  await tocca(page, riga(page, 'sito:testata.camicia_breve'), false);
  const f = finestra(page);
  await f.waitFor();
  const caselle = f.locator('textarea');
  const campoBreve = f.locator('[data-campo-testo="sito:testata.camicia_breve"]');
  controlla('la scritta breve della camicia: «Sul telefono c\'è poco spazio accanto al logo»', (await campoBreve.textContent()).includes('Sul telefono c\'è poco spazio accanto al logo'));
  controlla('… e il contatore arriva a 15', /\/15$/.test(await campoBreve.locator('.g-testi-conta').textContent()));
  await scrivi(page, caselle.nth(0), 'Crea la tua camicia su misura', false);
  await scrivi(page, caselle.nth(1), 'camicia su misura', false);
  controlla('… 17 lettere: il contatore lo segna', (await campoBreve.locator('.g-testi-conta--fuori').count()) === 1);
  await f.locator('button[type=submit]').click();
  controlla(`… e Salva non va: «${await errore(f)}»`, /Al più 15 caratteri/.test(await errore(f)));
  // al limite: si salva, e sul telefono la testata ha il logo e le scritte intere da 390 punti in su
  await scrivi(page, caselle.nth(0), 'Ordina la tua camicia!', false);
  await scrivi(page, caselle.nth(1), 'la tua camicia!', false);
  await f.locator('button[type=submit]').click();
  await f.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(600);
  await tocca(page, riga(page, 'sito:testata.menu'), false);
  const g = finestra(page);
  await g.waitFor();
  controlla('«Menu»: la riga del poco spazio, al più 7', (await g.textContent()).includes('poco spazio accanto al logo') && /\/7$/.test(await g.locator('.g-testi-conta').textContent()));
  await scrivi(page, g.locator('textarea'), 'Tutte le pagine', false);
  await g.locator('button[type=submit]').click();
  controlla(`«Tutte le pagine» (15) nel tasto del menu: «${await errore(g)}»`, /Al più 7 caratteri/.test(await errore(g)));
  await scrivi(page, g.locator('textarea'), 'Sezioni', false);
  await g.locator('button[type=submit]').click();
  await g.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  controlla('le scritte al limite sul sito', await aspettaPagina(page, '/chi-siamo/', (h) => h.includes('>Sezioni</a>') && h.includes('<span class="testata__prima">Ordina </span>la tua camicia!</span>')));
  const iphone = await misuraTestata(browser, devices['iPhone 14']);
  controlla(`iPhone 14: il logo resta (${iphone.logo} px), niente fuori, scritte intere`, iphone.logo >= 56 && iphone.fuori <= 0 && !iphone.tagliate.length && iphone.menu === 'Sezioni', JSON.stringify(iphone));
  const se = await misuraTestata(browser, { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  controlla(`320 punti: il logo resta (${se.logo} px), niente fuori dal margine`, se.logo >= 56 && se.fuori <= -16, JSON.stringify(se));
  const tab = await misuraTestata(browser, { viewport: { width: 810, height: 1080 }, hasTouch: true, deviceScaleFactor: 2 });
  controlla(`tablet a tocco, 810 punti: il logo resta (${tab.logo} px)`, tab.logo >= 56 && tab.fuori <= 0, JSON.stringify(tab));
  // (com'erano)
  const r = await api(page, 'PUT', 'sito/testi', { valori: { 'sito:testata.camicia': null, 'sito:testata.camicia_breve': null, 'sito:testata.menu': null } });
  controlla('… e tornano quelle di partenza', r.ok && await aspettaPagina(page, '/chi-siamo/', (h) => h.includes('>Menu</a>')));
  const dopo = await misuraTestata(browser, devices['iPhone 14']);
  controlla(`iPhone 14, scritte di partenza: il logo com'era (${dopo.logo} px)`, dopo.logo === 91 && !dopo.tagliate.length, JSON.stringify(dopo));
}

/**
 * Una parola lunga in un testo corto (pagine-3): nei titoli grandi sul telefono va a capo a metà. La finestra lo dice
 * mentre si scrive, senza fermare il salvataggio.
 */
async function proveParolaLunga(page, telefono) {
  console.log(`\nuna parola lunga in un titolo (${telefono ? 'telefono' : 'computer'})`);
  const p = await paginaApi(page, 'chi-siamo');
  const t = testiDi(p).find((x) => x.tipo === 'testo' && !x.area && /titolo$/.test(x.id) && x.max >= 30);
  controlla('Chi siamo ha un titolo da provare', !!t, testiDi(p).map((x) => `${x.id} ${x.tipo} ${x.max}`).join(', '));
  if (!t) return;
  await quiete(page);
  await page.goto(`${BASE}/gestione/#/testi/chi-siamo`);
  await riga(page, t.id).waitFor();
  await tocca(page, riga(page, t.id), telefono);
  const f = finestra(page);
  await f.waitFor();
  const avviso = f.locator('[data-parola-lunga]');
  controlla(`«${t.nome}», com'è: nessun avviso`, await avviso.isHidden());
  await scrivi(page, f.locator('textarea'), 'La personalizzazione', telefono);
  controlla(`… «La personalizzazione»: «${(await avviso.textContent()).slice(0, 60)}…»`, await avviso.isVisible() && (await avviso.textContent()).startsWith('«personalizzazione» è una parola lunga'));
  controlla('… e Salva resta un tasto che va (è un consiglio)', await f.locator('button[type=submit]').isEnabled());
  await scrivi(page, f.locator('textarea'), pulito(t.valore), telefono);
  controlla('… rimesso com\'era: l\'avviso sparisce', await avviso.isHidden());
  await tocca(page, f.locator('.g-x'), telefono);
  await f.waitFor({ state: 'detached', timeout: 4000 }).catch(() => {});
}

/**
 * I nomi dei dettagli e delle iniziali della scheda del su misura si cambiano in un posto solo, «Camicia su misura»
 * (trasversale-1): qui non ci sono più. La riga dei colli che il sito nasconde lo dice, e con il nome nuovo di un
 * collo, anche se contiene quello di prima, si vede di nuovo.
 */
async function proveNomiAltrove(page) {
  console.log('\nnomi dei dettagli: un posto solo');
  let home = await paginaApi(page, 'home');
  const su = home.sezioni.find((s) => s.id === 'su-misura');
  controlla('Su misura: nessun «Nome del dettaglio» né il nome delle iniziali fra i testi', !su.testi.some((t) => /dettagli_nomi|iniziali\.nome$/.test(t.id)), su.testi.map((t) => t.id).join(', '));
  controlla('… e la riga in cima dice dove si cambiano', su.nota.includes('Camicia su misura') && su.nota.includes('Personalizzazioni e colli'));
  const RIGA = 'home:porta_su_misura.scelte.colli.dettaglio';
  let r = await api(page, 'PATCH', 'configuratore/scelte', { collo: 'coreano', nome: 'Coreano classico' });
  controlla('collo «Coreano» rinominato «Coreano classico»', r.ok, JSON.stringify(r));
  home = await paginaApi(page, 'home');
  const riga0 = testiDi(home).find((t) => t.id === RIGA);
  controlla(`la riga dei colli («${riga0.valore}») ora non si vede: lo dice`, /non si vede/.test(riga0.nonSiVede || ''), riga0.nonSiVede);
  await quiete(page);
  await page.goto(`${BASE}/gestione/#/testi/home`);
  await riga(page, RIGA).waitFor();
  controlla('… la riga ha «Non si vede»', (await riga(page, RIGA).locator('.g-pillola', { hasText: 'Non si vede' }).count()) === 1);
  await tocca(page, riga(page, RIGA), false);
  const f = finestra(page);
  await f.waitFor();
  controlla('… e la finestra dice perché', (await f.textContent()).includes('nomina un collo spento, o con il nome di prima'));
  await scrivi(page, f.locator('textarea'), 'Dal francese al coreano classico', false);
  await f.locator('button[type=submit]').click();
  await f.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  const ok = await aspettaPagina(page, '/', (h) => h.includes('Dal francese al coreano classico'));
  controlla('riscritta con il nome nuovo (che contiene quello di prima): sul sito si vede', ok);
  await riga(page, RIGA).locator('.g-pillola', { hasText: 'Cambiato' }).waitFor({ timeout: 4000 }).catch(() => {});
  controlla('… e la riga non dice più «Non si vede»', !(await riga(page, RIGA).locator('.g-pillola', { hasText: 'Non si vede' }).count()));
  // le iniziali spente: i testi del loro riquadro non si vedono, e lo dicono
  r = await api(page, 'PATCH', 'configuratore/scelte', { personalizzazione: 'iniziali', accesa: false });
  home = await paginaApi(page, 'home');
  const ini = testiDi(home).filter((t) => /iniziali\.(esempio|dettaglio)$/.test(t.id));
  controlla('iniziali spente: i due testi del loro riquadro dicono che non si vedono', r.ok && ini.length === 2 && ini.every((t) => /iniziali sono spente/.test(t.nonSiVede || '')), JSON.stringify(ini.map((t) => t.nonSiVede)));
  // (com'era)
  await api(page, 'PATCH', 'configuratore/scelte', { personalizzazione: 'iniziali', accesa: true });
  const coreano = (await api(page, 'GET', 'configuratore/scelte')).colli.find((c) => c.id === 'coreano');
  r = await api(page, 'PATCH', 'configuratore/scelte', { collo: 'coreano', nome: coreano.partenza });
  controlla('il collo torna al nome di partenza', r.ok && r.colli.find((c) => c.id === 'coreano').nome === coreano.partenza, JSON.stringify(r).slice(0, 300));
  await api(page, 'PUT', 'sito/testi', { valori: { [RIGA]: null } });
  home = await paginaApi(page, 'home');
  controlla('tutto com\'era: nessun testo che «non si vede»', !testiDi(home).some((t) => t.nonSiVede), testiDi(home).filter((t) => t.nonSiVede).map((t) => t.id).join(', '));
  controlla('… e sul sito la riga dei colli di partenza', await aspettaPagina(page, '/', (h) => h.includes('Dal francese al coreano<')));
}

/**
 * I paragrafi delle condizioni di vendita che il sito scrive da solo (prezzi, sconti, consegna, ritiro, bottone;
 * trasversale-2) non sono fra i testi: cambiati a mano non seguirebbero più «Camicia su misura». La parte lo dice.
 */
async function proveCondizioni(page) {
  console.log('\ncondizioni di vendita: i paragrafi che scrive il sito');
  const p = await paginaApi(page, 'condizioni');
  const testi = testiDi(p);
  const frasi = ['Il prezzo di una camicia', 'Puoi ritirare la camicia in laboratorio', 'Oppure la spediamo.', 'Per ordini più grandi e per il bottone personalizzato',
    'I giorni si contano da quando il sarto', 'Online puoi ordinare fino a', 'Spediamo in Italia e negli altri Paesi'];
  const dentro = testi.filter((t) => frasi.some((x) => t.partenza.includes(x)));
  controlla(`nessun paragrafo con prezzi, consegna, ritiro o bottone fra i ${testi.length} testi`, testi.length > 10 && !dentro.length, dentro.map((t) => t.id).join(', '));
  const conNota = p.sezioni.filter((s) => (s.nota || '').startsWith('I paragrafi con prezzi, sconti e consegne qui non ci sono'));
  controlla(`le parti che li hanno lo dicono (${conNota.map((s) => s.nome).join(', ')})`, conNota.length >= 2);
  // il Worker: il paragrafo dei prezzi, mandato a mano, non si salva (e la pagina resta com'era)
  const c = JSON.parse(readFileSync(join(__dirname, '../worker/generato/contesto.json'), 'utf8'));
  const sezioni = c.testi.legale.condizioni.sezioni;
  const i = sezioni.findIndex((x) => (x.paragrafi || []).some((y) => y.startsWith('Il prezzo di una camicia')));
  const j = sezioni[i].paragrafi.findIndex((y) => y.startsWith('Il prezzo di una camicia'));
  const id = `legale:condizioni.sezioni.${i}.paragrafi.${j}`;
  const r = await api(page, 'PUT', 'sito/testi', { valori: { [id]: 'Paragrafo dei prezzi cambiato a mano.' } });
  controlla(`… e il Worker non prende il paragrafo dei prezzi mandato a mano (${id})`, r.ok && r.cambiati === 0 && !testi.some((t) => t.id === id), JSON.stringify(r));
  controlla('… sul sito resta quello che scrive il sito', !(await html(page, '/condizioni-di-vendita/')).includes('Paragrafo dei prezzi cambiato a mano.'));
}

// ------------------------------------------------------------------ via

(async () => {
  // (i tentativi d'accesso si sommano da una prova all'altra: si parte da zero)
  try { sql('DELETE FROM tentativi'); } catch (e) { console.log(`  (tentativi non svuotati: ${String(e.message).split('\n')[0]})`); }
  const browser = await chromium.launch();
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
    const prove = telefono ? [proveSchermate, proveDomande, proveRicontrolla, proveCoppie, proveParolaLunga]
      : [proveMolti, proveControlli, proveSchermate, proveDomande, proveRicontrolla, proveCoppie, proveTestataStretta, proveParolaLunga, proveNomiAltrove, proveCondizioni];
    for (const prova of prove) {
      try { await prova(page, prova === proveTestataStretta ? browser : telefono); } catch (e) { controlla(`${prova.name}: si è fermata`, false, e.stack || e); }
    }
    controlla('nessun errore nella console', !errori.length, errori.join(' | '));
    await contesto.close();
  }
  await browser.close();
  console.log(`\n${passati} controlli passati, ${falliti} falliti`);
  process.exit(falliti ? 1 : 0);
})();
