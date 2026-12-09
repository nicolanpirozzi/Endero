// Backoffice, «Codici sconto» (proprietario, 2026-12-08: «generare codici sconti»; limiti scelti da lui: scadenza,
// numero di usi, spesa minima, un uso per cliente). La tabella e le regole sono quelle del sito (db/codici.sql,
// worker/codici.mjs): qui si creano, si cambiano, si spengono e si tolgono. I codici non cambiano le pagine (il sito li
// guarda a ogni prova, /api/codice): niente pagine da rifare.
//
//   GET    /gestione/api/codici              → { codici: [{ …, usi: { contano, pagati, prenotati, prova }, stato }], prova, oggi }
//   POST   /gestione/api/codici              { codice, tipo, valore, scadenza, usi_massimi, spesa_minima, uno_per_cliente, nota }
//   PATCH  /gestione/api/codici/<codice>     gli stessi campi (anche uno solo, per esempio { attivo: false }); il nome no
//   DELETE /gestione/api/codici/<codice>     lo toglie, anche se già usato (gli ordini restano com'erano)
//
// Gli usi si contano come li conta worker/codici.mjs (conta): ordini pagati e ordini da pagare aperti da meno di tre
// quarti d'ora; quelli del pagamento di prova contano solo finché il sito è in prova (qui si mostrano a parte); con le
// chiavi vere di Stripe non contano i pagamenti fatti con le sue chiavi di prova (sessione cs_test_). E solo gli ordini
// fatti da quando il codice esiste: un codice tolto e ricreato con lo stesso nome riparte da zero.
//
// Un codice si toglie sempre, anche già usato, anche solo in ordini di prova (proprietario, 2026-12-09: «Tutto quello
// che è presente sul sito può essere… cancellato»; prima un codice usato si spegneva soltanto). Gli ordini tengono il
// nome del codice e lo sconto avuto nel loro JSON: togliendo il codice non cambiano. Il nome invece non si cambia (il
// cliente può averlo già ricevuto): per un altro nome si crea un codice nuovo.
import { json, errore, nonTrovato, corpoJson, testo, intero, centesimi } from './base.mjs';
import { TIPI_CODICE, pagamentoDiProva } from '../codici.mjs';
import { normaleCodice, FORMA_CODICE } from '../../src/configuratore/ordine.mjs';
import { oggiInItalia } from '../../src/controlli.mjs';

const PRENOTATO = '45 minutes';                 // come PRENOTATO in worker/codici.mjs
const IMPORTO_MASSIMO = 100000;                 // centesimi: 1.000 € di sconto al più
const USI_MASSIMI = 100000;
const GIORNO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const stripeVero = (env) => /^(sk|rk)_live_/.test(String(env.STRIPE_SECRET_KEY || ''));
const CAMPI = ['tipo', 'valore', 'attivo', 'scadenza', 'usi_massimi', 'spesa_minima', 'uno_per_cliente', 'nota'];

/** Lo sconto in parole: «−10%», «−15 €», «Spedizione gratuita». */
export function descrivi(k) {
  if (k.tipo === 'percento') return `−${k.valore}%`;
  if (k.tipo === 'importo') return `−${(k.valore / 100).toFixed(2).replace('.', ',').replace(/,00$/, '')} €`;
  return 'Spedizione gratuita';
}
const euro = (c) => `${(c / 100).toFixed(2).replace('.', ',').replace(/,00$/, '')} €`;

/** Gli usi di ogni codice (o di uno solo): { CODICE: { contano, pagati, prenotati, prova } }. */
async function usi(env, codice = '') {
  const vero = stripeVero(env);
  const { results = [] } = await env.DB.prepare(
    `SELECT codice,
       COALESCE(SUM(CASE WHEN stato = 'pagato' AND pagamento <> 'prova'${vero ? " AND COALESCE(sessione, '') NOT LIKE 'cs\\_test\\_%' ESCAPE '\\'" : ''} THEN 1 ELSE 0 END), 0) AS pagati,
       COALESCE(SUM(CASE WHEN stato = 'pagato' AND pagamento = 'prova' THEN 1 ELSE 0 END), 0) AS prova,
       COALESCE(SUM(CASE WHEN stato = 'da_pagare' AND creato > strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-${PRENOTATO}') THEN 1 ELSE 0 END), 0) AS prenotati
     FROM ordini o WHERE codice <> '' AND (?1 = '' OR codice = ?1)
       AND creato >= COALESCE((SELECT k.creato FROM codici k WHERE k.codice = o.codice), '')
     GROUP BY codice`
  ).bind(codice).all();
  const inProva = pagamentoDiProva(env);
  return Object.fromEntries(results.map((u) => {
    const x = { pagati: Number(u.pagati) || 0, prova: Number(u.prova) || 0, prenotati: Number(u.prenotati) || 0 };
    return [u.codice, { ...x, contano: x.pagati + x.prenotati + (inProva ? x.prova : 0) }];
  }));
}

const vuoti = { contano: 0, pagati: 0, prenotati: 0, prova: 0 };
function conStato(k, u = vuoti, oggi = oggiInItalia()) {
  const c = { ...k, attivo: !!k.attivo, uno_per_cliente: !!k.uno_per_cliente, usi: u };
  c.stato = !c.attivo ? 'spento' : c.scadenza && c.scadenza < oggi ? 'scaduto' : c.usi_massimi && u.contano >= c.usi_massimi ? 'esaurito' : 'attivo';
  return c;
}
const usato = (u) => u && (u.pagati + u.prova + u.prenotati) > 0;

/**
 * Controlla i campi di un codice: `d` quelli scritti, `prima` il codice com'era (per una modifica). { valori } oppure
 * { campo, errore }. La scadenza già passata va bene solo se non è cambiata.
 */
function controlla(d, prima = null, oggi = oggiInItalia()) {
  const v = prima ? { ...prima } : { tipo: 'percento', valore: 0, attivo: 1, scadenza: null, usi_massimi: null, spesa_minima: 0, uno_per_cliente: 0, nota: '' };
  const ha = (k) => d && Object.prototype.hasOwnProperty.call(d, k);
  if (ha('tipo')) {
    if (!TIPI_CODICE.includes(d.tipo)) return { campo: 'tipo', errore: 'Scegli il tipo di sconto.' };
    v.tipo = d.tipo;
  }
  // (cambiando tipo serve il valore nuovo: 10 per cento non sono 10 centesimi)
  if (prima && ha('tipo') && d.tipo !== prima.tipo && d.tipo !== 'spedizione' && !ha('valore')) return { campo: 'valore', errore: 'Scrivi il valore dello sconto.' };
  if (ha('valore') || ha('tipo')) {
    if (v.tipo === 'percento') {
      const n = intero(ha('valore') ? d.valore : v.valore, { min: 1, max: 100 });
      if (n === null) return { campo: 'valore', errore: 'Da 1 a 100.' };
      v.valore = n;
    } else if (v.tipo === 'importo') {
      const c = ha('valore') ? centesimi(d.valore, { max: IMPORTO_MASSIMO }) : v.valore;
      if (!c || c <= 0) return { campo: 'valore', errore: `Scrivi l'importo, da 0,01 a ${euro(IMPORTO_MASSIMO)}.` };
      v.valore = c;
    } else v.valore = 0;
  }
  if (ha('attivo')) v.attivo = d.attivo ? 1 : 0;
  if (ha('scadenza')) {
    const s = String(d.scadenza ?? '').trim();
    if (s && !GIORNO.test(s)) return { campo: 'scadenza', errore: 'Scegli un giorno.' };
    if (s && s < oggi && s !== (prima?.scadenza || '')) return { campo: 'scadenza', errore: 'Questo giorno è già passato.' };
    v.scadenza = s || null;
  }
  if (ha('usi_massimi')) {
    const s = d.usi_massimi === null || d.usi_massimi === undefined ? '' : String(d.usi_massimi).trim();
    if (s === '' || s === '0') v.usi_massimi = null;
    else {
      const n = intero(s, { min: 1, max: USI_MASSIMI });
      if (n === null) return { campo: 'usi_massimi', errore: `Un numero intero, da 1 a ${USI_MASSIMI.toLocaleString('it-IT')}. Vuoto: senza limite.` };
      v.usi_massimi = n;
    }
  }
  if (ha('spesa_minima')) {
    const s = d.spesa_minima === null || d.spesa_minima === undefined ? '' : String(d.spesa_minima).trim();
    const c = s === '' ? 0 : centesimi(s, { max: 1e7 });
    if (c === null) return { campo: 'spesa_minima', errore: 'Scrivi un importo, come 100 o 99,50. Vuoto: nessuna.' };
    v.spesa_minima = c;
  }
  if (ha('uno_per_cliente')) v.uno_per_cliente = d.uno_per_cliente ? 1 : 0;
  if (ha('nota')) {
    const n = testo(d.nota, 201);
    if (n.length > 200) return { campo: 'nota', errore: 'Al più 200 caratteri.' };
    v.nota = n;
  }
  return { valori: v };
}

/** Le differenze tra due codici, in parole (per il registro). */
function differenze(a, b) {
  const out = [];
  if (a.tipo !== b.tipo || a.valore !== b.valore) out.push(`sconto ${descrivi(a)} → ${descrivi(b)}`);
  if (!!a.attivo !== !!b.attivo) out.push(b.attivo ? 'riacceso' : 'spento');
  if ((a.scadenza || '') !== (b.scadenza || '')) out.push(`scadenza ${a.scadenza || 'nessuna'} → ${b.scadenza || 'nessuna'}`);
  if ((a.usi_massimi || null) !== (b.usi_massimi || null)) out.push(`usi ${a.usi_massimi || 'senza limite'} → ${b.usi_massimi || 'senza limite'}`);
  if ((a.spesa_minima || 0) !== (b.spesa_minima || 0)) out.push(`spesa minima ${euro(a.spesa_minima || 0)} → ${euro(b.spesa_minima || 0)}`);
  if (!!a.uno_per_cliente !== !!b.uno_per_cliente) out.push(b.uno_per_cliente ? 'uno per cliente' : 'più volte per cliente');
  if ((a.nota || '') !== (b.nota || '')) out.push('nota');
  return out;
}

const COLONNE = 'codice, tipo, valore, attivo, scadenza, usi_massimi, spesa_minima, uno_per_cliente, nota, creato, aggiornato';

export async function api(r) {
  const { env, metodo, parti } = r;
  const oggi = oggiInItalia();
  if (metodo === 'GET' && !parti.length) {
    const [{ results = [] }, u] = await Promise.all([env.DB.prepare(`SELECT ${COLONNE} FROM codici ORDER BY creato DESC, codice`).all(), usi(env)]);
    return json({ ok: true, codici: results.map((k) => conStato(k, u[k.codice], oggi)), prova: pagamentoDiProva(env), oggi });
  }
  if (metodo === 'POST' && !parti.length) {
    const d = await corpoJson(r.request);
    if (!d) return errore('Richiesta non valida.', 400);
    const codice = normaleCodice(typeof d.codice === 'string' ? d.codice : '');
    if (!FORMA_CODICE.test(codice)) return errore('Da 3 a 24 tra lettere, cifre e trattini.', 422, 'codice');
    const x = controlla({ tipo: 'percento', ...d }, null, oggi);
    if (x.errore) return errore(x.errore, 422, x.campo);
    const v = x.valori;
    const esito = await env.DB.prepare(`INSERT INTO codici (codice, tipo, valore, attivo, scadenza, usi_massimi, spesa_minima, uno_per_cliente, nota)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9) ON CONFLICT (codice) DO NOTHING`)
      .bind(codice, v.tipo, v.valore, v.attivo, v.scadenza, v.usi_massimi, v.spesa_minima, v.uno_per_cliente, v.nota).run();
    if (!Number(esito?.meta?.changes || 0)) return errore('Questo codice c\'è già.', 422, 'codice');
    await r.registra({ cosa: 'codice', rif: codice, frase: `Codice creato: ${codice} (${descrivi(v)})`, dopo: { codice, ...v } });
    return json({ ok: true, codice: conStato({ codice, ...v }, vuoti, oggi) });
  }
  const codice = normaleCodice(parti[0] || '');
  const k = codice && await env.DB.prepare(`SELECT ${COLONNE} FROM codici WHERE codice = ?`).bind(codice).first();
  if (!k) return nonTrovato();
  if (metodo === 'PATCH') {
    const d = await corpoJson(r.request);
    if (!d) return errore('Richiesta non valida.', 400);
    const x = controlla(d, k, oggi);
    if (x.errore) return errore(x.errore, 422, x.campo);
    const v = x.valori;
    const diff = differenze(k, v);
    if (!diff.length) return json({ ok: true, codice: conStato(k, (await usi(env, codice))[codice], oggi), cambiati: 0 });
    await env.DB.prepare(`UPDATE codici SET tipo = ?2, valore = ?3, attivo = ?4, scadenza = ?5, usi_massimi = ?6, spesa_minima = ?7, uno_per_cliente = ?8, nota = ?9,
      aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE codice = ?1`)
      .bind(codice, v.tipo, v.valore, v.attivo, v.scadenza, v.usi_massimi, v.spesa_minima, v.uno_per_cliente, v.nota).run();
    await r.registra({ cosa: 'codice', rif: codice, frase: `Codice ${codice}: ${diff.join('; ')}`,
      prima: Object.fromEntries(CAMPI.map((c) => [c, k[c]])), dopo: Object.fromEntries(CAMPI.map((c) => [c, v[c]])) });
    return json({ ok: true, codice: conStato({ ...k, ...v }, (await usi(env, codice))[codice], oggi), cambiati: diff.length });
  }
  if (metodo === 'DELETE') {
    // (anche già usato: gli ordini restano com'erano, e un codice nuovo con lo stesso nome non ne eredita gli usi)
    const u = (await usi(env, codice))[codice];
    const n = usato(u) ? u.pagati + u.prova + u.prenotati : 0;
    await env.DB.prepare('DELETE FROM codici WHERE codice = ?').bind(codice).run();
    await r.registra({ cosa: 'codice', rif: codice, frase: `Codice tolto: ${codice} (${descrivi(k)})${n ? `, già usato in ${n === 1 ? '1 ordine' : `${n} ordini`}` : ''}`, prima: k });
    return json({ ok: true, tolto: true, usato: n });
  }
  return errore('Non trovato.', 404);
}
