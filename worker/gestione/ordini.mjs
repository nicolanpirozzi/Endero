// Backoffice, «Ordini» (proprietario, 2026-12-08: «visualizzare gli ordini»; quattro stati, Nuovo · In lavorazione ·
// Spedito · Consegnato, o Ritirato per il ritiro in laboratorio; «un'email al cliente solo a "Spedito", con il numero
// di tracciamento che scrive lui (per il ritiro: "pronta da ritirare")»; note interne; esporta in Excel).
//
//   GET   /gestione/api/ordini?filtro=&cerca=&prima=   → { ordini, altri, conti }  (i più nuovi in cima, 50 per volta)
//   GET   /gestione/api/ordini/esporta?filtro=&cerca=  → CSV per Excel, una riga per ordine
//   GET   /gestione/api/ordini/<numero o id>           → { ordine: la scheda, note }
//   PATCH /gestione/api/ordini/<id>  { avanzamento?, tracciamento?, corriere? } → { ordine, email }
//   POST  /gestione/api/ordini/<id>/email              → rimanda l'email dell'avanzamento, se non è ancora partita
//   POST  /gestione/api/ordini/<id>/note  { testo }    → { note }
//
// La scheda dice tutto ciò che serve per cucire e spedire, come l'email dell'ordine a Endero (worker/email.mjs, stesse
// funzioni): ogni camicia con il nome vero dei tessuti (archivio RISERVATO, voce riservato/tessuti, come
// worker/ordine.mjs; senza, il nome del sito), le misure, la taglia di partenza (solo Endero la vede: il cliente mai).
// Avanzano solo gli ordini pagati (anche quelli di prova). L'email al cliente parte una volta sola per ordine (colonna
// `avvisato`, db/gestione-ordini.sql): chi la manda la «prende» prima, così due clic insieme non ne mandano due.
// Sul sito di prova (SITO_DI_PROVA) e senza la chiave delle email non parte nulla: lo si scrive nei registri.
import { json, errore, nonTrovato, corpoJson, testo, csv, scarica } from './base.mjs';
import { leggiNote, aggiungiNota } from './note.mjs';
import { riservato } from '../ordine.mjs';
import { scelteCamicia, consegna, importi, misureOrdine, tessutiOrdine, avvisaAvanzamento, emailDelCliente } from '../email.mjs';
import { numeroInternazionale } from '../../src/controlli.mjs';
import { ordineDiOggi, nomePaese, SPEDIZIONI } from '../../src/configuratore/ordine.mjs';
import catalogo from '../../contenuti/it/tessuti.json';
import configuratore from '../../contenuti/it/configuratore.json';
import testiEmail from '../../contenuti/it/email.json';

const PAGINA = 50;
const NOMI_TESSUTI = new Map(catalogo.tessuti.map((t) => [t.id, t.nome]));
const COLLI = new Map((configuratore.scheda.camicia.campi.find((c) => c.nome === 'collo')?.opzioni || []).map((o) => [o.id, o.nome]));

// gli stati dell'avanzamento, per chi spedisce e per chi ritira in laboratorio
export const PASSI = {
  spedizione: [['nuovo', 'Nuovo'], ['lavorazione', 'In lavorazione'], ['spedito', 'Spedito'], ['consegnato', 'Consegnato']],
  ritiro: [['nuovo', 'Nuovo'], ['lavorazione', 'In lavorazione'], ['pronta', 'Pronta da ritirare'], ['ritirato', 'Ritirato']],
};
const NOME_PASSO = Object.fromEntries([...PASSI.spedizione, ...PASSI.ritiro]);
// i passi a cui parte l'email al cliente
const CON_EMAIL = ['spedito', 'pronta'];

// i filtri dell'elenco: [id, nome, condizione SQL]
const PAGATO = "stato = 'pagato'";
export const FILTRI = [
  ['tutti', 'Tutti', PAGATO],
  ['nuovo', 'Nuovi', `${PAGATO} AND avanzamento = 'nuovo'`],
  ['lavorazione', 'In lavorazione', `${PAGATO} AND avanzamento = 'lavorazione'`],
  ['partiti', 'Spediti o pronti', `${PAGATO} AND avanzamento IN ('spedito', 'pronta')`],
  ['chiusi', 'Consegnati o ritirati', `${PAGATO} AND avanzamento IN ('consegnato', 'ritirato')`],
  ['da_pagare', 'Da pagare', "stato = 'da_pagare'"],
  ['annullati', 'Annullati', "stato = 'annullato'"],
];
// un ordine di prova: pagato con il pagamento di prova, o con le chiavi di prova di Stripe (cs_test_…)
export const PROVA_SQL = "(pagamento = 'prova' OR sessione LIKE 'cs\\_test\\_%' ESCAPE '\\')";
const diProva = (riga) => riga.pagamento === 'prova' || /^cs_test_/.test(String(riga.sessione || ''));

/**
 * Il modello LIKE di una ricerca («%testo%», con % _ \ protetti), o '' se non c'è niente da cercare. D1 rifiuta i
 * modelli oltre i 50 byte («LIKE or GLOB pattern too complex»): il testo si accorcia finché ci sta.
 */
export function modelloLike(cerca) {
  let t = testo(cerca, 60);
  const fai = (x) => `%${x.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  while (t && new TextEncoder().encode(fai(t)).length > 50) t = [...t].slice(0, -1).join('').trim();
  return t ? fai(t) : '';
}

/** La condizione della ricerca (numero, nome, email) e i suoi valori. */
function ricerca(cerca) {
  const like = modelloLike(cerca);
  if (!like) return { sql: '1 = 1', valori: [] };
  return {
    sql: "(numero LIKE ?1 ESCAPE '\\' OR email LIKE ?1 ESCAPE '\\' OR email_pagamento LIKE ?1 ESCAPE '\\' OR json_extract(ordine, '$.cliente.nome') LIKE ?1 ESCAPE '\\')",
    valori: [like],
  };
}

const leggi = (x) => { try { return x ? JSON.parse(x) : null; } catch { return null; } };
const modoDi = (o) => SPEDIZIONI.find((s) => s.id === o?.spedizione?.modo) || null;
const ritiroDi = (o) => (modoDi(o)?.id || o?.spedizione?.modo) === 'ritiro';
const camicieDi = (o) => (Array.isArray(o?.camicie) && o.camicie.length ? o.camicie : []);

/** Una riga dell'elenco. */
function voce(r) {
  const o = ordineDiOggi(leggi(r.ordine) || {}) || {};
  const modo = modoDi(o);
  return {
    id: r.id, numero: r.numero || '', creato: r.creato, pagato: r.pagato, stato: r.stato, avanzamento: r.avanzamento || 'nuovo',
    prova: diProva(r), nome: o.cliente?.nome || '', email: r.email || '', quantita: r.quantita, totale: r.totale_centesimi,
    ritiro: ritiroDi(o), consegna: modo ? modo.nome : '', paese: o.spedizione?.indirizzo?.paese || '', codice: r.codice || '',
  };
}

/** I link per scrivere al cliente: WhatsApp (solo i cellulari), Chiama, Email. */
export function contatti(telefono, email, { testoWhatsapp = '', oggetto = '', paese = '' } = {}) {
  const numero = numeroInternazionale(telefono || '', paese || '');
  return {
    whatsapp: numero && !/^390/.test(numero) ? `https://wa.me/${numero}${testoWhatsapp ? `?text=${encodeURIComponent(testoWhatsapp)}` : ''}` : '',
    chiama: numero ? `tel:+${numero}` : '',
    scrivi: email ? `mailto:${String(email).split('@').map(encodeURIComponent).join('@')}${oggetto ? `?subject=${encodeURIComponent(oggetto)}` : ''}` : '',
  };
}

/** Il tessuto per il reparto: il nome vero della cartella colori se c'è, se no quello del sito (e lo si dice). */
function tessuto([parte, id, vero]) {
  const buono = !!(vero && typeof vero === 'object' && (vero.articolo || vero.codice));
  const sito = NOMI_TESSUTI.get(id) || id || '';
  const f = testiEmail.ordine.a_endero.campo_tessuto;
  const altre = buono && vero.incerto ? (Array.isArray(vero.alternative) ? vero.alternative : []).map((x) => String(x).slice(0, 80)).filter(Boolean).slice(0, 4) : [];
  return {
    parte, id, sito,
    nome: buono ? [vero.articolo, vero.codice].filter(Boolean).join(' · ') : sito,
    dettagli: buono ? [['gruppo', vero.gruppo], ['cartella', vero.cartella], ['posizione', vero.posizione], ['composizione', vero.composizione]].filter(([, x]) => x).map(([k, x]) => `${f[k]}: ${x}`) : [],
    mancante: !buono,
    dubbio: buono && vero.incerto ? `${testiEmail.ordine.a_endero.tessuto_incerto}${altre.length ? ` ${altre.join(' / ')}` : ''}` : '',
  };
}

/** La scheda di un ordine: tutto ciò che serve per cucire, spedire e scrivere al cliente. */
async function scheda(env, r) {
  const grezzo = leggi(r.ordine);
  const o = ordineDiOggi(grezzo || {}) || {};
  const veri = grezzo ? ((await riservato(env, 'riservato/tessuti')) || {}) : {};
  const t = leggi(r.taglia);
  const a = testiEmail.ordine.a_endero;
  const cl = o.cliente || {};
  const camicie = camicieDi(o);
  const tot = camicie.length;
  const ritiro = ritiroDi(o);
  const prova = diProva(r);
  const totale = Number.isInteger(r.totale_centesimi) ? r.totale_centesimi : Math.round(o.conti?.totale || 0);
  const pagatoC = Number.isInteger(r.pagato_centesimi) ? r.pagato_centesimi : null;
  return {
    id: r.id, numero: r.numero || '', creato: r.creato, pagato: r.pagato, aggiornato: r.aggiornato,
    stato: r.stato, avanzamento: r.avanzamento || 'nuovo', avanzato: r.avanzato || null,
    tracciamento: r.tracciamento || '', corriere: r.corriere || '', avvisato: r.avvisato || null,
    prova, avvisoProva: prova ? testiEmail.ordine.prova.a_endero : '', ritiro,
    leggibile: !!grezzo,
    passi: (ritiro ? PASSI.ritiro : PASSI.spedizione).map(([id, nome]) => ({ id, nome, email: CON_EMAIL.includes(id) })),
    cliente: {
      nome: cl.nome || '', telefono: cl.telefono || '', email: cl.email || '',
      emailPagamento: r.email_pagamento && r.email_pagamento.toLowerCase() !== String(cl.email || '').toLowerCase() ? r.email_pagamento : '',
      ...contatti(cl.telefono, cl.email, { testoWhatsapp: testiEmail.ordine.a_endero.whatsapp_testo.replace('{nome}', String(cl.nome || '').split(' ')[0]).replace('{numero}', r.numero || ''), oggetto: `Endero · ordine ${r.numero || ''}` }),
    },
    // l'indirizzo a cui partirebbe l'email dell'avanzamento (lo dice la conferma prima di mandarla)
    emailAvviso: emailDelCliente({ emailCliente: r.email_pagamento, ordine: o }),
    taglia: t ? { riga: t.riga || '', daVerificare: !!t.daVerificare, motivi: Array.isArray(t.motivi) ? t.motivi : [] } : null,
    camicie: camicie.map((c, i) => ({
      titolo: tot > 1 ? a.camicia_n.replace('{n}', i + 1).replace('{tot}', tot) : a.camicia,
      scelte: scelteCamicia(c),
      tessuti: tessutiOrdine(c, veri).map(tessuto),
    })),
    misure: o.misure ? misureOrdine(o) : [],
    consegna: o.spedizione ? consegna(o) : [],
    paese: o.spedizione?.indirizzo?.paese ? nomePaese(o.spedizione.indirizzo.paese) : '',
    importi: o.conti ? importi(o, { totaleCentesimi: totale }) : [],
    totale, pagatoCentesimi: pagatoC,
    pagamento: r.stato !== 'pagato' ? '' : prova ? testiEmail.ordine.prova.pagamento : a.voci.pagato_stripe,
    diverso: r.stato === 'pagato' && pagatoC !== null && pagatoC !== totale,
    codice: r.codice || (o.conti?.codice && o.conti.codice.applicato !== false ? o.conti.codice.codice : ''),
  };
}

/** L'ordine per numero (E-2026-000123) o per id (32 cifre esadecimali). */
async function trova(env, chiave) {
  const k = String(chiave || '').trim();
  if (!k || k.length > 64) return null;
  return env.DB.prepare('SELECT * FROM ordini WHERE numero = ?1 OR id = ?1').bind(k).first();
}

/** Il CSV per Excel: una riga per ordine. Euro con la virgola, date all'italiana (ora di Roma). */
function esporta(righe) {
  const ora = new Intl.DateTimeFormat('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' });
  const data = (iso) => (iso ? ora.format(new Date(iso)).replace(',', '') : '');
  const euro = (c) => (c === null || c === undefined || c === '' ? '' : (Number(c) / 100).toFixed(2).replace('.', ','));
  const STATI = { pagato: 'Pagato', da_pagare: 'Da pagare', annullato: 'Annullato' };
  const testa = ['Numero', 'Data', 'Pagamento', 'Prova', 'Stato', 'Cliente', 'Telefono', 'Email', 'Camicie', 'Tessuti', 'Colli', 'Consegna', 'Indirizzo', 'Paese',
    'Codice sconto', 'Sconto', 'Spedizione', 'Totale', 'Incassato', 'Corriere', 'Numero di spedizione', 'Taglia'];
  return csv([testa, ...righe.map((r) => {
    const o = ordineDiOggi(leggi(r.ordine) || {}) || {};
    const c = o.conti || {};
    const camicie = camicieDi(o);
    const ind = o.spedizione?.indirizzo;
    const modo = modoDi(o);
    const t = leggi(r.taglia);
    return [
      r.numero || r.id, data(r.creato), STATI[r.stato] || r.stato, diProva(r) ? 'sì' : '', r.stato === 'pagato' ? NOME_PASSO[r.avanzamento] || '' : '',
      o.cliente?.nome || '', o.cliente?.telefono || '', o.cliente?.email || r.email || '', r.quantita,
      camicie.map((x) => `${x.quantita > 1 ? `${x.quantita} × ` : ''}${NOMI_TESSUTI.get(x.tessuto) || x.tessuto || ''}`).join(' + '),
      camicie.map((x) => COLLI.get(x.collo) || x.collo || '').join(' + '),
      modo ? [modo.nome, modo.giorni ? modo.dettaglio : ''].filter(Boolean).join(' · ') : '',
      ind ? `${ind.destinatario}, ${ind.indirizzo}, ${ind.cap} ${ind.citta}${ind.provincia ? ` (${ind.provincia})` : ''}` : '',
      ind ? nomePaese(ind.paese) : '',
      r.codice || '', euro(Number.isInteger(c.pieno) && Number.isInteger(c.capi) ? c.pieno - c.capi : ''), euro(r.spedizione_centesimi), euro(r.totale_centesimi),
      r.stato === 'pagato' ? euro(r.pagato_centesimi ?? r.totale_centesimi) : '', r.corriere || '', r.tracciamento || '', t?.riga || '',
    ];
  })]);
}

/** Cambia l'avanzamento (e corriere e numero di spedizione), e manda l'email al cliente se è il suo momento. */
async function avanza(r, riga) {
  const d = await corpoJson(r.request);
  if (!d) return errore('Richiesta non valida.', 400);
  if (riga.stato !== 'pagato') return errore('Solo gli ordini pagati vanno avanti.', 422);
  const o = ordineDiOggi(leggi(riga.ordine) || {}) || {};
  const ritiro = ritiroDi(o);
  const validi = (ritiro ? PASSI.ritiro : PASSI.spedizione).map(([id]) => id);
  const prima = { avanzamento: riga.avanzamento || 'nuovo', tracciamento: riga.tracciamento || '', corriere: riga.corriere || '' };
  const dopo = { ...prima };
  if ('avanzamento' in d) {
    if (!validi.includes(d.avanzamento)) return errore('Questo stato non va bene per quest\'ordine.', 422);
    dopo.avanzamento = d.avanzamento;
  }
  if ('tracciamento' in d) dopo.tracciamento = testo(d.tracciamento, 80);
  if ('corriere' in d) dopo.corriere = testo(d.corriere, 60);
  if (!ritiro && dopo.avanzamento === 'spedito' && !dopo.tracciamento) return errore('Scrivi il numero di spedizione.', 422, 'tracciamento');
  const cambiato = Object.keys(dopo).filter((k) => dopo[k] !== prima[k]);
  if (cambiato.length) {
    const avanza = dopo.avanzamento !== prima.avanzamento;
    try {
      await r.env.DB.prepare(`UPDATE ordini SET avanzamento = ?, tracciamento = ?, corriere = ?, ${avanza ? "avanzato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), " : ''}aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?`)
        .bind(dopo.avanzamento, dopo.tracciamento, dopo.corriere, riga.id).run();
    } catch (e) {
      // (un database senza la colonna del corriere, db/gestione-ordini.sql non ancora lanciato: il corriere non si salva)
      if (!/no such column/i.test(String(e?.message || e))) throw e;
      await r.env.DB.prepare(`UPDATE ordini SET avanzamento = ?, tracciamento = ?, ${avanza ? "avanzato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), " : ''}aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?`)
        .bind(dopo.avanzamento, dopo.tracciamento, riga.id).run();
    }
    const parti = [];
    if (avanza) parti.push(`${NOME_PASSO[prima.avanzamento] || prima.avanzamento} → ${NOME_PASSO[dopo.avanzamento]}`);
    if (dopo.tracciamento !== prima.tracciamento || dopo.corriere !== prima.corriere) parti.push(`spedizione ${[dopo.corriere, dopo.tracciamento].filter(Boolean).join(' ') || 'tolta'}`);
    await r.registra({ cosa: 'ordine', rif: riga.numero || riga.id, frase: `Ordine ${riga.numero || ''}: ${parti.join(', ')}`, prima, dopo });
  }
  // l'email al cliente: entrando in «Spedito» o «Pronta da ritirare», una volta sola per ordine
  const email = CON_EMAIL.includes(dopo.avanzamento) && dopo.avanzamento !== prima.avanzamento ? await avvisa(r, riga.id) : null;
  const nuova = await r.env.DB.prepare('SELECT * FROM ordini WHERE id = ?').bind(riga.id).first();
  return json({ ok: true, ordine: await scheda(r.env, nuova), email });
}

/**
 * L'email dell'avanzamento: la si «prende» (avvisato = adesso, solo se era vuoto), poi si manda; se non parte, si
 * lascia, così si può riprovare. Restituisce { esito: 'partita'|'gia_partita'|'spenta'|'senza_email'|'errore', a }.
 */
async function avvisa(r, id) {
  const { env } = r;
  let preso;
  try {
    preso = await env.DB.prepare("UPDATE ordini SET avvisato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ? AND avvisato IS NULL AND stato = 'pagato' RETURNING *").bind(id).first();
  } catch (e) {
    // (senza la colonna: non si saprebbe se è già partita, e non si manda)
    console.error('email dell\'avanzamento non mandata', String(e?.message || e));
    return { esito: 'spenta', a: '' };
  }
  if (!preso) return { esito: 'gia_partita', a: '' };
  const passo = CON_EMAIL.includes(preso.avanzamento) ? preso.avanzamento : ritiroDi(ordineDiOggi(leggi(preso.ordine) || {})) ? 'pronta' : 'spedito';
  const dati = { numero: preso.numero, ordine: leggi(preso.ordine) || {}, emailCliente: preso.email_pagamento, tracciamento: preso.tracciamento, corriere: preso.corriere, prova: diProva(preso) };
  let esito;
  if (String(env.SITO_DI_PROVA || '') === '1') {
    // il sito di prova ha clienti finti: l'email non parte mai, si scrive nei registri
    const a = emailDelCliente(dati);
    console.log(`sito di prova: email «${passo}» dell'ordine ${preso.numero} non mandata a ${a}`);
    esito = { partita: false, a, motivo: a ? 'spenta' : 'senza_email' };
  } else {
    esito = await avvisaAvanzamento(env, dati, passo);
  }
  if (!esito.partita) {
    await env.DB.prepare('UPDATE ordini SET avvisato = NULL WHERE id = ? AND avvisato = ?').bind(id, preso.avvisato).run().catch(() => {});
    return { esito: esito.motivo || 'errore', a: esito.a || '' };
  }
  await r.registra({ cosa: 'ordine', rif: preso.numero || id, frase: `Ordine ${preso.numero || ''}: email «${NOME_PASSO[passo]}» mandata a ${esito.a}` });
  return { esito: 'partita', a: esito.a };
}

export async function api(r) {
  const { env, metodo, parti, url } = r;
  // l'elenco e l'esportazione
  if (metodo === 'GET' && (!parti.length || parti[0] === 'esporta')) {
    const filtro = FILTRI.find(([id]) => id === url.searchParams.get('filtro')) || FILTRI[0];
    const cerca = ricerca(url.searchParams.get('cerca'));
    if (parti[0] === 'esporta') {
      const { results } = await env.DB.prepare(`SELECT * FROM ordini WHERE ${filtro[2]} AND ${cerca.sql} ORDER BY n DESC LIMIT 5000`).bind(...cerca.valori).all();
      const oggi = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date());
      return scarica(esporta(results), `ordini-endero-${oggi}.csv`);
    }
    const prima = Number(url.searchParams.get('prima')) || 0;
    const valori = [...cerca.valori];
    // (la ricerca, se c'è, è ?1: allora il segno di dove si era arrivati è ?2)
    const p = cerca.valori.length ? '?2' : '?1';
    const [elenco, conti] = await env.DB.batch([
      env.DB.prepare(`SELECT n, id, numero, creato, pagato, stato, avanzamento, pagamento, sessione, email, quantita, totale_centesimi, ordine, codice
        FROM ordini WHERE ${filtro[2]} AND ${cerca.sql} AND (${p} = 0 OR n < ${p}) ORDER BY n DESC LIMIT ${PAGINA + 1}`).bind(...valori, prima),
      env.DB.prepare(`SELECT ${FILTRI.map(([id, , sql]) => `SUM(CASE WHEN ${sql} THEN 1 ELSE 0 END) AS ${id}`).join(', ')} FROM ordini WHERE ${cerca.sql}`).bind(...valori),
    ]);
    return json({
      ok: true,
      ordini: elenco.results.slice(0, PAGINA).map(voce),
      altri: elenco.results.length > PAGINA,
      ultimo: elenco.results.slice(0, PAGINA).at(-1)?.n || 0,
      filtri: FILTRI.map(([id, nome]) => ({ id, nome, quanti: conti.results[0]?.[id] || 0 })),
    });
  }
  const riga = await trova(env, parti[0]);
  if (!riga) return nonTrovato();
  if (metodo === 'GET' && parti.length === 1) return json({ ok: true, ordine: await scheda(env, riga), note: await leggiNote(env, 'ordine', riga.id) });
  if (metodo === 'PATCH' && parti.length === 1) return avanza(r, riga);
  if (metodo === 'POST' && parti[1] === 'email') {
    if (riga.stato !== 'pagato' || !CON_EMAIL.includes(riga.avanzamento)) return errore('L\'email parte quando l\'ordine è spedito o pronto da ritirare.', 422);
    const email = await avvisa(r, riga.id);
    const nuova = await env.DB.prepare('SELECT * FROM ordini WHERE id = ?').bind(riga.id).first();
    return json({ ok: true, ordine: await scheda(env, nuova), email });
  }
  if (metodo === 'POST' && parti[1] === 'note') return aggiungiNota(r, 'ordine', riga.id, `Nota sull'ordine ${riga.numero || ''}`);
  return errore('Non trovato.', 404);
}
