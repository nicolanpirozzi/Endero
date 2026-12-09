// Backoffice, «Camicia su misura» e «Promo e barra» (proprietario, 2026-12-08, punto 19 della direzione creativa):
// prezzi, sconti per quantità, spedizioni e massimo di camicie; personalizzazioni e colli accesi o spenti; tessuti
// accesi o spenti; la promo e la sua barra in cima al sito. Si salva nella tabella `impostazioni` (una voce per parte:
// src/configuratore/impostazioni.mjs, CHIAVI) e vale «Subito, appena premi Salva»: le pagine si rifanno (tocca) e il
// Worker che riceve l'ordine le legge a ogni ordine (worker/ordine.mjs).
//   GET   /gestione/api/configuratore/prezzi    → { voci, valori, predefiniti } (euro in centesimi, per le caselle)
//   PUT   /gestione/api/configuratore/prezzi    { caselle piatte: base, scaglione_0, …, sconto_da_0, sconto_0, … }
//         (con «prova»: true, nei PUT, solo i controlli e i cambi in parole, senza salvare: la conferma prima di Salva)
//   GET   /gestione/api/configuratore/scelte    → { personalizzazioni: [{ nome, etichetta, partenza, accesa }],
//                                                   colli: [{ id, nome, partenza, acceso }], consegne: [{ id, nome, dettaglio, zona, accesa }] }
//   PATCH /gestione/api/configuratore/scelte    { personalizzazione, accesa } oppure { collo, acceso } oppure { consegna, accesa };
//                                               { personalizzazione, nome } oppure { collo, nome }: il nome sul sito
//   GET   /gestione/api/configuratore/tessuti   → { categorie, colori, disegni, tessuti: [{ id, nome, partenza, categoria, colore, disegno, acceso, cartella? }] }
//   PATCH /gestione/api/configuratore/tessuti   { ids: [id, …], acceso } oppure { id, nome }: il nome sul sito
// I nomi sul sito (proprietario, 2026-12-09: «Tutto quello che è presente sul sito può essere… modificato»): il nome di
// partenza (quello dei file) rimette le cose com'erano; le voci non si cancellano, si spengono.
//   GET   /gestione/api/configuratore/promo     → { promo: { attiva, nome, da, sconto, dal, al, barra, … }, stato }
//   PUT   /gestione/api/configuratore/promo     { attiva, nome, da, sconto, dal, al, barra, etichetta, testo, breve, scadenza, invito, invito_breve }
// I nomi veri dei tessuti non stanno qui né nel repository: l'elenco dei tessuti li legge dall'archivio RISERVATO (voce
// riservato/tessuti, come la scheda dell'ordine: worker/gestione/ordini.mjs) e li manda solo al backoffice, come
// «cartella» («articolo · codice»), per vederli e cercarli. Senza l'archivio (sito di prova, banco) restano quelli del sito.
import { json, errore, corpoJson, testo } from './base.mjs';
import { riservato } from '../ordine.mjs';
import testiFile from '../../contenuti/it/configuratore.json';
import promoFile from '../../contenuti/it/promo.json';
import catalogo from '../../contenuti/it/tessuti.json';
import {
  CHIAVI, prezziDi, vociPrezzi, prezziPiatti, prezziDaModulo, prezziLetti, scelteDi, scelteLette, tessutiLetti,
  promoDi, promoLetta, TESTI_BARRA, mezzanotteRoma, giornoRoma, NOME_MASSIMO, nomePulito, erroreNome, nomeConsegna,
} from '../../src/configuratore/impostazioni.mjs';

const TESSUTI = new Map(catalogo.tessuti.map((t) => [t.id, t]));
const leggi = (x) => { try { return JSON.parse(x); } catch { return null; } };

/** Le impostazioni del configuratore salvate: { chiave: valore }. */
async function salvate(env) {
  const { results } = await env.DB.prepare("SELECT chiave, valore FROM impostazioni WHERE chiave LIKE 'configuratore.%'").all();
  return Object.fromEntries(results.map((r) => [r.chiave, leggi(r.valore)]));
}
async function scrivi(env, chiave, valore, email) {
  await env.DB.prepare("INSERT INTO impostazioni (chiave, valore, da) VALUES (?1, ?2, ?3) ON CONFLICT (chiave) DO UPDATE SET valore = ?2, da = ?3, aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')")
    .bind(chiave, JSON.stringify(valore), email).run();
}

export async function api(r) {
  const { env, metodo, parti } = r;
  const parte = parti[0] || '';
  if (parte === 'prezzi') return prezzi(r);
  if (parte === 'scelte') return scelte(r);
  if (parte === 'tessuti') return tessuti(r);
  if (parte === 'promo') return promo(r);
  if (!parte && metodo === 'GET') {
    // un riassunto, per chi lo vuole tutto insieme
    const s = await salvate(env);
    return json({ ok: true, prezzi: prezziLetti(s[CHIAVI.prezzi], testiFile) || prezziDi(testiFile), scelte: scelteLette(s[CHIAVI.scelte], testiFile), tessuti: tessutiLetti(s[CHIAVI.tessuti]) });
  }
  return errore('Non trovato.', 404);
}

// ------------------------------------------------------------------ prezzi

/** Le caselle per il modulo: gli euro in centesimi (le caselle «euro» del backoffice li vogliono così). */
function perCaselle(p) {
  const v = prezziPiatti(p);
  const euro = new Set(vociPrezzi(testiFile).filter((x) => x.tipo === 'euro').map((x) => x.nome));
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, euro.has(k) ? x * 100 : x]));
}
const scrittura = (tipo, n) => (tipo === 'euro' ? `${n} €` : tipo === 'percento' ? `${n}%` : String(n));

async function prezzi(r) {
  const { env, metodo, request } = r;
  const s = await salvate(env);
  const prima = prezziLetti(s[CHIAVI.prezzi], testiFile) || prezziDi(testiFile);
  if (metodo === 'GET') {
    return json({ ok: true, voci: vociPrezzi(testiFile), valori: perCaselle(prima), predefiniti: perCaselle(prezziDi(testiFile)) });
  }
  if (metodo !== 'PUT' && metodo !== 'POST') return errore('Non trovato.', 404);
  const d = await corpoJson(request);
  if (!d) return errore('Richiesta non valida.', 400);
  const x = prezziDaModulo(d, testiFile);
  if (!x.prezzi) return errore(x.errore, 422, x.campo);
  const a = prezziPiatti(prima), b = prezziPiatti(x.prezzi);
  const cambi = vociPrezzi(testiFile).filter((v) => a[v.nome] !== b[v.nome]).map((v) => `${v.etichetta}: ${scrittura(v.tipo, a[v.nome])} → ${scrittura(v.tipo, b[v.nome])}`);
  // «prova»: solo i controlli e il prima e dopo, per la conferma prima di salvare
  if (d.prova || !cambi.length) return json({ ok: true, valori: perCaselle(x.prezzi), cambi });
  await scrivi(env, CHIAVI.prezzi, x.prezzi, r.gestore.email);
  await r.registra({ cosa: 'configuratore', rif: 'prezzi', frase: cambi.join('; '), prima, dopo: x.prezzi });
  await r.tocca();
  return json({ ok: true, valori: perCaselle(x.prezzi), cambi });
}

// ------------------------------------------------------------------ personalizzazioni, colli e consegne

async function scelte(r) {
  const { env, metodo, request } = r;
  const s = await salvate(env);
  const ora = scelteLette(s[CHIAVI.scelte], testiFile);
  const { personalizzazioni, colli, consegne } = scelteDi(testiFile);
  // (`etichetta` e `nome` sono quelli sul sito, cambiati o no; `partenza` quelli dei file)
  const elenco = (o) => ({
    personalizzazioni: personalizzazioni.map((p) => ({ ...p, etichetta: o.nomi.personalizzazioni[p.nome] || p.etichetta, partenza: p.etichetta, accesa: !o.personalizzazioni_spente.includes(p.nome) })),
    colli: colli.map((c) => ({ ...c, nome: o.nomi.colli[c.id] || c.nome, partenza: c.nome, acceso: !o.colli_spenti.includes(c.id) })),
    consegne: consegne.map((c) => ({ id: c.id, nome: nomeConsegna(c), dettaglio: c.zona ? '' : c.dettaglio, zona: c.zona, accesa: !o.consegne_spente.includes(c.id) })),
    massimo: NOME_MASSIMO,
  });
  if (metodo === 'GET') return json({ ok: true, ...elenco(ora) });
  if (metodo !== 'PATCH' && metodo !== 'POST') return errore('Non trovato.', 404);
  const d = await corpoJson(request);
  if (!d) return errore('Richiesta non valida.', 400);
  const dopo = JSON.parse(JSON.stringify(ora));
  let frase;
  if (typeof d.personalizzazione === 'string' && 'nome' in d) {
    // il nome sul sito di una personalizzazione (diverso da quelli delle altre voci della camicia)
    const p = personalizzazioni.find((x) => x.nome === d.personalizzazione);
    if (!p) return errore('Richiesta non valida.', 400);
    const altri = testiFile.scheda.camicia.campi.filter((c) => c.nome !== p.nome).map((c) => ora.nomi.personalizzazioni[c.nome] || c.etichetta);
    const x = nomeNuovo(d.nome, p.etichetta, altri);
    if (x.errore) return errore(x.errore, 422, 'nome');
    if (x.nome) dopo.nomi.personalizzazioni[p.nome] = x.nome; else delete dopo.nomi.personalizzazioni[p.nome];
    frase = x.nome ? `Nome sul sito della personalizzazione «${p.etichetta}»: «${x.nome}»` : `Torna al nome di partenza la personalizzazione «${p.etichetta}»`;
  } else if (typeof d.collo === 'string' && 'nome' in d) {
    const c = colli.find((x) => x.id === d.collo);
    if (!c) return errore('Richiesta non valida.', 400);
    const altri = colli.filter((x) => x.id !== c.id).map((x) => ora.nomi.colli[x.id] || x.nome);
    const x = nomeNuovo(d.nome, c.nome, altri);
    if (x.errore) return errore(x.errore, 422, 'nome');
    if (x.nome) dopo.nomi.colli[c.id] = x.nome; else delete dopo.nomi.colli[c.id];
    frase = x.nome ? `Nome sul sito del collo «${c.nome}»: «${x.nome}»` : `Torna al nome di partenza il collo «${c.nome}»`;
  } else if (typeof d.personalizzazione === 'string') {
    const p = personalizzazioni.find((x) => x.nome === d.personalizzazione);
    if (!p || typeof d.accesa !== 'boolean') return errore('Richiesta non valida.', 400);
    dopo.personalizzazioni_spente = d.accesa ? dopo.personalizzazioni_spente.filter((n) => n !== p.nome) : [...new Set([...dopo.personalizzazioni_spente, p.nome])];
    frase = `${d.accesa ? 'Accesa' : 'Spenta'} la personalizzazione «${ora.nomi.personalizzazioni[p.nome] || p.etichetta}»`;
  } else if (typeof d.collo === 'string') {
    const c = colli.find((x) => x.id === d.collo);
    if (!c || typeof d.acceso !== 'boolean') return errore('Richiesta non valida.', 400);
    dopo.colli_spenti = d.acceso ? dopo.colli_spenti.filter((n) => n !== c.id) : [...new Set([...dopo.colli_spenti, c.id])];
    if (dopo.colli_spenti.length >= colli.length) return errore('Almeno un collo deve restare acceso.', 422);
    frase = `${d.acceso ? 'Acceso' : 'Spento'} il collo «${ora.nomi.colli[c.id] || c.nome}»`;
  } else if (typeof d.consegna === 'string') {
    // una consegna spenta sparisce dal passo Spedizione e dalle condizioni; gli ordini già fatti restano com'erano
    const c = consegne.find((x) => x.id === d.consegna);
    if (!c || typeof d.accesa !== 'boolean') return errore('Richiesta non valida.', 400);
    dopo.consegne_spente = d.accesa ? dopo.consegne_spente.filter((n) => n !== c.id) : [...new Set([...dopo.consegne_spente, c.id])];
    if (dopo.consegne_spente.length >= consegne.length) return errore('Almeno un modo di consegna deve restare acceso.', 422);
    frase = `${d.accesa ? 'Accesa' : 'Spenta'} la consegna «${nomeConsegna(c)}»`;
  } else return errore('Richiesta non valida.', 400);
  // (in ordine come nella pagina, così il prima e dopo del registro si confrontano a occhio)
  dopo.personalizzazioni_spente = personalizzazioni.map((p) => p.nome).filter((n) => dopo.personalizzazioni_spente.includes(n));
  dopo.colli_spenti = colli.map((c) => c.id).filter((n) => dopo.colli_spenti.includes(n));
  dopo.consegne_spente = consegne.map((c) => c.id).filter((n) => dopo.consegne_spente.includes(n));
  if (JSON.stringify(dopo) === JSON.stringify(ora)) return json({ ok: true, ...elenco(ora) });
  await scrivi(env, CHIAVI.scelte, dopo, r.gestore.email);
  await r.registra({ cosa: 'configuratore', rif: 'scelte', frase, prima: ora, dopo });
  await r.tocca();
  return json({ ok: true, ...elenco(dopo) });
}

/**
 * Un nome sul sito scritto nel backoffice: { nome } ('' se è quello di partenza: si torna a quello), o { errore }.
 * `altri`: i nomi in vigore delle altre voci dello stesso gruppo.
 */
function nomeNuovo(v, partenza, altri) {
  if (typeof v !== 'string') return { errore: 'Richiesta non valida.' };
  const nome = nomePulito(v);
  if (nome === partenza) return giaPreso(nome, altri) ? { errore: TORNA_PRESO } : { nome: '' };
  const e = erroreNome(nome, altri);
  return e ? { errore: e } : { nome };
}
/** Il nome di partenza può averlo preso nel frattempo un'altra voce: allora non ci si torna (due voci uguali sul sito). */
const giaPreso = (nome, altri) => altri.some((a) => String(a).toLocaleLowerCase('it') === nome.toLocaleLowerCase('it'));
const TORNA_PRESO = 'Questo nome ce l\'ha già un\'altra voce: prima cambia il suo.';

// ------------------------------------------------------------------ tessuti

async function tessuti(r) {
  const { env, metodo, request } = r;
  const s = await salvate(env);
  const letti = tessutiLetti(s[CHIAVI.tessuti]);
  const spenti = new Set(letti.spenti.filter((id) => TESSUTI.has(id)));
  // i nomi sul sito cambiati (solo tessuti del catalogo, diversi da quello di partenza)
  const nomi = Object.fromEntries(Object.entries(letti.nomi).filter(([id, n]) => TESSUTI.has(id) && n !== TESSUTI.get(id).nome));
  const nomeDi = (id) => nomi[id] || TESSUTI.get(id).nome;
  if (metodo === 'GET') {
    const veri = (await riservato(env, 'riservato/tessuti')) || {};
    const cartella = (id) => {
      const v = veri && typeof veri === 'object' ? veri[id] : null;
      return v && typeof v === 'object' ? [v.articolo, v.codice].map((x) => testo(x, 80)).filter(Boolean).join(' · ') : '';
    };
    return json({
      ok: true, categorie: catalogo.categorie, colori: catalogo.colori, disegni: catalogo.disegni, massimo: NOME_MASSIMO,
      tessuti: catalogo.tessuti.map((t) => {
        const c = cartella(t.id);
        // (`nome` è quello sul sito, cambiato o no; `partenza` quello del catalogo)
        return { id: t.id, nome: nomeDi(t.id), partenza: t.nome, categoria: t.categoria, colore: t.colore, disegno: t.disegno, acceso: !spenti.has(t.id), ...(c ? { cartella: c } : {}) };
      }),
    });
  }
  if (metodo !== 'PATCH' && metodo !== 'POST') return errore('Non trovato.', 404);
  const d = await corpoJson(request);
  // il nome sul sito di un tessuto: { id, nome } (il nome di partenza lo rimette com'era)
  if (d && typeof d.id === 'string' && 'nome' in d) {
    const t = TESSUTI.get(d.id);
    if (!t || typeof d.nome !== 'string') return errore(t ? 'Richiesta non valida.' : 'Questo tessuto non c\'è più. Ricarica la pagina.', t ? 400 : 422);
    const n = nomeNuovo(d.nome, t.nome, catalogo.tessuti.filter((x) => x.id !== t.id).map((x) => nomeDi(x.id)));
    if (n.errore) return errore(n.errore, 422, 'nome');
    const via = !n.nome;
    const nome = n.nome || t.nome;
    const prima = { spenti: [...spenti].sort(), nomi };
    const dopoNomi = { ...nomi };
    if (via) delete dopoNomi[t.id]; else dopoNomi[t.id] = nome;
    if (JSON.stringify(dopoNomi) === JSON.stringify(nomi)) return json({ ok: true, id: t.id, nome: nomeDi(t.id), partenza: t.nome });
    // (in ordine di catalogo)
    const ordinati = Object.fromEntries(catalogo.tessuti.filter((x) => dopoNomi[x.id]).map((x) => [x.id, dopoNomi[x.id]]));
    const dopo = { spenti: catalogo.tessuti.map((x) => x.id).filter((id) => spenti.has(id)), nomi: ordinati };
    await scrivi(env, CHIAVI.tessuti, dopo, r.gestore.email);
    await r.registra({ cosa: 'configuratore', rif: 'tessuti', frase: via ? `Torna al nome di partenza il tessuto «${t.nome}»` : `Nome sul sito del tessuto «${t.nome}»: «${nome}»`, prima: { ...prima, spenti: dopo.spenti }, dopo });
    await r.tocca();
    return json({ ok: true, id: t.id, nome: via ? t.nome : nome, partenza: t.nome });
  }
  if (!d || !Array.isArray(d.ids) || !d.ids.length || d.ids.length > catalogo.tessuti.length || typeof d.acceso !== 'boolean') return errore('Richiesta non valida.', 400);
  const ids = [...new Set(d.ids)].filter((id) => TESSUTI.has(id));
  if (ids.length !== new Set(d.ids).size) return errore('Uno dei tessuti non c\'è più. Ricarica la pagina.', 422);
  const prima = [...spenti];
  const cambiati = ids.filter((id) => spenti.has(id) !== !d.acceso);
  for (const id of ids) if (d.acceso) spenti.delete(id); else spenti.add(id);
  if (spenti.size >= catalogo.tessuti.length) return errore('Almeno un tessuto deve restare acceso.', 422);
  if (!cambiati.length) return json({ ok: true, cambiati: 0 });
  // in ordine di catalogo (i nomi sul sito restano quelli che erano)
  const dopo = catalogo.tessuti.map((t) => t.id).filter((id) => spenti.has(id));
  await scrivi(env, CHIAVI.tessuti, Object.keys(nomi).length ? { spenti: dopo, nomi } : { spenti: dopo }, r.gestore.email);
  const nomiCambiati = cambiati.map((id) => nomeDi(id));
  const frase = cambiati.length === 1 ? `${d.acceso ? 'Acceso' : 'Spento'} il tessuto «${nomiCambiati[0]}»`
    : `${d.acceso ? 'Accesi' : 'Spenti'} ${cambiati.length} tessuti: ${nomiCambiati.slice(0, 6).join(', ')}${nomiCambiati.length > 6 ? '…' : ''}`;
  await r.registra({ cosa: 'configuratore', rif: 'tessuti', frase, prima: { spenti: prima }, dopo: { spenti: dopo } });
  await r.tocca();
  return json({ ok: true, cambiati: cambiati.length, spenti: dopo.length });
}

// ------------------------------------------------------------------ promo e barra

const DATA = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** La frase sotto «Frase corta sul telefono» vuota con la barra accesa (la stessa nella pagina, src/gestione/sezioni/promo.js). */
const BREVE_VUOTA = 'Da riempire: sul telefono la frase intera non ci sta.';
/** '2027-01-06' → «6 gennaio 2027». */
const scriviGiorno = (g) => (g ? DATA.format(new Date(`${g}T12:00:00Z`)) : '');
/** Il giorno dopo ('2027-01-06' → '2027-01-07'). */
const giornoDopo = (g) => new Date(Date.parse(`${g}T12:00:00Z`) + 864e5).toISOString().slice(0, 10);

/** La promo per il modulo: le date come giorni di Roma (`al` è l'ultimo giorno buono, compreso). */
function perModulo(p) {
  return {
    attiva: p.attiva, nome: p.nome, da: p.da, sconto: p.sconto,
    dal: p.inizio ? giornoRoma(Date.parse(p.inizio)) : '',
    al: giornoRoma(Date.parse(p.fine) - 1),
    barra: p.barra.accesa,
    ...Object.fromEntries(Object.keys(TESTI_BARRA).map((k) => [k, p.barra[k]])),
  };
}
/** In che stato è la promo: 'spenta', 'programmata', 'in_corso', 'finita'. */
function statoDi(p, adesso = Date.now()) {
  if (!p.attiva) return 'spenta';
  if (p.inizio && adesso < Date.parse(p.inizio)) return 'programmata';
  return adesso < Date.parse(p.fine) ? 'in_corso' : 'finita';
}

async function promo(r) {
  const { env, metodo, request } = r;
  const s = await salvate(env);
  const prima = promoLetta(s[CHIAVI.promo], promoFile) || promoDi(promoFile);
  if (metodo === 'GET') return json({ ok: true, promo: perModulo(prima), stato: statoDi(prima), barra_massimi: TESTI_BARRA });
  if (metodo !== 'PUT' && metodo !== 'POST') return errore('Non trovato.', 404);
  const d = await corpoJson(request);
  if (!d) return errore('Richiesta non valida.', 400);
  const no = (campo, frase) => errore(frase, 422, campo);
  const attiva = d.attiva === true;
  const nome = testo(d.nome, 200);
  if (!nome) return no('nome', 'Da riempire.');
  if (nome.length > 40) return no('nome', 'Al massimo 40 lettere.');
  const intero = (v) => (typeof v === 'number' ? v : Number(String(v ?? '').trim()));
  const da = intero(d.da), sconto = intero(d.sconto);
  if (!Number.isInteger(da) || da < 1 || da > 9999) return no('da', 'Scrivi un numero di camicie da 1 in su.');
  if (!Number.isInteger(sconto) || sconto < 1 || sconto > 90) return no('sconto', 'Scrivi uno sconto tra 1 e 90.');
  const al = String(d.al || '').trim();
  const fine = /^\d{4}-\d{2}-\d{2}$/.test(al) && mezzanotteRoma(al) ? mezzanotteRoma(giornoDopo(al)) : '';
  if (!fine) return no('al', 'Scegli l\'ultimo giorno della promo.');
  const dal = String(d.dal || '').trim();
  const inizio = dal ? mezzanotteRoma(dal) : '';
  if (dal && !inizio) return no('dal', 'Scegli un giorno giusto, o lascia vuoto.');
  if (inizio && Date.parse(inizio) >= Date.parse(fine)) return no('dal', 'Deve essere prima dell\'ultimo giorno.');
  if (attiva && Date.parse(fine) <= Date.now()) return no('al', 'Questo giorno è già passato.');
  const barra = { accesa: d.barra === true };
  for (const [k, max] of Object.entries(TESTI_BARRA)) {
    const v = testo(d[k], 400);
    if (v.length > max) return no(k, `Al massimo ${max} lettere.`);
    // (la frase corta anche: sul telefono quella intera non ci sta e si leggerebbe tagliata a metà parola; revisione dal
    // telefono del 2026-12-09)
    if (barra.accesa && !v) return no(k, k === 'breve' ? BREVE_VUOTA : 'Da riempire: si legge nella barra.');
    barra[k] = v;
  }
  const dopo = { attiva, nome, da, sconto, inizio, fine, barra };
  // il prima e dopo, in parole
  const A = perModulo(prima), B = perModulo(dopo);
  const cambi = [];
  if (A.attiva !== B.attiva) cambi.push(B.attiva ? 'Promo accesa' : 'Promo spenta');
  if (A.nome !== B.nome) cambi.push(`Nome: ${A.nome} → ${B.nome}`);
  if (A.da !== B.da) cambi.push(`Da quante camicie: ${A.da} → ${B.da}`);
  if (A.sconto !== B.sconto) cambi.push(`Sconto: ${A.sconto}% → ${B.sconto}%`);
  if (A.dal !== B.dal) cambi.push(`Dal: ${scriviGiorno(A.dal) || 'subito'} → ${scriviGiorno(B.dal) || 'subito'}`);
  if (A.al !== B.al) cambi.push(`Fino al: ${scriviGiorno(A.al)} → ${scriviGiorno(B.al)}`);
  if (A.barra !== B.barra) cambi.push(B.barra ? 'Barra accesa' : 'Barra spenta');
  if (Object.keys(TESTI_BARRA).some((k) => A[k] !== B[k])) cambi.push('Testi della barra cambiati');
  if (d.prova || !cambi.length) return json({ ok: true, promo: B, stato: statoDi(dopo), cambi });
  await scrivi(env, CHIAVI.promo, dopo, r.gestore.email);
  await r.registra({ cosa: 'configuratore', rif: 'promo', frase: `${nome}: ${cambi.join('; ')}`, prima, dopo });
  await r.tocca();
  return json({ ok: true, promo: B, stato: statoDi(dopo), cambi });
}
