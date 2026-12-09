// Backoffice, «Registro delle modifiche» (proprietario, 2026-12-08): chi ha cambiato che cosa e quando, dal più nuovo.
//   GET /gestione/api/registro?prima=<id>&cosa=   → { voci: [{ id, quando, email, nome, cosa, rif, frase }], altre }
//   GET /gestione/api/registro/<id>               → { voce: { id, quando, email, nome, cosa, frase, riferimento, righe } }
//
// Aprendo una voce si vede solo ciò che è cambiato, in italiano e con le etichette dei moduli (revisione del
// 2026-12-09: «Prezzo di partenza: 80 € → 85 €», mai il JSON): `righe` = [{ etichetta, prima, dopo }], con `prima`
// null per ciò che è nuovo e `dopo` null per ciò che è tolto ('' è un campo vuoto). `riferimento` è il nome della cosa (il titolo del
// prodotto, il numero dell'ordine o della richiesta: mai il nome di un cliente), o niente. Ciò che non si sa scrivere in parole (identificativi, foto) non si mostra.
import { json, errore, nonTrovato } from './base.mjs';
import { PASSI } from './ordini.mjs';
import { TIPI as TIPI_RICHIESTA } from './richieste.mjs';
import { descrivi } from './codici.mjs';
import { NOMI_AZIENDA } from './azienda.mjs';
import { PAGINE, TESTI, DOMANDE } from './sito-testi.mjs';
import { RIQUADRI, NASCONDIBILI } from '../../src/sezioni-sito.mjs';
import { GIORNI, NOMI_GIORNI } from '../../src/parti/orari.mjs';
import { vociPrezzi, prezziPiatti, scelteDi, nomeConsegna, giornoRoma, TESTI_BARRA } from '../../src/configuratore/impostazioni.mjs';
import testiConfiguratore from '../../contenuti/it/configuratore.json';
import catalogoTessuti from '../../contenuti/it/tessuti.json';

const PAGINA = 50;
const NOME_PASSO = Object.fromEntries([...PASSI.spedizione, ...PASSI.ritiro]);
const TESSUTI = new Map(catalogoTessuti.tessuti.map((t) => [t.id, t.nome]));
const PARTI_CONFIGURATORE = { prezzi: 'Prezzi', scelte: 'Personalizzazioni, colli e consegne', tessuti: 'Tessuti', promo: 'Promo e barra' };
const PARTI_SITO = { azienda: 'Azienda', orari: 'Orari', chiusure: 'Chiusure', testi: 'Testi' };
const MAX_RIGHE = 40;
const CAMPI_SEZIONI = [['sul_sito', 'Sul sito', (v) => sn(v)], ['apertura', 'In cima alla pagina iniziale'], ['foto', 'Foto'], ['alt', 'Cosa si vede nella foto'], ['alto', 'Parte alta in vista', (v) => sn(v)]];

// ------------------------------------------------------------------ i valori in parole

const sn = (v) => (v === true || v === 1 || v === '1' ? 'sì' : 'no');
const MESE = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** '2027-01-06' → «6 gennaio 2027». */
const giorno = (g) => (/^\d{4}-\d{2}-\d{2}$/.test(String(g || '')) ? MESE.format(new Date(`${g}T12:00:00Z`)) : '');
/** Gli euro: `centesimi` true se il numero è in centesimi. */
function euro(v, centesimi = true) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '';
  const x = centesimi ? v / 100 : v;
  const s = new Intl.NumberFormat('it-IT', { minimumFractionDigits: Number.isInteger(x) ? 0 : 2, maximumFractionDigits: 2 }).format(x);
  return `${s.replace(/^(\d)(\d{3})(?=,|$)/, '$1.$2')} €`;
}
const elenco = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' || typeof x === 'number').join(', ') : '');
const parole = (v) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const oggetto = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);

/**
 * Le righe da due oggetti: per ogni campo dell'elenco [chiave, etichetta, scrivi], solo se è cambiato (o, per ciò che
 * è nuovo o tolto, se c'è). `scrivi(valore, oggetto)` dà le parole; '' vuol dire «non si sa scrivere»: la riga salta.
 */
function confronta(prima, dopo, campi) {
  const a = oggetto(prima), b = oggetto(dopo);
  const out = [];
  for (const [k, etichetta, scrivi = parole] of campi) {
    const ha = (o) => !!o && k in o;
    if (!ha(a) && !ha(b)) continue;
    const x = ha(a) ? scrivi(a[k], a) : '', y = ha(b) ? scrivi(b[k], b) : '';
    if (a && b && x === y) continue;
    if (!x && !y) continue;
    out.push({ etichetta, prima: a ? x : null, dopo: b ? y : null });
  }
  return out;
}

/** Un elenco di nomi che ha cambiato ordine (prodotti, categorie): una riga sola. */
const ordine = (prima, dopo) => (Array.isArray(prima) && Array.isArray(dopo) ? [{ etichetta: 'Ordine', prima: elenco(prima), dopo: elenco(dopo) }] : []);

// ------------------------------------------------------------------ le righe di ogni cosa

const conCategoria = (nomi) => (v) => (typeof v === 'string' ? nomi.get(v) || v : '');
const campiProdotto = (nomi) => [
  ['titolo', 'Titolo'], ['categoria', 'Categoria', conCategoria(nomi)], ['prezzo', 'Prezzo', (v) => (v === null ? 'non si mostra' : euro(v))],
  ['descrizione', 'Descrizione'], ['taglie', 'Taglie', elenco], ['colori', 'Colori', elenco],
  ['visibile', 'Sul sito', sn], ['grande', 'Foto grande nel lookbook', sn],
  ['foto', 'Foto', (v) => (Array.isArray(v) ? `${v.length} foto` : '')],
];
const campiCategoria = (nomi) => [
  ['nome', 'Nome'], ['titolo', 'Titolo della pagina'], ['descrizione', 'Testo della pagina'], ['meta', 'Descrizione per Google'],
  ['visibile', 'Sul sito', sn], ['prodotti', 'Prodotti', elenco], ['prodottiIn', 'Prodotti spostati in', conCategoria(nomi)],
];
const CAMPI_CODICE = [
  ['codice', 'Codice'],
  ['tipo', 'Sconto', (_, o) => (typeof o.tipo === 'string' && (o.tipo === 'spedizione' || Number.isFinite(o.valore)) ? descrivi(o) : '')],
  ['attivo', 'Acceso', sn],
  ['scadenza', 'Vale fino al', (v) => giorno(v) || 'non scade'],
  ['usi_massimi', 'Usi in tutto', (v) => (Number(v) > 0 ? String(v) : 'senza limite')],
  ['spesa_minima', 'Spesa minima', (v) => (Number(v) > 0 ? euro(Number(v)) : 'nessuna')],
  ['uno_per_cliente', 'Uno per cliente', sn],
  ['nota', 'Nota (la vedete solo voi)'],
];
const STATI_ORDINE = { pagato: 'pagato', da_pagare: 'da pagare', annullato: 'annullato' };
// (dal 2026-12-09 il numero di spedizione non si scrive più: «numero_spedizione» dice solo «cambiato» o «tolto»; le
// voci di prima con il numero lo perdono quando l'ordine si cancella, worker/gestione/ordini-cambia.mjs. Le correzioni
// dicono quali campi, mai i valori: cliente, indirizzo e misure sono dati del cliente)
const CAMPI_ORDINE = [
  ['stato', 'Stato', (v) => STATI_ORDINE[v] || ''], ['avanzamento', 'A che punto è', (v) => NOME_PASSO[v] || ''], ['corriere', 'Corriere'],
  ['tracciamento', 'Numero di spedizione'], ['numero_spedizione', 'Numero di spedizione'], ['numero_mandato', 'Numero mandato al cliente'],
  ['prova', 'Ordine di prova', sn], ['codice', 'Codice sconto'],
  ['cliente', 'Cliente corretto'], ['indirizzo', 'Indirizzo corretto'], ['misure', 'Misure corrette'], ['taglia', 'Taglia'], ['nota', 'Nota'],
];
// i campi che dicono solo che cosa è successo (senza un «prima»)
const SOLO_DOPO = new Set(['numero_spedizione', 'cliente', 'indirizzo', 'misure', 'taglia', 'dati']);
const CAMPI_RICHIESTA = [
  ['tipo', 'Tipo', (v) => (TIPI_RICHIESTA[v] || '').toLowerCase()], ['gestita', 'Gestita', sn], ['dati', 'Dati corretti'], ['nota', 'Nota'],
];
/** Come confronta, ma i campi di SOLO_DOPO si leggono senza il «prima» («Numero di spedizione: cambiato»). */
const conSoloDopo = (prima, dopo, campi) => campi.flatMap((c) => confronta(prima, dopo, [c]).map((x) => (SOLO_DOPO.has(c[0]) ? { ...x, prima: null } : x)));
const CAMPI_UTENTE = [['email', 'Email'], ['nome', 'Nome'], ['attivo', 'Può entrare', sn]];
const CAMPI_CHIUSURA = [['dal', 'Primo giorno', giorno], ['al', 'Ultimo giorno', giorno], ['frase', 'Perché']];

/** I prezzi del configuratore: le caselle piatte, con le etichette e le unità del modulo. */
function righePrezzi(prima, dopo) {
  const voci = vociPrezzi(testiConfiguratore);
  const scrivi = (tipo) => (v) => (typeof v !== 'number' ? '' : tipo === 'euro' ? euro(v, false) : tipo === 'percento' ? `${v}%` : String(v));
  const piatti = (p) => { try { return oggetto(p) ? prezziPiatti(p) : null; } catch { return null; } };
  return confronta(piatti(prima), piatti(dopo), voci.map((v) => [v.nome, v.etichetta, scrivi(v.tipo)]));
}

/** Personalizzazioni, colli e consegne: quelli che si sono accesi o spenti, e i nomi sul sito cambiati. */
function righeScelte(prima, dopo) {
  const { personalizzazioni, colli, consegne } = scelteDi(testiConfiguratore);
  const out = [];
  const spenti = (o, k) => new Set(Array.isArray(oggetto(o)?.[k]) ? o[k] : []);
  const nomi = (o, k) => oggetto(oggetto(oggetto(o)?.nomi)?.[k]) || {};
  const [pa, pb, ca, cb, sa, sb] = [
    spenti(prima, 'personalizzazioni_spente'), spenti(dopo, 'personalizzazioni_spente'),
    spenti(prima, 'colli_spenti'), spenti(dopo, 'colli_spenti'), spenti(prima, 'consegne_spente'), spenti(dopo, 'consegne_spente'),
  ];
  const [npa, npb, nca, ncb] = [nomi(prima, 'personalizzazioni'), nomi(dopo, 'personalizzazioni'), nomi(prima, 'colli'), nomi(dopo, 'colli')];
  const nome = (n, k, partenza) => (typeof n[k] === 'string' && n[k] ? n[k] : partenza);
  for (const p of personalizzazioni) {
    if (pa.has(p.nome) !== pb.has(p.nome)) out.push({ etichetta: p.etichetta, prima: pa.has(p.nome) ? 'spenta' : 'accesa', dopo: pb.has(p.nome) ? 'spenta' : 'accesa' });
    const [a, b] = [nome(npa, p.nome, p.etichetta), nome(npb, p.nome, p.etichetta)];
    if (a !== b) out.push({ etichetta: `${p.etichetta}: nome sul sito`, prima: a, dopo: b });
  }
  for (const c of colli) {
    if (ca.has(c.id) !== cb.has(c.id)) out.push({ etichetta: `Collo ${c.nome}`, prima: ca.has(c.id) ? 'spento' : 'acceso', dopo: cb.has(c.id) ? 'spento' : 'acceso' });
    const [a, b] = [nome(nca, c.id, c.nome), nome(ncb, c.id, c.nome)];
    if (a !== b) out.push({ etichetta: `Collo ${c.nome}: nome sul sito`, prima: a, dopo: b });
  }
  for (const c of consegne) if (sa.has(c.id) !== sb.has(c.id)) out.push({ etichetta: `Consegna: ${nomeConsegna(c)}`, prima: sa.has(c.id) ? 'spenta' : 'accesa', dopo: sb.has(c.id) ? 'spenta' : 'accesa' });
  return out;
}

/** Tessuti: quelli accesi o spenti e i nomi sul sito cambiati, con il nome di partenza. */
function righeTessuti(prima, dopo) {
  const a = new Set(Array.isArray(oggetto(prima)?.spenti) ? prima.spenti : []), b = new Set(Array.isArray(oggetto(dopo)?.spenti) ? dopo.spenti : []);
  const na = oggetto(oggetto(prima)?.nomi) || {}, nb = oggetto(oggetto(dopo)?.nomi) || {};
  const nome = (n, id, partenza) => (typeof n[id] === 'string' && n[id] ? n[id] : partenza);
  const out = [];
  for (const [id, partenza] of TESSUTI) {
    if (a.has(id) !== b.has(id)) out.push({ etichetta: partenza, prima: a.has(id) ? 'spento' : 'acceso', dopo: b.has(id) ? 'spento' : 'acceso' });
    const [x, y] = [nome(na, id, partenza), nome(nb, id, partenza)];
    if (x !== y) out.push({ etichetta: `${partenza}: nome sul sito`, prima: x, dopo: y });
  }
  return out;
}

/** La promo: come nel suo modulo (le date come giorni, l'ultimo compreso). */
function righePromo(prima, dopo) {
  const modulo = (p) => {
    const o = oggetto(p);
    if (!o) return null;
    const barra = oggetto(o.barra) || {};
    const fine = Date.parse(o.fine);
    return {
      attiva: o.attiva, nome: o.nome, sconto: o.sconto, da: o.da,
      dal: o.inizio ? giornoRoma(Date.parse(o.inizio)) : '', al: Number.isFinite(fine) ? giornoRoma(fine - 1) : '',
      barra: barra.accesa, ...Object.fromEntries(Object.keys(TESTI_BARRA).map((k) => [k, barra[k]])),
    };
  };
  return confronta(modulo(prima), modulo(dopo), [
    ['attiva', 'Promo accesa', sn], ['nome', 'Nome'], ['sconto', 'Sconto (%)', (v) => (typeof v === 'number' ? `${v}%` : '')], ['da', 'Da quante camicie'],
    ['dal', 'Dal giorno', (v) => giorno(v) || 'da subito'], ['al', 'Fino al giorno (compreso)', giorno],
    ['barra', 'Barra accesa', sn], ['etichetta', 'Etichetta'], ['testo', 'Frase'], ['scadenza', 'Scadenza'],
    ['breve', 'Frase corta sul telefono', (v) => parole(v) || 'nessuna'], ['invito', 'Invito al configuratore'], ['invito_breve', 'Invito corto sul telefono'],
  ]);
}

/** Gli orari: un giorno per riga, «09:00–13:00, 15:00–18:00» o «chiuso». */
function righeOrari(prima, dopo) {
  const fasce = (v) => (Array.isArray(v) ? (v.length ? v.map((f) => `${f?.apre || ''}–${f?.chiude || ''}`).join(', ') : 'chiuso') : '');
  return confronta(prima, dopo, GIORNI.map((g) => [g, NOMI_GIORNI[g].charAt(0).toUpperCase() + NOMI_GIORNI[g].slice(1), fasce]));
}

/** I testi delle pagine: «Su misura · Titolo in cima». */
function righeTesti(prima, dopo) {
  const chiavi = [...new Set([...Object.keys(oggetto(prima) || {}), ...Object.keys(oggetto(dopo) || {})])].filter((k) => TESTI.has(k));
  return confronta(prima, dopo, chiavi.map((k) => {
    const t = TESTI.get(k);
    return [k, [PAGINE.find((p) => p.id === t.pagina)?.nome, t.etichetta].filter(Boolean).join(' · ')];
  }));
}

/** Le domande frequenti di una pagina: aggiunte, tolte, risposte cambiate, o l'ordine. */
function righeDomande(prima, dopo) {
  const a = Array.isArray(prima) ? prima.filter(oggetto) : [], b = Array.isArray(dopo) ? dopo.filter(oggetto) : [];
  const out = [];
  for (const v of b) {
    const p = a.find((x) => x.domanda === v.domanda);
    if (!p) out.push({ etichetta: 'Domanda aggiunta', prima: null, dopo: parole(v.domanda) });
    else if (p.risposta !== v.risposta) out.push({ etichetta: `Risposta a «${parole(v.domanda)}»`, prima: parole(p.risposta), dopo: parole(v.risposta) });
  }
  for (const p of a) if (!b.some((x) => x.domanda === p.domanda)) out.push({ etichetta: 'Domanda tolta', prima: parole(p.domanda), dopo: null });
  if (!out.length && a.length && b.length) {
    const x = a.map((v) => parole(v.domanda)).join(' · '), y = b.map((v) => parole(v.domanda)).join(' · ');
    if (x !== y) out.push({ etichetta: 'Ordine delle domande', prima: x, dopo: y });
  }
  return out;
}

/** Le righe di una voce del registro. */
async function righe(env, v) {
  const { cosa, rif, prima, dopo } = v;
  if (prima === null && dopo === null) return [];
  const nomiCategorie = async () => {
    try { return new Map((await env.DB.prepare('SELECT id, nome FROM categorie').all()).results.map((c) => [c.id, c.nome])); } catch { return new Map(); }
  };
  if (cosa === 'prodotto' && rif === 'vetrina') return confronta(prima, dopo, [['vetrina', 'Prodotti in pagina iniziale', elenco]]);
  if (cosa === 'prodotto') return Array.isArray(prima) || Array.isArray(dopo) ? ordine(prima, dopo) : confronta(prima, dopo, campiProdotto(await nomiCategorie()));
  if (cosa === 'categoria') return Array.isArray(prima) || Array.isArray(dopo) ? ordine(prima, dopo) : confronta(prima, dopo, campiCategoria(await nomiCategorie()));
  if (cosa === 'codice') return confronta(prima, dopo, CAMPI_CODICE);
  if (cosa === 'ordine') return conSoloDopo(prima, dopo, CAMPI_ORDINE);
  if (cosa === 'richiesta') return conSoloDopo(prima, dopo, CAMPI_RICHIESTA);
  if (cosa === 'utenti') return confronta(prima, dopo, CAMPI_UTENTE);
  if (cosa === 'configuratore') {
    if (rif === 'prezzi') return righePrezzi(prima, dopo);
    if (rif === 'scelte') return righeScelte(prima, dopo);
    if (rif === 'tessuti') return righeTessuti(prima, dopo);
    if (rif === 'promo') return righePromo(prima, dopo);
  }
  if (cosa === 'sito') {
    if (rif === 'azienda') return confronta(prima, dopo, Object.entries(NOMI_AZIENDA));
    if (rif === 'orari') return righeOrari(prima, dopo);
    if (rif === 'chiusure') return confronta(prima, dopo, CAMPI_CHIUSURA);
    if (rif === 'testi') return righeTesti(prima, dopo);
    if (String(rif).startsWith('domande:')) return righeDomande(prima, dopo);
    // le foto delle sezioni, le sezioni nascoste, la scelta in cima alla pagina iniziale (worker/gestione/sezioni.mjs)
    if (/^(foto|sezione):/.test(String(rif)) || rif === 'apertura') return confronta(prima, dopo, CAMPI_SEZIONI);
  }
  return [];
}

/** Il nome della cosa: il titolo del prodotto, il numero dell'ordine, la parte del sito; '' se non c'è. */
async function riferimento(env, v) {
  const { cosa, rif } = v;
  const r = String(rif || '');
  const daDati = (k) => parole(oggetto(v.prima)?.[k]) || parole(oggetto(v.dopo)?.[k]);
  const leggi = async (sql) => { try { return await env.DB.prepare(sql).bind(r).first(); } catch { return null; } };
  if (!r) return '';
  if (cosa === 'ordine') return /^E-\d{4}-\d+$/.test(r) ? r : (await leggi('SELECT numero FROM ordini WHERE id = ?'))?.numero || '';
  if (cosa === 'richiesta') {
    // il numero e il tipo, come le frasi: mai il nome del cliente (revisione del backoffice, 2026-12-09)
    if (!/^\d+$/.test(r)) return '';
    // (una richiesta cancellata: il tipo lo dice la voce della cancellazione)
    const tipo = (await leggi('SELECT tipo FROM richieste WHERE id = ?'))?.tipo || daDati('tipo');
    return tipo ? `Richiesta n. ${r} (${(TIPI_RICHIESTA[tipo] || TIPI_RICHIESTA.contatto).toLowerCase()})` : `Richiesta n. ${r}`;
  }
  if (cosa === 'prodotto' && r === 'vetrina') return 'Pagina iniziale';
  if (cosa === 'prodotto') return (await leggi('SELECT titolo FROM prodotti WHERE id = ?'))?.titolo || daDati('titolo');
  if (cosa === 'categoria') return (await leggi('SELECT nome FROM categorie WHERE id = ?'))?.nome || daDati('nome');
  if (cosa === 'codice' || cosa === 'utenti') return r;
  if (cosa === 'configuratore') return PARTI_CONFIGURATORE[r] || '';
  if (cosa === 'sito') {
    if (r.startsWith('domande:')) { const p = DOMANDE.find((x) => x.id === r.slice(8)); return p ? `Domande frequenti · ${p.nome}` : ''; }
    if (r.startsWith('foto:')) { const q = RIQUADRI.get(r.slice(5)); return q ? `${q.nomePagina} · ${q.nomeSezione} · ${q.nome}` : ''; }
    if (r.startsWith('sezione:')) { const q = NASCONDIBILI.get(r.slice(8)); return q ? `${q.nomePagina} · ${q.nomeSezione}` : ''; }
    if (r === 'apertura') return 'Pagina iniziale · In cima';
    return PARTI_SITO[r] || '';
  }
  return '';
}

export async function api(r) {
  const { env, metodo, parti, url } = r;
  if (metodo !== 'GET') return errore('Non trovato.', 404);
  if (parti[0]) {
    const v = await env.DB.prepare('SELECT r.*, g.nome FROM registro r LEFT JOIN gestori g ON g.email = r.email WHERE r.id = ?').bind(Number(parti[0]) || 0).first();
    if (!v) return nonTrovato();
    const leggi = (x) => { try { return x === null || x === undefined ? null : JSON.parse(x); } catch { return null; } };
    const voce = { ...v, prima: leggi(v.prima), dopo: leggi(v.dopo) };
    // (una voce vecchia o strana non deve impedire di aprirla: al più senza righe)
    let cambi = [], rif = '';
    try { cambi = (await righe(env, voce)).filter((x) => x.prima || x.dopo); } catch (e) { console.error('registro: righe non scritte', String(e?.message || e)); }
    try { rif = await riferimento(env, voce); } catch { rif = ''; }
    return json({
      ok: true,
      voce: {
        id: v.id, quando: v.quando, email: v.email, nome: v.nome || '', cosa: v.cosa, frase: v.frase, riferimento: rif,
        righe: cambi.slice(0, MAX_RIGHE), altre: Math.max(0, cambi.length - MAX_RIGHE),
      },
    });
  }
  const prima = Number(url.searchParams.get('prima')) || 0;
  const cosa = url.searchParams.get('cosa') || '';
  const { results } = await env.DB.prepare(`SELECT r.id, r.quando, r.email, g.nome, r.cosa, r.rif, r.frase FROM registro r LEFT JOIN gestori g ON g.email = r.email
    WHERE (?1 = 0 OR r.id < ?1) AND (?2 = '' OR r.cosa = ?2) ORDER BY r.id DESC LIMIT ${PAGINA + 1}`).bind(prima, cosa).all();
  return json({ ok: true, voci: results.slice(0, PAGINA), altre: results.length > PAGINA });
}
