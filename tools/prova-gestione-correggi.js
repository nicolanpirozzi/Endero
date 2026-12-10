// Prova «correggere e cancellare» del backoffice (proprietario, 2026-12-09: «Tutto quello che è presente sul sito può
// essere… aggiornato, modificato e cancellato»): ordini (cancellati in ogni stato; cliente, indirizzo e misure corretti),
// richieste (dati corretti, cancellate) e note (cambiate, tolte). Due parti:
//
//  1. il Worker in Node, su SQLite con i dati finti di tools/banco/ordini.sql e Stripe finto: ogni regola, ogni stato,
//     il JSON dell'ordine che resta com'era byte per byte, il registro senza dati del cliente; due schede aperte sulla
//     stessa cosa (la seconda non sovrascrive: 409), la cancellazione con lo stato che diceva la conferma, la pagina di
//     Stripe appena pagata, l'email corretta prima del pagamento che vale anche dopo, le scelte di prima dei rivenditori
//     (verifica del 2026-12-09);
//  2. il browser sul banco, computer 1366×800 e iPhone 14, con gesti veri (clic, e sul telefono il dito alle coordinate):
//     «Modifica», gli errori sotto le caselle, «Cancella l'ordine» e «Cancella la richiesta», «Cambia» e «Togli» delle
//     note, il numero d'ordine che non torna (cancellato l'ultimo, il nuovo prende quello dopo); due browser sullo stesso
//     ordine, la conferma rifatta quando l'ordine è cambiato, la tastiera del CAP che segue il Paese, «Marchio».
//
//   BANCO=/tmp/endero-banco-x node tools/gestione-banco.mjs 8811 --nuovo         (in un altro terminale)
//   BANCO=/tmp/endero-banco-x node tools/prova-gestione-correggi.js [indirizzo]   (di partenza http://127.0.0.1:8811)
//
// Il banco va rifatto da capo (--nuovo) a ogni giro: la prova cancella ordini e richieste. Senza banco (--solo-node)
// gira solo la prima parte.
const { chromium, devices } = require('playwright');
const { readFileSync, existsSync, mkdtempSync, rmSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { pathToFileURL } = require('node:url');

const argomenti = process.argv.slice(2);
const SOLO_NODE = argomenti.includes('--solo-node');
const BASE = (argomenti.find((a) => /^https?:/.test(a)) || 'http://127.0.0.1:8811').replace(/\/$/, '');
const CARTELLA = process.env.BANCO || join(tmpdir(), 'endero-banco');
const RADICE = join(__dirname, '..');
const EMAIL = 'prova@esempio.it';
let passati = 0, falliti = 0;
function controlla(nome, ok, dettaglio = '') {
  if (ok) { passati++; console.log(`  ok  ${nome}`); } else { falliti++; console.log(`  NO  ${nome}${dettaglio ? `\n      ${dettaglio}` : ''}`); }
}
const attendi = (ms) => new Promise((f) => setTimeout(f, ms));

// la tabella delle taglie: inventata, come quella del banco (tools/banco/fai-ordini.mjs)
const TAGLIE = [38, 39, 40, 41, 42, 43, 44, 45];
const cresce = (da, passo) => TAGLIE.map((_, i) => Math.round((da + passo * i) * 10) / 10);
const TABELLA = { taglie: TAGLIE, regole: { verifica: 4 }, misure: {
  spalla: cresce(44, 1), spallina: cresce(15, 0.5), torace: cresce(100, 4), pancia: cresce(90, 4), bacino: cresce(96, 4),
  lunghezza_manica: cresce(64, 1), braccio: cresce(34, 1.5), avambraccio: cresce(28, 1), lunghezza_davanti: cresce(66, 1), lunghezza_dietro: cresce(76, 1.5) } };

// ---------------------------------------------------------------- il Worker in Node, su SQLite

const istruzioni = (file) => readFileSync(join(RADICE, file), 'utf8').split(/;\n/).map((x) => x.replace(/^--.*$/gm, '').trim()).filter(Boolean);
async function costruisci(codice) {
  const { build } = require('esbuild');
  const cartella = mkdtempSync(join(tmpdir(), 'endero-correggi-'));
  try {
    await build({ stdin: { contents: codice, resolveDir: RADICE, sourcefile: 'ingresso.mjs' }, bundle: true, format: 'esm', platform: 'neutral', outfile: join(cartella, 'm.mjs'), logLevel: 'silent', mainFields: ['module', 'main'] });
    return await import(pathToFileURL(join(cartella, 'm.mjs')));
  } finally { rmSync(cartella, { recursive: true, force: true }); }
}
/** Un database come D1, su SQLite in memoria; batch() è una transazione, come in D1. */
function d1(db) {
  const passo = (sql) => {
    let v = [];
    const p = {
      bind: (...x) => { v = x; return p; },
      run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...v).changes) } }),
      first: async () => db.prepare(sql).get(...v) ?? null,
      all: async () => ({ results: db.prepare(sql).all(...v) }),
      subito: () => ({ results: db.prepare(sql).all(...v) }),
    };
    return p;
  };
  return {
    prepare: passo,
    batch: async (lista) => {
      db.exec('BEGIN');
      try { const out = lista.map((s) => s.subito()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
}

async function parteNode() {
  console.log('\nil Worker in Node (SQLite, Stripe finto)');
  const { DatabaseSync } = require('node:sqlite');
  const m = await costruisci([
    "export { api as ordini, avanzaOrdine } from './worker/gestione/ordini.mjs';",
    "export { api as richieste } from './worker/gestione/richieste.mjs';",
    "export { api as registro } from './worker/gestione/registro.mjs';",
    "export { registra } from './worker/gestione/base.mjs';",
    "export { correggiOrdine, cancellaOrdine, EMAIL_IN_CORSO, CAMBIATO, CAMBIATO_STATO, APPENA_PAGATO, PAGINA_VECCHIA } from './worker/gestione/ordini-cambia.mjs';",
    "export { NOTA_CAMBIATA } from './worker/gestione/note.mjs';",
    "export { stripe as webhook, comeEmail } from './worker/ordine.mjs';",
    "export { emailDelCliente } from './worker/email.mjs';",
    "export { chiaveTelefono } from './worker/conservazione.mjs';",
    "export { chiaveCliente } from './worker/codici.mjs';",
  ].join('\n'));
  const db = new DatabaseSync(':memory:');
  for (const f of ['db/schema.sql', 'db/gestione.sql', 'db/gestione-ordini.sql', 'db/gestione-spedizione.sql']) db.exec(readFileSync(join(RADICE, f), 'utf8'));
  for (const f of ['tools/banco/ordini.sql', 'tools/banco/spedizione.sql']) for (const st of istruzioni(f)) db.exec(st);
  db.prepare("INSERT INTO gestori (email, nome) VALUES (?, 'Prova'), ('secondo@esempio.it', 'Seconda persona')").run(EMAIL);

  // Stripe finto: chiudere la pagina riesce, non riesce, la trova già scaduta o già pagata dal cliente ('pagata': Stripe
  // non chiude una pagina completata)
  const stripe = [];
  let esitoStripe = 'chiusa';
  const fetchVero = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (!u.startsWith('https://stripe.finto/')) throw new Error(`niente rete nelle prove: ${u}`);
    stripe.push(`${init.method || 'GET'} ${u.replace('https://stripe.finto', '')}`);
    const risposta = (x, stato = 200) => new Response(JSON.stringify(x), { status: stato, headers: { 'Content-Type': 'application/json' } });
    if (/\/expire$/.test(u)) return esitoStripe === 'chiusa' ? risposta({ status: 'expired' }) : risposta({ error: { message: 'non si chiude' } }, 400);
    return risposta({ status: esitoStripe === 'scaduta' ? 'expired' : esitoStripe === 'pagata' ? 'complete' : 'open' });
  };
  // l'archivio riservato con la tabella delle taglie (si toglie per provare «Taglia non ricalcolata»)
  const riservato = { get: async (k) => (k === 'riservato/taglie' ? JSON.stringify(TABELLA) : null) };
  const env = { DB: d1(db), SITO_DI_PROVA: '1', STRIPE_SECRET_KEY: 'sk_test_finta', STRIPE_API: 'https://stripe.finto', RISERVATO: riservato };
  const voci = [];
  const api = async (sezione, metodo, percorso, corpo, ambiente = env) => {
    const url = new URL(`http://x/gestione/api/${sezione}/${percorso}`);
    const r = { env: ambiente, metodo, parti: url.pathname.split('/').slice(4).filter(Boolean), url,
      request: new Request(url, { method: metodo, body: corpo === undefined ? undefined : JSON.stringify(corpo) }),
      gestore: { email: EMAIL, nome: 'Prova' }, registra: async (v) => { voci.push(v); await m.registra(ambiente, EMAIL, v); }, tocca: async () => {} };
    try {
      const risposta = await m[sezione](r);
      return { stato: risposta.status, x: await risposta.json().catch(() => ({})) };
    } catch (e) { return { stato: 0, x: { eccezione: String(e.stack || e.message) } }; }
  };
  const riga = (numero) => db.prepare('SELECT * FROM ordini WHERE numero = ?').get(numero);
  const perId = (id) => db.prepare('SELECT * FROM ordini WHERE id = ?').get(id);
  // come le manda la pagina (src/gestione/sezioni/ordini.js): una correzione con i valori che la finestra mostrava
  // (`prima`), «Cancella l'ordine» con lo stato e l'avanzamento che diceva la conferma
  const valoriOra = async (chiave) => (await api('ordini', 'GET', chiave)).x.ordine?.modifica?.valori || {};
  const correggi = async (id, corpo, ambiente = env) => {
    const v = await valoriOra(id);
    return api('ordini', 'PATCH', `${id}/dati`, { ...corpo, prima: Object.fromEntries(Object.keys(corpo).map((k) => [k, v[k]])) }, ambiente);
  };
  const statoVisto = (o) => (o ? `?${new URLSearchParams({ stato: o.stato, avanzamento: o.avanzamento })}` : '');
  const cancella = async (chiave, ambiente = env) => api('ordini', 'DELETE', `${chiave}${statoVisto((await api('ordini', 'GET', chiave)).x.ordine)}`, undefined, ambiente);
  // le richieste: i valori della scheda con i cambi, e quelli di prima
  const valoriRichiesta = async (id) => (await api('richieste', 'GET', String(id))).x.richiesta?.modifica?.valori || {};
  const correggiR = async (id, cambi) => { const v = await valoriRichiesta(id); return api('richieste', 'PATCH', `${id}/dati`, { ...v, ...cambi, prima: v }); };
  const errori = console.error;
  console.error = () => {};
  try {
    // ------------------------------------------------ la scheda: i moduli «Modifica» e le frasi della conferma
    let r = await api('ordini', 'GET', 'E-2026-000019');
    const mo = r.x.ordine?.modifica;
    controlla('scheda: i tre moduli (cliente, indirizzo, misure) con i valori di adesso', mo && mo.campi.cliente.length === 3 && mo.campi.misure.length === 12 && mo.valori.cliente.email === 'giulia.ferri@esempio.it'
      && mo.valori.indirizzo?.cap === '80100' && mo.valori.misure.spallina === '16,5' && mo.paesi.length === 1 && mo.paesi[0].valore === 'IT', JSON.stringify(mo?.valori));
    controlla('scheda: il codice usato (torna libero cancellando)', r.x.ordine?.codiceUsato === true && r.x.ordine?.codice === 'BENVENUTO10');
    r = await api('ordini', 'GET', 'E-2026-000016');
    controlla('scheda di un ordine nell\'Unione Europea: Paesi solo dell\'Unione Europea, non l\'Italia', r.x.ordine?.modifica?.paesi.length > 5 && !r.x.ordine.modifica.paesi.some((p) => p.valore === 'IT') && r.x.ordine.modifica.valori.indirizzo.paese === 'DE');
    r = await api('ordini', 'GET', 'E-2026-000020');
    controlla('scheda di un ritiro: niente indirizzo da correggere', r.x.ordine?.modifica && r.x.ordine.modifica.valori.indirizzo === null && r.x.ordine.modifica.valori.misure);
    r = await api('ordini', 'GET', 'E-2026-000017');
    controlla('da pagare da 4 giorni: la pagina di Stripe è già chiusa da sé («pagabile» no)', r.x.ordine?.pagabile === false);
    db.prepare("UPDATE ordini SET creato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 hours') WHERE numero = 'E-2026-000017'").run();
    r = await api('ordini', 'GET', 'E-2026-000017');
    controlla('da pagare da un\'ora con Stripe vero: «pagabile» (la conferma dice che non potrà più pagarlo)', r.x.ordine?.pagabile === true);

    // ------------------------------------------------ il numero non torna: cancellato l'ultimo, il nuovo prende quello dopo
    const ultimo = riga('E-2026-000020');
    r = await cancella('E-2026-000020');
    controlla('cancellato l\'ultimo ordine (pagato, vero): 200 con il numero', r.stato === 200 && r.x.numero === 'E-2026-000020', JSON.stringify(r.x));
    controlla('… registro: «Ordine E-2026-000020: cancellato (pagato)», con stato e avanzamento, senza dati del cliente', voci.at(-1)?.frase === 'Ordine E-2026-000020: cancellato (pagato)'
      && voci.at(-1).prima.stato === 'pagato' && voci.at(-1).prima.avanzamento === 'nuovo' && !JSON.stringify(voci.at(-1)).includes('Esposito'), JSON.stringify(voci.at(-1)));
    // un ordine nuovo, nella forma di prima del 2026-11-28 (la camicia nei campi in cima): prende il 21, non il 20
    const o20 = JSON.parse(ultimo.ordine);
    const { camicie, ...resto } = o20;
    const vecchio = { ...camicie[0], ...resto };
    const { lastInsertRowid } = db.prepare(`INSERT INTO ordini (id, numero, stato, ordine, email, quantita, camicia_centesimi, spedizione_centesimi, totale_centesimi, taglia, sessione, pagamento, pagato, pagato_centesimi, email_pagamento, email_inviate, avanzamento, aggiornato)
      VALUES ('vecchia000000000000000000000000021', 'E-2026-000021', 'pagato', ?, ?, 1, ?, 0, ?, ?, 'cs_finto_vecchio', 'pi_finto_vecchio', '2026-11-20T10:00:00Z', ?, ?, 1, 'nuovo', '2026-11-20T10:00:05Z')`)
      .run(JSON.stringify(vecchio), ultimo.email, ultimo.camicia_centesimi, ultimo.totale_centesimi, ultimo.taglia, ultimo.totale_centesimi, ultimo.email);
    controlla(`il numero non torna: l'ordine nuovo è il n. ${lastInsertRowid} (dopo il 20 cancellato)`, Number(lastInsertRowid) === 21);

    // ------------------------------------------------ correggere: un ordine nella forma di prima, byte per byte
    r = await api('ordini', 'GET', 'E-2026-000021');
    controlla('ordine nella forma di prima: la scheda si apre con le misure da correggere', r.stato === 200 && r.x.ordine?.modifica?.valori.misure?.torace === String(o20.misure.torace).replace('.', ','));
    const id21 = riga('E-2026-000021').id;
    r = await correggi(id21, { misure: { ...r.x.ordine.modifica.valori.misure, torace: '57,5' } });
    const dopo21 = riga('E-2026-000021');
    controlla('misure corrette nella forma di prima: il JSON è quello di prima con il solo torace cambiato, byte per byte', r.stato === 200 && r.x.taglia === 'ricalcolata'
      && dopo21.ordine === JSON.stringify({ ...vecchio, misure: { ...vecchio.misure, torace: 57.5 } }), JSON.stringify(r.x).slice(0, 300));
    controlla('… la taglia rifatta con la tabella, la colonna «aggiornato» non toccata', dopo21.taglia !== ultimo.taglia && JSON.parse(dopo21.taglia).riga && dopo21.aggiornato === '2026-11-20T10:00:05Z', dopo21.taglia);
    controlla('… registro: «misure corrette: torace; taglia ricalcolata», senza numeri', voci.at(-1)?.frase === 'Ordine E-2026-000021: misure corrette: torace; taglia ricalcolata' && !/57/.test(JSON.stringify(voci.at(-1))), JSON.stringify(voci.at(-1)));

    // ------------------------------------------------ correggere il cliente
    const id19 = riga('E-2026-000019').id;
    const json19 = riga('E-2026-000019').ordine;
    r = await correggi(id19, { cliente: { nome: '', telefono: '12', email: 'non-una-email' } });
    controlla('cliente sbagliato: 422 con un errore per casella (nome, telefono, email)', r.stato === 422 && r.x.errori?.nome && r.x.errori?.telefono && r.x.errori?.email && r.x.campo === 'nome', JSON.stringify(r.x));
    controlla('… e niente è cambiato', riga('E-2026-000019').ordine === json19);
    r = await correggi(id19, { cliente: { nome: 'Giulia Ferri', telefono: '333 000 0102', email: 'giulia.ferri@esempio.it' } });
    controlla('cliente uguale: «cambiato» no, niente nel registro', r.stato === 200 && r.x.cambiato === false && !voci.some((v) => /E-2026-000019: cliente/.test(v.frase)));
    r = await correggi(id19, { cliente: { nome: 'Giulia Ferri Bianchi', telefono: '333 000 0102', email: 'Giulia.Nuova+casa@Esempio.it' } });
    const dopo19 = riga('E-2026-000019');
    const o19 = JSON.parse(dopo19.ordine), p19 = JSON.parse(json19);
    controlla('cliente corretto: nel JSON cambia solo il cliente (il resto byte per byte)', r.stato === 200 && o19.cliente.nome === 'Giulia Ferri Bianchi' && o19.cliente.telefono === '333 000 0102'
      && Object.keys(p19).every((k) => k === 'cliente' || JSON.stringify(p19[k]) === JSON.stringify(o19[k])) && JSON.stringify(Object.keys(p19)) === JSON.stringify(Object.keys(o19)), JSON.stringify(r.x).slice(0, 200));
    controlla(`… colonne: email, email per pagare, chiave per i codici («${dopo19.chiave_email}»)`, dopo19.email === 'Giulia.Nuova+casa@Esempio.it' && dopo19.email_pagamento === 'Giulia.Nuova+casa@Esempio.it' && dopo19.chiave_email === m.chiaveCliente('Giulia.Nuova+casa@Esempio.it') && dopo19.chiave_email === 'giulia.nuova@esempio.it');
    controlla('… la scheda risponde già corretta', r.x.ordine?.cliente?.nome === 'Giulia Ferri Bianchi' && r.x.ordine?.cliente?.email === 'Giulia.Nuova+casa@Esempio.it');
    controlla('… registro: «cliente corretto (nome, email)», senza valori', voci.at(-1)?.frase === 'Ordine E-2026-000019: cliente corretto (nome, email)' && !/Giulia|Esempio|esempio/.test(JSON.stringify(voci.at(-1))), JSON.stringify(voci.at(-1)));
    // un ordine di prova: l'email per pagare non c'è e resta vuota
    const id10 = riga('E-2026-000010').id;
    r = await correggi(id10, { cliente: { nome: 'Prova Due', telefono: '333 000 0111', email: 'prova.nuova@esempio.it' } });
    controlla('ordine di prova senza email per pagare: resta vuota', r.stato === 200 && riga('E-2026-000010').email_pagamento === '' && riga('E-2026-000010').email === 'prova.nuova@esempio.it');

    // ------------------------------------------------ correggere l'indirizzo
    const ind19 = r.x && (await api('ordini', 'GET', 'E-2026-000019')).x.ordine.modifica.valori.indirizzo;
    r = await correggi(id19, { indirizzo: { ...ind19, cap: 'abc', citta: '' } });
    controlla('indirizzo sbagliato: 422, errori sotto CAP e città', r.stato === 422 && r.x.errori?.cap && r.x.errori?.citta, JSON.stringify(r.x));
    r = await correggi(id19, { indirizzo: { ...ind19, paese: 'DE' } });
    controlla('spedizione pagata per l\'Italia: il Paese non cambia (422 sotto «Paese»)', r.stato === 422 && /Italia/.test(r.x.errori?.paese || ''), JSON.stringify(r.x));
    const prima19 = riga('E-2026-000019').ordine;
    r = await correggi(id19, { indirizzo: { ...ind19, indirizzo: 'Via Corretta 1', cap: '80078', citta: 'Pozzuoli', provincia: 'na' } });
    const s19 = JSON.parse(riga('E-2026-000019').ordine);
    controlla('indirizzo corretto: via, CAP, città; provincia in maiuscolo; il modo di spedire resta quello pagato', r.stato === 200 && s19.spedizione.indirizzo.indirizzo === 'Via Corretta 1' && s19.spedizione.indirizzo.cap === '80078'
      && s19.spedizione.indirizzo.provincia === 'NA' && s19.spedizione.modo === JSON.parse(prima19).spedizione.modo && JSON.stringify(s19.conti) === JSON.stringify(JSON.parse(prima19).conti), JSON.stringify(s19.spedizione));
    controlla('… registro: «indirizzo corretto (via, CAP, città)», senza valori', /^Ordine E-2026-000019: indirizzo corretto \(via, CAP, città\)$/.test(voci.at(-1)?.frase) && !/Corretta|Pozzuoli|80078/.test(JSON.stringify(voci.at(-1))), voci.at(-1)?.frase);
    const id16 = riga('E-2026-000016').id;
    const ind16 = (await api('ordini', 'GET', 'E-2026-000016')).x.ordine.modifica.valori.indirizzo;
    r = await correggi(id16, { indirizzo: { ...ind16, paese: 'IT', cap: '80100', citta: 'Napoli', provincia: 'NA' } });
    controlla('spedizione pagata per l\'Unione Europea: l\'Italia no (422 sotto «Paese»)', r.stato === 422 && /Unione Europea/.test(r.x.errori?.paese || ''), JSON.stringify(r.x));
    r = await correggi(id16, { indirizzo: { ...ind16, paese: 'FR', cap: '75001', citta: 'Paris' } });
    controlla('dentro l\'Unione Europea il Paese cambia (Germania → Francia)', r.stato === 200 && JSON.parse(riga('E-2026-000016').ordine).spedizione.indirizzo.paese === 'FR' && /Paese/.test(voci.at(-1)?.frase), JSON.stringify(r.x).slice(0, 200));
    const id15 = riga('E-2026-000015').id;
    r = await correggi(id15, { indirizzo: { destinatario: 'X', indirizzo: 'Via X 1', cap: '80100', citta: 'Napoli', provincia: 'NA', paese: 'IT' } });
    controlla('un ritiro in laboratorio: niente indirizzo da correggere (422)', r.stato === 422 && /ritira/.test(r.x.errore || ''));

    // ------------------------------------------------ correggere le misure, senza tabella delle taglie
    const misure15 = (await api('ordini', 'GET', 'E-2026-000015')).x.ordine.modifica.valori.misure;
    r = await correggi(id15, { misure: { ...misure15, torace: '999', polso: 'tanto' } });
    controlla('misure sbagliate: 422 sotto torace e polso', r.stato === 422 && r.x.errori?.torace && r.x.errori?.polso, JSON.stringify(r.x));
    const senzaTabella = { ...env, RISERVATO: undefined };
    const taglia15 = riga('E-2026-000015').taglia;
    r = await correggi(id15, { misure: { ...misure15, pancia: '52,5' } }, senzaTabella);
    const t15 = JSON.parse(riga('E-2026-000015').taglia);
    controlla('senza tabella delle taglie: «non ricalcolata», la taglia di prima segnata come superata', r.stato === 200 && r.x.taglia === 'non_ricalcolata' && t15.superata === true && t15.riga === JSON.parse(taglia15).riga && r.x.ordine?.taglia?.superata === true, JSON.stringify(t15));
    controlla('… la misura scritta con la virgola salvata come numero', JSON.parse(riga('E-2026-000015').ordine).misure.pancia === 52.5);
    controlla('… registro: «misure corrette: pancia; taglia non ricalcolata»', voci.at(-1)?.frase === 'Ordine E-2026-000015: misure corrette: pancia; taglia non ricalcolata', voci.at(-1)?.frase);
    r = await correggi(id15, { misure: { ...misure15, pancia: '52,5', bacino: '55' } });
    controlla('con la tabella di nuovo: ricalcolata, e «superata» sparisce', r.x.taglia === 'ricalcolata' && !JSON.parse(riga('E-2026-000015').taglia).superata);

    // ------------------------------------------------ due schede aperte sullo stesso ordine
    const vecchia = riga('E-2026-000015');
    const misureViste = (await valoriOra('E-2026-000015')).misure;
    db.prepare('UPDATE ordini SET ordine = ? WHERE id = ?').run(JSON.stringify({ ...JSON.parse(vecchia.ordine), cliente: { ...JSON.parse(vecchia.ordine).cliente, nome: 'Cambiato da un altro' } }), vecchia.id);
    const rr = { env, metodo: 'PATCH', parti: [vecchia.id, 'dati'], url: new URL('http://x/'),
      request: new Request('http://x/', { method: 'PATCH', body: JSON.stringify({ misure: { ...misureViste, bacino: '56' }, prima: { misure: misureViste } }) }),
      gestore: { email: EMAIL }, registra: async () => {} };
    const a = await m.correggiOrdine(rr, vecchia, { scheda: async () => ({}) });
    const ax = await a.json().catch(() => ({}));
    controlla('un altro l\'ha cambiato fra la lettura e la scrittura: 409 «cambiato», niente sovrascritto', a.status === 409 && ax.cambiato === true && ax.errore === m.CAMBIATO
      && JSON.parse(riga('E-2026-000015').ordine).cliente.nome === 'Cambiato da un altro' && JSON.parse(riga('E-2026-000015').ordine).misure.bacino !== 56, JSON.stringify(ax));

    // ------------------------------------------------ due schede aperte: la seconda salva con i valori di quando si è aperta
    // (verifica del 2026-12-09: rimetteva in silenzio i valori vecchi nelle caselle che non aveva toccato)
    const id11 = riga('E-2026-000011').id;
    const visti11 = await valoriOra('E-2026-000011');        // la scheda B, aperta per prima
    r = await correggi(id11, { cliente: { ...visti11.cliente, nome: 'Nome dalla scheda A' } });
    controlla('due schede, la A corregge il nome: salvato', r.stato === 200 && JSON.parse(riga('E-2026-000011').ordine).cliente.nome === 'Nome dalla scheda A');
    let json11 = riga('E-2026-000011').ordine;
    r = await api('ordini', 'PATCH', `${id11}/dati`, { cliente: { ...visti11.cliente, telefono: '+49 160 0000 0999' }, prima: { cliente: visti11.cliente } });
    controlla(`… la B, aperta prima, corregge il telefono: 409 «${r.x.errore}», il nome della A resta, il telefono non cambia`, r.stato === 409 && r.x.cambiato === true && r.x.errore === m.CAMBIATO && riga('E-2026-000011').ordine === json11, JSON.stringify(r.x));
    r = await api('ordini', 'PATCH', `${id11}/dati`, { misure: { ...visti11.misure, torace: '58' }, prima: { misure: visti11.misure } });
    controlla('… la B corregge le misure, che la A non ha toccato: salvate, e il nome della A resta', r.stato === 200 && JSON.parse(riga('E-2026-000011').ordine).misure.torace === 58
      && JSON.parse(riga('E-2026-000011').ordine).cliente.nome === 'Nome dalla scheda A', JSON.stringify(r.x).slice(0, 200));
    r = await correggi(id11, { indirizzo: { ...visti11.indirizzo, indirizzo: 'Musterweg 30' } });
    json11 = riga('E-2026-000011').ordine;
    r = await api('ordini', 'PATCH', `${id11}/dati`, { indirizzo: { ...visti11.indirizzo, cap: '80333' }, prima: { indirizzo: visti11.indirizzo } });
    controlla('… indirizzo corretto dalla A, poi il CAP dalla B aperta prima: 409, la via della A resta', r.stato === 409 && r.x.cambiato === true && riga('E-2026-000011').ordine === json11
      && JSON.parse(json11).spedizione.indirizzo.indirizzo === 'Musterweg 30', JSON.stringify(r.x));
    r = await api('ordini', 'PATCH', `${id11}/dati`, { misure: { ...visti11.misure, pancia: '50' }, prima: { misure: visti11.misure } });
    controlla('… misure dalla B con quelle di prima (torace già cambiato): 409, il torace resta 58', r.stato === 409 && r.x.cambiato === true && riga('E-2026-000011').ordine === json11);
    r = await api('ordini', 'PATCH', `${id11}/dati`, { cliente: { ...visti11.cliente, nome: 'Senza prima' } });
    controlla('correzione senza i valori di prima (una pagina aperta prima di queste regole): 409 «da aggiornare», niente salvato', r.stato === 409 && r.x.errore === m.PAGINA_VECCHIA && riga('E-2026-000011').ordine === json11, JSON.stringify(r.x));
    r = await api('ordini', 'GET', 'E-2026-000016');
    const tastiere = Object.fromEntries((r.x.ordine?.modifica?.paesi || []).map((p) => [p.valore, p.tastiera]));
    controlla(`i Paesi con la tastiera del loro CAP (NL ${tastiere.NL}, IE ${tastiere.IE}, MT ${tastiere.MT}, DE ${tastiere.DE}, FR ${tastiere.FR})`,
      ['NL', 'IE', 'MT', 'LV', 'LT'].every((p) => tastiere[p] === 'text') && ['DE', 'FR', 'AT', 'ES'].every((p) => tastiere[p] === 'numeric'), JSON.stringify(tastiere));

    // ------------------------------------------------ stato e spedizione da due schede (riprova del 2026-12-09: vinceva
    // l'ultima che salvava, e il numero di spedizione dell'altra si perdeva senza avviso)
    {
      const vistoB = (await api('ordini', 'GET', 'E-2026-000011')).x.ordine;      // la scheda B, aperta per prima
      const prB = { avanzamento: vistoB.avanzamento, tracciamento: vistoB.tracciamento, corriere: vistoB.corriere };
      r = await api('ordini', 'PATCH', id11, { avanzamento: 'lavorazione', prima: prB });   // la A
      controlla('stato da due schede: la A lo segna «In lavorazione»', r.stato === 200 && riga('E-2026-000011').avanzamento === 'lavorazione', JSON.stringify(r.x).slice(0, 200));
      const vistoA = (await api('ordini', 'GET', 'E-2026-000011')).x.ordine;
      r = await api('ordini', 'PATCH', id11, { corriere: 'GLS', tracciamento: 'NUMERO-DELLA-A', prima: { avanzamento: vistoA.avanzamento, tracciamento: vistoA.tracciamento, corriere: vistoA.corriere } });
      controlla('… poi scrive corriere e numero: salvati', r.stato === 200 && riga('E-2026-000011').tracciamento === 'NUMERO-DELLA-A' && riga('E-2026-000011').corriere === 'GLS', JSON.stringify(r.x).slice(0, 200));
      r = await api('ordini', 'PATCH', id11, { corriere: 'BRT', tracciamento: 'NUMERO-DELLA-B', prima: prB });
      controlla(`… la B, aperta prima, scrive un altro numero: 409 «${r.x.errore}», resta quello della A`, r.stato === 409 && r.x.cambiato === true && r.x.errore === m.CAMBIATO
        && riga('E-2026-000011').tracciamento === 'NUMERO-DELLA-A' && riga('E-2026-000011').corriere === 'GLS', JSON.stringify(r.x));
      r = await api('ordini', 'PATCH', id11, { avanzamento: 'nuovo', prima: prB });
      controlla('… la B lo rimette «Nuovo»: 409, resta «In lavorazione»', r.stato === 409 && riga('E-2026-000011').avanzamento === 'lavorazione', JSON.stringify(r.x));
      // cambiato fra la lettura e la scrittura: la scrittura stessa non passa
      const letta = riga('E-2026-000011');
      db.prepare("UPDATE ordini SET tracciamento = 'CAMBIATO-NEL-MEZZO' WHERE numero = 'E-2026-000011'").run();
      const rr2 = { env, metodo: 'PATCH', parti: [letta.id], url: new URL('http://x/'), gestore: { email: EMAIL }, registra: async () => {}, tocca: async () => {},
        request: new Request('http://x/', { method: 'PATCH', body: JSON.stringify({ avanzamento: 'consegnato', prima: { avanzamento: 'lavorazione', tracciamento: 'NUMERO-DELLA-A', corriere: 'GLS' } }) }) };
      const nel = await m.avanzaOrdine(rr2, letta);
      controlla('… e se cambia fra la lettura e la scrittura: 409, niente sovrascritto', nel.status === 409 && riga('E-2026-000011').tracciamento === 'CAMBIATO-NEL-MEZZO' && riga('E-2026-000011').avanzamento === 'lavorazione');
      db.prepare("UPDATE ordini SET tracciamento = '', corriere = '', avanzamento = 'nuovo' WHERE numero = 'E-2026-000011'").run();
    }

    // ------------------------------------------------ cancellare con la conferma di prima: lo stato che diceva
    // (verifica del 2026-12-09: un ordine diventato pagato si cancellava con la conferma di uno «da pagare»)
    r = await api('ordini', 'DELETE', 'E-2026-000011');
    controlla('cancellare senza lo stato visto (una pagina di prima): 409 «da aggiornare», niente cancellato', r.stato === 409 && r.x.errore === m.PAGINA_VECCHIA && riga('E-2026-000011'), JSON.stringify(r.x));
    db.prepare("UPDATE ordini SET avanzamento = 'lavorazione' WHERE numero = 'E-2026-000011'").run();
    const visto11 = (await api('ordini', 'GET', 'E-2026-000011')).x.ordine;      // la conferma dice «in lavorazione»
    db.prepare("UPDATE ordini SET avanzamento = 'spedito', tracciamento = 'JD0000000000000110' WHERE numero = 'E-2026-000011'").run();   // un'altra scheda lo spedisce
    r = await api('ordini', 'DELETE', `E-2026-000011${statoVisto(visto11)}`);
    controlla(`in lavorazione nella conferma, spedito adesso: 409 «${r.x.errore}» con lo stato di adesso, niente cancellato`, r.stato === 409 && r.x.cambiato === true && r.x.errore === m.CAMBIATO_STATO
      && r.x.stato === 'pagato' && r.x.avanzamento === 'spedito' && riga('E-2026-000011'), JSON.stringify(r.x));
    // lo stato cambia fra la lettura e la cancellazione: la DELETE stessa non passa
    const letta11 = riga('E-2026-000011');
    db.prepare("UPDATE ordini SET avanzamento = 'consegnato' WHERE numero = 'E-2026-000011'").run();
    const rs = await m.cancellaOrdine({ env, metodo: 'DELETE', url: new URL(`http://x/${statoVisto({ stato: 'pagato', avanzamento: 'spedito' })}`), registra: async () => {} }, letta11);
    const rsx = await rs.json().catch(() => ({}));
    controlla('… anche se cambia fra la lettura e la cancellazione (409 «cambiato», niente cancellato)', rs.status === 409 && rsx.cambiato === true && rsx.avanzamento === 'consegnato' && riga('E-2026-000011'), JSON.stringify(rsx));
    r = await cancella('E-2026-000011');
    controlla('… con lo stato di adesso (la conferma rifatta): cancellato', r.stato === 200 && !riga('E-2026-000011') && voci.at(-1)?.frase === 'Ordine E-2026-000011: cancellato (pagato)', JSON.stringify(r.x));

    // ------------------------------------------------ cancellare: le email in partenza
    const id6 = riga('E-2026-000006').id;
    db.prepare("INSERT INTO note (tipo, rif, testo, email) VALUES ('ordine', ?, 'Nota da tenere', ?)").run(id6, EMAIL);
    db.prepare("INSERT INTO miniature (ordine, n, immagine) VALUES (?, 0, 'aGVsbG8=')").run(id6);
    db.prepare("UPDATE ordini SET email_inviate = 2, aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?").run(id6);
    r = await cancella(id6);
    controlla('le email stanno partendo: 409 «riprova fra un minuto», l\'ordine e le sue note restano', r.stato === 409 && r.x.errore === m.EMAIL_IN_CORSO && riga('E-2026-000006')
      && db.prepare("SELECT COUNT(*) AS c FROM note WHERE rif = ?").get(id6).c === 1 && db.prepare('SELECT COUNT(*) AS c FROM miniature WHERE ordine = ?').get(id6).c === 1, JSON.stringify(r.x));
    // la presa delle email arriva fra la lettura e la cancellazione: il DELETE non passa, niente si tocca
    db.prepare("UPDATE ordini SET email_inviate = 1 WHERE id = ?").run(id6);
    const senzaPresa = riga('E-2026-000006');
    db.prepare("UPDATE ordini SET email_inviate = 2, aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?").run(id6);
    const rc = await m.cancellaOrdine({ env, metodo: 'DELETE', url: new URL(`http://x/${statoVisto({ stato: senzaPresa.stato, avanzamento: senzaPresa.avanzamento || 'nuovo' })}`), registra: async () => {} }, senzaPresa);
    controlla('… anche se la presa arriva fra la lettura e la cancellazione (409, niente cancellato)', rc.status === 409 && riga('E-2026-000006') && db.prepare("SELECT COUNT(*) AS c FROM note WHERE rif = ?").get(id6).c === 1);
    db.prepare("UPDATE ordini SET aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-10 minutes') WHERE id = ?").run(id6);
    r = await cancella(id6);
    controlla('presa scaduta (10 minuti): cancellato con note e miniature', r.stato === 200 && !riga('E-2026-000006') && db.prepare("SELECT COUNT(*) AS c FROM note WHERE rif = ?").get(id6).c === 0
      && db.prepare('SELECT COUNT(*) AS c FROM miniature WHERE ordine = ?').get(id6).c === 0);

    // ------------------------------------------------ cancellare: il numero di spedizione esce dal registro
    const r13 = riga('E-2026-000013');
    const metti = (rif, frase, prima, dopo) => Number(db.prepare('INSERT INTO registro (email, cosa, rif, frase, prima, dopo) VALUES (?, ?, ?, ?, ?, ?)').run(EMAIL, 'ordine', rif, frase, prima, dopo).lastInsertRowid);
    const v1 = metti('E-2026-000013', 'Ordine E-2026-000013: In lavorazione → Spedito, spedizione BRT 0123456789012', '{"avanzamento":"lavorazione","corriere":"","tracciamento":""}', '{"avanzamento":"spedito","corriere":"BRT","tracciamento":"0123456789012"}');
    const v2 = metti('E-2026-000013', 'Ordine E-2026-000013: numero di spedizione corretto (0123456789012) mandato al cliente', null, null);
    const v3 = metti('E-2026-000013', 'Ordine E-2026-000013: Spedito → Consegnato', '{"avanzamento":"spedito"}', '{"avanzamento":"consegnato"}');
    const v4 = metti('E-2026-000011', 'Ordine E-2026-000011: Nuovo → Spedito, spedizione DHL JD0000000000000110', '{"avanzamento":"nuovo","tracciamento":""}', '{"avanzamento":"spedito","tracciamento":"JD0000000000000110"}');
    const voce = (id) => db.prepare('SELECT frase, prima, dopo FROM registro WHERE id = ?').get(id);
    const v3prima = voce(v3), v4prima = voce(v4);
    db.prepare("INSERT INTO miniature (ordine, n, immagine) VALUES (?, 0, 'aGVsbG8='), (?, 1, 'aGVsbG8=')").run(r13.id, r13.id);
    db.prepare("INSERT INTO note (tipo, rif, testo, email) VALUES ('ordine', ?, 'Nota sul tredici', ?)").run(r13.id, EMAIL);
    r = await cancella('E-2026-000013');
    controlla('pagato, spedito, con note e miniature: cancellato tutto insieme', r.stato === 200 && !riga('E-2026-000013') && db.prepare('SELECT COUNT(*) AS c FROM miniature WHERE ordine = ?').get(r13.id).c === 0
      && db.prepare('SELECT COUNT(*) AS c FROM note WHERE rif = ?').get(r13.id).c === 0, JSON.stringify(r.x));
    controlla(`registro di prima: «${voce(v1).frase}»`, voce(v1).frase === 'Ordine E-2026-000013: In lavorazione → Spedito, numero di spedizione cambiato' && !JSON.stringify(voce(v1)).includes('0123456789012')
      && JSON.parse(voce(v1).dopo).numero_spedizione === 'cambiato' && JSON.parse(voce(v1).dopo).corriere === 'BRT', JSON.stringify(voce(v1)));
    controlla(`registro di prima: «${voce(v2).frase}»`, voce(v2).frase === 'Ordine E-2026-000013: numero di spedizione corretto mandato al cliente');
    controlla('registro: le voci senza numero e quelle di un altro ordine restano com\'erano', JSON.stringify(voce(v3)) === JSON.stringify(v3prima) && JSON.stringify(voce(v4)) === JSON.stringify(v4prima));
    const letta = (await api('registro', 'GET', String(v1))).x.voce;
    controlla(`registro, la voce aperta: ${(letta?.righe || []).map((x) => `${x.etichetta}: ${x.prima === null ? '' : `${x.prima || '—'} → `}${x.dopo}`).join(' · ')}`,
      letta?.righe?.some((x) => x.etichetta === 'Numero di spedizione' && x.prima === null && x.dopo === 'cambiato') && !JSON.stringify(letta).includes('0123456789012'), JSON.stringify(letta));

    // ------------------------------------------------ cancellare un ordine da pagare: prima si chiude la pagina di Stripe
    esitoStripe = 'aperta';
    r = await cancella('E-2026-000017');
    controlla('da pagare, Stripe aperta che non si chiude: 409, l\'ordine resta', r.stato === 409 && /ancora aperta/.test(r.x.errore) && riga('E-2026-000017') && stripe.includes('POST /v1/checkout/sessions/cs_finto_banco17/expire'), JSON.stringify([r.x, stripe]));
    esitoStripe = 'scaduta';
    r = await cancella('E-2026-000017');
    controlla('… Stripe la dice già scaduta: cancellato', r.stato === 200 && !riga('E-2026-000017') && voci.at(-1)?.frase === 'Ordine E-2026-000017: cancellato (da pagare)');
    const daPagare = (id, sessione, quando) => db.prepare(`INSERT INTO ordini (id, stato, ordine, email, quantita, camicia_centesimi, totale_centesimi, sessione, creato) VALUES (?, 'da_pagare', ?, 'nuovo@esempio.it', 1, 8000, 8000, ?, strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?))`)
      .run(id, JSON.stringify(vecchio), sessione, quando);
    daPagare('dapagare00000000000000000000000a', 'cs_finto_nuovo', '-2 minutes');
    esitoStripe = 'chiusa';
    const primaStripe = stripe.length;
    r = await cancella('dapagare00000000000000000000000a');
    controlla('da pagare con la pagina aperta da 2 minuti: Stripe la chiude, poi si cancella', r.stato === 200 && stripe.slice(primaStripe).join() === 'POST /v1/checkout/sessions/cs_finto_nuovo/expire');
    daPagare('dapagare00000000000000000000000b', 'cs_finto_altro', '-2 minutes');
    r = await cancella('dapagare00000000000000000000000b', { ...env, STRIPE_SECRET_KEY: '' });
    controlla('… senza la chiave di Stripe la pagina non si chiude: 409', r.stato === 409 && db.prepare("SELECT 1 FROM ordini WHERE id = 'dapagare00000000000000000000000b'").get());
    daPagare('dapagare00000000000000000000000c', '', '-30 seconds');
    r = await cancella('dapagare00000000000000000000000c');
    controlla('da pagare senza pagina, nato 30 secondi fa: 409 «sta aprendo il pagamento»', r.stato === 409 && /aprendo/.test(r.x.errore));
    db.prepare("UPDATE ordini SET creato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-10 minutes') WHERE id = 'dapagare00000000000000000000000c'").run();
    r = await cancella('dapagare00000000000000000000000c');
    controlla('… dopo 10 minuti: cancellato', r.stato === 200);
    // da pagare con il pagamento di prova (pagina nostra, «prova:…»): niente Stripe; come nell'elenco, è «da pagare»
    const primaProva = stripe.length;
    r = await cancella('E-2026-000008');
    controlla('da pagare con il pagamento di prova: cancellato senza chiamare Stripe', r.stato === 200 && stripe.length === primaProva && voci.at(-1)?.frase === 'Ordine E-2026-000008: cancellato (da pagare)', voci.at(-1)?.frase);
    r = await cancella('E-2026-000018');
    controlla('pagato di prova: «cancellato (di prova)»', r.stato === 200 && voci.at(-1)?.frase === 'Ordine E-2026-000018: cancellato (di prova)' && voci.at(-1).prima.prova === true);
    r = await cancella('E-2026-000014');
    controlla('annullato: «cancellato (annullato)»', r.stato === 200 && voci.at(-1)?.frase === 'Ordine E-2026-000014: cancellato (annullato)');
    // il codice torna libero
    const usi = () => db.prepare("SELECT COUNT(*) AS c FROM ordini WHERE codice = 'BENVENUTO10' AND stato <> 'annullato'").get().c;
    const primaUsi = usi();
    r = await cancella(id19);
    controlla(`con un codice: cancellato, il codice ha un uso in meno (${primaUsi} → ${usi()}), nel registro il codice`, r.stato === 200 && usi() === primaUsi - 1 && voci.at(-1)?.prima?.codice === 'BENVENUTO10');
    r = await cancella(id19);
    controlla('cancellato due volte: 404', r.stato === 404);
    r = await api('ordini', 'GET', 'E-2026-000019');
    controlla('la scheda di un ordine cancellato: 404', r.stato === 404);

    // ------------------------------------------------ il cliente paga mentre si cancella; l'email corretta prima del pagamento
    // (verifica del 2026-12-09: «riprova fra qualche minuto» portava a cancellare un ordine appena pagato; e dopo il
    // pagamento conferma e «Spedito» partivano all'email con cui si era aperta la pagina di Stripe, non a quella corretta)
    const { createHmac } = require('node:crypto');
    const paga = async (id, sessione, email) => {
      const evento = JSON.stringify({ type: 'checkout.session.completed', livemode: false, data: { object: { id: sessione, payment_status: 'paid', client_reference_id: id,
        amount_total: 8000, payment_intent: `pi_${sessione}`, customer_details: { email } } } });
      const t = Math.floor(Date.now() / 1000);
      const firma = createHmac('sha256', 'whsec_prova').update(`${t}.${evento}`).digest('hex');
      const attese = [];
      // (senza la chiave delle email il Worker risponde 500 dopo aver segnato il pagamento: Stripe riproverà)
      await m.webhook(new Request('http://x/api/stripe', { method: 'POST', body: evento, headers: { 'Stripe-Signature': `t=${t},v1=${firma}` } }),
        { ...env, STRIPE_WEBHOOK_SECRET: 'whsec_prova' }, { waitUntil: (p) => attese.push(p) });
      await Promise.allSettled(attese);
    };
    // senza correzioni, come sempre: l'email della pagina di Stripe
    const idNormale = 'c0ffee00000000000000000000000001';
    daPagare(idNormale, 'cs_finto_normale', '-1 hours');
    await paga(idNormale, 'cs_finto_normale', 'pagina.stripe@esempio.it');
    controlla('pagato senza correzioni: l\'email per le conferme è quella della pagina di Stripe', perId(idNormale)?.stato === 'pagato' && perId(idNormale).email_pagamento === 'pagina.stripe@esempio.it', JSON.stringify(perId(idNormale)?.email_pagamento));
    // email corretta mentre la pagina di Stripe è aperta
    const idCorretto = 'c0ffee00000000000000000000000002';
    daPagare(idCorretto, 'cs_finto_corretto', '-1 hours');
    const vistoCorretto = (await api('ordini', 'GET', idCorretto)).x.ordine;     // la scheda aperta: da pagare
    r = await correggi(idCorretto, { cliente: { ...vistoCorretto.modifica.valori.cliente, email: 'email.giusta@esempio.it' } });
    controlla('da pagare, email corretta: anche l\'email per le conferme è quella nuova', r.stato === 200 && perId(idCorretto).email === 'email.giusta@esempio.it' && perId(idCorretto).email_pagamento === 'email.giusta@esempio.it', JSON.stringify(perId(idCorretto)?.email_pagamento));
    // il cliente sta pagando: Stripe non chiude la pagina, perché è già pagata
    esitoStripe = 'pagata';
    r = await api('ordini', 'DELETE', `${idCorretto}${statoVisto(vistoCorretto)}`);
    controlla(`la pagina di Stripe appena pagata: 409 «${r.x.errore}», niente cancellato`, r.stato === 409 && r.x.errore === m.APPENA_PAGATO && perId(idCorretto)?.stato === 'da_pagare', JSON.stringify(r.x));
    esitoStripe = 'chiusa';
    await paga(idCorretto, 'cs_finto_corretto', 'nuovo@esempio.it');
    const pagatoCorretto = perId(idCorretto);
    controlla('… arriva il pagamento (con l\'email di prima): pagato, e l\'email per le conferme resta quella corretta', pagatoCorretto?.stato === 'pagato' && pagatoCorretto.email_pagamento === 'email.giusta@esempio.it', JSON.stringify(pagatoCorretto?.email_pagamento));
    const datiEmail = await m.comeEmail(env, pagatoCorretto);
    const schedaPagata = (await api('ordini', 'GET', idCorretto)).x.ordine;
    controlla(`… la conferma parte a «${datiEmail.emailCliente}», «Spedito» e «Pronta» a «${m.emailDelCliente({ emailCliente: pagatoCorretto.email_pagamento, ordine: JSON.parse(pagatoCorretto.ordine) })}», la scheda propone «${schedaPagata?.emailAvviso}»`,
      datiEmail.emailCliente === 'email.giusta@esempio.it' && m.emailDelCliente({ emailCliente: pagatoCorretto.email_pagamento, ordine: JSON.parse(pagatoCorretto.ordine) }) === 'email.giusta@esempio.it'
      && schedaPagata?.emailAvviso === 'email.giusta@esempio.it');
    // la scheda aperta prima diceva «da pagare»: cancellare non passa, e la domanda si rifà
    r = await api('ordini', 'DELETE', `${idCorretto}${statoVisto(vistoCorretto)}`);
    controlla(`… «Cancella» dalla scheda di prima («da pagare»): 409 con lo stato di adesso (${r.x.stato}), niente cancellato`, r.stato === 409 && r.x.cambiato === true && r.x.stato === 'pagato' && !!perId(idCorretto), JSON.stringify(r.x));
    r = await cancella(idCorretto);
    controlla('… confermato di nuovo, da pagato: cancellato, nel registro «pagato»', r.stato === 200 && !perId(idCorretto) && voci.at(-1)?.prima?.stato === 'pagato', JSON.stringify(voci.at(-1)));

    // ------------------------------------------------ le note
    const id16b = riga('E-2026-000016').id;
    r = await api('ordini', 'POST', `${id16b}/note`, { testo: 'Testo riservato della nota' });
    const nota = r.x.note?.at(-1);
    controlla('nota aggiunta a un ordine: nel registro il numero dell\'ordine, non il testo', r.stato === 200 && voci.at(-1)?.rif === 'E-2026-000016' && !JSON.stringify(voci.at(-1)).includes('riservato'));
    r = await api('ordini', 'PATCH', `${id16b}/note/${nota.id}`, { testo: 'Testo riservato cambiato', prima: nota.testo });
    controlla('nota cambiata: il testo nuovo, «Nota cambiata sull\'ordine E-2026-000016» nel registro, senza testo', r.stato === 200 && r.x.note.find((n) => n.id === nota.id)?.testo === 'Testo riservato cambiato'
      && voci.at(-1)?.frase === 'Nota cambiata sull\'ordine E-2026-000016' && voci.at(-1)?.rif === 'E-2026-000016' && !JSON.stringify(voci.at(-1)).includes('riservato'), JSON.stringify(voci.at(-1)));
    const quanteVoci = voci.length;
    r = await api('ordini', 'PATCH', `${id16b}/note/${nota.id}`, { testo: 'Testo riservato cambiato', prima: 'Testo riservato cambiato' });
    controlla('lo stesso testo: «cambiato» no, niente nel registro', r.stato === 200 && r.x.cambiato === false && voci.length === quanteVoci);
    r = await api('ordini', 'PATCH', `${id16b}/note/${nota.id}`, { testo: '   ', prima: 'Testo riservato cambiato' });
    controlla('nota vuota: 422 sotto la casella', r.stato === 422 && r.x.campo === 'testo');
    const notaAltro = db.prepare("SELECT id, email, testo FROM note WHERE tipo = 'ordine' AND rif = ?").get(id15);
    r = await api('ordini', 'PATCH', `${id16b}/note/${notaAltro.id}`, { testo: 'Non è sua', prima: notaAltro.testo });
    controlla('la nota di un altro ordine dall\'indirizzo sbagliato: 404', r.stato === 404);
    r = await api('ordini', 'PATCH', `${id15}/note/${notaAltro.id}`, { testo: 'Il cliente passa venerdì.', prima: notaAltro.testo });
    controlla('la nota scritta da un\'altra persona: si cambia, e sotto resta chi l\'ha scritta', r.stato === 200 && notaAltro.email === 'secondo@esempio.it'
      && r.x.note.find((n) => n.id === notaAltro.id)?.email === 'secondo@esempio.it' && r.x.note.find((n) => n.id === notaAltro.id)?.nome === 'Seconda persona');
    r = await api('ordini', 'DELETE', `${id16b}/note/${nota.id}`, { prima: 'Testo riservato cambiato' });
    controlla('nota tolta: sparisce, «Nota tolta dall\'ordine E-2026-000016»', r.stato === 200 && !r.x.note.some((n) => n.id === nota.id) && voci.at(-1)?.frase === 'Nota tolta dall\'ordine E-2026-000016');
    r = await api('ordini', 'DELETE', `${id16b}/note/${nota.id}`, { prima: 'Testo riservato cambiato' });
    controlla('tolta due volte: 404', r.stato === 404);
    // due schede sulla stessa nota (verifica del 2026-12-09: la seconda rimetteva il suo testo sopra quello nuovo)
    r = await api('ordini', 'POST', `${id16b}/note`, { testo: 'Nota vista da due schede' });
    const nd = r.x.note.at(-1);
    const testoNota = () => db.prepare('SELECT testo FROM note WHERE id = ?').get(nd.id)?.testo;
    r = await api('ordini', 'PATCH', `${id16b}/note/${nd.id}`, { testo: 'Cambiata dalla scheda A', prima: nd.testo });
    r = await api('ordini', 'PATCH', `${id16b}/note/${nd.id}`, { testo: 'Cambiata dalla scheda B', prima: nd.testo });
    controlla(`nota cambiata dalla A, poi dalla B aperta prima: 409 «${r.x.errore}», resta il testo della A`, r.stato === 409 && r.x.cambiato === true && r.x.errore === m.NOTA_CAMBIATA && testoNota() === 'Cambiata dalla scheda A', JSON.stringify(r.x));
    r = await api('ordini', 'DELETE', `${id16b}/note/${nd.id}`, { prima: nd.testo });
    controlla('… tolta dalla B con il testo di prima: 409, la nota resta', r.stato === 409 && r.x.cambiato === true && testoNota() === 'Cambiata dalla scheda A');
    r = await api('ordini', 'PATCH', `${id16b}/note/${nd.id}`, { testo: 'Senza il testo visto' });
    controlla('nota cambiata senza il testo visto (una pagina di prima): 409 «da aggiornare»', r.stato === 409 && /aggiornare/.test(r.x.errore || '') && testoNota() === 'Cambiata dalla scheda A');
    r = await api('ordini', 'DELETE', `${id16b}/note/${nd.id}`);
    controlla('nota tolta senza il testo visto (una pagina di prima): si toglie come prima', r.stato === 200 && testoNota() === undefined);
    r = await api('ordini', 'DELETE', `${id16b}/note/abc`);
    controlla('nota con un numero sbagliato: 404', r.stato === 404);

    // ------------------------------------------------ le richieste
    const richiesta = (id) => db.prepare('SELECT * FROM richieste WHERE id = ?').get(id);
    r = await api('richieste', 'GET', '14');
    const v14 = r.x.richiesta?.modifica?.valori;
    controlla('scheda di un messaggio: i campi del modulo «contatto» e i valori', r.x.richiesta?.modifica?.campi.map((c) => c.nome).join() === 'nome,telefono,email,messaggio' && v14?.messaggio.startsWith('Buongiorno'));
    r = await correggiR(14, { messaggio: '', telefono: 'abc' });
    controlla('messaggio senza testo e telefono sbagliato: 422 con i due errori', r.stato === 422 && r.x.errori?.messaggio && r.x.errori?.telefono, JSON.stringify(r.x));
    const prima14 = richiesta(14);
    r = await correggiR(14, { nome: 'Martina Gallo Verdi', telefono: '+39 333 000 9999', email: ' Martina.Nuova@Esempio.it ' });
    const dopo14 = richiesta(14);
    controlla('messaggio corretto: nome, telefono, email; le chiavi per la pulizia rifatte', r.stato === 200 && dopo14.nome === 'Martina Gallo Verdi' && dopo14.chiave_telefono === m.chiaveTelefono('+39 333 000 9999')
      && dopo14.chiave_telefono === '3330009999' && dopo14.chiave_email === 'martina.nuova@esempio.it', JSON.stringify([dopo14.chiave_telefono, dopo14.chiave_email]));
    controlla('… tipo, giorno d\'arrivo, pagina e Paese non cambiano', ['tipo', 'creata', 'pagina', 'paese', 'gestita', 'giorno', 'fascia'].every((k) => prima14[k] === dopo14[k]));
    controlla('… registro: «dati corretti (nome, telefono, email)», senza valori', voci.at(-1)?.frase === 'Richiesta n. 14 (messaggio): dati corretti (nome, telefono, email)' && !/Martina|Verdi|9999|esempio/i.test(JSON.stringify(voci.at(-1))), JSON.stringify(voci.at(-1)));
    // presa misure con un giorno già passato
    const v9 = (await api('richieste', 'GET', '9')).x.richiesta.modifica.valori;
    const oggiPiu = (g) => new Date(Date.now() + g * 864e5).toISOString().slice(0, 10);
    r = await correggiR(9, { messaggio: 'Solo il venerdì pomeriggio.' });
    controlla('presa misure con un giorno passato non cambiato: si corregge lo stesso', r.stato === 200 && richiesta(9).giorno === v9.giorno && richiesta(9).messaggio === 'Solo il venerdì pomeriggio.', JSON.stringify(r.x).slice(0, 200));
    r = await correggiR(9, { giorno: oggiPiu(-3) });
    controlla('… un altro giorno passato: 422 sotto «Giorno preferito»', r.stato === 422 && r.x.errori?.giorno, JSON.stringify(r.x));
    r = await correggiR(9, { giorno: oggiPiu(3), fascia: 'Pomeriggio' });
    controlla('… un giorno da oggi in poi: salvato, con la fascia', r.stato === 200 && richiesta(9).giorno === oggiPiu(3) && richiesta(9).fascia === 'Pomeriggio' && /giorno preferito, fascia oraria/.test(voci.at(-1)?.frase));
    // rivenditore
    const v13 = (await api('richieste', 'GET', '13')).x.richiesta.modifica.valori;
    controlla('scheda di un rivenditore: i dettagli fra i valori (cosa interessa è una lista)', Array.isArray(v13.interesse) && v13.interesse.length === 2 && v13.citta === 'Salerno');
    r = await correggiR(13, { interesse: [], citta: '' });
    controlla('rivenditore senza «Cosa ti interessa» e senza città: 422 con i due errori', r.stato === 422 && r.x.errori?.interesse && r.x.errori?.citta, JSON.stringify(r.x));
    r = await correggiR(13, { interesse: ['Produzione conto terzi'], citta: 'Avellino' });
    const d13 = JSON.parse(richiesta(13).dettagli);
    controlla('rivenditore corretto: i dettagli nuovi, gli altri com\'erano', r.stato === 200 && d13.citta === 'Avellino' && d13.interesse.join() === 'Produzione conto terzi' && d13.attivita === 'Bottega Esempio' && d13.partita_iva === '00000000000');
    controlla('… registro: «dati corretti (città, cosa ti interessa)», senza valori', /^Richiesta n\. 13 \(rivenditore\): dati corretti \(.*città.*\)$/.test(voci.at(-1)?.frase || '') && !/Avellino|Laura|conto terzi/.test(JSON.stringify(voci.at(-1))), voci.at(-1)?.frase);
    // due schede sulla stessa richiesta (verifica del 2026-12-09)
    const v4b = await valoriRichiesta(4);                   // la scheda B, aperta per prima
    r = await correggiR(4, { telefono: '333 000 0444' });  // la A salva
    const dopo4 = JSON.stringify(richiesta(4));
    r = await api('richieste', 'PATCH', '4/dati', { ...v4b, messaggio: 'Scritto dalla scheda B', prima: v4b });
    controlla(`richiesta corretta dalla A, poi dalla B aperta prima: 409 «${r.x.errore}», il telefono della A resta`, r.stato === 409 && r.x.cambiato === true && JSON.stringify(richiesta(4)) === dopo4 && richiesta(4).telefono === '333 000 0444', JSON.stringify(r.x));
    r = await api('richieste', 'PATCH', '4/dati', { ...v4b, messaggio: 'Senza i valori di prima' });
    controlla('richiesta corretta senza i valori di prima (una pagina di prima): 409 «da aggiornare», niente salvato', r.stato === 409 && /aggiornare/.test(r.x.errore || '') && JSON.stringify(richiesta(4)) === dopo4);
    // un rivenditore di prima del 28 novembre: «Marchio» (diventato «Brand») e una scelta di «Cosa ti interessa» che non
    // c'è più restano se non si cambiano (verifica del 2026-12-09: correggendo il telefono sparivano)
    const d7 = JSON.parse(richiesta(7).dettagli);
    db.prepare('UPDATE richieste SET dettagli = ? WHERE id = 7').run(JSON.stringify({ ...d7, tipo_attivita: 'Marchio', interesse: [...d7.interesse, 'Scelta di una volta'] }));
    const v7 = await valoriRichiesta(7);
    controlla('scheda di un rivenditore di prima: «Marchio» fra i valori', v7.tipo_attivita === 'Marchio' && v7.interesse.includes('Scelta di una volta'));
    r = await correggiR(7, { telefono: '333 000 0777' });
    const d7b = JSON.parse(richiesta(7).dettagli);
    controlla(`corretto solo il telefono: «Marchio» e la scelta di una volta restano, registro «${voci.at(-1)?.frase}»`, r.stato === 200 && d7b.tipo_attivita === 'Marchio' && d7b.interesse.join() === 'Rivenditore Endero,Scelta di una volta'
      && voci.at(-1)?.frase === 'Richiesta n. 7 (rivenditore): dati corretti (telefono)', JSON.stringify(d7b));
    r = await correggiR(7, { tipo_attivita: 'Brand', interesse: ['Rivenditore Endero'] });
    controlla('… cambiati in «Brand» e solo «Rivenditore Endero»: salvati', r.stato === 200 && JSON.parse(richiesta(7).dettagli).tipo_attivita === 'Brand' && JSON.parse(richiesta(7).dettagli).interesse.join() === 'Rivenditore Endero');
    r = await correggiR(7, { tipo_attivita: 'Marchio', interesse: ['Rivenditore Endero', 'Scelta di una volta'] });
    controlla('… e una scelta che non c\'è più non torna (non era più salvata)', JSON.parse(richiesta(7).dettagli).tipo_attivita !== 'Marchio' && !JSON.parse(richiesta(7).dettagli).interesse.includes('Scelta di una volta'), richiesta(7).dettagli);
    // una presa misure con una fascia che non c'è più
    db.prepare("UPDATE richieste SET fascia = 'Sera' WHERE id = 12").run();
    r = await correggiR(12, { messaggio: 'Meglio dopo le sei.' });
    controlla('presa misure con una fascia che non c\'è più («Sera»): corretto il messaggio, la fascia resta', r.stato === 200 && richiesta(12).fascia === 'Sera' && richiesta(12).messaggio === 'Meglio dopo le sei.', JSON.stringify(r.x).slice(0, 200));

    // note sulle richieste e cancellazione
    r = await api('richieste', 'POST', '13/note', { testo: 'Nota da cancellare con la richiesta' });
    const notaR = r.x.note?.at(-1);
    r = await api('richieste', 'PATCH', `13/note/${notaR.id}`, { testo: 'Nota cambiata della richiesta', prima: notaR.testo });
    controlla('nota di una richiesta cambiata', r.stato === 200 && voci.at(-1)?.frase === 'Nota cambiata sulla richiesta n. 13');
    r = await api('richieste', 'DELETE', '13');
    controlla('richiesta cancellata, con le sue note', r.stato === 200 && !richiesta(13) && db.prepare("SELECT COUNT(*) AS c FROM note WHERE tipo = 'richiesta' AND rif = '13'").get().c === 0);
    controlla('… registro: «Richiesta n. 13 (rivenditore): cancellata»', voci.at(-1)?.frase === 'Richiesta n. 13 (rivenditore): cancellata' && voci.at(-1).prima.tipo === 'rivenditore');
    const vCanc = db.prepare("SELECT id FROM registro WHERE cosa = 'richiesta' AND rif = '13' ORDER BY id DESC").get();
    const lettaR = (await api('registro', 'GET', String(vCanc.id))).x.voce;
    controlla(`… la voce aperta dice ancora il tipo: «${lettaR?.riferimento}»`, lettaR?.riferimento === 'Richiesta n. 13 (rivenditore)');
    r = await api('richieste', 'DELETE', '13');
    controlla('cancellata due volte: 404', r.stato === 404);

    // ------------------------------------------------ il registro: mai dati del cliente
    const tutto = JSON.stringify(voci);
    const vietate = ['Esposito', 'Giulia', 'Ferri', 'Martina', 'Gallo', 'Laura', 'Testa', 'Andrea', 'Villa', 'Beispiel', 'De Luca', 'esempio.it', 'Esempio.it', '333 000', '3330009999',
      'Via Corretta', 'Pozzuoli', 'Paris', '75001', 'riservato', '0123456789012', 'Bottega', 'Avellino', 'venerdì', 'Cambiato da un altro',
      'Muster', 'scheda A', 'scheda B', 'giusta', 'pagina.stripe', '0444', '0777', 'Rocco', 'Leone', 'dopo le sei', 'due schede'];
    const trovate = vietate.filter((x) => tutto.includes(x));
    controlla(`registro: ${voci.length} voci, nessun dato del cliente né testo di nota`, !trovate.length, trovate.join(', '));
  } finally {
    globalThis.fetch = fetchVero;
    console.error = errori;
  }
}

// ---------------------------------------------------------------- il browser, sul banco

const CONFIG = join(RADICE, '.wrangler-banco.toml');
const wrangler = (...a) => execFileSync('npx', ['wrangler', ...a, '--config', CONFIG, '--persist-to', CARTELLA], { cwd: RADICE, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
/** Una riga di SQL sul database del banco; le righe del risultato. */
function sqlBanco(comando) {
  const t = wrangler('d1', 'execute', 'DB', '--local', '--json', '--command', comando);
  return JSON.parse(t.slice(t.indexOf('[')))[0]?.results || [];
}

const leggiCodice = () => { try { return readFileSync(join(CARTELLA, 'codice.txt'), 'utf8').trim().split(' ')[1]; } catch { return ''; } };
async function codice(primaDi) {
  for (let i = 0; i < 80; i++) {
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
const chiama = (page, p, metodo = 'GET', corpo) => page.evaluate(async ([p, metodo, corpo]) => {
  const r = await fetch(`/gestione/api/${p}`, { method: metodo, headers: { 'X-Gestione': '1', ...(corpo === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
  return { stato: r.status, x: await r.json().catch(() => ({})) };
}, [p, metodo, corpo]);
const senzaStriscia = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const via = (page) => page.evaluate(() => document.querySelectorAll('.g-avviso').forEach((a) => a.remove()));
async function avviso(page) {
  await page.waitForSelector('.g-avviso:not(.g-avviso--via)', { timeout: 6000 }).catch(() => {});
  return (await page.$$eval('.g-avviso', (a) => a.map((x) => x.textContent))).join(' | ');
}
const FINESTRA = 'dialog.g-finestra[open]';
const DOMANDA = 'dialog.g-dialogo[open]';

async function parteBrowser() {
  const browser = await chromium.launch();
  try {
    for (const [formato, opzioni] of [['computer', { viewport: { width: 1366, height: 800 } }], ['telefono', { ...devices['iPhone 14'] }]]) {
      console.log(`\n${formato}`);
      const contesto = await browser.newContext(opzioni);
      contesto.setDefaultTimeout(8000);
      const page = await contesto.newPage();
      const errori = [];
      page.on('pageerror', (e) => errori.push(String(e)));
      page.on('console', (x) => { if (x.type() === 'error' && !/status of (400|401|403|404|409|422)/.test(x.text())) errori.push(x.text()); });
      // il gesto vero: sul telefono il dito alle coordinate, come un dito (locator.tap prima aspetta e fa scorrere a modo
      // suo), il mouse sul computer
      const dito = async (l) => {
        await l.scrollIntoViewIfNeeded();
        await page.waitForTimeout(150);     // (finestre e domande entrano con una transizione: il dito arriva dopo)
        const b = await l.boundingBox();
        await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
      };
      const tocca = (l) => (formato === 'telefono' ? dito(l) : l.click());
      const casella = (etichetta) => page.locator(FINESTRA).getByLabel(etichetta, { exact: true });
      const scrivi = async (etichetta, testo) => { const c = casella(etichetta); await tocca(c); await c.fill(testo); };
      const sotto = async (etichetta) => {
        const id = await casella(etichetta).getAttribute('id');
        const e = page.locator(`#${id}-errore`);
        return (await e.isVisible()) ? (await e.textContent()).trim() : '';
      };
      const salva = async () => { await via(page); await tocca(page.locator(`${FINESTRA} button[type=submit]`)); };
      const chiusa = () => page.waitForSelector('dialog.g-finestra', { state: 'detached' });
      const modifica = async (titolo) => { await tocca(page.locator(`button.go-modifica[aria-label="Modifica: ${titolo}"]`)); await page.waitForSelector(FINESTRA); };
      const scheda = async (percorso, pronto) => { await page.goto(`${BASE}/gestione/#/${percorso}`); await page.waitForSelector(pronto); };
      const conferma = async (si) => { await page.waitForSelector(DOMANDA); const t = await page.textContent(DOMANDA); await via(page); await tocca(page.locator(`${DOMANDA} button[value=${si ? 'si' : 'no'}]`)); await page.waitForSelector(DOMANDA, { state: 'detached' }).catch(() => {}); return t; };
      await entra(page);

      if (formato === 'computer') {
        // ---------------------------------------------------- un ordine pagato vero, con codice: cliente, consegna, misure
        const N = 'E-2026-000009';
        await scheda(`ordini/${N}`, '.go-modifica');
        const tasti = await page.$$eval('button.go-modifica', (b) => b.map((x) => x.getAttribute('aria-label')));
        controlla(`«Modifica» su Cliente, Misure, Spedizione (${tasti.length})`, ['Modifica: Cliente', 'Modifica: Misure della camicia', 'Modifica: Spedizione'].every((t) => tasti.includes(t)) && tasti.length === 3, tasti.join(', '));
        await modifica('Cliente');
        controlla('la finestra dice che le email già partite non cambiano', /Le email già partite restano con i dati di prima\./.test(await page.textContent(FINESTRA)));
        controlla('telefono con la tastiera dei numeri', (await casella('Telefono o WhatsApp').getAttribute('inputmode')) === 'tel');
        await scrivi('Nome e cognome', '');
        await salva();
        controlla('nome vuoto: «Da riempire.» sotto la casella', (await sotto('Nome e cognome')) === 'Da riempire.');
        await scrivi('Nome e cognome', 'Roberta Marino Rossi');
        await scrivi('Email', 'roberta@');
        await salva();
        await page.waitForFunction((s) => !document.querySelector(s)?.querySelector('[type=submit]')?.disabled, FINESTRA);
        await page.waitForTimeout(300);
        const sottoEmail = await sotto('Email');
        controlla(`email sbagliata: l'errore del Worker sotto «Email» («${sottoEmail}»)`, !!sottoEmail && (await page.$(FINESTRA)) !== null);
        await scrivi('Email', 'roberta.rossi@esempio.it');
        await salva();
        await chiusa();
        controlla(`salvato: «${await avviso(page)}», la scheda mostra il cliente nuovo`, /^Salvato/.test(await avviso(page)) && /roberta\.rossi@esempio\.it/.test(await page.textContent('.go-ordine')) && /Roberta Marino Rossi/.test(await page.textContent('.g-testa')));
        await modifica('Cliente');
        await salva();
        await chiusa();
        controlla('di nuovo Salva senza cambiare niente: «Niente da salvare»', /Niente da salvare/.test(await avviso(page)));
        await modifica('Spedizione');
        controlla('Italia: nessuna scelta del Paese; il CAP con la tastiera dei numeri', !(await page.$(`${FINESTRA} select`)) && (await casella('CAP').getAttribute('inputmode')) === 'numeric');
        await scrivi('CAP', 'abc');
        await salva();
        await page.waitForTimeout(500);
        controlla(`CAP sbagliato: l'errore sotto «CAP» («${await sotto('CAP')}»)`, !!(await sotto('CAP')));
        await scrivi('CAP', '80078');
        await scrivi('Via e numero civico', 'Via Nuova Inventata 3');
        await salva();
        await chiusa();
        controlla('indirizzo salvato: la consegna mostra la via nuova', /^Salvato/.test(await avviso(page)) && /Via Nuova Inventata 3/.test(await page.textContent('.go-ordine')));
        await modifica('Misure della camicia');
        controlla('misure: tastiera con la virgola e «Fino a …» sotto (nessun minimo dal 2026-12-10)', (await casella('Torace (cm)').getAttribute('inputmode')) === 'decimal' && /Fino a 100/.test(await page.textContent(FINESTRA)) && !/Da \d+ a/.test(await page.textContent(FINESTRA)));
        await scrivi('Torace (cm)', '999');
        await salva();
        await page.waitForTimeout(500);
        controlla(`torace fuori misura: l'errore sotto «Torace» («${await sotto('Torace (cm)')}»)`, !!(await sotto('Torace (cm)')));
        await scrivi('Torace (cm)', '57,5');
        await salva();
        await chiusa();
        const detto = await avviso(page);
        controlla(`misure salvate senza tabella delle taglie: «${detto}», la taglia lo dice`, /Taglia non ricalcolata/.test(detto) && /Taglia non ricalcolata/.test(await page.textContent('.go-taglia')) && /57,5/.test(await page.textContent('.go-misure')));
        controlla('scheda con le finestre usate: nessuna striscia di lato', await senzaStriscia(page));
        // la tabella delle taglie nell'archivio riservato del banco: la taglia si rifà
        let conTabella = true;
        try { wrangler('kv', 'key', 'put', 'riservato/taglie', JSON.stringify(TABELLA), '--binding', 'RISERVATO', '--local'); } catch (e) { conTabella = false; console.log(`      (tabella delle taglie non messa: ${String(e.message).split('\n')[0]})`); }
        if (conTabella) {
          await modifica('Misure della camicia');
          await scrivi('Pancia (cm)', '52');
          await salva();
          await chiusa();
          const detto2 = await avviso(page);
          controlla(`con la tabella: «${detto2}», l'avviso «non ricalcolata» sparisce`, /Taglia ricalcolata/.test(detto2) && !/non ricalcolata/.test(await page.textContent('.go-taglia')));
        }
        // le note: aggiunta, cambiata, tolta
        await page.fill('.go-note__nuova textarea', 'Richiamare dopo le 18');
        await tocca(page.locator('.go-note__nuova button[type=submit]'));
        await page.waitForFunction(() => [...document.querySelectorAll('.go-nota')].some((n) => /Richiamare dopo le 18/.test(n.textContent)));
        await tocca(page.getByRole('button', { name: 'Cambia la nota «Richiamare dopo le 18»' }));
        await page.waitForSelector(FINESTRA);
        await scrivi('Nota', 'Richiamare domani mattina');
        await salva();
        await chiusa();
        controlla('nota cambiata: «Nota cambiata», il testo nuovo al suo posto', /Nota cambiata/.test(await avviso(page)) && /Richiamare domani mattina/.test(await page.textContent('.go-note')) && !/dopo le 18/.test(await page.textContent('.go-note')));
        await tocca(page.getByRole('button', { name: 'Togli la nota «Richiamare domani mattina»' }));
        const domandaNota = await conferma(true);
        controlla('togliere una nota chiede prima', /Togliere questa nota\?/.test(domandaNota) && /Non si può annullare/.test(domandaNota));
        await page.waitForFunction(() => !/Richiamare domani/.test(document.querySelector('.go-note')?.textContent || ''));
        controlla('nota tolta', /Nota tolta/.test(await avviso(page)));
        // cancellare: prima «Annulla», poi sì
        await tocca(page.getByRole('button', { name: 'Cancella l\'ordine' }));
        const domanda = await conferma(false);
        controlla(`la conferma: ${domanda.replace(/\s+/g, ' ').slice(0, 160)}…`, domanda.includes(`Cancellare l'ordine ${N}?`) && /vanno tenuti 10 anni per legge/.test(domanda) && /Il codice SCONTO20 torna libero\./.test(domanda) && /Non si può annullare\./.test(domanda) && !/non potrà più pagarlo/.test(domanda));
        controlla('«Annulla»: resta tutto', (await chiama(page, `ordini/${N}`)).stato === 200 && page.url().endsWith(`#/ordini/${N}`));
        await tocca(page.getByRole('button', { name: 'Cancella l\'ordine' }));
        await conferma(true);
        await page.waitForFunction(() => location.hash === '#/ordini');
        await page.waitForSelector('.g-elenco__voce');
        controlla(`cancellato: «${await avviso(page)}», di nuovo l'elenco, senza l'ordine`, /Ordine cancellato/.test(await avviso(page)) && !(await page.textContent('.g-elenco')).includes(N) && (await chiama(page, `ordini/${N}`)).stato === 404);
        const reg = ((await chiama(page, 'registro?cosa=ordine')).x.voci || []).filter((v) => v.frase.includes(N));
        const frasi = reg.map((v) => v.frase).join(' | ');
        controlla('registro: corretto, note e cancellato, senza dati del cliente né testi', /cancellato \(pagato\)/.test(frasi) && /cliente corretto \(nome, email\)/.test(frasi) && /indirizzo corretto/.test(frasi) && /misure corrette: torace/.test(frasi)
          && /Nota cambiata/.test(frasi) && /Nota tolta/.test(frasi) && !/Roberta|Rossi|esempio|Inventata|Richiamare|57/.test(JSON.stringify(reg.map((v) => [v.frase, v.prima, v.dopo]))), frasi);

        // ---------------------------------------------------- un ordine da pagare scaduto, uno con le email in partenza
        await scheda('ordini/E-2026-000017', '.go-cancella');
        await tocca(page.locator('.go-cancella'));
        const dp = await conferma(true);
        await page.waitForFunction(() => location.hash === '#/ordini');
        controlla('da pagare da 4 giorni: «Sparisce dagli Ordini», senza «non potrà più pagarlo»; cancellato', /Sparisce dagli Ordini, con le sue note\./.test(dp) && !/pagarlo/.test(dp) && (await chiama(page, 'ordini/E-2026-000017')).stato === 404);
        sqlBanco("UPDATE ordini SET email_inviate = 2, aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE numero = 'E-2026-000006'");
        await scheda('ordini/E-2026-000006', '.go-cancella');
        await tocca(page.locator('.go-cancella'));
        await conferma(true);
        const presa = await avviso(page);
        controlla(`email in partenza: «${presa}», si resta sulla scheda`, /stanno partendo/.test(presa) && page.url().endsWith('#/ordini/E-2026-000006') && (await chiama(page, 'ordini/E-2026-000006')).stato === 200);
        sqlBanco("UPDATE ordini SET email_inviate = 1 WHERE numero = 'E-2026-000006'");

        // ---------------------------------------------------- l'ultimo ordine: cancellato, il numero non torna
        await scheda('ordini/E-2026-000020', '.go-cancella');
        controlla('un ritiro: «Modifica» su Cliente e Misure, non sul Ritiro', !(await page.$('button.go-modifica[aria-label="Modifica: Ritiro"]')) && (await page.$$('button.go-modifica')).length === 2);
        // (l'ultimo del banco è uno dei dati finti delle Vendite, tools/banco/sito.sql)
        const [ultimo] = sqlBanco('SELECT n, numero FROM ordini ORDER BY n DESC LIMIT 1');
        await scheda(`ordini/${ultimo.numero}`, '.go-cancella');
        await tocca(page.locator('.go-cancella'));
        await conferma(true);
        await page.waitForFunction(() => location.hash === '#/ordini');
        const nuovo = sqlBanco("INSERT INTO ordini (id, ordine, quantita, camicia_centesimi, totale_centesimi) VALUES ('prova0000000000000000000000nuovo', '{}', 1, 8000, 8000) RETURNING n");
        controlla(`cancellato l'ultimo (${ultimo.numero}, n. ${ultimo.n}): il nuovo ordine è il n. ${nuovo[0]?.n}, non torna il suo`, (await chiama(page, `ordini/${ultimo.numero}`)).stato === 404 && nuovo[0]?.n === ultimo.n + 1, JSON.stringify(nuovo));
        sqlBanco("DELETE FROM ordini WHERE id = 'prova0000000000000000000000nuovo'");

        // ---------------------------------------------------- una richiesta di un rivenditore: dati corretti, cancellata
        await scheda('richieste/13', 'button.go-modifica');
        await modifica('Dati');
        controlla('i dati del rivenditore: «Cosa ti interessa» con un interruttore per scelta', await casella('Rivenditore Endero').isChecked() && await casella('Su misura per i miei clienti').isChecked() && !(await casella('Produzione conto terzi').isChecked()));
        await tocca(casella('Rivenditore Endero'));
        await tocca(casella('Su misura per i miei clienti'));
        await salva();
        await page.waitForTimeout(600);
        controlla(`niente scelto: l'errore sotto la prima scelta («${await sotto('Rivenditore Endero')}»)`, !!(await sotto('Rivenditore Endero')));
        await tocca(casella('Produzione conto terzi'));
        await scrivi('Città', 'Avellino');
        await salva();
        await chiusa();
        controlla('salvato: i dati mostrano la città e la scelta nuove', /^Salvato/.test(await avviso(page)) && /Avellino/.test(await page.textContent('.go-richiesta')) && /Produzione conto terzi/.test(await page.textContent('.go-richiesta')));
        await tocca(page.getByRole('button', { name: 'Cancella la richiesta' }));
        const dr = await conferma(true);
        await page.waitForFunction(() => location.hash === '#/richieste');
        controlla('cancellare la richiesta: «Cancellare la richiesta di Laura Testa?», poi l\'elenco senza', /Cancellare la richiesta di Laura Testa\?/.test(dr) && /Sparisce dalle Richieste, con le sue note\. Non si può annullare\./.test(dr)
          && /Richiesta cancellata/.test(await avviso(page)) && (await chiama(page, 'richieste/13')).stato === 404);

        // ---------------------------------------------------- due browser sullo stesso ordine (verifica del 2026-12-09: il
        // secondo rimetteva in silenzio i dati vecchi, e «Cancella» usava la conferma di uno stato che non c'era più). Il
        // browser B è un altro browser, entrato con lo stesso accesso.
        const N12 = 'E-2026-000012', id12 = 'ba0c0000000000000000000000000012';
        const altro = await browser.newContext({ ...opzioni, storageState: await contesto.storageState() });
        altro.setDefaultTimeout(8000);
        const b = await altro.newPage();
        b.on('pageerror', (e) => errori.push(`browser B: ${e}`));
        b.on('console', (x) => { if (x.type() === 'error' && !/status of (400|401|403|404|409|422)/.test(x.text())) errori.push(`browser B: ${x.text()}`); });
        const casellaB = (etichetta) => b.locator(FINESTRA).getByLabel(etichetta, { exact: true });
        const salvaB = async () => { await via(b); await b.click(`${FINESTRA} button[type=submit]`); await b.waitForSelector('dialog.g-finestra', { state: 'detached' }); };
        const cliente12 = () => JSON.parse(sqlBanco(`SELECT ordine FROM ordini WHERE id = '${id12}'`)[0].ordine).cliente;
        const note12 = () => sqlBanco(`SELECT testo FROM note WHERE tipo = 'ordine' AND rif = '${id12}'`).map((n) => n.testo).join(' | ');
        await chiama(page, `ordini/${id12}/note`, 'POST', { testo: 'Nota vista da due browser' });
        await scheda(`ordini/${N12}`, '.go-modifica');
        await b.goto(`${BASE}/gestione/#/ordini/${N12}`);
        await b.waitForSelector('.go-modifica');
        // A corregge il nome; B, con la scheda aperta prima, corregge il telefono
        await modifica('Cliente');
        await scrivi('Nome e cognome', 'Francesca Russo Prima');
        await salva();
        await chiusa();
        controlla('browser A: il nome corretto è salvato', /^Salvato/.test(await avviso(page)) && cliente12().nome === 'Francesca Russo Prima');
        await b.click('button.go-modifica[aria-label="Modifica: Cliente"]');
        await b.waitForSelector(FINESTRA);
        const nomeVistoB = await casellaB('Nome e cognome').inputValue();
        await casellaB('Telefono o WhatsApp').fill('333 000 0999');
        await salvaB();
        const dettoB = await avviso(b);
        await b.waitForFunction(() => /Francesca Russo Prima/.test(document.querySelector('.g-testa')?.textContent || '')).catch(() => {});
        controlla(`browser B (la finestra diceva «${nomeVistoB}»): «${dettoB}», la finestra si chiude e la scheda si ricarica con il nome nuovo; niente sovrascritto`,
          nomeVistoB === 'Francesca Russo' && /Qualcun altro ha appena cambiato quest'ordine/.test(dettoB) && /Francesca Russo Prima/.test(await b.textContent('.g-testa'))
          && cliente12().nome === 'Francesca Russo Prima' && cliente12().telefono === '333 000 0109', JSON.stringify(cliente12()));
        await b.click('button.go-modifica[aria-label="Modifica: Cliente"]');
        await b.waitForSelector(FINESTRA);
        const nomeOraB = await casellaB('Nome e cognome').inputValue();
        await casellaB('Telefono o WhatsApp').fill('333 000 0999');
        await salvaB();
        controlla(`browser B riprova dalla scheda ricaricata («${nomeOraB}»): salvato, con il nome di A e il telefono di B`, nomeOraB === 'Francesca Russo Prima' && /^Salvato/.test(await avviso(b))
          && cliente12().nome === 'Francesca Russo Prima' && cliente12().telefono === '333 000 0999', JSON.stringify(cliente12()));
        // la nota: A la cambia, poi B con il testo di prima
        await tocca(page.getByRole('button', { name: 'Cambia la nota «Nota vista da due browser»' }));
        await page.waitForSelector(FINESTRA);
        await scrivi('Nota', 'Cambiata dal browser A');
        await salva();
        await chiusa();
        await b.getByRole('button', { name: 'Cambia la nota «Nota vista da due browser»' }).click();
        await b.waitForSelector(FINESTRA);
        await casellaB('Nota').fill('Cambiata dal browser B');
        await salvaB();
        const dettoNota = await avviso(b);
        await b.waitForFunction(() => /Cambiata dal browser A/.test(document.querySelector('.go-note')?.textContent || '')).catch(() => {});
        controlla(`nota cambiata da A, poi da B con il testo di prima: «${dettoNota}», l'elenco di B si rilegge; resta il testo di A`, /Qualcun altro ha appena cambiato questa nota/.test(dettoNota)
          && /Cambiata dal browser A/.test(await b.textContent('.go-note')) && note12() === 'Cambiata dal browser A', note12());
        // B la cambia di nuovo (ora ha il testo giusto); A, con il suo elenco di prima, prova a toglierla
        await b.getByRole('button', { name: 'Cambia la nota «Cambiata dal browser A»' }).click();
        await b.waitForSelector(FINESTRA);
        await casellaB('Nota').fill('Ancora dal browser B');
        await salvaB();
        await tocca(page.getByRole('button', { name: 'Togli la nota «Cambiata dal browser A»' }));
        await conferma(true);
        const dettoTogli = await avviso(page);
        await page.waitForFunction(() => /Ancora dal browser B/.test(document.querySelector('.go-note')?.textContent || '')).catch(() => {});
        controlla(`A toglie la nota che B ha appena cambiato: «${dettoTogli}», la nota resta e l'elenco di A si rilegge`, /Qualcun altro ha appena cambiato questa nota/.test(dettoTogli)
          && note12() === 'Ancora dal browser B' && /Ancora dal browser B/.test(await page.textContent('.go-note')), note12());
        // l'ordine viene ritirato mentre A ha la scheda aperta: «Cancella» rifà la domanda
        sqlBanco(`UPDATE ordini SET avanzamento = 'ritirato', avanzato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = '${id12}'`);
        await tocca(page.getByRole('button', { name: 'Cancella l\'ordine' }));
        const prima12 = await conferma(true);
        await page.waitForFunction(() => /appena cambiato/.test(document.querySelector('dialog.g-dialogo[open]')?.textContent || ''));
        const dopo12 = await conferma(false);
        controlla(`«Cancella» dalla scheda di prima, ma l'ordine è appena stato ritirato: niente cancellato, la domanda si rifà («${dopo12.replace(/\s+/g, ' ').slice(0, 80)}…»)`,
          prima12.includes('Cancellare l\'ordine E-2026-000012?') && dopo12.includes('L\'ordine E-2026-000012 è appena cambiato: ora è «Ritirato». Cancellarlo lo stesso?') && /10 anni/.test(dopo12));
        controlla('… «Annulla»: l\'ordine resta, la scheda ricaricata dice «Ritirato»', sqlBanco(`SELECT 1 AS c FROM ordini WHERE id = '${id12}'`).length === 1
          && /Ritirato/.test(await page.textContent('.go-ordine')) && page.url().endsWith(`#/ordini/${N12}`));
        // una richiesta aperta nei due browser: A corregge la città, B (con la scheda di prima) il telefono
        const riga10 = () => { const x = sqlBanco('SELECT telefono, dettagli FROM richieste WHERE id = 10')[0]; return { telefono: x.telefono, citta: JSON.parse(x.dettagli).citta }; };
        await scheda('richieste/10', 'button.go-modifica');
        await b.goto(`${BASE}/gestione/#/richieste/10`);
        await b.waitForSelector('button.go-modifica');
        await modifica('Dati');
        await scrivi('Città', 'Bonn');
        await salva();
        await chiusa();
        await b.click('button.go-modifica[aria-label="Modifica: Dati"]');
        await b.waitForSelector(FINESTRA);
        await casellaB('Telefono o WhatsApp').fill('+49 151 0000 0999');
        await salvaB();
        const dettoR = await avviso(b);
        await b.waitForFunction(() => /Bonn/.test(document.querySelector('.go-richiesta')?.textContent || '')).catch(() => {});
        controlla(`richiesta: A corregge la città, B con la scheda di prima il telefono: «${dettoR}», la scheda di B si ricarica; niente sovrascritto`, /Qualcun altro ha appena cambiato questa richiesta/.test(dettoR)
          && /Bonn/.test(await b.textContent('.go-richiesta')) && JSON.stringify(riga10()) === JSON.stringify({ telefono: '+49 151 0000 0206', citta: 'Bonn' }), JSON.stringify(riga10()));
        await altro.close();
      } else {
        // ---------------------------------------------------- telefono: un ordine nell'Unione Europea
        const N = 'E-2026-000016';
        await scheda(`ordini/${N}`, '.go-modifica');
        await modifica('Spedizione');
        const paesi = await page.$$eval(`${FINESTRA} select option`, (o) => o.map((x) => x.value));
        controlla(`Unione Europea: si sceglie il Paese (${paesi.length}), non l'Italia`, paesi.length > 5 && !paesi.includes('IT') && paesi.includes('FR'));
        controlla('la finestra sul telefono: nessuna striscia di lato', await senzaStriscia(page));
        // la tastiera del CAP segue il Paese (verifica del 2026-12-09: con le sole cifre «1012 AB» non si scriveva)
        const tastieraCap = () => casella('CAP').evaluate((c) => `${c.getAttribute('inputmode')}/${c.getAttribute('autocapitalize')}`);
        const capDE = await tastieraCap();
        await casella('Paese di consegna').selectOption('NL');
        const capNL = await tastieraCap();
        controlla(`CAP: in Germania le cifre (${capDE}), scelti i Paesi Bassi le lettere in maiuscolo (${capNL})`, capDE === 'numeric/off' && capNL === 'text/characters');
        await scrivi('CAP', '1012 ab');
        await scrivi('Città', 'Amsterdam');
        await salva();
        await chiusa();
        controlla('salvato: la consegna nei Paesi Bassi, CAP «1012 AB»', /^Salvato/.test(await avviso(page)) && /1012 AB/.test(await page.textContent('.go-ordine')) && /Paesi Bassi/.test(await page.textContent('.go-ordine')));
        await modifica('Spedizione');
        const capRiaperta = await tastieraCap();
        await casella('Paese di consegna').selectOption('FR');
        const capFR = await tastieraCap();
        controlla(`riaperta sui Paesi Bassi il CAP ha già le lettere (${capRiaperta}); scelta la Francia, di nuovo le cifre (${capFR})`, capRiaperta === 'text/characters' && capFR === 'numeric/off');
        await scrivi('CAP', '75001');
        await scrivi('Città', 'Paris');
        await scrivi('Via e numero civico', 'Rue Inventée 5');
        await salva();
        await chiusa();
        controlla('salvato: la consegna in Francia', /^Salvato/.test(await avviso(page)) && /Paris/.test(await page.textContent('.go-ordine')) && /Francia/.test(await page.textContent('.go-ordine')));
        await modifica('Cliente');
        await scrivi('Nome e cognome', 'Hans Beispiel Zwei');
        await salva();
        await chiusa();
        controlla('cliente salvato: il nome nuovo anche in cima', /Hans Beispiel Zwei/.test(await page.textContent('.g-testa')));
        // la nota scritta da un'altra persona
        await scheda('ordini/E-2026-000015', '.go-nota');
        await tocca(page.getByRole('button', { name: /^Cambia la nota «Il cliente passa/ }));
        await page.waitForSelector(FINESTRA);
        await scrivi('Nota', 'Il cliente passa venerdì.');
        await salva();
        await chiusa();
        const notaAltro = await page.textContent('.go-note');
        controlla('la nota di un\'altra persona cambiata: sotto resta chi l\'ha scritta', /Il cliente passa venerdì\./.test(notaAltro) && /Seconda persona/.test(notaAltro));
        await modifica('Misure della camicia');
        await scrivi('Polso (cm)', '30');
        await salva();
        await page.waitForTimeout(600);
        controlla(`polso fuori misura: l'errore sotto «Polso» («${await sotto('Polso (cm)')}»)`, !!(await sotto('Polso (cm)')));
        await scrivi('Polso (cm)', '11,5');
        await salva();
        await chiusa();
        const dettoM = await avviso(page);
        controlla(`misure salvate dal telefono: «${dettoM}»`, /^Salvato\. Taglia (non )?ricalcolata/.test(dettoM) && /11,5/.test(await page.textContent('.go-misure')));
        await tocca(page.getByRole('button', { name: /^Togli la nota «Il cliente passa venerdì/ }));
        await conferma(true);
        await page.waitForFunction(() => !/passa venerdì/.test(document.querySelector('.go-note')?.textContent || ''));
        controlla('nota tolta dal telefono', /Nota tolta/.test(await avviso(page)));
        controlla('scheda sul telefono: nessuna striscia di lato', await senzaStriscia(page));
        // ---------------------------------------------------- la scheda aperta da prima, e intanto il cliente paga (verifica del
        // 2026-12-09: l'ordine appena pagato si cancellava con la conferma di uno «da pagare»)
        await scheda('ordini/E-2026-000008', '.go-cancella');
        sqlBanco("UPDATE ordini SET stato = 'pagato', pagato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), pagamento = 'pi_finto_banco8', pagato_centesimi = totale_centesimi, email_pagamento = email, email_inviate = 1 WHERE numero = 'E-2026-000008'");
        await tocca(page.locator('.go-cancella'));
        const vista8 = await conferma(true);
        await page.waitForFunction(() => /appena cambiato/.test(document.querySelector('dialog.g-dialogo[open]')?.textContent || ''));
        const rifatta8 = await conferma(false);
        controlla(`la conferma di prima («${vista8.replace(/\s+/g, ' ').slice(0, 60)}…») non cancella: la domanda si rifà, «ora è pagato», con i 10 anni`, !/10 anni/.test(vista8)
          && rifatta8.includes('L\'ordine E-2026-000008 è appena cambiato: ora è pagato. Cancellarlo lo stesso?') && /vanno tenuti 10 anni per legge/.test(rifatta8) && !/non potrà più pagarlo/.test(rifatta8));
        controlla('… «Annulla»: l\'ordine c\'è ancora, la scheda ricaricata non dice più «Da pagare»', (await chiama(page, 'ordini/E-2026-000008')).stato === 200 && !/Da pagare/.test(await page.textContent('.g-testa')));
        await tocca(page.locator('.go-cancella'));
        const ancora8 = await conferma(true);
        await page.waitForFunction(() => location.hash === '#/ordini');
        controlla('… «Cancella» di nuovo: la domanda dei pagati, poi cancellato', ancora8.includes('Cancellare l\'ordine E-2026-000008?') && /10 anni/.test(ancora8)
          && /Ordine cancellato/.test(await avviso(page)) && (await chiama(page, 'ordini/E-2026-000008')).stato === 404);

        // un ordine di prova
        await scheda('ordini/E-2026-000018', '.go-cancella');
        await page.locator('.go-cancella').scrollIntoViewIfNeeded();
        await tocca(page.locator('.go-cancella'));
        const dp = await conferma(true);
        await page.waitForFunction(() => location.hash === '#/ordini');
        controlla('ordine di prova: «È un ordine di prova», cancellato, di nuovo l\'elenco', /È un ordine di prova/.test(dp) && /Ordine cancellato/.test(await avviso(page)) && (await chiama(page, 'ordini/E-2026-000018')).stato === 404);

        // ---------------------------------------------------- telefono: presa misure
        await scheda('richieste/12', 'button.go-modifica');
        await modifica('Dati');
        controlla('presa misure: giorno con il calendario, fascia da scegliere', (await casella('Giorno preferito (facoltativo)').getAttribute('type')) === 'date' && (await casella('Fascia oraria').evaluate((s) => s.tagName)) === 'SELECT');
        const ieri = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
        await casella('Giorno preferito (facoltativo)').fill(ieri);
        await scrivi('Telefono o WhatsApp', 'abc');
        await salva();
        await page.waitForTimeout(600);
        controlla(`giorno passato e telefono sbagliato: due errori sotto le caselle («${await sotto('Giorno preferito (facoltativo)')}», «${await sotto('Telefono o WhatsApp')}»)`,
          !!(await sotto('Giorno preferito (facoltativo)')) && !!(await sotto('Telefono o WhatsApp')));
        const fra = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
        await casella('Giorno preferito (facoltativo)').fill(fra);
        await scrivi('Telefono o WhatsApp', '333 000 0299');
        await salva();
        await chiusa();
        controlla('salvato dal telefono: il telefono nuovo nei tasti per rispondere', /^Salvato/.test(await avviso(page)) && /3330000299/.test(await page.$$eval('.go-richiesta a', (a) => a.map((x) => x.href).join(' '))));
        // un giorno già passato che non si cambia resta buono
        await scheda('richieste/9', 'button.go-modifica');
        await modifica('Dati');
        await scrivi('Note (facoltative)', 'Solo il venerdì pomeriggio.');
        await salva();
        await chiusa();
        controlla('presa misure di un giorno passato: le note si correggono lo stesso', /^Salvato/.test(await avviso(page)) && /Solo il venerdì pomeriggio/.test(await page.textContent('.go-richiesta')));
        // un rivenditore di prima del 28 novembre, con «Marchio» (diventato «Brand»): corretto il telefono, resta
        sqlBanco('UPDATE richieste SET dettagli = \'{"attivita":"","citta":"Bari","nazione":"Italia","interesse":["Rivenditore Endero"],"tipo_attivita":"Marchio"}\' WHERE id = 7');
        await scheda('richieste/7', 'button.go-modifica');
        await modifica('Dati');
        const sceltoPrima = await casella('Tipo di attività (facoltativo)').inputValue();
        await scrivi('Telefono o WhatsApp', '333 000 0777');
        await salva();
        await chiusa();
        const detto7 = await avviso(page);
        const d7 = JSON.parse(sqlBanco('SELECT dettagli FROM richieste WHERE id = 7')[0].dettagli);
        controlla(`rivenditore con «Marchio» (la finestra lo mostra scelto: «${sceltoPrima}»), corretto solo il telefono: «${detto7}», «Marchio» resta`, sceltoPrima === 'Marchio' && /^Salvato/.test(detto7)
          && d7.tipo_attivita === 'Marchio' && /Marchio/.test(await page.textContent('.go-richiesta')), JSON.stringify(d7));
        await scheda('richieste/12', '.go-cancella');
        await page.locator('.go-cancella').scrollIntoViewIfNeeded();
        await tocca(page.locator('.go-cancella'));
        const dr = await conferma(true);
        await page.waitForFunction(() => location.hash === '#/richieste');
        controlla('richiesta cancellata dal telefono', /Cancellare la richiesta di Ciro Mancini\?/.test(dr) && (await chiama(page, 'richieste/12')).stato === 404);
      }
      controlla('nessun errore nella pagina', errori.length === 0, errori.slice(0, 5).join('\n      '));
      await contesto.close();
    }
  } finally { await browser.close(); }
}

(async () => {
  await parteNode();
  if (!SOLO_NODE) await parteBrowser();
  console.log(`\n${passati} controlli passati, ${falliti} falliti`);
  process.exit(falliti ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
