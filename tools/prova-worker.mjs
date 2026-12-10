// Controlla il Worker del sito vero (worker/index.js) e quello di endero.men (worker/anteprima.js, wrangler.sito.toml)
// senza Cloudflare: si avviano, ricevono i moduli e gli ordini, cancellano le richieste vecchie come promette
// l'informativa privacy, rimandano gli ordini pagati che non sono arrivati a Endero.
//
//   node tools/prova-worker.mjs
//
// Perché serve: «wrangler deploy --dry-run» non si accorge di un Worker che non parte. Il 2026-11-20 due costanti
// esportate dal file principale lo bloccavano (Cloudflare prende ogni cosa esportata per un punto d'ingresso, e un
// numero non lo è): qui si guarda che esporti solo funzioni.
import { build } from 'esbuild';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'node:http';
import { createHmac } from 'node:crypto';

const RADICE = join(dirname(fileURLToPath(import.meta.url)), '..');
let passati = 0;
const falliti = [];
const controlla = (nome, vero, dettaglio = '') => {
  if (vero) passati++; else falliti.push(nome + (dettaglio ? ` (${dettaglio})` : ''));
  console.log(`${vero ? '  ok ' : '  NO '} ${nome}${!vero && dettaglio ? ' → ' + dettaglio : ''}`);
};

// il Worker com'è caricato su Cloudflare: un file solo, con i testi dentro
const cartella = mkdtempSync(join(tmpdir(), 'endero-worker-'));
const uscita = join(cartella, 'worker.mjs');
await build({ entryPoints: [join(RADICE, 'worker/index.js')], bundle: true, format: 'esm', platform: 'neutral', outfile: uscita, logLevel: 'silent' });
const worker = await import(pathToFileURL(uscita));
const conservazione = await import(pathToFileURL(join(RADICE, 'worker/conservazione.mjs')));
// il Worker di endero.men (e dell'anteprima): i file dall'archivio KV, il cui elenco qui è vuoto
const lavoro = join(cartella, 'anteprima.mjs');
await build({ entryPoints: [join(RADICE, 'worker/anteprima.js')], bundle: true, format: 'esm', platform: 'neutral', outfile: lavoro, logLevel: 'silent', mainFields: ['module', 'main'],
  plugins: [{ name: 'manifesto', setup(b) { b.onResolve({ filter: /^__STATIC_CONTENT_MANIFEST$/ }, () => ({ path: 'm', namespace: 'm' })); b.onLoad({ filter: /.*/, namespace: 'm' }, () => ({ contents: 'export default "{}"' })); } },
    // (il servizio di posta per il sito di prova, worker/posta.mjs: su Cloudflare WorkerEntrypoint c'è già; qui un sostituto)
    { name: 'cloudflare', setup(b) { b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: 'w', namespace: 'cf' })); b.onLoad({ filter: /.*/, namespace: 'cf' }, () => ({ contents: 'export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }' })); } }] });
const anteprima = await import(pathToFileURL(lavoro));
// i codici sconto (worker/codici.mjs), per provare da soli i loro pezzi
await build({ entryPoints: [join(RADICE, 'worker/codici.mjs')], bundle: true, format: 'esm', platform: 'neutral', outfile: join(cartella, 'codici.mjs'), logLevel: 'silent' });
const codici = await import(pathToFileURL(join(cartella, 'codici.mjs')));
// dal Worker (worker/ordine.mjs): il cron di ogni quarto d'ora, e il tetto alle miniature degli ordini non pagati
const sorgenteOrdine = readFileSync(join(RADICE, 'worker/ordine.mjs'), 'utf8');
const RIMANDA_CRON = /export const RIMANDA_CRON = '([^']+)'/.exec(sorgenteOrdine)?.[1];
const MINIATURE_MASSIME = Number(/export const MINIATURE_MASSIME = (\d+);/.exec(sorgenteOrdine)?.[1]);

console.log('Il Worker si avvia');
// il servizio di posta per il sito di prova (worker/posta.mjs): solo un codice di 6 cifre, solo verso GESTORI_EMAIL
{
  const P = anteprima.Posta;
  controlla('anteprima.js: esporta il servizio di posta «Posta» per il sito di prova', typeof P === 'function' && typeof P.prototype?.codiceGestione === 'function');
  const mandate = [];
  const fetchVero = globalThis.fetch;
  globalThis.fetch = async (u, o) => { mandate.push({ u: String(u), corpo: JSON.parse(o.body) }); return new Response('{}', { status: 200 }); };
  try {
    const env = { GESTORI_EMAIL: ' uno@esempio.it, Due@Esempio.it ', RESEND_API_KEY: 'finta', EMAIL_MITTENTE: 'Endero <noreply@endero.men>' };
    const p = new P({}, env);
    const esiti = [await p.codiceGestione('uno@esempio.it', '123456'), await p.codiceGestione('DUE@esempio.it', '654321'),
      await p.codiceGestione('altro@esempio.it', '123456'), await p.codiceGestione('uno@esempio.it', 'ciao a tutti'),
      await p.codiceGestione('uno@esempio.it', '1234567'), await new P({}, { ...env, GESTORI_EMAIL: '' }).codiceGestione('uno@esempio.it', '123456'),
      await new P({}, { ...env, RESEND_API_KEY: '' }).codiceGestione('uno@esempio.it', '123456')];
    controlla('posta: manda solo alle email ammesse e solo un codice di 6 cifre', esiti.join() === 'true,true,false,false,false,false,false' && mandate.length === 2, esiti.join());
    controlla('posta: l\'email dice «Sito di prova» e contiene il codice, a una persona sola', mandate.every((m) => m.u === 'https://api.resend.com/emails' && m.corpo.to.length === 1 && /^Sito di prova/.test(m.corpo.subject))
      && mandate[0].corpo.to[0] === 'uno@esempio.it' && mandate[0].corpo.text.includes('123456') && mandate[1].corpo.to[0] === 'due@esempio.it', JSON.stringify(mandate.map((m) => [m.corpo.to, m.corpo.subject])));
  } finally { globalThis.fetch = fetchVero; }
}
// Il Worker rifà le pagine cambiate dal backoffice con worker/generato/contesto.json: deve venire dallo stesso build di
// dist/, altrimenti le pagine rifatte escono diverse da quelle caricate (senza antispam, senza la nota del pagamento di
// prova, aperte o chiuse a Google). Il 2026-12-09 tools/prova-seo.mjs lasciava quello del build pubblico.
{
  const DIST = join(RADICE, 'dist'), CONTESTO = join(RADICE, 'worker/generato/contesto.json');
  const pagina = (p) => (existsSync(join(DIST, p)) ? readFileSync(join(DIST, p), 'utf8') : null);
  const [sede, conf, home] = ['dove-siamo/index.html', 'camicie-su-misura/configuratore/index.html', 'index.html'].map(pagina);
  if (existsSync(CONTESTO) && sede && conf && home) {
    const c = JSON.parse(readFileSync(CONTESTO, 'utf8'));
    const chiave = /data-sitekey="([^"]*)"/.exec(sede)?.[1] || '';
    controlla('contesto.json e dist/: stessa chiave dell\'antispam', chiave === (c.base?.turnstile || ''), `dist «${chiave}», contesto «${c.base?.turnstile || ''}»`);
    const prova = conf.includes('configura__nota-paga--prova');
    controlla('contesto.json e dist/: stessa nota del pagamento di prova', prova === Boolean(c.base?.pagamentoProva), `dist ${prova}, contesto ${Boolean(c.base?.pagamentoProva)}`);
    const chiusa = /<meta name="robots" content="noindex/.test(home.slice(0, home.indexOf('</head>')));
    controlla('contesto.json e dist/: tutte e due chiuse o aperte a Google', chiusa === Boolean(c.anteprima), `dist ${chiusa ? 'chiusa' : 'aperta'}, contesto ${c.anteprima ? 'chiuso' : 'aperto'}`);
  } else console.log('  (dist/ o worker/generato/contesto.json non ci sono: si controllano dopo un build)');
}
for (const [nomeW, W, toml] of [['index.js', worker, 'wrangler.toml'], ['anteprima.js (endero.men)', anteprima, 'wrangler.sito.toml']]) {
  const nomi = Object.keys(W).filter((n) => n !== 'default');
  controlla(`${nomeW}: esporta solo funzioni (altrimenti Cloudflare non lo avvia)`, nomi.every((n) => typeof W[n] === 'function'), nomi.filter((n) => typeof W[n] !== 'function').join(', '));
  controlla(`${nomeW}: ha fetch e scheduled`, typeof W.default?.fetch === 'function' && typeof W.default?.scheduled === 'function');
  // un cron solo, ogni quarto d'ora, uguale a quello del Worker (gli ordini da rimandare; la pulizia della notte gira
  // con lo stesso, nel giro delle 3:15): i cron si contano per account Cloudflare
  const elenco = /\[triggers\][\s\S]*?crons\s*=\s*\[([^\]]*)\]/.exec(readFileSync(join(RADICE, toml), 'utf8'))?.[1] || '';
  const cron = [...elenco.matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  controlla(`${toml}: un cron solo, quello di ogni quarto d'ora`, cron.length === 1 && cron[0] === RIMANDA_CRON, cron.join(' | '));
}

// un database vero (SQLite, come D1) con lo schema del sito
const nuovoDb = () => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(join(RADICE, 'db/schema.sql'), 'utf8'));
  // D1 visto dal Worker: prepare(...).bind(...).run() / .first() / .all()
  return {
    db,
    d1: {
      prepare: (sql) => {
        let valori = [];
        // (i parametri numerati, ?1 ?2, come li accetta D1: lo stesso numero si può ripetere)
        const s = () => db.prepare(sql);
        const passo = {
          bind: (...v) => { valori = v; return passo; },
          run: async () => ({ meta: { changes: Number(s().run(...valori).changes) } }),
          first: async () => s().get(...valori) ?? null,
          all: async () => ({ results: s().all(...valori) }),
        };
        return passo;
      },
    },
  };
};

console.log('I moduli');
{
  const { db, d1 } = nuovoDb();
  const invia = (campi) => {
    const corpo = new URLSearchParams({ privacy: 'si', ...campi });
    return worker.default.fetch(new Request('https://www.endero.it/api/contatto', { method: 'POST', body: corpo, headers: { Accept: 'application/json', Origin: 'https://www.endero.it', 'Content-Type': 'application/x-www-form-urlencoded' } }), { DB: d1 });
  };
  const r = await invia({ tipo: 'presa-misure', nome: 'Mario Prova', telefono: '+39 333 000 0005', email: ' Mario@X.it ' });
  controlla('una prenotazione si salva', r.status === 200 && (await r.json()).ok === true, String(r.status));
  const riga = db.prepare('SELECT telefono, email, chiave_telefono, chiave_email FROM richieste').get();
  controlla('con telefono ed email come li ha scritti, e le chiavi per riconoscere la persona', riga?.telefono === '+39 333 000 0005' && riga?.chiave_telefono === '3330000005' && riga?.chiave_email === 'mario@x.it', JSON.stringify(riga));
  const senza = await invia({ tipo: 'presa-misure', nome: 'Mario Prova', telefono: '' });
  const s = await senza.json();
  controlla('senza telefono non si salva, e il Worker dice quale campo manca', senza.status === 422 && s.campo === 'telefono', JSON.stringify(s));
  // gli stessi controlli della pagina (src/controlli.mjs): chi aggira lo script trova il Worker
  const prove = [
    [{ tipo: 'contatto', nome: 'Mario', telefono: '333 1234567', messaggio: 'x' }, 'nome'],
    [{ tipo: 'contatto', nome: 'Mario Rossi', telefono: 'chiamami', messaggio: 'x' }, 'telefono'],
    [{ tipo: 'contatto', nome: 'Mario Rossi', telefono: '000 000 0000', messaggio: 'x' }, 'telefono'],
    [{ tipo: 'contatto', nome: 'Mario Rossi', telefono: '333 1234567', email: 'mario@gmail', messaggio: 'x' }, 'email'],
    [{ tipo: 'contatto', nome: 'Mario Rossi', telefono: '333 1234567', messaggio: ' ' }, 'messaggio'],
    [{ tipo: 'contatto', nome: 'Mario Rossi', telefono: '333 1234567', messaggio: 'x', privacy: '' }, 'privacy'],
    [{ tipo: 'rivenditore', nome: 'Mario Rossi', telefono: '333 1234567', citta: 'Napoli', nazione: 'Italia', interesse: 'Rivenditore Endero' }, 'email'],
    [{ tipo: 'rivenditore', nome: 'Mario Rossi', telefono: '333 1234567', email: 'a@b.it', citta: 'Napoli 3', nazione: 'Italia', interesse: 'Rivenditore Endero' }, 'citta'],
    [{ tipo: 'rivenditore', nome: 'Mario Rossi', telefono: '333 1234567', email: 'a@b.it', citta: 'Napoli', nazione: 'Italia', interesse: 'Rivenditore Endero', partita_iva: '08887031213' }, 'partita_iva'],
    [{ tipo: 'rivenditore', nome: 'Mario Rossi', telefono: '333 1234567', email: 'a@b.it', citta: 'Napoli', nazione: 'Italia', interesse: 'Rivenditore Endero', profilo: 'il mio negozio' }, 'profilo'],
    [{ tipo: 'rivenditore', nome: 'Mario Rossi', telefono: '333 1234567', email: 'a@b.it', citta: 'Napoli', nazione: 'Italia' }, 'interesse'],
  ];
  for (const [campi, atteso] of prove) {
    const x = await invia(campi);
    const j = await x.json();
    controlla(`${campi.tipo}: ${atteso} sbagliato → 422 con il campo`, x.status === 422 && j.campo === atteso && Boolean(j.errore), JSON.stringify(j));
  }
  const buono = await invia({ tipo: 'rivenditore', nome: "Anna D'Angelo", telefono: '+44 20 7946 0958', email: 'anna@negozio.co.uk', citta: 'London', nazione: 'Regno Unito', interesse: 'Produzione conto terzi', partita_iva: 'GB123456789', profilo: '@negozio_london' });
  controlla('un rivenditore straniero scritto bene si salva', buono.status === 200, String(buono.status));
}

console.log('La stessa persona');
for (const [scritto, atteso] of [['333 000 0005', '3330000005'], ['+39 333-000-0005', '3330000005'], ['0039 3330000005', '3330000005'], ['(+39) 347 000 1111', '3470001111'], ['393470001111', '3470001111'], ['\u202a+39 333 123 4567\u202c', '3331234567'], ['Tel. 333.000.0005', '3330000005'], ['+41 79 123 45 67', '41791234567'], ['0041 79 123 45 67', '41791234567'], ['081 123 4567', '0811234567'], ['+39 081 123 4567', '0811234567'], ['', '']]) {
  controlla(`telefono «${scritto}» → ${atteso || 'vuoto'}`, conservazione.chiaveTelefono(scritto) === atteso, conservazione.chiaveTelefono(scritto));
}

console.log('Dopo 24 mesi dall\'ultima richiesta, via');
{
  const { db, d1 } = nuovoDb();
  const fa = (mesi) => db.prepare(`SELECT strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-${mesi} months', '-1 day') AS d`).get().d;
  const metti = (nome, telefono, email, mesi) => db.prepare('INSERT INTO richieste (nome, telefono, email, chiave_telefono, chiave_email, creata) VALUES (?, ?, ?, ?, ?, ?)').run(nome, telefono, email, conservazione.chiaveTelefono(telefono), conservazione.chiaveEmail(email), fa(mesi));
  metti('vecchia, sola', '333 111 1111', '', 30);
  metti('vecchia, la persona è tornata con il telefono scritto in un altro modo', '333 222 2222', '', 30);
  metti('recente, stesso telefono', '+39 3332222222', '', 2);
  metti('vecchia, la persona è tornata con l\'email in maiuscolo', '333 333 3333', 'mario@x.it', 26);
  metti('recente, stessa email', '333 999 9999', 'Mario@X.it', 1);
  metti('di 23 mesi', '333 444 4444', '', 23);
  metti('vecchia senza email, altri senza email recenti', '333 555 5555', '', 40);
  metti('recente senza email', '333 666 6666', '', 1);
  const via = await conservazione.dimentica(d1);
  const restano = db.prepare('SELECT nome FROM richieste ORDER BY id').all().map((x) => x.nome);
  controlla('cancella solo quelle di più di 24 mesi della persona che non è tornata', via === 2 && !restano.includes('vecchia, sola') && !restano.includes('vecchia senza email, altri senza email recenti') && restano.length === 6, `${via} cancellate; restano: ${restano.join(' | ')}`);
  // con molte richieste la cancellazione usa gli indici, non confronta ogni riga con tutte le altre
  const piano = db.prepare('EXPLAIN QUERY PLAN ' + conservazione.DIMENTICA).all().map((x) => x.detail).join(' | ');
  controlla('usa gli indici per telefono ed email', /richieste_per_telefono/.test(piano) && /richieste_per_email/.test(piano), piano);
  // e i due Worker la fanno partire da sé, nel giro delle 3:15 (ora di Greenwich); negli altri giri del quarto d'ora no
  // (lì si rimandano solo gli ordini pagati che non sono arrivati)
  const conta = () => db.prepare('SELECT COUNT(*) AS n FROM richieste').get().n;
  for (const [nomeW, W] of [['index.js', worker], ['anteprima.js', anteprima]]) {
    const prima = conta();
    metti('altra vecchia', '333 777 7777', '', 30);
    const attese = [];
    const giro = (ora) => W.default.scheduled({ cron: RIMANDA_CRON, scheduledTime: Date.parse(`2026-12-01T${ora}:00Z`) }, { DB: d1 }, { waitUntil: (p) => attese.push(p) }).then(() => Promise.all(attese));
    await giro('03:00'); await giro('03:30'); await giro('15:15');
    const quarto = conta();
    await giro('03:15');
    controlla(`${nomeW}: il giro delle 3:15 la cancella, gli altri giri del quarto d'ora no`, quarto === prima + 1 && conta() === prima, `${prima} → ${quarto} → ${conta()}`);
  }
}

// ---------------------------------------------------------------- l'ordine del configuratore (worker/ordine.mjs)
//
// Una Stripe finta in locale (porta 8900, o la prima libera dopo), raggiunta tramite STRIPE_API come farebbe il Worker
// con quella vera; Resend finto (nessuna email parte davvero), come in tools/prova-email.mjs. Solo dati inventati.
console.log('L\'ordine del configuratore');
{
  const catalogo = JSON.parse(readFileSync(join(RADICE, 'contenuti/it/tessuti.json'), 'utf8'));
  const [T1, T2, T3] = catalogo.tessuti.map((t) => t.id);
  // Stripe finta: ricorda le richieste e risponde come Checkout
  const aStripe = [];
  let stripeRisponde = 200, stripeChiude = true, stripeStato = 'complete';
  const server = createServer((req, res) => {
    let corpo = '';
    req.on('data', (x) => { corpo += x; });
    req.on('end', () => {
      aStripe.push({ percorso: req.url, intestazioni: req.headers, corpo: new URLSearchParams(corpo) });
      const n = aStripe.length;
      // la chiusura di una pagina di pagamento (POST /v1/checkout/sessions/<id>/expire)
      const chiusa = req.url.match(/^\/v1\/checkout\/sessions\/(cs_[A-Za-z0-9_]+)\/expire$/);
      if (chiusa) {
        res.writeHead(stripeChiude ? 200 : 400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(stripeChiude ? { id: chiusa[1], object: 'checkout.session', status: 'expired' } : { error: { message: 'già completata' } }));
        return;
      }
      // com'è una pagina di pagamento (GET /v1/checkout/sessions/<id>)
      const letta = req.method === 'GET' && req.url.match(/^\/v1\/checkout\/sessions\/(cs_[A-Za-z0-9_]+)$/);
      if (letta) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: letta[1], object: 'checkout.session', status: stripeStato }));
        return;
      }
      res.writeHead(stripeRisponde, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(stripeRisponde === 200 ? { id: `cs_test_${n}`, object: 'checkout.session', url: `https://checkout.stripe.com/c/pay/cs_test_${n}` } : { error: { message: 'finta' } }));
    });
  });
  let porta = 8900;
  for (;;) {
    try { await new Promise((ok, no) => { server.once('error', no); server.listen(porta, '127.0.0.1', ok); }); break; } catch { porta++; if (porta > 8920) throw new Error('nessuna porta libera'); }
  }
  // Resend finto: tutto ciò che non va a Stripe finta passa da qui e non esce
  const email = [];
  let resendRisponde = 200;
  const veraFetch = globalThis.fetch;
  globalThis.fetch = async (indirizzo, opzioni = {}) => {
    const u = String(indirizzo);
    if (u.startsWith(`http://127.0.0.1:${porta}`)) return veraFetch(indirizzo, opzioni);
    if (u === 'https://api.resend.com/emails') { email.push(JSON.parse(opzioni.body)); return new Response('{"id":"e"}', { status: resendRisponde }); }
    throw new Error(`richiesta inattesa verso ${u}`);
  };

  // la configurazione riservata, con numeri e nomi INVENTATI (quelli veri stanno solo nell'archivio KV)
  const TAGLIE = [38, 39, 40, 41, 42, 43, 44, 45];
  const cresce = (da, passo) => TAGLIE.map((_, i) => Math.round((da + passo * i) * 10) / 10);
  const riservato = {
    'riservato/taglie': JSON.stringify({ taglie: TAGLIE, regole: { verifica: 8 }, misure: {
      spalla: cresce(44, 1), spallina: cresce(15, 0.5), torace: cresce(100, 4), pancia: cresce(90, 4), bacino: cresce(96, 4),
      lunghezza_manica: cresce(64, 1), braccio: cresce(34, 1.5), avambraccio: cresce(28, 1), lunghezza_davanti: cresce(66, 1), lunghezza_dietro: cresce(76, 1.5) } }),
    'riservato/tessuti': JSON.stringify({ [T1]: { articolo: 'Articolo Finto', codice: 'F-001', cartella: 'Cartella Prova', posizione: '3' }, [T2]: { articolo: 'Altro Finto', codice: 'F-002' } }),
  };
  const RISERVATO = { get: async (k) => riservato[k] ?? null };

  // la camicia campione della taglia 41 finta, stesa sul tavolo (le larghezze a metà), con la manica 6 cm più corta
  const ORDINE = {
    quantita: '1', tessuto: T1, collo: 'francese', taschino: 'no', asola: 'no', bottone: 'tinta', filato_bottone: '', iniziali: 'no',
    interno_collo: 'standard', interno_polso: 'standard', polsino: 'standard', fintone: 'standard',
    giro_collo: '41', spalla: '47', spallina: '16,5', torace: '56', pancia: '51', bacino: '54', lunghezza_manica: '61',
    braccio: '19,25', avambraccio: '15,5', polso: '11', lunghezza_davanti: '69', lunghezza_dietro: '80,5',
    nome: 'Mario Prova', telefono: '333 000 0001', email: 'mario@esempio.it', spedizione: 'ritiro', privacy: 'si',
  };
  const SPEDIRE = { spedizione: 'cinque', destinatario: 'Mario Prova', indirizzo: 'Via Inventata 1', cap: '80100', citta: 'Napoli', provincia: 'NA', note_consegna: 'Citofono Prova' };
  const TUTTE = { taschino: 'si', taschino_tessuto: T2, asola: 'si', asola_colore: 'rosso', bottone: 'contrasto', filato_bottone: 'blu',
    iniziali: 'si', iniziali_posizione: 'polso', iniziali_lettere: 'MP', iniziali_colore: 'bianco', interno_collo: 'personalizzato', interno_collo_tessuto: T2,
    interno_polso: 'personalizzato', interno_polso_tessuto: T3, polsino: 'personalizzato', polsino_tessuto: T3,
    fintone: 'personalizzato', fintone_tessuto: T2 };
  const SITO = 'https://endero.men';
  const manda = (env, dati, { json = true, origine = SITO, ip = '' } = {}) => worker.default.fetch(new Request(`${SITO}/api/ordine`, {
    method: 'POST',
    body: json ? JSON.stringify(dati) : new URLSearchParams(dati),
    headers: { ...(json ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { 'Content-Type': 'application/x-www-form-urlencoded' }), Origin: origine, ...(ip ? { 'CF-Connecting-IP': ip } : {}) },
  }), env, { waitUntil: () => {} });
  const quanti = (db) => db.prepare('SELECT COUNT(*) AS n FROM ordini').get().n;

  // senza chiavi: lo stato di oggi
  {
    const { db, d1 } = nuovoDb();
    const r = await manda({ DB: d1, RISERVATO }, ORDINE);
    const j = await r.json();
    controlla('senza la chiave di Stripe: ordine controllato, risposta «non_attivo»', r.status === 200 && j.ok === true && j.pagamento === 'non_attivo', JSON.stringify(j));
    controlla('… e non si salva nulla, non si chiama Stripe', quanti(db) === 0 && aStripe.length === 0);
    const e = await (await manda({ DB: d1 }, { ...ORDINE, tessuto: 'z999' })).json();
    controlla('anche senza chiavi un ordine sbagliato riceve gli errori', e.ok === false && !!e.errori?.tessuto, JSON.stringify(e));
  }

  const { db, d1 } = nuovoDb();
  const env = { DB: d1, RISERVATO, STRIPE_SECRET_KEY: 'sk_test_finta', STRIPE_WEBHOOK_SECRET: 'whsec_finta', STRIPE_API: `http://127.0.0.1:${porta}`,
    RESEND_API_KEY: 'finta', EMAIL_ORDINI: 'reparto@esempio.it, ennio@esempio.it', EMAIL_DESTINATARIO: 'altro@esempio.it', EMAIL_MITTENTE: 'Endero <noreply@endero.men>' };

  // ordine con tutte le personalizzazioni e la spedizione, con un prezzo «manomesso» dal browser
  let r = await manda(env, { ...ORDINE, ...TUTTE, ...SPEDIRE, quantita: '2', prezzo: '1', totale: '0.01', camicia: '1', conti: { totale: 1 } });
  let j = await r.json();
  controlla('con la chiave: si apre il pagamento e la pagina riceve l\'indirizzo di Stripe', r.status === 200 && j.ok && /^https:\/\/checkout\.stripe\.com\//.test(j.vai || ''), JSON.stringify(j));
  let riga = db.prepare('SELECT * FROM ordini ORDER BY n DESC').get();
  controlla('salvato «da pagare», con numero leggibile e id non indovinabile', riga?.stato === 'da_pagare' && /^E-\d{4}-000001$/.test(riga.numero) && /^[0-9a-f]{32}$/.test(riga.id), JSON.stringify({ stato: riga?.stato, numero: riga?.numero, id: riga?.id }));
  controlla('prezzo rifatto dal Worker (150 € × 2, spedizione gratis sopra 200): quello del browser non conta', riga.camicia_centesimi === 30000 && riga.quantita === 2 && riga.spedizione_centesimi === 0 && riga.totale_centesimi === 30000, `${riga.camicia_centesimi} (${riga.quantita} camicie) + ${riga.spedizione_centesimi} = ${riga.totale_centesimi}`);
  controlla('la sessione di Stripe è salvata sull\'ordine', riga.sessione === 'cs_test_1', riga.sessione);
  const pulito = JSON.parse(riga.ordine);
  controlla('il fintone personalizzato è salvato con il suo tessuto (nona personalizzazione, 2026-12-03)', pulito.camicie[0].fintone?.tessuto === T2 && pulito.conti.righe[0].personalizzazioni.length === 9, JSON.stringify(pulito.camicie[0].fintone));
  controlla('nell\'ordine salvato non ci sono campi inventati dal browser', !('prezzo' in pulito) && pulito.conti.totale === 30000 && pulito.camicie[0].iniziali.lettere === 'MP');
  const t = JSON.parse(riga.taglia || '{}');
  controlla('taglia calcolata con la tabella riservata (le larghezze raddoppiate): «Taglia 41 · manica −6 cm»', t.riga === 'Taglia 41 · manica −6 cm' && t.daVerificare === false, JSON.stringify(t));
  let s = aStripe[0];
  const p = s?.corpo;
  controlla('a Stripe: indirizzo, chiave, idempotenza con l\'id dell\'ordine', s?.percorso === '/v1/checkout/sessions' && s.intestazioni.authorization === 'Bearer sk_test_finta' && s.intestazioni['idempotency-key'] === riga.id);
  controlla('a Stripe: pagamento in euro, una riga per le camicie (15000 centesimi × 2)', p.get('mode') === 'payment' && p.get('line_items[0][price_data][currency]') === 'eur' && p.get('line_items[0][price_data][unit_amount]') === '15000' && p.get('line_items[0][quantity]') === '2' && p.get('line_items[0][price_data][product_data][name]') === 'Camicia su misura Endero');
  controlla('a Stripe: spedizione gratis, quindi nessuna riga per la spedizione', !p.has('line_items[1][price_data][unit_amount]'));
  controlla('a Stripe: email del cliente, riferimento e metadati con l\'id, lingua italiana', p.get('customer_email') === 'mario@esempio.it' && p.get('client_reference_id') === riga.id && p.get('metadata[ordine]') === riga.id && p.get('metadata[numero]') === riga.numero && p.get('locale') === 'it');
  controlla('a Stripe: ritorno al configuratore, fatto o annullato', p.get('success_url') === `${SITO}/camicie-su-misura/configuratore/?ordine=fatto` && p.get('cancel_url') === `${SITO}/camicie-su-misura/configuratore/?ordine=annullato`);
  const primo = riga;

  // un ordine con la spedizione che si paga: due righe a Stripe
  r = await manda(env, { ...ORDINE, ...SPEDIRE, quantita: '1' });
  s = aStripe[1];
  controlla('spedizione in 5 giorni a 80 €: 8000 + una riga di spedizione da 3000', (await r.json()).ok && s.corpo.get('line_items[0][price_data][unit_amount]') === '8000' && s.corpo.get('line_items[1][price_data][unit_amount]') === '3000' && s.corpo.get('line_items[1][quantity]') === '1', s && [...s.corpo].filter(([k]) => k.startsWith('line_items')).map((x) => x.join('=')).join('&'));
  controlla('numeri d\'ordine in fila', db.prepare('SELECT numero FROM ordini ORDER BY n DESC').get().numero.endsWith('000002'));

  // più camicie (2026-11-28): una riga a Stripe per camicia, al prezzo scontato (3 camicie: −10%)
  const CAMICIA_A = { ...ORDINE, quantita: '2' }, CAMICIA_B = { ...ORDINE, quantita: '1', collo: 'italiano', taschino: 'si', taschino_tessuto: T2 };
  r = await manda(env, { ...ORDINE, ...SPEDIRE, camicie: [CAMICIA_A, CAMICIA_B] });
  j = await r.json();
  s = aStripe.at(-1);
  riga = db.prepare('SELECT * FROM ordini ORDER BY n DESC').get();
  controlla('più camicie: una riga a Stripe per camicia, prezzo già scontato, spedizione gratis', j.ok && s.corpo.get('line_items[0][price_data][unit_amount]') === '7200' && s.corpo.get('line_items[0][quantity]') === '2' && s.corpo.get('line_items[1][price_data][unit_amount]') === '9000' && s.corpo.get('line_items[1][quantity]') === '1' && s.corpo.get('line_items[0][price_data][product_data][name]') === 'Camicia su misura Endero 1' && /sconto 10% compreso/.test(s.corpo.get('line_items[0][price_data][product_data][description]')) && !s.corpo.has('line_items[2][price_data][unit_amount]'), [...s.corpo].filter(([k]) => k.startsWith('line_items')).map((x) => x.join('=')).join('&'));
  controlla('più camicie: salvate con i loro conti (3 camicie, 234 €)', riga.quantita === 3 && riga.totale_centesimi === 23400 && JSON.parse(riga.ordine).camicie.length === 2 && JSON.parse(riga.ordine).camicie[1].taschino.tessuto === T2, `${riga.quantita} ${riga.totale_centesimi}`);
  controlla('più camicie: la pagina riceve il gettone per mandare le miniature', j.miniature?.o === riga.id && /^[0-9a-f]{32}$/.test(j.miniature?.t || '') && riga.gettone === j.miniature.t);
  {
    // 5 camicie a cavallo della fine della Promo Natale (le 00:00 del 7 gennaio 2027 a Roma): conta l'ora del Worker, e
    // la pagina la riceve con il totale (revisione del 2026-11-29: la pagina può aver contato con un'altra ora)
    const fine = Date.parse(JSON.parse(readFileSync(join(RADICE, 'contenuti/it/promo.json'), 'utf8')).fine);
    const veroAdesso = Date.now;
    // (e 4 camicie durante la Promo: lo sconto per quantità, che da 4 è il 15% dal 2026-11-29, prima il 10%)
    for (const [quando, unitario, totale, nome, quante = 5] of [[fine - 1000, '5600', 28000, 'un secondo prima della fine: Promo Natale, 30%'], [fine, '6800', 34000, 'alla fine: sconto per quantità, 15%'],
      [fine - 1000, '6800', 27200, 'durante la Promo Natale: sconto per quantità, 15%', 4]]) {
      Date.now = () => quando;
      try {
        j = await (await manda(env, { ...ORDINE, camicie: [{ ...ORDINE, quantita: String(quante) }] })).json();
      } finally {
        Date.now = veroAdesso;
      }
      riga = db.prepare('SELECT totale_centesimi FROM ordini ORDER BY n DESC').get();
      controlla(`${quante} camicie, ${nome}; la risposta dà il totale salvato e l'ora del Worker`, j.ok && aStripe.at(-1).corpo.get('line_items[0][price_data][unit_amount]') === unitario && riga.totale_centesimi === totale && j.totale === totale && j.adesso === quando,
        `${aStripe.at(-1).corpo.get('line_items[0][price_data][unit_amount]')} ${riga.totale_centesimi} ${j.totale} ${j.adesso}`);
    }
  }
  {
    // più camicie con la spedizione che si paga: 80 + 100 € fanno 180 €, sotto i 200, quindi la consegna in 5 giorni
    // (30 €) va a Stripe come terza riga
    j = await (await manda(env, { ...ORDINE, ...SPEDIRE, camicie: [{ ...ORDINE }, { ...ORDINE, taschino: 'si', taschino_tessuto: T2 }] })).json();
    s = aStripe.at(-1);
    riga = db.prepare('SELECT * FROM ordini ORDER BY n DESC').get();
    const voce = (k, campo) => s.corpo.get(`line_items[${k}][${campo}]`);
    controlla('più camicie con la spedizione: 8000 + 10000 a Stripe e la spedizione da 3000 come terza riga (21000)', j.ok && voce(0, 'price_data][unit_amount') === '8000' && voce(1, 'price_data][unit_amount') === '10000'
      && voce(2, 'price_data][unit_amount') === '3000' && voce(2, 'quantity') === '1' && /^Spedizione in Italia · 5 giorni/.test(voce(2, 'price_data][product_data][name') || '') && !s.corpo.has('line_items[3][price_data][unit_amount]')
      && riga.spedizione_centesimi === 3000 && riga.totale_centesimi === 21000 && j.totale === 21000, [...s.corpo].filter(([k]) => k.startsWith('line_items')).map((x) => x.join('=')).join('&'));
  }
  j = await (await manda(env, { ...ORDINE, camicie: Array(11).fill(CAMICIA_A) })).json();
  controlla('più di 10 camicie diverse: rifiutato con una frase', j.ok === false && typeof j.errori?.camicie === 'string', JSON.stringify(j.errori));
  j = await (await manda(env, { ...ORDINE, camicie: [CAMICIA_A, { ...CAMICIA_B, tessuto: 'z999' }] })).json();
  controlla('una camicia sbagliata nell\'elenco: l\'errore sotto il suo numero', j.ok === false && Array.isArray(j.errori?.camicie) && !!j.errori.camicie[1]?.tessuto && !Object.keys(j.errori.camicie[0]).length, JSON.stringify(j.errori));
  // il bottone personalizzato solo su richiesta e al più 100 camicie online (proprietario, 2026-11-29): il Worker
  // rifiuta da sé, anche se la pagina li lasciasse passare
  j = await (await manda(env, { ...ORDINE, camicie: [{ ...CAMICIA_A, bottone: 'personalizzato', quantita: '1' }, CAMICIA_B] })).json();
  controlla('bottone personalizzato: rifiutato (solo su richiesta)', j.ok === false && !!j.errori?.bottone, JSON.stringify(j.errori));
  j = await (await manda(env, { ...ORDINE, camicie: [{ ...CAMICIA_A, quantita: '60' }, { ...CAMICIA_B, quantita: '41' }] })).json();
  controlla('60 + 41 camicie: rifiutato (oltre 100 si chiede un\'offerta)', j.ok === false && !!j.errori?.pezzi, JSON.stringify(j.errori));
  j = await (await manda(env, { ...ORDINE, camicie: [{ ...CAMICIA_A, quantita: '60', prezzo: '1', sconto: '99' }, { ...CAMICIA_B, quantita: '40' }] })).json();
  riga = db.prepare('SELECT * FROM ordini ORDER BY n DESC').get();
  controlla('60 + 40 camicie vanno; i campi inventati dentro una camicia si buttano', j.ok && !('prezzo' in JSON.parse(riga.ordine).camicie[0]) && riga.quantita === 100, JSON.stringify(j).slice(0, 200));

  // ordini sbagliati: niente salvato, niente Stripe
  const primaS = aStripe.length, primaO = quanti(db);
  j = await (await manda(env, { ...ORDINE, tessuto: 'z999' })).json();
  controlla('tessuto che non esiste: rifiutato con l\'errore sul campo', j.ok === false && !!j.errori.tessuto, JSON.stringify(j));
  j = await (await manda(env, { ...ORDINE, polsino: 'personalizzato', polsino_tessuto: 'z999', giro_collo: '200', iniziali: 'si', iniziali_posizione: 'polso', iniziali_lettere: 'ABCD' })).json();
  controlla('più errori insieme, tutti nominati', j.ok === false && ['polsino_tessuto', 'giro_collo', 'iniziali_lettere'].every((k) => j.errori[k]), JSON.stringify(j.errori));
  r = await manda(env, { ...ORDINE }, { origine: 'https://altro.example' });
  controlla('da un altro sito: rifiutato', r.status === 403);
  r = await worker.default.fetch(new Request(`${SITO}/api/ordine`, { method: 'POST', body: '[1,2]', headers: { 'Content-Type': 'application/json' } }), env, {});
  controlla('JSON che non è un oggetto: rifiutato', r.status === 400);
  r = await worker.default.fetch(new Request(`${SITO}/api/ordine`, { method: 'POST', body: JSON.stringify({ ...ORDINE, note_consegna: 'x'.repeat(40000) }), headers: { 'Content-Type': 'application/json' } }), env, {});
  controlla('troppo grande: rifiutato', r.status === 413);
  r = await worker.default.fetch(new Request(`${SITO}/api/ordine`, { method: 'GET' }), env, {});
  controlla('solo POST', r.status === 405);
  controlla('… e nessuno di questi è stato salvato o mandato a Stripe', quanti(db) === primaO && aStripe.length === primaS);
  j = await (await manda(env, { ...ORDINE, nome: 'Mario‪ Prova\u0000', telefono: '‪+39 333 000 0001‬' })).json();
  riga = db.prepare('SELECT ordine FROM ordini ORDER BY n DESC').get();
  controlla('caratteri invisibili e di controllo tolti prima di salvare', j.ok && JSON.parse(riga.ordine).cliente.nome === 'Mario Prova' && JSON.parse(riga.ordine).cliente.telefono === '+39 333 000 0001', riga.ordine.slice(0, 120));

  // senza script: modulo normale
  r = await manda(env, { ...ORDINE }, { json: false });
  controlla('senza script: rimando diretto alla pagina di Stripe', r.status === 303 && /^https:\/\/checkout\.stripe\.com\//.test(r.headers.get('Location') || ''), `${r.status} ${r.headers.get('Location')}`);
  r = await manda(env, { ...ORDINE, cap: '1', spedizione: 'cinque' }, { json: false });
  let html = await r.text();
  controlla('senza script, con errori: pagina che dice quali campi (con il loro nome)', r.status === 422 && /text\/html/.test(r.headers.get('Content-Type')) && /CAP: il cap ha 5 cifre/i.test(html) && /Via e numero civico/.test(html), html.slice(0, 200));
  // oltre 100 camicie, senza script: la frase del proprietario così com'è, senza il nome interno del campo davanti
  // (revisione del 2026-11-29: usciva «pezzi: contattaci…»)
  r = await manda(env, { ...ORDINE, quantita: '150' }, { json: false });
  html = await r.text();
  controlla('senza script, 150 camicie: «Contattaci per ordini superiori ai 100 pz…» così com\'è', r.status === 422 && /<p>Contattaci per ordini superiori ai 100 pz per un(&#39;|')offerta dedicata\.<\/p>/.test(html) && !/pezzi:/.test(html), html.replace(/\s+/g, ' ').slice(0, 400));
  controlla('senza script, 150 camicie: i tasti WhatsApp (con «150 camicie») ed email', /href="https:\/\/wa\.me\/\d+\?text=[^"]*150%20camicie/.test(html) && /href="mailto:info@endero\.men\?subject=/.test(html), (html.match(/<a [^>]*>/g) || []).join(' '));
  r = await manda(env, { ...ORDINE, bottone: 'personalizzato' }, { json: false });
  html = await r.text();
  controlla('senza script, bottone personalizzato: la frase e i tasti WhatsApp ed email', r.status === 422 && /su richiesta/.test(html) && /bottone%20personalizzato/.test(html) && /mailto:/.test(html), html.replace(/\s+/g, ' ').slice(0, 300));
  r = await manda({ ...env, STRIPE_SECRET_KEY: '' }, { ...ORDINE }, { json: false });
  html = await r.text();
  controlla('senza script e senza chiavi: pagina «pagamento non attivo», senza segnaposto', r.status === 200 && /non è ancora attivo/.test(html) && !/\[\[/.test(html));

  // Stripe che non risponde: l'ordine si annulla, la pagina lo dice
  stripeRisponde = 500;
  r = await manda(env, { ...ORDINE });
  j = await r.json();
  controlla('se Stripe sbaglia: errore per la pagina, ordine annullato', r.status === 502 && j.ok === false && db.prepare('SELECT stato FROM ordini ORDER BY n DESC').get().stato === 'annullato', JSON.stringify(j));
  stripeRisponde = 200;

  // senza la tabella delle taglie l'ordine passa lo stesso
  r = await manda({ ...env, RISERVATO: undefined }, { ...ORDINE });
  controlla('senza configurazione riservata: ordine salvato, taglia vuota', (await r.json()).ok && db.prepare('SELECT taglia FROM ordini ORDER BY n DESC').get().taglia === '');

  // ---- il webhook di Stripe
  const firma = (corpo, { segreto = 'whsec_finta', t = Math.floor(Date.now() / 1000) } = {}) => `t=${t},v1=${createHmac('sha256', segreto).update(`${t}.${corpo}`).digest('hex')}`;
  const evento = (riga, { tipo = 'checkout.session.completed', stato = 'paid', importo = riga.totale_centesimi, email = 'mario.pagamento@esempio.it' } = {}) => JSON.stringify({
    id: 'evt_finto', type: tipo, data: { object: { id: riga.sessione, object: 'checkout.session', client_reference_id: riga.id, metadata: { ordine: riga.id }, payment_status: stato, amount_total: importo, currency: 'eur', payment_intent: 'pi_finto', customer_details: { email } } },
  });
  const avvisa = (corpo, intestazione = firma(corpo), conEnv = env) => worker.default.fetch(new Request(`${SITO}/api/stripe`, { method: 'POST', body: corpo, headers: { 'Stripe-Signature': intestazione, 'Content-Type': 'application/json' } }), conEnv, {});
  const stato = (id) => db.prepare('SELECT stato, email_inviate, pagato_centesimi FROM ordini WHERE id = ?').get(id);

  let corpo = evento(primo);
  r = await avvisa(corpo, firma(corpo, { segreto: 'whsec_sbagliata' }));
  controlla('firma con la chiave sbagliata: rifiutato, niente cambia', r.status === 400 && stato(primo.id).stato === 'da_pagare' && email.length === 0);
  r = await avvisa(corpo, firma(corpo, { t: Math.floor(Date.now() / 1000) - 600 }));
  controlla('firma di dieci minuti fa: rifiutato', r.status === 400 && stato(primo.id).stato === 'da_pagare');
  r = await avvisa(corpo, '');
  controlla('senza firma: rifiutato', r.status === 400);
  r = await avvisa(corpo.replace('"paid"', '"paid" '), firma(corpo));
  controlla('corpo cambiato dopo la firma: rifiutato', r.status === 400 && stato(primo.id).stato === 'da_pagare');
  r = await avvisa(corpo, firma(corpo).replace(/v1=([0-9a-f])/, (_, c) => `v1=${c === '0' ? '1' : '0'}`));
  controlla('firma ritoccata di una cifra: rifiutato', r.status === 400);
  r = await avvisa(corpo, firma(corpo), { ...env, STRIPE_WEBHOOK_SECRET: '' });
  controlla('senza la chiave del webhook: rifiutato', r.status === 503 && stato(primo.id).stato === 'da_pagare');
  const altro = JSON.stringify({ id: 'evt_x', type: 'payment_intent.created', data: { object: { id: 'pi_x' } } });
  r = await avvisa(altro);
  controlla('altri eventi: 200 e basta', r.status === 200 && email.length === 0);
  const nonPagato = evento(primo, { stato: 'unpaid' });
  r = await avvisa(nonPagato);
  controlla('pagina chiusa ma pagamento non ancora arrivato: resta da pagare', r.status === 200 && stato(primo.id).stato === 'da_pagare' && email.length === 0);

  r = await avvisa(corpo);
  controlla('firma buona: ordine pagato', r.status === 200 && stato(primo.id).stato === 'pagato' && stato(primo.id).pagato_centesimi === 30000, JSON.stringify(stato(primo.id)));
  controlla('… e due email: a Endero ed Ennio, e al cliente', email.length === 2 && JSON.stringify(email[0].to) === '["reparto@esempio.it","ennio@esempio.it"]', JSON.stringify(email.map((x) => x.to)));
  const [aEndero, alCliente] = email;
  controlla('a Endero: numero, taglia, nome vero del tessuto con la cartella', aEndero.subject.includes(primo.numero) && aEndero.subject.includes('Taglia 41 · manica −6 cm') && /Articolo Finto · F-001/.test(aEndero.html) && /Cartella: Cartella Prova/.test(aEndero.html), aEndero.subject);
  controlla('a Endero: dove manca il nome vero, si dice ben visibile', /Nome della cartella colori non disponibile/.test(aEndero.html) && new RegExp(`Sul sito: .+ · ${T3}`).test(aEndero.html));
  controlla('a Endero: le misure con il giro raddoppiato, le note per il corriere, il totale', /56 \(giro 112\)/.test(aEndero.html) && /Citofono Prova/.test(aEndero.html) && /300\s€/.test(aEndero.html));
  // rispondendo all'ordine non si scrive al cliente: nella risposta finirebbero citati il nome vero dei tessuti e la taglia
  controlla('a Endero: la risposta non va al cliente (nomi veri e taglia restano a Endero)', !/esempio\.it/.test(String(aEndero.reply_to || '')) && !/Rispondendo a questa email/.test(aEndero.html), aEndero.reply_to);
  controlla('al cliente: all\'email con cui ha pagato, con il numero d\'ordine', JSON.stringify(alCliente.to) === '["mario.pagamento@esempio.it"]' && alCliente.subject.includes(primo.numero), JSON.stringify(alCliente.to));
  controlla('al cliente: mai i nomi veri dei tessuti, né le note per il corriere', !/Articolo Finto|F-001|Cartella Prova|Altro Finto|Citofono/.test(alCliente.html + alCliente.text));
  r = await avvisa(corpo);
  const r2 = await avvisa(evento(primo, { tipo: 'checkout.session.async_payment_succeeded' }));
  controlla('lo stesso evento ripetuto (e un secondo avviso di pagamento): nessuna email in più', r.status === 200 && r2.status === 200 && email.length === 2 && stato(primo.id).stato === 'pagato', String(email.length));

  // email che non partono: Stripe riprova, e solo allora si rimanda
  const secondo = db.prepare('SELECT * FROM ordini WHERE numero LIKE ?').get('%000002');
  resendRisponde = 500;
  corpo = evento(secondo, { email: 'mario@esempio.it' });
  const tentate = email.length;
  r = await avvisa(corpo);
  controlla('se l\'ordine a Endero non parte, la conferma al cliente aspetta (non arriverà due volte)', email.length === tentate + 1, String(email.length - tentate));
  controlla('Resend non risponde: errore a Stripe (che riprova), ordine pagato ma email da mandare', r.status === 500 && stato(secondo.id).stato === 'pagato' && stato(secondo.id).email_inviate === 0, `${r.status} ${JSON.stringify(stato(secondo.id))}`);
  resendRisponde = 200;
  const prima = email.length;
  r = await avvisa(corpo);
  controlla('al nuovo tentativo partono, una volta', r.status === 200 && email.length === prima + 2 && stato(secondo.id).email_inviate === 1);
  r = await avvisa(corpo);
  controlla('e non più', email.length === prima + 2);
  {
    // la presa dell'invio scade (revisione del 2026-11-29): un'invocazione che si ferma dopo averla presa (la rete che
    // cade mentre le email si caricano su Resend) non lascia l'ordine muto. Finché la presa è fresca, a Stripe un errore
    // (riprova più tardi), non un 200 che lo farebbe smettere
    const fermo = db.prepare("SELECT * FROM ordini WHERE stato = 'da_pagare' ORDER BY n").get();
    db.prepare("UPDATE ordini SET stato = 'pagato', pagato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), email_inviate = 2, aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?").run(fermo.id);
    const primaF = email.length;
    r = await avvisa(evento(fermo));
    controlla('invio preso da un\'altra richiesta da poco: 503 a Stripe (che riprova), nessuna email', r.status === 503 && email.length === primaF && stato(fermo.id).email_inviate === 2, `${r.status} ${JSON.stringify(stato(fermo.id))}`);
    db.prepare("UPDATE ordini SET aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-6 minutes') WHERE id = ?").run(fermo.id);
    r = await avvisa(evento(fermo));
    controlla('… dopo cinque minuti la presa è scaduta: al nuovo tentativo partono, una volta', r.status === 200 && email.length === primaF + 2 && stato(fermo.id).email_inviate === 1, `${r.status} ${email.length - primaF}`);
    // un errore passeggero del database dopo la presa: a Stripe un errore, e l'invio torna da fare
    const rotto = db.prepare("SELECT * FROM ordini WHERE stato = 'da_pagare' ORDER BY n").get();
    let presa = false, guasto = false;
    const d1R = { prepare: (sql) => {
      if (/SET email_inviate = [12]\b/.test(sql)) presa = true;
      if (presa && !guasto && sql === 'SELECT * FROM ordini WHERE id = ?') { guasto = true; return { bind: () => ({ first: async () => { throw new Error('D1_ERROR: Network connection lost.'); } }) }; }
      return d1.prepare(sql);
    } };
    const primaR = email.length;
    const cR = evento(rotto);
    let st;
    try { st = (await avvisa(cR, firma(cR), { ...env, DB: d1R })).status; } catch (errore) { st = `eccezione: ${errore.message}`; }
    controlla('errore del database dopo la presa: errore a Stripe, nessuna email, l\'invio torna da fare', st === 500 && email.length === primaR && stato(rotto.id).email_inviate === 0, `${st} ${JSON.stringify(stato(rotto.id))}`);
    r = await avvisa(cR, firma(cR), { ...env, DB: d1R });
    controlla('… al nuovo tentativo di Stripe partono', r.status === 200 && email.length === primaR + 2 && stato(rotto.id).email_inviate === 1, `${r.status} ${email.length - primaR}`);
  }

  // importo diverso da quello salvato: si paga lo stesso, ma Endero lo vede scritto
  const terzo = db.prepare("SELECT * FROM ordini WHERE stato = 'da_pagare' ORDER BY n DESC").get();
  r = await avvisa(evento(terzo, { importo: 1 }));
  controlla('importo incassato diverso dal totale: avviso in rosso nell\'email a Endero', r.status === 200 && /Attenzione: Stripe ha incassato 0,01/.test(email.at(-2)?.html || ''), email.at(-2)?.subject);
  const sconosciuto = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_x', payment_status: 'paid', client_reference_id: 'f'.repeat(32) } } });
  const primaX = email.length;
  r = await avvisa(sconosciuto);
  controlla('pagamento per un ordine che non esiste: 200, nessuna email', r.status === 200 && email.length === primaX);
  {
    // l'email corretta dal backoffice mentre la pagina di Stripe era aperta (worker/gestione/ordini-cambia.mjs la scrive
    // anche in email_pagamento): il pagamento, che porta l'email con cui la pagina si era aperta, non la rimette, e la
    // conferma parte all'indirizzo corretto (verifica del 2026-12-09)
    r = await manda(env, { ...ORDINE });
    const corretto = db.prepare("SELECT * FROM ordini WHERE stato = 'da_pagare' ORDER BY n DESC").get();
    db.prepare("UPDATE ordini SET email = 'corretta.backoffice@esempio.it', email_pagamento = 'corretta.backoffice@esempio.it' WHERE id = ?").run(corretto.id);
    const primaC = email.length;
    r = await avvisa(evento(corretto, { email: 'sbagliata.pagina@esempio.it' }));
    const dopoC = db.prepare('SELECT stato, email_pagamento FROM ordini WHERE id = ?').get(corretto.id);
    controlla('email corretta prima del pagamento: pagato, l\'email per le conferme resta quella corretta, e la conferma parte lì', r.status === 200 && dopoC.stato === 'pagato'
      && dopoC.email_pagamento === 'corretta.backoffice@esempio.it' && email.length === primaC + 2 && JSON.stringify(email.at(-1).to) === '["corretta.backoffice@esempio.it"]', `${r.status} ${JSON.stringify(dopoC)} ${JSON.stringify(email.at(-1)?.to)}`);
  }

  // il pagamento di prova (proprietario, 2026-11-27: «crea solo una demo… ora mi va bene fare un test fake»): senza
  // la chiave di Stripe e con PAGAMENTO_PROVA = "1" l'ordine si salva e si «paga» su una pagina nostra, segnata PROVA
  {
    const { db: dbP, d1: d1P } = nuovoDb();
    const envP = { DB: d1P, RISERVATO, PAGAMENTO_PROVA: '1', RESEND_API_KEY: 'finta', EMAIL_DESTINATARIO: 'reparto@esempio.it', EMAIL_MITTENTE: 'Endero <noreply@endero.men>' };
    const primaS = aStripe.length, primaE = email.length;
    let rp = await manda(envP, ORDINE);
    const jp = await rp.json();
    controlla('pagamento di prova: l\'ordine si salva e la pagina va alla pagina di prova, non a Stripe', rp.status === 200 && jp.ok && /^\/api\/pagamento-prova\?o=[0-9a-f]{32}&t=[0-9a-f]{32}$/.test(jp.vai || '') && aStripe.length === primaS, JSON.stringify(jp));
    const rigaP = dbP.prepare('SELECT * FROM ordini').get();
    controlla('… salvato «da pagare», con il gettone della prova al posto della sessione di Stripe', rigaP?.stato === 'da_pagare' && /^prova:[0-9a-f]{32}$/.test(rigaP.sessione), JSON.stringify({ stato: rigaP?.stato, sessione: rigaP?.sessione }));
    const u = new URL(jp.vai, SITO);
    const vai = (indirizzo, opzioni = {}, e = envP) => worker.default.fetch(new Request(indirizzo, opzioni), e, { waitUntil: () => {} });
    const paga = (dati, origine = SITO) => vai(`${SITO}/api/pagamento-prova`, { method: 'POST', body: new URLSearchParams(dati), headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: origine } });
    rp = await vai(u.toString());
    const html = await rp.text();
    controlla('la pagina di prova dice chiaro che non si addebita nulla, con numero e totale', rp.status === 200 && /Pagamento di prova/.test(html) && /non ti addebitiamo nulla/.test(html) && /la camicia non viene cucita/.test(html) && html.includes(rigaP.numero) && /80,00\s€/.test(html), html.slice(0, 160));
    {
      // con più camicie la pagina dice «le camicie non vengono cucite», come l'email (revisione del 2026-11-29)
      const j3 = await (await manda(envP, { ...ORDINE, quantita: '3' })).json();
      const h3 = await (await vai(new URL(j3.vai, SITO).toString())).text();
      controlla('pagina di prova con 3 camicie: «le camicie non vengono cucite»', /le camicie non vengono cucite/.test(h3) && !/la camicia non viene cucita/.test(h3), h3.replace(/\s+/g, ' ').slice(0, 300));
      dbP.prepare('DELETE FROM ordini WHERE id = ?').run(new URL(j3.vai, SITO).searchParams.get('o'));
    }
    {
      // un ordine con un codice si paga entro 31 minuti, come su Stripe: dopo, il codice torna libero (revisione del 2026-12-08)
      dbP.prepare("INSERT INTO codici (codice, tipo, valore) VALUES ('PROVA10', 'percento', 10)").run();
      const jc = await (await manda(envP, { ...ORDINE, codice: 'PROVA10' })).json();
      const uc = new URL(jc.vai, SITO);
      const oc = uc.searchParams.get('o');
      dbP.prepare("UPDATE ordini SET creato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-40 minutes') WHERE id = ?").run(oc);
      const hc = await vai(uc.toString());
      const pc = await paga({ o: oc, t: uc.searchParams.get('t') });
      controlla('pagamento di prova con un codice, dopo 40 minuti: la pagina dice che il tempo è finito, e non si paga', hc.status === 410 && /tempo per pagare/.test(await hc.text()) && pc.status === 410
        && dbP.prepare('SELECT stato FROM ordini WHERE id = ?').get(oc).stato === 'da_pagare');
      dbP.prepare('DELETE FROM ordini WHERE id = ?').run(oc);
    }
    rp = await vai(`${SITO}/api/pagamento-prova?o=${rigaP.id}&t=${'0'.repeat(32)}`);
    controlla('con un gettone sbagliato: «non trovato», e l\'ordine resta da pagare', rp.status === 404 && dbP.prepare('SELECT stato FROM ordini').get().stato === 'da_pagare');
    rp = await paga({ o: u.searchParams.get('o'), t: u.searchParams.get('t') }, 'https://altro.example');
    controlla('da un altro sito: rifiutato', rp.status === 403 && dbP.prepare('SELECT stato FROM ordini').get().stato === 'da_pagare');
    rp = await paga({ o: u.searchParams.get('o'), t: u.searchParams.get('t') });
    const dopoP = dbP.prepare('SELECT stato, pagamento, pagato_centesimi, email_inviate FROM ordini').get();
    controlla('«Completa il pagamento di prova»: pagato (pagamento «prova»), e si torna al grazie', rp.status === 303 && rp.headers.get('Location') === '/camicie-su-misura/configuratore/?ordine=fatto' && dopoP.stato === 'pagato' && dopoP.pagamento === 'prova' && dopoP.pagato_centesimi === 8000 && dopoP.email_inviate === 1, JSON.stringify(dopoP));
    const nuove = email.slice(primaE);
    controlla('… due email (a Endero e al cliente), PROVA in oggetto e la fascia in cima', nuove.length === 2 && nuove.every((x) => x.subject.startsWith('[PROVA] ') && /fff3c4/.test(x.html) && /di prova|DI PROVA/.test(x.text)) && JSON.stringify(nuove[0].to) === '["reparto@esempio.it"]', JSON.stringify(nuove.map((x) => [x.to, x.subject])));
    rp = await paga({ o: u.searchParams.get('o'), t: u.searchParams.get('t') });
    controlla('premuto di nuovo: di nuovo al grazie, nessuna email in più', rp.status === 303 && email.length === primaE + 2);

    rp = await vai(u.toString(), {}, { ...envP, STRIPE_SECRET_KEY: 'sk_live_finta' });
    controlla('appena c\'è la chiave di Stripe la pagina di prova si spegne', rp.status === 404);
    // la pulizia di ogni notte: via gli ordini di prova e quelli mai pagati dopo 30 giorni; quelli pagati davvero restano
    dbP.prepare("INSERT INTO ordini (id, ordine, quantita, camicia_centesimi, totale_centesimi, stato) VALUES ('a1', '{}', 1, 9000, 9000, 'da_pagare'), ('a2', '{}', 1, 9000, 9000, 'pagato'), ('a3', '{}', 1, 9000, 9000, 'annullato'), ('a4', '{}', 1, 9000, 9000, 'da_pagare')").run();
    dbP.prepare("UPDATE ordini SET creato = '2020-01-01T00:00:00Z' WHERE id <> 'a4'").run();
    const via = await conservazione.pulisciOrdini(d1P);
    const restano = dbP.prepare('SELECT id FROM ordini ORDER BY id').all().map((x) => x.id).join(',');
    controlla('pulizia: dopo 30 giorni via gli ordini di prova, mai pagati e annullati; restano i pagati e i recenti', via === 3 && restano === 'a2,a4', `${via} cancellati, restano ${restano}`);

    // l'email a Endero che non parte (revisione del 2026-11-29: prima il cliente vedeva il grazie, e l'ordine restava nel
    // database senza che nessuno lo rimandasse). Ora la pagina lo dice, e il tasto lo rimanda
    const nuovoOrdine = async (e = envP) => { const x = await (await manda(e, ORDINE)).json(); const v = new URL(x.vai, SITO); return { o: v.searchParams.get('o'), t: v.searchParams.get('t'), vai: v.toString() }; };
    const statoP = (id) => dbP.prepare('SELECT stato, email_inviate FROM ordini WHERE id = ?').get(id);
    {
      const q = await nuovoOrdine();
      const primaQ = email.length;
      resendRisponde = 500;
      rp = await paga(q);
      const pagina = await rp.text();
      resendRisponde = 200;
      controlla('pagamento di prova, l\'email a Endero non parte: niente grazie, la pagina lo dice con il tasto «Riprova» (502)', rp.status === 502 && /Non siamo riusciti a mandare l(&#39;|')ordine a Endero/.test(pagina)
        && />Riprova<\/button>/.test(pagina) && pagina.includes(`name="t" value="${q.t}"`) && !/ordine=annullato/.test(pagina) && statoP(q.o).stato === 'pagato' && statoP(q.o).email_inviate === 0, `${rp.status} ${JSON.stringify(statoP(q.o))}`);
      rp = await vai(q.vai);
      controlla('… ricaricando la pagina: di nuovo l\'avviso con il tasto, senza rimandare nulla', rp.status === 502 && />Riprova<\/button>/.test(await rp.text()) && email.length === primaQ + 1, `${rp.status} ${email.length - primaQ}`);
      rp = await paga(q);
      controlla('… con il tasto, e Resend di nuovo a posto: partono (a Endero e al cliente), poi il grazie', rp.status === 303 && /ordine=fatto/.test(rp.headers.get('Location') || '') && email.length === primaQ + 3 && statoP(q.o).email_inviate === 1, `${rp.status} ${email.length - primaQ}`);
      rp = await paga(q);
      controlla('… e non più', rp.status === 303 && email.length === primaQ + 3);
    }
    {
      // un errore passeggero del database dopo la presa dell'invio (prima: un'eccezione, il cliente vedeva un errore e
      // l'ordine restava segnato come mandato, senza email). Ora la presa si lascia e il tasto lo rimanda
      let presa = false, rotto = false;
      const d1R = { prepare: (sql) => {
        if (/SET email_inviate = [12]\b/.test(sql)) presa = true;
        if (presa && !rotto && sql === 'SELECT * FROM ordini WHERE id = ?') { rotto = true; return { bind: () => ({ first: async () => { throw new Error('D1_ERROR: Network connection lost.'); } }) }; }
        return d1P.prepare(sql);
      } };
      const envR = { ...envP, DB: d1R };
      const q = await nuovoOrdine(envR);
      const primaR = email.length;
      const pagaR = () => vai(`${SITO}/api/pagamento-prova`, { method: 'POST', body: new URLSearchParams({ o: q.o, t: q.t }), headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: SITO } }, envR);
      let st;
      try { st = (await pagaR()).status; } catch (errore) { st = `eccezione: ${errore.message}`; }
      controlla('errore del database dopo la presa: pagina con il tasto (502), l\'invio torna da fare', st === 502 && statoP(q.o).email_inviate === 0 && email.length === primaR, `${st} ${JSON.stringify(statoP(q.o))}`);
      rp = await pagaR();
      controlla('… con il tasto partono, una volta', rp.status === 303 && email.length === primaR + 2 && statoP(q.o).email_inviate === 1, `${rp.status} ${email.length - primaR}`);
    }
    {
      // il tasto premuto due volte: la seconda richiesta trova l'invio preso dalla prima, e aspetta come va (qui il
      // database cambia da sé dopo un momento, come farebbe la prima richiesta)
      for (const [finale, atteso, nome] of [[1, 303, 'arrivato: il grazie'], [0, 502, 'non partito: la pagina con il tasto']]) {
        const q = await nuovoOrdine();
        dbP.prepare("UPDATE ordini SET stato = 'pagato', pagamento = 'prova', pagato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), email_inviate = 2, aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?").run(q.o);
        const primaD = email.length;
        setTimeout(() => dbP.prepare('UPDATE ordini SET email_inviate = ? WHERE id = ?').run(finale, q.o), 300);
        rp = await paga(q);
        controlla(`tasto premuto due volte, la prima richiesta lo sta mandando: la seconda aspetta (${nome})`, rp.status === atteso && email.length === primaD, `${rp.status} ${email.length - primaD}`);
      }
      // … e se la prima è ancora a metà quando l'attesa finisce (Resend lentissimo, un invio fermato da poco): la pagina
      // non dice che l'ordine non è partito, dice di riprovare tra poco (verifica del 2026-11-29). Qui l'attesa corre:
      // i passi di 400 ms durano 5 ms
      const q = await nuovoOrdine();
      dbP.prepare("UPDATE ordini SET stato = 'pagato', pagamento = 'prova', pagato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), email_inviate = 2, aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?").run(q.o);
      const primaD = email.length;
      const veroTimeout = globalThis.setTimeout;
      globalThis.setTimeout = (f, ms, ...a) => veroTimeout(f, Math.min(ms, 5), ...a);
      let pagina, ricarica, rr;
      try {
        rp = await paga(q);
        pagina = await rp.text();
        rr = await vai(q.vai);
        ricarica = await rr.text();
      } finally {
        globalThis.setTimeout = veroTimeout;
      }
      const giusta = (x) => /sta ancora partendo/.test(x) && !/Non siamo riusciti/.test(x) && />Riprova<\/button>/.test(x) && x.includes(`name="t" value="${q.t}"`) && !/ordine=annullato/.test(x);
      controlla('tasto premuto due volte, la prima è ancora a metà quando l\'attesa finisce: «sta ancora partendo», con il tasto «Riprova» (503)', rp.status === 503 && rp.headers.get('Retry-After') === '5' && giusta(pagina) && email.length === primaD && statoP(q.o).email_inviate === 2,
        `${rp.status} ${pagina.match(/<p class="[^"]*" role[^>]*>[^<]*/)?.[0]}`);
      controlla('… ricaricando la pagina, lo stesso', rr.status === 503 && giusta(ricarica) && email.length === primaD, String(rr.status));
    }
    {
      // la rete di sicurezza di ogni quarto d'ora (scheduled con RIMANDA_CRON): un ordine pagato da più di dieci minuti
      // che non è arrivato a Endero si rimanda, anche se la presa di chi lo mandava è scaduta; uno per volta. Quelli
      // pagati da poco (ci pensa chi li ha pagati), già arrivati, o pagati da più di una settimana no
      const metti = (id, pagato, inviate, preso = pagato) => dbP.prepare(`UPDATE ordini SET stato = 'pagato', pagamento = 'prova', pagato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-${pagato} minutes'),
        email_inviate = ?, aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-${preso} minutes') WHERE id = ?`).run(inviate, id);
      const [a, b, c, d, e] = [await nuovoOrdine(), await nuovoOrdine(), await nuovoOrdine(), await nuovoOrdine(), await nuovoOrdine()];
      metti(a.o, 20, 0);             // da rimandare
      metti(b.o, 3, 0);              // appena pagato
      metti(c.o, 20, 1);             // già arrivato
      metti(d.o, 30, 2, 6);          // preso da un invio fermato a metà, sei minuti fa: scaduto
      metti(e.o, 8 * 24 * 60, 0);    // pagato otto giorni fa
      const giro = async (W, cron = RIMANDA_CRON, e = envP) => { const attese = []; await W.default.scheduled({ cron, scheduledTime: Date.now() }, e, { waitUntil: (p) => attese.push(p) }); await Promise.all(attese); };
      const primaG = email.length;
      await giro(anteprima);
      const uno = email.slice(primaG);
      await giro(worker, '17 3 * * *');
      const due = email.slice(primaG);
      await giro(anteprima);
      controlla('ogni quarto d\'ora: si rimanda l\'ordine pagato da più di dieci minuti e non arrivato, uno per volta, segnato PROVA', uno.length === 2 && uno.every((x) => x.subject.startsWith('[PROVA] ')) && statoP(a.o).email_inviate === 1, `${uno.length} ${JSON.stringify(statoP(a.o))}`);
      controlla('… al giro dopo (anche quello della notte, e da index.js) quello con la presa scaduta', due.length === 4 && statoP(d.o).email_inviate === 1, `${due.length} ${JSON.stringify(statoP(d.o))}`);
      controlla('… e poi più nulla: né quello appena pagato, né quello già arrivato, né quello di otto giorni fa', email.length === primaG + 4 && statoP(b.o).email_inviate === 0 && statoP(c.o).email_inviate === 1 && statoP(e.o).email_inviate === 0, String(email.length - primaG));
      {
        // la ricerca guarda anche quando l'ordine è stato fatto (sotto), ma con largo margine: un ordine fatto venti giorni
        // fa (la pagina di prova riaperta tardi, un bonifico che arriva dopo) e pagato da venti minuti si rimanda lo stesso
        const f = await nuovoOrdine();
        metti(f.o, 20, 0);
        dbP.prepare("UPDATE ordini SET creato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-20 days') WHERE id = ?").run(f.o);
        const primaF = email.length;
        await giro(anteprima);
        controlla('… un ordine fatto venti giorni fa e pagato da venti minuti si rimanda', email.length === primaF + 2 && statoP(f.o).email_inviate === 1, `${email.length - primaF} ${JSON.stringify(statoP(f.o))}`);
      }
      {
        // quante righe legge la ricerca, 96 volte al giorno (verifica del 2026-11-29): gli ordini pagati si tengono 10 anni
        // e D1 conta le righe lette. Con la sola condizione sullo stato leggeva tutti gli ordini pagati a ogni giro; ora
        // usa l'indice ordini_per_stato (stato, creato) e legge solo quelli recenti. Tremila ordini pagati in tre anni,
        // tutti arrivati: il piano di SQLite (prima e dopo ANALYZE) e le righe davvero guardate
        const { db: dbL, d1: d1L } = nuovoDb();
        const metti3 = dbL.prepare("INSERT INTO ordini (id, ordine, quantita, camicia_centesimi, totale_centesimi, stato, pagato, creato, aggiornato, email_inviate) VALUES (?, '{}', 1, 8000, 8000, 'pagato', ?, ?, ?, 1)");
        dbL.exec('BEGIN');
        for (let k = 0; k < 3000; k++) { const t = new Date(Date.now() - k * 8.64e7 * 365 * 3 / 3000).toISOString().slice(0, 19) + 'Z'; metti3.run(`l${k}`, t, t, t); }
        dbL.exec('COMMIT');
        const lette = [];
        await giro(anteprima, RIMANDA_CRON, { ...envP, DB: { prepare: (sql) => { lette.push(sql); return d1L.prepare(sql); } } });
        const cerca = lette.find((x) => /FROM ordini/.test(x) && /email_inviate <> 1/.test(x)) || '';
        const piano = () => dbL.prepare(`EXPLAIN QUERY PLAN ${cerca}`).all().map((x) => x.detail).join(' | ');
        const prima = piano();
        dbL.exec('ANALYZE');
        const dopo = piano();
        let guardate = 0;
        dbL.function('guardata', () => { guardate++; return 1; });
        dbL.prepare(cerca.replace("WHERE stato = 'pagato'", "WHERE stato = 'pagato' AND guardata()")).all();
        controlla('ogni quarto d\'ora la ricerca usa l\'indice su stato e data (anche dopo ANALYZE), e guarda solo gli ordini recenti', /ordini_per_stato \(stato=\? AND creato>\?\)/.test(prima) && /ordini_per_stato \(stato=\? AND creato>\?\)/.test(dopo) && guardate > 0 && guardate < 150,
          `${prima} · dopo ANALYZE ${dopo} · ${guardate} righe su 3000`);
      }
      await giro(anteprima, RIMANDA_CRON);
      const senzaChiave = email.length;
      metti(b.o, 20, 0);
      const attese = [];
      await anteprima.default.scheduled({ cron: RIMANDA_CRON }, { ...envP, RESEND_API_KEY: '' }, { waitUntil: (p) => attese.push(p) });
      await Promise.all(attese);
      controlla('… senza la chiave delle email non prova nemmeno', email.length === senzaChiave && statoP(b.o).email_inviate === 0);
      {
        // nel giro delle 3:15 i lavori sono tre, insieme: se una pulizia fallisce subito, il rimando dell'ordine e l'altra
        // pulizia vanno avanti fino in fondo (verifica del 2026-11-29: con Promise.all l'attesa affidata a waitUntil finiva
        // al primo errore, e Cloudflare può fermare lì il lavoro rimasto). Qui il database risponde piano, e la pulizia
        // delle richieste fallisce
        const piano = (ms) => new Promise((ok) => setTimeout(ok, ms));
        let pulitiOrdini = false;
        const d1G = { prepare: (sql) => {
          if (/DELETE FROM richieste/.test(sql)) return { bind() { return this; }, run: async () => { throw new Error('D1_ERROR: finto'); } };
          const p = d1P.prepare(sql);
          const passo = {
            bind: (...v) => { p.bind(...v); return passo; },
            run: async () => { await piano(60); const x = await p.run(); if (/DELETE FROM ordini/.test(sql)) pulitiOrdini = true; return x; },
            first: async () => { await piano(60); return p.first(); },
            all: async () => { await piano(60); return p.all(); },
          };
          return passo;
        } };
        for (const [nomeW, W] of [['index.js', worker], ['anteprima.js', anteprima]]) {
          metti(b.o, 20, 0);
          pulitiOrdini = false;
          const primaB = email.length;
          const attese = [];
          await W.default.scheduled({ cron: RIMANDA_CRON, scheduledTime: Date.parse('2026-12-01T03:15:00Z') }, { ...envP, DB: d1G }, { waitUntil: (p) => attese.push(p) });
          let rifiutata = false;
          await Promise.all(attese).catch(() => { rifiutata = true; });
          controlla(`${nomeW}: nel giro delle 3:15 una pulizia che fallisce non ferma il rimando dell'ordine né l'altra pulizia`, attese.length > 0 && !rifiutata && email.length === primaB + 2 && statoP(b.o).email_inviate === 1 && pulitiOrdini,
            `attesa ${rifiutata ? 'finita con l\'errore' : 'intera'}, ${email.length - primaB} email, ${JSON.stringify(statoP(b.o))}, ordini ${pulitiOrdini ? '' : 'non '}puliti`);
        }
      }
    }
  }
  // la miniatura della camicia (proprietario, 2026-11-27): arriva con l'ordine, si controlla (un JPEG vero, della misura
  // giusta, e niente altro), si salva con l'ordine, va allegata alle due email e poi si toglie; con lei le misure
  for (const [nomeW, W] of [['index.js', worker], ['anteprima.js', anteprima]]) {
    const { db: dbM, d1: d1M } = nuovoDb();
    const envM = { DB: d1M, RISERVATO, PAGAMENTO_PROVA: '1', RESEND_API_KEY: 'finta', EMAIL_DESTINATARIO: 'reparto@esempio.it', EMAIL_MITTENTE: 'Endero <noreply@endero.men>', __STATIC_CONTENT: { get: async () => null }, ASSETS: { fetch: async () => new Response('Non trovata', { status: 404 }) } };
    const vai = (indirizzo, opzioni = {}) => W.default.fetch(new Request(indirizzo, opzioni), envM, { waitUntil: () => {} });
    const ordina = (dati) => vai(`${SITO}/api/ordine`, { method: 'POST', body: JSON.stringify(dati), headers: { 'Content-Type': 'application/json', Accept: 'application/json', Origin: SITO } });
    const file = (nome) => readFileSync(join(RADICE, 'tools/dati-prova', nome));
    const dataUrl = (byte) => 'data:image/jpeg;base64,' + Buffer.from(byte).toString('base64');
    const buona = dataUrl(file('miniatura-1200.jpg'));
    const ultima = () => dbM.prepare('SELECT id, numero, sessione, immagine FROM ordini ORDER BY n DESC').get();
    let rm = await ordina({ ...ORDINE, immagine: buona });
    let rg = ultima();
    controlla(`${nomeW} · miniatura buona: l'ordine parte e la miniatura si salva con l'ordine`, rm.status === 200 && rg.immagine === buona.split(',')[1], `${rm.status} ${rg?.immagine?.length}`);
    const conFoto = rg;
    // JPEG costruiti apposta (revisione del 2026-11-27): passerebbero un controllo che guarda solo la testa e la coda
    const vera = file('miniatura-1200.jpg');
    const fine = vera.subarray(0, vera.length - 2);
    const sof = vera.indexOf(Buffer.from([0xff, 0xc0]));
    const finta = Buffer.concat([vera.subarray(0, sof + 9 + 3 * vera[sof + 9] + 1), Buffer.from('<html><script>alert(1)</script></html>'), Buffer.from([0xff, 0xd9])]);
    const casi = [
      ['di un\'altra misura', dataUrl(file('miniatura-1000.jpg'))],
      ['PNG', buona.replace('image/jpeg', 'image/png')],
      ['con un archivio accodato (finisce con FFD9)', dataUrl(Buffer.concat([vera, Buffer.from('PK\x03\x04archivio'), Buffer.from([0xff, 0xd9])]))],
      ['con dati dopo la fine', dataUrl(Buffer.concat([vera, Buffer.from('dopo la fine')]))],
      // (un JPEG troncato con FFD9 in fondo resta un JPEG: si vede a metà, non porta altro. Senza decodificarlo non si distingue)
      ['senza FFD9 in fondo', dataUrl(fine)],
      ['una pagina con la misura giusta in testa', dataUrl(finta)],
      ['con un commento enorme', dataUrl(Buffer.concat([vera.subarray(0, 2), Buffer.from([0xff, 0xfe, 0xff, 0xf0]), Buffer.alloc(0xfff0 - 2, 0x41), vera.subarray(2)]))],
      ['più piccolo di 1 KB', dataUrl(Buffer.concat([vera.subarray(0, 600), Buffer.from([0xff, 0xd9])]))],
      ['oltre i 250 KB', dataUrl(Buffer.concat([vera, Buffer.alloc(260 * 1024, 0)]))],
      ['base64 rotto', 'data:image/jpeg;base64,@@@@'], ['un indirizzo', 'https://altro.example/x.jpg'], ['un numero', 12],
    ];
    for (const [nome, v] of casi) {
      rm = await ordina({ ...ORDINE, immagine: v });
      rg = ultima();
      controlla(`${nomeW} · miniatura ${nome}: l'ordine parte lo stesso, senza miniatura`, rm.status === 200 && rg.id !== conFoto.id && rg.immagine === '', `${rm.status} ${rg?.immagine?.length}`);
    }
    rm = await ordina({ ...ORDINE, immagine: 'data:image/jpeg;base64,' + 'A'.repeat(600000) });
    controlla(`${nomeW} · miniatura oltre il limite della richiesta: rifiutato`, rm.status === 413);
    rm = await ordina({ ...ORDINE, immagine: buona, note_consegna: 'x'.repeat(40000) });
    controlla(`${nomeW} · con la miniatura il resto dell'ordine resta nel limite di sempre`, rm.status === 413);
    rm = await vai(`${SITO}/api/camicia-ordine?o=${conFoto.id}&k=${'0'.repeat(32)}`);
    controlla(`${nomeW} · nessun indirizzo pubblico per le miniature`, !/image\/jpeg/.test(rm.headers.get('Content-Type') || ''), `${rm.status} ${rm.headers.get('Content-Type')}`);
    // pagato (con il pagamento di prova): le due email, con la miniatura allegata in linea
    const primaE = email.length;
    const paga = (riga) => vai(`${SITO}/api/pagamento-prova`, { method: 'POST', body: new URLSearchParams({ o: riga.id, t: riga.sessione.slice(6) }), headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: SITO } });
    await paga(conFoto);
    const [aEndero, alCliente] = email.slice(primaE);
    const allegata = (x) => (x?.attachments || []).find((y) => y.content_id && y.content === conFoto.immagine && /image\/jpeg/.test(y.content_type || ''));
    controlla(`${nomeW} · al cliente: la sua camicia in cima, allegata in linea al posto della foto`, alCliente && allegata(alCliente) && alCliente.html.includes(`src="cid:${allegata(alCliente).content_id}"`) && !/testata-ordine/.test(alCliente.html) && /alt="La tua camicia Endero"/.test(alCliente.html), alCliente?.html.match(/<img[^>]+>/)?.[0]);
    controlla(`${nomeW} · al cliente: il box «Le tue misure» con le misure scritte (e niente taglia)`, alCliente && /Le tue misure/.test(alCliente.html) && /41 cm/.test(alCliente.html) && /80,5 cm/.test(alCliente.html) && /Le tue misure\n[\s\S]*Giro collo: 41 cm/.test(alCliente.text) && !/Taglia \d/.test(alCliente.html + alCliente.text));
    controlla(`${nomeW} · a Endero: anche la miniatura allegata, sotto la taglia`, aEndero && allegata(aEndero) && aEndero.html.includes(`src="cid:${allegata(aEndero).content_id}"`) && /Come l(&#39;|')ha creata il cliente/.test(aEndero.html) && aEndero.html.indexOf('cid:') > aEndero.html.indexOf('Taglia'));
    controlla(`${nomeW} · nessun indirizzo della miniatura nelle email`, ![aEndero?.html, aEndero?.text, alCliente?.html, alCliente?.text].some((x) => /camicia-ordine|\/api\//.test(x || '')));
    controlla(`${nomeW} · partite le email, la miniatura si toglie dal database`, dbM.prepare('SELECT immagine FROM ordini WHERE id = ?').get(conFoto.id).immagine === '');
    // un ordine senza miniatura: l'email del cliente ha la foto di sempre, senza allegati
    const primaS = email.length;
    await paga(dbM.prepare("SELECT id, sessione FROM ordini WHERE immagine = '' AND email_inviate = 0 ORDER BY n").get());
    const [endSenza, clienteSenza] = email.slice(primaS);
    controlla(`${nomeW} · senza miniatura: in cima all'email del cliente la foto di sempre, nessun allegato, e le misure ci sono lo stesso`, clienteSenza && /testata-ordine-\d+\.jpg/.test(clienteSenza.html) && !/cid:/.test(clienteSenza.html + endSenza.html) && !clienteSenza.attachments && !endSenza.attachments && /Le tue misure/.test(clienteSenza.html));
    // la pulizia della notte: la miniatura di un ordine mai pagato va via dopo un giorno, l'ordine dopo 30
    rm = await ordina({ ...ORDINE, immagine: buona });
    const giovane = ultima();
    rm = await ordina({ ...ORDINE, immagine: buona });
    const vecchio = ultima();
    dbM.prepare("UPDATE ordini SET creato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-2 days') WHERE id = ?").run(vecchio.id);
    await conservazione.pulisciOrdini(d1M);
    const dopo = (id) => dbM.prepare('SELECT immagine FROM ordini WHERE id = ?').get(id);
    controlla(`${nomeW} · pulizia: la miniatura di un ordine mai pagato va via dopo un giorno, l'ordine resta`, dopo(vecchio.id)?.immagine === '' && dopo(giovane.id)?.immagine === giovane.immagine);

    // più camicie (2026-11-28): le miniature arrivano dopo l'ordine, una per richiesta, con il gettone della risposta
    const A = { ...ORDINE, quantita: '2' }, B = { ...ORDINE, quantita: '1', collo: 'italiano', tessuto: T2 };
    rm = await ordina({ ...ORDINE, camicie: [A, B] });
    const jm = await rm.json();
    const mini = (corpo, origine = SITO) => vai(`${SITO}/api/miniatura`, { method: 'POST', body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo), headers: { 'Content-Type': 'application/json', Origin: origine } });
    const righeM = (id) => dbM.prepare('SELECT n FROM miniature WHERE ordine = ? ORDER BY n').all(id).map((x) => x.n).join(',');
    controlla(`${nomeW} · più camicie: la risposta dà il gettone delle miniature`, rm.status === 200 && /^[0-9a-f]{32}$/.test(jm.miniature?.o || '') && /^[0-9a-f]{32}$/.test(jm.miniature?.t || ''), JSON.stringify(jm));
    const { o: oM, t: tM } = jm.miniature || {};
    // (un'immagine che non va si rifiuta prima che la camicia abbia la sua: dopo, la risposta sarebbe «già arrivata»)
    for (const [nome, immagine] of [['immagine di un\'altra misura', dataUrl(file('miniatura-1000.jpg'))], ['non un JPEG', buona.replace('image/jpeg', 'image/png')]]) {
      const z = await mini({ o: oM, t: tM, n: 0, immagine });
      controlla(`${nomeW} · /api/miniatura, ${nome}: 422`, z.status === 422 && righeM(oM) === '', `${z.status} ${righeM(oM)}`);
    }
    let x = await mini({ o: oM, t: tM, n: 0, immagine: buona });
    let y = await mini({ o: oM, t: tM, n: 1, immagine: buona });
    controlla(`${nomeW} · una miniatura per camicia, salvate a parte`, x.status === 200 && y.status === 200 && righeM(oM) === '0,1', `${x.status} ${y.status} ${righeM(oM)}`);
    // con lo stesso gettone non si riscrive: la pagina manda ogni camicia una volta sola (revisione del 2026-11-29: prima
    // ogni richiesta era una scrittura nel database)
    const creataIl = () => dbM.prepare('SELECT creato FROM miniature WHERE ordine = ? AND n = 0').get(oM)?.creato;
    dbM.prepare("UPDATE miniature SET creato = '2020-01-01T00:00:00Z' WHERE ordine = ? AND n = 0").run(oM);
    x = await mini({ o: oM, t: tM, n: 0, immagine: buona });
    controlla(`${nomeW} · /api/miniatura, la stessa camicia una seconda volta: 409, e la riga resta com'era`, x.status === 409 && creataIl() === '2020-01-01T00:00:00Z' && righeM(oM) === '0,1', `${x.status} ${creataIl()}`);
    dbM.prepare("UPDATE miniature SET creato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE ordine = ? AND n = 0").run(oM);
    const rifiuti = [
      ['gettone sbagliato', { o: oM, t: '0'.repeat(32), n: 0, immagine: buona }, 404],
      ['camicia che non c\'è (la terza di due)', { o: oM, t: tM, n: 2, immagine: buona }, 400],
      ['numero non intero', { o: oM, t: tM, n: '0', immagine: buona }, 400],
      ['ordine inventato', { o: 'a'.repeat(32), t: tM, n: 0, immagine: buona }, 404],
      ['JSON rotto', '{', 400],
    ];
    for (const [nome, corpo, atteso] of rifiuti) {
      const z = await mini(corpo);
      controlla(`${nomeW} · /api/miniatura, ${nome}: ${atteso}`, z.status === atteso, String(z.status));
    }
    controlla(`${nomeW} · /api/miniatura da un altro sito: 403`, (await mini({ o: oM, t: tM, n: 0, immagine: buona }, 'https://altro.example')).status === 403);
    controlla(`${nomeW} · /api/miniatura troppo grande: 413`, (await mini({ o: oM, t: tM, n: 0, immagine: 'data:image/jpeg;base64,' + 'A'.repeat(600000) })).status === 413);
    controlla(`${nomeW} · /api/miniatura solo POST`, (await vai(`${SITO}/api/miniatura`)).status === 405);
    // il gettone vale dieci minuti (la pagina manda le miniature subito dopo l'ordine): a nove si accetta, a undici no
    dbM.prepare('DELETE FROM miniature WHERE ordine = ? AND n = 1').run(oM);
    dbM.prepare("UPDATE ordini SET creato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-9 minutes') WHERE id = ?").run(oM);
    y = await mini({ o: oM, t: tM, n: 1, immagine: buona });
    controlla(`${nomeW} · /api/miniatura dopo nove minuti: ancora sì`, y.status === 200 && righeM(oM) === '0,1', `${y.status} ${righeM(oM)}`);
    dbM.prepare('DELETE FROM miniature WHERE ordine = ? AND n = 1').run(oM);
    dbM.prepare("UPDATE ordini SET creato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-11 minutes') WHERE id = ?").run(oM);
    y = await mini({ o: oM, t: tM, n: 1, immagine: buona });
    controlla(`${nomeW} · /api/miniatura dopo dieci minuti: troppo tardi`, y.status === 410 && righeM(oM) === '0', `${y.status} ${righeM(oM)}`);
    dbM.prepare("UPDATE ordini SET creato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?").run(oM);
    y = await mini({ o: oM, t: tM, n: 1, immagine: buona });
    // un tetto a tutte le miniature degli ordini non pagati (revisione del 2026-11-29): oltre, 503, e l'email mette la
    // foto di sempre. Quelle degli ordini pagati non contano
    {
      const jt = await (await ordina({ ...ORDINE, camicie: [A, B] })).json();
      const metti = dbM.prepare("INSERT INTO miniature (ordine, n, immagine) VALUES (?, 0, 'x')");
      const ordiniFinti = dbM.prepare("INSERT INTO ordini (id, ordine, quantita, camicia_centesimi, totale_centesimi, stato) VALUES (?, '{}', 1, 8000, 8000, 'da_pagare')");
      const contaM = () => dbM.prepare("SELECT COUNT(*) AS n FROM miniature m JOIN ordini o ON o.id = m.ordine WHERE o.stato = 'da_pagare'").get().n;
      for (let k = 0; contaM() < MINIATURE_MASSIME; k++) { ordiniFinti.run(`tetto${k}`); metti.run(`tetto${k}`); }
      const z = await mini({ ...jt.miniature, n: 0, immagine: buona });
      controlla(`${nomeW} · /api/miniatura con ${MINIATURE_MASSIME} miniature di ordini non pagati: 503, non si salva`, z.status === 503 && righeM(jt.miniature.o) === '', `${z.status} ${righeM(jt.miniature.o)}`);
      dbM.prepare("UPDATE ordini SET stato = 'pagato' WHERE id LIKE 'tetto%'").run();
      const w = await mini({ ...jt.miniature, n: 0, immagine: buona });
      controlla(`${nomeW} · … quelle degli ordini pagati non contano`, w.status === 200 && righeM(jt.miniature.o) === '0', `${w.status} ${righeM(jt.miniature.o)}`);
      dbM.prepare("DELETE FROM miniature WHERE ordine LIKE 'tetto%'").run();
      dbM.prepare("DELETE FROM ordini WHERE id LIKE 'tetto%'").run();
    }
    // pagato: in tutte e due le email le due camicie, ognuna con la sua miniatura; poi le miniature si tolgono
    const primaM = email.length;
    await paga(dbM.prepare('SELECT id, sessione FROM ordini WHERE id = ?').get(oM));
    const [endM, cliM] = email.slice(primaM);
    const cids = (z) => (z?.attachments || []).map((a) => a.content_id).join(',');
    controlla(`${nomeW} · più camicie pagate: due miniature allegate a ciascuna email, ognuna al suo posto`, cids(endM) === 'camicia-endero,camicia-endero-2' && cids(cliM) === 'camicia-endero,camicia-endero-2' && /Camicia 2 di 2/.test(endM.html) && endM.html.includes('src="cid:camicia-endero-2"') && cliM.html.includes('src="cid:camicia-endero-2"'), `${cids(endM)} | ${cids(cliM)}`);
    controlla(`${nomeW} · partite le email, le miniature delle camicie si tolgono`, righeM(oM) === '');
    controlla(`${nomeW} · pagato l'ordine, il gettone non vale più`, (await mini({ o: oM, t: tM, n: 0, immagine: buona })).status === 404);
    // la pulizia della notte: le miniature di un ordine mai pagato vanno via dopo un giorno
    rm = await ordina({ ...ORDINE, camicie: [A, B] });
    const jv = await rm.json();
    await mini({ ...jv.miniature, n: 0, immagine: buona });
    dbM.prepare("UPDATE ordini SET creato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-2 days') WHERE id = ?").run(jv.miniature.o);
    await conservazione.pulisciOrdini(d1M);
    controlla(`${nomeW} · pulizia: le miniature delle camicie di un ordine mai pagato vanno via dopo un giorno`, righeM(jv.miniature.o) === '');
  }
  // un database di prima, senza la colonna della miniatura: l'ordine parte lo stesso (si salva senza), la pulizia regge
  {
    const { db: dbV, d1: d1V } = nuovoDb();
    dbV.exec('ALTER TABLE ordini DROP COLUMN immagine; ALTER TABLE ordini DROP COLUMN gettone; DROP TABLE miniature;');
    const envV = { DB: d1V, RISERVATO, PAGAMENTO_PROVA: '1', RESEND_API_KEY: 'finta', EMAIL_DESTINATARIO: 'reparto@esempio.it', EMAIL_MITTENTE: 'Endero <noreply@endero.men>' };
    const rv = await manda(envV, { ...ORDINE, immagine: 'data:image/jpeg;base64,' + readFileSync(join(RADICE, 'tools/dati-prova/miniatura-1200.jpg')).toString('base64') });
    const jv = await rv.json();
    controlla('database senza le colonne nuove: l\'ordine parte lo stesso, senza gettone delle miniature', rv.status === 200 && jv.ok && !jv.miniature && dbV.prepare('SELECT COUNT(*) AS n FROM ordini').get().n === 1, JSON.stringify(jv));
    let pulito = true;
    try { await conservazione.pulisciOrdini(d1V); } catch { pulito = false; }
    controlla('database senza la colonna nuova: la pulizia della notte va lo stesso', pulito);
  }
  // i codici sconto (2026-12-08, worker/codici.mjs): POST /api/codice e il codice nell'ordine, con i limiti
  {
    console.log('Codici sconto');
    const { db: dbC, d1: d1C } = nuovoDb();
    const envC = { DB: d1C, RISERVATO, STRIPE_SECRET_KEY: 'sk_test_finta', STRIPE_WEBHOOK_SECRET: 'whsec_finta', STRIPE_API: `http://127.0.0.1:${porta}`,
      RESEND_API_KEY: 'finta', EMAIL_ORDINI: 'reparto@esempio.it', EMAIL_DESTINATARIO: 'altro@esempio.it', EMAIL_MITTENTE: 'Endero <noreply@endero.men>' };
    const metti = (codice, tipo, valore, altro = {}) => dbC.prepare('INSERT INTO codici (codice, tipo, valore, attivo, scadenza, usi_massimi, spesa_minima, uno_per_cliente) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(codice, tipo, valore, altro.attivo ?? 1, altro.scadenza ?? null, altro.usi ?? null, altro.minimo ?? 0, altro.uno ?? 0);
    metti('PROVA10', 'percento', 10);
    metti('MENO15', 'importo', 1500);
    metti('SPEDISCI', 'spedizione', 0);
    metti('SPENTO', 'percento', 10, { attivo: 0 });
    metti('VECCHIO', 'percento', 10, { scadenza: '2020-01-01' });
    metti('FUTURO', 'percento', 10, { scadenza: '2099-12-31' });
    metti('UNO', 'percento', 5, { usi: 1 });
    metti('MIO', 'percento', 5, { uno: 1 });
    metti('MINIMO', 'percento', 10, { minimo: 50000 });
    metti('TUTTO', 'importo', 100000);
    const prova = (corpo, { ip = '203.0.113.1', origine = SITO, metodo = 'POST', env: e = envC } = {}) => worker.default.fetch(new Request(`${SITO}/api/codice`, {
      method: metodo, ...(metodo === 'POST' ? { body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo) } : {}),
      headers: { 'Content-Type': 'application/json', Origin: origine, 'CF-Connecting-IP': ip },
    }), e, { waitUntil: () => {} });
    let r = await prova({ codice: ' prova10 ' });
    let j = await r.json();
    controlla('un codice giusto, scritto in minuscolo con spazi: com\'è fatto', r.status === 200 && j.ok && j.codice.codice === 'PROVA10' && j.codice.tipo === 'percento' && j.codice.valore === 10 && j.codice.minimo === 0, JSON.stringify(j));
    controlla('la risposta non va in cache e non si indicizza', r.headers.get('Cache-Control') === 'no-store' && r.headers.get('X-Robots-Tag') === 'noindex, nofollow');
    for (const [codice, errore] of [['NIENTE', 'non_valido'], ['SPENTO', 'non_valido'], ['VECCHIO', 'scaduto'], ['x!', 'non_valido'], ['', 'non_valido']]) {
      j = await (await prova({ codice })).json();
      controlla(`codice «${codice}»: ${errore}`, j.ok === false && j.errore === errore, JSON.stringify(j));
    }
    j = await (await prova({ codice: 'FUTURO' })).json();
    controlla('con la scadenza lontana vale', j.ok === true);
    r = await prova({ codice: 'PROVA10' }, { origine: 'https://altro.example' });
    controlla('da un altro sito: rifiutato', r.status === 403);
    r = await prova(null, { metodo: 'GET' });
    controlla('solo POST', r.status === 405);
    r = await prova('[1]');
    controlla('JSON che non è un oggetto: rifiutato', r.status === 400);
    r = await prova('x'.repeat(5000));
    controlla('troppo grande: rifiutato', r.status === 413);
    // troppe prove dallo stesso indirizzo di rete: dopo 20 in dieci minuti, «troppi»; un altro indirizzo va avanti
    let ultimo;
    for (let i = 0; i < 21; i++) ultimo = await prova({ codice: `PROVA-${i}` }, { ip: '198.51.100.7' });
    controlla('la 21ª prova in dieci minuti dallo stesso indirizzo: 429 «troppi»', ultimo.status === 429 && (await ultimo.json()).errore === 'troppi');
    j = await (await prova({ codice: 'PROVA10' }, { ip: '198.51.100.8' })).json();
    controlla('… un altro indirizzo no', j.ok === true);
    // con IPv6 si conta la rete /64: cambiare indirizzo dentro la propria rete non basta (verifica del 2026-12-08)
    for (let i = 0; i < 21; i++) ultimo = await prova({ codice: `PROVA-${i}` }, { ip: `2001:db8:1:2::${(i + 1).toString(16)}` });
    controlla('IPv6: la 21ª prova dalla stessa rete /64, con indirizzi diversi: 429 «troppi»', ultimo.status === 429);
    j = await (await prova({ codice: 'PROVA10' }, { ip: '2001:db8:1:3::1' })).json();
    controlla('… un\'altra rete /64 no', j.ok === true);
    controlla('reteDi: IPv6 alla rete /64, IPv4 com\'è', codici.reteDi('2001:0DB8:0001:0002:aaaa::1') === '2001:db8:1:2::/64' && codici.reteDi('2001:db8::') === '2001:db8:0:0::/64' && codici.reteDi('198.51.100.7') === '198.51.100.7');
    controlla('l\'indirizzo di rete non è scritto in chiaro', !dbC.prepare('SELECT chiave FROM tentativi').all().some((x) => /198|203/.test(x.chiave) && x.chiave.includes('.')));

    // il codice nell'ordine: il Worker lo rilegge e rifà i conti
    const ordina = (altro) => manda(envC, { ...ORDINE, ...altro });
    const ultimaRiga = () => dbC.prepare('SELECT * FROM ordini ORDER BY n DESC').get();
    r = await ordina({ codice: 'prova10' });
    j = await r.json();
    let riga = ultimaRiga();
    controlla('ordine con −10%: 72 €, con il codice e l\'email salvati', r.status === 200 && j.ok && riga?.totale_centesimi === 7200 && riga.codice === 'PROVA10' && riga.chiave_email !== '' && JSON.parse(riga.ordine).conti.codice.codice === 'PROVA10', JSON.stringify({ j, t: riga?.totale_centesimi, c: riga?.codice }));
    controlla('… e a Stripe va il prezzo scontato', aStripe.at(-1).corpo.get('line_items[0][price_data][unit_amount]') === '7200');
    const quante = () => dbC.prepare('SELECT COUNT(*) AS n FROM ordini').get().n;
    let prima = quante();
    j = await (await ordina({ codice: 'NIENTE' })).json();
    controlla('codice che non c\'è: 422 sul campo del codice, niente salvato', j.ok === false && !!j.errori.codice && quante() === prima, JSON.stringify(j));
    j = await (await ordina({ codice: 'MINIMO' })).json();
    controlla('spesa minima non raggiunta: la frase dice da quanto vale', j.ok === false && /500/.test(j.errori.codice || ''), JSON.stringify(j));
    j = await (await ordina({ codice: 'TUTTO' })).json();
    controlla('codice che porta il totale a zero: rifiutato con la sua frase', j.ok === false && /WhatsApp/.test(j.errori.codice || ''), JSON.stringify(j));
    r = await ordina({ codice: 'MENO15' });
    controlla('importo fisso: 80 − 15 = 65 €, una riga sola a Stripe', (await r.json()).ok && ultimaRiga().totale_centesimi === 6500 && aStripe.at(-1).corpo.get('line_items[0][price_data][unit_amount]') === '6500' && !aStripe.at(-1).corpo.get('line_items[1][price_data][unit_amount]'));
    r = await ordina({ ...SPEDIRE, codice: 'SPEDISCI' });
    riga = ultimaRiga();
    controlla('spedizione gratuita: 80 € con la consegna in 5 giorni', (await r.json()).ok && riga.spedizione_centesimi === 0 && riga.totale_centesimi === 8000, `${riga.spedizione_centesimi} ${riga.totale_centesimi}`);
    // usi: UNO vale per un ordine (anche da pagare, per mezz'ora), MIO una volta per email
    j = await (await ordina({ codice: 'UNO' })).json();
    controlla('codice da un uso: il primo ordine passa', j.ok === true);
    j = await (await prova({ codice: 'UNO' }, { ip: '192.0.2.1' })).json();
    controlla('… poi è esaurito', j.ok === false && j.errore === 'esaurito', JSON.stringify(j));
    j = await (await ordina({ codice: 'UNO', email: 'altra@esempio.it' })).json();
    controlla('… anche nell\'ordine', j.ok === false && /disponibile/.test(j.errori.codice || ''), JSON.stringify(j));
    // (l'ordine portato indietro di due ore, e il codice con lui: gli usi contano solo gli ordini fatti da quando il
    // codice esiste)
    dbC.prepare("UPDATE ordini SET creato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-2 hours') WHERE codice = 'UNO'").run();
    dbC.prepare("UPDATE codici SET creato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 days') WHERE codice = 'UNO'").run();
    j = await (await prova({ codice: 'UNO' }, { ip: '192.0.2.1' })).json();
    controlla('un ordine mai pagato dopo mezz\'ora libera il codice', j.ok === true, JSON.stringify(j));
    dbC.prepare("UPDATE ordini SET stato = 'pagato' WHERE codice = 'UNO'").run();
    j = await (await prova({ codice: 'UNO' }, { ip: '192.0.2.1' })).json();
    controlla('un ordine pagato no, anche se vecchio', j.ok === false && j.errore === 'esaurito');
    j = await (await ordina({ codice: 'MIO' })).json();
    controlla('codice da un uso per cliente: il primo ordine passa', j.ok === true);
    // /api/codice non dice a nessuno se un indirizzo ha già usato un codice (revisione del 2026-12-08): lo dice l'ordine,
    // dopo l'antispam
    j = await (await prova({ codice: 'MIO', email: ' Mario@Esempio.IT ' }, { ip: '192.0.2.2' })).json();
    controlla('/api/codice non dice se un\'email ha già usato il codice', j.ok === true, JSON.stringify(j));
    dbC.prepare("UPDATE ordini SET stato = 'pagato', pagamento = 'pi_finto' WHERE codice = 'MIO'").run();
    j = await (await ordina({ codice: 'MIO', email: ' Mario@Esempio.IT ' })).json();
    controlla('… l\'ordine della stessa email (scritta diversa) sì: «Hai già usato questo codice»', j.ok === false && /già usato/.test(j.errori?.codice || ''), JSON.stringify(j));
    j = await (await ordina({ codice: 'MIO', email: 'luigi@esempio.it' })).json();
    controlla('… un\'altra email no', j.ok === true, JSON.stringify(j));
    // gli indirizzi che arrivano nella stessa casella: mario.rossi+2@gmail.com, mariorossi@gmail.com, …@googlemail.com
    metti('GMAIL', 'percento', 5, { uno: 1 });
    j = await (await ordina({ codice: 'GMAIL', email: 'mario.rossi@gmail.com' })).json();
    dbC.prepare("UPDATE ordini SET stato = 'pagato', pagamento = 'pi_finto' WHERE codice = 'GMAIL'").run();
    const alias = [];
    for (const e of ['mario.rossi+2@gmail.com', 'mariorossi@gmail.com', 'Mario.Rossi@googlemail.com']) alias.push((await (await ordina({ codice: 'GMAIL', email: e })).json()).ok);
    j = await (await ordina({ codice: 'GMAIL', email: 'mario.rossi@altro.it' })).json();
    controlla('un uso per cliente: gli altri nomi della stessa casella Gmail sono la stessa email, un altro dominio no', j.ok === true && alias.every((x) => x === false), JSON.stringify({ alias, j }));
    controlla('chiaveCliente: «+» e punti di Gmail', codici.chiaveCliente(' Mario.Rossi+negozio@GMail.com ') === 'mariorossi@gmail.com' && codici.chiaveCliente('mario.rossi+x@esempio.it') === 'mario.rossi@esempio.it');
    // gli ordini del pagamento di prova non contano come usi quando il sito non è più in prova
    metti('DOPOPROVA', 'percento', 5, { usi: 1 });
    await ordina({ codice: 'DOPOPROVA', email: 'prova1@esempio.it' });
    dbC.prepare("UPDATE ordini SET stato = 'pagato', pagamento = 'prova' WHERE codice = 'DOPOPROVA'").run();
    j = await (await prova({ codice: 'DOPOPROVA' }, { ip: '192.0.2.3' })).json();
    const jp = await (await prova({ codice: 'DOPOPROVA' }, { ip: '192.0.2.3', env: { ...envC, STRIPE_SECRET_KEY: '', PAGAMENTO_PROVA: '1' } })).json();
    controlla('un ordine pagato con il pagamento di prova: con Stripe vero non conta, in prova sì', j.ok === true && jp.ok === false && jp.errore === 'esaurito', JSON.stringify({ j, jp }));
    // … e uno pagato con le chiavi di prova di Stripe (cs_test_) non conta con le chiavi vere (verifica del 2026-12-08)
    metti('CHIAVIPROVA', 'percento', 5, { usi: 1 });
    await ordina({ codice: 'CHIAVIPROVA', email: 'prova2@esempio.it' });
    dbC.prepare("UPDATE ordini SET stato = 'pagato', pagamento = 'stripe', sessione = 'cs_test_vecchia' WHERE codice = 'CHIAVIPROVA'").run();
    j = await (await prova({ codice: 'CHIAVIPROVA' }, { ip: '192.0.2.3' })).json();
    const jv = await (await prova({ codice: 'CHIAVIPROVA' }, { ip: '192.0.2.3', env: { ...envC, STRIPE_SECRET_KEY: 'sk_live_finta' } })).json();
    controlla('un ordine pagato con le chiavi di prova di Stripe: conta con le chiavi di prova, non con quelle vere', j.ok === false && j.errore === 'esaurito' && jv.ok === true, JSON.stringify({ j, jv }));
    // tornando indietro dal pagamento il codice resta suo: l'ordine lasciato si annulla e la sua pagina di Stripe si chiude
    metti('TORNO', 'percento', 10, { usi: 1, uno: 1 });
    j = await (await ordina({ codice: 'TORNO', email: 'torno@esempio.it' })).json();
    const lasciato = ultimaRiga();
    let j2 = await (await prova({ codice: 'TORNO', email: 'torno@esempio.it' }, { ip: '192.0.2.4' })).json();
    const altri = await (await prova({ codice: 'TORNO', email: 'altro@esempio.it' }, { ip: '192.0.2.4' })).json();
    controlla('codice da un uso con un ordine lasciato da pagare: per lo stesso cliente vale ancora, per un altro è esaurito', j.ok && j2.ok === true && altri.ok === false && altri.errore === 'esaurito', JSON.stringify({ j, j2, altri }));
    j2 = await (await ordina({ codice: 'TORNO', email: 'torno@esempio.it' })).json();
    const chiusaS = aStripe.find((x) => x.percorso === `/v1/checkout/sessions/${lasciato.sessione}/expire`);
    controlla('… l\'ordine nuovo passa, quello lasciato è annullato e la sua pagina di Stripe chiusa', j2.ok === true && !!chiusaS && dbC.prepare('SELECT stato FROM ordini WHERE id = ?').get(lasciato.id).stato === 'annullato'
      && dbC.prepare("SELECT COUNT(*) AS n FROM ordini WHERE codice = 'TORNO' AND stato = 'da_pagare'").get().n === 1, JSON.stringify({ j2, chiusa: !!chiusaS }));
    // se Stripe non chiude la pagina (già pagata), l'ordine lasciato resta e conta
    stripeChiude = false;
    const lasciato2 = ultimaRiga();
    j2 = await (await ordina({ codice: 'TORNO', email: 'torno@esempio.it' })).json();
    stripeChiude = true;
    controlla('… se Stripe non chiude la pagina (già pagata), l\'ordine resta e il codice non si usa una seconda volta', j2.ok === false && !!j2.errori?.codice && dbC.prepare('SELECT stato FROM ordini WHERE id = ?').get(lasciato2.id).stato === 'da_pagare', JSON.stringify(j2));
    // … se invece la pagina è già scaduta da sé (Stripe non la chiude, ma dice «expired»), l'ordine lasciato si annulla
    stripeChiude = false; stripeStato = 'expired';
    j2 = await (await ordina({ codice: 'TORNO', email: 'torno@esempio.it' })).json();
    stripeChiude = true; stripeStato = 'complete';
    controlla('… se la pagina di Stripe è già scaduta da sé, l\'ordine lasciato si annulla e il codice torna suo', j2.ok === true && dbC.prepare('SELECT stato FROM ordini WHERE id = ?').get(lasciato2.id).stato === 'annullato'
      && aStripe.some((x) => x.percorso === `/v1/checkout/sessions/${lasciato2.sessione}`), JSON.stringify(j2));
    // un ordine annullato che arriva pagato da Stripe (non dovrebbe succedere) si prende lo stesso: il cliente ha pagato
    {
      const ann = dbC.prepare("SELECT * FROM ordini WHERE stato = 'annullato' AND sessione <> '' ORDER BY n DESC").get();
      const ev = JSON.stringify({ id: 'evt_ann', type: 'checkout.session.completed', livemode: false, data: { object: { id: ann.sessione, client_reference_id: ann.id, payment_status: 'paid', payment_intent: 'pi_ann', amount_total: ann.totale_centesimi, customer_details: { email: 'torno@esempio.it' } } } });
      const t = Math.floor(Date.now() / 1000);
      const firma = createHmac('sha256', envC.STRIPE_WEBHOOK_SECRET).update(`${t}.${ev}`).digest('hex');
      const rw = await worker.default.fetch(new Request(`${SITO}/api/stripe`, { method: 'POST', body: ev, headers: { 'Content-Type': 'application/json', 'Stripe-Signature': `t=${t},v1=${firma}` } }), envC, { waitUntil: () => {} });
      controlla('un ordine annullato che arriva pagato diventa pagato (e arriva a Endero)', rw.status === 200 && dbC.prepare('SELECT stato FROM ordini WHERE id = ?').get(ann.id).stato === 'pagato', String(rw.status));
    }
    // un codice che farebbe pagare di più (la spesa scende sotto la soglia della spedizione gratuita) o che non toglie
    // niente non si applica: il Worker lo dice con la sua frase (revisione del 2026-12-08)
    metti('MENO5', 'importo', 500);
    j = await (await ordina({ ...SPEDIRE, codice: 'MENO5', quantita: '2', taschino: 'si', taschino_tessuto: T2 })).json();
    controlla('codice che porta la spesa sotto i 200 € e fa tornare la spedizione: rifiutato, «senza codice paghi meno»', j.ok === false && /paghi meno/.test(j.errori?.codice || ''), JSON.stringify(j));
    j = await (await ordina({ codice: 'SPEDISCI' })).json();
    controlla('codice di spedizione gratuita con il ritiro: rifiutato, «non fa risparmiare»', j.ok === false && /non fa risparmiare/.test(j.errori?.codice || ''), JSON.stringify(j));
    // ordini mandati insieme con un codice a un uso (revisione del 2026-12-08: prima passavano tutti e tre). L'ordine
    // prende il codice con una scrittura sola che riconta gli usi: uno solo lo tiene, gli altri sono annullati
    metti('CORSA', 'percento', 50, { usi: 1 });
    const corsa = await Promise.all([1, 2, 3].map((i) => ordina({ codice: 'CORSA', email: `corsa${i}@esempio.it` }).then((x) => x.json())));
    const tenuti = dbC.prepare("SELECT COUNT(*) AS n FROM ordini WHERE codice = 'CORSA' AND stato <> 'annullato'").get().n;
    controlla('tre ordini insieme con un codice a un uso: uno solo lo tiene', corsa.filter((x) => x.ok).length === 1 && tenuti === 1, JSON.stringify({ corsa, tenuti }));
    controlla('… gli altri due: «non più disponibile», e nessun ordine da pagare senza codice', corsa.filter((x) => !x.ok && /disponibile/.test(x.errori?.codice || '')).length === 2
      && dbC.prepare("SELECT COUNT(*) AS n FROM ordini WHERE email LIKE 'corsa%' AND stato = 'da_pagare'").get().n === 1, JSON.stringify(corsa));
    {
      // la scrittura che prende il codice, da sola: usi, un uso per cliente, codice spento
      const nuovo = async (email) => { await ordina({ email }); return ultimaRiga().id; };
      metti('PRESA', 'percento', 5, { usi: 2 });
      metti('PRESA1', 'percento', 5, { uno: 1 });
      metti('PRESA0', 'percento', 5, { attivo: 0 });
      const [a, b, c] = [await nuovo('a@esempio.it'), await nuovo('b@esempio.it'), await nuovo('c@esempio.it')];
      controlla('prenotaCodice: due usi su due, il terzo no', await codici.prenotaCodice(envC, a, 'PRESA', 'ka') && await codici.prenotaCodice(envC, b, 'PRESA', 'kb') && !(await codici.prenotaCodice(envC, c, 'PRESA', 'kc')));
      controlla('prenotaCodice: un uso per cliente', await codici.prenotaCodice(envC, c, 'PRESA1', 'kc') && !(await codici.prenotaCodice(envC, await nuovo('c2@esempio.it'), 'PRESA1', 'kc')) && await codici.prenotaCodice(envC, await nuovo('d@esempio.it'), 'PRESA1', 'kd'));
      controlla('prenotaCodice: un codice spento no', !(await codici.prenotaCodice(envC, await nuovo('e@esempio.it'), 'PRESA0', 'ke')));
      // un codice tolto dal backoffice e ricreato con lo stesso nome riparte da zero (2026-12-09): contano solo gli
      // ordini fatti da quando il codice esiste, per il numero di usi e per «uno per cliente»
      const kf = codici.chiaveCliente('f@esempio.it');
      dbC.prepare("INSERT INTO codici (codice, tipo, valore, usi_massimi, uno_per_cliente, creato) VALUES ('RINATO', 'percento', 5, 1, 1, strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-2 days'))").run();
      const vecchio = await nuovo('f@esempio.it');
      const preso = await codici.prenotaCodice(envC, vecchio, 'RINATO', kf);
      dbC.prepare("UPDATE ordini SET stato = 'pagato', pagamento = 'pi_finto', creato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 days') WHERE id = ?").run(vecchio);
      controlla('codice a un uso, usato ieri: esaurito per tutti', preso && (await codici.leggiCodice(envC, 'RINATO')).errore === 'esaurito'
        && !(await codici.prenotaCodice(envC, await nuovo('g@esempio.it'), 'RINATO', codici.chiaveCliente('g@esempio.it'))));
      dbC.prepare("DELETE FROM codici WHERE codice = 'RINATO'").run();
      dbC.prepare("INSERT INTO codici (codice, tipo, valore, usi_massimi, uno_per_cliente) VALUES ('RINATO', 'percento', 5, 1, 1)").run();
      const rinato = await codici.leggiCodice(envC, 'RINATO', { email: 'f@esempio.it', cliente: true });
      controlla('tolto e ricreato con lo stesso nome: il vecchio uso non conta (né per il limite, né per «uno per cliente»)', rinato.codice?.codice === 'RINATO'
        && await codici.prenotaCodice(envC, await nuovo('f@esempio.it'), 'RINATO', kf), JSON.stringify(rinato));
      controlla('… e il nuovo uso sì: esaurito', (await codici.leggiCodice(envC, 'RINATO')).errore === 'esaurito');
    }
    // il tempo per pagare: con un codice la pagina di Stripe scade dopo 31 minuti (prima del giorno intero di Stripe il
    // codice tornava libero dopo mezz'ora, e la stessa email lo usava due volte: revisione del 2026-12-08)
    const scade = Number(aStripe.at(-1).corpo.get('expires_at'));
    await ordina({ codice: 'FUTURO' });
    const scadeC = Number(aStripe.at(-1).corpo.get('expires_at'));
    const ora = Math.floor(Date.now() / 1000);
    controlla('con un codice la pagina di Stripe scade in 31 minuti, senza no', !scade && scadeC >= ora + 30 * 60 && scadeC <= ora + 32 * 60, `${scade} ${scadeC - ora}`);
    // codici provati a raffica con l'ordine: contano fra i tentativi, come quelli di /api/codice (revisione del 2026-12-08)
    let raffica;
    for (let i = 0; i < 21; i++) raffica = await (await manda(envC, { ...ORDINE, codice: `RAFFICA-${i}` }, { ip: '198.51.100.9' })).json();
    controlla('la 21ª prova di un codice con l\'ordine in dieci minuti: «troppi tentativi»', raffica.ok === false && /Troppi/.test(raffica.errori?.codice || ''), JSON.stringify(raffica));
    // spedizione nell'Unione: Paese salvato, provincia no, il CAP del Paese
    r = await ordina({ paese: 'DE', spedizione: 'ue_quindici', destinatario: 'Max Prova', indirizzo: 'Erfundene Straße 1', cap: '10115', citta: 'Berlin' });
    riga = ultimaRiga();
    const ind = JSON.parse(riga.ordine).spedizione.indirizzo;
    controlla('ordine per la Germania: 80 + 30 €, Paese DE, senza provincia', (await r.json()).ok && riga.totale_centesimi === 11000 && ind.paese === 'DE' && ind.provincia === '', JSON.stringify(ind));
    j = await (await ordina({ paese: 'ES', spedizione: 'ue_quindici', destinatario: 'Max Prova', indirizzo: 'Calle 1', cap: '35001', citta: 'Las Palmas' })).json();
    controlla('Canarie: non ci si spedisce', j.ok === false && !!j.errori.cap, JSON.stringify(j));
    j = await (await ordina({ paese: 'DE', spedizione: 'cinque', destinatario: 'Max Prova', indirizzo: 'Erfundene Straße 1', cap: '10115', citta: 'Berlin' })).json();
    controlla('Germania con la spedizione per l\'Italia: rifiutato', j.ok === false && !!j.errori.spedizione, JSON.stringify(j));
    // un database senza le tabelle dei codici (db/codici.sql non ancora lanciato)
    const { db: dbS, d1: d1S } = nuovoDb();
    dbS.exec('DROP INDEX ordini_per_codice; ALTER TABLE ordini DROP COLUMN codice; ALTER TABLE ordini DROP COLUMN chiave_email; DROP TABLE codici; DROP TABLE tentativi;');
    const envS = { ...envC, DB: d1S };
    r = await prova({ codice: 'PROVA10' }, { env: envS });
    controlla('database senza i codici: /api/codice risponde «rete» (503), senza crollare', r.status === 503 && (await r.json()).errore === 'rete');
    j = await (await manda(envS, ORDINE)).json();
    controlla('… e un ordine senza codice parte lo stesso', j.ok === true && dbS.prepare('SELECT COUNT(*) AS n FROM ordini').get().n === 1, JSON.stringify(j));
    // il cron svuota le prove vecchie
    dbC.prepare('INSERT INTO tentativi (chiave, finestra, n) VALUES (?, ?, ?)').run('vecchia', 1, 3);
    await codici.dimenticaTentativi(d1C);
    controlla('il cron toglie le prove più vecchie di un\'ora', !dbC.prepare("SELECT 1 FROM tentativi WHERE chiave = 'vecchia'").get() && dbC.prepare('SELECT COUNT(*) AS n FROM tentativi').get().n > 0);
  }
  // la migrazione: la tabella di prima più db/ordini-miniatura.sql, db/ordini-camicie.sql, db/codici.sql e
  // db/indirizzo.sql fa le tabelle di db/schema.sql
  {
    const { DatabaseSync } = await import('node:sqlite');
    const prima = new DatabaseSync(':memory:');
    // la tabella del 27 novembre: senza immagine, gettone, codice e chiave_email, senza le tabelle delle miniature,
    // dei codici e dei tentativi
    const vecchio = readFileSync(join(RADICE, 'db/schema.sql'), 'utf8')
      .replace(/,\s*--[^\n]*\n\s*--[^\n]*\n\s*immagine\s+TEXT[\s\S]*?\n\);/, '\n);')
      .replace(/CREATE INDEX IF NOT EXISTS ordini_per_codice[^\n]*\n/, '')
      .replace(/CREATE TABLE IF NOT EXISTS miniature \([\s\S]*?\n\);\n/, '')
      .replace(/\n-- I codici sconto[\s\S]*$/, '\n');
    prima.exec(vecchio);
    const tabelle = (d) => d.prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'index') AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((x) => x.name).join(' ');
    const senza = prima.prepare("SELECT COUNT(*) AS n FROM pragma_table_info('ordini') WHERE name IN ('immagine', 'gettone', 'codice', 'chiave_email')").get().n
      + prima.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name IN ('miniature', 'codici', 'tentativi', 'ordini_per_codice')").get().n;
    prima.exec(readFileSync(join(RADICE, 'db/ordini-miniatura.sql'), 'utf8'));
    prima.exec(readFileSync(join(RADICE, 'db/ordini-camicie.sql'), 'utf8'));
    prima.exec(readFileSync(join(RADICE, 'db/codici.sql'), 'utf8'));
    // (e la tabella dei conti di Google dei suggerimenti di indirizzo, 2026-12-10)
    prima.exec(readFileSync(join(RADICE, 'db/indirizzo.sql'), 'utf8'));
    const colonne = (d, tabella = 'ordini') => d.prepare(`SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info('${tabella}') ORDER BY cid`).all().map((x) => Object.values(x).join(' ')).join('|');
    const nuova = new DatabaseSync(':memory:');
    nuova.exec(readFileSync(join(RADICE, 'db/schema.sql'), 'utf8'));
    controlla('db/ordini-miniatura.sql, db/ordini-camicie.sql, db/codici.sql e db/indirizzo.sql portano le tabelle di prima a quelle di db/schema.sql', senza === 0
      && ['ordini', 'miniature', 'codici', 'tentativi', 'indirizzo_conti', 'indirizzo_reti'].every((t) => !!colonne(nuova, t) && colonne(prima, t) === colonne(nuova, t))
      && tabelle(prima) === tabelle(nuova), `${tabelle(prima)} / ${tabelle(nuova)}`);
  }
  // un pagamento con le chiavi di prova di Stripe (livemode false) arriva a Endero segnato PROVA
  {
    const quarto = db.prepare("SELECT * FROM ordini WHERE stato = 'da_pagare' ORDER BY n DESC").get();
    const primaE = email.length;
    const ev = JSON.parse(evento(quarto, {}));
    ev.livemode = false;
    const c = JSON.stringify(ev);
    r = await avvisa(c, firma(c));
    controlla('pagamento con le chiavi di prova di Stripe: email segnate PROVA', r.status === 200 && email.length > primaE && email.slice(primaE).every((x) => x.subject.startsWith('[PROVA] ')), JSON.stringify(email.slice(primaE).map((x) => x.subject)));
  }

  // anteprima e sito chiuso a Google (worker/anteprima.js): senza database né chiavi, «non_attivo»
  const daAnteprima = async (envA) => anteprima.default.fetch(new Request(`${SITO}/api/ordine`, { method: 'POST', body: JSON.stringify(ORDINE), headers: { 'Content-Type': 'application/json', Origin: SITO } }), envA, { waitUntil: () => {} });
  const primaA = aStripe.length;
  r = await daAnteprima({});
  j = await r.json();
  controlla('anteprima (senza database): ordine controllato, «non_attivo», niente Stripe', j.ok && j.pagamento === 'non_attivo' && aStripe.length === primaA && r.headers.get('X-Robots-Tag') === 'noindex, nofollow', JSON.stringify(j));
  r = await daAnteprima({ STRIPE_SECRET_KEY: 'sk_test_finta', STRIPE_API: env.STRIPE_API });
  controlla('anteprima anche con una chiave ma senza database: non salva e non apre pagamenti', (await r.json()).pagamento === 'non_attivo' && aStripe.length === primaA);
  r = await anteprima.default.fetch(new Request(`${SITO}/api/ordine`, { method: 'POST', body: JSON.stringify({ ...ORDINE, collo: 'nessuno' }), headers: { 'Content-Type': 'application/json' } }), {}, { waitUntil: () => {} });
  controlla('anteprima: un ordine sbagliato riceve gli errori', r.status === 422 && !!(await r.json()).errori.collo);
  r = await anteprima.default.fetch(new Request(`${SITO}/api/stripe`, { method: 'POST', body: '{}' }), {}, { waitUntil: () => {} });
  controlla('anteprima: il webhook non fa nulla', r.status === 503);
  r = await anteprima.default.fetch(new Request(`${SITO}/api/pagamento-prova?o=${'a'.repeat(32)}&t=${'b'.repeat(32)}`), {}, { waitUntil: () => {} });
  controlla('anteprima: la pagina di prova non c\'è, e porta le sue regole di sicurezza', r.status === 404 && /default-src 'none'/.test(r.headers.get('Content-Security-Policy') || '') && r.headers.get('X-Robots-Tag') === 'noindex, nofollow');

  // lo schema: db/ordini.sql (solo per un database che non ha ancora gli ordini; endero-sito si aggiorna con
  // db/ordini-miniatura.sql e db/ordini-camicie.sql, provati qui sopra) fa la stessa tabella di db/schema.sql
  const colonne = (sql) => { const x = new DatabaseSync(':memory:'); x.exec(sql); return JSON.stringify(x.prepare("SELECT name, type, \"notnull\", dflt_value, pk FROM pragma_table_info('ordini')").all()); };
  // (e lo dice: su un database che ha già la tabella non aggiunge le colonne nuove, revisione del 2026-11-29)
  const testaOrdini = readFileSync(join(RADICE, 'db/ordini.sql'), 'utf8').split('\nCREATE')[0];
  controlla('db/ordini.sql dice che è solo per un database nuovo, e come si aggiorna endero-sito', /SOLO per un database che non ha ancora/.test(testaOrdini) && /ordini-miniatura\.sql[\s\S]*ordini-camicie\.sql/.test(testaOrdini) && !/database che esiste già/.test(testaOrdini));
  controlla('db/ordini.sql e db/schema.sql fanno la stessa tabella ordini', colonne(readFileSync(join(RADICE, 'db/ordini.sql'), 'utf8')) === colonne(readFileSync(join(RADICE, 'db/schema.sql'), 'utf8')));
  const colonneM = (sql) => { const x = new DatabaseSync(':memory:'); x.exec(sql); return JSON.stringify(x.prepare("SELECT name, type, \"notnull\", dflt_value, pk FROM pragma_table_info('miniature')").all()); };
  controlla('… e la stessa tabella miniature', colonneM(readFileSync(join(RADICE, 'db/ordini.sql'), 'utf8')) === colonneM(readFileSync(join(RADICE, 'db/schema.sql'), 'utf8')) && colonneM(readFileSync(join(RADICE, 'db/schema.sql'), 'utf8')) !== '[]');
  {
    const colonneT = (sql, t) => { const x = new DatabaseSync(':memory:'); x.exec(sql); return JSON.stringify(x.prepare(`SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info('${t}')`).all()); };
    const o = readFileSync(join(RADICE, 'db/ordini.sql'), 'utf8'), sc = readFileSync(join(RADICE, 'db/schema.sql'), 'utf8');
    controlla('… e le stesse tabelle dei codici e dei tentativi', ['codici', 'tentativi'].every((t) => colonneT(o, t) === colonneT(sc, t) && colonneT(sc, t) !== '[]'));
  }
  // le impostazioni del backoffice (2026-12-08, src/configuratore/impostazioni.mjs): l'ordine le legge dal database a
  // ogni ordine; senza la tabella del backoffice valgono i file
  {
    const { db: dbI, d1: d1I } = nuovoDb();
    dbI.exec(readFileSync(join(RADICE, 'db/gestione.sql'), 'utf8'));
    const envI = { DB: d1I, RISERVATO, PAGAMENTO_PROVA: '1', RESEND_API_KEY: 'finta', EMAIL_DESTINATARIO: 'reparto@esempio.it', EMAIL_MITTENTE: 'Endero <noreply@endero.men>' };
    const metti = (k, v) => dbI.prepare('INSERT INTO impostazioni (chiave, valore) VALUES (?, ?) ON CONFLICT (chiave) DO UPDATE SET valore = excluded.valore').run(k, JSON.stringify(v));
    const ultimo = () => dbI.prepare('SELECT totale_centesimi, ordine FROM ordini ORDER BY n DESC').get();
    let ji = await (await manda(envI, ORDINE)).json();
    controlla('impostazioni: con la tabella vuota l\'ordine costa come nei file (80 €)', ji.ok && ji.totale === 8000 && ultimo().totale_centesimi === 8000, JSON.stringify(ji));
    metti('configuratore.prezzi', { base: 85, scaglioni: [105, 125], tutte: 155, sconti: [{ da: 3, sconto: 10 }, { da: 5, sconto: 15 }, { da: 10, sconto: 25 }],
      spedizioni: { sette: 16, cinque: 31, ue_quindici: 32, ue_sette: 52 }, gratis: { italia: 250, ue: 350 }, massimo_pezzi: 50 });
    ji = await (await manda(envI, ORDINE)).json();
    controlla('… prezzo di partenza 85 €: il Worker lo usa dall\'ordine dopo', ji.ok && ji.totale === 8500 && ultimo().totale_centesimi === 8500, JSON.stringify(ji));
    ji = await (await manda(envI, { ...ORDINE, ...SPEDIRE, spedizione: 'sette', quantita: '2' })).json();
    controlla('… 2 camicie (170 €) con la spedizione a 16 €, gratis solo da 250 €', ji.ok && ji.totale === 18600, JSON.stringify(ji));
    // la spesa minima di un codice si conta con i prezzi salvati: da 90 € non basta una camicia da 85 €, da 95 € sì
    dbI.prepare("INSERT INTO codici (codice, tipo, valore, spesa_minima) VALUES ('MINIMO90', 'percento', 10, 9000)").run();
    ji = await (await manda(envI, { ...ORDINE, codice: 'MINIMO90', email: 'minimo@esempio.it' })).json();
    controlla('… codice con spesa minima di 90 €: una camicia da 85 € non basta', ji.ok === false && /90/.test(ji.errori?.codice || ''), JSON.stringify(ji));
    metti('configuratore.prezzi', { base: 95, scaglioni: [105, 125], tutte: 155, sconti: [{ da: 3, sconto: 10 }, { da: 5, sconto: 15 }, { da: 10, sconto: 25 }],
      spedizioni: { sette: 16, cinque: 31, ue_quindici: 32, ue_sette: 52 }, gratis: { italia: 250, ue: 350 }, massimo_pezzi: 50 });
    ji = await (await manda(envI, { ...ORDINE, codice: 'MINIMO90', email: 'minimo@esempio.it' })).json();
    controlla('… con la camicia a 95 € il codice vale: 95 € −10% = 85,50 €', ji.ok && ji.totale === 8550, JSON.stringify(ji));
    metti('configuratore.prezzi', { base: 85, scaglioni: [105, 125], tutte: 155, sconti: [{ da: 3, sconto: 10 }, { da: 5, sconto: 15 }, { da: 10, sconto: 25 }],
      spedizioni: { sette: 16, cinque: 31, ue_quindici: 32, ue_sette: 52 }, gratis: { italia: 250, ue: 350 }, massimo_pezzi: 50 });
    ji = await (await manda(envI, { ...ORDINE, quantita: '51' })).json();
    controlla('… oltre 50 camicie l\'ordine online si ferma', ji.ok === false && /50/.test(ji.errori?.pezzi || ''), JSON.stringify(ji));
    metti('configuratore.tessuti', { spenti: [T1] });
    ji = await (await manda(envI, ORDINE)).json();
    controlla('… tessuto spento: l\'ordine si ferma, con la frase sotto il tessuto', ji.ok === false && /non è più disponibile/.test(ji.errori?.tessuto || ''), JSON.stringify(ji));
    metti('configuratore.scelte', { personalizzazioni_spente: ['taschino'], colli_spenti: ['francese'] });
    ji = await (await manda(envI, { ...ORDINE, tessuto: T2, taschino: 'si', taschino_tessuto: T2 })).json();
    controlla('… taschino e collo spenti, scelti da una pagina aperta prima: l\'ordine si ferma', ji.ok === false && !!ji.errori?.taschino && !!ji.errori?.collo, JSON.stringify(ji));
    const senza = { ...ORDINE, tessuto: T2, collo: 'italiano' };
    delete senza.taschino;
    ji = await (await manda(envI, senza)).json();
    controlla('… senza le voci spente (la pagina nuova non le manda) l\'ordine parte', ji.ok && ji.totale === 8500, JSON.stringify(ji));
    metti('configuratore.promo', { attiva: true, nome: 'Promo Prova', da: 2, sconto: 20, inizio: '2020-01-01T00:00:00Z', fine: '2099-01-01T00:00:00Z', barra: { accesa: false } });
    ji = await (await manda(envI, { ...senza, quantita: '2' })).json();
    controlla('… promo nuova da 2 camicie −20%: 136 €, e l\'ordine salvato dice il suo nome', ji.ok && ji.totale === 13600 && JSON.parse(ultimo().ordine).conti.sconto.nome === 'Promo Prova', JSON.stringify(ji));
    // il nome sul sito di una personalizzazione vale anche per la sua voce e il suo avviso, anche senza script
    // (revisione del 2026-12-09: «Tasca sul petto» e sotto «Tessuto del taschino: scegli il tessuto del taschino.»)
    metti('configuratore.scelte', { nomi: { personalizzazioni: { taschino: 'Tasca sul petto' } } });
    const senzaTessuto = { ...ORDINE, tessuto: T2, taschino: 'si', taschino_tessuto: '' };
    ji = await (await manda(envI, senzaTessuto)).json();
    controlla('… taschino rinominato «Tasca sul petto», tessuto mancante: «Scegli il tessuto.»', ji.ok === false && ji.errori?.taschino_tessuto === 'Scegli il tessuto.', JSON.stringify(ji));
    const hn = await (await manda(envI, senzaTessuto, { json: false })).text();
    controlla('… senza script: «Tessuto · Tasca sul petto: scegli il tessuto.», niente «taschino»', /Tessuto · Tasca sul petto: scegli il tessuto\./.test(hn) && !/taschino/i.test(hn.replace(/<[^>]*>/g, ' ')), hn.replace(/\s+/g, ' ').slice(0, 400));
    dbI.exec('DROP TABLE impostazioni');
    ji = await (await manda(envI, ORDINE)).json();
    controlla('… un database senza la tabella del backoffice: i prezzi dei file', ji.ok && ji.totale === 8000, JSON.stringify(ji));
  }
  // i contatti dell'azienda cambiati dal backoffice anche nelle pagine che il Worker scrive fuori dal sito (senza script,
  // errori, offerta dedicata, pagamento di prova): prima dicevano il WhatsApp e l'email dei file (revisione del 2026-12-09)
  {
    const { db: dbA, d1: d1A } = nuovoDb();
    dbA.exec(readFileSync(join(RADICE, 'db/gestione.sql'), 'utf8'));
    dbA.prepare("INSERT INTO impostazioni (chiave, valore) VALUES ('azienda', ?)").run(JSON.stringify({ ragione_sociale: 'Prova S.r.l.', partita_iva: '00000000000',
      via: 'Via di Prova 9', cap: '80100', citta: 'Napoli', provincia: 'NA', whatsapp: '333 111 2222', email: 'ciao@esempio.it', instagram: '' }));
    const envA = { DB: d1A, RISERVATO, PAGAMENTO_PROVA: '1', RESEND_API_KEY: 'finta', EMAIL_DESTINATARIO: 'reparto@esempio.it', EMAIL_MITTENTE: 'Endero <noreply@endero.men>' };
    const nuovi = (h) => /wa\.me\/393331112222/.test(h) && !/393338548712/.test(h) && !/info@endero\.men/.test(h);
    let h = await (await manda(envA, { ...ORDINE, quantita: '150' }, { json: false })).text();
    controlla('azienda cambiata: offerta dedicata senza script con il WhatsApp e l\'email nuovi', nuovi(h) && /mailto:ciao@esempio\.it\?subject=/.test(h), (h.match(/<a [^>]*>/g) || []).join(' '));
    h = await (await manda(envA, { ...ORDINE, cap: '1', spedizione: 'cinque' }, { json: false })).text();
    controlla('… ordine sbagliato senza script: «Scrivici su WhatsApp» al numero nuovo', nuovi(h), (h.match(/<a [^>]*>/g) || []).join(' '));
    h = await (await worker.default.fetch(new Request(`${SITO}/api/pagamento-prova?o=${'a'.repeat(32)}&t=${'b'.repeat(32)}`), envA, { waitUntil: () => {} })).text();
    controlla('… pagamento di prova, ordine che non c\'è: WhatsApp nuovo', nuovi(h), (h.match(/<a [^>]*>/g) || []).join(' '));
    const modulo = new URLSearchParams({ tipo: 'contatto', nome: '1', telefono: '333 000 0005', messaggio: 'Ciao', privacy: 'si' });
    h = await (await worker.default.fetch(new Request(`${SITO}/api/contatto`, { method: 'POST', body: modulo, headers: { Origin: SITO, 'Content-Type': 'application/x-www-form-urlencoded' } }), envA, { waitUntil: () => {} })).text();
    controlla('… modulo senza script con un errore: «Scrivici su WhatsApp» al numero nuovo', /Richiesta non inviata/.test(h) && nuovi(h), (h.match(/<a [^>]*>/g) || []).join(' '));
    // (senza azienda salvata, quelli dei file: le pagine di sempre)
    h = await (await manda({ ...envA, DB: nuovoDb().d1 }, { ...ORDINE, quantita: '150' }, { json: false })).text();
    controlla('… senza azienda salvata: WhatsApp ed email dei file', /wa\.me\/393338548712\?text=/.test(h) && /mailto:info@endero\.men\?subject=/.test(h));
  }
  controlla('la pulizia dei 24 mesi non tocca gli ordini', !/ordini/.test(conservazione.DIMENTICA));
  controlla('la pulizia degli ordini non tocca quelli pagati davvero', /stato <> 'pagato' OR pagamento = 'prova'/.test(conservazione.PULISCI_ORDINI));

  globalThis.fetch = veraFetch;
  server.close();
}

console.log('Il backoffice: accesso, indirizzi vecchi, foto, pulizia, CSV');
{
  // l'accesso (worker/gestione/accesso.mjs; revisioni del 2026-12-09): da solo, con l'ora in mano
  const accessoJs = join(cartella, 'accesso.mjs');
  await build({ entryPoints: [join(RADICE, 'worker/gestione/accesso.mjs')], bundle: true, format: 'esm', platform: 'neutral', outfile: accessoJs, logLevel: 'silent', mainFields: ['module', 'main'],
    plugins: [{ name: 'cloudflare', setup(b) { b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: 'w', namespace: 'cf' })); b.onLoad({ filter: /.*/, namespace: 'cf' }, () => ({ contents: 'export class WorkerEntrypoint {}' })); } }] });
  const A = await import(pathToFileURL(accessoJs));
  const { db, d1 } = nuovoDb();
  db.exec(readFileSync(join(RADICE, 'db/gestione.sql'), 'utf8'));
  db.prepare("INSERT INTO gestori (email, nome) VALUES ('capo@esempio.it', 'Capo'), ('altra@esempio.it', 'Altra')").run();
  // la posta finta: segna ogni codice; `posta = false` fa finta che l'email non parta; con `cancello` resta in attesa
  const mandati = [];
  let posta = true, cancello = null, partiti = 0;
  const env = { DB: d1, GESTIONE_SEGRETO: 'segreto-di-prova', POSTA: { codiceGestione: async (e, c) => { mandati.push([e, c]); if (cancello) await cancello.aperto; partiti++; return posta; } } };
  const attese = [];
  const ctx = { waitUntil: (p) => attese.push(p) };
  const finite = () => Promise.all(attese.splice(0));
  const domanda = (parte, corpo, altro = {}) => new Request(`https://endero.men/gestione/api/accesso/${parte}`, { method: corpo ? 'POST' : 'GET', body: corpo ? JSON.stringify(corpo) : undefined, headers: altro });
  const chiedi = async (email, ora) => { const r = await A.apiAccesso(domanda('codice', { email }), env, 'codice', ctx, ora); return `${r.status} ${await r.text()}`; };
  const entra = async (email, codice, ora) => { const r = await A.apiAccesso(domanda('entra', { email, codice }), env, 'entra', ctx, ora); return { stato: r.status, j: await r.json(), cookie: r.headers.get('Set-Cookie') || '' }; };
  const ultimo = (email) => mandati.filter(([e]) => e === email).at(-1)?.[1];
  const sbagliato = (c) => String((Number(c) + 1) % 1000000).padStart(6, '0');
  const registro = () => db.prepare('SELECT frase FROM registro ORDER BY id').all().map((x) => x.frase);
  const MINUTO = 61 * 1000, GIORNO = 864e5;
  let ora = Date.parse('2026-12-09T08:00:00Z');

  // la stessa risposta per chi può entrare e per gli altri, e l'email parte dopo la risposta: con la posta ferma, la
  // risposta arriva lo stesso
  cancello = {};
  cancello.aperto = new Promise((f) => { cancello.apri = f; });
  const capo = await chiedi('capo@esempio.it', ora);
  const estraneo = await chiedi('estraneo@esempio.it', ora);
  controlla('accesso: email che può entrare e email sconosciuta, la stessa risposta', capo === estraneo && capo === '200 {"ok":true}', `${capo} | ${estraneo}`);
  controlla('accesso: la risposta non aspetta l\'email (che parte con ctx.waitUntil)', partiti === 0 && attese.length === 1);
  cancello.apri();
  cancello = null;
  await finite();
  controlla('… e parte solo a chi può entrare', mandati.length === 1 && mandati[0][0] === 'capo@esempio.it');
  // entro il minuto: «Aspetta un minuto…», uguale per tutti, e nessun codice nuovo
  const ancoraC = await chiedi('capo@esempio.it', ora + 20000), ancoraE = await chiedi('estraneo@esempio.it', ora + 20000);
  await finite();
  controlla('accesso: un altro codice entro il minuto → «Aspetta un minuto», uguale per tutti', ancoraC === ancoraE && /^429 .*Aspetta un minuto/.test(ancoraC) && mandati.length === 1, `${ancoraC} | ${ancoraE}`);
  // (con il segno che un codice è appena partito: la pagina ricaricata passa al passo del codice, per ogni email)
  controlla('accesso: … con `campo: appena`, per tutti', JSON.parse(ancoraC.slice(4)).campo === 'appena' && JSON.parse(ancoraE.slice(4)).campo === 'appena', `${ancoraC} | ${ancoraE}`);
  // codice sbagliato: «riprova», uguale per tutti
  const sbC = await entra('capo@esempio.it', sbagliato(ultimo('capo@esempio.it')), ora + 30000);
  const sbE = await entra('estraneo@esempio.it', '123456', ora + 30000);
  controlla('accesso: codice sbagliato → «Codice sbagliato, riprova», uguale per tutti', sbC.stato === 422 && sbC.j.errore === 'Codice sbagliato, riprova.' && JSON.stringify(sbC.j) === JSON.stringify(sbE.j), `${JSON.stringify(sbC.j)} | ${JSON.stringify(sbE.j)}`);
  // il codice giusto: dentro, con il cookie di 30 giorni
  const giusto = await entra('capo@esempio.it', ultimo('capo@esempio.it'), ora + 40000);
  controlla('accesso: codice giusto → dentro, cookie di 30 giorni', giusto.stato === 200 && /Max-Age=2592000/.test(giusto.cookie), JSON.stringify(giusto.j));
  const usato = await entra('capo@esempio.it', ultimo('capo@esempio.it'), ora + 41000);
  controlla('… il codice vale una volta sola: poi «scaduto: chiedine un altro»', usato.stato === 422 && /scaduto/.test(usato.j.errore), JSON.stringify(usato.j));
  // cinque sbagli: «chiedine un altro», e poi neanche quello giusto vale
  ora += 2 * MINUTO;
  await chiedi('capo@esempio.it', ora); await finite();
  const cinque = [];
  for (let i = 0; i < 5; i++) cinque.push((await entra('capo@esempio.it', sbagliato(ultimo('capo@esempio.it')), ora + 1000 + i)).j.errore);
  const dopoCinque = await entra('capo@esempio.it', ultimo('capo@esempio.it'), ora + 2000);
  controlla('accesso: al quinto sbaglio «chiedine un altro», e poi il codice non vale più', cinque.slice(0, 4).every((x) => x === 'Codice sbagliato, riprova.') && /chiedine un altro/.test(cinque[4]) && dopoCinque.stato === 422 && /chiedine un altro/.test(dopoCinque.j.errore), `${cinque.join(' / ')} / ${dopoCinque.j.errore}`);
  // scaduto dopo 10 minuti
  ora += 2 * MINUTO;
  await chiedi('capo@esempio.it', ora); await finite();
  const tardi = await entra('capo@esempio.it', ultimo('capo@esempio.it'), ora + 11 * 60 * 1000);
  controlla('accesso: dopo 10 minuti «Il codice è scaduto: chiedine un altro»', tardi.stato === 422 && tardi.j.errore === 'Il codice è scaduto: chiedine un altro.', JSON.stringify(tardi.j));
  // l'email non parte: il codice non vale (S1)
  ora += 15 * 60 * 1000;
  posta = false;
  const senzaPosta = await chiedi('capo@esempio.it', ora);
  await finite();
  posta = true;
  const nonPartito = await entra('capo@esempio.it', ultimo('capo@esempio.it'), ora + 1000);
  controlla('accesso: se l\'email non parte, la risposta è la stessa ma il codice non vale', senzaPosta === '200 {"ok":true}' && nonPartito.stato === 422, `${senzaPosta} ${JSON.stringify(nonPartito.j)}`);

  // gli sbagli si contano per email e per giorno, anche fra un codice e l'altro (S1): al più 20, poi fino a domani niente
  const altra = 'altra@esempio.it';
  let t = Date.parse('2026-12-10T08:00:00Z');
  const errori = [];
  for (let giro = 0; giro < 4; giro++) {
    await chiedi(altra, t); await finite();
    for (let i = 0; i < 5; i++) errori.push((await entra(altra, sbagliato(ultimo(altra)), t + 1000 + i)).j.errore);
    t += MINUTO;
  }
  const oggiNo = await chiedi(altra, t);
  const oggiNoE = await chiedi('estraneo-due@esempio.it', t);
  controlla('accesso: dopo 20 codici sbagliati in un giorno, «Riprova domani»', errori.at(-1) === 'Troppi codici sbagliati per oggi. Riprova domani.' && /^429 .*Riprova domani/.test(oggiNo), `${errori.at(-1)} | ${oggiNo}`);
  controlla('… e un\'altra email no (si conta per email)', oggiNoE === '200 {"ok":true}', oggiNoE);
  controlla('… nel registro una riga per il proprietario', registro().filter((f) => /Troppi codici sbagliati oggi/.test(f)).length === 1, registro().join(' | '));
  // lo stesso per un'email che non può entrare: la stessa frase, nello stesso momento (da fuori non si distinguono)
  let te = Date.parse('2026-12-10T09:00:00Z');
  const erroriE = [];
  for (let giro = 0; giro < 4; giro++) {
    await chiedi('estraneo-tre@esempio.it', te); await finite();
    for (let i = 0; i < 5; i++) erroriE.push((await entra('estraneo-tre@esempio.it', '123456', te + 1000 + i)).j.errore);
    te += MINUTO;
  }
  controlla('… un\'email sconosciuta riceve le stesse frasi negli stessi momenti', JSON.stringify(erroriE) === JSON.stringify(errori), `${erroriE.slice(3, 6).join(' / ')} … ${erroriE.at(-1)}`);
  controlla('… nessuna riga nel registro per le email sconosciute', !registro().some((f) => /estraneo/.test(f)));
  // il giorno dopo si entra di nuovo
  t = Date.parse('2026-12-11T08:00:00Z');
  await chiedi(altra, t); await finite();
  const domani = await entra(altra, ultimo(altra), t + 1000);
  controlla('… il giorno dopo si entra', domani.stato === 200, JSON.stringify(domani.j));
  // i conti del giorno: la pulizia dei tentativi dei codici sconto non li tocca, quella dell'accesso toglie solo i giorni passati
  const contiGiorno = () => db.prepare('SELECT COUNT(*) AS n FROM tentativi WHERE finestra >= 1000000000').get().n;
  const primaPulizia = contiGiorno();
  await codici.dimenticaTentativi(d1, t);
  const dopoSconti = contiGiorno();
  await A.puliziaAccessi(env, t + 1000);
  const restano = db.prepare("SELECT COUNT(*) AS n FROM tentativi WHERE finestra >= 1000000000").get().n;
  controlla('accesso: la pulizia dei codici sconto non tocca i conti del giorno; quella dell\'accesso toglie i giorni passati', primaPulizia > 1 && dopoSconti === primaPulizia && restano >= 1 && restano < primaPulizia, `${primaPulizia} → ${dopoSconti} → ${restano}`);

  // al più 30 codici al giorno, a tutti insieme (S2): poi non parte più niente fino a domani, e il registro lo dice
  {
    const { db: dbT, d1: d1T } = nuovoDb();
    dbT.exec(readFileSync(join(RADICE, 'db/gestione.sql'), 'utf8'));
    dbT.prepare("INSERT INTO gestori (email, nome) VALUES ('capo@esempio.it', 'Capo')").run();
    const mandatiT = [];
    const envT = { DB: d1T, GESTIONE_SEGRETO: 'segreto-di-prova', POSTA: { codiceGestione: async (e, c) => { mandatiT.push(c); return true; } } };
    let tt = Date.parse('2026-12-12T07:00:00Z');
    const risposte = new Set();
    for (let i = 0; i < A.CODICI_AL_GIORNO + 2; i++) {
      const r = await A.apiAccesso(domanda('codice', { email: 'capo@esempio.it' }), envT, 'codice', ctx, tt);
      risposte.add(`${r.status} ${await r.text()}`);
      await finite();
      tt += MINUTO;
    }
    const oltre = await A.apiAccesso(domanda('entra', { email: 'capo@esempio.it', codice: '000000' }), envT, 'entra', ctx, tt - MINUTO + 1000);
    const frasiT = dbT.prepare('SELECT frase FROM registro').all().map((x) => x.frase);
    controlla(`accesso: al più ${A.CODICI_AL_GIORNO} codici al giorno; oltre la stessa risposta, ma niente email`, mandatiT.length === A.CODICI_AL_GIORNO && risposte.size === 1 && [...risposte][0] === '200 {"ok":true}', `${mandatiT.length} mandati, risposte ${[...risposte].join(' | ')}`);
    controlla('… una riga sola nel registro', frasiT.filter((f) => /Troppi codici chiesti oggi/.test(f)).length === 1, frasiT.join(' | '));
    controlla('… e il codice non mandato non vale (come per un\'email sconosciuta: «Codice sbagliato»)', oltre.status === 422 && (await oltre.json()).errore === 'Codice sbagliato, riprova.');
    await A.apiAccesso(domanda('codice', { email: 'capo@esempio.it' }), envT, 'codice', ctx, Date.parse('2026-12-13T07:00:00Z'));
    await finite();
    controlla('… il giorno dopo i codici partono di nuovo', mandatiT.length === A.CODICI_AL_GIORNO + 1);
  }

  // la sessione dura 30 giorni dall'ultimo uso (uso.md 8), e si rinnova al più una volta al giorno
  {
    const t0 = Date.parse('2026-12-20T08:00:00Z');
    await chiedi('capo@esempio.it', t0); await finite();
    const dentro = await entra('capo@esempio.it', ultimo('capo@esempio.it'), t0 + 1000);
    const gettone = dentro.cookie.split(';')[0];
    const conCookie = (parte) => domanda(parte, null, { Cookie: gettone });
    const s1 = await A.sessione(conCookie('io'), env, t0 + 12 * 3600 * 1000);
    const s2 = await A.sessione(conCookie('io'), env, t0 + 29 * GIORNO);
    const s3 = await A.sessione(conCookie('io'), env, t0 + 29 * GIORNO + 3600 * 1000);
    const s4 = await A.sessione(conCookie('io'), env, t0 + 58 * GIORNO);
    controlla('sessione: usata dopo mezza giornata non si riscrive; al 29° giorno si allunga di 30 giorni', s1 && !s1.rinnovata && s2?.rinnovata && s2.scade === t0 + 59 * GIORNO && s3 && !s3.rinnovata, JSON.stringify([s1, s2, s3].map((s) => s && [s.rinnovata, s.scade - t0])));
    controlla('… e al 58° giorno, usata il 29°, vale ancora (30 giorni dall\'ultimo uso)', !!s4 && s4.rinnovata);
    const s5 = await A.sessione(conCookie('io'), env, t0 + 58 * GIORNO + 31 * GIORNO);
    controlla('… lasciata 31 giorni senza usarla, scade', s5 === null);
    // «io» rimanda il cookie con la scadenza della sessione
    const t1 = t0 + 100 * GIORNO;
    await chiedi('capo@esempio.it', t1); await finite();
    const di = await entra('capo@esempio.it', ultimo('capo@esempio.it'), t1 + 1000);
    const g2 = di.cookie.split(';')[0];
    const io = await A.apiAccesso(domanda('io', null, { Cookie: g2 }), env, 'io', ctx, t1 + 2 * GIORNO);
    controlla('sessione: «io» rimanda il cookie, che dura 30 giorni da ora', io.status === 200 && new RegExp(`${g2}; .*Max-Age=${30 * 86400}`).test(io.headers.get('Set-Cookie') || ''), io.headers.get('Set-Cookie'));
  }

  // dopo un salvataggio dal backoffice i vecchi indirizzi reindirizzano ancora (S4), e le pagine le fa il Worker
  {
    const { db: dbR, d1: d1R } = nuovoDb();
    dbR.exec(readFileSync(join(RADICE, 'db/gestione.sql'), 'utf8'));
    dbR.prepare("INSERT INTO impostazioni (chiave, valore) VALUES ('versione', '3')").run();
    const envR = { DB: { ...d1R, batch: async (l) => Promise.all(l.map((x) => x.all())) }, __STATIC_CONTENT: { get: async () => null } };
    const vai = (p) => anteprima.default.fetch(new Request(`https://endero.men${p}`, { redirect: 'manual' }), envR, { waitUntil: () => {} });
    const esiti = [];
    for (const [da, a] of [['/storia', '/chi-siamo/'], ['/cultura-e-artigianato/', '/chi-siamo/'], ['/configuratore', '/camicie-su-misura/configuratore/'], ['/best-sellers', '/collezione/'], ['/contact-us', '/dove-siamo/']]) {
      const r = await vai(da);
      esiti.push(`${da} ${r.status} ${r.headers.get('Location')}`);
      controlla(`dopo un salvataggio dal backoffice ${da} porta ancora a ${a} (301)`, r.status === 301 && r.headers.get('Location') === `https://endero.men${a}`, esiti.at(-1));
    }
    const pagina = await vai('/chi-siamo/');
    controlla('… e le pagine vere le fa il Worker (200)', pagina.status === 200 && /<h1/.test(await pagina.text()), String(pagina.status));
  }

  // le foto caricate (S8): cache breve, sia a Cloudflare sia nel browser
  {
    let opzioni = null;
    const envF = { FOTO: { get: async (k, o) => { opzioni = o; return new Uint8Array([0xff, 0xd8, 0xff]).buffer; } }, __STATIC_CONTENT: { get: async () => null } };
    const r = await anteprima.default.fetch(new Request('https://endero.men/foto/collezione/foto-abcdefghij-v-480.jpg'), envF, { waitUntil: () => {} });
    const cc = r.headers.get('Cache-Control') || '';
    const eta = Number(/max-age=(\d+)/.exec(cc)?.[1]);
    controlla('foto caricate: a Cloudflare al più 5 minuti, nel browser al più un giorno, niente «immutable»', r.status === 200 && opzioni?.cacheTtl <= 300 && eta <= 86400 && !/immutable/.test(cc), `${r.status} ${cc} cacheTtl ${opzioni?.cacheTtl}`);
  }

  // note e registro (S6): le note se ne vanno con la loro richiesta o il loro ordine, il registro dopo 24 mesi
  {
    const { db: dbN, d1: d1N } = nuovoDb();
    dbN.exec(readFileSync(join(RADICE, 'db/gestione.sql'), 'utf8'));
    const fa = (mesi) => dbN.prepare(`SELECT strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-${mesi} months', '-1 day') AS d`).get().d;
    const vecchia = dbN.prepare("INSERT INTO richieste (nome, telefono, chiave_telefono, creata) VALUES ('Cliente Vecchio', '333 100 0001', '3331000001', ?) RETURNING id").get(fa(30)).id;
    const nuova = dbN.prepare("INSERT INTO richieste (nome, telefono, chiave_telefono) VALUES ('Cliente Nuovo', '333 100 0002', '3331000002') RETURNING id").get().id;
    dbN.prepare("INSERT INTO ordini (id, ordine, quantita, camicia_centesimi, totale_centesimi, stato) VALUES ('o-resta', '{}', 1, 8000, 8000, 'pagato')").run();
    const nota = dbN.prepare("INSERT INTO note (tipo, rif, testo, email) VALUES (?, ?, 'testo della nota', 'capo@esempio.it')");
    nota.run('richiesta', String(vecchia)); nota.run('richiesta', String(nuova)); nota.run('ordine', 'o-resta'); nota.run('ordine', 'o-andato');
    dbN.prepare("INSERT INTO registro (email, cosa, frase, quando) VALUES ('capo@esempio.it', 'richiesta', 'vecchia', ?), ('capo@esempio.it', 'richiesta', 'recente', ?)").run(fa(25), fa(1));
    await conservazione.dimentica(d1N);
    const note = dbN.prepare('SELECT tipo, rif FROM note ORDER BY id').all().map((x) => `${x.tipo}:${x.rif}`).join(',');
    const reg = dbN.prepare('SELECT frase FROM registro').all().map((x) => x.frase).join(',');
    controlla('pulizia della notte: via le note della richiesta cancellata e dell\'ordine che non c\'è più', note === `richiesta:${nuova},ordine:o-resta`, note);
    controlla('… e le voci del registro di più di 24 mesi', reg === 'recente', reg);
    dbN.prepare("INSERT INTO note (tipo, rif, testo, email) VALUES ('ordine', 'o-andato-2', 'x', 'capo@esempio.it')").run();
    await conservazione.pulisciOrdini(d1N);
    controlla('… anche la pulizia degli ordini toglie le note rimaste sole', !dbN.prepare("SELECT 1 FROM note WHERE rif = 'o-andato-2'").get());
  }

  // il CSV (S9): i telefoni con il + escono «00 39 …», senza apostrofo; le altre celle pericolose restano protette
  {
    const base = await import(pathToFileURL(join(RADICE, 'worker/gestione/base.mjs')));
    const righe = base.csv([['Nome', 'Telefono', 'Messaggio'], ['+Mario', '+39 333 111 2222', '+10%'], ['=SOMMA(A1)', '=1+1', '@negozio'], ['Anna', '333 1112222', '-']]).slice(1).split('\r\n');
    controlla('CSV: «+39 333 …» nella colonna Telefono diventa «00 39 333 …», senza apostrofo', righe[1].split(';')[1] === '00 39 333 111 2222', righe[1]);
    controlla('… un telefono che non è un telefono resta protetto, come le altre celle', righe[2] === "'=SOMMA(A1);'=1+1;'@negozio" && righe[1].startsWith("'+Mario;") && righe[1].endsWith(";'+10%") && righe[3] === "Anna;333 1112222;'-", righe.join(' | '));
  }
}

console.log('Testi nuovi da far vedere al proprietario');
{
  // le frasi nostre del 2026-11-29 nella pagina di prova hanno accanto la loro nota (una voce che comincia per «_», con
  // il nome della frase o che la cita fra «»): finché il proprietario non le ha viste. Quando le approva, via la nota e
  // via da qui
  const P = JSON.parse(readFileSync(join(RADICE, 'contenuti/it/configuratore.json'), 'utf8')).scheda.pagamento.prova;
  for (const chiave of ['non_partito', 'in_corso', 'riprova', 'whatsapp']) {
    const note = Object.entries(P).filter(([k, v]) => k.startsWith('_') && typeof v === 'string' && (k === `_${chiave}` || v.includes(`«${chiave}»`)));
    controlla(`configuratore.json, pagamento.prova.${chiave}: c'è la frase, con la nota «da far vedere al proprietario»`, typeof P[chiave] === 'string' && note.some(([, v]) => /da far vedere al proprietario/i.test(v)), note.map(([k]) => k).join() || 'nessuna nota');
  }
}

rmSync(cartella, { recursive: true, force: true });
console.log(`\n${passati} controlli passati, ${falliti.length} falliti`);
if (falliti.length) { console.log(falliti.map((x) => ' - ' + x).join('\n')); process.exit(1); }
