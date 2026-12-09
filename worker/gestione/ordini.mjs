// Backoffice, «Ordini» (proprietario, 2026-12-08: «visualizzare gli ordini»; quattro stati, Nuovo · In lavorazione ·
// Spedito · Consegnato, o Ritirato per il ritiro in laboratorio; «un'email al cliente solo a "Spedito", con il numero
// di tracciamento che scrive lui (per il ritiro: "pronta da ritirare")»; note interne; esporta in Excel).
//
//   GET   /gestione/api/ordini?filtro=&cerca=&prima=&prove=   → { ordini, altri, filtri, prove }  (i più nuovi in cima, 50 per volta)
//   GET   /gestione/api/ordini/esporta?filtro=&cerca=&prove=  → CSV per Excel, una riga per ordine
//   GET   /gestione/api/ordini/<numero o id>           → { ordine: la scheda, note }
//   PATCH /gestione/api/ordini/<id>  { avanzamento?, tracciamento?, corriere? } → { ordine, email }
//   POST  /gestione/api/ordini/<id>/email              → rimanda l'email dell'avanzamento, se non è ancora partita
//   POST  /gestione/api/ordini/<id>/numero             → rimanda l'email «Spedito» con il numero corretto (una volta per numero)
//   POST  /gestione/api/ordini/<id>/note  { testo }    → { note }
//   PATCH|DELETE /gestione/api/ordini/<id>/note/<n>    → { note }  (cambia o toglie una nota: worker/gestione/note.mjs)
//   DELETE /gestione/api/ordini/<numero o id>          → cancella l'ordine                  (worker/gestione/ordini-cambia.mjs)
//   PATCH  /gestione/api/ordini/<id>/dati              → corregge cliente, indirizzo, misure (worker/gestione/ordini-cambia.mjs)
//
// Gli ordini di prova (revisione del 2026-12-09: «non mescolarli» con quelli veri): con prove=0 elenco, numeri dei
// filtri ed esportazione sono senza; `prove` dice quanti ne restano fuori. Senza `prove`, tutti. Nell'esportazione
// un ordine di prova ha «Incassato» vuoto: non sono soldi.
//
// La scheda dice tutto ciò che serve per cucire e spedire, come l'email dell'ordine a Endero (worker/email.mjs, stesse
// funzioni): ogni camicia con il nome vero dei tessuti (archivio RISERVATO, voce riservato/tessuti, come
// worker/ordine.mjs; senza, il nome del sito), le misure, la taglia di partenza (solo Endero la vede: il cliente mai).
// Avanzano solo gli ordini pagati (anche quelli di prova). L'email al cliente parte una volta sola per ordine (colonna
// `avvisato`, db/gestione-ordini.sql): chi la manda la «prende» prima, così due clic insieme non ne mandano due.
// Sul sito di prova (SITO_DI_PROVA) e senza la chiave delle email non parte nulla: lo si scrive nei registri, e la
// scheda lo sa (`sitoDiProva`: niente riquadro rosso né «Manda l'email», che lì non possono riuscire).
// Il numero di spedizione dell'email si ricorda (`avvisato_numero`, db/gestione-spedizione.sql): se Endero lo corregge
// dopo, la scheda dice che il cliente ha quello vecchio e offre di mandargli quello nuovo.
import { json, errore, nonTrovato, corpoJson, testo, csv, scarica } from './base.mjs';
import { leggiNote, aggiungiNota, cambiaNota } from './note.mjs';
import { modifica, correggiOrdine, cancellaOrdine, diProva, CAMBIATO } from './ordini-cambia.mjs';
import { riservato } from '../ordine.mjs';
import { scelteCamicia, consegna, importi, misureOrdine, tessutiOrdine, tessutoSito, nomiDelSito, avvisaAvanzamento, emailDelCliente } from '../email.mjs';
import { numeroInternazionale } from '../../src/controlli.mjs';
import { ordineDiOggi, nomePaese, SPEDIZIONI_TUTTE } from '../../src/configuratore/ordine.mjs';
import configuratore from '../../contenuti/it/configuratore.json';
import testiEmail from '../../contenuti/it/email.json';

const PAGINA = 50;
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
const sitoDiProva = (env) => String(env.SITO_DI_PROVA || '') === '1';
/** Il cliente ha ricevuto con l'email «Spedito» un numero di spedizione diverso da quello di adesso. */
const numeroVecchio = (r) => r.stato === 'pagato' && r.avanzamento === 'spedito' && !!r.avvisato && typeof r.avvisato_numero === 'string'
  && !!r.avvisato_numero && !!r.tracciamento && r.avvisato_numero !== r.tracciamento;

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
/** Un nome cambiato dal backoffice, con quello di partenza fra parentesi (come nelle email a Endero). */
const conNuovo = (partenza, nuovo) => (nuovo && nuovo !== partenza ? `${nuovo} (${partenza})` : partenza);
// (tutti i modi dei file: un ordine fatto con un modo spento poi dal backoffice si legge com'era)
const modoDi = (o) => SPEDIZIONI_TUTTE.find((s) => s.id === o?.spedizione?.modo) || null;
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

/** Il tessuto per il reparto: il nome vero della cartella colori se c'è, se no quello del sito (e lo si dice). Il nome
 *  del sito cambiato dal backoffice ha accanto quello di partenza (`nomi`: worker/email.mjs, nomiDelSito). */
function tessuto([parte, id, vero], nomi) {
  const buono = !!(vero && typeof vero === 'object' && (vero.articolo || vero.codice));
  const sito = tessutoSito(id, { nomi, conPartenza: true });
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
  const nomi = await nomiDelSito(env);
  const perEndero = { nomi, conPartenza: true };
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
    // il numero che il cliente ha ricevuto, se Endero l'ha cambiato dopo l'email (vuoto se è quello di adesso)
    numeroVecchio: numeroVecchio(r) ? r.avvisato_numero : '',
    prova, avvisoProva: prova ? testiEmail.ordine.prova.a_endero : '', ritiro, sitoDiProva: sitoDiProva(env),
    leggibile: !!grezzo,
    passi: (ritiro ? PASSI.ritiro : PASSI.spedizione).map(([id, nome]) => ({ id, nome, email: CON_EMAIL.includes(id) })),
    cliente: {
      nome: cl.nome || '', telefono: cl.telefono || '', email: cl.email || '',
      emailPagamento: r.email_pagamento && r.email_pagamento.toLowerCase() !== String(cl.email || '').toLowerCase() ? r.email_pagamento : '',
      ...contatti(cl.telefono, cl.email, { testoWhatsapp: testiEmail.ordine.a_endero.whatsapp_testo.replace('{nome}', String(cl.nome || '').split(' ')[0]).replace('{numero}', r.numero || ''), oggetto: `Endero · ordine ${r.numero || ''}` }),
    },
    // l'indirizzo a cui partirebbe l'email dell'avanzamento (lo dice la conferma prima di mandarla)
    emailAvviso: emailDelCliente({ emailCliente: r.email_pagamento, ordine: o }),
    // (superata: le misure sono state corrette dopo e la tabella delle taglie non c'era per rifarla)
    taglia: t ? { riga: t.riga || '', daVerificare: !!t.daVerificare, motivi: Array.isArray(t.motivi) ? t.motivi : [], superata: !!t.superata } : null,
    camicie: camicie.map((c, i) => ({
      titolo: tot > 1 ? a.camicia_n.replace('{n}', i + 1).replace('{tot}', tot) : a.camicia,
      scelte: scelteCamicia(c, perEndero),
      tessuti: tessutiOrdine(c, veri, perEndero).map((x) => tessuto(x, nomi)),
    })),
    misure: o.misure ? misureOrdine(o) : [],
    consegna: o.spedizione ? consegna(o) : [],
    paese: o.spedizione?.indirizzo?.paese ? nomePaese(o.spedizione.indirizzo.paese) : '',
    importi: o.conti ? importi(o, { totaleCentesimi: totale }) : [],
    totale, pagatoCentesimi: pagatoC,
    pagamento: r.stato !== 'pagato' ? '' : prova ? testiEmail.ordine.prova.pagamento : a.voci.pagato_stripe,
    diverso: r.stato === 'pagato' && pagatoC !== null && pagatoC !== totale,
    codice: r.codice || (o.conti?.codice && o.conti.codice.applicato !== false ? o.conti.codice.codice : ''),
    // per i moduli «Modifica» (cliente, indirizzo, misure) e per la conferma di «Cancella l'ordine»
    modifica: grezzo ? modifica(o) : null,
    // si può ancora pagare su Stripe (la conferma dice che non potrà più: una pagina di Stripe dura al più 24 ore); il
    // codice sconto conta come usato
    pagabile: r.stato === 'da_pagare' && /^cs_/.test(String(r.sessione || '')) && !prova && Date.now() - Date.parse(r.creato) < 24 * 3600e3,
    codiceUsato: r.stato !== 'annullato' && !!r.codice,
    // pagato, ma le email a Endero non sono ancora partite (le rimanda il cron): la conferma di «Cancella» lo dice
    // (riprova del 2026-12-09)
    emailNonPartite: r.stato === 'pagato' && r.email_inviate !== 1,
  };
}

/** L'ordine per numero (E-2026-000123) o per id (32 cifre esadecimali). */
async function trova(env, chiave) {
  const k = String(chiave || '').trim();
  if (!k || k.length > 64) return null;
  return env.DB.prepare('SELECT * FROM ordini WHERE numero = ?1 OR id = ?1').bind(k).first();
}

/** Il CSV per Excel: una riga per ordine. Euro con la virgola, date all'italiana (ora di Roma). */
function esporta(righe, nomi) {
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
      camicie.map((x) => `${x.quantita > 1 ? `${x.quantita} × ` : ''}${tessutoSito(x.tessuto, { nomi, conPartenza: true })}`).join(' + '),
      camicie.map((x) => conNuovo(COLLI.get(x.collo) || x.collo || '', nomi.colli?.[x.collo])).join(' + '),
      modo ? [modo.nome, modo.giorni ? modo.dettaglio : ''].filter(Boolean).join(' · ') : '',
      ind ? `${ind.destinatario}, ${ind.indirizzo}, ${ind.cap} ${ind.citta}${ind.provincia ? ` (${ind.provincia})` : ''}` : '',
      ind ? nomePaese(ind.paese) : '',
      r.codice || '', euro(Number.isInteger(c.pieno) && Number.isInteger(c.capi) ? c.pieno - c.capi : ''), euro(r.spedizione_centesimi), euro(r.totale_centesimi),
      // (un ordine di prova non ha incassato niente: vuoto, così la somma della colonna in Excel sono soldi veri)
      r.stato === 'pagato' && !diProva(r) ? euro(r.pagato_centesimi ?? r.totale_centesimi) : '', r.corriere || '', r.tracciamento || '', t?.riga || '',
    ];
  })]);
}

/** Cambia l'avanzamento (e corriere e numero di spedizione), e manda l'email al cliente se è il suo momento. */
/** Stato, corriere e numero di spedizione (PATCH ordini/<id>). Esportata per le prove. */
export async function avanzaOrdine(r, riga) {
  const d = await corpoJson(r.request);
  if (!d) return errore('Richiesta non valida.', 400);
  if (riga.stato !== 'pagato') return errore('Solo gli ordini pagati vanno avanti.', 422);
  const o = ordineDiOggi(leggi(riga.ordine) || {}) || {};
  const ritiro = ritiroDi(o);
  const validi = (ritiro ? PASSI.ritiro : PASSI.spedizione).map(([id]) => id);
  const prima = { avanzamento: riga.avanzamento || 'nuovo', tracciamento: riga.tracciamento || '', corriere: riga.corriere || '' };
  // due schede aperte sullo stesso ordine: la pagina manda ciò che mostrava (`prima`) e, se nel frattempo un'altra lo ha
  // cambiato, non si salva (409, la scheda si ricarica: riprova del 2026-12-09, prima vinceva l'ultima che salvava)
  const cambiato409 = () => json({ ok: false, errore: CAMBIATO, cambiato: true }, 409);
  const visti = d.prima && typeof d.prima === 'object' ? d.prima : null;
  if (visti && (String(visti.avanzamento || 'nuovo') !== prima.avanzamento || String(visti.tracciamento ?? '') !== prima.tracciamento
    || String(visti.corriere ?? '') !== prima.corriere)) return cambiato409();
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
    // (e solo se è ancora com'era letto qui: due salvataggi nello stesso istante)
    const comEra = "AND COALESCE(NULLIF(avanzamento, ''), 'nuovo') = ? AND COALESCE(tracciamento, '') = ?";
    let fatto;
    try {
      fatto = await r.env.DB.prepare(`UPDATE ordini SET avanzamento = ?, tracciamento = ?, corriere = ?, ${avanza ? "avanzato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), " : ''}aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ? ${comEra} AND COALESCE(corriere, '') = ?`)
        .bind(dopo.avanzamento, dopo.tracciamento, dopo.corriere, riga.id, prima.avanzamento, prima.tracciamento, prima.corriere).run();
    } catch (e) {
      // (un database senza la colonna del corriere, db/gestione-ordini.sql non ancora lanciato: il corriere non si salva)
      if (!/no such column/i.test(String(e?.message || e))) throw e;
      fatto = await r.env.DB.prepare(`UPDATE ordini SET avanzamento = ?, tracciamento = ?, ${avanza ? "avanzato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), " : ''}aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ? ${comEra}`)
        .bind(dopo.avanzamento, dopo.tracciamento, riga.id, prima.avanzamento, prima.tracciamento).run();
    }
    if (!Number(fatto?.meta?.changes || 0)) return cambiato409();
    // nel registro il numero di spedizione non si scrive (2026-12-09: è un dato della consegna del cliente, e il registro
    // resta anche dopo l'ordine): si dice solo che è cambiato
    const numeroCambiato = dopo.tracciamento !== prima.tracciamento;
    const parti = [];
    if (avanza) parti.push(`${NOME_PASSO[prima.avanzamento] || prima.avanzamento} → ${NOME_PASSO[dopo.avanzamento]}`);
    if (dopo.corriere !== prima.corriere) parti.push(dopo.corriere ? `corriere ${dopo.corriere}` : 'corriere tolto');
    if (numeroCambiato) parti.push(dopo.tracciamento ? 'numero di spedizione cambiato' : 'numero di spedizione tolto');
    const senzaNumero = (x) => ({ avanzamento: x.avanzamento, corriere: x.corriere });
    await r.registra({ cosa: 'ordine', rif: riga.numero || riga.id, frase: `Ordine ${riga.numero || ''}: ${parti.join(', ')}`, prima: senzaNumero(prima),
      dopo: { ...senzaNumero(dopo), ...(numeroCambiato ? { numero_spedizione: dopo.tracciamento ? 'cambiato' : 'tolto' } : {}) } });
  }
  // l'email al cliente: entrando in «Spedito» o «Pronta da ritirare», una volta sola per ordine
  const email = CON_EMAIL.includes(dopo.avanzamento) && dopo.avanzamento !== prima.avanzamento ? await avvisa(r, riga.id) : null;
  const nuova = await r.env.DB.prepare('SELECT * FROM ordini WHERE id = ?').bind(riga.id).first();
  return json({ ok: true, ordine: await scheda(r.env, nuova), email });
}

/** Manda al cliente l'email di un passo (o la scrive nei registri, sul sito di prova): { partita, a, motivo }. */
async function mandaAvviso(env, preso, passo) {
  const dati = { numero: preso.numero, ordine: leggi(preso.ordine) || {}, emailCliente: preso.email_pagamento, tracciamento: preso.tracciamento, corriere: preso.corriere, prova: diProva(preso) };
  if (sitoDiProva(env)) {
    // il sito di prova ha clienti finti: l'email non parte mai, si scrive nei registri
    const a = emailDelCliente(dati);
    console.log(`sito di prova: email «${passo}» dell'ordine ${preso.numero} non mandata a ${a}`);
    return { partita: false, a, motivo: a ? 'spenta' : 'senza_email' };
  }
  return avvisaAvanzamento(env, dati, passo);
}
const senzaColonna = (e, nome) => new RegExp(`no such column:? ${nome}`, 'i').test(String(e?.message || e));

/**
 * L'email dell'avanzamento: la si «prende» (avvisato = adesso, solo se era vuoto, e il numero che parte con lei), poi
 * si manda; se non parte, si lascia, così si può riprovare. Restituisce { esito: 'partita'|'gia_partita'|'spenta'|
 * 'senza_email'|'errore', a }.
 */
async function avvisa(r, id) {
  const { env } = r;
  const prendi = (conNumero) => env.DB.prepare(`UPDATE ordini SET avvisato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')${conNumero ? ', avvisato_numero = tracciamento' : ''}
    WHERE id = ? AND avvisato IS NULL AND stato = 'pagato' RETURNING *`).bind(id).first();
  let preso, conNumero = true;
  try {
    try { preso = await prendi(true); } catch (e) {
      // (un database senza db/gestione-spedizione.sql: l'email parte lo stesso, il numero non si ricorda)
      if (!senzaColonna(e, 'avvisato_numero')) throw e;
      conNumero = false;
      preso = await prendi(false);
    }
  } catch (e) {
    // (senza la colonna avvisato: non si saprebbe se è già partita, e non si manda)
    console.error('email dell\'avanzamento non mandata', String(e?.message || e));
    return { esito: 'spenta', a: '' };
  }
  if (!preso) return { esito: 'gia_partita', a: '' };
  const passo = CON_EMAIL.includes(preso.avanzamento) ? preso.avanzamento : ritiroDi(ordineDiOggi(leggi(preso.ordine) || {})) ? 'pronta' : 'spedito';
  const esito = await mandaAvviso(env, preso, passo);
  if (!esito.partita) {
    await env.DB.prepare(`UPDATE ordini SET avvisato = NULL${conNumero ? ', avvisato_numero = NULL' : ''} WHERE id = ? AND avvisato = ?`).bind(id, preso.avvisato).run().catch(() => {});
    return { esito: esito.motivo || 'errore', a: esito.a || '' };
  }
  await r.registra({ cosa: 'ordine', rif: preso.numero || id, frase: `Ordine ${preso.numero || ''}: email «${NOME_PASSO[passo]}» mandata al cliente` });
  return { esito: 'partita', a: esito.a };
}

/**
 * Il numero di spedizione corretto dopo l'email (revisione del 2026-12-09): di nuovo l'email «Spedito», con il numero
 * di adesso, una volta per numero. Lo si «prende» come l'email (avvisato_numero = il numero di adesso, solo se il
 * cliente ne ha un altro), così due tocchi insieme ne mandano una; se non parte, torna il numero di prima.
 */
async function avvisaNumero(r, riga) {
  const { env } = r;
  if (!numeroVecchio(riga)) return { esito: 'gia_partita', a: '' };
  let preso;
  try {
    preso = await env.DB.prepare(`UPDATE ordini SET avvisato_numero = tracciamento WHERE id = ? AND stato = 'pagato' AND avanzamento = 'spedito'
      AND avvisato IS NOT NULL AND tracciamento <> '' AND avvisato_numero = ? AND avvisato_numero <> tracciamento RETURNING *`)
      .bind(riga.id, riga.avvisato_numero).first();
  } catch (e) {
    console.error('numero di spedizione corretto non mandato', String(e?.message || e));
    return { esito: 'spenta', a: '' };
  }
  if (!preso) return { esito: 'gia_partita', a: '' };
  const esito = await mandaAvviso(env, preso, 'spedito');
  if (!esito.partita) {
    await env.DB.prepare('UPDATE ordini SET avvisato_numero = ? WHERE id = ? AND avvisato_numero = ?').bind(riga.avvisato_numero, riga.id, preso.tracciamento).run().catch(() => {});
    return { esito: esito.motivo || 'errore', a: esito.a || '' };
  }
  // (senza il numero: nel registro non si scrive)
  await r.registra({ cosa: 'ordine', rif: preso.numero || riga.id, frase: `Ordine ${preso.numero || ''}: numero di spedizione corretto mandato al cliente` });
  return { esito: 'partita', a: esito.a };
}

export async function api(r) {
  const { env, metodo, parti, url } = r;
  // l'elenco e l'esportazione
  if (metodo === 'GET' && (!parti.length || parti[0] === 'esporta')) {
    const filtro = FILTRI.find(([id]) => id === url.searchParams.get('filtro')) || FILTRI[0];
    const cerca = ricerca(url.searchParams.get('cerca'));
    // prove=0: senza gli ordini di prova (elenco, numeri dei filtri, esportazione)
    const senzaProve = url.searchParams.get('prove') === '0';
    const quali = senzaProve ? `NOT ${PROVA_SQL}` : '1 = 1';
    if (parti[0] === 'esporta') {
      const { results } = await env.DB.prepare(`SELECT * FROM ordini WHERE ${filtro[2]} AND ${quali} AND ${cerca.sql} ORDER BY n DESC LIMIT 5000`).bind(...cerca.valori).all();
      const oggi = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date());
      return scarica(esporta(results, await nomiDelSito(env)), `ordini-endero-${oggi}.csv`);
    }
    const prima = Number(url.searchParams.get('prima')) || 0;
    const valori = [...cerca.valori];
    // (la ricerca, se c'è, è ?1: allora il segno di dove si era arrivati è ?2)
    const p = cerca.valori.length ? '?2' : '?1';
    const [elenco, conti] = await env.DB.batch([
      env.DB.prepare(`SELECT n, id, numero, creato, pagato, stato, avanzamento, pagamento, sessione, email, quantita, totale_centesimi, ordine, codice
        FROM ordini WHERE ${filtro[2]} AND ${quali} AND ${cerca.sql} AND (${p} = 0 OR n < ${p}) ORDER BY n DESC LIMIT ${PAGINA + 1}`).bind(...valori, prima),
      // i numeri dei filtri (senza le prove, se sono fuori) e quante prove restano fuori dal filtro scelto
      env.DB.prepare(`SELECT ${FILTRI.map(([id, , sql]) => `SUM(CASE WHEN ${sql} AND ${quali} THEN 1 ELSE 0 END) AS ${id}`).join(', ')},
        SUM(CASE WHEN ${filtro[2]} AND ${PROVA_SQL} THEN 1 ELSE 0 END) AS prove FROM ordini WHERE ${cerca.sql}`).bind(...valori),
    ]);
    return json({
      ok: true,
      ordini: elenco.results.slice(0, PAGINA).map(voce),
      altri: elenco.results.length > PAGINA,
      ultimo: elenco.results.slice(0, PAGINA).at(-1)?.n || 0,
      filtri: FILTRI.map(([id, nome]) => ({ id, nome, quanti: conti.results[0]?.[id] || 0 })),
      // gli ordini di prova lasciati fuori (con prove=0), nel filtro e nella ricerca di adesso
      prove: senzaProve ? conti.results[0]?.prove || 0 : 0,
    });
  }
  const riga = await trova(env, parti[0]);
  if (!riga) return nonTrovato();
  if (metodo === 'GET' && parti.length === 1) return json({ ok: true, ordine: await scheda(env, riga), note: await leggiNote(env, 'ordine', riga.id) });
  if (metodo === 'PATCH' && parti.length === 1) return avanzaOrdine(r, riga);
  if (metodo === 'DELETE' && parti.length === 1) return cancellaOrdine(r, riga);
  if (metodo === 'PATCH' && parti[1] === 'dati' && parti.length === 2) return correggiOrdine(r, riga, { scheda });
  if (metodo === 'POST' && parti[1] === 'email') {
    if (riga.stato !== 'pagato' || !CON_EMAIL.includes(riga.avanzamento)) return errore('L\'email parte quando l\'ordine è spedito o pronto da ritirare.', 422);
    const email = await avvisa(r, riga.id);
    const nuova = await env.DB.prepare('SELECT * FROM ordini WHERE id = ?').bind(riga.id).first();
    return json({ ok: true, ordine: await scheda(env, nuova), email });
  }
  if (metodo === 'POST' && parti[1] === 'numero') {
    if (riga.stato !== 'pagato' || riga.avanzamento !== 'spedito') return errore('Il numero corretto si manda quando l\'ordine è spedito.', 422);
    const email = await avvisaNumero(r, riga);
    const nuova = await env.DB.prepare('SELECT * FROM ordini WHERE id = ?').bind(riga.id).first();
    return json({ ok: true, ordine: await scheda(env, nuova), email });
  }
  // (nel registro le note di un ordine hanno il suo numero, che si legge anche dopo: 2026-12-09)
  const numero = riga.numero || riga.id;
  if (metodo === 'POST' && parti[1] === 'note' && parti.length === 2) return aggiungiNota(r, 'ordine', riga.id, `Nota sull'ordine ${riga.numero || ''}`, { rifRegistro: numero });
  if ((metodo === 'PATCH' || metodo === 'DELETE') && parti[1] === 'note' && parti.length === 3) {
    return cambiaNota(r, 'ordine', riga.id, parti[2], `${metodo === 'DELETE' ? 'Nota tolta dall\'ordine' : 'Nota cambiata sull\'ordine'} ${riga.numero || ''}`, { rifRegistro: numero });
  }
  return errore('Non trovato.', 404);
}
