// Backoffice, «Richieste» (proprietario, 2026-12-08: «vedere le richieste fatte da fornitore e come cliente per la presa
// delle misure»): quello che arriva dai moduli del sito (presa misure, rivenditore, messaggio), con i tasti per
// rispondere, «Segna come gestita» e le note interne.
//
//   GET   /gestione/api/richieste?filtro=&cerca=&prima=   → { richieste, altre, filtri } (le più nuove in cima)
//   GET   /gestione/api/richieste/esporta?filtro=&cerca=  → CSV per Excel, una riga per richiesta
//   GET   /gestione/api/richieste/<id>                     → { richiesta, note }
//   PATCH /gestione/api/richieste/<id>  { gestita }        → { richiesta }
//   POST  /gestione/api/richieste/<id>/note  { testo }     → { note }
//
// Le righe della scheda sono quelle dell'email che arriva a Endero (worker/email.mjs, righe): anche i dati propri dei
// rivenditori (città, Paese, interesse…), con le etichette della loro pagina. In fondo, in parole (revisione del
// 2026-12-09: niente indirizzi né «Collegato da»), da quale pagina è partita e da dove scrive.
import { json, errore, nonTrovato, corpoJson, csv, scarica } from './base.mjs';
import { leggiNote, aggiungiNota } from './note.mjs';
import { contatti, modelloLike } from './ordini.mjs';
import { righe } from '../email.mjs';
import { PAGINE } from './sito-testi.mjs';
import rivenditori from '../../contenuti/it/diventa-rivenditore.json';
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

/** La scheda: tutte le righe della richiesta, e i tasti per rispondere. */
function scheda(r) {
  const tipo = tipoDi(r.tipo);
  const d = leggi(r.dettagli);
  const nome = String(r.nome || '').split(' ')[0];
  return {
    id: r.id, creata: r.creata, tipo, tipoNome: TIPI[tipo], nome: r.nome, telefono: r.telefono, email: r.email, gestita: !!r.gestita,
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
  if (metodo === 'POST' && parti[1] === 'note') return aggiungiNota(r, 'richiesta', riga.id, `Nota sulla richiesta n. ${riga.id}`);
  return errore('Non trovato.', 404);
}
