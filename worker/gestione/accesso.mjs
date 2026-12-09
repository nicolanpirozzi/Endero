// Entrare nel backoffice (proprietario, 2026-12-08: «email e otp»; «si resta dentro 30 giorni su quel telefono o
// computer»). Si scrive l'email; se è tra chi può entrare (tabella `gestori`) arriva un codice di 6 cifre che vale 10
// minuti e 5 tentativi; con il codice giusto il Worker apre una sessione che dura 30 giorni dall'ultimo uso (un gettone
// casuale nel cookie, la sua impronta nel database).
//
// Da fuori non si deve capire quali email possono entrare: per ogni email, che possa entrare o no, il Worker fa le
// stesse letture e scritture e dà la stessa risposta (anche «aspetta un minuto», «codice sbagliato», «scaduto»); a
// un'email che non può entrare va un codice che non vale mai. L'email con il codice parte dopo la risposta
// (ctx.waitUntil), così nemmeno il tempo di risposta lo dice (revisione del 2026-12-09).
//
// I limiti, contro chi prova a indovinare i codici o a consumare le email del sito (revisione del 2026-12-09):
//   - un codice nuovo alla stessa email non prima di un minuto;
//   - al più SBAGLI_AL_GIORNO codici sbagliati al giorno per email: poi fino al giorno dopo non si entra (non si
//     azzerano con un codice nuovo);
//   - al più CODICI_AL_GIORNO codici mandati al giorno, a tutti insieme: oltre non ne parte nessuno fino al giorno dopo
//     (lo dice il registro);
//   - se l'email non parte, il codice non vale;
//   - al più PER_RETE richieste in dieci minuti dallo stesso indirizzo di rete.
// I conti del giorno stanno nella tabella `tentativi` (quella dei codici sconto) con la finestra GIORNI + il giorno.
//
// Segreto del Worker, mai nel repository: GESTIONE_SEGRETO (la chiave delle impronte dei codici). Le email di chi entra
// stanno solo nel database (tabella `gestori`).
import { json, errore, corpoJson, testo, sha256, hmac, uguali, registra } from './base.mjs';
import { manda } from '../email.mjs';
import { emailCodice } from '../posta.mjs';
import { giornoInItalia } from '../../src/parti/orari.mjs';

export const COOKIE = '__Host-gestione';
export const DURATA = 30 * 24 * 3600 * 1000;      // la sessione, dall'ultimo uso
const RINNOVA = 24 * 3600 * 1000;                  // la scadenza della sessione si sposta avanti al più una volta al giorno
const VALE = 10 * 60 * 1000;                       // il codice
const TENTATIVI = 5;                               // codici sbagliati prima di doverne chiedere un altro
const DI_NUOVO = 60 * 1000;                        // un codice nuovo alla stessa email non prima di un minuto
const FINESTRA = 10 * 60 * 1000;                   // le richieste dallo stesso indirizzo di rete…
const PER_RETE = 20;                               // …al più tante in dieci minuti
export const SBAGLI_AL_GIORNO = 20;                // codici sbagliati in un giorno per email
export const CODICI_AL_GIORNO = 30;                // codici mandati in un giorno, a tutti insieme
// La finestra dei conti del giorno nella tabella `tentativi`: GIORNI + i giorni dal 1970. È molto più grande delle
// finestre di dieci minuti (oggi circa 3 milioni), così la pulizia di quelle (worker/codici.mjs) non la tocca: i conti
// del giorno li toglie puliziaAccessi, il giorno dopo.
const GIORNI = 1e9;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// le frasi per chi entra
const TROPPE = 'Troppi tentativi. Riprova tra qualche minuto.';
const ASPETTA = 'Aspetta un minuto, poi chiedine un altro.';
const OGGI_NO = 'Troppi codici sbagliati per oggi. Riprova domani.';
const SBAGLIATO = 'Codice sbagliato, riprova.';
const FINITI = 'Codice sbagliato troppe volte: chiedine un altro.';
const SCADUTO = 'Il codice è scaduto: chiedine un altro.';

const minuscola = (v) => testo(v, 160).toLowerCase();

/** Il gettone nel cookie della richiesta, o ''. */
function gettone(request) {
  const c = request.headers.get('Cookie') || '';
  const m = c.split(/;\s*/).find((x) => x.startsWith(COOKIE + '='));
  return m ? m.slice(COOKIE.length + 1) : '';
}
const cookie = (valore, durataSecondi) => `${COOKIE}=${valore}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${durataSecondi}`;

/**
 * Chi è entrato ({ email, nome, chiave, scade, rinnovata }), o null. La sessione dura 30 giorni dall'ultimo uso: usata
 * a un giorno o più dall'ultimo rinnovo, la scadenza si sposta a 30 giorni da ora (`rinnovata`: anche il cookie va
 * rimandato, con cookieSessione).
 */
export async function sessione(request, env, ora = Date.now()) {
  const g = gettone(request);
  if (!/^[0-9a-f]{64}$/.test(g)) return null;
  const chiave = await sha256(g);
  const r = await env.DB.prepare('SELECT s.email, s.scade, s.visto, g.nome FROM sessioni s JOIN gestori g ON g.email = s.email AND g.attivo = 1 WHERE s.chiave = ?').bind(chiave).first();
  if (!r || r.scade <= ora) return null;
  let scade = r.scade, rinnovata = false;
  if (ora - r.visto >= RINNOVA) {
    rinnovata = await env.DB.prepare('UPDATE sessioni SET visto = ?, scade = ? WHERE chiave = ?').bind(ora, ora + DURATA, chiave).run().then(() => true, () => false);
    if (rinnovata) scade = ora + DURATA;
  }
  return { email: r.email, nome: r.nome || '', chiave, scade, rinnovata };
}

/** Il cookie della sessione della richiesta, con la scadenza della sessione (dopo un rinnovo, o per rimetterlo in pari). */
export function cookieSessione(request, io, ora = Date.now()) {
  return cookie(gettone(request), Math.max(0, Math.floor((io.scade - ora) / 1000)));
}

/** Troppe richieste dallo stesso indirizzo di rete (tabella `tentativi`, come per i codici sconto, con un'altra chiave). */
async function troppe(env, request, ora) {
  const ip = request.headers.get('CF-Connecting-IP') || '';
  if (!ip || !env.GESTIONE_SEGRETO) return false;
  const finestra = Math.floor(ora / FINESTRA);
  const chiave = 'g:' + (await hmac(env.GESTIONE_SEGRETO, 'rete:' + ip)).slice(0, 32);
  const r = await env.DB.prepare('INSERT INTO tentativi (chiave, finestra, n) VALUES (?, ?, 1) ON CONFLICT (chiave, finestra) DO UPDATE SET n = n + 1 RETURNING n').bind(chiave, finestra).first();
  return (r?.n || 0) > PER_RETE;
}

/** La finestra del giorno di Roma di `ora`, per i conti del giorno. */
const oggi = (ora) => GIORNI + Math.round(Date.parse(`${giornoInItalia(ora)}T00:00:00Z`) / 864e5);

/** Un conto del giorno (tabella `tentativi`): con `piu` lo cambia e dà il valore nuovo, senza lo legge. */
async function contoDelGiorno(env, chiave, ora, piu = 0) {
  const finestra = oggi(ora);
  if (!piu) return (await env.DB.prepare('SELECT n FROM tentativi WHERE chiave = ? AND finestra = ?').bind(chiave, finestra).first())?.n || 0;
  const r = await env.DB.prepare('INSERT INTO tentativi (chiave, finestra, n) VALUES (?1, ?2, max(0, ?3)) ON CONFLICT (chiave, finestra) DO UPDATE SET n = max(0, n + ?3) RETURNING n').bind(chiave, finestra, piu).first();
  return r?.n || 0;
}
// le chiavi dei conti: gli sbagli di un'email (senza scriverla in chiaro) e i codici mandati a tutti
const chiaveSbagli = async (env, email) => 'g:s:' + (await hmac(env.GESTIONE_SEGRETO, 'sbagli:' + email)).slice(0, 32);
const CHIAVE_CODICI = 'g:codici';

/** Il codice di 6 cifre (sempre 6, anche se comincia con zeri). */
function seiCifre() {
  const b = new Uint32Array(1);
  // (si scartano i numeri oltre il multiplo di un milione, così ogni codice ha la stessa probabilità)
  do crypto.getRandomValues(b); while (b[0] >= 4294000000);
  return String(b[0] % 1000000).padStart(6, '0');
}
/** 32 cifre esadecimali a caso. */
function casuale() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

// (l'email con il codice sta in worker/posta.mjs: la stessa per endero.men e per il sito di prova)

/** Manda il codice: con il servizio di posta di endero.men (il sito di prova, `POSTA`) o con Resend. */
async function mandaCodice(env, email, codice) {
  if (env.POSTA?.codiceGestione) return env.POSTA.codiceGestione(email, codice);
  if (env.RESEND_API_KEY) {
    const e = emailCodice(codice);
    return manda(env, { a: [email], oggetto: e.oggetto, testo: e.testo, html: e.html });
  }
  // sul computer (wrangler dev, GESTIONE_LOCALE = "1") il codice si legge nei registri
  if (String(env.GESTIONE_LOCALE || '') === '1') { console.log(`codice per ${email}: ${codice}`); return true; }
  return false;
}

/**
 * Dopo la risposta: il codice parte se non si è passato il tetto del giorno. Se non parte (tetto, o l'email non va),
 * il codice non vale più: la sua impronta diventa una che nessun codice dà.
 */
async function spedisci(env, email, codice, impronta, ora) {
  let partito = false;
  try {
    const n = await contoDelGiorno(env, CHIAVE_CODICI, ora, 1);
    if (n > CODICI_AL_GIORNO) {
      // (una riga sola nel registro, la prima volta: il proprietario vede perché oggi il codice non arriva)
      if (n === CODICI_AL_GIORNO + 1) await registra(env, email, { cosa: 'accesso', frase: 'Troppi codici chiesti oggi: fino a domani non ne partono altri' });
    } else {
      partito = await mandaCodice(env, email, codice).catch((e) => { console.error('codice non partito', String(e?.message || e)); return false; });
    }
  } catch (e) {
    console.error('codice non mandato', String(e?.message || e));
  }
  if (partito) return;
  await env.DB.prepare('UPDATE accessi SET impronta = ? WHERE email = ? AND impronta = ?').bind(await hmac(env.GESTIONE_SEGRETO, `spento:${casuale()}`), email, impronta).run()
    .catch((e) => console.error('codice non spento', String(e?.message || e)));
}

/** POST /gestione/api/accesso/codice { email } */
async function chiediCodice(request, env, ora, ctx) {
  const d = await corpoJson(request);
  const email = minuscola(d?.email);
  if (!EMAIL.test(email)) return errore('Scrivi la tua email.', 422, 'email');
  if (await troppe(env, request, ora)) return errore(TROPPE, 429);
  // da qui le stesse letture e scritture, e la stessa risposta, per ogni email
  const g = await env.DB.prepare('SELECT email FROM gestori WHERE email = ? AND attivo = 1').bind(email).first();
  const prima = await env.DB.prepare('SELECT creato FROM accessi WHERE email = ?').bind(email).first();
  // (`appena`: un codice è appena partito e vale ancora; la pagina ricaricata passa comunque al passo del codice)
  if (prima && ora - prima.creato < DI_NUOVO) return errore(ASPETTA, 429, 'appena');
  if (await contoDelGiorno(env, await chiaveSbagli(env, email), ora) >= SBAGLI_AL_GIORNO) return errore(OGGI_NO, 429);
  const codice = seiCifre();
  // (a un'email che non può entrare, l'impronta di un codice che nessuno conosce: ogni codice scritto è sbagliato)
  const impronta = await hmac(env.GESTIONE_SEGRETO, g ? `${email}:${codice}` : `nessuno:${casuale()}`);
  await env.DB.prepare('INSERT INTO accessi (email, impronta, scade, tentativi, creato) VALUES (?1, ?2, ?3, 0, ?4) ON CONFLICT (email) DO UPDATE SET impronta = ?2, scade = ?3, tentativi = 0, creato = ?4')
    .bind(email, impronta, ora + VALE, ora).run();
  if (g) {
    const lavoro = spedisci(env, email, codice, impronta, ora);
    if (ctx?.waitUntil) ctx.waitUntil(lavoro); else await lavoro;
  }
  return json({ ok: true });
}

/** POST /gestione/api/accesso/entra { email, codice } */
async function entra(request, env, ora, ctx) {
  const d = await corpoJson(request);
  const email = minuscola(d?.email);
  const codice = String(d?.codice ?? '').replace(/\D/g, '');
  if (await troppe(env, request, ora)) return errore(TROPPE, 429);
  if (!EMAIL.test(email)) return errore('Scrivi la tua email.', 422, 'email');
  if (codice.length !== 6) return errore('Il codice ha 6 cifre.', 422, 'codice');
  const sbagli = await chiaveSbagli(env, email);
  if (await contoDelGiorno(env, sbagli, ora) >= SBAGLI_AL_GIORNO) return errore(OGGI_NO, 429, 'codice');
  const a = await env.DB.prepare('SELECT impronta, scade, tentativi FROM accessi WHERE email = ?').bind(email).first();
  if (!a || a.scade <= ora) return errore(SCADUTO, 422, 'codice');
  if (a.tentativi >= TENTATIVI) return errore(FINITI, 422, 'codice');
  // il tentativo si conta prima di guardare il codice: due richieste insieme non ne fanno uno solo
  const conto = await env.DB.prepare('UPDATE accessi SET tentativi = tentativi + 1 WHERE email = ? AND tentativi < ? RETURNING tentativi').bind(email, TENTATIVI).first();
  if (!conto) return errore(FINITI, 422, 'codice');
  // e lo sbaglio del giorno, che si toglie se il codice è giusto
  const nGiorno = await contoDelGiorno(env, sbagli, ora, 1);
  if (nGiorno > SBAGLI_AL_GIORNO) return errore(OGGI_NO, 429, 'codice');
  if (!uguali(a.impronta, await hmac(env.GESTIONE_SEGRETO, `${email}:${codice}`))) {
    if (nGiorno === SBAGLI_AL_GIORNO) {
      // (nel registro, dopo la risposta e solo per chi può entrare: oggi qualcuno ha sbagliato troppe volte)
      const segna = env.DB.prepare('SELECT email FROM gestori WHERE email = ?').bind(email).first()
        .then((x) => x && registra(env, email, { cosa: 'accesso', frase: 'Troppi codici sbagliati oggi: fino a domani non si entra' })).catch(() => {});
      if (ctx?.waitUntil) ctx.waitUntil(segna); else await segna;
      return errore(OGGI_NO, 429, 'codice');
    }
    return errore(conto.tentativi >= TENTATIVI ? FINITI : SBAGLIATO, 422, 'codice');
  }
  await contoDelGiorno(env, sbagli, ora, -1);
  const g = await env.DB.prepare('SELECT email, nome FROM gestori WHERE email = ? AND attivo = 1').bind(email).first();
  if (!g) return errore(SBAGLIATO, 422, 'codice');
  // il codice vale una volta sola
  const via = await env.DB.prepare('DELETE FROM accessi WHERE email = ? AND impronta = ?').bind(email, a.impronta).run();
  if (!via.meta?.changes) return errore(SCADUTO, 422, 'codice');
  const nuovo = [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, '0')).join('');
  await env.DB.prepare('INSERT INTO sessioni (chiave, email, creata, scade, visto) VALUES (?, ?, ?, ?, ?)').bind(await sha256(nuovo), email, ora, ora + DURATA, ora).run();
  await env.DB.prepare('UPDATE gestori SET ultimo_accesso = ? WHERE email = ?').bind(new Date(ora).toISOString(), email).run();
  await registra(env, email, { cosa: 'accesso', frase: 'È entrato' });
  return json({ ok: true, email, nome: g.nome || '', prova: String(env.SITO_DI_PROVA || '') === '1' }, 200, { 'Set-Cookie': cookie(nuovo, DURATA / 1000) });
}

/** Le API dell'accesso: codice, entra (senza sessione), esci e io (con). `ctx`: per mandare il codice dopo la risposta. */
export async function apiAccesso(request, env, parte, ctx = null, ora = Date.now()) {
  if (!env.GESTIONE_SEGRETO && String(env.GESTIONE_LOCALE || '') !== '1') return errore('La gestione non è ancora attiva.', 503);
  if (!env.GESTIONE_SEGRETO) env = { ...env, GESTIONE_SEGRETO: 'solo-sul-computer' };
  if (parte === 'codice' && request.method === 'POST') return chiediCodice(request, env, ora, ctx);
  if (parte === 'entra' && request.method === 'POST') return entra(request, env, ora, ctx);
  const io = await sessione(request, env, ora);
  // (prova: il sito di prova, SITO_DI_PROVA: il backoffice lo dice in cima, così non si scambia per endero.men)
  // (e il cookie con la scadenza della sessione: la pagina chiede «io» a ogni apertura, così il cookie resta in pari)
  if (parte === 'io') return io ? json({ ok: true, email: io.email, nome: io.nome, prova: String(env.SITO_DI_PROVA || '') === '1' }, 200, { 'Set-Cookie': cookieSessione(request, io, ora) }) : errore('Entra con la tua email.', 401);
  if (parte === 'esci' && request.method === 'POST') {
    if (io) await env.DB.prepare('DELETE FROM sessioni WHERE chiave = ?').bind(io.chiave).run();
    return json({ ok: true }, 200, { 'Set-Cookie': cookie('', 0) });
  }
  return errore('Non trovato.', 404);
}

/** Pulizia (dal cron): via le sessioni scadute, i codici scaduti, le prove vecchie e i conti dei giorni passati. */
export async function puliziaAccessi(env, ora = Date.now()) {
  await env.DB.prepare('DELETE FROM sessioni WHERE scade <= ?').bind(ora).run();
  await env.DB.prepare('DELETE FROM accessi WHERE scade <= ?').bind(ora - 3600 * 1000).run();
  await env.DB.prepare('DELETE FROM tentativi WHERE finestra >= ? AND finestra < ?').bind(GIORNI, oggi(ora)).run();
}
