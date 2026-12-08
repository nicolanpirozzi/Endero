// Entrare nel backoffice (proprietario, 2026-12-08: «email e otp»; «si resta dentro 30 giorni su quel telefono o
// computer»). Si scrive l'email; se è tra chi può entrare (tabella `gestori`) arriva un codice di 6 cifre che vale 10
// minuti e 5 tentativi; con il codice giusto il Worker apre una sessione di 30 giorni (un gettone casuale nel cookie,
// la sua impronta nel database). La risposta alla richiesta del codice è sempre la stessa: da fuori non si capisce
// quali email possono entrare.
//
// Segreto del Worker, mai nel repository: GESTIONE_SEGRETO (la chiave delle impronte dei codici). Le email di chi entra
// stanno solo nel database (tabella `gestori`).
import { json, errore, corpoJson, testo, sha256, hmac, uguali, registra } from './base.mjs';
import { manda } from '../email.mjs';

export const COOKIE = '__Host-gestione';
export const DURATA = 30 * 24 * 3600 * 1000;      // la sessione
const VALE = 10 * 60 * 1000;                       // il codice
const TENTATIVI = 5;                               // codici sbagliati prima di doverne chiedere un altro
const DI_NUOVO = 60 * 1000;                        // un codice nuovo alla stessa email non prima di un minuto
const FINESTRA = 10 * 60 * 1000;                   // le richieste dallo stesso indirizzo di rete…
const PER_RETE = 20;                               // …al più tante in dieci minuti
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const minuscola = (v) => testo(v, 160).toLowerCase();

/** Il gettone nel cookie della richiesta, o ''. */
function gettone(request) {
  const c = request.headers.get('Cookie') || '';
  const m = c.split(/;\s*/).find((x) => x.startsWith(COOKIE + '='));
  return m ? m.slice(COOKIE.length + 1) : '';
}
const cookie = (valore, durataSecondi) => `${COOKIE}=${valore}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${durataSecondi}`;

/** Chi è entrato ({ email, nome }), o null. Rinnova `visto` al più una volta l'ora. */
export async function sessione(request, env, ora = Date.now()) {
  const g = gettone(request);
  if (!/^[0-9a-f]{64}$/.test(g)) return null;
  const chiave = await sha256(g);
  const r = await env.DB.prepare('SELECT s.email, s.scade, s.visto, g.nome FROM sessioni s JOIN gestori g ON g.email = s.email AND g.attivo = 1 WHERE s.chiave = ?').bind(chiave).first();
  if (!r || r.scade <= ora) return null;
  if (ora - r.visto > 3600 * 1000) await env.DB.prepare('UPDATE sessioni SET visto = ? WHERE chiave = ?').bind(ora, chiave).run().catch(() => {});
  return { email: r.email, nome: r.nome || '', chiave };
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

/** Il codice di 6 cifre (sempre 6, anche se comincia con zeri). */
function seiCifre() {
  const b = new Uint32Array(1);
  // (si scartano i numeri oltre il multiplo di un milione, così ogni codice ha la stessa probabilità)
  do crypto.getRandomValues(b); while (b[0] >= 4294000000);
  return String(b[0] % 1000000).padStart(6, '0');
}

/** L'email con il codice: breve, con il codice grande. */
export function emailCodice(codice) {
  const oggetto = `Il tuo codice per entrare: ${codice}`;
  const testo = `Il tuo codice per entrare nella gestione del sito Endero è ${codice}.\n\nVale 10 minuti. Se non l'hai chiesto tu, ignora questa email.\n\nEndero`;
  const html = `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${oggetto}</title></head>
<body style="margin:0;padding:0;background:#faf9f7;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf9f7;"><tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:16px;">
<tr><td style="padding:28px 32px 0;font-family:Helvetica,Arial,sans-serif;font-size:13px;letter-spacing:0.24em;font-weight:700;color:#0f285e;">ENDERO · GESTIONE</td></tr>
<tr><td style="padding:16px 32px 0;font-family:Helvetica,Arial,sans-serif;font-size:15px;line-height:22px;color:#0f285e;">Il tuo codice per entrare:</td></tr>
<tr><td style="padding:12px 32px;font-family:Helvetica,Arial,sans-serif;font-size:36px;line-height:44px;letter-spacing:0.3em;font-weight:700;color:#0f285e;">${codice}</td></tr>
<tr><td style="padding:0 32px 28px;font-family:Helvetica,Arial,sans-serif;font-size:13px;line-height:20px;color:#5b6b8c;">Vale 10 minuti. Se non l'hai chiesto tu, ignora questa email.</td></tr>
</table></td></tr></table></body></html>`;
  return { oggetto, testo, html };
}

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

/** POST /gestione/api/accesso/codice { email } */
async function chiediCodice(request, env, ora) {
  const d = await corpoJson(request);
  const email = minuscola(d?.email);
  if (!EMAIL.test(email)) return errore('Scrivi la tua email.', 422, 'email');
  if (await troppe(env, request, ora)) return errore('Troppi tentativi. Riprova tra qualche minuto.', 429);
  const fatto = json({ ok: true });
  const g = await env.DB.prepare('SELECT email FROM gestori WHERE email = ? AND attivo = 1').bind(email).first();
  if (!g) return fatto;
  const prima = await env.DB.prepare('SELECT creato FROM accessi WHERE email = ?').bind(email).first();
  if (prima && ora - prima.creato < DI_NUOVO) return fatto;
  const codice = seiCifre();
  const impronta = await hmac(env.GESTIONE_SEGRETO, `${email}:${codice}`);
  await env.DB.prepare('INSERT INTO accessi (email, impronta, scade, tentativi, creato) VALUES (?1, ?2, ?3, 0, ?4) ON CONFLICT (email) DO UPDATE SET impronta = ?2, scade = ?3, tentativi = 0, creato = ?4')
    .bind(email, impronta, ora + VALE, ora).run();
  const partito = await mandaCodice(env, email, codice).catch((e) => { console.error('codice non partito', String(e?.message || e)); return false; });
  if (!partito) return errore('Il codice non è partito. Riprova tra poco.', 503);
  return fatto;
}

/** POST /gestione/api/accesso/entra { email, codice } */
async function entra(request, env, ora) {
  const d = await corpoJson(request);
  const email = minuscola(d?.email);
  const codice = String(d?.codice ?? '').replace(/\D/g, '');
  if (await troppe(env, request, ora)) return errore('Troppi tentativi. Riprova tra qualche minuto.', 429);
  const sbagliato = errore('Il codice non è giusto, o è scaduto. Chiedine un altro.', 422, 'codice');
  if (!EMAIL.test(email) || codice.length !== 6) return sbagliato;
  const a = await env.DB.prepare('SELECT impronta, scade, tentativi FROM accessi WHERE email = ?').bind(email).first();
  if (!a || a.scade <= ora || a.tentativi >= TENTATIVI) return sbagliato;
  // il tentativo si conta prima di guardare il codice: due richieste insieme non ne fanno uno solo
  const conto = await env.DB.prepare('UPDATE accessi SET tentativi = tentativi + 1 WHERE email = ? AND tentativi < ? RETURNING tentativi').bind(email, TENTATIVI).first();
  if (!conto) return sbagliato;
  if (!uguali(a.impronta, await hmac(env.GESTIONE_SEGRETO, `${email}:${codice}`))) return sbagliato;
  const g = await env.DB.prepare('SELECT email, nome FROM gestori WHERE email = ? AND attivo = 1').bind(email).first();
  if (!g) return sbagliato;
  // il codice vale una volta sola
  const via = await env.DB.prepare('DELETE FROM accessi WHERE email = ? AND impronta = ?').bind(email, a.impronta).run();
  if (!via.meta?.changes) return sbagliato;
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  const nuovo = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  await env.DB.prepare('INSERT INTO sessioni (chiave, email, creata, scade, visto) VALUES (?, ?, ?, ?, ?)').bind(await sha256(nuovo), email, ora, ora + DURATA, ora).run();
  await env.DB.prepare('UPDATE gestori SET ultimo_accesso = ? WHERE email = ?').bind(new Date(ora).toISOString(), email).run();
  await registra(env, email, { cosa: 'accesso', frase: 'È entrato' });
  return json({ ok: true, email, nome: g.nome || '' }, 200, { 'Set-Cookie': cookie(nuovo, DURATA / 1000) });
}

/** Le API dell'accesso: codice, entra (senza sessione), esci e io (con). */
export async function apiAccesso(request, env, parte, ora = Date.now()) {
  if (!env.GESTIONE_SEGRETO && String(env.GESTIONE_LOCALE || '') !== '1') return errore('La gestione non è ancora attiva.', 503);
  if (!env.GESTIONE_SEGRETO) env = { ...env, GESTIONE_SEGRETO: 'solo-sul-computer' };
  if (parte === 'codice' && request.method === 'POST') return chiediCodice(request, env, ora);
  if (parte === 'entra' && request.method === 'POST') return entra(request, env, ora);
  const io = await sessione(request, env, ora);
  if (parte === 'io') return io ? json({ ok: true, email: io.email, nome: io.nome }) : errore('Entra con la tua email.', 401);
  if (parte === 'esci' && request.method === 'POST') {
    if (io) await env.DB.prepare('DELETE FROM sessioni WHERE chiave = ?').bind(io.chiave).run();
    return json({ ok: true }, 200, { 'Set-Cookie': cookie('', 0) });
  }
  return errore('Non trovato.', 404);
}

/** Pulizia (dal cron): via le sessioni scadute, i codici scaduti e le prove vecchie. */
export async function puliziaAccessi(env, ora = Date.now()) {
  await env.DB.prepare('DELETE FROM sessioni WHERE scade <= ?').bind(ora).run();
  await env.DB.prepare('DELETE FROM accessi WHERE scade <= ?').bind(ora - 3600 * 1000).run();
}
