// I codici sconto (proprietario, 2026-12-08: «Inserire sezione codice sconto»; poi li genera dal backoffice).
//
// Un codice sta nella tabella `codici` del database (db/codici.sql): tipo (percento, importo in centesimi, spedizione
// gratuita), acceso o spento, e i limiti scelti dal proprietario: scadenza (l'ultimo giorno buono, ora di Roma), numero
// di usi, spesa minima (sulle camicie scontate prima del codice), un uso per cliente (stessa email).
// Gli usi sono gli ordini con quel codice: quelli pagati e quelli che stanno per essere pagati (aperti da meno di
// PRENOTATO, così due clienti insieme non superano il limite). Un ordine con un codice si paga entro PAGA_ENTRO (la
// pagina di Stripe scade, quella di prova si rifiuta), un poco meno di PRENOTATO: un ordine che non conta più non si
// può più pagare (revisione del 2026-12-08: con la pagina di Stripe aperta un giorno intero, la stessa email usava
// due volte un codice «uno per cliente»). E l'ordine prende il codice con una scrittura sola che riconta gli usi
// (prenotaCodice): due ordini mandati insieme non lo usano due volte. Gli ordini ancora da pagare dello stesso cliente
// con lo stesso codice (lasciati tornando indietro dalla pagina di pagamento) si annullano, chiudendo prima la loro
// pagina di Stripe: così il codice torna suo (liberaVecchi). Gli ordini del pagamento di prova contano come usi solo
// finché il sito è in prova: con Stripe vero, no. Gli usi contano solo gli ordini fatti da quando il codice esiste
// (ordini.creato >= codici.creato, tutti e due nello stesso formato ISO): un codice tolto dal backoffice e ricreato con
// lo stesso nome riparte da zero, senza gli usi del vecchio (proprietario, 2026-12-09: «Tutto… può essere…
// cancellato»). Il conto dei soldi lo fa src/configuratore/ordine.mjs (conti), uguale in pagina e qui: questo modulo
// dice solo se il codice c'è e vale, e com'è fatto.
//
// POST /api/codice { codice, email } → { ok: true, codice: { codice, tipo, valore, minimo } } oppure { ok: false, errore }
// (errore: non_valido, scaduto, esaurito, troppi, rete). «Un uso per cliente» si guarda solo con l'ordine, dopo
// l'antispam: qui direbbe a chiunque se un indirizzo email ha già ordinato (revisione del 2026-12-08). Senza antispam:
// per non provarli tutti a raffica, al più TENTATIVI prove ogni dieci minuti dallo stesso indirizzo di rete (tabella
// `tentativi`, che il cron svuota); le prove fatte con l'ordine contano anche loro.

import { normaleCodice, FORMA_CODICE } from '../src/configuratore/ordine.mjs';
import { oggiInItalia } from '../src/controlli.mjs';

export const TIPI_CODICE = ['percento', 'importo', 'spedizione'];
const PRENOTATO = '45 minutes';       // un ordine da pagare tiene il suo codice per tre quarti d'ora
export const PAGA_ENTRO = 31 * 60;    // secondi per pagare un ordine con un codice (Stripe ne vuole almeno 30)
export const TENTATIVI = 20;          // prove di codici ogni dieci minuti dallo stesso indirizzo di rete
const FINESTRA = 10 * 60 * 1000;
const PESO_MASSIMO = 2048;
const BASE = { 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' };
const json = (dati, status = 200) => Response.json(dati, { status, headers: BASE });

/** Il pagamento di prova (worker/ordine.mjs): acceso senza la chiave di Stripe e con PAGAMENTO_PROVA = "1". */
export const pagamentoDiProva = (env) => !env.STRIPE_SECRET_KEY && String(env.PAGAMENTO_PROVA || '') === '1';

/**
 * Chi usa un codice, per «un uso per cliente»: l'email in minuscolo, senza la parte dopo il «+» (mario+2@… arriva
 * nella stessa casella di mario@…) e, per Gmail, senza i punti (mario.rossi e mariorossi sono la stessa casella).
 * Interpretazione nostra di «stessa email» (revisione del 2026-12-08), da far vedere al proprietario.
 */
export function chiaveCliente(email) {
  const e = String(email || '').trim().toLowerCase();
  const at = e.lastIndexOf('@');
  if (at < 1) return e;
  let [nome, dominio] = [e.slice(0, at), e.slice(at + 1)];
  nome = nome.split('+')[0];
  if (dominio === 'googlemail.com') dominio = 'gmail.com';
  if (dominio === 'gmail.com') nome = nome.replace(/\./g, '');
  return nome ? `${nome}@${dominio}` : e;
}

/**
 * Gli usi di un codice che contano: ordini pagati (con Stripe vero, non quelli del pagamento di prova), o da pagare
 * aperti da poco. `p`: il nome della tabella.
 */
// (con le chiavi vere di Stripe non contano nemmeno gli ordini pagati con le sue chiavi di prova, la cui pagina comincia
// con cs_test_: un codice provato prima di accendere il pagamento vero non resta esaurito: verifica del 2026-12-08)
const conta = (p, prova, vero = false) => `((${p}stato = 'pagato'${prova ? '' : ` AND ${p}pagamento <> 'prova'`}${vero ? ` AND COALESCE(${p}sessione, '') NOT LIKE 'cs\\_test\\_%' ESCAPE '\\'` : ''}) OR (${p}stato = 'da_pagare' AND ${p}creato > strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-${PRENOTATO}')))`;
/** Vero con le chiavi vere di Stripe (sk_live_, o rk_live_ con permessi ridotti). */
const stripeVero = (env) => /^(sk|rk)_live_/.test(String(env.STRIPE_SECRET_KEY || ''));

/**
 * Legge un codice e dice se vale adesso. { codice: { codice, tipo, valore, minimo } } oppure { errore }.
 * `email`: chi lo usa. I suoi ordini ancora da pagare con questo codice non contano fra gli usi (con l'ordine nuovo si
 * annullano: liberaVecchi). Con `cliente` si guarda anche «un uso per cliente» (solo dopo l'antispam).
 */
export async function leggiCodice(env, valore, { email = '', adesso = Date.now(), cliente = false } = {}) {
  const c = normaleCodice(valore);
  if (!c || !FORMA_CODICE.test(c)) return { errore: 'non_valido' };
  if (!env.DB) return { errore: 'non_valido' };
  try {
    const r = await env.DB.prepare(
      'SELECT codice, tipo, valore, attivo, scadenza, usi_massimi, spesa_minima, uno_per_cliente, creato FROM codici WHERE codice = ?'
    ).bind(c).first();
    if (!r || !r.attivo || !TIPI_CODICE.includes(r.tipo)) return { errore: 'non_valido' };
    if (r.scadenza && oggiInItalia(new Date(adesso)) > r.scadenza) return { errore: 'scaduto' };
    const limite = Number.isInteger(r.usi_massimi) && r.usi_massimi > 0 ? r.usi_massimi : null;
    const chi = chiaveCliente(email);
    const suo = cliente && r.uno_per_cliente && chi;
    if (limite || suo) {
      // (gli ordini da pagare di chi lo sta usando non contano: sono suoi, e con l'ordine nuovo si annullano)
      const u = await env.DB.prepare(
        `SELECT COALESCE(SUM(CASE WHEN stato = 'da_pagare' AND chiave_email = ?1 AND ?1 <> '' THEN 0 ELSE 1 END), 0) AS tutti,
                COALESCE(SUM(CASE WHEN stato = 'pagato' AND chiave_email = ?1 AND ?1 <> '' THEN 1 ELSE 0 END), 0) AS suoi
           FROM ordini WHERE codice = ?2 AND creato >= ?3 AND ${conta('', pagamentoDiProva(env), stripeVero(env))}`
      ).bind(chi, c, String(r.creato || '')).first();
      if (limite && Number(u?.tutti || 0) >= limite) return { errore: 'esaurito' };
      if (suo && Number(u?.suoi || 0) > 0) return { errore: 'usato' };
    }
    return { codice: { codice: r.codice, tipo: r.tipo, valore: Number(r.valore) || 0, minimo: Number(r.spesa_minima) || 0 } };
  } catch (errore) {
    console.error('codice sconto non letto', String(errore?.message || errore));
    return { errore: 'rete' };
  }
}

/**
 * L'ordine `id` (appena salvato, senza codice) prende il codice `codice` per il cliente `chiave` (chiaveEmail), solo se
 * è ancora acceso, non esaurito e non già usato da lui: il controllo e la scrittura sono una istruzione sola, e D1 le
 * scrive una alla volta. Vero se l'ha preso; falso se un altro ordine è arrivato prima (l'ordine va annullato).
 */
export async function prenotaCodice(env, id, codice, chiave) {
  const prova = pagamentoDiProva(env), vero = stripeVero(env);
  const r = await env.DB.prepare(
    `UPDATE ordini SET codice = ?1, chiave_email = ?2 WHERE id = ?3 AND EXISTS (
       SELECT 1 FROM codici k WHERE k.codice = ?1 AND k.attivo = 1
         AND (k.usi_massimi IS NULL OR k.usi_massimi <= 0
           OR (SELECT COUNT(*) FROM ordini u WHERE u.codice = ?1 AND u.creato >= k.creato AND ${conta('u.', prova, vero)}) < k.usi_massimi)
         AND (k.uno_per_cliente = 0 OR ?2 = ''
           OR NOT EXISTS (SELECT 1 FROM ordini u WHERE u.codice = ?1 AND u.chiave_email = ?2 AND u.creato >= k.creato AND ${conta('u.', prova, vero)})))`
  ).bind(codice, chiave, id).run();
  return Number(r?.meta?.changes || 0) > 0;
}

/**
 * Gli ordini ancora da pagare del cliente `chiave` con il codice `codice` (lasciati tornando indietro dalla pagina di
 * pagamento, o aperti in un'altra scheda): si annullano, così il codice torna suo per l'ordine nuovo. Con Stripe prima
 * si chiude la loro pagina di pagamento (`scadi(sessione)`, vero se chiusa): se non si chiude (già pagata) l'ordine
 * resta e conta. Un ordine senza sessione la sta ancora aprendo: resta anche lui.
 */
export async function liberaVecchi(env, codice, chiave, { scadi = async () => false } = {}) {
  if (!codice || !chiave) return;
  const { results = [] } = await env.DB.prepare(
    "SELECT id, sessione FROM ordini WHERE codice = ? AND chiave_email = ? AND stato = 'da_pagare'"
  ).bind(codice, chiave).all();
  for (const r of results) {
    if (!r.sessione) continue;
    if (!r.sessione.startsWith('prova:') && !(await scadi(r.sessione))) continue;
    await env.DB.prepare("UPDATE ordini SET stato = 'annullato', aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ? AND stato = 'da_pagare'").bind(r.id).run();
  }
}

/** Vero se l'ordine `riga` (dal database) ha un codice e il suo tempo per pagare è finito (PAGA_ENTRO). */
export function codiceScaduto(riga, adesso = Date.now()) {
  if (!riga?.codice) return false;
  const creato = Date.parse(riga.creato);
  return Number.isFinite(creato) && adesso - creato > PAGA_ENTRO * 1000;
}

/**
 * Una chiave per l'indirizzo di rete, che non lo scrive in chiaro e cambia ogni giorno: un HMAC con un segreto del
 * Worker (senza il segreto, dalla chiave non si risale all'indirizzo provandoli tutti).
 */
async function chiaveRete(env, ip, adesso) {
  return impronta(env, `codice:${new Date(adesso).toISOString().slice(0, 10)}:${ip}`);
}

/** L'impronta di un testo (24 cifre esadecimali): un HMAC con un segreto del Worker. La usano anche i suggerimenti di
 *  indirizzo (worker/indirizzo.mjs) per contare le richieste di una rete senza scriverne l'indirizzo. */
export async function impronta(env, testo) {
  const enc = new TextEncoder();
  const segreto = String(env.TURNSTILE_SECRET || env.RESEND_API_KEY || env.STRIPE_SECRET_KEY || 'endero-codici');
  const k = await crypto.subtle.importKey('raw', enc.encode(segreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(testo)));
  return [...h.slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * L'indirizzo di rete da contare: con IPv6 la sua rete /64 (le prime quattro parti), che una casa o un telefono hanno
 * tutta per sé: chi cambia indirizzo dentro la sua rete a ogni prova non supera il limite (verifica del 2026-12-08).
 */
export function reteDi(ip) {
  const x = String(ip || '').trim().toLowerCase();
  if (!x.includes(':')) return x;
  const [testa, coda = ''] = x.split('::');
  const a = testa ? testa.split(':') : [];
  const b = coda ? coda.split(':') : [];
  const tutte = x.includes('::') ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : a;
  return `${tutte.slice(0, 4).map((p) => (p || '0').replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

/** Vero se da questo indirizzo di rete sono arrivate troppe prove negli ultimi dieci minuti (e conta questa). */
export async function troppiTentativi(env, request, adesso = Date.now()) {
  const ip = reteDi(request.headers.get('CF-Connecting-IP') || '');
  if (!ip || !env.DB) return false;
  try {
    const finestra = Math.floor(adesso / FINESTRA);
    const r = await env.DB.prepare(
      'INSERT INTO tentativi (chiave, finestra, n) VALUES (?, ?, 1) ON CONFLICT (chiave, finestra) DO UPDATE SET n = n + 1 RETURNING n'
    ).bind(await chiaveRete(env, ip, adesso), finestra).first();
    return Number(r?.n || 0) > TENTATIVI;
  } catch (errore) {
    // senza la tabella (database non aggiornato) si va avanti senza limite, ma resta nei registri
    console.error('tentativi non contati', String(errore?.message || errore));
    return false;
  }
}

/** Il cron: via le prove più vecchie di un'ora. */
export function dimenticaTentativi(DB, adesso = Date.now()) {
  if (!DB) return Promise.resolve();
  return DB.prepare('DELETE FROM tentativi WHERE finestra < ?').bind(Math.floor(adesso / FINESTRA) - 6).run();
}

/** POST /api/codice: il cliente prova un codice al passo Pagamento. */
export async function provaCodice(request, env) {
  if (request.method !== 'POST') return new Response('Metodo non consentito', { status: 405, headers: { ...BASE, Allow: 'POST' } });
  const origine = request.headers.get('Origin');
  if (origine && origine !== new URL(request.url).origin) return json({ ok: false, errore: 'non_valido' }, 403);
  if (Number(request.headers.get('Content-Length') || 0) > PESO_MASSIMO) return json({ ok: false, errore: 'non_valido' }, 413);
  let corpo;
  try {
    const grezzo = await request.text();
    if (grezzo.length > PESO_MASSIMO) return json({ ok: false, errore: 'non_valido' }, 413);
    corpo = JSON.parse(grezzo);
    if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) throw new Error('non è un oggetto');
  } catch {
    return json({ ok: false, errore: 'non_valido' }, 400);
  }
  const valore = typeof corpo.codice === 'string' ? corpo.codice.slice(0, 64) : '';
  const email = typeof corpo.email === 'string' ? corpo.email.slice(0, 160) : '';
  if (await troppiTentativi(env, request)) return json({ ok: false, errore: 'troppi' }, 429);
  const x = await leggiCodice(env, valore, { email });
  if (x.errore) return json({ ok: false, errore: x.errore }, x.errore === 'rete' ? 503 : 200);
  return json({ ok: true, codice: x.codice });
}
