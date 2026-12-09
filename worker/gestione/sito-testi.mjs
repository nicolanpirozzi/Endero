// Backoffice, «Pagine del sito» (proprietario, 2026-12-09: «tutto quello che è presente sul sito può essere aggiornato,
// modificato e cancellato»): quali testi si cambiano, dove stanno e con quali limiti. Le pagine e le sezioni sono in
// src/sezioni-sito.mjs; qui l'elenco dei testi si fa da solo, foglia per foglia, dai testi del sito (contesto.json),
// con un vocabolario di nomi («Titolo», «Riga sotto il titolo», «Passo 2»…) e i nomi scritti a mano dove servono.
//
// Nel database:
//   impostazione «testi»   = { '<parte>:<percorso>': { testo, _partenza } } (solo quelli cambiati). `_partenza` è il
//                            testo dei file com'era quando si è salvato: se nel file cambia, il testo salvato non si applica
//                            più e il backoffice chiede di ricontrollarlo. (Prima del 2026-12-09 il valore era la sola
//                            stringa: vale ancora, senza controllo.) La chiave comincia con «_» perché il cambio dei dati
//                            dell'azienda (azienda.mjs, sostituisciTutto) non la tocchi.
//   impostazione «domande» = { '<pagina>': [{ domanda, risposta, link? }] } (l'elenco intero di una pagina, quando è
//                            cambiato; vuoto: la pagina non ha più domande frequenti).
import contesto from '../generato/contesto.json';
import { PAGINE as SEZIONI, PARTI, GRUPPI, LINK_DOMANDE, RIQUADRI } from '../../src/sezioni-sito.mjs';
import { riscrittoDalSito } from '../../src/pagine/condizioni.mjs';
import { aziendaDa } from './azienda.mjs';

export { PARTI, GRUPPI, LINK_DOMANDE };

/** Le pagine con le domande frequenti. */
export const DOMANDE = [
  { id: 'su-misura', nome: 'Su misura', indirizzo: '/camicie-su-misura/', parte: 'su-misura' },
  { id: 'configuratore', nome: 'Configuratore', indirizzo: '/camicie-su-misura/configuratore/', parte: 'configuratore' },
  { id: 'rivenditori', nome: 'Diventa rivenditore', indirizzo: '/diventa-rivenditore/', parte: 'rivenditori' },
];
export const MAX_DOMANDE = 30;

// ------------------------------------------------------------------ percorsi

/** Un passo dentro un oggetto: in un elenco, un numero o l'`id` di una voce; altrimenti una chiave. */
function passo(x, k) {
  if (Array.isArray(x)) return /^\d+$/.test(k) ? x[Number(k)] : x.find((e) => e && typeof e === 'object' && e.id === k);
  return x && typeof x === 'object' ? x[k] : undefined;
}
/** Il valore al percorso «a.b.c» di un oggetto. */
export const leggi = (o, percorso) => (percorso ? percorso.split('.').reduce(passo, o) : o);
/** Scrive al percorso «a.b.c»: cambia solo un testo che c'è già (gli oggetti di mezzo non si creano). */
export function scrivi(o, percorso, v) {
  const k = percorso.split('.');
  const dentro = k.slice(0, -1).reduce(passo, o);
  const ultimo = k.at(-1);
  if (Array.isArray(dentro) && /^\d+$/.test(ultimo) && typeof dentro[Number(ultimo)] === 'string') dentro[Number(ultimo)] = v;
  else if (dentro && typeof dentro === 'object' && !Array.isArray(dentro) && typeof dentro[ultimo] === 'string') dentro[ultimo] = v;
}

// un percorso scritto con `*` (un pezzo) e `**` (più pezzi), come espressione regolare
const modello = (m) => new RegExp(`^${m.split('.').map((x) => (x === '**' ? '.+' : x === '*' ? '[^.]+' : x.replace(/[-]/g, '\\-'))).join('\\.')}(\\..+)?$`);
const modelloEsatto = (m) => new RegExp(`^${m.split('.').map((x) => (x === '**' ? '.+' : x === '*' ? '[^.]+' : x.replace(/[-]/g, '\\-'))).join('\\.')}$`);

// ------------------------------------------------------------------ che cosa è un testo

// le chiavi che non sono testi da cambiare: indirizzi, file, nomi tecnici, numeri, scelte che il Worker controlla
const CHIAVI_FUORI = new Set(['href', 'file', 'fuoco', 'id', 'icona', 'interesse', 'foto', 'video', 'drive', 'look', 'campioni', 'quanti',
  'attivo', 'tipo', 'autocomplete', 'max', 'obbligatorio', 'valore', 'opzioni', 'fasce', 'originale', 'cartella', 'versione',
  'orizzontale', 'grande', 'largo', 'fuori', 'richiamo_dopo', 'nome_vecchio', 'immagine', 'link', 'cifra']);
// i dati dell'azienda (si cambiano in «Sito e azienda»): un testo che è solo quello non sta qui
const AZIENDA = new Set(Object.values(aziendaDa(contesto.sito)).filter(Boolean));
// i paragrafi delle condizioni di vendita che il sito riscrive da solo (src/pagine/condizioni.mjs): prezzi, sconti, promo,
// spedizioni, consegna, ritiro, bottone. Restano fuori: cambiati a mano non seguirebbero più «Camicia su misura»
const riscritto = (v) => riscrittoDalSito(v, contesto.testiConfiguratore, contesto.promo);
/** La riga in cima a una parte delle condizioni che ha di questi paragrafi. */
const NOTA_CONDIZIONI = 'I paragrafi con prezzi, sconti e consegne qui non ci sono: li scrive il sito da solo, con ciò che è in Camicia su misura.';

/** Vero se il valore `v` alla chiave `k` è un testo da mostrare nel backoffice. */
function eTesto(k, v, percorso) {
  if (typeof v !== 'string' || !v.trim()) return false;
  if (k.startsWith('_') || CHIAVI_FUORI.has(k)) return false;
  // link e indirizzi, html (i paragrafi con un collegamento), segnaposto ({{antispam|…}}, {giorno}, {titolo})
  if (/^(\/|#|https?:|mailto:|tel:)/.test(v) || /[<>{}]/.test(v)) return false;
  if (AZIENDA.has(v.trim())) return false;
  if (percorso.startsWith('condizioni.') && riscritto(v)) return false;
  return true;
}

// ------------------------------------------------------------------ i nomi

// il nome dell'ultimo pezzo del percorso (e di quelli di mezzo)
const NOMI = {
  titolo: 'Titolo', sottotitolo: 'Riga sotto il titolo', occhiello: 'Riga sopra il titolo', testo: 'Testo', alt: 'Cosa si vede nella foto',
  immagine_alt: 'Cosa si vede nell\'anteprima sui social', descrizione: 'Descrizione', etichetta: 'Etichetta', invito: 'Testo del tasto',
  riga: 'Riga', nome: 'Nome', dettaglio: 'Riga', chiudi: 'Tasto «Chiudi»', invia: 'Testo del tasto', invio: 'Mentre invia',
  fatto_titolo: 'Inviato: titolo', fatto_testo: 'Inviato: testo', errore: 'Se qualcosa non va', note_aiuto: 'Suggerimento nel campo',
  aggiornamento: 'Data dell\'aggiornamento', esempio: 'Esempio', unita: 'Unità', indicazioni: 'Link per le indicazioni', prenota: 'Tasto blu',
  whatsapp: 'Tasto WhatsApp', modulo: 'Modulo', scheda: 'Scheda', pannello: 'Riquadro', visore: 'Foto grande', servizio: 'Servizio, per Google',
  dettagli_nomi: 'Nome del dettaglio', chiusure: 'Chiusure', tutti: 'Link', scelte: 'Scheda', meta: '', strade: '', categorie: '',
};
// due pezzi insieme
const COPPIE = {
  'immagine.alt': 'Cosa si vede nella foto', 'link.testo': 'Testo del link', 'invito.testo': 'Testo del tasto', 'tutti.testo': 'Link',
  'meta.titolo': 'Titolo su Google', 'meta.descrizione': 'Descrizione su Google', 'meta.immagine_alt': 'Cosa si vede nell\'anteprima sui social',
};
// il nome di una voce di un elenco, per il nome dell'elenco
const LISTE = {
  passi: 'Passo', capitoli: 'Capitolo', voci: 'Voce', righe: 'Riga', sezioni: 'Parte', paragrafi: 'Paragrafo', elenco: 'Punto', colonne: 'Colonna',
  strade: 'Scelta', pillole: 'Tasto', griglia: 'Foto', riquadri: 'Riquadro', gruppi: 'Gruppo', schede: 'Scheda', titolo: 'Riga', nastro: 'Fatto',
  servizi: 'Servizio per Google', contatti: 'Contatto',
};
const umano = (k) => { const s = k.replace(/_/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); };
const primaMaiuscola = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** Il nome di un testo, dai pezzi del percorso dopo la radice: «Passo 2 · Titolo». */
function nomeDi(sez, radice, percorso, pezzi, prefisso = '') {
  for (const [m, nome] of Object.entries(sez.etichette || {})) if (modelloEsatto(m).test(percorso)) return nome;
  const parole = prefisso ? [prefisso] : [];
  for (let i = 0; i < pezzi.length; i++) {
    const p = pezzi[i];
    if (p.elenco) {
      const lista = Object.entries(sez.liste || {}).find(([m]) => modelloEsatto(m).test(p.elenco))?.[1] || LISTE[p.chiaveElenco] || 'Voce';
      parole.push(`${lista} ${p.numero + 1}`);
      continue;
    }
    // (la chiave di un elenco non si dice: basta «Passo 2»)
    if (pezzi[i + 1]?.elenco) continue;
    const coppia = pezzi[i + 1] && !pezzi[i + 1].elenco ? COPPIE[`${p.chiave}.${pezzi[i + 1].chiave}`] : null;
    if (coppia) { parole.push(coppia); i++; continue; }
    const n = NOMI[p.chiave] ?? umano(p.chiave);
    if (n) parole.push(n);
  }
  return primaMaiuscola(parole.join(' · ')) || NOMI[radice.split('.').at(-1)] || 'Testo';
}

// ------------------------------------------------------------------ l'elenco

/**
 * Le foglie di testo sotto `radice` nella parte `o`: [{ percorso, valore, pezzi }]. Il percorso usa l'`id` delle voci di
 * un elenco quando c'è (così resta giusto se l'elenco cambia ordine), altrimenti il numero.
 */
function foglie(o, radice) {
  const out = [];
  const giu = (v, percorso, pezzi, chiave) => {
    if (Array.isArray(v)) {
      v.forEach((x, i) => {
        const id = x && typeof x === 'object' && typeof x.id === 'string' && /^[a-z0-9-]+$/.test(x.id) ? x.id : String(i);
        giu(x, percorso ? `${percorso}.${id}` : id, [...pezzi, { elenco: percorso, chiaveElenco: chiave, numero: i }], chiave);
      });
    } else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v).sort(([a], [b]) => primo(a) - primo(b))) {
        if (k.startsWith('_') || (CHIAVI_FUORI.has(k) && typeof x !== 'object')) continue;
        // (un oggetto sotto una chiave «fuori», per esempio `immagine` o `link`: dentro ci sono alt e testo)
        giu(x, percorso ? `${percorso}.${k}` : k, [...pezzi, { chiave: k }], k);
      }
    } else if (eTesto(chiave, v, percorso)) out.push({ percorso, valore: v, pezzi });
  };
  const inizio = leggi(o, radice);
  const ultimo = radice.split('.').at(-1);
  if (typeof inizio === 'string') { if (eTesto(ultimo, inizio, radice)) out.push({ percorso: radice, valore: inizio, pezzi: [] }); } else giu(inizio, radice, [], ultimo);
  return out;
}

// in ogni pezzo prima titolo e testo, poi il resto, nell'ordine dei file
const PRIMI = ['occhiello', 'titolo', 'sottotitolo', 'testo'];
const primo = (k) => (PRIMI.includes(k) ? PRIMI.indexOf(k) - PRIMI.length : 0);

const TIPI = {
  google_titolo: { min: 10, max: 60 },
  google_descrizione: { min: 70, max: 160 },
  descrizione: { min: 10, max: 160 },
  descrizione_sito: { min: 70, max: 300 },
};

// Le scritte dei tasti in cima, accanto al logo, che si vedono sul telefono (e sugli schermi a tocco): al più queste
// lettere. Più lunghe, sul telefono il logo si stringeva fino a sparire (verifica del 2026-12-09): ora non cede oltre
// una certa misura (src/stili/sito.css, testata) e la scritta troppo lunga si taglia; con questi limiti sta intera da
// 390 punti (iPhone 14) in su. Le scritte intere si vedono solo al computer, con il mouse.
const STRETTE = { 'testata.menu': 7, 'testata.camicia_breve': 15, 'testata.collezione_breve': 12, 'testata.rivenditori_breve': 12, 'menu.chiudi': 10 };

/** Il testo `percorso` della parte `parte`: tipo, limiti, una o più righe, `stretto` (tasto in cima sul telefono). */
function misure(pagina, parte, percorso, valore) {
  let tipo = 'testo';
  if (/(^|\.)meta\.titolo$/.test(percorso)) tipo = 'google_titolo';
  else if (/(^|\.)meta\.descrizione$/.test(percorso)) tipo = pagina.gruppo === 'servizio' ? 'descrizione' : 'google_descrizione';
  else if (parte === 'sito' && percorso === 'descrizione') tipo = 'descrizione_sito';
  const n = valore.length;
  const stretto = parte === 'sito' && STRETTE[percorso] ? STRETTE[percorso] : 0;
  // circa il doppio del testo di partenza (mai meno di 20)
  const limiti = TIPI[tipo] || (stretto ? { min: 2, max: stretto } : { min: 2, max: Math.max(20, Math.ceil((n * 2) / 10) * 10) });
  return { tipo, min: limiti.min, max: Math.max(limiti.max, n), area: tipo === 'google_descrizione' || tipo === 'descrizione_sito' || n > 60, stretto: !!stretto };
}

const confronta = (modelli, percorso) => modelli.some((m) => modello(m).test(percorso));

/** Le sezioni di una pagina, con le sezioni `perOgni` già aperte (una per voce dell'elenco). */
function sezioniDi(p, base) {
  return p.sezioni.flatMap((s) => {
    if (!s.perOgni) return [s];
    const elenco = leggi(PARTI[s.parte](base), s.perOgni);
    if (!Array.isArray(elenco)) return [];
    return elenco.map((x, i) => ({
      ...s, id: `${s.id}-${i + 1}`, nome: `${s.nome} ${i + 1} · ${String(x?.titolo || '').replace(/\[\[|\]\]/g, '')}`, radici: [`${s.perOgni}.${i}`], perOgni: '',
      // (una parte delle condizioni con paragrafi che il sito scrive da solo lo dice: altrimenti sembrano spariti)
      nota: s.perOgni === 'condizioni.sezioni' && (x?.paragrafi || []).some(riscritto) ? NOTA_CONDIZIONI : s.nota,
    }));
  });
}

/** I testi di una sezione (o della scheda «Come appare su Google»), dal contesto `base`. */
function testiDi(pagina, sez, base) {
  const out = [];
  for (const r of sez.radici) {
    const [parte, radice] = Array.isArray(r) ? r : [sez.parte, r];
    const o = PARTI[parte]?.(base);
    if (!o) continue;
    for (const f of foglie(o, radice)) {
      if (confronta(sez.escludi || [], f.percorso)) continue;
      // il nome: dai pezzi dopo la radice (una radice sola: anche «Titolo»)
      // (con più radici, quelle dopo la prima dicono il loro nome: «Modulo · Titolo»)
      const ultimo = radice.split('.').at(-1);
      const nome = nomeDi(sez, radice, f.percorso, f.pezzi, sez.radici.indexOf(r) > 0 && f.pezzi.length ? (NOMI[ultimo] ?? umano(ultimo)) : '');
      out.push({
        id: `${parte}:${f.percorso}`, parte, percorso: f.percorso, nome, partenza: f.valore,
        facoltativo: confronta(sez.facoltativi || [], f.percorso), ...misure(pagina, parte, f.percorso, f.valore),
      });
    }
  }
  return out;
}

// i nomi nella scheda «Come appare su Google» (le pagine di servizio non vanno su Google: solo la scheda del browser)
const ETICHETTE_GOOGLE = {
  'meta.titolo': 'Titolo su Google', '*.meta.titolo': 'Titolo su Google', 'meta.descrizione': 'Descrizione su Google', '*.meta.descrizione': 'Descrizione su Google',
  'meta.immagine_alt': 'Cosa si vede nell\'anteprima sui social', '*.meta.immagine_alt': 'Cosa si vede nell\'anteprima sui social',
  'servizio.nome': 'Servizio, per Google: nome', 'servizio.descrizione': 'Servizio, per Google: descrizione', descrizione: 'Descrizione dell\'azienda, per Google',
};
const ETICHETTE_SCHEDA = { '*.meta.titolo': 'Titolo nella scheda del browser', '*.meta.descrizione': 'Descrizione (non va su Google)' };

/** L'elenco completo, fatto una volta sola: pagine → (google, sezioni) → testi. */
function costruisci(base) {
  const pagine = SEZIONI.map((p) => {
    const google = p.google ? testiDi(p, { parte: p.google.parte, radici: p.google.radici, etichette: { ...(p.gruppo === 'servizio' ? ETICHETTE_SCHEDA : ETICHETTE_GOOGLE), ...(p.google.etichette || {}) }, liste: {} }, base) : [];
    const sezioni = sezioniDi(p, base).map((s) => ({
      id: s.id, nome: s.nome, nota: s.nota || '', ancheIn: s.ancheIn || [], domande: s.domande || '', nascondibile: s.nascondibile ?? null, foto: s.foto || [],
      video: Boolean(s.video),
      // («Cosa si vede nella foto» di un riquadro con la foto che si cambia sta nel riquadro, con la sua foto: worker/gestione/sezioni.mjs)
      testi: testiDi(p, s, base).filter((t) => !ALT_DEI_RIQUADRI.has(t.id)),
    }));
    return { id: p.id, nome: p.nome, indirizzo: p.indirizzo, apri: p.apri || (p.indirizzo === '/404' ? '/pagina-che-non-c-e/' : p.indirizzo), gruppo: p.gruppo, google, sezioni };
  });
  // un testo sta in un posto solo: se due sezioni prendono la stessa foglia, vale la prima
  const visti = new Set();
  for (const p of pagine) {
    p.google = p.google.filter((t) => !visti.has(t.id) && visti.add(t.id));
    for (const s of p.sezioni) s.testi = s.testi.filter((t) => !visti.has(t.id) && visti.add(t.id));
  }
  // dove si vede lo stesso testo (uguale nel file, in un'altra sezione): «Si vede anche in»
  const dove = new Map();
  for (const p of pagine) {
    for (const [nomeSez, testi] of [['Come appare su Google', p.google], ...p.sezioni.map((s) => [s.nome, s.testi])]) {
      for (const t of testi) {
        Object.assign(t, { pagina: p.id, sezione: nomeSez, etichetta: `${nomeSez} · ${t.nome}` });
        // (solo le frasi: una parola come «Collezione» nel menu e nella testata non è «lo stesso testo»)
        const k = t.partenza.trim();
        if (k.length < 20) continue;
        if (!dove.has(k)) dove.set(k, []);
        dove.get(k).push(t);
      }
    }
  }
  const nomePagina = new Map(pagine.map((p) => [p.id, p.nome]));
  for (const t of TESTI_DI(pagine)) t.ancheIn = [];
  for (const gruppo of dove.values()) {
    for (const t of gruppo) {
      t.ancheIn = [...new Set(gruppo.filter((x) => x !== t && !(x.pagina === t.pagina && x.sezione === t.sezione)).map((x) => `${nomePagina.get(x.pagina)} · ${x.sezione}`))];
    }
  }
  return pagine;
}

/**
 * Le scritte dei tasti in cima che vanno in coppia, [intera, breve]: sul telefono si vede solo la fine della scritta
 * (src/parti/telaio.mjs, testata), quindi quella breve deve essere la fine di quella intera. Nel backoffice si cambiano
 * insieme, nella stessa finestra (src/gestione/sezioni/testi.js), e il Worker le controlla insieme (sito.mjs).
 */
export const BREVI = [['sito:testata.collezione', 'sito:testata.collezione_breve'], ['sito:testata.rivenditori', 'sito:testata.rivenditori_breve'], ['sito:testata.camicia', 'sito:testata.camicia_breve']];

const ALT_DEI_RIQUADRI = new Set([...RIQUADRI.values()].map((r) => `${r.parte}:${r.percorso}.alt`));

const TESTI_DI = (pagine) => pagine.flatMap((p) => [...p.google, ...p.sezioni.flatMap((s) => s.testi)]);

/** Le pagine con i loro testi (fatte dai testi dei file). */
export const PAGINE = costruisci(contesto);

/**
 * Tutti i testi, per id: { id, parte, percorso, pagina, sezione, nome, etichetta, tipo, min, max, area, stretto, facoltativo,
 * partenza, ancheIn, coppia? }. `coppia`: { intera, breve } per le scritte dei tasti in cima (BREVI).
 */
export const TESTI = new Map(PAGINE.flatMap((p) => [...p.google, ...p.sezioni.flatMap((s) => s.testi)].map((t) => [t.id, t])));
for (const [intera, breve] of BREVI) {
  if (TESTI.has(intera) && TESTI.has(breve)) for (const id of [intera, breve]) TESTI.get(id).coppia = { intera, breve };
}

/** Il testo `id` nel contesto `c`. */
export function testoDi(c, id) {
  const t = TESTI.get(id);
  const parte = t && PARTI[t.parte]?.(c);
  const v = parte ? leggi(parte, t.percorso) : undefined;
  return typeof v === 'string' ? v : '';
}

/** Le domande della pagina `id` nel contesto `c`: [{ domanda, risposta, link? }]. */
export function domandeDi(c, id) {
  const d = DOMANDE.find((x) => x.id === id);
  const v = d && PARTI[d.parte]?.(c)?.domande?.voci;
  return Array.isArray(v) ? v : [];
}

/** Un testo salvato nel database: { testo, partenza } (partenza null: salvato prima del 2026-12-09, vale sempre), o null. */
export function salvatoDi(v) {
  if (typeof v === 'string') return v ? { testo: v, partenza: null } : null;
  if (v && typeof v === 'object' && typeof v.testo === 'string') return { testo: v.testo, partenza: typeof v._partenza === 'string' ? v._partenza : null };
  return null;
}

/**
 * Applica i testi e le domande salvati (`testi`, `domande` dal database) al contesto `c`, già copiato e ancora con i
 * testi dei file (applica-sito.mjs lo chiama prima dei dati dell'azienda, così i percorsi con il numero di una voce
 * restano giusti anche se un elenco cambia, per esempio senza Instagram). Un testo il cui testo di partenza nel file
 * non è più quello di quando si è salvato non si applica (il backoffice chiede di ricontrollarlo).
 */
export function applicaTesti(c, testi, domande) {
  // il richiamo «Diventa rivenditore» sotto il nastro di Chi siamo: legato al posto del fatto, non al suo testo, che ora
  // si può cambiare (src/parti/sezioni.mjs, nastroFermo)
  const fatti = c.testi?.cultura?.fatti;
  if (fatti && fatti.richiamo_posto === undefined && Array.isArray(c.testiHome?.nastro)) fatti.richiamo_posto = c.testiHome.nastro.indexOf(fatti.richiamo_dopo);
  for (const [id, v] of Object.entries(testi && typeof testi === 'object' ? testi : {})) {
    const t = TESTI.get(id);
    const parte = t && PARTI[t.parte]?.(c);
    const s = salvatoDi(v);
    if (!parte || !s) continue;
    if (s.partenza !== null && leggi(parte, t.percorso) !== s.partenza) continue;
    if (!s.testo && !t.facoltativo) continue;
    scrivi(parte, t.percorso, s.testo);
  }
  for (const [id, voci] of Object.entries(domande && typeof domande === 'object' ? domande : {})) {
    const d = DOMANDE.find((x) => x.id === id);
    const dove = d && PARTI[d.parte]?.(c)?.domande;
    if (dove && Array.isArray(voci)) dove.voci = voci.filter((x) => x && typeof x.domanda === 'string' && typeof x.risposta === 'string');
  }
}
