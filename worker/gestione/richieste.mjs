// Backoffice, «Richieste» (proprietario, 2026-12-08: «vedere le richieste fatte da fornitore e come cliente per la presa
// delle misure»): quello che arriva dai moduli del sito (presa misure, rivenditore, messaggio), con i tasti per
// rispondere, «Segna come gestita» e le note interne.
//
//   GET   /gestione/api/richieste?filtro=&cerca=&prima=   → { richieste, altre, filtri } (le più nuove in cima)
//   GET   /gestione/api/richieste/esporta?filtro=&cerca=  → CSV per Excel, una riga per richiesta
//   GET   /gestione/api/richieste/<id>                     → { richiesta, note }
//   PATCH /gestione/api/richieste/<id>  { gestita }        → { richiesta }
//   POST  /gestione/api/richieste/<id>/note  { testo }     → { note }
//   PATCH|DELETE /gestione/api/richieste/<id>/note/<n>      → { note }  (cambia o toglie una nota)
//   PATCH  /gestione/api/richieste/<id>/dati  { campi del suo tipo, prima } → { richiesta }   (corregge i dati)
//   DELETE /gestione/api/richieste/<id>                     → cancella la richiesta, con le sue note
//
// Correggere e cancellare (proprietario, 2026-12-09: «delle richieste fatte: alcune erano dei test. Non mi dà la
// possibilità di cancellarli… Tutto quello che è presente sul sito può essere… aggiornato, modificato e cancellato»): si
// correggono tutti i campi del modulo del suo tipo, con le stesse regole del modulo pubblico (worker/richiesta.mjs). Il
// tipo, il giorno in cui è arrivata, la pagina e il Paese da cui si è scritto non si correggono. Un giorno preferito già
// passato resta buono se non si cambia; uno nuovo deve essere da oggi in poi; lo stesso per una scelta che non c'è più
// fra quelle del modulo (un rivenditore di prima del 28 novembre con «Marchio», diventato «Brand»). Nel registro solo che
// cosa è cambiato. Due schede aperte (verifica del 2026-12-09): la correzione porta i valori con cui si è aperta la
// finestra (`prima`); se nel database non sono più quelli, 409 con `cambiato: true` e la pagina ricarica la scheda.
//
// Le righe della scheda sono quelle dell'email che arriva a Endero (worker/email.mjs, righe): anche i dati propri dei
// rivenditori (città, Paese, interesse…), con le etichette della loro pagina. In fondo, in parole (revisione del
// 2026-12-09: niente indirizzi né «Collegato da»), da quale pagina è partita e da dove scrive.
import { json, errore, nonTrovato, corpoJson, csv, scarica } from './base.mjs';
import { leggiNote, aggiungiNota, cambiaNota } from './note.mjs';
import { contatti, modelloLike } from './ordini.mjs';
import { righe } from '../email.mjs';
import { PAGINE } from './sito-testi.mjs';
import { comuniPuliti, sbagliComuni, dettagliRivenditore, sbagliRivenditore, pulisci, CAMPI_RIVENDITORE, FASCE, MASSIMI } from '../richiesta.mjs';
import { chiaveTelefono, chiaveEmail } from '../conservazione.mjs';
import rivenditori from '../../contenuti/it/diventa-rivenditore.json';
import suMisura from '../../contenuti/it/su-misura.json';
import doveSiamo from '../../contenuti/it/dove-siamo.json';
import testiEmail from '../../contenuti/it/email.json';

const PAGINA = 50;
export const TIPI = { 'presa-misure': 'Presa misure', rivenditore: 'Rivenditore', contatto: 'Messaggio' };
// i filtri: [id, nome, condizione SQL]
export const FILTRI = [
  ['da_gestire', 'Da gestire', 'gestita = 0'],
  ['tutte', 'Tutte', '1 = 1'],
  ['presa-misure', 'Presa misure', "tipo = 'presa-misure'"],
  ['rivenditore', 'Rivenditori', "tipo = 'rivenditore'"],
  ['contatto', 'Messaggi', "tipo NOT IN ('presa-misure', 'rivenditore')"],
];

const tipoDi = (t) => (TIPI[t] ? t : 'contatto');
const leggi = (x) => { try { const v = x ? JSON.parse(x) : {}; return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } };

function ricerca(cerca) {
  const like = modelloLike(cerca);
  if (!like) return { sql: '1 = 1', valori: [] };
  return { sql: "(nome LIKE ?1 ESCAPE '\\' OR email LIKE ?1 ESCAPE '\\' OR telefono LIKE ?1 ESCAPE '\\' OR messaggio LIKE ?1 ESCAPE '\\' OR dettagli LIKE ?1 ESCAPE '\\')", valori: [like] };
}

/** Una riga dell'elenco: chi, che cosa, quando. */
function voce(r) {
  const d = leggi(r.dettagli);
  const tipo = tipoDi(r.tipo);
  // sotto il nome una cosa utile per tipo: il giorno scelto, la città e il negozio, l'inizio del messaggio
  const giorno = r.giorno ? new Intl.DateTimeFormat('it-IT', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${r.giorno}T12:00:00Z`)) : '';
  const cosa = tipo === 'presa-misure' ? [giorno && `Il ${giorno}`, r.fascia].filter(Boolean).join(' · ')
    : tipo === 'rivenditore' ? [d.attivita, d.citta, d.nazione && d.nazione !== 'Italia' ? d.nazione : ''].filter(Boolean).join(' · ')
      : String(r.messaggio || '').replace(/\s+/g, ' ').slice(0, 80);
  return { id: r.id, creata: r.creata, tipo, tipoNome: TIPI[tipo], nome: r.nome, telefono: r.telefono, email: r.email, gestita: !!r.gestita, cosa };
}

/** Il nome della pagina da cui è partita la richiesta («/camicie-su-misura/» → «Su misura»), o '' se non si sa. */
export function nomePagina(percorso) {
  const p = String(percorso || '').split(/[?#]/)[0];
  if (!p.startsWith('/')) return '';
  const pagina = PAGINE.filter((x) => x.gruppo !== 'tutte' && (p === x.indirizzo || (x.indirizzo !== '/' && p.startsWith(x.indirizzo))))
    .sort((a, b) => b.indirizzo.length - a.indirizzo.length)[0];
  return pagina?.nome || '';
}

/** Il Paese da cui si è scritto, per nome («IT» → «Italia»), o '' se non si sa. */
function paeseDi(codice) {
  const c = String(codice || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(c) || c === 'XX' || c === 'T1') return '';
  try { return new Intl.DisplayNames(['it'], { type: 'region' }).of(c) || ''; } catch { return ''; }
}

// ------------------------------------------------------------------ il modulo «Modifica»

const senzaFacoltativo = (t) => String(t || '').replace(/\s*\(facoltativ[oa]\)\s*$/i, '');
/**
 * Le caselle del modulo «Modifica» di un tipo, con le etichette dei moduli del sito: [{ nome, etichetta, tipo, max,
 * opzioni?, obbligatorio? }]; tipi: testo, telefono, email, data, area, scelta, scelte (più caselle da spuntare).
 */
function campiDi(tipo) {
  if (tipo === 'rivenditore') {
    return rivenditori.modulo.campi.map((c) => ({
      nome: c.nome, etichetta: c.etichetta, max: c.max || (c.nome === 'messaggio' ? MASSIMI.messaggio : 160), obbligatorio: !!c.obbligatorio,
      tipo: { 'scelta-multipla': 'scelte', 'scelta-singola': 'scelta' }[c.tipo] || c.tipo,
      ...(c.opzioni ? { opzioni: c.tipo === 'scelta-singola' ? ['', ...c.opzioni] : c.opzioni } : {}),
    }));
  }
  const m = tipo === 'presa-misure' ? suMisura.come_funziona.modulo : doveSiamo.contatti.modulo;
  return [
    { nome: 'nome', etichetta: m.nome, tipo: 'testo', max: MASSIMI.nome, obbligatorio: true },
    { nome: 'telefono', etichetta: m.telefono, tipo: 'telefono', max: MASSIMI.telefono, obbligatorio: true },
    { nome: 'email', etichetta: m.email, tipo: 'email', max: MASSIMI.email },
    ...(tipo === 'presa-misure' ? [
      { nome: 'giorno', etichetta: m.giorno, tipo: 'data' },
      { nome: 'fascia', etichetta: m.fascia, tipo: 'scelta', opzioni: ['', ...FASCE] },
    ] : []),
    { nome: 'messaggio', etichetta: m.note, tipo: 'area', max: MASSIMI.messaggio, obbligatorio: tipo === 'contatto' },
  ];
}
/** I valori di adesso, per il modulo «Modifica». */
function valoriDi(r) {
  const tipo = tipoDi(r.tipo);
  const d = leggi(r.dettagli);
  const v = { nome: r.nome || '', telefono: r.telefono || '', email: r.email || '', messaggio: r.messaggio || '' };
  if (tipo === 'presa-misure') Object.assign(v, { giorno: r.giorno || '', fascia: r.fascia || '' });
  if (tipo === 'rivenditore') for (const c of CAMPI_RIVENDITORE) v[c.nome] = c.tipo === 'scelta-multipla' ? (Array.isArray(d[c.nome]) ? d[c.nome] : []) : String(d[c.nome] ?? '');
  return v;
}

/** La scheda: tutte le righe della richiesta, e i tasti per rispondere. */
function scheda(r) {
  const tipo = tipoDi(r.tipo);
  const d = leggi(r.dettagli);
  const nome = String(r.nome || '').split(' ')[0];
  return {
    id: r.id, creata: r.creata, tipo, tipoNome: TIPI[tipo], nome: r.nome, telefono: r.telefono, email: r.email, gestita: !!r.gestita,
    // il modulo «Modifica»: le caselle del suo tipo e i valori di adesso
    modifica: { campi: campiDi(tipo), valori: valoriDi(r) },
    righe: [...righe({ ...r, tipo }, { tecniche: false }), ['Mandata dalla pagina', nomePagina(r.pagina)], ['Da dove scrive', paeseDi(r.paese)]].filter(([, v]) => v),
    ...contatti(r.telefono, r.email, {
      testoWhatsapp: testiEmail.a_endero.whatsapp_testo.replace('{nome}', nome),
      oggetto: `Endero · ${TIPI[tipo]}`,
      // (il numero dei rivenditori esteri si legge con il loro Paese, come nell'email a Endero)
      paese: tipo === 'rivenditore' ? d.nazione : '',
    }),
  };
}

/** Il CSV per Excel: una riga per richiesta, con i campi dei rivenditori in colonne loro. */
function esporta(elenco) {
  const ora = new Intl.DateTimeFormat('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' });
  const giorno = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? s.split('-').reverse().join('/') : s || '');
  const base = ['nome', 'telefono', 'email', 'messaggio'];
  const extra = rivenditori.modulo.campi.filter((c) => !base.includes(c.nome));
  const testa = ['Data', 'Tipo', 'Nome', 'Telefono', 'Email', 'Giorno preferito', 'Fascia oraria', ...extra.map((c) => c.etichetta.replace(/\s*\(facoltativ[oa]\)\s*$/i, '')), 'Messaggio', 'Gestita', 'Pagina'];
  return csv([testa, ...elenco.map((r) => {
    const d = leggi(r.dettagli);
    return [ora.format(new Date(r.creata)).replace(',', ''), TIPI[tipoDi(r.tipo)], r.nome, r.telefono, r.email, giorno(r.giorno), r.fascia,
      ...extra.map((c) => (Array.isArray(d[c.nome]) ? d[c.nome].join(', ') : d[c.nome] ?? '')), r.messaggio, r.gestita ? 'sì' : 'no', r.pagina];
  })]);
}

// le parole del registro: che cosa è cambiato, mai i valori (nomi, telefoni, email sono dati del cliente)
const CORTI = { nome: 'nome', telefono: 'telefono', email: 'email', giorno: 'giorno preferito', fascia: 'fascia oraria', messaggio: 'messaggio',
  ...Object.fromEntries(CAMPI_RIVENDITORE.map((c) => { const e = senzaFacoltativo(c.etichetta); return [c.nome, e.charAt(0).toLowerCase() + e.slice(1)]; })) };

const CAMBIATA = 'Qualcun altro ha appena cambiato questa richiesta: ricontrolla i dati e riprova.';
const PAGINA_VECCHIA = 'La pagina è da aggiornare: ricaricala e riprova.';
/** Un valore del modulo, per confrontarlo: le liste come liste, il resto come testo. */
const comeTesto = (v, lista) => JSON.stringify(lista ? (Array.isArray(v) ? v : []) : String(v ?? ''));

/** Corregge i dati di una richiesta (dal corpo: i campi del suo tipo). Gli errori vanno sotto le caselle (`errori`). */
async function correggi(r, riga) {
  const d = await corpoJson(r.request);
  if (!d) return errore('Richiesta non valida.', 400);
  const tipo = tipoDi(riga.tipo);
  // i valori con cui si è aperta la finestra devono essere ancora quelli: un'altra scheda può averli appena cambiati
  const visti = d.prima && typeof d.prima === 'object' && !Array.isArray(d.prima) ? d.prima : null;
  if (!visti) return errore(PAGINA_VECCHIA, 409);
  const ora = valoriDi(riga);
  if (Object.keys(ora).some((k) => comeTesto(visti[k], Array.isArray(ora[k])) !== comeTesto(ora[k], Array.isArray(ora[k])))) {
    return json({ ok: false, errore: CAMBIATA, cambiato: true }, 409);
  }
  const nuova = comuniPuliti((k) => (k === 'tipo' ? tipo : d[k]));
  // una fascia già salvata che non è più fra le scelte resta buona se non si cambia
  if (!nuova.fascia && riga.fascia && d.fascia === riga.fascia) nuova.fascia = riga.fascia;
  // (il Paese conta per il telefono solo dei rivenditori, come nel modulo)
  const errori = sbagliComuni(nuova, { paese: tipo === 'rivenditore' ? pulisci(d.nazione, 60) : '', giornoDiPrima: riga.giorno || '' });
  let dettagli = null;
  if (tipo === 'rivenditore') {
    // (le scelte già salvate che non sono più fra quelle del modulo restano buone se non si cambiano)
    dettagli = dettagliRivenditore((k) => d[k], (k) => (Array.isArray(d[k]) ? d[k] : []), { diPrima: leggi(riga.dettagli) });
    Object.assign(errori, sbagliRivenditore(dettagli));
    nuova.giorno = nuova.fascia = '';
  } else if (tipo !== 'presa-misure') {
    // (un messaggio non ha giorno né fascia nel modulo: restano come sono)
    nuova.giorno = riga.giorno || '';
    nuova.fascia = riga.fascia || '';
  }
  const sbagli = Object.entries(errori);
  if (sbagli.length) return json({ ok: false, errore: sbagli[0][1], campo: sbagli[0][0], errori }, 422);
  const quali = ['nome', 'telefono', 'email', 'giorno', 'fascia', 'messaggio'].filter((k) => String(riga[k] ?? '') !== nuova[k]);
  if (dettagli) {
    const prima = leggi(riga.dettagli);
    for (const c of CAMPI_RIVENDITORE) {
      const vuoto = c.tipo === 'scelta-multipla' ? [] : '';
      if (JSON.stringify(prima[c.nome] ?? vuoto) !== JSON.stringify(dettagli[c.nome])) quali.push(c.nome);
    }
  }
  if (!quali.length) return json({ ok: true, cambiato: false, richiesta: scheda(riga) });
  // i dettagli del rivenditore si riscrivono solo se uno è cambiato
  const nuoviDettagli = dettagli && quali.some((k) => k in dettagli) ? JSON.stringify(dettagli) : riga.dettagli;
  // si scrive solo se la richiesta è ancora quella letta qui (due salvataggi nello stesso istante)
  const fatto = await r.env.DB.prepare(`UPDATE richieste SET nome = ?, telefono = ?, email = ?, giorno = ?, fascia = ?, messaggio = ?, dettagli = ?,
    chiave_telefono = ?, chiave_email = ? WHERE id = ? AND nome IS ? AND telefono IS ? AND email IS ? AND giorno IS ? AND fascia IS ? AND messaggio IS ?
    AND dettagli IS ?`).bind(nuova.nome, nuova.telefono, nuova.email, nuova.giorno, nuova.fascia, nuova.messaggio,
    nuoviDettagli, chiaveTelefono(nuova.telefono), chiaveEmail(nuova.email), riga.id,
    riga.nome ?? null, riga.telefono ?? null, riga.email ?? null, riga.giorno ?? null, riga.fascia ?? null, riga.messaggio ?? null, riga.dettagli ?? null).run();
  if (!Number(fatto?.meta?.changes || 0)) {
    const ancora = await r.env.DB.prepare('SELECT 1 AS c FROM richieste WHERE id = ?').bind(riga.id).first();
    return ancora ? json({ ok: false, errore: CAMBIATA, cambiato: true }, 409) : nonTrovato();
  }
  const cosa = quali.map((k) => CORTI[k] || k).join(', ');
  await r.registra({ cosa: 'richiesta', rif: String(riga.id), frase: `Richiesta n. ${riga.id} (${TIPI[tipo].toLowerCase()}): dati corretti (${cosa})`, dopo: { dati: cosa } });
  const nuovaRiga = await r.env.DB.prepare('SELECT * FROM richieste WHERE id = ?').bind(riga.id).first();
  return nuovaRiga ? json({ ok: true, cambiato: true, richiesta: scheda(nuovaRiga) }) : nonTrovato();
}

/** Cancella una richiesta, con le sue note. */
async function cancella(r, riga) {
  const { env } = r;
  const esiti = await env.DB.batch([
    env.DB.prepare('DELETE FROM richieste WHERE id = ? RETURNING id').bind(riga.id),
    env.DB.prepare("DELETE FROM note WHERE tipo = 'richiesta' AND rif = ?").bind(String(riga.id)),
  ]);
  if (!(esiti[0]?.results || []).length) return nonTrovato();
  const tipo = tipoDi(riga.tipo);
  await r.registra({ cosa: 'richiesta', rif: String(riga.id), frase: `Richiesta n. ${riga.id} (${TIPI[tipo].toLowerCase()}): cancellata`, prima: { tipo, gestita: !!riga.gestita } });
  return json({ ok: true });
}

export async function api(r) {
  const { env, metodo, parti, url } = r;
  if (metodo === 'GET' && (!parti.length || parti[0] === 'esporta')) {
    const filtro = FILTRI.find(([id]) => id === url.searchParams.get('filtro')) || FILTRI[0];
    const cerca = ricerca(url.searchParams.get('cerca'));
    if (parti[0] === 'esporta') {
      const { results } = await env.DB.prepare(`SELECT * FROM richieste WHERE ${filtro[2]} AND ${cerca.sql} ORDER BY id DESC LIMIT 5000`).bind(...cerca.valori).all();
      const oggi = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date());
      return scarica(esporta(results), `richieste-endero-${oggi}.csv`);
    }
    const prima = Number(url.searchParams.get('prima')) || 0;
    const p = cerca.valori.length ? '?2' : '?1';
    const [elenco, conti] = await env.DB.batch([
      env.DB.prepare(`SELECT id, creata, tipo, nome, telefono, email, giorno, fascia, messaggio, dettagli, gestita FROM richieste
        WHERE ${filtro[2]} AND ${cerca.sql} AND (${p} = 0 OR id < ${p}) ORDER BY id DESC LIMIT ${PAGINA + 1}`).bind(...cerca.valori, prima),
      env.DB.prepare(`SELECT ${FILTRI.map(([id, , sql]) => `SUM(CASE WHEN ${sql} THEN 1 ELSE 0 END) AS "${id}"`).join(', ')} FROM richieste WHERE ${cerca.sql}`).bind(...cerca.valori),
    ]);
    return json({
      ok: true,
      richieste: elenco.results.slice(0, PAGINA).map(voce),
      altre: elenco.results.length > PAGINA,
      ultima: elenco.results.slice(0, PAGINA).at(-1)?.id || 0,
      filtri: FILTRI.map(([id, nome]) => ({ id, nome, quanti: conti.results[0]?.[id] || 0 })),
    });
  }
  const id = Number(parti[0]);
  const riga = Number.isInteger(id) && id > 0 ? await env.DB.prepare('SELECT * FROM richieste WHERE id = ?').bind(id).first() : null;
  if (!riga) return nonTrovato();
  if (metodo === 'GET' && parti.length === 1) return json({ ok: true, richiesta: scheda(riga), note: await leggiNote(env, 'richiesta', riga.id) });
  if (metodo === 'PATCH' && parti.length === 1) {
    const d = await corpoJson(r.request);
    if (!d || typeof d.gestita !== 'boolean') return errore('Richiesta non valida.', 400);
    const gestita = d.gestita ? 1 : 0;
    if (gestita !== riga.gestita) {
      await env.DB.prepare('UPDATE richieste SET gestita = ? WHERE id = ?').bind(gestita, riga.id).run();
      // (nel registro il numero della richiesta, non il nome del cliente: il registro resta, la richiesta dopo 24 mesi no)
      await r.registra({ cosa: 'richiesta', rif: String(riga.id), frase: `Richiesta n. ${riga.id} (${TIPI[tipoDi(riga.tipo)].toLowerCase()}): ${gestita ? 'gestita' : 'di nuovo da gestire'}`, prima: { gestita: !!riga.gestita }, dopo: { gestita: !!gestita } });
    }
    return json({ ok: true, richiesta: scheda({ ...riga, gestita }) });
  }
  if (metodo === 'DELETE' && parti.length === 1) return cancella(r, riga);
  if (metodo === 'PATCH' && parti[1] === 'dati' && parti.length === 2) return correggi(r, riga);
  if (metodo === 'POST' && parti[1] === 'note' && parti.length === 2) return aggiungiNota(r, 'richiesta', riga.id, `Nota sulla richiesta n. ${riga.id}`);
  if ((metodo === 'PATCH' || metodo === 'DELETE') && parti[1] === 'note' && parti.length === 3) {
    return cambiaNota(r, 'richiesta', riga.id, parti[2], `${metodo === 'DELETE' ? 'Nota tolta dalla richiesta' : 'Nota cambiata sulla richiesta'} n. ${riga.id}`);
  }
  return errore('Non trovato.', 404);
}
