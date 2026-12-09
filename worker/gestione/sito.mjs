// Backoffice, sezione «sito»: azienda, orari e chiusure della sede, testi delle pagine e domande frequenti
// (proprietario, 2026-12-08; scelte al punto 19 della direzione creativa). Vedi worker/gestione/index.mjs per `r`.
// Tutto va nella tabella `impostazioni` (azienda, orari, chiusure, testi, domande) e cambia le pagine appena salvato
// (applica-sito.mjs). Ciò che non è salvato vale come nei testi del sito (contenuti/it).
//
//   GET    /gestione/api/sito                      → { azienda, partenza, orari: { settimana }, chiusure, oggi }
//   PUT    /gestione/api/sito/azienda              { ragione_sociale, partita_iva, via, cap, citta, provincia, whatsapp, email, instagram, prova? }
//                                                  (con prova: true solo il controllo → { cambi: [{ campo, nome, prima, dopo }] })
//   PUT    /gestione/api/sito/orari                { settimana: { lun: [{ apre, chiude }], … } }
//   POST   /gestione/api/sito/chiusure             { dal, al, frase }
//   PUT    /gestione/api/sito/chiusure/<id>        { dal, al, frase }
//   DELETE /gestione/api/sito/chiusure/<id>
//   GET    /gestione/api/sito/testi                → { gruppi, pagine: [{ id, nome, indirizzo, apri, gruppo, quanti, cambiati, ricontrolla }] }
//   GET    /gestione/api/sito/testi/<pagina>       → { pagina: { id, nome, …, avviso, google: [testo], sezioni: [{ id, nome, nota, ancheIn, domande,
//                                                    nascondibile, foto, testi: [testo] }] } }; un testo: { id, nome, tipo, min, max, area,
//                                                    facoltativo, ancheIn, partenza, valore, salvato, cambiato, ricontrolla, daConfermare }
//   PUT    /gestione/api/sito/testi                { valori: { <id>: 'testo' | null } }   (solo quelli dell'elenco; null o uguale alla
//                                                  partenza: torna com'era)
//   GET    /gestione/api/sito/domande              → { prezzo, link: [{ href, nome }], pagine: [{ id, nome, indirizzo, voci, cambiate }] }
//   PUT    /gestione/api/sito/domande/<pagina>     { voci: [{ domanda, risposta, link? }], prezzo }  (prezzo: quello letto con il GET;
//                                                  voci vuote: la pagina non ha più domande frequenti)
//   DELETE /gestione/api/sito/domande/<pagina>     (tornano quelle di partenza)
//   (nelle risposte il prezzo di partenza dopo «A partire da» si salva come segnaposto e si legge con il prezzo in vigore:
//   applica-configuratore.mjs, PREZZO)
import contesto from '../generato/contesto.json';
import { json, errore, nonTrovato, corpoJson, testo, impostazione, scriviImpostazione } from './base.mjs';
import { aziendaDa, controllaAzienda, coppie, sostitutore, sostituisciTutto, applicaAzienda, CAMPI_AZIENDA, NOMI_AZIENDA } from './azienda.mjs';
import { PAGINE, TESTI, DOMANDE, GRUPPI, LINK_DOMANDE, MAX_DOMANDE, BREVI, domandeDi, salvatoDi } from './sito-testi.mjs';
import { GIORNI, settimanaDa, scriviOrari, chiusureDa, giornoInItalia, scriviChiusura } from '../../src/parti/orari.mjs';
import { CHIAVI, prezziDi, prezziLetti, scelteLette } from '../../src/configuratore/impostazioni.mjs';
import { conSegnaposto, conPrezzo, rigaColliNascosta } from './applica-configuratore.mjs';

const ORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const GIORNO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MAX_CHIUSURE = 40;
const FRASI_CHIUSURA = contesto.testi?.doveSiamo?.sede?.pannello?.chiusure
  || { giorno: 'Chiusi il {giorno}', periodo: 'Chiusi dal {dal} al {al}', fino: 'Chiusi fino al {al}', oggi: 'Oggi siamo chiusi' };
const senzaTag = (s) => !/[<>]/.test(s);
const breve = (s, n = 60) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** L'azienda com'è adesso sul sito: quella salvata, o quella dei testi. */
async function aziendaAttuale(env) {
  const salvata = await impostazione(env, 'azienda');
  return salvata && typeof salvata === 'object' ? { ...aziendaDa(contesto.sito), ...salvata } : aziendaDa(contesto.sito);
}

/** I testi di partenza con l'azienda di adesso (un indirizzo cambiato è già cambiato anche lì). */
async function contestoDiPartenza(env) {
  const salvata = await impostazione(env, 'azienda');
  const c = { sito: contesto.sito, testiHome: contesto.testiHome, testi: contesto.testi, testiConfiguratore: contesto.testiConfiguratore };
  return salvata && typeof salvata === 'object' ? applicaAzienda(c, salvata) : c;
}

const settimanaAttuale = async (env) => (await impostazione(env, 'orari'))?.settimana || settimanaDa(contesto.sito.orari);
async function chiusureAttuali(env) {
  const v = await impostazione(env, 'chiusure', []);
  return chiusureDa(v, giornoInItalia());
}

export async function api(r) {
  const { env, metodo, parti } = r;
  const [cosa, id] = parti;
  if (!cosa && metodo === 'GET') {
    const [azienda, settimana, chiusure] = await Promise.all([aziendaAttuale(env), settimanaAttuale(env), chiusureAttuali(env)]);
    return json({ ok: true, azienda, partenza: aziendaDa(contesto.sito), orari: { settimana }, chiusure, oggi: giornoInItalia() });
  }
  if (cosa === 'azienda' && metodo === 'PUT') return salvaAzienda(r);
  if (cosa === 'orari' && metodo === 'PUT') return salvaOrari(r);
  if (cosa === 'chiusure') return chiusure(r, id);
  if (cosa === 'testi' && metodo === 'GET') return id ? paginaTesti(r, id) : indiceTesti(r);
  if (cosa === 'testi' && metodo === 'PUT') return salvaTesti(r);
  if (cosa === 'domande') return domande(r, id);
  return errore('Non trovato.', 404);
}

// ------------------------------------------------------------------ azienda

async function salvaAzienda(r) {
  const { env } = r;
  const d = await corpoJson(r.request);
  if (!d) return errore('Richiesta non valida.', 400);
  const x = controllaAzienda(d);
  if (x.errore) return errore(x.errore, 422, x.campo);
  const prima = await aziendaAttuale(env);
  const dopo = x.valori;
  const cambiati = CAMPI_AZIENDA.filter((k) => (prima[k] || '') !== (dopo[k] || ''));
  // { prova: true }: solo il controllo, e il prima e dopo da far confermare (niente si salva)
  if (d.prova) return json({ ok: true, prova: true, cambi: cambiati.map((k) => ({ campo: k, nome: NOMI_AZIENDA[k], prima: prima[k] || '', dopo: dopo[k] || '' })), azienda: dopo });
  if (!cambiati.length) return json({ ok: true, cambiati: 0 });
  await scriviImpostazione(env, 'azienda', dopo, r.gestore.email);
  // i testi e le domande scritti a mano nominano l'azienda di prima: si aggiornano anche loro
  const f = sostitutore(coppie(prima, dopo));
  for (const chiave of ['testi', 'domande']) {
    const v = await impostazione(env, chiave);
    if (!v) continue;
    const nuovo = sostituisciTutto(v, f);
    if (JSON.stringify(nuovo) !== JSON.stringify(v)) await scriviImpostazione(env, chiave, nuovo, r.gestore.email);
  }
  await r.tocca();
  await r.registra({
    cosa: 'sito', rif: 'azienda',
    frase: `Azienda: ${cambiati.map((k) => `${NOMI_AZIENDA[k]} ${prima[k] || '—'} → ${dopo[k] || '—'}`).join('; ')}`,
    prima: Object.fromEntries(cambiati.map((k) => [k, prima[k]])), dopo: Object.fromEntries(cambiati.map((k) => [k, dopo[k]])),
  });
  return json({ ok: true, cambiati: cambiati.length, azienda: dopo });
}

// ------------------------------------------------------------------ orari

/** Controlla la settimana scritta: { settimana } oppure { campo, errore }. Il campo è «<giorno>». */
export function controllaSettimana(s) {
  if (!s || typeof s !== 'object') return { campo: 'lun', errore: 'Orari non validi.' };
  const out = {};
  for (const g of GIORNI) {
    const fasce = Array.isArray(s[g]) ? s[g] : [];
    if (fasce.length > 2) return { campo: g, errore: 'Al più due fasce al giorno.' };
    const pulite = [];
    for (const f of fasce) {
      const apre = String(f?.apre || ''), chiude = String(f?.chiude || '');
      if (!ORA.test(apre) || !ORA.test(chiude)) return { campo: g, errore: 'Scrivi l\'ora come 09:00.' };
      if (apre >= chiude) return { campo: g, errore: 'L\'ora di chiusura viene dopo quella di apertura.' };
      if (pulite.length && apre <= pulite[0].chiude) return { campo: g, errore: 'Il pomeriggio comincia dopo la pausa.' };
      pulite.push({ apre, chiude });
    }
    out[g] = pulite;
  }
  if (!GIORNI.some((g) => out[g].length)) return { campo: 'lun', errore: 'Almeno un giorno aperto.' };
  return { settimana: out };
}

async function salvaOrari(r) {
  const { env } = r;
  const d = await corpoJson(r.request);
  const x = controllaSettimana(d?.settimana);
  if (x.errore) return errore(x.errore, 422, x.campo);
  const prima = await settimanaAttuale(env);
  const [testoPrima, testoDopo] = [scriviOrari(prima, { breve: true }), scriviOrari(x.settimana, { breve: true })];
  if (JSON.stringify(prima) === JSON.stringify(x.settimana)) return json({ ok: true, cambiati: 0 });
  await scriviImpostazione(env, 'orari', { settimana: x.settimana }, r.gestore.email);
  await r.tocca();
  await r.registra({ cosa: 'sito', rif: 'orari', frase: `Orari: ${testoPrima} → ${testoDopo}`, prima, dopo: x.settimana });
  return json({ ok: true, cambiati: 1, testo: scriviOrari(x.settimana) });
}

// ------------------------------------------------------------------ chiusure

function controllaChiusura(d, oggi) {
  const dal = String(d?.dal || '').trim(), al = String(d?.al || d?.dal || '').trim();
  if (!GIORNO.test(dal)) return { campo: 'dal', errore: 'Scegli il primo giorno.' };
  if (!GIORNO.test(al)) return { campo: 'al', errore: 'Scegli l\'ultimo giorno.' };
  if (al < dal) return { campo: 'al', errore: 'L\'ultimo giorno viene dopo il primo.' };
  if (al < oggi) return { campo: 'al', errore: 'Questa chiusura è già passata.' };
  if (Date.parse(al) - Date.parse(dal) > 366 * 864e5) return { campo: 'al', errore: 'Al più un anno.' };
  const frase = testo(d?.frase, 81);
  if (frase.length > 80) return { campo: 'frase', errore: 'Al più 80 caratteri.' };
  if (!senzaTag(frase)) return { campo: 'frase', errore: 'Senza < e >.' };
  return { valori: { dal, al, frase } };
}
const scriviData = (c, oggi) => `${scriviChiusura(c, oggi, FRASI_CHIUSURA)}${c.frase ? ` (${c.frase})` : ''}`;

async function chiusure(r, id) {
  const { env, metodo } = r;
  const oggi = giornoInItalia();
  const elenco = await chiusureAttuali(env);
  const salva = async (nuovo, frase, prima = null, dopo = null) => {
    nuovo.sort((a, b) => a.dal.localeCompare(b.dal) || a.al.localeCompare(b.al));
    await scriviImpostazione(env, 'chiusure', nuovo, r.gestore.email);
    await r.tocca();
    await r.registra({ cosa: 'sito', rif: 'chiusure', frase, prima, dopo });
    return json({ ok: true, chiusure: nuovo });
  };
  if (metodo === 'POST' && !id) {
    const x = controllaChiusura(await corpoJson(r.request), oggi);
    if (x.errore) return errore(x.errore, 422, x.campo);
    if (elenco.some((c) => c.dal === x.valori.dal && c.al === x.valori.al)) return errore('C\'è già una chiusura con questi giorni.', 422, 'dal');
    if (elenco.length >= MAX_CHIUSURE) return errore(`Al più ${MAX_CHIUSURE} chiusure.`, 422);
    const nuova = { id: crypto.randomUUID().slice(0, 8), ...x.valori };
    return salva([...elenco, nuova], `Chiusura aggiunta: ${scriviData(nuova, oggi)}`, null, nuova);
  }
  const c = elenco.find((x) => x.id === id);
  if (!c) return nonTrovato();
  if (metodo === 'PUT') {
    const x = controllaChiusura(await corpoJson(r.request), oggi);
    if (x.errore) return errore(x.errore, 422, x.campo);
    if (elenco.some((k) => k.id !== id && k.dal === x.valori.dal && k.al === x.valori.al)) return errore('C\'è già una chiusura con questi giorni.', 422, 'dal');
    const nuova = { ...c, ...x.valori };
    if (JSON.stringify(nuova) === JSON.stringify(c)) return json({ ok: true, chiusure: elenco });
    return salva(elenco.map((k) => (k.id === id ? nuova : k)), `Chiusura cambiata: ${scriviData(c, oggi)} → ${scriviData(nuova, oggi)}`, c, nuova);
  }
  if (metodo === 'DELETE') return salva(elenco.filter((k) => k.id !== id), `Chiusura tolta: ${scriviData(c, oggi)}`, c, null);
  return errore('Non trovato.', 404);
}

// ------------------------------------------------------------------ testi (le pagine del sito)

/** Il sostituto dei dati dell'azienda nei testi dei file: un testo di partenza si mostra con l'azienda di adesso. */
async function aziendaNeiTesti(env) {
  const salvata = await impostazione(env, 'azienda');
  return salvata && typeof salvata === 'object' ? sostitutore(coppie(aziendaDa(contesto.sito), { ...aziendaDa(contesto.sito), ...salvata })) : (x) => x;
}

/**
 * Lo stato di un testo: `partenza` è quello dei file con l'azienda di adesso; `valore` quello che si vede sul sito;
 * `ricontrolla` se è stato salvato su un testo di partenza che nel file poi è cambiato (e allora non si applica).
 */
function statoDi(t, salvati, azienda) {
  const partenza = azienda(t.partenza);
  const s = salvatoDi(salvati[t.id]);
  const ricontrolla = !!s && s.partenza !== null && s.partenza !== t.partenza;
  const cambiato = !!s && !ricontrolla && (s.testo !== '' || t.facoltativo);
  return { partenza, valore: cambiato ? s.testo : partenza, salvato: s ? s.testo : null, cambiato, ricontrolla, daConfermare: /\[\[|\]\]/.test(t.partenza) };
}

const perPagina = (t, stato, fuori = {}) => ({
  id: t.id, nome: t.nome, tipo: t.tipo, min: t.min, max: t.max, area: t.area, stretto: t.stretto, coppia: t.coppia || null, facoltativo: t.facoltativo,
  ancheIn: t.ancheIn, nonSiVede: fuori[t.id] || '', ...stato,
});

// I testi della scheda del su misura in pagina iniziale che ora il sito non mostra per una scelta fatta in «Camicia su
// misura» (worker/gestione/applica-configuratore.mjs, src/pagine/home.mjs): accanto al testo la pagina lo dice, così
// non sembra un errore (verifica del 2026-12-09).
const RIGA_COLLI = 'home:porta_su_misura.scelte.colli.dettaglio';
const INIZIALI = ['home:porta_su_misura.scelte.iniziali.esempio', 'home:porta_su_misura.scelte.iniziali.dettaglio'];
const OPZIONI_COLLO = contesto.testiConfiguratore?.scheda?.camicia?.campi?.find((x) => x.nome === 'collo')?.opzioni || [];

/** { id: frase } dei testi che ora sul sito non si vedono; `valore(id)` è il testo com'è sul sito. */
async function nonSiVedono(env, valore) {
  const scelte = scelteLette(await impostazione(env, CHIAVI.scelte), contesto.testiConfiguratore);
  const fuori = {};
  if (TESTI.has(RIGA_COLLI) && rigaColliNascosta(valore(RIGA_COLLI), OPZIONI_COLLO, new Set(scelte.colli_spenti), scelte.nomi.colli)) {
    fuori[RIGA_COLLI] = 'Ora sul sito non si vede: nomina un collo spento, o con il nome di prima, in Camicia su misura. Scrivila con i colli di adesso.';
  }
  if (scelte.personalizzazioni_spente.includes('iniziali')) {
    for (const id of INIZIALI) if (TESTI.has(id)) fuori[id] = 'Ora sul sito non si vede: le iniziali sono spente in Camicia su misura.';
  }
  return fuori;
}

/** L'elenco delle pagine, con quanti testi hanno, quanti sono cambiati e quanti da ricontrollare. */
async function indiceTesti(r) {
  const salvati = (await impostazione(r.env, 'testi')) || {};
  const azienda = await aziendaNeiTesti(r.env);
  const salvate = (await impostazione(r.env, 'domande')) || {};
  return json({
    ok: true, gruppi: GRUPPI,
    pagine: PAGINE.map((p) => {
      const tutti = [...p.google, ...p.sezioni.flatMap((s) => s.testi)].map((t) => statoDi(t, salvati, azienda));
      const domande = p.sezioni.some((s) => s.domande && Array.isArray(salvate[s.domande]));
      return {
        id: p.id, nome: p.nome, indirizzo: p.indirizzo, apri: p.apri, gruppo: p.gruppo, quanti: tutti.length,
        cambiati: tutti.filter((x) => x.cambiato).length + (domande ? 1 : 0), ricontrolla: tutti.filter((x) => x.ricontrolla).length,
      };
    }),
  });
}

/** Una pagina: «Come appare su Google» e le sezioni, in ordine, con i loro testi. */
async function paginaTesti(r, id) {
  const p = PAGINE.find((x) => x.id === id);
  if (!p) return nonTrovato();
  const salvati = (await impostazione(r.env, 'testi')) || {};
  const azienda = await aziendaNeiTesti(r.env);
  const gruppo = GRUPPI.find((g) => g.id === p.gruppo);
  const fuori = await nonSiVedono(r.env, (x) => statoDi(TESTI.get(x), salvati, azienda).valore);
  return json({
    ok: true,
    pagina: {
      id: p.id, nome: p.nome, indirizzo: p.indirizzo, apri: p.apri, gruppo: p.gruppo, avviso: gruppo?.avviso || '', dominio: contesto.sito.dominio,
      google: p.google.map((t) => perPagina(t, statoDi(t, salvati, azienda))),
      sezioni: p.sezioni.map((s) => ({ ...s, testi: s.testi.map((t) => perPagina(t, statoDi(t, salvati, azienda), fuori)) })),
    },
  });
}

/** Controlla un testo: '' se va bene, altrimenti la frase. */
function controllaTesto(t, v) {
  if (!v) return t.facoltativo ? '' : 'Da riempire.';
  if (!senzaTag(v)) return 'Solo testo: senza < e >.';
  if (/\[\[|\]\]/.test(v)) return 'Togli le parentesi quadre: sul sito colorano il testo di giallo.';
  if (/[{}]/.test(v)) return 'Solo testo: senza { e }.';
  if (v.length < t.min) return `Almeno ${t.min} caratteri (ora ${v.length}).`;
  if (v.length > t.max) return `Al più ${t.max} caratteri (ora ${v.length}).`;
  if (t.tipo === 'google_titolo' && !/endero/i.test(v)) return 'Il titolo deve dire «Endero».';
  return '';
}

/**
 * Salva i testi: { valori: { <id>: 'testo' } }. `null` torna al testo di partenza; un testo uguale a quello di partenza
 * pure. Salvato di nuovo, un testo da ricontrollare vale di nuovo (con il testo di partenza nuovo).
 */
async function salvaTesti(r) {
  const { env } = r;
  const d = await corpoJson(r.request, 256 * 1024);
  if (!d || !d.valori || typeof d.valori !== 'object' || Array.isArray(d.valori)) return errore('Richiesta non valida.', 400);
  const salvati = (await impostazione(env, 'testi')) || {};
  const azienda = await aziendaNeiTesti(env);
  const nuovi = { ...salvati };
  const cambi = [];
  for (const [id, grezzo] of Object.entries(d.valori)) {
    const t = TESTI.get(id);
    if (!t) continue;
    const st = statoDi(t, salvati, azienda);
    if (grezzo === null) {
      if (!(id in salvati)) continue;
      delete nuovi[id];
      if (st.valore !== st.partenza) cambi.push({ t, prima: st.valore, dopo: st.partenza });
      continue;
    }
    if (typeof grezzo !== 'string') return errore('Richiesta non valida.', 400, id);
    const v = testo(grezzo, t.max + 1);
    if (v === st.valore && !st.ricontrolla) continue;
    const sbaglio = controllaTesto(t, v);
    if (sbaglio) return errore(sbaglio, 422, id);
    if (v === st.partenza) delete nuovi[id]; else nuovi[id] = { testo: v, _partenza: t.partenza };
    cambi.push({ t, prima: st.valore, dopo: v });
  }
  if (!cambi.length && JSON.stringify(nuovi) === JSON.stringify(salvati)) return json({ ok: true, cambiati: 0 });
  // come si vedranno, per i controlli che guardano più testi insieme
  const dopo = (id) => statoDi(TESTI.get(id), nuovi, azienda).valore;
  // i titoli per Google: uno diverso per ogni pagina
  const titoli = [...TESTI.values()].filter((t) => t.tipo === 'google_titolo');
  for (const c of cambi.filter((x) => x.t.tipo === 'google_titolo')) {
    const uguale = titoli.find((x) => x.id !== c.t.id && dopo(x.id).toLowerCase() === dopo(c.t.id).toLowerCase());
    if (uguale) return errore(`Questo titolo c'è già: ${nomePagina(uguale)}, «${uguale.nome}».`, 422, c.t.id);
  }
  // le scritte dei tasti in cima, in coppia (sito-testi.mjs, BREVI): la finestra del backoffice le manda insieme
  for (const [intera, corta] of BREVI) {
    if (!cambi.some((c) => c.t.id === intera || c.t.id === corta) || !TESTI.has(intera) || !TESTI.has(corta)) continue;
    const a = dopo(intera), b = dopo(corta);
    if (!a.toLowerCase().endsWith(b.toLowerCase())) {
      const quale = cambi.some((c) => c.t.id === corta) ? corta : intera;
      return errore(`Sul telefono si vede solo la fine della scritta intera: deve finire con «${b}» (ora è «${a}»).`, 422, quale);
    }
  }
  await scriviImpostazione(env, 'testi', nuovi, r.gestore.email);
  await r.tocca();
  if (cambi.length) {
    const nomi = cambi.map((c) => `${nomePagina(c.t)} · ${c.t.etichetta}`);
    await r.registra({
      cosa: 'sito', rif: 'testi',
      frase: cambi.length === 1 ? `Testo «${nomi[0]}»: «${breve(cambi[0].prima)}» → «${breve(cambi[0].dopo)}»` : `Testi cambiati (${cambi.length}): ${nomi.join(', ')}`,
      prima: Object.fromEntries(cambi.map((c) => [c.t.id, c.prima])), dopo: Object.fromEntries(cambi.map((c) => [c.t.id, c.dopo])),
    });
  }
  return json({ ok: true, cambiati: cambi.length });
}
const nomePagina = (t) => PAGINE.find((p) => p.id === TESTI.get(t.id)?.pagina)?.nome || '';

// ------------------------------------------------------------------ domande frequenti

// i link che una risposta può avere sotto (la tendina del backoffice): le pagine del sito, più quelli delle domande di partenza
const HREF_DOMANDE = new Set(LINK_DOMANDE.map((l) => l.href));

/**
 * Controlla le domande di una pagina. Un elenco vuoto va bene: la pagina resta senza domande frequenti (sezione e dati
 * per Google spariscono). `partenza`: le domande dei file, per i loro link.
 */
function controllaVoci(voci, partenza = []) {
  if (!Array.isArray(voci)) return { campo: 'voci', errore: 'Richiesta non valida.' };
  if (voci.length > MAX_DOMANDE) return { campo: 'voci', errore: `Al più ${MAX_DOMANDE} domande.` };
  const link = new Set([...HREF_DOMANDE, ...partenza.map((v) => v.link?.href).filter(Boolean)]);
  const out = [];
  for (const [i, v] of voci.entries()) {
    const domanda = testo(v?.domanda, 201), risposta = testo(v?.risposta, 1001, { righe: false });
    if (domanda.length < 5 || domanda.length > 200) return { campo: `domanda-${i}`, errore: 'La domanda va da 5 a 200 caratteri.' };
    if (risposta.length < 5 || risposta.length > 1000) return { campo: `risposta-${i}`, errore: 'La risposta va da 5 a 1000 caratteri.' };
    if (!senzaTag(domanda) || !senzaTag(risposta)) return { campo: `risposta-${i}`, errore: 'Solo testo: senza < e >.' };
    const voce = { domanda, risposta };
    // il link sotto la risposta (c'è in alcune domande di partenza): solo verso una pagina del sito (mai «//…», che
    // il browser legge come un altro sito: //localhost/x è https://localhost/x)
    // il link si sceglie da una tendina (LINK_DOMANDE): un indirizzo che non c'è non passa
    if (v?.link && typeof v.link === 'object' && v.link.href) {
      const href = String(v.link.href), scritta = testo(v.link.testo, 61);
      if (!link.has(href) || !/^\/(?!\/)[a-z0-9\-/]*(#[a-z0-9-]+)?$/.test(href)) return { campo: `link-${i}`, errore: 'Scegli il link dalla tendina.' };
      if (scritta.length < 2 || scritta.length > 60) return { campo: `scritta-${i}`, errore: 'La scritta del link va da 2 a 60 caratteri.' };
      if (!senzaTag(scritta)) return { campo: `scritta-${i}`, errore: 'Solo testo: senza < e >.' };
      voce.link = { testo: scritta, href };
    }
    out.push(voce);
  }
  return { voci: out };
}

/** Che cosa è cambiato tra due elenchi di domande, in una frase. */
function cosaCambia(prima, dopo) {
  const chiave = (v) => v.domanda;
  const nuove = dopo.filter((v) => !prima.some((p) => chiave(p) === chiave(v)));
  const tolte = prima.filter((v) => !dopo.some((p) => chiave(p) === chiave(v)));
  if (nuove.length === 1 && !tolte.length) return `aggiunta «${breve(nuove[0].domanda)}»`;
  if (tolte.length === 1 && !nuove.length) return `tolta «${breve(tolte[0].domanda)}»`;
  if (nuove.length === 1 && tolte.length === 1) return `cambiata «${breve(nuove[0].domanda)}»`;
  if (!nuove.length && !tolte.length) {
    const risposte = dopo.filter((v) => prima.some((p) => chiave(p) === chiave(v) && p.risposta !== v.risposta));
    if (risposte.length === 1) return `cambiata la risposta a «${breve(risposte[0].domanda)}»`;
    return 'cambiato l\'ordine';
  }
  return `${dopo.length} domande`;
}

/** Il prezzo di partenza della camicia in vigore: quello salvato in «Camicia su misura», o quello dei file. */
async function prezzoInVigore(env) {
  const p = prezziLetti(await impostazione(env, CHIAVI.prezzi), contesto.testiConfiguratore);
  return p?.base ?? prezziDi(contesto.testiConfiguratore).base;
}

async function domande(r, id) {
  const { env, metodo } = r;
  const base = await contestoDiPartenza(env);
  const salvate = (await impostazione(env, 'domande')) || {};
  // il prezzo di partenza nelle risposte (revisione dal telefono del 2026-12-09): nel database un segnaposto, che segue
  // «Prezzo di partenza»; a chi guarda, il prezzo in vigore, come sul sito. Salvando, la cifra in vigore o quella dei
  // file scritta dopo «A partire da» torna segnaposto (anche quella delle domande di partenza, per confrontarle)
  const prezzo = await prezzoInVigore(env);
  // `letto`: il prezzo con cui la pagina ha mostrato le risposte. Se nel frattempo «Prezzo di partenza» è cambiato, una
  // pagina aperta da prima rimanda la cifra vecchia: torna segnaposto anche quella (revisione del codice, 2026-12-09)
  const segnaposto = (voci, letto) => voci.map((v) => ({ ...v, risposta: conSegnaposto(v.risposta, [prezzo, letto, prezziDi(contesto.testiConfiguratore).base]) }));
  const leggibili = (voci) => voci.map((v) => ({ ...v, risposta: conPrezzo(v.risposta, prezzo) }));
  const partenzaDi = (p) => segnaposto(domandeDi(base, p));
  // un elenco salvato vuoto vale: la pagina è senza domande
  const attuali = (p) => (Array.isArray(salvate[p]) ? salvate[p] : partenzaDi(p));
  const cambiate = (p) => Array.isArray(salvate[p]);
  // le domande di partenza con le parentesi quadre (da confermare, sul sito in giallo): si tengono così finché non si
  // cambiano; una domanda scritta qui non le può avere
  const conParentesi = (v) => /\[\[|\]\]/.test(`${v.domanda} ${v.risposta} ${v.link?.testo || ''}`);
  const daConfermare = (p, voci) => voci.map((v) => ({ ...v, daConfermare: conParentesi(v) }));
  if (metodo === 'GET' && !id) {
    return json({ ok: true, prezzo, link: LINK_DOMANDE, pagine: DOMANDE.map((p) => ({ id: p.id, nome: p.nome, indirizzo: p.indirizzo, voci: daConfermare(p.id, leggibili(attuali(p.id))), cambiate: cambiate(p.id) })) });
  }
  const pagina = DOMANDE.find((p) => p.id === id);
  if (!pagina) return nonTrovato();
  const prima = attuali(id);
  if (metodo === 'PUT') {
    const d = await corpoJson(r.request, 128 * 1024);
    const x = controllaVoci(d?.voci, partenzaDi(id));
    if (x.errore) return errore(x.errore, 422, x.campo);
    const voci = segnaposto(x.voci, Number.isInteger(d?.prezzo) && d.prezzo > 0 && d.prezzo < 100000 ? d.prezzo : null);
    const partenzaJson = new Set(partenzaDi(id).map((v) => JSON.stringify(v)));
    const i = voci.findIndex((v) => conParentesi(v) && !partenzaJson.has(JSON.stringify(v)));
    if (i >= 0) return errore('Togli le parentesi quadre: sul sito colorano il testo di giallo.', 422, `domanda-${i}`);
    if (JSON.stringify(voci) === JSON.stringify(prima)) return json({ ok: true, prezzo, voci: daConfermare(id, leggibili(prima)), cambiati: 0, cambiate: cambiate(id) });
    const nuove = { ...salvate };
    if (JSON.stringify(voci) === JSON.stringify(partenzaDi(id))) delete nuove[id]; else nuove[id] = voci;
    await scriviImpostazione(env, 'domande', nuove, r.gestore.email);
    await r.tocca();
    await r.registra({ cosa: 'sito', rif: `domande:${id}`, frase: `Domande ${pagina.nome}: ${voci.length ? cosaCambia(prima, voci) : 'tolte tutte'}`, prima: leggibili(prima), dopo: leggibili(voci) });
    return json({ ok: true, prezzo, voci: daConfermare(id, leggibili(voci)), cambiati: 1, cambiate: !!nuove[id] });
  }
  if (metodo === 'DELETE') {
    if (!cambiate(id)) return json({ ok: true, prezzo, voci: daConfermare(id, leggibili(prima)), cambiati: 0 });
    const nuove = { ...salvate };
    delete nuove[id];
    await scriviImpostazione(env, 'domande', nuove, r.gestore.email);
    await r.tocca();
    await r.registra({ cosa: 'sito', rif: `domande:${id}`, frase: `Domande ${pagina.nome}: tornate quelle di partenza`, prima: leggibili(prima), dopo: leggibili(partenzaDi(id)) });
    return json({ ok: true, prezzo, voci: daConfermare(id, leggibili(partenzaDi(id))), cambiati: 1, cambiate: false });
  }
  return errore('Non trovato.', 404);
}
