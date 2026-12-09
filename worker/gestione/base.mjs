// Il backoffice su /gestione (proprietario, 2026-12-08; scelte al punto 19 della direzione creativa): i mattoni comuni
// delle sue API. Ogni sezione (worker/gestione/<sezione>.mjs) esporta `api(r)`, dove `r` è la richiesta già
// controllata (chi è entrato, il metodo, le parti dell'indirizzo dopo la sezione) e questi aiuti.
// Questo file non è il punto d'ingresso del Worker: può esportare anche costanti.

export const PESO_MASSIMO = 64 * 1024;          // byte: il corpo di una richiesta del backoffice (le foto vanno a parte)

/** Una risposta JSON del backoffice: mai in cache, mai indicizzata. */
export function json(dati, stato = 200, intestazioni = {}) {
  return new Response(JSON.stringify(dati), { status: stato, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...intestazioni } });
}
/** Un errore per la pagina: `frase` la legge chi usa il backoffice; `campo` dice sotto quale casella metterla. */
export const errore = (frase, stato = 422, campo = '') => json({ ok: false, errore: frase, ...(campo ? { campo } : {}) }, stato);
export const nonTrovato = () => errore('Non c\'è più: forse l\'ha tolto qualcun altro.', 404);

/** Il corpo JSON di una richiesta (al più `max` byte), o null se non è un oggetto. */
export async function corpoJson(request, max = PESO_MASSIMO) {
  try {
    const grezzo = await request.text();
    if (grezzo.length > max) return null;
    const v = JSON.parse(grezzo || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

/** Testo pulito: senza caratteri di controllo (gli a capo solo se `righe`), senza spazi in cima e in fondo, al più `max`. */
export function testo(v, max = 200, { righe = false } = {}) {
  if (typeof v !== 'string' && typeof v !== 'number') return '';
  const s = String(v).normalize('NFC');
  const pulito = righe ? s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '') : s.replace(/[\u0000-\u001F\u007F]+/g, ' ');
  return pulito.trim().slice(0, max);
}
/** Un numero intero tra `min` e `max`, o `vuoto` se non lo è. */
export function intero(v, { min = 0, max = 1e9, vuoto = null } = {}) {
  if (v === '' || v === null || v === undefined) return vuoto;
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  return Number.isInteger(n) && n >= min && n <= max ? n : vuoto;
}
/** Euro scritti dalla pagina («85», «85,50», 85.5) in centesimi, o null. */
export function centesimi(v, { max = 1e7 } = {}) {
  if (v === '' || v === null || v === undefined) return null;
  const s = typeof v === 'number' ? String(v) : String(v).trim().replace(/\s|€/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const c = Math.round(Number(s) * 100);
  return c <= max ? c : null;
}
/**
 * Un identificativo da indirizzo: minuscole, cifre e trattini («Giacca blu» → «giacca-blu»). Se è più lungo di `max`
 * si taglia all'ultimo trattino, così nessuna parola resta a metà («…-con-revers» → «…-con», non «…-con-re»); a metà
 * parola solo se prima dell'ultimo trattino resterebbe meno di metà (revisione del 2026-12-09).
 */
export function slug(v, max = 60) {
  const s = String(v || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (s.length <= max) return s;
  const trattino = s.lastIndexOf('-', max);
  return (trattino >= max / 2 ? s.slice(0, trattino) : s.slice(0, max)).replace(/-+$/, '');
}

/** SHA-256 in esadecimale. */
export async function sha256(v) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(v)));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
/** HMAC-SHA-256 in esadecimale, con la chiave `segreto`. */
export async function hmac(segreto, v) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(segreto)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const b = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(String(v)));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
/** Due stringhe uguali, guardate tutte e due fino in fondo (per le impronte dei codici). */
export function uguali(a, b) {
  a = String(a); b = String(b);
  let diverso = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diverso |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diverso === 0;
}

const ORA = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
export const adesso = ORA;

/**
 * Il registro delle modifiche («chi, quando, che cosa»): una frase per chi lo legge nel backoffice, e il prima e dopo.
 * Non ferma mai il salvataggio: se non si scrive, lo dice nei registri del Worker.
 */
export async function registra(env, email, { cosa, rif = '', frase = '', prima = null, dopo = null }) {
  try {
    await env.DB.prepare('INSERT INTO registro (email, cosa, rif, frase, prima, dopo) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind(email, String(cosa).slice(0, 40), String(rif).slice(0, 120), String(frase).slice(0, 400),
        prima === null ? null : JSON.stringify(prima).slice(0, 20000), dopo === null ? null : JSON.stringify(dopo).slice(0, 20000)).run();
  } catch (e) {
    console.error('registro non scritto', String(e?.message || e));
  }
}

/**
 * Le pagine del sito vanno rifatte (worker/pagine.mjs): si cambia il numero della versione, e le pagine in memoria con
 * il numero vecchio non si usano più. Da chiamare dopo ogni salvataggio che cambia ciò che il sito mostra.
 */
export async function tocca(env) {
  await env.DB.prepare("INSERT INTO impostazioni (chiave, valore) VALUES ('versione', '1') ON CONFLICT (chiave) DO UPDATE SET valore = CAST(CAST(valore AS INTEGER) + 1 AS TEXT), aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')").run();
}

/** Legge un'impostazione (JSON) o `predefinita`. */
export async function impostazione(env, chiave, predefinita = null) {
  const r = await env.DB.prepare('SELECT valore FROM impostazioni WHERE chiave = ?').bind(chiave).first();
  if (!r) return predefinita;
  try { return JSON.parse(r.valore); } catch { return predefinita; }
}
/** Scrive un'impostazione (JSON), con chi l'ha cambiata. */
export async function scriviImpostazione(env, chiave, valore, email) {
  await env.DB.prepare("INSERT INTO impostazioni (chiave, valore, da) VALUES (?1, ?2, ?3) ON CONFLICT (chiave) DO UPDATE SET valore = ?2, da = ?3, aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')")
    .bind(chiave, JSON.stringify(valore), email).run();
}

/**
 * Un telefono per il CSV: «+39 333 …» diventa «00 39 333 …». Con il + davanti Excel lo leggerebbe come una formula (e
 * l'apostrofo che lo impedisce si vedrebbe nella cella); lo spazio dopo lo 00 lo tiene testo, con gli zeri. Solo un
 * telefono fatto di +, cifre, spazi, trattini, punti, barre e parentesi; il resto non cambia (revisione del 2026-12-09).
 */
export function telefonoCsv(v) {
  const s = String(v ?? '');
  return /^\s*\+\s*\d[\d\s\-./()]*$/.test(s) ? `00 ${s.trim().slice(1).trim()}` : s;
}

/**
 * Un CSV che Excel apre bene: separatore «;», a capo di Windows, il segno BOM in cima per le lettere accentate. La prima
 * riga è quella dei titoli: le colonne «Telefono» passano da telefonoCsv.
 */
export function csv(righe) {
  const telefoni = new Set((righe[0] || []).map((t, i) => (/^telefono$/i.test(String(t).trim()) ? i : -1)).filter((i) => i >= 0));
  const cella = (v, i, prima) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (!prima && telefoni.has(i)) s = telefonoCsv(s);
    // (una cella che comincia con = + - @ Excel la prenderebbe per una formula)
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + righe.map((r, k) => r.map((v, i) => cella(v, i, k === 0)).join(';')).join('\r\n') + '\r\n';
}
export function scarica(contenuto, nome, tipo = 'text/csv; charset=utf-8') {
  return new Response(contenuto, { headers: { 'Content-Type': tipo, 'Content-Disposition': `attachment; filename="${nome.replace(/[^\w.-]/g, '_')}"`, 'Cache-Control': 'no-store' } });
}
